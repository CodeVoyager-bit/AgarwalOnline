"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { requirePermission } from "../auth/session";
import { AuditLog, SearchSynonym, ServiceArea } from "../db/models";
import { Address, SystemSetting } from "../commerce/models";
import { objectId } from "../commerce/service";
import { rulesSchema } from "../commerce/delivery";
import { normalizeSearch } from "../catalog/search";
import type { MutationState } from "../commerce/actions";
import mongoose from "mongoose";
import { formWithPaise, paiseFromRupees } from "../display";
import { plainMessage } from "../form-errors";
import { log } from "../logger";
import { saveTaxProfile } from "../tax/profile";
import { hourLabel, reportSettings, saveReportHour, sendLowStockReport } from "../inventory/low-stock";
/** Messages these actions write for the owner; anything else is unexpected and stays generic. */
const PLAIN = /^(PIN code|An area|Switch on|Choose|This area)/;
function safe(e: unknown) {
  if (e instanceof z.ZodError) return plainMessage(e);
  const message = e instanceof Error ? e.message : "";
  if (PLAIN.test(message)) return message;
  log("error", "settings.unexpected-error", { error: e });
  return "Unable to save. Check the values and try again.";
}
const pincodeList = z
  .string()
  .regex(/^\d{6}(\s*,\s*\d{6})*$/, "Enter comma-separated six-digit PIN codes.");
/** Each PIN code belongs to one area, or checkout couldn't tell which fee and rules apply. */
async function assertPinsFree(pins: string[], areaId: string | null, session: mongoose.ClientSession) {
  const clash = await ServiceArea.findOne({
    ...(areaId ? { _id: { $ne: areaId } } : {}),
    pincodes: { $in: pins },
  }).session(session);
  if (clash) {
    const pin = pins.find((code) => clash.pincodes.includes(code));
    throw Error(`PIN code ${pin} is already in ${clash.name}. Each PIN code can belong to one area.`);
  }
}
export async function serviceAreaAction(
  _state: MutationState,
  form: FormData,
): Promise<MutationState> {
  try {
    const user = await requirePermission("settings:write");
    const operation = z.enum(["create", "update"]).catch("update").parse(form.get("operation"));
    const data = z
      .object({
        areaId: objectId.optional(),
        name: z.string().trim().min(2).max(60),
        pincodes: pincodeList,
        feePaise: z.coerce.number().int().min(0).max(100000),
        codLimitPaise: z.coerce.number().int().min(0).max(10000000),
        enabled: z.enum(["on"]).optional(),
        codEnabled: z.enum(["on"]).optional(),
      })
      .parse(formWithPaise(form));
    const after = {
      name: data.name,
      pincodes: [...new Set(data.pincodes.split(",").map((p) => p.trim()))],
      feePaise: data.feePaise,
      codLimitPaise: data.codLimitPaise,
      enabled: data.enabled === "on",
      codEnabled: data.codEnabled === "on",
    };
    let areaId = data.areaId ?? "";
    await mongoose.connection.transaction(async (session) => {
      if (operation === "create") {
        await assertPinsFree(after.pincodes, null, session);
        // a stable key from the name ("RIL Township" → "ril-township"); Marathi-only names get a random one
        const key =
          data.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") ||
          `area-${new mongoose.Types.ObjectId().toString().slice(-6)}`;
        if (await ServiceArea.exists({ $or: [{ key }, { name: data.name }] }).session(session))
          throw Error("An area with this name already exists. Pick another name, or edit that area.");
        const [created] = await ServiceArea.create([{ key, ...after }], { session });
        areaId = String(created._id);
        await AuditLog.create(
          [{ actorId: user.id, action: "service-area.create", target: areaId, details: { after } }],
          { session },
        );
        return;
      }
      if (!areaId) throw Error("This area no longer exists.");
      const before = await ServiceArea.findById(areaId).session(session);
      if (!before) throw Error("This area no longer exists.");
      await assertPinsFree(after.pincodes, areaId, session);
      await ServiceArea.updateOne({ _id: areaId }, { $set: after }, { session, runValidators: true });
      await AuditLog.create(
        [
          {
            actorId: user.id,
            action: "service-area.update",
            target: areaId,
            details: {
              before: {
                name: before.name,
                pincodes: before.pincodes,
                enabled: before.enabled,
                feePaise: before.feePaise,
                codEnabled: before.codEnabled,
                codLimitPaise: before.codLimitPaise,
              },
              after,
            },
          },
        ],
        { session },
      );
    });
    revalidatePath("/", "layout");
    return {
      success:
        operation === "create"
          ? `${data.name} added${after.enabled ? " and switched on" : ". Switch it on when you are ready to deliver there"}.`
          : "Delivery area updated.",
    };
  } catch (e) {
    return { error: safe(e) };
  }
}
/**
 * Delivery PIN codes (/admin/pin-codes): the owner and admins add the PIN codes customers pick from on
 * the address form, or take one off. A PIN joins a switched-on area, and belongs to one area only.
 */
