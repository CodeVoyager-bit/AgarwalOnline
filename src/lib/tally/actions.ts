"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { setTallyName } from "../catalog/manage";
import type { MutationState } from "../commerce/actions";
import { plainMessage } from "../form-errors";
import { log } from "../logger";
import { requireTally } from "./host";
import { makeTallyFile } from "./service";
import { saveTallySettings } from "./settings";

function safe(error: unknown) {
  if (error instanceof z.ZodError) return plainMessage(error);
  const message = error instanceof Error ? error.message : "";
  if (/^(Fill in|No bills|Those bills)/.test(message)) return message;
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

/** The Bills page's button: the bills that are ready go in a new file, which then shows in the list. */
export async function makeTallyFileAction(): Promise<MutationState> {
  try {
    const user = await requireTally();
    const { bills } = await makeTallyFile(user.id);
    revalidatePath("/tally", "layout");
    return { success: `File made with ${bills} ${bills === 1 ? "bill" : "bills"}. Download it below.` };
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
