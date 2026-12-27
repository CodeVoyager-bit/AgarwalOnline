import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { currentUser } from "../auth/session";
import { getEnv } from "../env";
import { isTallyHost, tallyOrigin } from "./site";

/** Whether this visit is on the Tally address (x-forwarded-host first: see tallyRewrites). */
export async function onTallySite() {
  const sent = await headers();
  return isTallyHost(sent.get("x-forwarded-host") ?? sent.get("host"));
}
export const tallyUrl = () => tallyOrigin(getEnv().APP_ORIGIN);

/** Every page of the portal starts with this: the right address, signed in, and given access by an owner. */
export async function requireTallyPage() {
  if (!(await onTallySite())) redirect(tallyUrl());
  const user = await currentUser();
  if (!user) redirect("/login");
  if (!user.tally) redirect("/forbidden");
  return user;
}
/** The same for the portal's forms and downloads. */
export async function requireTally() {
  const user = await currentUser();
  if (!user) throw new Error("UNAUTHENTICATED");
  if (!user.tally) throw new Error("FORBIDDEN");
  return user;
}
