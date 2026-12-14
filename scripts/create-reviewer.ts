// Makes (or resets) the shopper account Google Play's reviewers sign in with, plus a saved delivery address,
// so they can reach checkout. Run it again to reset: it sets a new random password and prints it once.
// Usage: npm run reviewer:create     (the password is printed here, never logged anywhere else)
import { randomInt } from "node:crypto";
import mongoose from "mongoose";
import { connectDB } from "../src/lib/db/connect";
import { AuditLog, ServiceArea, User } from "../src/lib/db/models";
import { Address } from "../src/lib/commerce/models";
import {
  hashStaffPassword,
  revokeStaffSessions,
  setStaffCredential,
} from "../src/lib/auth/staff-credentials";

const EMAIL = "playstore-review@agarwalonline.in"; // never receives mail: orders send none, and sign-in is by password
const NAME = "Play Store Reviewer";
const PIN = "402106"; // Nagothane

// no 0/O/1/l/I, so it can be read off a screen and typed on a phone
const letters = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const password = Array.from({ length: 14 }, () => letters[randomInt(letters.length)]).join("");

await connectDB();
const { name: database, host } = mongoose.connection;
const area = await ServiceArea.findOne({ enabled: true, pincodes: PIN });
if (!area) throw new Error(`No enabled delivery area has PIN ${PIN} on "${database}". Nothing was changed.`);

const existing = await User.findOne({ email: EMAIL });
const user =
  existing ??
  (await User.create({ name: NAME, email: EMAIL, roles: ["customer"], emailVerified: true, active: true }));
if (existing) {
  if (existing.roles.some((role: string) => role !== "customer"))
    throw new Error(`${EMAIL} has staff roles; refusing to treat it as the reviewer account. Nothing was changed.`);
  await User.updateOne({ _id: user._id }, { $set: { name: NAME, emailVerified: true, active: true } });
}

const kept = await Address.findOne({ customerId: user._id });
const address =
  kept ??
  (await Address.create({
    customerId: user._id,
    name: NAME,
    phone: "9000000000", // a placeholder: the reviewer's order is cancelled, nobody is called
    line: "Test address for Google Play review, Nagothane",
    pin: PIN,
    areaId: area._id,
    instructions: "Google Play reviewer test order. Please cancel.",
    isDefault: true,
  }));
await User.updateOne({ _id: user._id }, { $set: { defaultAddressId: address._id } });

await setStaffCredential(String(user._id), await hashStaffPassword(password));
await revokeStaffSessions(String(user._id));
await AuditLog.create({
  actorId: user._id,
  action: existing ? "account.reviewer.reset" : "account.reviewer.create",
  target: String(user._id),
  details: { email: EMAIL, source: "scripts/create-reviewer.ts" },
});

console.log(`${existing ? "Reset" : "Created"} ${EMAIL} on database "${database}" at ${host}; address PIN ${PIN} saved.`);
console.log(`Password: ${password}`);
await mongoose.disconnect();
