export const roles = ["customer", "delivery", "counter", "admin", "super-admin", "tech"] as const;
export type Role = (typeof roles)[number];
/**
 * Everyone holds "customer"; at most one of these is added on top. "tech" is an owner who also looks
 * after the site's own settings (the developer credits), so it always comes with "super-admin".
 */
export const staffRoles = ["delivery", "counter", "admin", "super-admin", "tech"] as const;
export type StaffRole = (typeof staffRoles)[number];
/** Every role an account can be given, in the order the owner's pickers list them. */
export const accountRoles = ["customer", ...staffRoles] as const;
export type AccountRole = (typeof accountRoles)[number];
export const grants = {
  customer: [
    "profile:own",
    "order:own",
    "cart:own",
    "chat:own",
    "complaint:own",
  ],
  delivery: ["profile:own", "delivery:assigned", "cod:collect"],
  // bills wholesale at the counter, and sees nothing of Agarwal Online's customers and orders
  counter: ["profile:own", "wholesale:bill"],
  admin: [
    "profile:own",
    "catalog:write",
    "inventory:adjust",
    "order:manage",
    "packing:write",
    "delivery:assign",
    "cod:reconcile",
    "chat:support",
    "complaint:manage",
    "approval:request",
    "analytics:read",
    "review:moderate",
    // the PIN codes customers pick from on the address form (owner and admins add and remove them)
    "area:pins",
    // wholesale has two of its own, so it can be split from Agarwal Online later: making bills and
    // answering orders, and looking after items and shops
    "wholesale:bill",
    "wholesale:manage",
  ],
  "super-admin": [
    "profile:own",
    "catalog:write",
    "inventory:adjust",
    "order:manage",
    "packing:write",
    "delivery:assign",
    "cod:reconcile",
    "chat:support",
    "complaint:manage",
    "approval:request",
    "analytics:read",
    "approval:review",
    "settings:write",
    "staff:manage",
    "audit:read",
    "refund:write",
    // a delivery the customer's code can't confirm (no phone, no internet): only the owner closes it
    "delivery:confirm",
    "promotion:write",
    "review:moderate",
    "area:pins",
    "wholesale:bill",
    "wholesale:manage",
  ],
  // also holds super-admin (rolesFor), so this only adds what the owner can't do
  tech: ["tech:write"],
} as const satisfies Record<Role, readonly string[]>;
export type Permission = (typeof grants)[Role][number];
export function hasPermission(userRoles: readonly Role[], permission: Permission) {
  return userRoles.some((role) =>
    (grants[role] as readonly string[]).includes(permission),
  );
}
export function assertPermission(userRoles: readonly Role[], permission: Permission) {
  if (!hasPermission(userRoles, permission)) throw new Error("FORBIDDEN");
}
/**
 * Who may open the Tally portal: every owner, and any account an owner gives it to in Staff & roles,
 * whatever else that account is (an admin, a delivery partner, a customer). It is kept on the account
 * beside its role, not as a role: a role is one per person, and changing it would take Tally away.
 */
export const mayUseTally = (user: { roles: readonly string[]; tallyAccessAt?: Date | null }) =>
  Boolean(user.tallyAccessAt) || hasPermission(user.roles as Role[], "settings:write");
/** The workspace a user works in, if any: Tech works as an owner, so this says "super-admin" for them. */
export function staffRoleOf(userRoles: readonly Role[]): StaffRole | null {
  return (
    (["super-admin", "admin", "counter", "delivery"] as const).find((role) =>
      userRoles.includes(role),
    ) ?? null
  );
}
/** The role as the Staff page names and picks it: "tech" for Tech, otherwise the workspace role. */
export function pickedRole(userRoles: readonly Role[]): StaffRole | null {
  return userRoles.includes("tech") ? "tech" : staffRoleOf(userRoles);
}
/** Owner or Tech: both run the whole shop. */
export const ownerLevel = (role: string | null) => role === "super-admin" || role === "tech";
/** Where a staff member's workspace opens, or null for a plain customer. Owners start on the day's orders too. */
export function staffHome(userRoles: readonly Role[]) {
  const role = staffRoleOf(userRoles);
  if (role === "counter") return "/admin/wholesale/bill";
  return role === "super-admin" || role === "admin" ? "/admin" : role === "delivery" ? "/delivery" : null;
}
/** Every role that grants this permission. */
export function rolesWith(permission: Permission): Role[] {
  return roles.filter((role) => (grants[role] as readonly string[]).includes(permission));
}
/** The full roles array for a person with this staff role (or none). */
export function rolesFor(staffRole: StaffRole | null): Role[] {
  return staffRole === "tech" ? ["customer", "super-admin", "tech"] : staffRole ? ["customer", staffRole] : ["customer"];
}
