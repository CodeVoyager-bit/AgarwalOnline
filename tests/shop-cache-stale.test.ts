import { beforeAll, afterAll, describe, it, expect, vi } from "vitest";

// needs no database, unlike tests/shop-cache.integration.test.ts
describe("shop cache past its minute", () => {
  let shared: typeof import("../src/lib/db/shop-cache").shared;
  beforeAll(async () => {
    // the other tests run with it off (vitest.config.ts); this one needs it on
    process.env.SHOP_CACHE_SECONDS = "60";
    ({ shared } = await import("../src/lib/db/shop-cache"));
    // only the clock moves
    vi.useFakeTimers({ toFake: ["Date"] });
  });
  afterAll(() => {
    vi.useRealTimers();
  });
  const after = (seconds: number) => vi.setSystemTime(Date.now() + seconds * 1000);
  /** Lets a read that was started behind the page arrive. */
  const landed = () => new Promise((resolve) => setImmediate(resolve));

  it("shows the copy it has while one fresh read goes on behind the page", async () => {
    let reads = 0;
    const load = async () => ++reads;
    expect(await shared("late", load)).toBe(1);
    after(90);
    // two pages at once both get the old copy, and one read starts, not two
    expect(await Promise.all([shared("late", load), shared("late", load)])).toEqual([1, 1]);
    expect(reads).toBe(2);
    await landed();
    expect(await shared("late", load)).toBe(2);
    expect(reads).toBe(2);
  });

  it("waits for a fresh read once the copy is more than five minutes past its minute", async () => {
    let reads = 0;
    const load = async () => ++reads;
    await shared("old", load);
    after(60 + 5 * 60 + 1);
    expect(await shared("old", load)).toBe(2);
  });

  it("never shows stock past its five seconds", async () => {
    let reads = 0;
    const load = async () => ++reads;
    await shared("stock-late", load, 5);
    after(6);
    expect(await shared("stock-late", load, 5)).toBe(2);
  });

  it("shows stock up to the age its caller allows while one read goes on behind the page", async () => {
    let reads = 0;
    const load = async () => ++reads;
    await shared("stock-stale", load, 5, 30);
    after(10);
    // past its five seconds, two pages at once get the old copy and one read starts
    expect(await Promise.all([shared("stock-stale", load, 5, 30), shared("stock-stale", load, 5, 30)])).toEqual([1, 1]);
    expect(reads).toBe(2);
    await landed();
    expect(await shared("stock-stale", load, 5, 30)).toBe(2);
    // past the age it allows, the page waits for a fresh read
    after(31);
    expect(await shared("stock-stale", load, 5, 30)).toBe(3);
  });

  it("keeps the old copy when the fresh read fails, and tries again for the next page", async () => {
    expect(await shared("flaky", async () => "first")).toBe("first");
    after(90);
    expect(await shared("flaky", () => Promise.reject(Error("down")))).toBe("first");
    await landed();
    expect(await shared("flaky", async () => "second")).toBe("first");
    await landed();
    expect(await shared("flaky", async () => "third")).toBe("second");
  });
});

describe("one read at a time, and finished on Vercel", () => {
  let shared: typeof import("../src/lib/db/shop-cache").shared;
  beforeAll(async () => {
    process.env.SHOP_CACHE_SECONDS = "60";
    ({ shared } = await import("../src/lib/db/shop-cache"));
    vi.useFakeTimers({ toFake: ["Date"] });
  });
  afterAll(() => {
    vi.useRealTimers();
    delete (globalThis as Record<symbol, unknown>)[Symbol.for("@vercel/request-context")];
  });
  const after = (seconds: number) => vi.setSystemTime(Date.now() + seconds * 1000);
  const landed = () => new Promise((resolve) => setImmediate(resolve));

  it("pages that ask while a read is still going share it, even once its time is over", async () => {
    let reads = 0;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const load = async () => {
      reads++;
      await gate;
      return reads;
    };
    const first = shared("slow-db", load, 5);
    // a slow database: more pages arrive after the key's five seconds, and none starts a read of its own
    after(7);
    const second = shared("slow-db", load, 5);
    after(7);
    const third = shared("slow-db", load, 5);
    release();
    expect(await Promise.all([first, second, third])).toEqual([1, 1, 1]);
    expect(reads).toBe(1);
  });

  it("starts a new read once the one that was going has arrived", async () => {
    let reads = 0;
    const load = async () => ++reads;
    expect(await shared("then-again", load, 5)).toBe(1);
    after(6);
    expect(await shared("then-again", load, 5)).toBe(2);
  });

  it("tells Vercel to keep the copy awake for the read behind a page, once, and a failing read does not reject", async () => {
    const kept: Promise<unknown>[] = [];
    (globalThis as Record<symbol, unknown>)[Symbol.for("@vercel/request-context")] = {
      get: () => ({ waitUntil: (promise: Promise<unknown>) => kept.push(promise) }),
    };
    let reads = 0;
    const load = async () => {
      if (++reads === 2) throw new Error("the cluster is unreachable");
      return reads;
    };
    expect(await shared("kept-awake", load, 5, 30)).toBe(1);
    after(10);
    // two pages at once past the fresh time: both get the old copy, one read starts, one is kept awake for
    expect(await Promise.all([shared("kept-awake", load, 5, 30), shared("kept-awake", load, 5, 30)])).toEqual([1, 1]);
    expect(reads).toBe(2);
    expect(kept).toHaveLength(1);
    await landed();
    await expect(kept[0]).resolves.toBeUndefined();
    // the failed read was dropped; the old copy is still shown, and the next page tries again
    expect(await shared("kept-awake", load, 5, 30)).toBe(1);
    expect(reads).toBe(3);
  });
});
