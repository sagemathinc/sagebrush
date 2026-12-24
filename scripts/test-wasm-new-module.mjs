// ci: checks.6 order=38
// A module new in MODULES (design/wasm-artifacts.md section 13, "Adding a module"; the browser cloud core,
// sagebrush-cloud-core.wasm, is the first since): a pull request never writes wasm/pins.json, so master's pins lack
// the new module until master's pin commit after the merge.  Pins that omit a module read PENDING, never current, even
// when they record this very source; pins that pin every module and record this source read current; the strict
// readers still require every module; every reader of pending pins uses this run's own build of the omitted module
// or fails naming it (the artifact policy, the module check, the fetch, the fresh-build check, a release's check);
// a pull request that edits wasm/pins.json is still refused; and the core's toolchain is the pinned one.
//   node scripts/test-wasm-new-module.mjs
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { BUILDERS, MODULES, SOURCE_PATHS, checkModules, loadPins, ownModules, parsePins, pinsState, pinsTextState, readPins, sha256, sourceOf, sourceRulesOf, writeSidecar } from "./wasm-modules.mjs";
import { fetchOrBuild } from "./wasm-fetch-or-build.mjs";
import { touchesEngine } from "./test.mjs";
import { policy } from "./wasm-artifact.mjs";
import { fetchModules, requireCurrent } from "./wasm-fetch.mjs";
import { checkFreshWasm } from "./check-fresh-wasm.mjs";
import { pendingAge, pendingAgeVerdict, prPinsVerdict } from "./wasm-pins.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
// pins.json current where it is committed: every module pinned (placeholder bytes) and HEAD's source recorded (the
// pins' own commit changes only wasm/pins.json, outside SOURCE_PATHS, so its source is HEAD's)
const writeCurrentPins = (repo, source = sourceOf(repo, "HEAD")) => writeFileSync(join(repo, "wasm", "pins.json"), JSON.stringify({ v: 1, source, modules: Object.fromEntries(MODULES.map((n) => [n, { sha256: "0".repeat(64), bytes: 1 }])) }) + "\n");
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

  // ci-paths' rule (pinsTextState, at a revision): the same -> omitted pins are pending, so wasm_build is on
  ok(pinsTextState(pinsText(PARTIAL, SRC), SRC) === "pending" && pinsTextState(pinsText(ALL, SRC), SRC) === "current" && pinsTextState(pinsText(ALL, OTHER), SRC) === "pending", "ci-paths' state of pins at a revision: omitted -> pending (wasm_build on), every module of this source -> current");

  // size-base on a base whose own scripts name the new module but whose pins omit it: built, never fetched short of it
  const baseRoot = fixture("base-own", PARTIAL, SRC);
  mkdirSync(join(baseRoot, "scripts"));
  writeFileSync(join(baseRoot, "scripts", "wasm-modules.mjs"), `export const MODULES = [${ALL.map((n) => JSON.stringify(n)).join(", ")}];\n`);
  ok(JSON.stringify(ownModules(baseRoot)) === JSON.stringify(ALL) && ownModules(join(dir, "nowhere")) === null, "ownModules reads a checkout's own MODULES as data (none: null)");
  let builds = 0, checkedSet = null, fetchedSet = null;
  const how = await fetchOrBuild({ root: baseRoot, env: {}, log: () => {}, state: (root, modules) => readPins(root, { source: SRC, modules }).state,
    fetch: async ({ modules }) => { fetchedSet = modules; }, build: () => builds++, mark: () => {}, check: ({ modules }) => ((checkedSet = modules), modules.map((n) => `${n}: pinned`)) });
  ok(how === "built" && builds === 1 && fetchedSet === null && JSON.stringify(checkedSet) === JSON.stringify(ALL), "size-base: a base whose pins omit one of its own modules is built and checked as all six, never fetched as five");
  writeFileSync(join(baseRoot, "scripts", "wasm-modules.mjs"), `export const MODULES = [${PARTIAL.map((n) => JSON.stringify(n)).join(", ")}];\n`);
  fetchedSet = null;
  ok(await fetchOrBuild({ root: baseRoot, env: {}, log: () => {}, state: (root, modules) => readPins(root, { source: SRC, modules }).state, fetch: async ({ modules }) => { fetchedSet = modules; }, build: () => assert(false) }) === "fetched" && JSON.stringify(fetchedSet) === JSON.stringify(PARTIAL), "...and an older base, whose own scripts have five, is fetched as its five");
  writeFileSync(join(baseRoot, "scripts", "wasm-modules.mjs"), `export const MODULES = ["sagebrush-engine.wasm", "sagebrush-other.wasm"];\n`);
  throwsLike(() => ownModules(baseRoot), /sagebrush-other\.wasm, which this checkout's scripts don't know/, "ownModules fails closed on a module this checkout doesn't know");

  // make test's lanes and ci-local's restore guard read the pins per module (scripts/ci-local.py pin_shas)
  const pyRoot = fixture("ci-local", PARTIAL, OTHER);
  const py = execFileSync("python3", ["-c", `import ast, json, os, sys
src = open(${JSON.stringify(join(root, "scripts", "ci-local.py"))}).read()
tree = ast.parse(src)
keep = [n for n in tree.body if (isinstance(n, ast.Assign) and getattr(n.targets[0], "id", "") in ("MODULES", "UNREADABLE")) or (isinstance(n, ast.FunctionDef) and n.name in ("pin_shas", "unpinned", "_no_duplicate_keys"))]
ns = {"os": os, "json": json, "ROOT": sys.argv[1]}
exec(compile(ast.Module(body=keep, type_ignores=[]), "ci-local", "exec"), ns)
pins = ns["pin_shas"]()
start = {m: (pins[m] if pins[m] is not None else "built") for m in ns["MODULES"]}
ns["ROOT"] = "/nonexistent"
print(json.dumps({"pins": pins, "unpinned": ns["unpinned"](start, pins), "unreadable": ns["unpinned"](start, ns["pin_shas"]())}))`, pyRoot], { encoding: "utf8" });
  const pr = JSON.parse(py);
  ok(pr.pins[NEW] === null && PARTIAL.every((n) => typeof pr.pins[n] === "string" && pr.pins[n].length === 64), "ci-local: pins omitting the new module read None for it alone, the rest their pins");
  ok(pr.unpinned.length === 0 && pr.unreadable.length === ALL.length, "...so a build of it isn't a local build to refuse; pins that can't be read still make every module not its pin");

  // every key is compared DECODED (the Codex review of #16719): a key named twice anywhere is refused, escaped or not:
  // "modules", "v" and "source" at the top, a module's name, a field inside a pin.  JSON.parse would keep the last.
  {
    const pinJ = (n) => JSON.stringify(pinOf(n));
    const body = (names) => names.map((n) => `${JSON.stringify(n)}: ${pinJ(n)}`).join(", ");
    const cases = [
      ["an escaped second \"modules\"", `{"v": 1, "source": "${SRC}", "\\u006dodules": {${body(["sagebrush-mp.wasm"])}}, "modules": {${body(ALL.filter((n) => n !== "sagebrush-mp.wasm"))}}}`],
      ["an escaped second \"v\"", `{"v": 1, "\\u0076": 2, "source": "${SRC}", "modules": {${body(ALL)}}}`],
      ["an escaped second \"source\"", `{"v": 1, "source": "${OTHER}", "\\u0073ource": "${SRC}", "modules": {${body(ALL)}}}`],
      ["an escaped module name twice", `{"v": 1, "source": "${SRC}", "modules": {"\\u0073agebrush-engine.wasm": {"sha256": "${"c".repeat(64)}", "bytes": 3}, ${body(ALL)}}}`],
      ["a pin's bytes twice", `{"v": 1, "source": "${SRC}", "modules": {${body(ALL.slice(1))}, "sagebrush-engine.wasm": {"sha256": "${pinOf(ALL[0]).sha256}", "bytes": 0, "bytes": ${pinOf(ALL[0]).bytes}}}}`],
      ["a pin's sha256 twice", `{"v": 1, "source": "${SRC}", "modules": {${body(ALL.slice(1))}, "sagebrush-engine.wasm": {"sha256": "bad", "sha256": "${pinOf(ALL[0]).sha256}", "bytes": ${pinOf(ALL[0]).bytes}}}}`],
    ];
    for (const [what, text] of cases) {
      throwsLike(() => parsePins(text, MODULES, { partial: true }), /more than once/, `pins.json with ${what}: refused (partial read)`);
      const r = fixture("dup", ALL, SRC);
      writeFileSync(join(r, "wasm", "pins.json"), text);
      throwsLike(() => readPins(r, { source: SRC }), /more than once/, `...and readPins refuses it (never read as pending)`);
    }
    // (ci-paths' state: a literal "modules" twice, the first empty and the second every pin, of this very source,
    // throws, which ci-paths reads as pending (wasm_build on); it was "current")
    throwsLike(() => pinsTextState(`{"v": 1, "source": "${SRC}", "modules": {}, "modules": {${body(ALL)}}}`, SRC), /more than once/, "pinsTextState refuses \"modules\" twice (ci-paths: pending, wasm_build on)");
  }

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

  // wasm-fetch's command line on such pins (a scratch root: the script and its one import, offline, an empty cache):
  // plain, it refuses, naming the module; --available (make test's lanes) names it and fetches only the pinned ones
  const cliRoot = fixture("cli", PARTIAL, OTHER);
  mkdirSync(join(cliRoot, "scripts"));
  for (const f of ["wasm-fetch.mjs", "wasm-modules.mjs"]) copyFileSync(join(root, "scripts", f), join(cliRoot, "scripts", f));
  const cli = (...a) => spawnSync(process.execPath, [join(cliRoot, "scripts", "wasm-fetch.mjs"), "--offline", ...a], { cwd: cliRoot, encoding: "utf8", env: { ...process.env, SAGEBRUSH_WASM_CACHE: join(dir, "cli-cache"), SAGEBRUSH_WASM_BASE: "http://127.0.0.1:9/" } });
  const plain = cli(), avail = cli("--available"), rel = cli("--available", "--release");
  const all = (r) => r.stdout + r.stderr;
  ok(plain.status === 1 && new RegExp(`${NEW.replace(/\./g, "\\.")} has no pin yet`).test(all(plain)), "wasm-fetch: pins omitting a module -> refused, naming it");
  ok(new RegExp(`::warning::wasm/${NEW.replace(/\./g, "\\.")} has no pin yet`).test(all(avail)) && !/wasm-fetch: .* has no pin yet/.test(all(avail)) && PARTIAL.some((n) => all(avail).includes(n)), "...--available: names it, and goes on to the pinned five (here offline with an empty cache, so those fail)");
  ok(rel.status === 1 && /--release: this commit's pin is pending/.test(all(rel)), "...and --release refuses before that, --available or not");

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

  // make test: a change only under cloud-core/ rebuilds the modules (touchesEngine), never tests the pinned bytes
  writeFileSync(join(repo, "README"), "y\n");
  git("commit", "-qam", "master");
  git("update-ref", "refs/remotes/origin/master", "HEAD");
  mkdirSync(join(repo, "cloud-core", "src"), { recursive: true });
  writeFileSync(join(repo, "cloud-core", "src", "lib.rs"), "compile_error!(\"x\");\n");
  git("add", "-A");
  git("commit", "-qm", "a cloud-core-only change");
  ok(touchesEngine(repo, git("rev-parse", "HEAD")) === true, "make test: a change only under cloud-core/ touches the engine (the tree's modules are rebuilt)");
  git("reset", "-q", "--hard", "origin/master");
  writeFileSync(join(repo, "README"), "z\n");
  git("commit", "-qam", "docs only");
  ok(touchesEngine(repo, git("rev-parse", "HEAD")) === false, "...and a docs-only change doesn't");

  // #16692: how long master's pins have been pending, from the first commit after wasm/pins.json last changed
  {
    const ages = join(dir, "ages");
    mkdirSync(join(ages, "wasm"), { recursive: true });
    const T0 = 1_800_000_000; // (seconds)
    const at = (s) => ({ ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t", GIT_AUTHOR_DATE: `@${s} +0000`, GIT_COMMITTER_DATE: `@${s} +0000` });
    const g = (s, ...a) => execFileSync("git", ["-C", ages, ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: at(s) });
    const pending = () => ({ state: "pending", unpinned: [NEW] }), current = () => ({ state: "current", unpinned: [] });
    const hours = (h) => (T0 + h * 3600) * 1000;
    ok(pendingAge({ root: ages, state: current, now: hours(100) }).hours === 0, "pending age: current pins are 0 h");
    g(T0, "init", "-q", "-b", "master");
    writeFileSync(join(ages, "README"), "x\n");
    g(T0, "add", "-A");
    g(T0, "commit", "-qm", "no pins in this history yet");
    ok(pendingAge({ root: ages, state: pending, now: hours(1) }).hours === Infinity, "pending age: a history without the pins' last change is past any limit (Infinity)");
    writeCurrentPins(ages);
    g(T0, "add", "-A");
    g(T0, "commit", "-qm", "the pins commit");
    ok(Math.abs(pendingAge({ root: ages, state: pending, now: hours(5) }).hours - 5) < 1e-9, "pending age: nothing after the pins' change -> since that change (5 h)");
    mkdirSync(join(ages, "engine", "src"), { recursive: true });
    writeFileSync(join(ages, "engine", "src", "lib.rs"), "y\n");
    g(T0 + 2 * 3600, "add", "-A");
    g(T0 + 2 * 3600, "commit", "-qm", "a source change 2 h later");
    writeFileSync(join(ages, "engine", "src", "lib.rs"), "z\n");
    g(T0 + 10 * 3600, "commit", "-qam", "another, 10 h later");
    const a23 = pendingAge({ root: ages, state: pending, now: hours(25) }), a27 = pendingAge({ root: ages, state: pending, now: hours(27) });
    ok(Math.abs(a23.hours - 23) < 1e-9 && Math.abs(a27.hours - 25) < 1e-9 && a27.unpinned[0] === NEW, "pending age: from the FIRST commit after the pins' change (23 h, then 25 h: past 24), naming the omitted module");
  }

  // the Codex review of #18022: the clock starts at the first commit after the pins' change that touches a pinned
  // module's inputs (sourcePathspecs), never at a README's: a README change 36 h ago, then an engine change 1 h ago, is
  // 1 h; and a side branch's old engine change merged later counts from the merge (first-parent, at its own time)
  {
    const T0 = 1_900_000_000, H = 3600;
    const at = (s) => ({ ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t", GIT_AUTHOR_DATE: `@${s} +0000`, GIT_COMMITTER_DATE: `@${s} +0000` });
    const pending = () => ({ state: "pending", unpinned: [NEW] });
    const mk = (name) => { const r = join(dir, name); mkdirSync(join(r, "wasm"), { recursive: true }); return [r, (s, ...a) => execFileSync("git", ["-C", r, ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: at(s) })]; };
    const [rd, g] = mk("age-readme-then-engine");
    g(T0, "init", "-q", "-b", "master");
    mkdirSync(join(rd, "engine", "src"), { recursive: true }); mkdirSync(join(rd, "engine", "py"), { recursive: true }); mkdirSync(join(rd, "scripts"), { recursive: true });
    writeFileSync(join(rd, "engine", "src", "lib.rs"), "0\n");
    g(T0, "add", "-A"); g(T0, "commit", "-qm", "sources");
    writeCurrentPins(rd); g(T0, "add", "-A"); g(T0, "commit", "-qm", "pins");
    writeFileSync(join(rd, "README"), "x\n");
    g(T0 + 1 * H, "add", "-A"); g(T0 + 1 * H, "commit", "-qm", "README only, 36 h before now");
    writeFileSync(join(rd, "engine", "src", "lib.rs"), "1\n");
    g(T0 + 36 * H, "commit", "-qam", "an engine change, 1 h before now");
    const a1 = pendingAge({ root: rd, state: pending, now: (T0 + 37 * H) * 1000 });
    ok(Math.abs(a1.hours - 1) < 1e-9, `pending age: a README change 36 h ago, then an engine change 1 h ago, is 1 h, not 36 (${a1.hours} h)`);
    let threw = null; try { pendingAgeVerdict({ argv: [], age: () => a1 }); } catch (e) { threw = e; }
    ok(threw === null, "...so the nightly check passes (under 24 h)");
    const [sd, h] = mk("age-old-merged-branch");
    h(T0, "init", "-q", "-b", "master");
    mkdirSync(join(sd, "engine", "src"), { recursive: true });
    writeFileSync(join(sd, "engine", "src", "lib.rs"), "0\n"); writeFileSync(join(sd, "README"), "0\n");
    h(T0, "add", "-A"); h(T0, "commit", "-qm", "root");
    h(T0 + 1 * H, "checkout", "-qb", "side");
    writeFileSync(join(sd, "engine", "src", "lib.rs"), "side\n");
    h(T0 + 1 * H, "commit", "-qam", "an engine change on a side branch, 100 h before now");
    h(T0 + 2 * H, "checkout", "-q", "master");
    writeCurrentPins(sd);
    h(T0 + 2 * H, "add", "-A"); h(T0 + 2 * H, "commit", "-qm", "pins");
    writeFileSync(join(sd, "README"), "1\n");
    h(T0 + 40 * H, "commit", "-qam", "README only, 61 h before now");
    h(T0 + 71 * H, "merge", "-q", "--no-ff", "-m", "merge the side branch, 30 h before now", "side");
    const a2 = pendingAge({ root: sd, state: pending, now: (T0 + 101 * H) * 1000 });
    ok(Math.abs(a2.hours - 30) < 1e-9, `pending age: an old side branch's engine change merged 30 h ago is 30 h: the merge's time, not the side commit's (100 h) or the README's (61 h) (${a2.hours} h)`);
    // (the Codex review of #18053: a change to the pinning rules makes the pins pending with no source change: it starts
    //  the clock, 36 h, not the later engine change's 1 h (a false green); and an excluded file (engine/py, all but its
    //  Cargo.toml) deleted starts nothing, as the exclusions apply at each commit, not as HEAD lists them: 1 h)
    for (const [name, change, want] of [["age-rule-change", (r, gg, t) => { writeFileSync(join(r, "scripts", "wasm-modules.mjs"), "// a rule\n"); gg(t, "add", "-A"); gg(t, "commit", "-qm", "a pin rule change, 36 h before now"); }, 36],
                                        ["age-excluded-deleted", (r, gg, t) => { gg(t, "rm", "-q", join("engine", "py", "README")); gg(t, "commit", "-qm", "an excluded file deleted, 36 h before now"); }, 1]]) {
      const [r, gg] = mk(name);
      gg(T0, "init", "-q", "-b", "master");
      mkdirSync(join(r, "engine", "src"), { recursive: true }); mkdirSync(join(r, "engine", "py"), { recursive: true }); mkdirSync(join(r, "scripts"), { recursive: true });
      writeFileSync(join(r, "engine", "src", "lib.rs"), "0\n"); writeFileSync(join(r, "engine", "py", "README"), "x\n");
      gg(T0, "add", "-A"); gg(T0, "commit", "-qm", "sources");
      writeCurrentPins(r); gg(T0, "add", "-A"); gg(T0, "commit", "-qm", "pins");
      change(r, gg, T0 + 1 * H);
      writeFileSync(join(r, "engine", "src", "lib.rs"), "1\n");
      gg(T0 + 36 * H, "commit", "-qam", "an engine change, 1 h before now");
      const a = pendingAge({ root: r, state: pending, now: (T0 + 37 * H) * 1000 });
      ok(Math.abs(a.hours - want) < 1e-9, `pending age (${name}): ${want} h (${a.hours} h)`);
    }
    // (the Codex review of #18053, item 4: pins already pending where they were written, with no source, missing a
    //  non-engine module, or recording another source's build (--from-local over modified sources), are pending from
    //  that commit on: 48 h ago, then a README change 36 h ago and an engine change 1 h ago, is 48 h, past 24, not 1 h)
    const other = "f".repeat(64), allBut = (k) => Object.fromEntries(MODULES.filter((n) => n !== k).map((n) => [n, { sha256: "0".repeat(64), bytes: 1 }]));
    for (const [name, pins] of [["age-pending-no-source", (r) => writeFileSync(join(r, "wasm", "pins.json"), JSON.stringify({ v: 1, modules: allBut(null) }) + "\n")],
                                ["age-pending-missing-module", (r) => writeFileSync(join(r, "wasm", "pins.json"), JSON.stringify({ v: 1, source: sourceOf(r, "HEAD"), modules: allBut(MODULES.at(-1)) }) + "\n")],
                                ["age-pending-other-source", (r) => writeCurrentPins(r, other)],
                                ["age-current-control", (r) => writeCurrentPins(r)]]) {
      const [r, gg] = mk(name);
      gg(T0, "init", "-q", "-b", "master");
      mkdirSync(join(r, "engine", "src"), { recursive: true });
      writeFileSync(join(r, "engine", "src", "lib.rs"), "0\n");
      gg(T0, "add", "-A"); gg(T0, "commit", "-qm", "sources");
      pins(r); gg(T0, "add", "-A"); gg(T0, "commit", "-qm", "pins, 48 h before now");
      writeFileSync(join(r, "README"), "x\n");
      gg(T0 + 12 * H, "add", "-A"); gg(T0 + 12 * H, "commit", "-qm", "README only, 36 h before now");
      writeFileSync(join(r, "engine", "src", "lib.rs"), "1\n");
      gg(T0 + 47 * H, "commit", "-qam", "an engine change, 1 h before now");
      const a = pendingAge({ root: r, state: pending, now: (T0 + 48 * H) * 1000 });
      const want = name === "age-current-control" ? 1 : 48;
      let threw = null; try { pendingAgeVerdict({ argv: [], age: () => a }); } catch (e) { threw = e; }
      ok(Math.abs(a.hours - want) < 1e-9 && (threw !== null) === (want > 24), `pending age (${name}): ${want} h, ${want > 24 ? "exit 1" : "exit 0"} (${a.hours} h, ${threw ? "threw" : "passed"})`);
    }
    // (the Codex review of #18053, item 5: a pins commit's source is hashed by ITS rules, its own scripts/wasm-modules.mjs
    //  read as data: current pins 48 h ago under rules without the cloud core (whose tree is already there), a README 36 h
    //  ago, the module and its SOURCE_PATHS added 2 h ago, an engine change 1 h ago: 2 h, exit 0, not 48 h (today's rules
    //  hash the cloud core in, so the pins would read pending where they were written).  Rules that can't be read: 48 h)
    const CORE = ["cloud-core", "scripts/build-cloud-core.mjs"], CORE_MOD = "sagebrush-cloud-core.wasm";
    const rulesText = (mods, paths) => `export const MODULES = [${mods.map((n) => JSON.stringify(n)).join(", ")}];\nexport const SOURCE_PATHS = [\n${paths.map((p) => `  ${JSON.stringify(p)},`).join("\n")}\n];\nexport const SOURCE_EXCLUDED = [{ path: "engine/py", keep: ["Cargo.toml"] }];\nexport const SOURCE_VERSION = "wasm-source v2";\n`;
    const before = rulesText(MODULES.filter((n) => n !== CORE_MOD), SOURCE_PATHS.filter((p) => !CORE.includes(p))), after = rulesText(MODULES, SOURCE_PATHS);
    ok(sourceRulesOf(after)?.paths.join() === SOURCE_PATHS.join() && sourceRulesOf(before)?.modules.length === MODULES.length - 1, "the rules read as data: a fixture's MODULES and SOURCE_PATHS");
    for (const [name, rulesAtPins, want] of [["age-module-added", before, 2], ["age-rules-unreadable", "export const MODULES = [];\n", 48]]) {
      const [r, gg] = mk(name);
      gg(T0, "init", "-q", "-b", "master");
      mkdirSync(join(r, "engine", "src"), { recursive: true }); mkdirSync(join(r, "cloud-core", "src"), { recursive: true }); mkdirSync(join(r, "scripts"), { recursive: true });
      writeFileSync(join(r, "engine", "src", "lib.rs"), "0\n"); writeFileSync(join(r, "cloud-core", "src", "lib.rs"), "0\n"); writeFileSync(join(r, "scripts", "wasm-modules.mjs"), rulesAtPins);
      gg(T0, "add", "-A"); gg(T0, "commit", "-qm", "sources");
      const own = sourceRulesOf(before);
      writeFileSync(join(r, "wasm", "pins.json"), JSON.stringify({ v: 1, source: sourceOf(r, "HEAD", own), modules: Object.fromEntries(own.modules.map((n) => [n, { sha256: "0".repeat(64), bytes: 1 }])) }) + "\n");
      gg(T0, "add", "-A"); gg(T0, "commit", "-qm", "pins, 48 h before now, current by their own rules");
      writeFileSync(join(r, "README"), "x\n");
      gg(T0 + 12 * H, "add", "-A"); gg(T0 + 12 * H, "commit", "-qm", "README only, 36 h before now");
      writeFileSync(join(r, "scripts", "wasm-modules.mjs"), after);
      gg(T0 + 46 * H, "commit", "-qam", "the cloud core's module and SOURCE_PATHS, 2 h before now");
      writeFileSync(join(r, "engine", "src", "lib.rs"), "1\n");
      gg(T0 + 47 * H, "commit", "-qam", "an engine change, 1 h before now");
      const a = pendingAge({ root: r, state: pending, now: (T0 + 48 * H) * 1000 });
      let threw = null; try { pendingAgeVerdict({ argv: [], age: () => a }); } catch (e) { threw = e; }
      ok(Math.abs(a.hours - want) < 1e-9 && (threw !== null) === (want > 24), `pending age (${name}): ${want} h, ${want > 24 ? "exit 1" : "exit 0"} (${a.hours} h, ${threw ? "threw" : "passed"})`);
    }
    // (#18065: the clock is the CURRENT pending stretch's: current pins 48 h ago, an engine change 36 h ago, reverted
    //  in full 35 h ago (the pins current again), another 1 h ago: 1 h, exit 0, not 36 h; reverted only in part, 36 h)
    for (const [name, revert, want] of [["age-reverted", "0\n", 1], ["age-partly-reverted", "0.5\n", 36]]) {
      const [r, gg] = mk(name);
      gg(T0, "init", "-q", "-b", "master");
      mkdirSync(join(r, "engine", "src"), { recursive: true });
      writeFileSync(join(r, "engine", "src", "lib.rs"), "0\n");
      gg(T0, "add", "-A"); gg(T0, "commit", "-qm", "sources");
      writeCurrentPins(r); gg(T0, "add", "-A"); gg(T0, "commit", "-qm", "pins, 48 h before now");
      writeFileSync(join(r, "engine", "src", "lib.rs"), "1\n");
      gg(T0 + 12 * H, "commit", "-qam", "an engine change, 36 h before now");
      writeFileSync(join(r, "engine", "src", "lib.rs"), revert);
      gg(T0 + 13 * H, "commit", "-qam", "reverted, 35 h before now");
      writeFileSync(join(r, "engine", "src", "lib.rs"), "2\n");
      gg(T0 + 47 * H, "commit", "-qam", "another engine change, 1 h before now");
      const a = pendingAge({ root: r, state: pending, now: (T0 + 48 * H) * 1000 });
      let threw = null; try { pendingAgeVerdict({ argv: [], age: () => a }); } catch (e) { threw = e; }
      ok(Math.abs(a.hours - want) < 1e-9 && (threw !== null) === (want > 24), `pending age (${name}): ${want} h, ${want > 24 ? "exit 1" : "exit 0"} (${a.hours} h, ${threw ? "threw" : "passed"})`);
    }
  }

  // the Codex review of #16728: a shallow history's boundary commit shows every file added, wasm/pins.json too, so it
  // read as the pins' last change ("pending for 1.0 h", exit 0: a false green); and a merged side branch's commits,
  // older than the pins' change, counted as after it.  Real dates here: --shallow-since compares with the clock.
  {
    const now = Math.floor(Date.now() / 1000), H = 3600;
    const env = (s) => ({ ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t", GIT_AUTHOR_DATE: `@${s} +0000`, GIT_COMMITTER_DATE: `@${s} +0000` });
    const gi = (repo, s, ...a) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: env(s) });
    const pending = () => ({ state: "pending", unpinned: [NEW] });
    const age = (repo) => pendingAge({ root: repo, state: pending, now: now * 1000 }).hours;
    const near = (a, b) => Math.abs(a - b) < 1e-6;
    // pins 96 h ago, an engine change 49 h ago, a README change 1 h ago: 49 h in full; a shallow clone can't see it
    const full = join(dir, "age-full");
    mkdirSync(join(full, "wasm"), { recursive: true });
    gi(full, now, "init", "-q", "-b", "master");
    writeFileSync(join(full, "README"), "0\n");
    gi(full, now - 96 * H, "add", "-A");
    gi(full, now - 96 * H, "commit", "-qm", "root");
    writeCurrentPins(full);
    gi(full, now - 96 * H, "add", "-A");
    gi(full, now - 96 * H, "commit", "-qm", "pins");
    mkdirSync(join(full, "engine", "src"), { recursive: true });
    writeFileSync(join(full, "engine", "src", "lib.rs"), "1\n");
    gi(full, now - 49 * H, "add", "-A");
    gi(full, now - 49 * H, "commit", "-qm", "engine");
    writeFileSync(join(full, "README"), "1\n");
    gi(full, now - 1 * H, "add", "-A");
    gi(full, now - 1 * H, "commit", "-qm", "readme");
    ok(near(age(full), 49), "pending age: the full history of pins 96 h, engine 49 h, README 1 h is 49 h");
    for (const how of [["--shallow-since=3.days"], ["--depth=1"], ["--depth=2"]]) {
      const shallow = join(dir, `age-shallow${how[0].replace(/\W/g, "")}`);
      execFileSync("git", ["clone", "-q", ...how, `file://${full}`, shallow], { stdio: "ignore" });
      ok(age(shallow) === Infinity, `pending age: a ${how[0]} clone that doesn't reach the pins' change is Infinity, not the boundary's age (${age(shallow)} h)`);
    }
    // a side branch's commit 29 h ago, the pins 20 h ago, an engine change 10 h ago, the side branch merged 9 h ago: 10 h
    const side = join(dir, "age-side");
    mkdirSync(join(side, "wasm"), { recursive: true });
    gi(side, now, "init", "-q", "-b", "master");
    writeFileSync(join(side, "README"), "0\n");
    gi(side, now - 40 * H, "add", "-A");
    gi(side, now - 40 * H, "commit", "-qm", "root");
    gi(side, now - 29 * H, "checkout", "-qb", "side");
    writeFileSync(join(side, "side"), "1\n");
    gi(side, now - 29 * H, "add", "-A");
    gi(side, now - 29 * H, "commit", "-qm", "side branch");
    gi(side, now - 20 * H, "checkout", "-q", "master");
    writeCurrentPins(side);
    gi(side, now - 20 * H, "add", "-A");
    gi(side, now - 20 * H, "commit", "-qm", "pins");
    mkdirSync(join(side, "engine", "src"), { recursive: true });
    writeFileSync(join(side, "engine", "src", "lib.rs"), "1\n");
    gi(side, now - 10 * H, "add", "-A");
    gi(side, now - 10 * H, "commit", "-qm", "engine");
    gi(side, now - 9 * H, "merge", "-q", "--no-ff", "-m", "merge side", "side");
    ok(near(age(side), 10), `pending age: a merged side branch's older commit doesn't count (10 h, not 29; got ${age(side)})`);
    // the alarm itself: the default limit is 24 h and past it throws (the CLI exits 1); --max-hours must be finite and positive
    const verdict = (repo, argv) => { try { return pendingAgeVerdict({ argv, age: () => pendingAge({ root: repo, state: pending, now: now * 1000 }) }); } catch (e) { return `THROWS ${e.message}`; } };
    ok(/^THROWS .*49\.0 h.*over 24 h/.test(verdict(full, [])), "pending age CLI: 49 h is past the default 24 h and throws");
    ok(/^THROWS .*over 24 h/.test(verdict(join(dir, "age-shallowdepth1"), [])), "pending age CLI: a shallow history short of the pins' change throws");
    ok(!verdict(side, []).startsWith("THROWS") && /10\.0 h/.test(verdict(side, [])), "pending age CLI: 10 h is within 24 h");
    ok(!verdict(full, ["--max-hours", "50"]).startsWith("THROWS"), "pending age CLI: --max-hours 50 lets 49 h through");
    for (const bad of [["--max-hours", "Infinity"], ["--max-hours"], ["--max-hours", "0"], ["--max-hours", "-3"], ["--max-hours", "x"], ["--max-hours", "--max-hours"]])
      ok(/^THROWS --max-hours needs/.test(verdict(full, bad)), `pending age CLI: ${bad.join(" ") || "(none)"} is refused`);
  }

  // the core builds with the modules' pinned toolchain
  const table = (path) => {
    const text = readFileSync(join(root, path), "utf8");
    return text.slice(text.search(/^\[toolchain\]$/m)).split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#")).join("\n");
  };
  ok(table("cloud-core/rust-toolchain.toml") === table("engine/rust-toolchain.toml"), "cloud-core/rust-toolchain.toml's [toolchain] is engine/rust-toolchain.toml's (one pinned toolchain for every module)");

  // the site ships it, by name, beside the bundle that loads it
  const build = readFileSync(join(root, "web", "build.ts"), "utf8");
  ok(/copyFileSync\(join\(here, "\.\.", "wasm", "sagebrush-cloud-core\.wasm"\), join\((?:here, "dist"|DIST), "sagebrush-cloud-core\.wasm"\)\)/.test(build), "web/build.ts copies the pinned module into the site");
  ok(/const SITE_FILES = \[[^\]]*"sagebrush-cloud-core\.wasm"/.test(build), "...and lists it in SITE_FILES (the site's Worker serves only those)");
} finally {
  rmSync(dir, { recursive: true, force: true });
}
console.log(failures ? `test-wasm-new-module: ${failures} failed` : "test-wasm-new-module: all passed");
process.exit(failures ? 1 : 0);
