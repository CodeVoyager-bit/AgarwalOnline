import { afterAll, beforeAll, describe, expect, it } from "vitest";
import mongoose from "mongoose";

const uri = process.env.TEST_MONGODB_URI;

describe.skipIf(!uri)("the theme emails wear", () => {
  beforeAll(async () => {
    if (!uri?.includes("/ags_test")) throw Error("Isolated test database required");
    // the other tests run with the shop cache off (vitest.config.ts); here it must be on to show emails skip it
    Object.assign(process.env, { SHOP_CACHE_SECONDS: "60", MONGODB_URI: uri, APP_ORIGIN: "http://127.0.0.1:3000", AUTH_SECRET: "test-secret-".repeat(4) });
    await (await import("../src/lib/db/connect")).connectDB();
  });
  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  it("is the one saved at that moment", async () => {
    const { emailLook } = await import("../src/lib/email/look");
    const { codeEmail } = await import("../src/lib/email/templates");
    // written behind mongoose's back, as another server instance's save looks to this one
    const save = (theme: string) =>
      mongoose.connection.collection("systemsettings").updateOne({ key: "shop-storefront" }, { $set: { value: { theme } } }, { upsert: true });

    await save("bubblegum");
    const pink = await emailLook();
    expect(pink.theme.id).toBe("bubblegum");
    expect(codeEmail("123456", pink).html).toContain('bgcolor="#ffd6e8"');

    await save("bus");
    expect((await emailLook()).theme.id).toBe("bus");
  });
});
