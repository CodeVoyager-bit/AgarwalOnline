import mongoose from "mongoose";
import { z } from "zod";
import { SystemSetting } from "../commerce/models";
import { connectDB } from "../db/connect";
import { AuditLog } from "../db/models";
import { GST_RATES, optionalField, type GstRate } from "../tax/gst";
import { tallyUser } from "./access";

const KEY = "tally";

type LedgerKind = "sales" | "cgst" | "sgst";
export type LedgerKey = `${LedgerKind}${GstRate}`;
const ledger = optionalField(z.string().trim().max(100, "A ledger name can be at most 100 characters."));
/** The owner keeps a Sales, CGST and SGST ledger for each GST rate; 0% has no tax ledgers. */
export const ledgerKeys = (rate: GstRate): LedgerKey[] => (rate ? [`sales${rate}`, `cgst${rate}`, `sgst${rate}`] : [`sales${rate}`]);

/**
 * How the owner's Tally names things, and the first day whose bills may go in a file (earlier ones are
 * already in Tally, typed by hand). A ledger left blank isn't an error: the bills that need it wait.
 */
export const tallySettingsSchema = z.object({
  startDate: z.iso.date("Choose the first day whose bills go to Tally."),
  cash: ledger,
  bank: ledger,
  delivery: ledger,
  ...(Object.fromEntries(GST_RATES.flatMap((rate) => ledgerKeys(rate).map((key) => [key, ledger]))) as Record<LedgerKey, typeof ledger>),
});
export type TallySettings = z.infer<typeof tallySettingsSchema>;

/** What was saved, or null until then: nothing can go to Tally before the start date is chosen. */
export async function tallySettings(): Promise<TallySettings | null> {
  await connectDB();
  const saved = tallySettingsSchema.safeParse((await SystemSetting.findOne({ key: KEY }).lean<{ value?: unknown }>())?.value);
  return saved.success ? saved.data : null;
}

export async function saveTallySettings(actorId: string, input: unknown) {
  await tallyUser(actorId);
  // names left blank are left out, not stored as empty
  const after = JSON.parse(JSON.stringify(tallySettingsSchema.parse(input))) as TallySettings;
  await mongoose.connection.transaction(async (session) => {
    const before = (await SystemSetting.findOne({ key: KEY }).session(session))?.value ?? null;
    await SystemSetting.updateOne({ key: KEY }, { $set: { value: after }, $inc: { version: 1 } }, { upsert: true, session });
    await AuditLog.create([{ actorId, action: "tally.settings", target: KEY, details: { before, after } }], { session });
  });
}
