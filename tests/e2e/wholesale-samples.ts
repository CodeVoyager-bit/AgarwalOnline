import mongoose from "mongoose";
import { connectDB } from "../../src/lib/db/connect";
import { User } from "../../src/lib/db/models";
import { SystemSetting } from "../../src/lib/commerce/models";
import { billLinkCode, makeBill, makeReturn, markWrong } from "../../src/lib/wholesale/bills";
import { makeInvite } from "../../src/lib/wholesale/invites";
import { saveItem } from "../../src/lib/wholesale/items";
import { addEntry } from "../../src/lib/wholesale/khata-service";
import { addOrder, answerOrder, orderById, sendOrder } from "../../src/lib/wholesale/orders";
import { addPerson, saveShop, saveShopRate, saveTerms, shopById } from "../../src/lib/wholesale/shops";

/**
 * npx tsx tests/e2e/wholesale-samples.ts <owner id> <buyer id> <buyer mobile>, with MONGODB_URI set to the test database:
 * everything the layout check opens on wholesale's pages, made by the real services: long names, udhaar, a return, an order the shop must answer.
 * Prints where each page's sample is.
 */
async function wholesaleSamples(ownerId: string, buyer: { id: string; phone: string }) {
  const id = () => crypto.randomUUID();
  await SystemSetting.updateOne({ key: "shop-wholesale" }, { $set: { value: { mode: "live", open: true, limitPercent: 10, minimum: 50000 } } }, { upsert: true });
  await User.updateOne({ _id: buyer.id }, { phoneVerified: true });
  const item = async (input: Record<string, unknown>) => (await saveItem(ownerId, null, { unit: "piece", step: 1, slabs: [], ...input })).id;
  const pens = await item({ name: "Reynolds 045 fine carbure ball pens, blue, box of ten for schools and offices", unit: "dozen", unitNote: "of 12 pens", category: "Pens", mrpPaise: 12000, slabs: [{ minQuantity: 1, pricePaise: 10000 }, { minQuantity: 10, pricePaise: 9500 }, { minQuantity: 50, pricePaise: 9000 }], gstRatePercent: 18, hsnCode: "9608", shortCode: "RP1", costPaise: 8200 });
  const books = await item({ name: "Classmate notebook 172 pages", category: "Notebooks", step: 6, mrpPaise: 6000, slabs: [{ minQuantity: 12, pricePaise: 4800 }], gstRatePercent: 0, hsnCode: "4820" });
  await item({ name: "Camlin geometry box", category: "School", mrpPaise: 18000 });
  const { id: shopId } = await saveShop(ownerId, null, { name: "Shree Sai Stationery & General Stores", kind: "stationery", ownerName: "Sunil Shah", phones: `${buyer.phone}, 9811100021`, address: "Shop 4, Main Road, near the ST stand", town: "Nagothane", pin: "402106", gstin: "27AAPFU0939F1ZV", notes: "Pays on the 5th" });
  await saveTerms(ownerId, { shopId, creditLimitPaise: 5000000, creditDays: 15, discountPercent: 2 });
  await saveShopRate(ownerId, { shopId, itemId: books, ratePaise: 4600 });
  await addPerson(ownerId, { shopId, phone: buyer.phone });
  await saveShop(ownerId, null, { name: "Om General Stores", phones: "9811100022", town: "Roha" });
  await addEntry(ownerId, { shopId, requestId: id(), kind: "opening", amountPaise: 1250000, days: 0, note: "From the old khata book" });
  const sale = await makeBill(ownerId, { requestId: id(), shopId, lines: [{ itemId: pens, name: "pens", quantity: 12, ratePaise: 9310 }, { itemId: books, name: "books", quantity: 24, ratePaise: 4600 }], paid: [{ method: "cash", amountPaise: 100000 }], sent: true, note: "Two boxes, by Ramesh’s tempo", totalPaise: 222100 });
  await makeReturn(ownerId, { requestId: id(), billId: sale.id, lines: [{ lineId: sale.lines[1].id, quantity: 2 }], back: "khata", note: "Covers torn" });
  const walkIn = await makeBill(ownerId, { requestId: id(), lines: [{ itemId: pens, name: "pens", quantity: 1, ratePaise: 10000 }], paid: [{ method: "upi", amountPaise: 10000 }], totalPaise: 10000 });
  await markWrong(ownerId, { billId: walkIn.id, reason: "Typed one dozen, gave two" });
  await addEntry(ownerId, { shopId, requestId: id(), kind: "payment", method: "upi", amountPaise: 300000 });
  const shop = (await shopById(shopId))!;
  const lines = [{ itemId: pens, quantity: 10 }, { itemId: books, quantity: 24 }, { name: "Blue chart paper, the thick one from last time", quantity: 20, unit: "piece" }];
  // one answered, which the shop has to say OK to, and one that has just come in
  const asked = await sendOrder(buyer.id, shop, "live", { requestId: id(), lines, note: "Need it before Saturday", ifMissing: "call" });
  const open = (await orderById(asked.id))!;
  await answerOrder(ownerId, {
    orderId: open.id,
    turn: open.turn,
    lines: open.lines.map((line, index) => ({ lineId: line.id, answer: (["have", "only", "have"] as const)[index], quantity: index === 1 ? 12 : undefined, ratePaise: index === 2 ? 800 : undefined })),
    added: [{ name: "Brown paper rolls", unit: "roll", quantity: 2, ratePaise: 15000 }],
    reply: "Packed by 4 pm",
  });
  const fresh = await addOrder(ownerId, { requestId: id(), shopId, lines: lines.slice(0, 2), ifMissing: "send" });
  const invite = await makeInvite(ownerId, { note: "Pen shop, Roha" });
  return {
    "/admin/wholesale/items/[id]": `/admin/wholesale/items/${pens}`,
    "/admin/wholesale/shops/[id]": `/admin/wholesale/shops/${shopId}`,
    "/admin/wholesale/bills/[id]": `/admin/wholesale/bills/${sale.id}`,
    "/admin/wholesale/orders/[id]": `/admin/wholesale/orders/${fresh.id}`,
    "/wholesale/orders/[id]": `/wholesale/orders/${asked.id}`,
    "/wholesale/bills/[id]": `/wholesale/bills/${sale.id}`,
    "/wholesale/invite/[code]": `/wholesale/invite/${invite.code}`,
    "/wb/[code]": `/wb/${await billLinkCode(sale.id)}`,
    order: `/admin/wholesale/bill?shop=${shopId}`,
  };
}

async function main() {
  if (!process.env.MONGODB_URI?.startsWith("mongodb://127.0.0.1:27028/ags_test")) throw Error("Only for the local test database");
  const [owner, buyer, phone] = process.argv.slice(2);
  await connectDB();
  console.log(`SAMPLES ${JSON.stringify(await wholesaleSamples(owner, { id: buyer, phone }))}`);
  await mongoose.disconnect();
  process.exit(0);
}
void main();
