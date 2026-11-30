// The automatic bump's pure parts: the commit selector, the PR decision and the PR body, on synthetic cases
// and on real history captured as fixtures (fixtures/: the Actions runs API and core's git answers, read once;
// the test itself needs no network).
//   node --test web/cloud/auto-dev/test-auto-bump.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { selectTarget, appPushPaths } from "./select.mjs";
import { pinsStateAt, sourcePathsOf } from "./pins.mjs";
import { gitOps } from "./bump-plan.mjs";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { decide } from "./merge-predicate.mjs";
import { makeBody, plain } from "./body.mjs";
import { appendRelease, oneAppend, RELEASES } from "./releases.mjs";
import { OVERLAY_DIRS, PROTECTED } from "./protected.mjs";
import { enabledFrom, enabledAt } from "./flag.mjs";

const fx = (f) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), "utf8");
const A = "a".repeat(40), B = "b".repeat(40), C = "c".repeat(40), L = "d".repeat(40), X = "e".repeat(40);
const run = (name, o = {}) => ({ name, event: "push", head_branch: "master", head_sha: B, run_attempt: 1, status: "completed", conclusion: "success", created_at: "2026-10-29T10:00:00Z", ...o });
const yes = () => true;
const CURRENT = { state: "current" };
const sel = (o) => selectTarget({ lock: A, head: B, runs: [run("ci"), run("app")], lastAppChange: B, isAncestor: yes, pins: CURRENT, ...o });

