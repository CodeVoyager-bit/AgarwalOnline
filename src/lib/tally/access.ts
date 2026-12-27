import { z } from "zod";
import { phoneSchema } from "../auth/otp";
import { assertPermission, mayUseTally, type Role } from "../auth/permissions";
import { objectId } from "../commerce/service";
import { connectDB } from "../db/connect";
import { AuditLog, User } from "../db/models";
import { optionalField } from "../tax/gst";

const activeUser = async (id: string) => {
  await connectDB();
  const actor = await User.findOne({ _id: objectId.parse(id), active: true }).select("roles tallyAccessAt");
  if (!actor) throw Error("UNAUTHENTICATED");
  return actor;
};
/** For the Tally services, which check again whoever the page let in. */
export async function tallyUser(actorId: string) {
  if (!mayUseTally(await activeUser(actorId))) throw Error("FORBIDDEN");
}

/** Gives the account on this mobile number the portal; a number nobody has used yet gets an account of its own. */
export async function giveTallyAccess(actorId: string, input: unknown) {
  assertPermission((await activeUser(actorId)).roles as Role[], "staff:manage");
  const data = z.object({ phone: phoneSchema, name: optionalField(z.string().trim().min(2).max(80)) }).parse(input);
  const person = await User.findOne({ phone: data.phone });
  if (person && !person.active) throw Error("This account is paused. Let them sign in again first.");
  if (person && mayUseTally(person)) return { name: person.name as string, created: false };
  if (!person && !data.name) throw Error("No account has this number yet. Type their name too, and we’ll make one.");
  const tallyAccessAt = new Date();
  // no password: the first time they sign in, a code to this number lets them choose one. The stand-in email is
  // the one every account made by phone gets; without it a second account with no email is refused as a duplicate.
  const given = person
    ? await User.findByIdAndUpdate(person._id, { $set: { tallyAccessAt } }, { returnDocument: "after" })
    : await User.create({ name: data.name, phone: data.phone, email: `${data.phone}@phone.ags.invalid`, tallyAccessAt });
  await AuditLog.create({
    actorId,
    action: "tally.access-give",
    target: String(given!._id),
    details: { name: given!.name, phone: data.phone, newAccount: !person },
  });
  return { name: given!.name as string, created: !person };
}

/** Takes the portal away. Access is read on every visit, so it stops at once. */
export async function removeTallyAccess(actorId: string, input: unknown) {
  assertPermission((await activeUser(actorId)).roles as Role[], "staff:manage");
  const { userId } = z.object({ userId: objectId }).parse(input);
  const person = await User.findOneAndUpdate({ _id: userId, tallyAccessAt: { $exists: true } }, { $unset: { tallyAccessAt: 1 } });
  if (!person) return;
  await AuditLog.create({ actorId, action: "tally.access-remove", target: userId, details: { name: person.name, phone: person.phone } });
}
