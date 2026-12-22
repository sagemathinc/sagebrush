// ci: web-runner order=485 runner=bun
// The Files section's locations registry (web/workspace/locations.ts) is one per page, whichever bundle asks: the page
// and a lazy chunk built apart (web/build.ts builds sagebrush-cloud.js on its own, with its own copy of the module)
// register into, and are told from, the same registry. No browser.
//   bun web/workspace/test-locations-bundles.mjs
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const out = mkdtempSync(join(tmpdir(), "sb-locations-"));
// (the same module built twice, apart: two copies, as two bundles of one page have)
const bundle = async (name) => {
  const file = join(out, name);
  writeFileSync(file, execFileSync("bun", ["build", join(here, "locations.ts"), "--format", "esm", "--target", "browser"], { encoding: "utf8" }));
  return import(file);
};
const page = await bundle("page.mjs"), chunk = await bundle("chunk.mjs");

let failures = 0, checks = 0;
const ok = (c, msg, detail) => { checks++; if (!c) { failures++; console.log("FAIL " + msg + (detail !== undefined ? "  " + JSON.stringify(detail) : "")); } };
const fake = (id) => ({ id, label: id, kind: "machine", caps: {}, writable: () => false, status: () => "online", onChange: () => () => {}, list: async () => [] });

ok(page.registerLocation !== chunk.registerLocation, "two copies of the module (the test means something)");
let told = 0;
const off = page.onLocations(() => told++);
const un = chunk.registerLocation(fake("cloud:x"));
ok(page.locations().map((l) => l.id).join() === "cloud:x" && told === 1, "registered from the chunk: seen by the page's copy, its listeners told", { ids: page.locations().map((l) => l.id), told });
let dup = false;
try { page.registerLocation(fake("cloud:x")); } catch { dup = true; }
ok(dup, "the same id from the other copy: refused (one registry)");
un();
ok(page.locations().length === 0 && chunk.locations().length === 0 && told === 2, "unregistered from the chunk: gone from both, told", told);
off();
rmSync(out, { recursive: true, force: true });

console.log(failures ? `FAIL: ${failures} of ${checks} checks` : `ok: one locations registry per page, ${checks} checks`);
process.exit(failures ? 1 : 0);