// ---- A: the selector
test("select: master's head, ci and app green on first attempts", () => {
  assert.deepEqual(sel({}), { target: B });
});
test("select: nothing at the lock; never sideways or backward", () => {
  assert.ok(sel({ head: A, lastAppChange: null }).none);
  assert.match(sel({ isAncestor: () => false }).none, /descend/);
});
test("select: a re-run (attempt 2, shown as the latest) refuses, red or green", () => {
  assert.match(sel({ runs: [run("ci", { run_attempt: 2 }), run("app")] }).none, /re-run/);
  assert.match(sel({ runs: [run("ci"), run("app", { run_attempt: 2, conclusion: "failure" })] }).none, /re-run/);
});
test("select: two push runs at H, one red, refuses", () => {
  assert.match(sel({ runs: [run("ci"), run("ci", { conclusion: "failure" }), run("app")] }).none, /concluded failure/);
});
test("select: schedule and dispatch runs of ci at H are ignored", () => {
  assert.ok(sel({ runs: [run("ci", { event: "schedule" }), run("ci", { event: "workflow_dispatch" }), run("app")] }).wait);
  assert.deepEqual(sel({ runs: [run("ci"), run("ci", { event: "schedule", conclusion: "failure" }), run("app")] }), { target: B });
});
test("select: cancelled refuses, in progress waits", () => {
  assert.match(sel({ runs: [run("ci", { conclusion: "cancelled" }), run("app")] }).none, /cancelled/);
  assert.ok(sel({ runs: [run("ci", { status: "in_progress", conclusion: null }), run("app")] }).wait);
});
test("select: runs on another branch or commit don't count", () => {
  assert.ok(sel({ runs: [run("ci", { head_branch: "train-50" }), run("app")] }).wait);
  assert.ok(sel({ runs: [run("ci", { head_sha: C }), run("app")] }).wait);
});
test("select: no app-path change since the lock: app isn't required", () => {
  assert.deepEqual(sel({ runs: [run("ci")], lastAppChange: null }), { target: B });
});
test("select: app required at the newest app push between the last app-path change and H", () => {
  const anc = (a, b) => a === b || (a === A) || (a === L && [X, B].includes(b)) || (a === X && b === B);
  const runs = [run("ci"), run("app", { head_sha: X, created_at: "2026-10-29T09:00:00Z" })];
  assert.deepEqual(sel({ runs, lastAppChange: L, isAncestor: anc }), { target: B });
  // (an app run before the last app-path change doesn't count)
  assert.ok(sel({ runs: [run("ci"), run("app", { head_sha: C })], lastAppChange: L, isAncestor: (a, b) => a === A || (a === C && b === B) }).wait);
  // (the newest such run red refuses, even with an older green one)
  const two = [run("ci"), run("app", { head_sha: L, created_at: "2026-10-29T08:00:00Z" }), run("app", { head_sha: X, created_at: "2026-10-29T09:00:00Z", conclusion: "failure" })];
  assert.match(sel({ runs: two, lastAppChange: L, isAncestor: anc }).none, /concluded failure/);
});
test("select: refuses malformed commits", () => {
  for (const o of [{ lock: "a" }, { head: "B".repeat(40) }, { lock: A + "\n" }, { lock: undefined }, { lastAppChange: "zz" }]) assert.ok(sel(o).none, JSON.stringify(o));
});
test("select: app.yml's push paths, as pathspecs, from the real file", () => {
  assert.deepEqual(appPushPaths(fx("app-664e9876f73d3125de2258ee1cbf74cc79391735.yml")), [":(glob)app/**", ":(glob)web/**", ":(glob)src/**", ":(glob)lib/**", ":(glob)wasm/**", ".github/workflows/app.yml"]);
  assert.throws(() => appPushPaths("on:\n  push:\n    branches: [master]\n"));
  assert.throws(() => appPushPaths("on:\n  push:\n    paths:\n      - app/**\n"));
  assert.throws(() => appPushPaths('on:\n  push:\n    paths: ["!web/**"]\n'));
});
test("select: real history (fixtures)", () => {
  const appRuns = JSON.parse(fx("app-push-runs.json"));
  for (const c of JSON.parse(fx("cases.json"))) {
    const ans = new Map(c.ancestry.map(([a, b, v]) => [`${a} ${b}`, v]));
    const isAncestor = (a, b) => {
      if (a === b) return true;
      const v = ans.get(`${a} ${b}`);
      assert.notEqual(v, undefined, `${c.name}: no captured answer for ${a.slice(0, 8)} ${b.slice(0, 8)}`);
      return v;
    };
    const runs = [...JSON.parse(fx(c.runsFile)), ...appRuns];
    const r = selectTarget({ lock: c.lock, head: c.head, runs, lastAppChange: c.lastAppChange, isAncestor, pins: CURRENT });
    assert.deepEqual(r, { target: c.head }, c.name);
    // (the same head re-run, or one push run red, refuses)
    const red = runs.map((x) => (x.name === "ci" && x.event === "push" && x.head_sha === c.head ? { ...x, conclusion: "failure" } : x));
    assert.ok(selectTarget({ lock: c.lock, head: c.head, runs: red, lastAppChange: c.lastAppChange, isAncestor, pins: CURRENT }).none, c.name);
  }
});

