import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import mongoose from "mongoose";
import { connectDB } from "../src/lib/db/connect";
import { Category, Product, User } from "../src/lib/db/models";
import { WishlistItem } from "../src/lib/engagement/models";
import { setWishlist } from "../src/lib/engagement/service";

// The heart says what the shopper wants (saved or not), not "toggle": a stale page used to remove
// what it meant to save, and two quick taps collided on the unique index.
const uri = process.env.TEST_MONGODB_URI;
describe.skipIf(!uri)("The wishlist heart", () => {
  let shopper: string, product: string;
  beforeAll(async () => {
    if (!uri?.includes("/ags_test")) throw Error("Isolated DB required");
    Object.assign(process.env, { MONGODB_URI: uri, APP_ORIGIN: "http://127.0.0.1:3000", AUTH_SECRET: "test-secret-".repeat(4) });
    await connectDB();
    for (const model of [User, Category, Product, WishlistItem]) await model.init();
  });
  beforeEach(async () => {
    for (const model of Object.values(mongoose.models)) await model.deleteMany({});
    shopper = String((await User.create({ name: "Asha", phone: "9000000171", roles: ["customer"] }))._id);
    const category = await Category.create({ slug: "stationery", name: { en: "Stationery", mr: "स्टेशनरी" } });
    product = String(
      (
        await Product.create({
          slug: "marker-set",
          name: { en: "Marker Set", mr: "मार्कर संच" },
          description: { en: "Markers", mr: "मार्कर" },
          categoryId: category._id,
          categorySlug: "stationery",
          status: "published",
        })
      )._id,
    );
  });
  afterAll(async () => {
    await mongoose.disconnect();
  });
  const saved = () => WishlistItem.countDocuments({ customerId: shopper, productId: product });

  it("saves once however often, and removes when asked, whatever it held before", async () => {
    expect(await setWishlist(shopper, product, true)).toBe(true);
    expect(await setWishlist(shopper, product, true)).toBe(true);
    expect(await saved()).toBe(1);
    expect(await setWishlist(shopper, product, false)).toBe(false);
    expect(await setWishlist(shopper, product, false)).toBe(false);
    expect(await saved()).toBe(0);
  });

  it("takes two taps at once without an error", async () => {
    expect(await Promise.all([setWishlist(shopper, product, true), setWishlist(shopper, product, true)])).toEqual([true, true]);
    expect(await saved()).toBe(1);
  });

  it("saves only what is in the shop, but always lets one be taken out", async () => {
    await setWishlist(shopper, product, true);
    await Product.updateOne({ _id: product }, { showToCustomers: false });
    await setWishlist(shopper, product, false);
    await expect(setWishlist(shopper, product, true)).rejects.toThrow("unavailable");
    expect(await saved()).toBe(0);
  });
});
