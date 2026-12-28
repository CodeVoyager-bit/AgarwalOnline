import "server-only";
import { cache } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { connectDB } from "../db/connect";
import { User } from "../db/models";
import { assertPermission, hasPermission, mayUseTally, type Permission, type Role } from "./permissions";
import { sessionUserId } from "./better-auth";
/** `phone` is missing for people who joined with Google and have not added a number yet; `phoneVerified` once a code sent to it was typed back. */
export type Identity = { id: string; name: string; phone?: string; phoneVerified: boolean; email?: string; roles: Role[]; /** May open the Tally portal. */ tally: boolean };
/** Memoised per request: the layout, header and page all ask. */
export const currentUser = cache(async (): Promise<Identity | null> => {
  await connectDB();
  const userId = await sessionUserId(await headers());
  if (!userId) return null;
  const user = await User.findOne({ _id: userId, active: true });
  return user
    ? {
        id: String(user._id),
        name: user.name,
        phone: user.phone ?? undefined,
        phoneVerified: Boolean(user.phoneVerified),
        email: user.email ?? undefined,
        roles: user.roles as Role[],
        tally: mayUseTally(user),
      }
    : null;
});
export async function requirePermission(permission: Permission) {
  const user = await currentUser();
  if (!user) throw new Error("UNAUTHENTICATED");
  assertPermission(user.roles, permission);
  return user;
}
/** `then`: a page to come back to after signing in (one `returnPath` accepts), instead of the home page. */
export async function requirePage(permission: Permission, then?: string) {
  const user = await currentUser();
  if (!user) redirect(then ? `/login?then=${encodeURIComponent(then)}` : "/login");
  if (!hasPermission(user.roles, permission))
    redirect("/forbidden");
  return user;
}
