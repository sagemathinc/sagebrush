// ci: checks.6 order=37
import { strict as assert } from "node:assert";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { fetchModules } from "./wasm-fetch.mjs";
import { SKIPPED_PENDING, basePinnedNames, optionalModules, pinPending } from "./optional-wasm.mjs";
import { MODULES } from "./wasm-modules.mjs";

// (the header wasm-fetch.mjs writes: N of every pinned module, MODULES)
const failure = (...lines) => new Error(`wasm-fetch: ${lines.length} of ${MODULES.length} modules failed:\n${lines.join("\n")}`);
const unpublished = (name) => `${name}: https://get.sagebrush.space/wasm/sha256/${"a".repeat(64)}.wasm: 404 (not published): this pin isn't published yet`;
const throws = (error) => async () => { throw error; };
// (the base branch's pins: by default only the engine's, so any other module's pending pin is new there)
const run = (fetch, env, baseNames = () => ["sagebrush-engine.wasm"]) => optionalModules({ fetch, env, log: () => {}, baseNames });

const intoTrack = { GITHUB_EVENT_NAME: "pull_request", GITHUB_BASE_REF: "track/math", GITHUB_HEAD_REF: "x" };
const pushTrack = { GITHUB_EVENT_NAME: "push", GITHUB_REF_NAME: "track/math" };
const intoMaster = { GITHUB_EVENT_NAME: "pull_request", GITHUB_BASE_REF: "master", GITHUB_HEAD_REF: "x" };
const trackIntoMaster = { GITHUB_EVENT_NAME: "pull_request", GITHUB_BASE_REF: "master", GITHUB_HEAD_REF: "track/math" };
const schedule = { GITHUB_EVENT_NAME: "schedule", GITHUB_REF_NAME: "master" };

// published: fetched, anywhere
for (const env of [intoTrack, intoMaster, schedule]) assert.equal(await run(async () => [], env), "fetched");

// on a track, an unpublished pin (one, or several) skips the tests
const one = failure(unpublished("sagebrush-engine.wasm"));
const two = failure(unpublished("sagebrush-engine.wasm"), unpublished("sagebrush-mp.wasm"));
for (const env of [intoTrack, pushTrack]) {
  assert.equal(await run(throws(one), env), "skipped");
  assert.equal(await run(throws(two), env), "skipped");
}

// off a track, the same 404 fails: master's pins are published, and a track's pull into master is strict
for (const env of [intoMaster, trackIntoMaster, schedule, {}]) await assert.rejects(run(throws(one), env), /404/);

// on a track, anything but 404s only fails: a network error, a corrupt object, a 404 mixed with another failure
const network = failure("sagebrush-engine.wasm: https://x/y.wasm: fetch failed (ECONNRESET)");
const corrupt = failure("sagebrush-mp.wasm: https://x/y.wasm: sha256 mismatch");
const mixed = failure(unpublished("sagebrush-engine.wasm"), "sagebrush-mp.wasm: https://x/y.wasm: 503");
const local = failure("sagebrush-engine.wasm: wasm/sagebrush-engine.wasm matches neither its pin, a local build's sidecar nor an earlier fetch: rerun with --force to replace it");
for (const error of [network, corrupt, mixed, local, new Error("the whole run took more than 240 s")]) {
  await assert.rejects(run(throws(error), intoTrack), (e) => e === error);
}

// a module new in MODULES whose pin is pending (wasm-fetch's refusal, before any request): skipped anywhere, master too
const noPin = (names) => new Error(`wasm-fetch: ${names.join(", ")} has no pin yet (a module new in MODULES, pinned by master's pin commit after the merge): build this commit's modules instead (node scripts/build-engine.mjs)`);
for (const env of [intoMaster, trackIntoMaster, schedule, intoTrack, {}]) {
  assert.equal(await run(throws(noPin(["sagebrush-cloud-core.wasm"])), env), "skipped-pending");
  assert.equal(await run(throws(noPin(["sagebrush-cloud-core.wasm", "sagebrush-mp.wasm"])), env), "skipped-pending");
}
// ...and only that: a real fetch failure still fails off a track (the 404 above), and so do a refusal naming a module
// the scripts don't know, one with another failure after it, and a refusal of a different kind
const stranger = noPin(["sagebrush-other.wasm"]);
const withMore = new Error(`${noPin(["sagebrush-cloud-core.wasm"]).message}\nsagebrush-mp.wasm: https://x/y.wasm: 503`);
const other = new Error("wasm-fetch --release: this commit's pin is pending (wasm/pins.json records another source's build, or none)");
for (const error of [network, corrupt, stranger, withMore, other]) await assert.rejects(run(throws(error), intoMaster), (e) => e === error);
// (and only the whole refusal: anything after it on its line, or after a carriage return, fails; the Codex review of #16689)
const trailing = new Error(`${noPin(["sagebrush-cloud-core.wasm"]).message} sagebrush-mp.wasm: sha256 mismatch`);
const afterCr = new Error(`${noPin(["sagebrush-cloud-core.wasm"]).message}\rsagebrush-mp.wasm: https://x/y.wasm: sha256 mismatch`);
const crInside = new Error(noPin(["sagebrush-cloud-core.wasm"]).message.replace(" has no pin yet", "\r has no pin yet"));
for (const error of [trailing, afterCr, crInside]) await assert.rejects(run(throws(error), intoMaster), (e) => e === error);

