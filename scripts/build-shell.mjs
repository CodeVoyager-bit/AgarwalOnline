// Builds public/shell.html: src/shell/shell.template.html with src/shell/shell.ts bundled into it
// (npm run build:shell). The output is committed, and tests/shell.test.ts fails when it is out of date.
import { build } from "esbuild";
import { readFileSync, writeFileSync } from "node:fs";

export async function shellHtml() {
  const out = await build({ entryPoints: ["src/shell/shell.ts"], bundle: true, minify: true, format: "iife", target: "es2020", write: false });
  const script = out.outputFiles[0].text.replace(/<\/script/gi, "<\\/script");
  return readFileSync("src/shell/shell.template.html", "utf8").replace("/*SCRIPT*/", () => script.trim());
}
if (process.argv[1]?.endsWith("build-shell.mjs")) writeFileSync("public/shell.html", await shellHtml());
