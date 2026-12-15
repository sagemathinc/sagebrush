// ci: checks.6 order=38
// A module new in MODULES (design/wasm-artifacts.md section 13, "Adding a module"; the browser cloud core,
// sagebrush-cloud-core.wasm, is the first since): a pull request never writes wasm/pins.json, so master's pins lack
// the new module until master's pin commit after the merge.  Pins that omit a module read PENDING, never current, even
// when they record this very source; pins that pin every module and record this source read current; the strict
// readers still require every module; every reader of pending pins uses this run's own build of the omitted module
// or fails naming it (the artifact policy, the module check, the fetch, the fresh-build check, a release's check);
// a pull request that edits wasm/pins.json is still refused; and the core's toolchain is the pinned one.
//   node scripts/test-wasm-new-module.mjs
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { BUILDERS, MODULES, SOURCE_PATHS, checkModules, loadPins, parsePins, pinsState, readPins, sha256, writeSidecar } from "./wasm-modules.mjs";
import { policy } from "./wasm-artifact.mjs";
import { fetchModules, requireCurrent } from "./wasm-fetch.mjs";
import { checkFreshWasm } from "./check-fresh-wasm.mjs";
import { prPinsVerdict } from "./wasm-pins.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
let failures = 0;
const ok = (c, what) => (c ? console.log("ok  ", what) : (failures++, console.log("FAIL", what)));
const throwsLike = (fn, pattern, what) => {
  try {
    fn();
    ok(false, `${what} (no error)`);
  } catch (e) {
    ok(pattern.test(e.message), `${what}${pattern.test(e.message) ? "" : `: wrong error: ${e.message}`}`);
  }
};
const rejectsLike = async (p, pattern, what) => {
  try {
    await p;
    ok(false, `${what} (no error)`);
  } catch (e) {
    ok(pattern.test(e.message), `${what}${pattern.test(e.message) ? "" : `: wrong error: ${e.message}`}`);
  }
};

