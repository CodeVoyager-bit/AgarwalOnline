import mongoose from "mongoose";
import { z } from "zod";
import { connectDB } from "../db/connect";
import { AuditLog, User } from "../db/models";
import { assertPermission, hasPermission, type Role } from "../auth/permissions";
import { plainMessage } from "../form-errors";
import { log } from "../logger";
import { wholesaleMode } from "./switches";

/** A message meant for the person using the page. Anything else that goes wrong is logged and said in general words. */
export class Plain extends Error {}

const SAYS = /^(Choose a photo|Photographs must|Use a JPG|Image storage|Too many)/;
/** What went wrong, in words for the page. */
export function sayWhy(error: unknown) {
  if (error instanceof z.ZodError) return plainMessage(error);
  if (error instanceof Plain) return error.message;
  const message = error instanceof Error ? error.message : "";
  if (message === "UNAUTHENTICATED") return "Please sign in again to continue.";
  if (message === "FORBIDDEN") return "Your account can’t do this. Ask an owner.";
  if (SAYS.test(message)) return message;
  log("error", "wholesale.unexpected-error", { error });
  return "Unable to save. Please try again.";
}

export const recordId = z.string().regex(/^[a-f\d]{24}$/i, "Invalid record.");
export const isId = (value: unknown): value is string => recordId.safeParse(value).success;
export const oid = (id: unknown) => new mongoose.Types.ObjectId(String(id));

export type Worker = { id: string; name: string; owner: boolean; manager: boolean; mode: "testing" | "live" };
/**
 * Who is doing this, read fresh from the database, and that they may. `settings:write` is the owner's: rates,
 * udhaar, approving shops, cancelling a bill. Nothing can be made while wholesale is switched off.
 */
export async function worker(actorId: string, permission: "wholesale:bill" | "wholesale:manage" | "settings:write"): Promise<Worker> {
  await connectDB();
  const actor = isId(actorId) ? await User.findOne({ _id: actorId, active: true }).select("name roles").lean<{ name: string; roles: Role[] }>() : null;
  if (!actor) throw Error("UNAUTHENTICATED");
  assertPermission(actor.roles, permission);
  const mode = await wholesaleMode(true);
  if (mode === "off") throw new Plain("Wholesale is switched off. An owner can switch it on in Settings → Wholesale.");
  return {
    id: actorId,
    name: actor.name,
    owner: hasPermission(actor.roles, "settings:write"),
    manager: hasPermission(actor.roles, "wholesale:manage"),
    mode,
  };
}

export const note = (actorId: string, action: string, target: unknown, details: Record<string, unknown>, session?: mongoose.ClientSession) =>
  AuditLog.create([{ actorId, action: `wholesale.${action}`, target: String(target), details }], { session });

/** Runs the save, and once more if two at once clashed on a number or a name that has to be unique. */
export async function together<T>(save: (session: mongoose.ClientSession) => Promise<T>): Promise<T> {
  const run = async () => {
    let result: T;
    await mongoose.connection.transaction(async (session) => {
      result = await save(session);
    });
    return result!;
  };
  try {
    return await run();
  } catch (error) {
    if ((error as { code?: number }).code !== 11000) throw error;
    return run();
  }
}
/** Which field a "must be unique" clash was about, or null when it is another error. */
export const clashOn = (error: unknown) =>
  (error as { code?: number }).code === 11000 ? (Object.keys((error as { keyPattern?: object }).keyPattern ?? {})[0] ?? "") : null;
