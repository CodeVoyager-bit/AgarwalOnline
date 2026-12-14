/**
 * Incognito orders (what Swiggy calls Incognito Mode): an order the shopper wants out of sight on a
 * phone or an account other people use. It is placed, packed, tracked and billed like any order, and
 * it stays open to the shopper while it is on its way. PRIVATE_ORDER_HOURS after it ends (delivered,
 * brought back, cancelled) it leaves everything the shopper sees: the order list, the order page, the
 * account page, the bill link from the account, support and "Buy again". While it is open it also
 * stays out of Buy again, suggestions, the bell and family spend, and its messages say nothing about
 * what it holds.
 *
 * Hidden is not deleted: the shop keeps the order like every other (bills and tax records must be
 * kept), and staff see it as usual with an Incognito mark so the bag stays plain.
 *
 * Pure, so the order model, the pages and the tests share it.
 */
export const PRIVATE_ORDER_HOURS = 3;

/** When a private order that ends now leaves the shopper's views. */
export const hiddenAtFor = (ended = new Date()) => new Date(ended.getTime() + PRIVATE_ORDER_HOURS * 3_600_000);

/** Whether an order has ended for good: delivered, brought back to the shop, or cancelled. */
export const orderEnded = (order: { orderStatus?: string; deliveryStatus?: string }) =>
  order.orderStatus === "cancelled" ||
  order.orderStatus === "completed" ||
  order.deliveryStatus === "delivered" ||
  order.deliveryStatus === "returned";

/**
 * Spread into any Order query that shows shoppers their own orders. It leaves out a private order once
 * its time is up (`hiddenAt` is only ever set on those, so every other order, and a private one still
 * open, passes).
 */
export const shopperSees = (now = new Date()) => ({ hiddenAt: { $not: { $lte: now } } });

/** Spread into queries that learn from a shopper's past orders (Buy again, suggestions): private ones never count. */
export const notPrivate = { incognito: { $ne: true } } as const;
