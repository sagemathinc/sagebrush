// The Agents page uses no name, export or module that isn't there. The bundler takes such a script without a word, and the
// page then fails where the person first gets to it: a clean merge of two changes, one that takes an import away and one
// that uses it, is enough.  tsconfig.web-page.json lists the page's scripts; what is wrong in the other ways of tsc is
// only counted, and may not become more.  tsc looks twice, the second time without Node's names (setImmediate, process),
// which a browser hasn't either.
//   node scripts/page-names.mjs [PROJECT]     (no build needed, a few seconds; test/tsc-web.test.ts runs it in CI)
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(fileURLToPath(import.meta.url), "..", "..");
/** what tsc says of a name, an export or a module that isn't there (by its words: it has a number for each kind of advice
 *  that may follow them) */
const MISSING = /^Cannot find (?:name|namespace|module) |^No value exists in scope |has no (?:exported member|default export)|^Module .* declares .* locally, but it is (?:not )?exported|^File .* is not a module/;
/** …and of a property, for one spelled almost as another. (Not in a .js file, where tsc only guesses what an object has.) */
const ALMOST = 2551;

const dir = join(ROOT, process.argv[2] ?? ""), config = join(dir, process.argv[2] ? "tsconfig.json" : "tsconfig.web-page.json"), named = process.argv[2] ? "tsconfig.json" : "tsconfig.web-page.json";
/** files; knownErrors; build: the script that builds them; nodeTypes: the packages whose types bring Node's; elsewhere:
 *  names that a file uses only where they are (not in a browser, asked first), or whose types alone the page takes */
const { files, knownErrors, build, nodeTypes = [], elsewhere = {} } = JSON.parse(readFileSync(config, "utf8"));
const bad = [];

// a script the page got since, built on its own and loaded by its address, which no import leads to
const own = [];
for (const [, list] of readFileSync(join(dir, build), "utf8").matchAll(/\bentrypoints["']?\s*[:=]\s*\[((?:[^[\]]|\[[^[\]]*\])*)\]/g)) {
  const rest = list.replace(/\/\*[^]*?\*\/|\/\/.*/g, "").replace(/\bjoin\(\s*here\s*((?:,\s*(["'`])[^"'`$]*\2\s*)+),?\s*\)/g, (_, parts) => {
    own.push(["web", ...[...parts.matchAll(/["'`]([^"'`]*)["'`]/g)].map((m) => m[1])].join("/"));
    return "";
  });
  if (/\bagents\b/.test(rest)) bad.push(`${build}: a script of the page that this check can't read (${rest.trim().replace(/\s+/g, " ")}): write its path out as join(here, "agents", ...)`);
}
const pages = own.filter((f) => f.startsWith("web/agents/"));
if (!pages.includes("web/agents/page.ts")) bad.push(`${build}: the page's own script isn't found in it as this check reads it`);
for (const f of pages) if (!files.includes(f)) bad.push(`${f}: built for the page, so it belongs in ${named}`);

/** tsc's errors for a config: { file, code, text, line } */
function errorsOf(project) {
  const r = spawnSync(process.execPath, [join(ROOT, "node_modules", "typescript", "bin", "tsc"), "-p", project, "--pretty", "false"], { cwd: ROOT, encoding: "utf8", timeout: 120_000, maxBuffer: 64 << 20 });
  if (r.error || r.signal) bad.push(`tsc could not run: ${r.error?.message ?? r.signal}`);
  const found = (r.stdout + r.stderr).split("\n").flatMap((line) => { const m = /^(?:(.+?)\(\d+,\d+\): )?error TS(\d+): (.*)/.exec(line); return m ? [{ file: m[1] ?? "", code: Number(m[2]), text: m[3], line }] : []; });
  if (r.status && !found.length) bad.push(`tsc ended with ${r.status}: ${(r.stdout + r.stderr).slice(0, 500)}`);
  return found;
}
const used = new Set();
/** a name its file uses only where it is */
const excused = ({ file, text }) => {
  const name = /^Cannot find name '([^']+)'/.exec(text)?.[1];
  if (!name || !elsewhere[file]?.includes(name)) return false;
  used.add(`${file} ${name}`);
  return true;
};

const t0 = Date.now(), others = [], said = new Set();
for (const e of errorsOf(config)) {
  if (excused(e)) continue;
  const ts = /\.[mc]?ts$/.test(e.file);
  if (MISSING.test(e.text) || !e.file || (ts && e.code === ALMOST)) { bad.push(e.line); said.add(e.line); }
  else if (ts) others.push(e.line);
}
if (others.length > knownErrors) bad.push(...others, `${others.length} type errors in the page's scripts, ${knownErrors} before: mend the new ones`);

// …and without Node's names: the packages that bring them stood in for, and a file of our own that must fail
const tmp = mkdtempSync(join(tmpdir(), "page-names-"));
try {
  const probe = join(tmp, "probe.ts"), none = join(tmp, "none.d.ts"), project = join(tmp, "tsconfig.json");
  writeFileSync(probe, "export const node = [setImmediate, process];\n");
  writeFileSync(none, nodeTypes.map((m) => `declare module ${JSON.stringify(m)};\n`).join(""));
  writeFileSync(project, JSON.stringify({ extends: config, compilerOptions: { types: [], paths: Object.fromEntries(nodeTypes.map((m) => [m, [none]])) }, files: [...files.map((f) => join(dir, f)), probe] }));
  const found = errorsOf(project).filter((e) => /^Cannot find name /.test(e.text)), mine = found.filter((e) => e.file.endsWith("probe.ts"));
  if (mine.length !== 2) bad.push(`a package that the page uses brings Node's types, so a name only Node has wouldn't be found: add the package to nodeTypes in ${named}`);
  for (const e of found) if (!mine.includes(e) && !excused(e) && !said.has(e.line)) bad.push(`${e.line.replace(/ Do you need to install .*/, "")} (a name that a browser hasn't)`);
} finally { rmSync(tmp, { recursive: true, force: true }); }
for (const [f, names] of Object.entries(elsewhere)) for (const n of names) if (!used.has(`${f} ${n}`)) bad.push(`${f}: doesn't use ${n} any more: take it out of elsewhere in ${named}`);

for (const l of bad) console.error(l);
console.log(`page names: ${bad.length ? "FAILED" : "ok"}, ${files.filter((f) => existsSync(join(dir, f))).length} scripts, ${others.length} other type errors (at most ${knownErrors}), ${((Date.now() - t0) / 1000).toFixed(1)} s`);
if (others.length < knownErrors) console.log(`(${named}: knownErrors can be ${others.length} now)`);
process.exit(bad.length ? 1 : 0);
