import mongoose, { Schema } from "mongoose";
import { KHATA_KINDS } from "./khata";
import { ORDER_STATES, PAY_WAY_VALUES, SHOP_KINDS, SHOP_STATES, UNIT_VALUES } from "./words";

/*
 * Wholesale's own records. Nothing here is a product, an order or a bill of Agarwal Online, and only the files
 * in this folder may open them (tests/wholesale-one-door.test.ts), so wholesale can't show up in the shop's
 * pages, stock, sales or Tally file by mistake. Pages ask the services beside this file.
 *
 * `test` is set when a thing is made (in Testing, or for a test shop) and never changes, except that an owner
 * can keep a test item. Clearing test data deletes by that mark and by nothing else.
 */
const opts = { timestamps: true, strict: "throw" as const };
const ref = (name: string) => ({ type: Schema.Types.ObjectId, ref: name });
const must = (name: string) => ({ ...ref(name), required: true });
const paise = { type: Number, validate: (value: number | null | undefined) => value == null || Number.isSafeInteger(value) };
const count = { type: Number, min: 1, max: 100000, validate: Number.isSafeInteger };
const test = { type: Boolean, immutable: true };

const itemSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    nameMr: { type: String, trim: true, maxlength: 120 },
    /** The photo's address; a copied item uses the product's own photo file. */
    photo: { type: String, maxlength: 500 },
    category: { type: String, trim: true, maxlength: 60 },
    /** What one is. Rate, MRP and quantity are all for that, so a rate quoted by the dozen stays exact. */
    unit: { type: String, enum: UNIT_VALUES, default: "piece" },
    unitNote: { type: String, trim: true, maxlength: 40 },
    mrpPaise: { ...paise, min: 1 },
    step: { ...count, max: 1000, default: 1 },
    /** The normal rate, by quantity. Empty until someone sets it. */
    slabs: [{ _id: false, minQuantity: { ...count, required: true }, pricePaise: { ...paise, required: true, min: 1 } }],
    gstRatePercent: { type: Number, min: 0, max: 100 },
    hsnCode: String,
    tallyName: { type: String, trim: true, maxlength: 100 },
    /** Typed at the counter instead of the name: "RP1". */
    shortCode: { type: String, trim: true, uppercase: true, maxlength: 20 },
    barcode: { type: String, trim: true, maxlength: 40 },
    available: { type: Boolean, default: true },
    // for the owner's eyes: a query has to ask for these by name
    costPaise: { ...paise, min: 0, select: false },
    lowestPaise: { ...paise, min: 1 },
    /** The Agarwal Online pack it was copied from, so copying again skips it. */
    copiedFrom: { type: Schema.Types.ObjectId },
    test: { type: Boolean },
    createdBy: ref("User"),
  },
  opts,
);
itemSchema.index({ name: 1 });
itemSchema.index({ shortCode: 1 }, { unique: true, partialFilterExpression: { shortCode: { $exists: true } } });
itemSchema.index({ copiedFrom: 1 }, { unique: true, partialFilterExpression: { copiedFrom: { $exists: true } } });

const shopSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    kind: { type: String, enum: SHOP_KINDS.map((kind) => kind.value) },
    ownerName: { type: String, trim: true, maxlength: 80 },
    /** Mobile numbers staff find it by; the first gets its bills. One number belongs to one shop. */
    phones: { type: [String], default: undefined },
    /** The accounts that may sign in for it. One account buys for one shop. */
    people: { type: [Schema.Types.ObjectId], default: undefined },
    /** Someone with this shop's own number who asked to buy for it, until an owner says yes. */
    asking: ref("User"),
    address: { type: String, trim: true, maxlength: 300 },
    town: { type: String, trim: true, maxlength: 60 },
    pin: String,
    gstin: String,
    photoId: ref("Evidence"),
    status: { type: String, enum: SHOP_STATES, default: "approved" },
    /** Told to the shop when it is declined or paused. */
    reason: { type: String, maxlength: 300 },
    decidedBy: ref("User"),
    decidedAt: Date,
    /** Udhaar: 0 means it pays for each bill at once. */
    creditLimitPaise: { ...paise, min: 0, default: 0 },
    creditDays: { type: Number, min: 0, max: 120, default: 0, validate: Number.isSafeInteger },
    /** The owner's yes to one more bill on udhaar; the next one uses it up. */
    allowNext: Boolean,
    /** Off every normal rate, for a loyal shop. */
    discountPercent: { type: Number, min: 0, max: 50, default: 0 },
    /** Seen by staff, never by the shop. */
    notes: { type: String, maxlength: 1000 },
    /** Counts up with every bill and khata entry, so two at once can't both use the same limit. */
    turn: { type: Number, default: 0 },
    test,
    createdBy: ref("User"),
  },
  opts,
);
// "phones.0" exists: a shop with no number yet has nothing to clash on
shopSchema.index({ phones: 1 }, { unique: true, partialFilterExpression: { "phones.0": { $exists: true } } });
shopSchema.index({ people: 1 }, { unique: true, partialFilterExpression: { "people.0": { $exists: true } } });
shopSchema.index({ name: 1 });