const NEW = "sagebrush-cloud-core.wasm";
const SRC = "a".repeat(64), OTHER = "b".repeat(64);
const bytesOf = (n) => Buffer.from(`\0asm\x01\0\0\0 fixture ${n}`);
const pinOf = (n) => ({ sha256: sha256(bytesOf(n)), bytes: bytesOf(n).length });
const pinsText = (names, source) => JSON.stringify({ v: 1, ...(source ? { source } : {}), modules: Object.fromEntries(names.map((n) => [n, pinOf(n)])) }, null, 2) + "\n";
const ALL = MODULES, PARTIAL = MODULES.filter((n) => n !== NEW);
const dir = mkdtempSync(join(tmpdir(), "wasm-new-module-"));
const fixture = (name, names, source) => {
  const r = join(dir, name);
  mkdirSync(join(r, "wasm"), { recursive: true });
  writeFileSync(join(r, "wasm", "pins.json"), pinsText(names, source));
  return r;
};
try {
  ok(MODULES.includes(NEW) && MODULES[MODULES.length - 1] === NEW && /build-cloud-core\.mjs/.test(BUILDERS[NEW]), "the browser cloud core is a module, built by build-engine.mjs (or build-cloud-core.mjs)");
  ok(SOURCE_PATHS.includes("cloud-core") && SOURCE_PATHS.includes("scripts/build-cloud-core.mjs"), "...and its crate and builder are in the wasm source");

  // the state: omitted -> pending, always; every module and this source -> current
  const partialThis = fixture("partial-this", PARTIAL, SRC), partialOther = fixture("partial-other", PARTIAL, OTHER), full = fixture("full", ALL, SRC);
  let r = readPins(partialOther, { source: SRC });
  ok(r.state === "pending" && JSON.stringify(r.unpinned) === JSON.stringify([NEW]) && !(NEW in r.pins), "pins of another source omitting the new module: pending, the module unpinned");
  r = readPins(partialThis, { source: SRC });
  ok(r.state === "pending" && JSON.stringify(r.unpinned) === JSON.stringify([NEW]), "pins recording THIS source but omitting a module: pending, never current");
  ok(pinsState(partialThis, { source: SRC }) === "pending", "...and pinsState says pending too (what engine-cache, the fresh check and a release read)");
  r = readPins(full, { source: SRC });
  ok(r.state === "current" && r.unpinned.length === 0 && pinsState(full, { source: SRC }) === "current", "pins of every module recording this source: current");
  ok(pinsState(full, { source: OTHER }) === "pending", "...and of another source: pending");
  throwsLike(() => requireCurrent({ state: pinsState(partialThis, { source: SRC }) }), /pending/, "a release refuses pins omitting a module, though they record its source (wasm-fetch --release)");
  ok((() => { requireCurrent({ state: pinsState(full, { source: SRC }) }); return true; })(), "...and ships current pins of every module");

  // the strict readers keep the exact set; the partial reader still refuses strangers and a missing engine
  throwsLike(() => parsePins(pinsText(PARTIAL, SRC)), /must pin exactly/, "parsePins (strict, the default) refuses pins omitting a module");
  throwsLike(() => loadPins(partialThis), /must pin exactly/, "...as loadPins does");
  throwsLike(() => readPins(fixture("stranger", [...ALL, "sagebrush-other.wasm"], SRC), { source: SRC }), /only modules of/, "readPins refuses a module outside MODULES");
  throwsLike(() => readPins(fixture("no-engine", ALL.slice(1), SRC), { source: SRC }), /must pin sagebrush-engine\.wasm/, "...and pins without the engine's");

  // the artifact policy: the omitted module is this run's fresh build, labelled; never on a tag
  const built = Object.fromEntries(ALL.map((n) => [n, pinOf(n)]));
  const p = policy(built, { root: partialOther, source: SRC, env: {} });
  ok(p.mode === "fresh" && p.lines.some((l) => l.startsWith(`${NEW}: fresh build (no pin yet`)) && p.lines.filter((l) => / pinned$/.test(l)).length === PARTIAL.length, "the artifact policy: pending pins omitting it -> its fresh build, labelled no pin yet, the rest pinned");
  throwsLike(() => policy(built, { root: partialOther, source: SRC, env: { GITHUB_REF_TYPE: "tag" } }), /a release builds only from a commit whose pins are its own/, "...and refused on a tag (a release)");
  ok(policy(built, { root: full, source: SRC, env: {} }).mode === "pinned", "...and every module equal to current pins: pinned");

  // the module check: a module without a pin is never "pinned"; it names it and says how to build it
  const checkRoot = fixture("check", PARTIAL, OTHER);
  for (const n of ALL) writeFileSync(join(checkRoot, "wasm", n), bytesOf(n));
  throwsLike(() => checkModules({ root: checkRoot, mode: "pinned" }), new RegExp(`wasm/${NEW.replace(/\./g, "\\.")} has no pin yet`), "the module check (pinned mode) fails naming the unpinned module");
  writeSidecar(NEW, checkRoot);
  ok(checkModules({ root: checkRoot, mode: "local" }).some((l) => l.startsWith(`${NEW}: using a local build`) && /no pin yet/.test(l)), "...and in local mode uses a local build of it, labelled");
  rmSync(join(checkRoot, "wasm", NEW));
  throwsLike(() => checkModules({ root: checkRoot, mode: "local" }), new RegExp(`wasm/${NEW.replace(/\./g, "\\.")} is missing`), "...and a missing file is missing, never skipped");

  // the fetch: nothing is published for an unpinned module, so it refuses before any request, naming it
  let requested = false;
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => { requested = true; throw new Error("no network in this test"); };
  try {
    await rejectsLike(fetchModules({ root: fixture("fetch", PARTIAL, OTHER), base: "http://127.0.0.1:9/", cacheDir: join(dir, "cache"), log: () => {} }), new RegExp(`${NEW.replace(/\./g, "\\.")} has no pin yet`), "the fetch refuses pending pins omitting a module, naming it");
  } finally {
    globalThis.fetch = origFetch;
  }
  ok(!requested, "...before any request");

  // the fresh-build check (engine-wasm job): pending -> reported, current-with-omission can't occur (it reads pending)
  const freshRoot = fixture("fresh", PARTIAL, OTHER);
  for (const n of ALL) writeFileSync(join(freshRoot, "wasm", n), bytesOf(n), { mode: 0o644 });
  let f = checkFreshWasm({ cwd: freshRoot, state: "pending", env: {} });
  ok(f.status === 0 && f.message.includes(`${NEW}: the fresh build is`) && f.message.includes("no pin yet"), "the fresh-build check: pending pins omitting it -> reported, no pin yet, passing");
  f = checkFreshWasm({ cwd: freshRoot, state: "current", env: {} });
  ok(f.status === 1, "...and failing if they were ever taken as current");

  // a pull request still never writes wasm/pins.json: adding the new module's pin there is refused
  const repo = join(dir, "repo");
  mkdirSync(join(repo, "wasm"), { recursive: true });
  const git = (...a) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" } }).trim();
  git("init", "-q", "-b", "master");
  writeFileSync(join(repo, "wasm", "pins.json"), pinsText(PARTIAL, OTHER));
  git("add", "-A");
  git("commit", "-qm", "base: pins without the new module");
  const base = git("rev-parse", "HEAD");
  writeFileSync(join(repo, "README"), "x\n");
  git("add", "-A");
  git("commit", "-qm", "a pull request leaving the pins alone");
  ok(prPinsVerdict({ root: repo, base, head: "HEAD", state: () => "pending" }).problems.length === 0, "a pull request that leaves wasm/pins.json alone: accepted, its pins pending");
  writeFileSync(join(repo, "wasm", "pins.json"), pinsText(ALL, OTHER));
  git("commit", "-qam", "a pull request adding the new module's pin");
  const v = prPinsVerdict({ root: repo, base, head: "HEAD", state: () => "pending" });
  ok(v.problems.length === 1 && /a pull request doesn't change the pins/.test(v.problems[0]), "a pull request that adds the new module's pin to wasm/pins.json: refused (master's pin commit writes it)");

  // the core builds with the modules' pinned toolchain
  const table = (path) => {
    const text = readFileSync(join(root, path), "utf8");
    return text.slice(text.search(/^\[toolchain\]$/m)).split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#")).join("\n");
  };
  ok(table("cloud-core/rust-toolchain.toml") === table("engine/rust-toolchain.toml"), "cloud-core/rust-toolchain.toml's [toolchain] is engine/rust-toolchain.toml's (one pinned toolchain for every module)");

  // the site ships it, by name, beside the bundle that loads it
  const build = readFileSync(join(root, "web", "build.ts"), "utf8");
  ok(/copyFileSync\(join\(here, "\.\.", "wasm", "sagebrush-cloud-core\.wasm"\), join\(here, "dist", "sagebrush-cloud-core\.wasm"\)\)/.test(build), "web/build.ts copies the pinned module into the site");
  ok(/const SITE_FILES = \[[^\]]*"sagebrush-cloud-core\.wasm"/.test(build), "...and lists it in SITE_FILES (the site's Worker serves only those)");
} finally {
  rmSync(dir, { recursive: true, force: true });
}
console.log(failures ? `test-wasm-new-module: ${failures} failed` : "test-wasm-new-module: all passed");
process.exit(failures ? 1 : 0);
