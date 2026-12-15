// The cleanup module, served from the old origin. test-linux.mjs checks freshness.
import { readFileSync, writeFileSync } from "node:fs";

export const render = (src) =>
  "// GENERATED from linux-cleanup.js by node web/cloud/site/gen-linux-cleanup.mjs\n" +
  `export const CLEANUP = ${JSON.stringify(src + "\nawait cleanup();\n")};\n`;

const here = new URL("./src/", import.meta.url);
if (process.argv[1] === new URL(import.meta.url).pathname) {
  writeFileSync(new URL("linux-cleanup.gen.ts", here), render(readFileSync(new URL("linux-cleanup.js", here), "utf8")));
}
