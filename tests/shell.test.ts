import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
// @ts-expect-error a plain script, no types
import { shellHtml } from "../scripts/build-shell.mjs";

describe("the app's saved shell screen", () => {
  it("public/shell.html is built from its source (run: npm run build:shell)", async () => {
    expect(readFileSync("public/shell.html", "utf8")).toBe(await shellHtml());
  });
  it("is a single file: no script or style loaded from elsewhere, so the phone can save it whole", () => {
    const html = readFileSync("public/shell.html", "utf8");
    expect(html).not.toMatch(/<script[^>]+src=/);
    expect(html).not.toMatch(/<link[^>]+stylesheet/);
  });
});