// the real refusal (wasm-fetch on pins that omit the newest module, before any request) is the one pinPending accepts:
// if wasm-fetch's wording drifts, this fails rather than the skip silently stopping; and a pins.json naming "modules"
// twice (JSON.parse keeps the last: a tampered first set hidden behind a second that omits a pin) is refused as
// malformed, never read as pending and skipped (the Codex review of #16689)
{
  const dir = mkdtempSync(join(tmpdir(), "optional-wasm-"));
  try {
    mkdirSync(join(dir, "wasm"));
    const pin = { sha256: "a".repeat(64), bytes: 1 };
    const partial = Object.fromEntries(MODULES.slice(0, -1).map((n) => [n, pin]));
    const fetchAt = () => fetchModules({ root: dir, base: "http://127.0.0.1:9/", cacheDir: join(dir, "cache"), offline: true, log: () => {} });
    writeFileSync(join(dir, "wasm", "pins.json"), JSON.stringify({ v: 1, modules: partial }));
    let real = null;
    await fetchAt().catch((e) => { real = e; });
    assert.ok(real && pinPending(real), `the real refusal is pending: ${real?.message}`);
    // (the review's case: the first "modules" holds only a tampered pin of an existing module, the second every other
    // module's, so no module name repeats; JSON.parse keeps the second, and the existing module would read as pending)
    const tampered = JSON.stringify({ "sagebrush-mp.wasm": { sha256: "b".repeat(64), bytes: 2 } });
    const others = JSON.stringify(Object.fromEntries(MODULES.filter((n) => n !== "sagebrush-mp.wasm").map((n) => [n, pin])));
    // (literally, and with the first key escaped, "\\u006dodules": every key is compared decoded)
    for (const key of ['"modules"', '"\\u006dodules"']) {
      writeFileSync(join(dir, "wasm", "pins.json"), `{"v": 1, ${key}: ${tampered}, "modules": ${others}}`);
      let twice = null;
      await fetchAt().catch((e) => { twice = e; });
      assert.ok(twice && !pinPending(twice) && /more than once/.test(twice.message), `a pins.json naming "modules" twice (${key}) is refused as malformed: ${twice?.message}`);
      await assert.rejects(run(throws(twice), intoMaster), (e) => e === twice);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// the command line the workflow runs, on a scratch root whose pins omit the newest module: exit 0, skip=true in
// GITHUB_OUTPUT and the pending line in the step summary (the Codex review of #16689: the wrapper's rows alone passed
// with the output written as skip=false)
{
  // (made under a SYMLINK to the temporary directory, then resolved: the CLI's own entry check compares its resolved
  // module path with argv[1], so an unresolved path through a symlinked TMPDIR never runs it; the Codex review of #16719)
  const linked = join(mkdtempSync(join(tmpdir(), "optional-wasm-link-")), "tmp");
  symlinkSync(tmpdir(), linked);
  const dir = realpathSync(mkdtempSync(join(linked, "optional-wasm-cli-")));
  try {
    mkdirSync(join(dir, "wasm"));
    mkdirSync(join(dir, "scripts"));
    for (const f of ["optional-wasm.mjs", "wasm-fetch.mjs", "wasm-fetch-or-build.mjs", "pin-policy.mjs", "wasm-modules.mjs"]) copyFileSync(new URL(f, import.meta.url), join(dir, "scripts", f));
    const pin = { sha256: "a".repeat(64), bytes: 1 };
    writeFileSync(join(dir, "wasm", "pins.json"), JSON.stringify({ v: 1, modules: Object.fromEntries(MODULES.slice(0, -1).map((n) => [n, pin])) }));
    // (a checkout whose origin's master, the base, omits the newest module's pin too)
    const g = (...a) => execFileSync("git", ["-C", dir, ...a], { stdio: "ignore", env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" } });
    execFileSync("git", ["init", "-q", "--bare", "-b", "master", join(dir, "origin.git")]);
    g("init", "-q", "-b", "master");
    g("add", "wasm/pins.json");
    g("commit", "-qm", "pins");
    g("remote", "add", "origin", `file://${join(dir, "origin.git")}`);
    g("push", "-q", "origin", "HEAD:refs/heads/master");
    const out = join(dir, "out"), summary = join(dir, "summary");
    const r = spawnSync(process.execPath, [join(dir, "scripts", "optional-wasm.mjs")], { cwd: dir, encoding: "utf8",
      env: { ...process.env, GITHUB_OUTPUT: out, GITHUB_STEP_SUMMARY: summary, GITHUB_EVENT_NAME: "pull_request", GITHUB_BASE_REF: "master", GITHUB_HEAD_REF: "x", SAGEBRUSH_WASM_BASE: "http://127.0.0.1:9/", SAGEBRUSH_WASM_CACHE: join(dir, "cache") } });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(readFileSync(out, "utf8"), "skip=true\n", "the CLI writes skip=true");
    assert.ok(readFileSync(summary, "utf8").includes(SKIPPED_PENDING), "the CLI writes the pending line to the summary");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// #16691: only a module the BASE branch doesn't pin either is new.  One the base pins was dropped here: that fails; and
// a base whose pins can't be read fails too, never a skip
const cloud = noPin(["sagebrush-cloud-core.wasm"]);
await assert.rejects(run(throws(cloud), intoMaster, () => ["sagebrush-engine.wasm", "sagebrush-cloud-core.wasm"]), (e) => e === cloud);
await assert.rejects(run(throws(cloud), intoMaster, () => { throw new Error("fetch failed"); }), (e) => e === cloud);
assert.equal(await run(throws(cloud), intoMaster, () => MODULES.slice(0, -1)), "skipped-pending");
// (several pending, the base pinning only ONE of them: that one was dropped, and it fails; the Codex review of #16728)
const partlyDropped = noPin(["sagebrush-mp.wasm", "sagebrush-cloud-core.wasm"]);
await assert.rejects(run(throws(partlyDropped), intoMaster, () => ["sagebrush-mp.wasm"]), (e) => e === partlyDropped);
assert.equal(await run(throws(partlyDropped), intoMaster, () => ["sagebrush-engine.wasm"]), "skipped-pending");
// ...read from the base branch itself, at depth 1: a bare origin whose master pins (or doesn't pin) the module
{
  const dir = mkdtempSync(join(tmpdir(), "optional-wasm-base-"));
  const gitIn = (cwd, ...a) => execFileSync("git", ["-C", cwd, ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" } });
  try {
    const origin = join(dir, "origin.git"), work = join(dir, "work"), head = join(dir, "head");
    execFileSync("git", ["init", "-q", "--bare", "-b", "master", origin]);
    mkdirSync(join(work, "wasm"), { recursive: true });
    gitIn(work, "init", "-q", "-b", "master");
    const pin = { sha256: "a".repeat(64), bytes: 1 };
    const pinsOf = (names) => JSON.stringify({ v: 1, modules: Object.fromEntries(names.map((n) => [n, pin])) });
    writeFileSync(join(work, "wasm", "pins.json"), pinsOf(MODULES.slice(0, -1)));
    gitIn(work, "add", "-A");
    gitIn(work, "commit", "-qm", "base without the new module's pin");
    gitIn(work, "push", "-q", origin, "HEAD:refs/heads/master");
    execFileSync("git", ["clone", "-q", "--depth=1", `file://${origin}`, head]);
    const env = { GITHUB_BASE_REF: "master" };
    assert.deepEqual(basePinnedNames({ root: head, env }), MODULES.slice(0, -1), "the base's pins, fetched at depth 1");
    writeFileSync(join(work, "wasm", "pins.json"), pinsOf(MODULES));
    gitIn(work, "commit", "-qam", "base pins every module");
    gitIn(work, "push", "-q", origin, "HEAD:refs/heads/master");
    assert.deepEqual(basePinnedNames({ root: head, env }), MODULES, "...fetched afresh: now every module");
    assert.throws(() => basePinnedNames({ root: head, env: { GITHUB_BASE_REF: "no-such-branch" } }), /./, "a base that can't be fetched throws");
    assert.throws(() => basePinnedNames({ root: head, env: {} }), /no base branch/, "no base named: throws");
    // any branch name git takes, "release+fix" too (the Codex review of #16728: a character list refused it); a name
    // git refuses (or one an option could hide in) throws before the fetch
    gitIn(work, "push", "-q", origin, "HEAD:refs/heads/release+fix");
    assert.deepEqual(basePinnedNames({ root: head, env: { GITHUB_BASE_REF: "release+fix" } }), MODULES, "a release+fix base is read");
    for (const bad of ["-x", "--upload-pack=x", "a..b", "a b", "a~1", "a:b", "x.lock", ""])
      assert.throws(() => basePinnedNames({ root: head, env: { GITHUB_BASE_REF: bad, GITHUB_REF_NAME: bad } }), /no base branch/, `the base ${JSON.stringify(bad)} is refused`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// the workflow: every step after the fetch is skipped when it says skip, and nothing else fetches the modules
const yml = readFileSync(new URL("../.github/workflows/optional.yml", import.meta.url), "utf8");
const steps = yml.slice(yml.indexOf("\n    steps:\n")).split("\n      - ").slice(1);
const at = steps.findIndex((s) => s.includes("run: node scripts/optional-wasm.mjs"));
assert.ok(at > 0 && /\bid: wasm\b/.test(steps[at]), "optional.yml fetches the modules with scripts/optional-wasm.mjs (id: wasm)");
assert.ok(!yml.includes("./.github/actions/wasm-modules") && !yml.includes("wasm-fetch.mjs"), "optional.yml fetches only through optional-wasm.mjs");
for (const s of steps.slice(at + 1)) assert.ok(s.includes("if: steps.wasm.outputs.skip != 'true'"), `not skipped with the modules: ${s.split("\n")[0]}`);

// wasm-modules.mjs imports only node: builtins: web/cloud/auto-dev runs core's sourceOf only when this one file's blob is
// the checkout's own, so nothing it runs may live in another file (and its auto-dev test copies only this file)
{
  const text = readFileSync(new URL("./wasm-modules.mjs", import.meta.url), "utf8");
  const specs = [...text.matchAll(/^\s*(?:import|export)\b[^;]*?\bfrom\s+["']([^"']+)["']/gm), ...text.matchAll(/\bimport\(\s*["'`]([^"'`]+)/g)].map((m) => m[1]);
  assert.ok(specs.length > 0, "the import scan found wasm-modules.mjs's imports");
  for (const s of specs) assert.ok(s.startsWith("node:"), `wasm-modules.mjs imports ${s}: only node: builtins are allowed`);
}

// wasm-modules.mjs, and the scripts that import it, stay loadable by require(): no top-level await anywhere in its
// import graph (importing size-measure.mjs, which awaits its CLI at the top level, made core-api-changes.test.js and
// core's sourceOf throw ERR_REQUIRE_ASYNC_MODULE in the merge trains)
for (const script of ["wasm-modules.mjs", "master-newest.mjs", "core-api-surface.mjs"]) {
  const path = fileURLToPath(new URL(`./${script}`, import.meta.url));
  const r = spawnSync(process.execPath, ["-e", `require(${JSON.stringify(path)})`], { encoding: "utf8", timeout: 60_000 });
  assert.equal(r.status, 0, `require() of scripts/${script} fails: ${(r.stderr || "").split("\n").find((l) => /ERR_|Error/.test(l)) ?? r.stderr}`);
}

// wasm-modules.mjs's strictParse is the same parser as size-measure.mjs's: the same value, or the same refusal
{
  const { strictParse: pinsParse } = await import("./wasm-modules.mjs");
  const { strictParse: sizeParse } = await import("./size-measure.mjs");
  const outcome = (parse, text) => { try { return { v: parse(text) }; } catch (e) { return { e: e.message }; } };
  const samples = [
    '{"v":1,"source":"' + "a".repeat(64) + '","modules":{"x.wasm":{"sha256":"' + "b".repeat(64) + '","bytes":12}}}',
    '{"a":1,"a":2}', '{"\\u0061":1,"a":2}', '{"a":1e3}', '{"a":1.0}', '{"a":-0}', '{"a":01}', '[1,2,]', '{"a":1} x',
    '{"__proto__":{"p":1}}', '"\\ud800"', '"\u0001"', "[".repeat(17) + "0" + "]".repeat(17), "[".repeat(16) + "0" + "]".repeat(16),
    " \t\n{ } ", "", "nul", "[true,false,null]",
  ];
  for (const text of samples) assert.deepEqual(outcome(pinsParse, text), outcome(sizeParse, text), `the two strictParse disagree on ${JSON.stringify(text)}`);
}
console.log("optional-wasm: all passed");