/** One shop's own rate for one item. `test`: kept from a test bill, so it goes when test data is cleared. */
const shopRateSchema = new Schema(
  { shopId: must("WholesaleShop"), itemId: must("WholesaleItem"), ratePaise: { ...paise, required: true, min: 1 }, setBy: must("User"), test: Boolean },
  opts,
);
shopRateSchema.index({ shopId: 1, itemId: 1 }, { unique: true });
shopRateSchema.index({ itemId: 1 });

const inviteSchema = new Schema(
  {
    code: { type: String, required: true, unique: true },
    /** Only this number can register; none on a link to share. */
    phone: String,
    /** The shop already on our list it is for. */
    shopId: ref("WholesaleShop"),
    /** The shop's name or a note, so the owner can tell links apart. */
    note: { type: String, trim: true, maxlength: 80 },
    sentBy: must("User"),
    expiresAt: { type: Date, required: true },
    usedBy: ref("User"),
    usedAt: Date,
    cancelledAt: Date,
    /** Deleted 90 days after it ends unused, so numbers of people who never joined aren't kept. */
    removeAt: { type: Date, expires: 0 },
    test,
  },
  opts,
);
// one open invitation for a number
inviteSchema.index({ phone: 1 }, { unique: true, partialFilterExpression: { phone: { $exists: true }, open: true } });
inviteSchema.add({ open: { type: Boolean, default: true } });
inviteSchema.index({ createdAt: -1 });

const orderLineSchema = new Schema({
  itemId: ref("WholesaleItem"),
  /** As it was when ordered. An item written in words has only its name. */
  name: { type: String, required: true, trim: true, maxlength: 120 },
  unit: { type: String, enum: UNIT_VALUES, default: "piece" },
  unitNote: String,
  mrpPaise: paise,
  quantity: { ...count, required: true },
  /** The shop's rate when it ordered; none for an item written in words. */
  ratePaise: paise,
  /** Put on the order by staff when they answered. */
  added: Boolean,
  answer: { type: String, enum: ["have", "only", "none"] },
  answerQuantity: { type: Number, min: 0, max: 100000 },
  answerRatePaise: paise,
});
const orderSchema = new Schema(
  {
    number: { type: String, required: true, unique: true },
    shopId: must("WholesaleShop"),
    /** Who sent it: one of the shop's people, or staff for a call, a WhatsApp or a paper list. */
    by: must("User"),
    byStaff: Boolean,
    lines: [orderLineSchema],
    photoId: ref("Evidence"),
    note: { type: String, trim: true, maxlength: 500 },
    ifMissing: { type: String, enum: ["send", "call"], default: "send" },
    status: { type: String, enum: ORDER_STATES, default: "sent" },
    /** What the shop is told with the answer. */
    reply: { type: String, trim: true, maxlength: 300 },
    answeredBy: ref("User"),
    answeredAt: Date,
    agreedAt: Date,
    cancelledBy: ref("User"),
    billId: ref("WholesaleBill"),
    /** Goes up with every change; an answer made from an older copy is refused. */
    turn: { type: Number, default: 0 },
    requestId: { type: String, required: true, unique: true },
    test,
  },
  opts,
);
orderSchema.index({ status: 1, createdAt: -1 });
orderSchema.index({ shopId: 1, createdAt: -1 });

