import "server-only";
import { redirect } from "next/navigation";
import { hasPermission, type Permission } from "../auth/permissions";
import { requirePage } from "../auth/session";
import { wholesaleMode } from "./switches";

/** Every staff page of wholesale starts with this: who may open it, and nothing at all while wholesale is Off. */
export async function requireWholesale(permission: Permission = "wholesale:bill") {
  const [user, mode] = await Promise.all([requirePage(permission), wholesaleMode()]);
  // the owner is taken to the switch; to everyone else these pages aren't there yet
  if (mode === "off") redirect(hasPermission(user.roles, "settings:write") ? "/super-admin#wholesale" : "/forbidden");
  return { user, mode, owner: hasPermission(user.roles, "settings:write"), manager: hasPermission(user.roles, "wholesale:manage") };
}
