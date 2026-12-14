import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import config from "../next.config";

/*
 * Files a server route needs that the build can't find by following imports, such as the serverless
 * Chromium that draws bill PDFs on Vercel. A route is named by a glob, and in a glob "[id]" means one
 * letter, i or d: with "/api/invoices/[id]/pdf" the browser files never went with the PDF route, and every
 * bill PDF on the live site failed with "The PDF couldn't be made just now".
 */
/*
 * Every width next/image lists becomes a separate resize on Cloudinary's free plan once a browser picks it;
 * Next's defaults list fifteen. Four cover every photo the pages show, and none is wider than an upload.
 */
describe("photo widths", () => {
  it("lists only the four widths the pages need, none wider than an uploaded photo", () => {
    expect(config.images?.imageSizes).toEqual([320]);
    expect(config.images?.deviceSizes).toEqual([640, 1280, 1600]);
    const source = readFileSync("src/components/photo-input.tsx", "utf8");
    const maxEdge = Number(source.match(/const MAX_EDGE = (\d+)/)?.[1]);
    expect(Math.max(...config.images!.deviceSizes!)).toBe(maxEdge);
  });
});

describe("files traced into server routes", () => {
  const includes = config.outputFileTracingIncludes ?? {};

  it("names routes with wildcards, never with a [segment] the glob would read as a set of letters", () => {
    for (const route of Object.keys(includes)) expect(route, route).not.toMatch(/[[\]]/);
  });

  it("sends the serverless Chromium's browser files with the bill PDF route", () => {
    const files = includes["/api/invoices/*/pdf"];
    expect(files).toEqual(["./node_modules/@sparticuz/chromium/bin/**"]);
    // what @sparticuz/chromium unpacks on Vercel: the browser, its fonts and graphics, and Amazon Linux's libraries
    for (const archive of ["chromium.br", "fonts.tar.br", "swiftshader.tar.br", "al2023.tar.br"])
      expect(existsSync(join("node_modules/@sparticuz/chromium/bin", archive)), archive).toBe(true);
    // and those packages load from node_modules at run time, where the files above sit beside them
    expect(config.serverExternalPackages).toEqual(expect.arrayContaining(["playwright-core", "@sparticuz/chromium"]));
  });
});
