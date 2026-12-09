import { afterAll, beforeAll, describe, expect, it } from "vitest";
import mongoose from "mongoose";
import { connectDB } from "../src/lib/db/connect";
import { Category, InventoryItem, Product, ProductVariant } from "../src/lib/db/models";
import { GET } from "../src/app/api/catalog/all/route";

const uri = process.env.TEST_MONGODB_URI;
const ask = (tag?: string) =>
  GET(new Request("http://127.0.0.1:3000/api/catalog/all", { headers: tag ? { "if-none-match": tag } : {} }));

describe.skipIf(!uri)("the catalogue file's ETag", () => {
  beforeAll(async () => {
    if (!uri?.includes("/ags_test")) throw Error("Isolated test database required");
    Object.assign(process.env, { MONGODB_URI: uri, APP_ORIGIN: "http://127.0.0.1:3000", AUTH_SECRET: "test-secret-".repeat(4) });
    await connectDB();
    await mongoose.connection.dropDatabase();
    const category = await Category.create({ slug: "staples", name: { en: "Staples", mr: "धान्य" } });
    const product = await Product.create({
      slug: "etag-rice",
      name: { en: "Basmati Rice", mr: "बासमती तांदूळ" },
      description: { en: "Rice", mr: "तांदूळ" },
      categoryId: category._id,
      categorySlug: "staples",
      status: "published",
    });
    const variant = await ProductVariant.create({
      productId: product._id,
      sku: "etag-rice",
      label: "1 kg",
      unit: "kg",
      packQuantity: 1,
      pricePaise: 10000,
      mrpPaise: 12000,
    });
    await InventoryItem.create({ variantId: variant._id, onHand: 10, reserved: 0 });
  });
  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  it("is the same for the same shop, and holds no clock of its own", async () => {
    const first = await ask();
    const second = await ask();
    expect(first.status).toBe(200);
    expect(first.headers.get("etag")).toMatch(/^W\/"[\w-]{22}"$/);
    expect(second.headers.get("etag")).toBe(first.headers.get("etag"));
    const body = await first.json();
    expect(body.items).toHaveLength(1);
    expect(body).not.toHaveProperty("at");
  });

  it("answers 304 with no body to a phone that holds the current copy, and a full copy to any other", async () => {
    const etag = (await ask()).headers.get("etag")!;
    const same = await ask(etag);
    expect(same.status).toBe(304);
    expect(await same.text()).toBe("");
    expect(same.headers.get("etag")).toBe(etag);
    expect(same.headers.get("cache-control")).toContain("s-maxage=30");
    // a browser may send it without the weak mark, or among others
    expect((await ask(etag.replace(/^W\//, ""))).status).toBe(304);
    expect((await ask(`"old", ${etag}`)).status).toBe(304);
    expect((await ask('W/"not-this-one"')).status).toBe(200);
  });

  it("changes when a price does, so a phone is never held to the old one", async () => {
    const before = (await ask()).headers.get("etag")!;
    await ProductVariant.updateOne({ sku: "etag-rice" }, { pricePaise: 11000 });
    const after = await ask(before);
    expect(after.status).toBe(200);
    expect(after.headers.get("etag")).not.toBe(before);
    expect((await after.json()).items[0].variants[0].pricePaise).toBe(11000);
  });
});