test("select: a head whose wasm pins aren't its own build is no target; nor one whose pins are unknown", () => {
  assert.match(sel({ pins: { state: "pending", reason: "another source's build" } }).none, /wasm pins aren't its own build: another source's build/);
  assert.match(sel({ pins: undefined }).none, /wasm pins aren't its own build: unknown/);
  assert.ok(sel({ pins: { state: "Current" } }).none, "only exactly current");
});

// ---- A2: whether a core commit's pins are its own build (pins.mjs), against a fake git and against core's own rule
const RULE = 'export const SOURCE_PATHS = [\n  "engine", // (with its toolchain)\n  "Cargo.lock",\n];\nconst h = createHash("sha256").update("wasm-source v1\\n");\n';
const srcOf = (ids) => createHash("sha256").update("wasm-source v1\n" + ids.map(([p, id]) => `${p} ${id}\n`).join("")).digest("hex");
const IDS = [["engine", "a".repeat(40)], ["Cargo.lock", "-"]];
const fakeGit = ({ files = {}, ids = Object.fromEntries(IDS), commit = true } = {}) => ({
  show: (rev, path) => { if (!(path in files)) throw new Error("absent"); return files[path]; },
  revParse: (spec) => (spec.endsWith("^{commit}") ? (commit ? "c".repeat(40) : "-") : spec.split(":")[1] in files ? "f".repeat(40) : ids[spec.split(":")[1]] ?? "-"),
});
test("pins: current when pins.json records the commit's own source, by core's rule read as data", () => {
  assert.deepEqual(sourcePathsOf(RULE), ["engine", "Cargo.lock"]);
  const files = { "wasm/pins.json": JSON.stringify({ source: srcOf(IDS) }), "scripts/wasm-modules.mjs": RULE };
  assert.equal(pinsStateAt(fakeGit({ files }), "HEAD").state, "current");
  // (one source path's object changed: the pins are another source's build)
  const moved = pinsStateAt(fakeGit({ files, ids: { engine: "b".repeat(40) } }), "HEAD");
  assert.equal(moved.state, "pending");
  assert.match(moved.reason, /another source's build/);
});
test("pins: fail closed on what can't be read, a missing pins.json included (as core's own pinsState)", () => {
  const ok = { "wasm/pins.json": JSON.stringify({ source: srcOf(IDS) }), "scripts/wasm-modules.mjs": RULE };
  assert.equal(pinsStateAt(fakeGit({ files: {} }), "HEAD").state, "pending");
  assert.equal(pinsStateAt(fakeGit({ files: ok, commit: false }), "HEAD").state, "pending");
  assert.equal(pinsStateAt(fakeGit({ files: { ...ok, "wasm/pins.json": "{" } }), "HEAD").state, "pending");
  assert.equal(pinsStateAt(fakeGit({ files: { ...ok, "wasm/pins.json": "{}" } }), "HEAD").state, "pending");
  assert.equal(pinsStateAt(fakeGit({ files: { "wasm/pins.json": ok["wasm/pins.json"] } }), "HEAD").state, "pending");
  // (a rule this can't read: another tag, a computed list, an escaped string)
  for (const rule of [RULE.replace("wasm-source v1", "wasm-source v2"), 'export const SOURCE_PATHS = [...A, "engine"];\n"wasm-source v1\\n"', 'export const SOURCE_PATHS = ["en\\gine"];\n"wasm-source v1\\n"'])
    assert.equal(pinsStateAt(fakeGit({ files: { ...ok, "scripts/wasm-modules.mjs": rule } }), "HEAD").state, "pending", rule);
  // (pins.json present but unreadable: not taken for an absent one)
  const g = fakeGit({ files: ok });
  assert.equal(pinsStateAt({ ...g, show: (r, p) => { if (p === "wasm/pins.json") throw new Error("io"); return g.show(r, p); } }, "HEAD").state, "pending");
  // (git failing everywhere after the commit check)
  const broken = { show: () => { throw new Error("git died"); }, revParse: (s) => (s.endsWith("^{commit}") ? "c".repeat(40) : "-") };
  assert.match(pinsStateAt(broken, "HEAD").reason, /no readable wasm\/pins\.json \(git died\)/);
});
test("pins: the same answer as core's own pinsState, on the core checkout these tests run in", async (t) => {
  const core = process.cwd();
  if (!existsSync(join(core, ".git")) || !existsSync(join(core, "scripts", "wasm-modules.mjs")) || !existsSync(join(core, "wasm", "pins.json"))) return t.skip("not run in a core checkout with pins");
  const mod = await import(pathToFileURL(join(core, "scripts", "wasm-modules.mjs")).href);
  if (typeof mod.pinsState !== "function") return t.skip("this core has no pinsState");
  assert.equal(pinsStateAt(gitOps(core), "HEAD").state, mod.pinsState(core));
});

// ---- C: the PR decision
const APP = "sagebrush-bump[bot]", REPO = { full_name: "sagemathinc/sagebrush-cloud-private" };
const PR = { state: "open", merged: false, draft: false, user: { login: APP }, head: { ref: "auto/core-bbbbbbbb-aaaaaaaa", sha: C, repo: REPO }, base: { ref: "main", sha: A, repo: REPO }, labels: [] };
const R1 = { id: 1, name: "ci", event: "pull_request", head_sha: C, run_attempt: 1, status: "completed", conclusion: "success" };
const JOBS = [{ name: "cloud", conclusion: "success" }, { name: "cloud-lti", conclusion: "success" }];
const REG0 = '[\n  {"n": 1, "core": "' + "1".repeat(40) + '"},\n  {"n": 2, "core": "' + A + '"}\n]\n';
const REG1 = appendRelease(REG0, B).text;
const FILES = [{ filename: "core.lock", status: "modified" }, { filename: RELEASES, status: "modified" }];
const ok = { pr: PR, files: FILES, lockAtHead: B + "\n", headParents: [A], runs: [R1], jobsAttempt1: { 1: JOBS }, mainHead: A, app: APP, releasesBase: REG0, releasesHead: REG1, protectedPaths: [], enabled: true };
const act = (patch) => decide({ ...ok, ...patch });
const blocks = (patch, why) => assert.equal(act(patch).action, "block", why);

test("decide: every condition met: merge", () => {
  assert.deepEqual(act({}), { action: "merge", reasons: [] });
});
test("decide: already merged or closed is a no-op", () => {
  assert.equal(act({ pr: { ...PR, merged: true, state: "closed" } }).action, "noop");
  assert.equal(act({ pr: { ...PR, state: "closed" } }).action, "noop");
});
test("decide: the bump commit's parent isn't main's head: close", () => {
  assert.equal(act({ mainHead: L }).action, "close");
  assert.equal(act({ headParents: [L] }).action, "close");
  assert.equal(act({ headParents: [A, L] }).action, "close");
  assert.equal(act({ mainHead: undefined }).action, "close");
});
test("decide: another author, a fork, a draft, the wrong branch or base", () => {
  blocks({ pr: { ...PR, user: { login: "someone" } } }, "author");
  blocks({ app: undefined }, "no app configured");
  blocks({ pr: { ...PR, head: { ...PR.head, repo: { full_name: "x/fork" } } } }, "fork");
  blocks({ pr: { ...PR, draft: true } }, "draft");
  blocks({ pr: { ...PR, head: { ...PR.head, ref: "auto/core-bbbbbbbb" } } }, "old branch form");
  blocks({ pr: { ...PR, head: { ...PR.head, ref: "auto/core-bbbbbbbb-cccccccc" } } }, "branch names another main");
  blocks({ pr: { ...PR, base: { ...PR.base, ref: "release" } } }, "base");
});
test("decide: exactly core.lock and releases.json, a lock that doesn't match the branch", () => {
  blocks({ files: [...ok.files, { filename: ".github/workflows/ci.yml", status: "modified" }] }, "extra file");
  blocks({ files: [{ filename: "core.lock", status: "modified" }] }, "core.lock alone (no release entry)");
  blocks({ files: [FILES[1]] }, "releases.json alone");
  blocks({ files: [{ filename: "core.lock", status: "added" }, FILES[1]] }, "added");
  blocks({ files: [FILES[0], { filename: RELEASES, status: "added" }] }, "registry added");
  blocks({ files: [] }, "none");
  blocks({ lockAtHead: C + "\n" }, "another commit");
  blocks({ lockAtHead: B }, "no newline");
  blocks({ lockAtHead: B + "\n" + B + "\n" }, "two lines");
});
test("decide: the registry at the head is main's with exactly the one entry appended", () => {
  blocks({ releasesHead: REG0 }, "nothing appended");
  blocks({ releasesHead: appendRelease(REG0, C).text }, "an entry for another core");
  blocks({ releasesHead: appendRelease(REG1, C).text }, "two entries appended");
  blocks({ releasesHead: REG1.replace('{"n": 3', '{"n": 4') }, "the wrong n");
  blocks({ releasesHead: REG1.replace("\n]\n", "]\n") }, "reformatted");
  blocks({ releasesHead: REG1.replace(/"n": 1, "core": "1+"/, '"n": 1, "core": "' + "9".repeat(40) + '"') }, "an earlier entry changed");
  blocks({ releasesBase: undefined }, "no base registry read");
  blocks({ releasesHead: undefined }, "no head registry read");
});
test("decide: a protected path changed in core blocks it, labelled auto-blocked:overlay; uncomputed blocks too", () => {
  const d = act({ protectedPaths: ["web/share/server.ts"] });
  assert.equal(d.action, "block");
  assert.equal(d.label, "auto-blocked:overlay");
  assert.ok(d.reasons.some((r) => r.includes("web/share/server.ts")));
  blocks({ protectedPaths: null }, "not computed");
  blocks({ protectedPaths: undefined }, "not given");
  assert.equal(act({}).label, undefined);
});
test("decide: the switch off: a PR that would merge waits for a person; nothing else changes", () => {
  for (const enabled of [false, undefined, "true", 1]) {
    const d = act({ enabled });
    assert.equal(d.action, "wait", String(enabled));
    assert.match(d.reasons[0], /automatic merge is off/);
  }
  blocks({ enabled: false, protectedPaths: ["web/cloud/site/x.ts"] }, "a refusal is still a block with the switch off");
});
test("decide: hold, or auto-blocked, refuses (added after CI too)", () => {
  blocks({ pr: { ...PR, labels: [{ name: "hold" }] } }, "hold");
  blocks({ pr: { ...PR, labels: [{ name: "auto-blocked:ci-red" }] } }, "auto-blocked");
});
test("decide: every ci run at the head must be a green first attempt", () => {
  const R2 = { ...R1, id: 2, event: "push" };
  blocks({ runs: [R1, { ...R2, conclusion: "failure" }], jobsAttempt1: { 1: JOBS, 2: JOBS } }, "push green, pull_request red");
  assert.equal(act({ runs: [R1, { ...R2, status: "in_progress", conclusion: null }], jobsAttempt1: { 1: JOBS } }).action, "wait", "one still going");
  assert.equal(act({ runs: [{ ...R1, head_sha: A }] }).action, "wait", "a run for an old head only");
  blocks({ runs: [{ ...R1, run_attempt: 2 }] }, "re-run green");
  blocks({ jobsAttempt1: { 1: [{ name: "cloud", conclusion: "failure" }, JOBS[1]] } }, "attempt-1 jobs red (whatever attempt 2 says)");
  blocks({ jobsAttempt1: {} }, "no first-attempt jobs");
  blocks({ jobsAttempt1: { 1: [JOBS[0]] } }, "cloud-lti missing");
  blocks({ jobsAttempt1: { 1: [...JOBS, JOBS[0]] } }, "two cloud jobs");
  blocks({ jobsAttempt1: { 1: [JOBS[0], { name: "cloud-lti", conclusion: "skipped" }] } }, "lti skipped");
  blocks({ jobsAttempt1: { 1: [...JOBS, { name: "extra", conclusion: "failure" }] } }, "another job red");
  assert.equal(act({ jobsAttempt1: { 1: [...JOBS, { name: "extra", conclusion: "skipped" }] } }).action, "merge");
  assert.equal(act({ runs: [R1, R2], jobsAttempt1: { 1: JOBS, 2: JOBS } }).action, "merge", "two green runs");
});

// ---- B: the body
const facts = { old: A, new: B, count: 2, commits: [{ sha: B, subject: "web: a `tick` and @someone" }, { sha: C, subject: "line\u0007bell" }], protected: [], syncPaths: [], migrations: [] };
test("body: a quiet bump says so", () => {
  const b = makeBody(facts);
  assert.match(b, /`aaaaaaaa` -> `bbbbbbbb` \(2 commits\)/);
  assert.match(b, /Protected paths changed in core: none/);
  assert.match(b, /Sync probe and purge canary: not needed/);
  assert.match(b, /Migrations changed in core: none/);
  assert.doesNotMatch(b, /need a person/);
  assert.match(makeBody(facts, { n: 38 }), /its one release entry \(n38\) in web\/sync\/releases\.json are the only changes/);
});
test("body: commit text can't format the body or mention anyone", () => {
  const b = makeBody(facts);
  const block = b.slice(b.indexOf("```\n") + 4, b.lastIndexOf("```"));
  assert.doesNotMatch(block, /`/);
  assert.doesNotMatch(block, /@someone/);
  assert.match(block, /@\u200bsomeone/);
  assert.doesNotMatch(block, /\u0007/);
  assert.equal(plain("a`b@c"), "a'b@\u200bc");
});
test("body: overlay, sync and migrations are flagged", () => {
  const b = makeBody({ ...facts, protected: ["web/cloud/sync/doc.ts"], syncPaths: ["web/sync-protocol/protocol.ts"], migrations: ["web/share/migrations/0006_x.sql"] });
  assert.match(b, /## These core changes need a person: this bump doesn't merge by itself\n\n.*\n\n- `web\/sync\/doc.ts`/);
  assert.match(b, /NEEDED: core changed `web\/sync-protocol\/protocol.ts`/);
  assert.match(b, /Migrations changed in core: 1, which ship through core\.lock \(the D1 check below stops the DEV deploy on each\): /);
  assert.match(b, /under the protected paths: web\/site, web\/files, web\/sync, web\/lti, web\/fund \(cloud's own copies replace core's: each needs a cloud port first\) and web\/share/);
  assert.match(b, /Protected paths changed in core: 1 \(above\): blocked, auto-blocked:overlay/);
});
test("body: a long range says how many it shows; short commits refuse", () => {
  assert.match(makeBody({ ...facts, count: 80 }), /## Commits \(the newest 2 of 80\)/);
  assert.throws(() => makeBody({ ...facts, old: "abc" }));
});

// ---- the registry's one entry (releases.mjs)
test("releases: append in the file's own layout; refuse a malformed or reformatted registry, or a registered core", () => {
  const r = appendRelease(REG0, B);
  assert.equal(r.n, 3);
  assert.equal(r.text, REG0.replace("\n]\n", ',\n  {"n": 3, "core": "' + B + '"}\n]\n'));
  assert.throws(() => appendRelease(REG0, "abc"), /full core/);
  assert.throws(() => appendRelease(REG0, A), /already registered/);
  assert.throws(() => appendRelease("[]\n", B), /non-empty/);
  assert.throws(() => appendRelease("x", B), /isn't JSON/);
  assert.throws(() => appendRelease(REG0.replace('"n": 2', '"n": 3'), B), /entry 1/);
  assert.throws(() => appendRelease(JSON.stringify(JSON.parse(REG0)), B), /layout/);
  assert.throws(() => appendRelease(REG0.replace('{"n": 1, "core"', '{"core": "x", "n": 1, "core"'), B));
  assert.deepEqual(oneAppend(REG0, r.text, B), []);
  assert.equal(oneAppend(REG0, REG0, B).length, 1);
});
test("releases: the real registry is in the layout the bump keeps", () => {
  const real = readFileSync(new URL("../sync/releases.json", import.meta.url), "utf8");
  const last = JSON.parse(real).at(-1);
  const r = appendRelease(real, "f".repeat(40));
  assert.equal(r.n, last.n + 1);
  assert.ok(r.text.startsWith(real.slice(0, -3)));
});

// ---- the protected paths (protected.mjs)
test("protected: the overlay is exactly build-release.sh's DIRS, and web/share is in", () => {
  const sh = readFileSync(new URL("../deploy/build-release.sh", import.meta.url), "utf8");
  const dirs = /^DIRS=\(([^)]*)\)$/m.exec(sh)?.[1].split(/\s+/).filter(Boolean).map((d) => `web/${d}`);
  assert.deepEqual(dirs, OVERLAY_DIRS);
  assert.deepEqual(PROTECTED, [...OVERLAY_DIRS, "web/share"]);
});

// ---- the switch (flag.mjs)
test("flag: on only for exactly {\"enabled\": true}; the repository's own is off", () => {
  assert.equal(enabledFrom('{"enabled": true}'), true);
  for (const x of ['{"enabled": false}', '{"enabled": "true"}', '{"enabled": 1}', '{"enabled": true, "x": 1}', "[true]", "true", "", "{"]) assert.equal(enabledFrom(x), false, x);
  assert.equal(enabledAt(() => { throw new Error("no such file"); }, A), false);
  assert.equal(enabledAt(() => '{"enabled": true}', A), true);
  assert.equal(enabledFrom(readFileSync(new URL("../../../scripts/auto-dev.config.json", import.meta.url), "utf8")), true, "it is on");
});
