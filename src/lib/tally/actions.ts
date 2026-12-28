"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { setTallyName } from "../catalog/manage";
import type { MutationState } from "../commerce/actions";
import { plainMessage } from "../form-errors";
import { log } from "../logger";
import { requireTally } from "./host";
import { addRows, addSheet, removeSheet, saveRows, saveSheet, type SavedRow } from "./book";
import { addTallyNames, saveTallyLists } from "./lists";
import { namesFromLines } from "./names";
import { makeTallyFile, undoTallyFile } from "./service";
import { saveTallySettings } from "./settings";

function safe(error: unknown) {
  if (error instanceof z.ZodError) return plainMessage(error);
  const message = error instanceof Error ? error.message : "";
  if (message === "UNAUTHENTICATED") return "You’re signed out. Sign in again in another tab, then come back and save: what you typed is still here.";
  if (message === "FORBIDDEN") return "This account can’t open Tally any more. Ask the owner.";
  if (/^(Fill in|Nothing is|Those bills|This (sheet|file)|Some(one)? |A sheet can|Forty)/.test(message)) return message;
  log("error", "tally.unexpected-error", { error });
  return "Unable to save. Please try again.";
}

/** The Ledgers page. */
export async function tallySettingsAction(_state: MutationState, form: FormData): Promise<MutationState> {
  try {
    const user = await requireTally();
    await saveTallySettings(user.id, Object.fromEntries(form));
    revalidatePath("/tally", "layout");
    return { success: "Ledgers saved." };
  } catch (error) {
    return { error: safe(error) };
  }
}

/** The first page's button: what is ready in the parts ticked goes in a new file, which then shows in the list. */
export async function makeTallyFileAction(_state: MutationState, form: FormData): Promise<MutationState> {
  try {
    const user = await requireTally();
    const parts = z.array(z.string().max(40)).min(1, "Tick what should go in the file.").parse(form.getAll("parts"));
    const { bills, entries } = await makeTallyFile(user.id, parts);
    revalidatePath("/tally", "layout");
    const count = bills + entries;
    return { success: `File made with ${count} ${count === 1 ? "entry" : "entries"}. Download it below.` };
  } catch (error) {
    return { error: safe(error) };
  }
}
export async function undoTallyFileAction(_state: MutationState, form: FormData): Promise<MutationState> {
  try {
    const user = await requireTally();
    await undoTallyFile(user.id, new Date(z.iso.datetime().parse(form.get("fileAt"))));
    revalidatePath("/tally", "layout");
    return { success: "Taken back." };
  } catch (error) {
    return { error: safe(error) };
  }
}

/** The sheets' own page saves as people type; nothing is redrawn, so what they are typing next stays put. */
export async function saveRowsAction(sheetId: string, input: unknown): Promise<{ error?: string }> {
  try {
    const user = await requireTally();
    await saveRows(user.id, sheetId, input);
    return {};
  } catch (error) {
    return { error: safe(error) };
  }
}
export async function addRowsAction(sheetId: string, input: unknown): Promise<{ error?: string; rows?: SavedRow[]; skipped?: number }> {
  try {
    const user = await requireTally();
    return await addRows(user.id, sheetId, input);
  } catch (error) {
    return { error: safe(error) };
  }
}
export async function addSheetAction(_state: MutationState, form: FormData): Promise<MutationState> {
  let id: string;
  try {
    const user = await requireTally();
    id = await addSheet(user.id, Object.fromEntries(form));
    revalidatePath("/tally", "layout");
  } catch (error) {
    return { error: safe(error) };
  }
  redirect(`/sheets/${id}/setup?new=1`);
}
export async function saveSheetAction(input: unknown): Promise<MutationState> {
  try {
    const user = await requireTally();
    await saveSheet(user.id, input);
    revalidatePath("/tally", "layout");
    return { success: "Setup saved." };
  } catch (error) {
    return { error: safe(error) };
  }
}
export async function removeSheetAction(_state: MutationState, form: FormData): Promise<MutationState> {
  try {
    const user = await requireTally();
    await removeSheet(user.id, z.string().max(40).parse(form.get("id")));
    revalidatePath("/tally", "layout");
  } catch (error) {
    return { error: safe(error) };
  }
  redirect("/");
}

/** Tally's own names, one a line (names.ts), and the ones made there since. */
export async function tallyListsAction(_state: MutationState, form: FormData): Promise<MutationState> {
  try {
    const user = await requireTally();
    const text = z.string().max(3_000_000).catch("");
    const { ledgers, items } = await saveTallyLists(user.id, { ledgers: namesFromLines(text.parse(form.get("ledgers"))), items: namesFromLines(text.parse(form.get("items"))) });
    revalidatePath("/tally", "layout");
    return { success: `Saved ${ledgers.toLocaleString("en-IN")} ledgers and ${items.toLocaleString("en-IN")} stock items.` };
  } catch (error) {
    return { error: safe(error) };
  }
}
export async function addTallyNamesAction(_state: MutationState, form: FormData): Promise<MutationState> {
  try {
    const user = await requireTally();
    const named = (key: string) => form.getAll(key).map((name) => ({ name }));
    await addTallyNames(user.id, { ledgers: named("ledgers"), items: named("items") });
    revalidatePath("/tally", "layout");
    return { success: "Added to the list." };
  } catch (error) {
    return { error: safe(error) };
  }
}

/** The Item names page: each box is a pack, and only the ones that changed since it was drawn are saved. */
export async function tallyNamesAction(_state: MutationState, form: FormData): Promise<MutationState> {
  try {
    const user = await requireTally();
    const names = z.record(z.string(), z.string().trim().max(120, "A name can be at most 120 characters.")).parse(
      Object.fromEntries([...form].filter(([key, value]) => /^[a-f\d]{24}$/.test(key) && value !== form.get(`was-${key}`))),
    );
    for (const [variantId, tallyName] of Object.entries(names)) await setTallyName(user.id, { variantId, tallyName });
    revalidatePath("/tally", "layout");
    return { success: "Names saved." };
  } catch (error) {
    return { error: safe(error) };
  }
}
