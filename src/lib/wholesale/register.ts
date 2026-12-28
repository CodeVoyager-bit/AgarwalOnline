import "server-only";
import { headers } from "next/headers";
import { AuditLog, User } from "../db/models";
import { digest } from "../auth/crypto";
import { getAuth } from "../auth/better-auth";
import { absorbBlocker, absorbGoogleAccount } from "../auth/merge";
import { rateLimit } from "../auth/rate-limit";
import { hasPassword, hashStaffPassword, upsertCredential } from "../auth/staff-credentials";
import type { Identity } from "../auth/session";
import { inviteByCode, numberProblem } from "./invites";
import { shopOf } from "./shops";
import { Plain } from "./staff";
import type { WholesaleViewer } from "./viewer";

/**
 * Registering for wholesale: a mobile number, shown to be theirs by a code. The code is asked for here once
 * and never when signing in later.
 */
type Asking = { inviteCode?: string; phone?: string; viewer: WholesaleViewer };

/** The number the code goes to: the invitation's own when it was made for one, whatever the page sent. */
export async function numberFor({ inviteCode, phone, viewer }: Asking) {
  if (inviteCode) {
    const invite = await inviteByCode(inviteCode);
    if (!invite || invite.state !== "waiting") throw new Plain("This invitation has been used or has ended. Ask us for your own.");
    if (!invite.ready) throw new Plain("We are opening soon. Keep this link, it will work then.");
    phone = invite.phone ?? phone;
  } else if (!viewer.letIn) throw new Plain("We aren’t open for this yet.");
  if (!phone || !/^[6-9]\d{9}$/.test(phone)) throw new Plain("Enter a valid 10-digit mobile number.");
  return phone;
}

export async function sendNumberCode(asking: Asking) {
  const phone = await numberFor(asking);
  const problem = await numberProblem(phone);
  if (problem) throw new Plain(problem);
  const { user } = asking.viewer;
  if (user?.phone && user.phone !== phone && (await shopOf(user.id))) throw new Plain("You already buy with another number. Sign out first to use this one.");
  const network = (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  await rateLimit(`wholesale-code:${digest(network)}`, 20);
  await rateLimit(`otp:${digest(phone)}`, 3);
  const existing = await User.findOne({ phone }).select("email");
  // the login library wants every account to have an email address (sendOTPAction does the same)
  if (existing && !existing.email) await User.updateOne({ _id: existing._id }, { $set: { email: `${phone}@phone.ags.invalid`, emailVerified: false } });
  try {
    await getAuth().api.sendPhoneNumberOTP({ body: { phoneNumber: phone }, headers: await headers() });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    throw /^(SMS service|Unable to send|Too many)/i.test(message) ? new Plain(message) : error;
  }
  return { phone, ...(await stillNeeded(phone, user)) };
}
/** What this account still has to give: a name when it is new, and a password when it has no way to sign in again. */
async function stillNeeded(phone: string, user: Identity | null) {
  const existing = await User.findOne({ phone }).select("_id").lean<{ _id: unknown }>();
  const id = existing?._id ?? (user && !user.phone ? user.id : null);
  // someone in with Google or an email signs in that way again
  return { needsName: !id, needsPassword: existing ? !(await hasPassword(existing._id)) : !id };
}

/** Checks the code and leaves the person signed in with that number. The caller has checked every other field first: a code works once. */
export async function proveNumber(user: Identity | null, phone: string, code: string) {
  await rateLimit(`verify:${digest(phone)}`, 10);
  const problem = await numberProblem(phone);
  if (problem) throw new Plain(problem);
  const existing = await User.findOne({ phone }).select("_id").lean<{ _id: unknown }>();
  const adding = Boolean(user && !user.phone);
  let absorb = false;
  if (user && adding && existing) {
    const blocker = await absorbBlocker(user.id, String(existing._id));
    // an account that already buys for a shop must not be left behind for another
    if (blocker && (await shopOf(user.id))) throw new Plain("This number has another account with us. Please call us and we’ll join the two.");
    absorb = !blocker;
  }
  let id: string | undefined;
  try {
    id = (await getAuth().api.verifyPhoneNumber({ body: { phoneNumber: phone, code, ...(adding && !existing ? { updatePhoneNumber: true } : {}) }, headers: await headers() })).user?.id;
  } catch {
    throw new Plain("That code isn’t right, or it has expired. Check it or ask for a new one.");
  }
  if (!id) throw new Plain("That code isn’t right, or it has expired. Check it or ask for a new one.");
  if (absorb && user) await absorbGoogleAccount(user.id, id);
  await AuditLog.create({ actorId: id, action: adding && !existing ? "profile.phone.add" : "auth.customer.login", target: id, details: { by: "phone", site: "wholesale" } });
  return id;
}
/** Only what the account doesn't have yet: a code never changes a name or a password that is already there. */
export async function completeAccount(id: string, { name, password }: { name?: string; password?: string }, needs: { needsName: boolean; needsPassword: boolean }) {
  if (needs.needsName && name) await User.updateOne({ _id: id }, { $set: { name } });
  if (needs.needsPassword && password && !(await hasPassword(id))) await upsertCredential(id, await hashStaffPassword(password));
}
export { stillNeeded };