const billLineSchema = new Schema(
  {
    itemId: ref("WholesaleItem"),
    name: { type: String, required: true },
    nameMr: String,
    unit: { type: String, enum: UNIT_VALUES, required: true },
    unitNote: String,
    quantity: { ...count, required: true },
    ratePaise: { ...paise, required: true, min: 1 },
    mrpPaise: paise,
    hsnCode: String,
    gstRatePercent: { type: Number, required: true },
    tallyName: String,
    /** The normal rate then, and what this shop would have got had nobody typed another. */
    normalPaise: paise,
    usualPaise: paise,
    /** Typed in by hand instead of picked from the list. */
    typed: Boolean,
    /** On a return: which line of the bill came back. */
    lineId: Schema.Types.ObjectId,
  },
);
/** Everything printed is copied on, so changing an item, a shop or our details never changes a paper already given. */
const billSchema = new Schema(
  {
    kind: { type: String, enum: ["bill", "return"], required: true },
    number: { type: String, required: true, unique: true },
    /** From the counter page, so pressing Save twice makes one bill. */
    requestId: { type: String, required: true, unique: true },
    shopId: ref("WholesaleShop"),
    buyer: { name: String, phone: String, address: String, gstin: String },
    seller: { legalName: { type: String, required: true }, address: String, phone: String, email: String, gstin: String, stateCode: String },
    lines: [billLineSchema],
    subtotalPaise: { ...paise, required: true },
    lessPaise: { ...paise, default: 0 },
    roundPaise: { ...paise, default: 0 },
    totalPaise: { ...paise, required: true, min: 0 },
    /** Taken with the bill, or given back with a return. The rest is on udhaar. */
    paid: [{ _id: false, method: { type: String, enum: PAY_WAY_VALUES, required: true }, amountPaise: { ...paise, required: true, min: 1 } }],
    udhaarPaise: { ...paise, default: 0 },
    dueAt: Date,
    /** What the shop owed before this bill, for the print. */
    beforePaise: paise,
    /** "Given at the shop", or sent to them. */
    sent: Boolean,
    /** How often the counter had to send it before it got through. */
    waited: Number,
    note: { type: String, trim: true, maxlength: 200 },
    orderId: ref("WholesaleOrder"),
    /** Goes up with every return, so two returns at once can't both take back the same goods. */
    returns: { type: Number, default: 0 },
    /** On a return: the bill the goods were on. */
    returnOf: ref("WholesaleBill"),
    returnOfNumber: String,
    by: must("User"),
    byName: String,
    /** Staff say it is wrong and why; it waits for the owner to cancel it. */
    wrong: { reason: String, by: ref("User"), at: Date },
    cancelled: { reason: String, by: ref("User"), at: Date },
    /** Opens this one bill for whoever has the link. */
    shareToken: { type: String },
    test,
  },
  opts,
);
billSchema.index({ createdAt: -1 });
billSchema.index({ shopId: 1, createdAt: -1 });
billSchema.index({ returnOf: 1 }, { partialFilterExpression: { returnOf: { $exists: true } } });
billSchema.index({ shareToken: 1 }, { unique: true, partialFilterExpression: { shareToken: { $exists: true } } });

const khataSchema = new Schema(
  {
    shopId: must("WholesaleShop"),
    kind: { type: String, enum: KHATA_KINDS, required: true },
    amountPaise: { type: Number, required: true, validate: (value: number) => Number.isSafeInteger(value) && value !== 0 },
    at: { type: Date, default: Date.now },
    dueAt: Date,
    billId: ref("WholesaleBill"),
    /** The bill this money or these goods clear first. */
    clearsId: ref("WholesaleBill"),
    method: { type: String, enum: PAY_WAY_VALUES },
    note: { type: String, maxlength: 200 },
    by: must("User"),
    byName: String,
    /** From the form, so a double tap records one payment. */
    requestId: String,
    test,
  },
  opts,
);
khataSchema.index({ shopId: 1, at: 1 });
khataSchema.index({ at: -1 });
// a bill, what was paid with it, and its cancelling go in once each
khataSchema.index({ billId: 1, kind: 1 }, { unique: true, partialFilterExpression: { billId: { $exists: true } } });
khataSchema.index({ requestId: 1 }, { unique: true, partialFilterExpression: { requestId: { $exists: true } } });

const model = (name: string, schema: Schema) => mongoose.models[name] || mongoose.model(name, schema);
export const WholesaleItem = model("WholesaleItem", itemSchema);
export const WholesaleShop = model("WholesaleShop", shopSchema);
export const WholesaleShopRate = model("WholesaleShopRate", shopRateSchema);
export const WholesaleInvite = model("WholesaleInvite", inviteSchema);
export const WholesaleOrder = model("WholesaleOrder", orderSchema);
export const WholesaleBill = model("WholesaleBill", billSchema);
export const WholesaleKhata = model("WholesaleKhata", khataSchema);
/** Every collection that can hold test data, for counting and clearing it. */
export const TESTABLE = { items: WholesaleItem, orders: WholesaleOrder, bills: WholesaleBill, khata: WholesaleKhata, invitations: WholesaleInvite, rates: WholesaleShopRate };
