#!/usr/bin/env bun
// ci: web-runner order=421 runner=bun
// The address of a .tex file (entry-url.ts) in each kind of build: the LaTeX editor's page where the site has it, the
// page of code files, which shows its source, where it hasn't. No browser.
//   bun web/workspace/test-entry-url.mjs
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";

const urlIn = async (define) => {
  const r = await Bun.build({ entrypoints: [join(import.meta.dir, "entry-url.ts")], target: "browser", format: "esm", define });
  const { entryUrl } = await import("data:text/javascript;base64," + Buffer.from(await r.outputs[0].text()).toString("base64"));
  return entryUrl({ kind: "file", path: "/paper.tex", fid: "f1" });
};
const T = "true", F = "false", LATEX = "/?tex=f1", CODE = "/?code=f1";
let failed = 0;
for (const [name, define, want] of [
  ["a bundle that isn't told", {}, LATEX],
  ["a site with the editor", { __SB_TEX_EDITOR__: T }, LATEX],
  ["a site without it", { __SB_TEX_EDITOR__: F }, CODE],
]) {
  const got = await urlIn(define), good = isDeepStrictEqual(got, want);
  if (!good) failed++;
  console.log(`${good ? "ok  " : "FAIL"} ${name}: a .tex file is at ${want}${good ? "" : `, got ${got}`}`);
}
console.log(failed ? `${failed} FAILED` : "all passed");
process.exit(failed ? 1 : 0);
