// The Agents page uses no name, export or module that isn't there. The bundler takes such a script without a word, and the
// page then fails where the person first gets to it: a clean merge of two changes, one that takes an import away and one
// that uses it, is enough.  tsconfig.web-page.json lists the page's scripts; what is wrong in the other ways of tsc is
// only counted, and may not become more.
//   node scripts/page-names.mjs [PROJECT]     (no build needed, a few seconds; test/tsc-web.test.ts runs it in CI)
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(fileURLToPath(import.meta.url), "..", "..");
/** what tsc says of a name, an export or a module that isn't there */
const MISSING = new Set([2304, 2552, 2662, 2663, 18004, /* an export */ 2305, 2614, 2724, 2613, 1192, /* a module */ 2307, 2792, 2306]);
/** …and of a property, for one spelled almost as another. (Not in a .js file, where tsc only guesses what an object has.) */
const ALMOST = 2551;

const config = process.argv[2] ? join(process.argv[2], "tsconfig.json") : "tsconfig.web-page.json";
const { files, knownErrors } = JSON.parse(readFileSync(join(ROOT, config), "utf8"));
const bad = [];
if (!process.argv[2]) {
  // (a script the page got since, built on its own and loaded by its address, which no import leads to)
  const build = readFileSync(join(ROOT, "web", "build.ts"), "utf8");
  const own = [...build.matchAll(/entrypoints: \[join\(here, ((?:"[^"]+"(?:, )?)+)\)\]/g)].map((m) => ["web", ...JSON.parse(`[${m[1]}]`)].join("/")).filter((f) => f.startsWith("web/agents/"));
  if (!own.includes("web/agents/page.ts")) bad.push("web/build.ts: the page's own script isn't found in it as this check reads it");
  for (const f of own) if (!files.includes(f)) bad.push(`${f}: built for the page, so it belongs in ${config}`);
}
const t0 = Date.now(), r = spawnSync(process.execPath, [join(ROOT, "node_modules", "typescript", "bin", "tsc"), "-p", config, "--pretty", "false"], { cwd: ROOT, encoding: "utf8", timeout: 120_000, maxBuffer: 64 << 20 });
if (r.error || r.signal) bad.push(`tsc could not run: ${r.error?.message ?? r.signal}`);
const errors = (r.stdout + r.stderr).split("\n").filter((l) => /\berror TS\d+/.test(l)), others = [];
for (const l of errors) {
  const [, file = "", code] = /^(?:(.+?)\(\d+,\d+\): )?error TS(\d+)/.exec(l) ?? [], ts = /\.[mc]?ts$/.test(file);
  if (MISSING.has(Number(code)) || !file || (ts && Number(code) === ALMOST)) bad.push(l);
  else if (ts) others.push(l);
}
if (r.status && !errors.length) bad.push(`tsc ended with ${r.status}: ${(r.stdout + r.stderr).slice(0, 500)}`);
if (others.length > knownErrors) bad.push(...others, `${others.length} type errors in the page's scripts, ${knownErrors} before: mend the new ones`);
for (const l of bad) console.error(l);
console.log(`page names: ${bad.length ? "FAILED" : "ok"}, ${files.filter((f) => existsSync(join(ROOT, process.argv[2] ?? "", f))).length} scripts, ${others.length} other type errors (at most ${knownErrors}), ${((Date.now() - t0) / 1000).toFixed(1)} s`);
if (others.length < knownErrors) console.log(`(${config}: knownErrors can be ${others.length} now)`);
process.exit(bad.length ? 1 : 0);
