import mongoose from "mongoose";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const uri = process.env.TEST_MONGODB_URI;

describe.skipIf(!uri)("A record's change history", () => {
  beforeAll(async () => {
    Object.assign(process.env, { MONGODB_URI: uri, APP_ORIGIN: "http://127.0.0.1:3000", AUTH_SECRET: "test-secret-".repeat(4) });
    await (await import("../src/lib/db/connect")).connectDB();
  });
  afterAll(async () => {
    await mongoose.disconnect();
  });

  it("still shows when an entry has no staff member", async () => {
    const { AuditLog } = await import("../src/lib/db/models");
    const { RecordHistory } = await import("../src/components/record-history");
    const target = String(new mongoose.Types.ObjectId());
    await AuditLog.create({ action: "service-area.update", target });
    await expect(RecordHistory({ target })).resolves.toBeTruthy();
  });
});
