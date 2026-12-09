import { afterEach, describe, expect, it, vi } from "vitest";

// needs no database: the queries file only reads these two settings when it loads
async function windows(fresh?: string, stale?: string) {
  vi.resetModules();
  for (const [name, value] of [["STOCK_FRESH_SECONDS", fresh], ["STOCK_STALE_SECONDS", stale]] as const)
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  const { STOCK_FRESH_SECONDS, STOCK_STALE_SECONDS } = await import("../src/lib/catalog/queries");
  return [STOCK_FRESH_SECONDS, STOCK_STALE_SECONDS];
}
afterEach(() => {
  delete process.env.STOCK_FRESH_SECONDS;
  delete process.env.STOCK_STALE_SECONDS;
});

describe("how old a stock count a page may show", () => {
  it("is 5 seconds fresh and up to 30 seconds old while a new read goes on, unless set", async () => {
    expect(await windows()).toEqual([5, 30]);
    expect(await windows("10", "45")).toEqual([10, 45]);
  });
  it("0 for the stale time makes every page past the fresh time wait for a fresh read", async () => {
    expect(await windows("5", "0")).toEqual([5, 5]);
  });
  it("ignores what isn't a number, caps what is absurd, and never lets the stale time be shorter than the fresh one", async () => {
    expect(await windows("soon", "")).toEqual([5, 30]);
    expect(await windows("-3", "-1")).toEqual([5, 30]);
    expect(await windows("9999", "99999")).toEqual([60, 300]);
    expect(await windows("20", "10")).toEqual([20, 20]);
  });
});
