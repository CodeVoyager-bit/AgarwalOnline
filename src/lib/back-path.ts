/** Starting points: nothing inside the app sits "behind" these, so they get no Back button. */
export const HOME_PATHS = new Set(["/", "/admin", "/super-admin", "/delivery", "/school"]);

/** Pages whose natural parent isn't simply the path one level up. */
const PARENTS: [RegExp, string][] = [
  [/^\/products\/[^/]+$/, "/catalog"],
  // a section's own page (from search results); there is no /shop list
  [/^\/shop\/[^/]+$/, "/catalog"],
  [/^\/checkout$/, "/cart"],
  [/^\/account\/lists\/[^/]+$/, "/account/wishlist"],
  // order pages have no /orders list of their own on the staff side
  [/^\/admin\/orders\/[^/]+$/, "/admin"],
  [/^\/delivery\/orders\/[^/]+$/, "/delivery"],
  [/^\/lists\/[^/]+$/, "/"],
  // the Tally portal's sheets are in its menu; there is no list of them
  [/^\/tally\/sheets\/[^/]+$/, "/tally"],
  // wholesale: each list's own list is the menu, and a shop's bills are listed in its khata
  [/^\/admin\/wholesale\/[^/]+$/, "/admin"],
  [/^\/wholesale\/bills\/[^/]+$/, "/wholesale/khata"],
  [/^\/wholesale\/invite\/[^/]+$/, "/wholesale"],
  // a wholesale bill's view-only link
  [/^\/wb\/[^/]+$/, "/"],
  // a quotation's view-only link, often opened from WhatsApp or email
  [/^\/q\/[^/]+$/, "/"],
  // an order's view-only bill link, sent on WhatsApp
  [/^\/b\/[^/]+$/, "/"],
  [/^\/family\/[^/]+$/, "/"],
  [/^\/school\/join\/[^/]+$/, "/"],
  [/^\/school\/products\/[^/]+$/, "/school/catalog"],
  [/^\/school\/checkout$/, "/school/basket"],
  [/^\/staff\/login$/, "/"],
];

/**
 * Where Back goes when this tab has no earlier page of the shop to return to, such as a link
 * opened from WhatsApp or a refreshed page: the page one level up, never off the site.
 */
export function parentPath(pathname: string) {
  for (const [pattern, parent] of PARENTS) if (pattern.test(pathname)) return parent;
  return pathname.replace(/\/[^/]*$/, "") || "/";
}