export async function pinCodeAction(_state: MutationState, form: FormData): Promise<MutationState> {
  try {
    const user = await requirePermission("area:pins");
    const data = z
      .object({
        operation: z.enum(["add", "remove"]),
        pin: z.string().trim().regex(/^\d{6}$/, "PIN code must be six digits."),
        areaId: objectId.optional(),
      })
      .parse({
        operation: form.get("operation"),
        pin: form.get("pin"),
        areaId: form.get("areaId") || undefined,
      });
    const { pin } = data;
    let areaName = "";
    let areaId = "";
    await mongoose.connection.transaction(async (session) => {
      if (data.operation === "remove") {
        const area = await ServiceArea.findOne({ pincodes: pin }).session(session);
        if (!area) throw Error(`PIN code ${pin} isn’t on the list any more.`);
        areaName = area.name;
        areaId = String(area._id);
        await ServiceArea.updateOne({ _id: area._id }, { $pull: { pincodes: pin } }, { session });
        await AuditLog.create(
          [
            {
              actorId: user.id,
              action: "service-area.pin-remove",
              target: areaId,
              details: { pin, area: area.name, before: area.pincodes, after: area.pincodes.filter((code: string) => code !== pin) },
            },
          ],
          { session },
        );
        return;
      }
      // with one area switched on the PIN goes there; with several, the form asks which
      const live = await ServiceArea.find(data.areaId ? { _id: data.areaId, enabled: true } : { enabled: true }).session(session);
      if (!live.length)
        throw Error(
          data.areaId
            ? "This area isn’t switched on. Pick another area."
            : "Switch on a delivery area first (Settings → Service areas), then add its PIN codes.",
        );
      if (live.length > 1) throw Error("Choose the area this PIN code belongs to.");
      const [area] = live;
      if (area.pincodes.includes(pin)) throw Error(`PIN code ${pin} is already on the list.`);
      await assertPinsFree([pin], String(area._id), session);
      areaName = area.name;
      areaId = String(area._id);
      await ServiceArea.updateOne({ _id: area._id }, { $addToSet: { pincodes: pin } }, { session });
      await AuditLog.create(
        [
          {
            actorId: user.id,
            action: "service-area.pin-add",
            target: areaId,
            details: { pin, area: area.name, before: area.pincodes, after: [...area.pincodes, pin] },
          },
        ],
        { session },
      );
    });
    revalidatePath("/", "layout");
    if (data.operation === "add") return { success: `${pin} added. Customers can pick it for ${areaName} now.` };
    const using = await Address.countDocuments({ pin, areaId });
    return {
      success:
        `${pin} removed. Customers can’t pick it any more.` +
        (using
          ? ` ${using} saved ${using === 1 ? "address uses" : "addresses use"} it; checkout won’t offer ${using === 1 ? "it" : "them"} until the PIN code is back.`
          : ""),
    };
  } catch (e) {
    return { error: safe(e) };
  }
}
export async function rulesAction(
  _state: MutationState,
  form: FormData,
): Promise<MutationState> {
  try {
    const user = await requirePermission("settings:write");
    const value = rulesSchema.parse({
      cutoffHour: Number(form.get("cutoffHour")),
      freeThresholdPaise: paiseFromRupees(form.get("freeThresholdRupees")),
      blackoutDates: String(form.get("blackoutDates") ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
      holidays: form.getAll("holidays").map(Number),
    });
    await mongoose.connection.transaction(async (session) => {
      const before = await SystemSetting.findOne({ key: "delivery" }).session(
        session,
      );
      await SystemSetting.updateOne(
        { key: "delivery" },
        { $set: { value }, $inc: { version: 1 } },
        { upsert: true, session },
      );
      await AuditLog.create(
        [
          {
            actorId: user.id,
            action: "delivery-rules.update",
            target: "delivery",
            details: { before: before?.value, after: value },
          },
        ],
        { session },
      );
    });
    revalidatePath("/super-admin");
    return { success: "Delivery rules updated." };
  } catch (e) {
    return { error: safe(e) };
  }
}
export async function synonymAction(
  _state: MutationState,
  form: FormData,
): Promise<MutationState> {
  try {
    const user = await requirePermission("settings:write");
    const data = z
      .object({
        key: z
          .string()
          .trim()
          .min(2)
          .max(50)
          .regex(/^[a-z0-9-]+$/),
        terms: z.string().max(1000),
      })
      .parse(Object.fromEntries(form));
    const synonyms = [
      ...new Set(data.terms.split(",").map(normalizeSearch).filter(Boolean)),
    ];
    if (synonyms.length < 2 || synonyms.length > 30)
      return { error: "Enter between 2 and 30 distinct terms." };
    await mongoose.connection.transaction(async (session) => {
      const before = await SearchSynonym.findOne({ key: data.key }).session(
        session,
      );
      await SearchSynonym.updateOne(
        { key: data.key },
        { $set: { mappingType: "equivalent", synonyms, updatedBy: user.id } },
        { upsert: true, session },
      );
      await AuditLog.create(
        [
          {
            actorId: user.id,
            action: "search-synonym.update",
            target: data.key,
            details: { before: before?.synonyms, after: synonyms },
          },
        ],
        { session },
      );
    });
    revalidatePath("/super-admin");
    return {
      success: "Synonym mapping saved. Atlas indexing may take a moment.",
    };
  } catch (e) {
    return { error: safe(e) };
  }
}

export async function stockThresholdAction(
  _state: MutationState,
  form: FormData,
): Promise<MutationState> {
  try {
    const user = await requirePermission("settings:write");
    const value = z.coerce
      .number()
      .int()
      .min(1)
      .max(100000)
      .parse(form.get("threshold"));
    await mongoose.connection.transaction(async (session) => {
      const before = await SystemSetting.findOne({
        key: "large-stock-threshold",
      }).session(session);
      await SystemSetting.updateOne(
        { key: "large-stock-threshold" },
        { $set: { value }, $inc: { version: 1 } },
        { upsert: true, session },
      );
      await AuditLog.create(
        [
          {
            actorId: user.id,
            action: "inventory.threshold.update",
            target: "large-stock-threshold",
            details: { before: before?.value, after: value },
          },
        ],
        { session },
      );
    });
    revalidatePath("/super-admin");
    return { success: "Inventory approval threshold updated." };
  } catch (error) {
    return { error: safe(error) };
  }
}

/** The shop's legal name, GSTIN and address, printed at the top of school quotations. */
export async function taxDetailsAction(
  _state: MutationState,
  form: FormData,
): Promise<MutationState> {
  try {
    const user = await requirePermission("settings:write");
    await saveTaxProfile(user.id, Object.fromEntries(form));
    revalidatePath("/super-admin");
    revalidatePath("/p/contact-and-grievance");
    return { success: "Business and tax details saved. Quotations sent from now on and the Contact page use them." };
  } catch (e) {
    return { error: safe(e) };
  }
}

/** The owners' low-stock email: when it goes out each day (or off), or send it now. */
export async function stockReportAction(_state: MutationState, form: FormData): Promise<MutationState> {
  try {
    const user = await requirePermission("settings:write");
    if (form.get("operation") === "send") {
      const { sent, low } = await sendLowStockReport({ force: true });
      if (!sent) return { error: "Couldn’t send it: no owner has an email address that can receive mail, or the mailbox refused it. Try again later." };
      return { success: `Sent to ${sent === 1 ? "1 owner" : `${sent} owners`}, with ${low === 1 ? "1 pack" : `${low} packs`} running low.` };
    }
    const raw = String(form.get("hour") ?? "");
    const hour = raw === "off" ? null : z.coerce.number().int().min(0).max(23).parse(raw);
    const before = (await reportSettings()).hour;
    await saveReportHour(hour);
    await AuditLog.create({ actorId: user.id, action: "stock-report.schedule", target: "low-stock-report", details: { before, after: hour } });
    revalidatePath("/super-admin");
    return { success: hour === null ? "The daily low-stock email is off." : `The low-stock email goes out every day at ${hourLabel(hour)}.` };
  } catch (e) {
    return { error: safe(e) };
  }
}
