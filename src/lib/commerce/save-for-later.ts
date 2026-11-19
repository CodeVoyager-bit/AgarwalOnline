import { connectDB } from "../db/connect";
import { ProductVariant } from "../db/models";
import { ensureSaved } from "../engagement/service";
import { CartLine } from "./models";
import { objectId } from "./service";

/**
 * "Save for later": the product goes to the shopper's Wishlist and the line leaves the basket.
 * It's saved first, so a failure never loses the item from both places.
 */
export async function saveForLater(customerId: string, variantInput: unknown) {
  const variantId = objectId.parse(variantInput);
  await connectDB();
  const line = await CartLine.findOne({ customerId, variantId }).select("quantity");
  if (!line) throw Error("This item is no longer in your basket.");
  const variant = await ProductVariant.findById(variantId).select("productId");
  if (!variant) throw Error("This item is no longer sold.");
  // the pack and how many come along, so Add on Saved puts back what was in the basket
  await ensureSaved(customerId, String(variant.productId), { variantId: variant._id, quantity: line.quantity });
  await CartLine.deleteOne({ customerId, variantId });
}
