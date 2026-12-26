"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePermission } from "../auth/session";
import type { MutationState } from "../commerce/actions";
import { plainMessage } from "../form-errors";
import { log } from "../logger";
import { makeTallyFile } from "./service";
import { saveTallySettings } from "./settings";

function safe(error: unknown) {
  if (error instanceof z.ZodError) return plainMessage(error);
  const message = error instanceof Error ? error.message : "";
  if (/^(Fill in|No bills|Those bills)/.test(message)) return message;
  log("error", "tally.unexpected-error", { error });
  return "Unable to save. Please try again.";
}

/** Settings → Business and tax → Names in Tally. */
export async function tallySettingsAction(_state: MutationState, form: FormData): Promise<MutationState> {
  try {
    const user = await requirePermission("settings:write");
    await saveTallySettings(user.id, Object.fromEntries(form));
    revalidatePath("/super-admin");
    revalidatePath("/super-admin/tally");
    return { success: "Tally ledger names saved." };
  } catch (error) {
    return { error: safe(error) };
  }
}

/** The Tally page's button: the bills that are ready go in a new file, which then shows in the list. */
export async function makeTallyFileAction(): Promise<MutationState> {
  try {
    const user = await requirePermission("settings:write");
    const { bills } = await makeTallyFile(user.id);
    revalidatePath("/super-admin/tally");
    return { success: `File made with ${bills} ${bills === 1 ? "bill" : "bills"}. Download it below.` };
  } catch (error) {
    return { error: safe(error) };
  }
}
