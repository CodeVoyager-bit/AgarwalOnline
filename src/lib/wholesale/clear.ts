import { WholesaleItem, WholesaleKhata, WholesaleBill, WholesaleInvite, WholesaleOrder, WholesaleShopRate } from "./models";
import { note, Plain, recordId, together, worker } from "./staff";
import { testCounts } from "./switches";
import { Sequence } from "../commerce/models";

/** The word an owner types before test data goes. */
export const CLEAR_WORD = "CLEAR";

/** Makes a test item real, so it stays when the test data is cleared. */
export async function keepItems(actorId: string, itemIds: string[] | "all") {
  const actor = await worker(actorId, "settings:write");
  const { modifiedCount } = await WholesaleItem.updateMany(
    { test: true, ...(itemIds === "all" ? {} : { _id: { $in: itemIds.map((id) => recordId.parse(id)) } }) },
    { $unset: { test: "" } },
  );
  await note(actor.id, "item.keep", "items", { kept: modifiedCount });
  return modifiedCount;
}

/**
 * Deletes what carries the TEST mark, and nothing else: every filter here is that mark. Shops, settings and
 * anything real stay. `counts` is what the page showed; if that has changed since, it stops and shows again.
 */
export async function clearTestData(actorId: string, input: { word: unknown; total: number }) {
  const actor = await worker(actorId, "settings:write");
  if (String(input.word ?? "").trim().toUpperCase() !== CLEAR_WORD) throw new Plain(`Type ${CLEAR_WORD} to confirm.`);
  const counts = await testCounts();
  const total = Object.values(counts).reduce((sum, count) => sum + count, 0);
  if (total !== input.total) throw new Plain("The test data has changed since this page opened. Look at the new count and try again.");
  if (!total) throw new Plain("There is no test data to clear.");
  await together(async (session) => {
    const gone = await WholesaleItem.find({ test: true }).select("_id").session(session).lean<{ _id: unknown }[]>();
    for (const model of [WholesaleBill, WholesaleKhata, WholesaleOrder, WholesaleInvite, WholesaleItem]) await model.deleteMany({ test: true }, { session });
    // a shop's own rate goes with its item
    await WholesaleShopRate.deleteMany({ $or: [{ test: true }, { itemId: { $in: gone.map((item) => item._id) } }] }, { session });
    // practice numbers start from 1 again; the real series are other keys
    await Sequence.deleteMany({ key: { $in: ["wholesale:TEST", "wholesale:TEST-R", "wholesale:order-test"] } }, { session });
    await note(actor.id, "test.clear", "test", counts, session);
  });
  return { total };
}
