import mongoose, { Schema } from "mongoose";
import { clearsShopCache } from "../db/shop-cache";
import { hiddenAtFor, orderEnded } from "./incognito";
const ref = (name: string) => ({
  type: Schema.Types.ObjectId,
  ref: name,
  required: true,
});
const opts = { timestamps: true, strict: "throw" as const };
const addressSchema = new Schema(
  {
    customerId: ref("User"),
    name: { type: String, required: true },
    phone: { type: String, required: true },
    line: { type: String, required: true },
    landmark: String,
    pin: { type: String, required: true },
    areaId: ref("ServiceArea"),
    instructions: String,
    isDefault: { type: Boolean, default: false },
  },
  opts,
);
addressSchema.index({ customerId: 1 });
const cartSchema = new Schema(
  {
    customerId: ref("User"),
    variantId: ref("ProductVariant"),
    quantity: {
      type: Number,
      min: 1,
      max: 100,
      required: true,
      validate: Number.isSafeInteger,
    },
  },
  opts,
);
cartSchema.index({ customerId: 1, variantId: 1 }, { unique: true });
const guestCartSchema = new Schema(
  {
    tokenHash: { type: String, required: true, unique: true },
    lines: [
      {
        variantId: ref("ProductVariant"),
        quantity: {
          type: Number,
          min: 1,
          max: 100,
          required: true,
          validate: Number.isSafeInteger,
        },
        _id: false,
      },
    ],
    expiresAt: { type: Date, required: true },
  },
  opts,
);
guestCartSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
const settingSchema = new Schema(
  {
    key: { type: String, unique: true, required: true },
    value: { type: Schema.Types.Mixed, required: true },
    version: { type: Number, default: 0 },
  },
  opts,
);
const itemSchema = new Schema(
  {
    variantId: ref("ProductVariant"),
    name: { type: String, required: true },
    label: { type: String, required: true },
    quantity: { type: Number, required: true },
    pricePaise: { type: Number, required: true },
    linePaise: { type: Number, required: true },
    // set by packing (operations/packing.ts): what was ordered, and what didn't go in as ordered
    orderedQuantity: Number,
    unavailableQuantity: Number,
    substituteName: String,
    substituteQuantity: Number,
    // another shop that provided it, as it was when ordered: a later rename doesn't rewrite history
    providerId: { type: Schema.Types.ObjectId, ref: "Provider" },
    providerName: String,
    providerTown: String,
    // what the bill printed, kept when it is issued at delivery: a later change to the product's GST
    // rate, HSN code or MRP doesn't rewrite a bill already given (documents/line-facts.ts)
    billed: {
      mrpPaise: Number,
      hsnCode: String,
      gstRatePercent: Number,
      nameMr: String,
    },
    // set when that provider bills its items in its own name (decided at checkout, so a later switch
    // doesn't move an order's lines from one bill to another); missing means Agarwal bills it
    billedBy: { type: Schema.Types.ObjectId, ref: "Provider" },
  },
  { _id: false },
);
/** A provider's own bill on an order, issued at delivery with the provider's details as they were then. */
const providerBillSchema = new Schema(
  {
    providerId: { type: Schema.Types.ObjectId, ref: "Provider", required: true },
    number: { type: String, required: true },
    issuedAt: { type: Date, required: true },
    seller: {
      legalName: String,
      address: String,
      gstin: String,
      stateCode: String,
      registration: { type: String, enum: ["regular", "composition"] },
      style: String,
    },
  },
  { _id: false },
);
const orderSchema = new Schema(
  {
    customerId: ref("User"),
    number: { type: String, unique: true, required: true },
    idempotencyKey: { type: String, required: true },
    items: { type: [itemSchema], required: true },
    address: {
      name: String,
      phone: String,
      line: String,
      pin: String,
      instructions: String,
      areaName: String,
    },
    /**
     * The bill: who it's made out to when that isn't the delivery name (a business, another person), and from
     * delivery (when the bill is issued) the shop's details as they were then, so a later rename doesn't
     * rewrite bills already given. A new name after that re-issues the bill under a new number.
     */
    bill: {
      name: String,
      gstin: String,
      revision: { type: Number, default: 0 },
      issuedAt: Date,
      seller: { legalName: String, address: String, phone: String, gstin: String },
    },
    // bills of the providers that bill their items in their own name (bill-split.ts)
    providerBills: { type: [providerBillSchema], default: undefined },
    // set once Agarwal's bill has gone into a Tally file (lib/tally): when, and the bill as it was then
    tally: { fileAt: Date, number: String, totalPaise: Number },
    // the long secret code of the view-only bill link (/b/<code>), made the first time a bill is shared
    billShareToken: String,
    // orders placed for a chosen time slot, before 29 November 2026, still carry it; there are no slots now
    slotId: { type: Schema.Types.ObjectId },
    deliveryDate: String,
    deliveryWindow: String,
    subtotalPaise: Number,
    merchandiseSavingsPaise: { type: Number, default: 0 },
    promotionDiscountPaise: { type: Number, default: 0 },
    appliedPromotion: {
      promotionId: { type: Schema.Types.ObjectId, ref: "Promotion" },
      code: String,
      name: String,
      discountPaise: Number,
      // the offer's terms at checkout, so packing works it out again the same way even if the
      // owner edits the running offer later (older orders fall back to the offer as it is now)
      discountType: { type: String, enum: ["fixed", "percentage"] },
      discountValue: Number,
      maximumDiscountPaise: Number,
    },
    deliveryPaise: Number,
    totalPaise: Number,
    /** The total as placed, kept once packing takes items that weren't there off a cash bill. */
    originalTotalPaise: Number,
    /**
     * Paid online: what the items that weren't packed came to. The payment is left as it is; any
     * refund is made from the owner's Refunds page.
     */
    shortfallPaise: Number,
    orderStatus: {
      type: String,
      enum: ["placed", "confirmed", "cancelled", "completed"],
      default: "placed",
    },
    paymentStatus: {
      type: String,
      enum: ["pending", "paid", "failed", "partially-refunded", "refunded"],
      default: "pending",
    },
    fulfilmentStatus: {
      type: String,
      enum: ["unassigned", "picking", "packed", "ready"],
      default: "unassigned",
    },
    deliveryStatus: {
      type: String,
      enum: [
        "unassigned",
        "assigned",
        "out-for-delivery",
        "attempted",
        "delivered",
        "failed",
        "returned",
      ],
      default: "unassigned",
    },
    // "tab" was the family khata, removed 2026-10-16; kept so an older order still saves
    paymentMethod: { type: String, enum: ["cod", "razorpay", "tab"], required: true },
    codStatus: {
      type: String,
      enum: ["uncollected", "collected", "reconciled"],
      default: "uncollected",
    },
    assignedTo: { type: Schema.Types.ObjectId, ref: "User" },
    expiresAt: Date,
    // the Terms version ticked at checkout (src/lib/legal/version.ts); orders from before it was kept have none
    termsVersion: String,
    termsAcceptedAt: Date,
    // set when the buyer is in a family and did not keep the order private
    familyId: { type: Schema.Types.ObjectId, ref: "Family" },
    // who in the family it was for, as named when ordered; missing means everyone
    forPerson: {
      personId: Schema.Types.ObjectId,
      name: String,
      child: Boolean,
    },
    // an incognito order (incognito.ts): the shopper asked to keep it out of sight; it leaves their views
    // at `hiddenAt`, set below the moment it ends. Staff still see it.
    incognito: Boolean,
    hiddenAt: Date,
  },
  opts,
);
// Every way an order ends (delivered, brought back, cancelled by the shopper, staff or an expired payment)
// saves the order, so this one place starts the clock of an incognito order.
orderSchema.pre("save", function () {
  if (this.incognito && !this.hiddenAt && orderEnded(this)) this.hiddenAt = hiddenAtFor();
});
orderSchema.index({ customerId: 1, idempotencyKey: 1 }, { unique: true });
orderSchema.index(
  { familyId: 1, createdAt: -1 },
  { partialFilterExpression: { familyId: { $exists: true } } },
);
orderSchema.index({ customerId: 1, createdAt: -1 });
orderSchema.index({ assignedTo: 1, deliveryStatus: 1 });
// "Often bought together" on the product page reads the recent orders with a product in them
orderSchema.index({ "items.variantId": 1, createdAt: -1 });
orderSchema.index({ billShareToken: 1 }, { unique: true, sparse: true });
// the monthly "Provider bills" export for the CA
orderSchema.index({ "providerBills.issuedAt": 1 }, { sparse: true });
// the Tally page: bills since the start date, and the bills in each file made
orderSchema.index({ "bill.issuedAt": 1 }, { sparse: true });
orderSchema.index({ "tally.fileAt": 1 }, { sparse: true });
const reservationSchema = new Schema(
  {
    orderId: ref("Order"),
    variantId: ref("ProductVariant"),
    quantity: { type: Number, required: true },
    status: {
      type: String,
      enum: ["active", "consumed", "released"],
      default: "active",
    },
    expiresAt: Date,
  },
  opts,
);
reservationSchema.index({ orderId: 1, variantId: 1 }, { unique: true });
reservationSchema.index({ status: 1, expiresAt: 1 });
const movementSchema = new Schema(
  {
    variantId: ref("ProductVariant"),
    orderId: { type: Schema.Types.ObjectId, ref: "Order" },
    actorId: ref("User"),
    quantity: Number,
    kind: {
      type: String,
      enum: ["reserve", "release", "sale", "adjust"],
      required: true,
    },
    at: { type: Date, default: Date.now },
  },
  { strict: "throw" },
);
const timelineSchema = new Schema(
  {
    orderId: ref("Order"),
    actorId: ref("User"),
    dimension: String,
    previous: String,
    next: String,
    notes: String,
    at: { type: Date, default: Date.now },
  },
  { strict: "throw" },
);
timelineSchema.index({ orderId: 1, at: 1 });
const sequenceSchema = new Schema({
  key: { type: String, unique: true },
  value: { type: Number, default: 0 },
});
export const Address =
  mongoose.models.Address || mongoose.model("Address", addressSchema);
export const CartLine =
  mongoose.models.CartLine || mongoose.model("CartLine", cartSchema);
export const GuestCart =
  mongoose.models.GuestCart || mongoose.model("GuestCart", guestCartSchema);
// delivery rules and tax details are kept in memory for a minute (shop-cache.ts)
clearsShopCache(settingSchema);
export const SystemSetting =
  mongoose.models.SystemSetting ||
  mongoose.model("SystemSetting", settingSchema);
export const Order =
  mongoose.models.Order || mongoose.model("Order", orderSchema);
export const InventoryReservation =
  mongoose.models.InventoryReservation ||
  mongoose.model("InventoryReservation", reservationSchema);
export const InventoryMovement =
  mongoose.models.InventoryMovement ||
  mongoose.model("InventoryMovement", movementSchema);
export const OrderTimelineEvent =
  mongoose.models.OrderTimelineEvent ||
  mongoose.model("OrderTimelineEvent", timelineSchema);
export const Sequence =
  mongoose.models.Sequence || mongoose.model("Sequence", sequenceSchema);
