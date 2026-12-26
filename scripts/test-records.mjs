// ci: records order=10
// The generated records (scripts/records.mjs) and their acceptance (scripts/accepted.mjs): the comparison's classes
// on planted records, the acceptance's exact form, and both generators run twice on this tree with the same result.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildAll, compareAll, compareInterrupt, compareMatrixAlloc, generatorChanges, jobText, report, syncBase, verdict } from "./records.mjs";
import { execFileSync } from "node:child_process";
import { collect, parseAcceptance } from "./accepted.mjs";
import { compareRecords } from "./arraybuffer-sites-check.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
let n = 0;
const H = "a".repeat(40), H2 = "b".repeat(40);

// ---- matrix allocation sites: a new site and a raised count need a sign-off; the rest is mechanical
{
  const c = compareMatrixAlloc({ a: 1, b: 2, c: 1 }, { a: 1, b: 3, d: 1, c: 0 });
  assert.deepEqual(c["matrix-alloc:new-site"], ["count 2 -> 3: b", "new site: d"]);
  assert.deepEqual(c.mechanical, ["count 1 -> 0: c"]);
  assert.deepEqual(compareMatrixAlloc({ a: 2, gone: 1 }, { a: 1 }), { "matrix-alloc:new-site": [], mechanical: ["count 2 -> 1: a", "removed: gone"] });
  n += 3;
}

// ---- the interrupt matrix
const fp = (o = {}) => ({ backedges: { valid: true, sites: 4, sha: "x" }, pollSites: { "a.ts": 2, "b.ts": 1 }, registries: { m: 1 }, libModules: { count: 1 }, ...o });
const E = (transport, status, family) => ({ transport, status, family });
{
  const base = { fingerprints: fp(), entries: [E("engineCall:x", "case"), E("engineCall:y", "planned", "F"), E("engineCall:z", "case"), E("wasm:old.ts", "planned")] };
  const head = {
    fingerprints: fp({ pollSites: { "a.ts": 1, "b.ts": 3 }, registries: { m: 2 } }),
    entries: [E("engineCall:x", "planned", "F"), E("engineCall:y", "planned", "F"), E("engineCall:z", "case"), E("symCall:new", "cheap-candidate", "G"), E("mpCall:c", "case")],
  };
  const c = compareInterrupt(base, head);
  // (x: a case now planned is uncovered; y: planned before and after is not new)
  assert.deepEqual(c["interrupt:uncovered"], ["engineCall:x: planned (F)", "symCall:new: cheap-candidate (G)"]);
  assert.deepEqual(c["interrupt:case-lost"], []);
  assert.deepEqual(c["interrupt:poll-sites"], ["a.ts: 2 -> 1"]);
  assert.deepEqual(c["interrupt:backedges"], []);
  assert.deepEqual(c.mechanical, ["new: mpCall:c (case)", "removed: wasm:old.ts", "poll sites b.ts: 1 -> 3", "fingerprint registries changed"]);
  const lost = compareInterrupt({ fingerprints: fp(), entries: [E("t", "case")] }, { fingerprints: fp({ backedges: { valid: false, sites: 3 } }), entries: [E("t", "cheap")] });
  assert.deepEqual(lost["interrupt:case-lost"], ["t: case -> cheap"]);
  assert.deepEqual(lost["interrupt:backedges"], ["the compiler's back-edge check (src/emit.ts INTR_CHECK) is no longer valid", "back-edge check sites 4 -> 3"]);
  // (the same count, still valid, but the emitting sites changed: a loop form that no longer polls, another that does)
  const moved = compareInterrupt({ fingerprints: fp(), entries: [] }, { fingerprints: fp({ backedges: { valid: true, sites: 4, sha: "y" } }), entries: [] });
  assert.deepEqual(moved["interrupt:backedges"], ["back-edge check or its emitting sites changed (sha x -> y)"]);
  const text = compareInterrupt({ fingerprints: fp(), entries: [] }, { fingerprints: fp({ backedges: { valid: true, sites: 4, sha: "x", check: "other" } }), entries: [] });
  assert.equal(text["interrupt:backedges"].length, 1);
  assert.deepEqual(compareInterrupt({ fingerprints: fp(), entries: [] }, { fingerprints: fp(), entries: [] })["interrupt:backedges"], []);
  n += 10;
}

// ---- the js-arraybuffer record: a kind changed, a risky record gone (not merely edited) and a declaration newly
// allocating need a sign-off
{
  const D = (decl, cls, via) => ({ decl, class: cls, ...(via ? { via } : {}) });
  const K = (decl, text, n = 0) => `a.ts :: ${decl} :: ${text} #${n}`;
  const base = {
    records: { [K("f", "g ( )")]: "opaque", [K("f", "new U ( )")]: "store", [K("f", "h ( )")]: "opaque", [K("s", "new V ( )")]: "store", [K("d", "x [ k ] ( )")]: "delegating" },
    derived: { f1: D("a.ts :: f", "no-new-store"), f2: D("a.ts :: g", "allocates", "x"), f3: D("a.ts :: h", "allocates", "y"), f5: D("a.ts :: e", "allocates", "u") },
  };
  const head = {
    // (s's store edited: new V ( 2 ), the same declaration and kind; d's delegating record deleted)
    records: { [K("f", "g ( )")]: "delegating", [K("f", "new U ( )")]: "store", [K("s", "new V ( 2 )")]: "store", [K("n", "new W ( )")]: "store" },
    // (f1 newly allocating; f2 unchanged; f3 no longer; e's body edited (a new fingerprint, allocating before and
    // after); m a new declaration that allocates)
    derived: { f1: D("a.ts :: f", "allocates", "z"), f2: D("a.ts :: g", "allocates", "x"), f3: D("a.ts :: h", "no-new-store"), f6: D("a.ts :: e", "allocates", "u"), f4: D("b.ts :: m", "allocates", "w") },
  };
  const c = compareRecords(base, head);
  assert.deepEqual(c["arraybuffer:kind-changed"], [`opaque -> delegating: ${K("f", "g ( )")}`]);
  assert.deepEqual(c["arraybuffer:store-gone"], [`delegating: ${K("d", "x [ k ] ( )")}`]);
  assert.deepEqual(c["arraybuffer:allocates"], ["a.ts :: f, via z"]);
  assert.ok(c.mechanical.includes(`record gone: ${K("s", "new V ( )")}`) && c.mechanical.includes(`record gone: ${K("f", "h ( )")}`), "an edited store and an opaque record gone are reported");
  assert.ok(c.mechanical.includes("new declaration (allocates): b.ts :: m") && c.mechanical.includes("a.ts :: h: allocates -> no-new-store"), "a new allocating declaration is reported");
  assert.ok(!c.mechanical.some((m) => m.includes(":: e")), "an edited allocating declaration is no change at all");
  // (the mutant the review named: a fingerprint not in the base read as new would sign off every edited allocating declaration)
  const edited = compareRecords({ records: {}, derived: { f5: D("a.ts :: e", "allocates", "u") } }, { records: {}, derived: { f6: D("a.ts :: e", "allocates", "u") } });
  assert.deepEqual(edited["arraybuffer:allocates"], []);
  // (two declarations sharing a name, one allocating and one not: the edited non-allocating one that now allocates,
  // under a new fingerprint, is signed off, never masked by its twin)
  const twins = { records: {}, derived: { t1: D("a.ts :: helper", "no-new-store"), t2: D("a.ts :: helper", "allocates", "v") } };
  assert.deepEqual(compareRecords(twins, { records: {}, derived: { t3: D("a.ts :: helper", "allocates", "w"), t2: D("a.ts :: helper", "allocates", "v") } })["arraybuffer:allocates"], ["a.ts :: helper, via w"]);
  // (a record gone while its declaration's body is unchanged: made clean by a type elsewhere; deleted code is not)
  const cleanBase = { records: { [K("f", "g ( )")]: "opaque", [K("q", "h ( )")]: "opaque" }, declOf: { [K("f", "g ( )")]: "F", [K("q", "h ( )")]: "Q" }, fps: ["F", "Q"], derived: {} };
  const cleaned = compareRecords(cleanBase, { records: {}, declOf: {}, fps: ["F"], derived: {} });
  assert.deepEqual(cleaned["arraybuffer:made-clean"], [`opaque: ${K("f", "g ( )")}`]);
  assert.ok(cleaned.mechanical.includes(`record gone: ${K("q", "h ( )")}`), "a record of a changed or deleted declaration is reported");
  // (a store record deleted outright, nothing new in its declaration, still needs one)
  assert.deepEqual(compareRecords({ records: { [K("s", "new V ( )")]: "store" }, derived: {} }, { records: {}, derived: {} })["arraybuffer:store-gone"], [`store: ${K("s", "new V ( )")}`]);
  n += 11;
}

// ---- the acceptance: exactly one form, bound to the head, from an allowed account
{
  assert.equal(parseAcceptance("LGTM", "records", H), null);
  assert.deepEqual(parseAcceptance(`records-accepted ${H}\nmatrix-alloc:new-site: bounded by _shape\n`, "records", H), { classes: { "matrix-alloc:new-site": "bounded by _shape" } });
  assert.deepEqual(parseAcceptance(`records-accepted ${H}\r\na:b: x\r\nc:d: y`, "records", H).classes, { "a:b": "x", "c:d": "y" });
  for (const [body, why] of [
    [`records-accepted ${H.slice(0, 12)}\na:b: x`, /exactly/],
    [`records-accepted ${H.toUpperCase()}\na:b: x`, /exactly/],
    [`records-accepted ${H} \na:b: x`, /exactly/],
    [`records-accepted ${H2}\na:b: x`, /not the head/],
    [`records-accepted ${H}`, /names no class/],
    [`records-accepted ${H}\na:b: x\nthanks!`, /not a "<class>: <reason>" line/],
    [`records-accepted ${H}\na:b:`, /not a "<class>: <reason>" line/],
  ]) assert.match(parseAcceptance(body, "records", H).error, why, body);
  assert.equal(parseAcceptance(`> records-accepted ${H}\na:b: x`, "records", H), null);
  const got = collect(
    [
      { login: "someone", body: `records-accepted ${H}\nx:y: mine`, url: "u1" },
      { login: "wstein-agents", body: `records-accepted ${H}\na:b: one`, url: "u2" },
      { login: "WSTEIN-AGENTS", body: `records-accepted ${H}\nc:d: two`, url: "u3" },
      { login: "wstein-agents", body: `records-accepted ${H2}\ne:f: old head`, url: "u4" },
      { login: "wstein-agents", body: "a comment", url: "u5" },
    ],
    "records",
    H,
  );
  assert.deepEqual(got.classes, { "a:b": "one", "c:d": "two" });
  assert.deepEqual(got.comments, ["u2", "u3"]);
  assert.deepEqual(got.ignored.map((i) => i.url), ["u1", "u4"]);
  n += 14;
}

// ---- the verdict and its report: every sign-off class accepted, or the job fails naming the rest
{
  const cmp = { signoff: { "a:b": ["one"], "c:d": ["two", "three"] }, mechanical: { "r.json": ["m"] } };
  assert.deepEqual(verdict(cmp, null), ["a:b", "c:d"]);
  assert.deepEqual(verdict(cmp, { classes: { "a:b": "why" } }), ["c:d"]);
  assert.deepEqual(verdict(cmp, { classes: { "a:b": "x", "c:d": "y", "e:f": "z" } }), []);
  const text = report(cmp, ["c:d"], { classes: { "a:b": "why" } });
  assert.match(text, /\*\*a:b\*\* \(1\): accepted: why/);
  assert.match(text, /\*\*c:d\*\* \(2\): NOT accepted/);
  assert.match(text, /FAILED: not accepted: c:d/);
  assert.match(report({ signoff: {}, mechanical: {} }, [], null), /No change needs a sign-off/);
  n += 7;
}

// ---- a generator change is its own sign-off class
{
  const t1 = mkdtempSync(join(tmpdir(), "records-g1-")), t2 = mkdtempSync(join(tmpdir(), "records-g2-"));
  try {
    for (const t of [t1, t2]) for (const f of ["scripts/records.mjs", "test/matrix_alloc_sites.py", "web/interrupt-matrix-gen.py"]) {
      mkdirSync(join(t, dirname(f)), { recursive: true });
      writeFileSync(join(t, f), "same\n");
    }
    assert.deepEqual(generatorChanges(t1, t2), []);
    writeFileSync(join(t2, "test/matrix_alloc_sites.py"), "skips a pattern\n");
    mkdirSync(join(t2, "web"), { recursive: true });
    writeFileSync(join(t2, "web/interrupt-census.mjs"), "new\n");
    rmSync(join(t2, "scripts/records.mjs"));
    assert.deepEqual(generatorChanges(t1, t2), ["removed: scripts/records.mjs", "changed: test/matrix_alloc_sites.py", "new: web/interrupt-census.mjs"]);
    // (ci.yml counts by its records job's text alone)
    const wf = (records, other) => `on: push\njobs:\n  changes:\n    runs-on: x\n  records:\n    steps:\n      - run: ${records}\n\n  other:\n    steps:\n      - run: ${other}\n`;
    for (const t of [t1, t2]) mkdirSync(join(t, ".github/workflows"), { recursive: true });
    writeFileSync(join(t1, ".github/workflows/ci.yml"), wf("gate", "a"));
    writeFileSync(join(t2, ".github/workflows/ci.yml"), wf("gate", "b"));
    assert.ok(!generatorChanges(t1, t2).some((x) => x.includes("ci.yml")));
    writeFileSync(join(t2, ".github/workflows/ci.yml"), wf("true", "b"));
    assert.ok(generatorChanges(t1, t2).includes("changed: .github/workflows/ci.yml#records"));
    assert.equal(jobText(wf("gate", "a"), "records"), "  records:\n    steps:\n      - run: gate");
    assert.equal(jobText(wf("gate", "a"), "nope"), null);
    n += 6;
  } finally {
    rmSync(t1, { recursive: true, force: true });
    rmSync(t2, { recursive: true, force: true });
  }
}

// ---- the generators on this tree: complete, and the same twice (no order or time in them)
{
  const t1 = mkdtempSync(join(tmpdir(), "records-t1-")), t2 = mkdtempSync(join(tmpdir(), "records-t2-"));
  try {
    const fast = ["matrix-alloc-sites.json", "interrupt-matrix.json"];
    const a = await buildAll(root, t1, fast), b = await buildAll(root, t2, fast);
    for (const name of ["matrix-alloc-sites.json", "interrupt-matrix.json"]) {
      assert.equal(readFileSync(join(t1, name), "utf8"), readFileSync(join(t2, name), "utf8"), name);
    }
    assert.ok(Object.keys(a["matrix-alloc-sites.json"]).length > 100);
    assert.ok(a["interrupt-matrix.json"].entries.length > 100);
    assert.deepEqual((await compareAll(a, b)).signoff, {});
    n += 5;
  } finally {
    rmSync(t1, { recursive: true, force: true });
    rmSync(t2, { recursive: true, force: true });
  }
}

// syncBase (rlead's #6198, Dec 8 2026): a pull request into a track that merges new master history is compared with the
// track merged with that master commit, so only its own changes show; anything else, or a conflict, is no sync base
{
  const d = mkdtempSync(join(tmpdir(), "records-sync-"));
  const g = (...a) => execFileSync("git", ["-C", d, ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  const git = (args) => g(...args);
  const put = (f, t) => { mkdirSync(dirname(join(d, f)), { recursive: true }); writeFileSync(join(d, f), t); };
  g("init", "-q", "-b", "master"); g("config", "user.email", "t@example.invalid"); g("config", "user.name", "t");
  put("lib/a.py", "a\n"); g("add", "-A"); g("commit", "-qm", "base");
  const fork = g("rev-parse", "HEAD");
  g("checkout", "-q", "-b", "track"); put("lib/t.py", "track\n"); g("add", "-A"); g("commit", "-qm", "track work");
  g("checkout", "-q", "master"); put("lib/m.py", "master's new site\n"); g("add", "-A"); g("commit", "-qm", "master moves");
  // (a pure sync: its base tree is its own tree, so nothing of master's needs a sign-off)
  g("checkout", "-q", "-b", "sync", "track"); g("merge", "-q", "--no-ff", "--no-edit", "master");
  const pure = syncBase(git, "master");
  assert.equal(pure, g("rev-parse", "HEAD^{tree}"), "a pure master sync: the base is the sync's own tree"); n++;
  assert.equal(syncBase(git, "no-such-ref"), null, "no master ref: no sync base (fail closed)"); n++;
  // (a sync with a change of its own: the base differs from the head by exactly that change)
  put("lib/own.py", "the PR's own\n"); g("add", "-A"); g("commit", "-q", "--amend", "--no-edit");
  const own = syncBase(git, "master");
  assert.deepEqual(g("diff", "--name-only", own, "HEAD").split("\n"), ["lib/own.py"], "a sync with its own change: only that change shows"); n++;
  // (no new master history: a plain change on the track)
  g("checkout", "-q", "track"); put("lib/t.py", "track 2\n"); g("commit", "-qam", "more track work");
  assert.equal(syncBase(git, "master"), null, "a change bringing no master history: no sync base"); n++;
  // (the merge of the track and master conflicts: no sync base)
  g("checkout", "-q", "-b", "clash", fork); put("lib/m.py", "the track's own m\n"); g("add", "-A"); g("commit", "-qm", "track's m");
  g("merge", "-q", "--no-ff", "--no-edit", "-X", "ours", "master");
  assert.equal(syncBase(git, "master"), null, "the track and master conflict: no sync base"); n++;
  // (...unless the sync's tree is exactly master's: a track landed on master, #6198's case: master's tree is the base)
  g("checkout", "-q", "-B", "landed", "clash"); g("checkout", "-q", "master", "--", "."); g("rm", "-q", "--cached", "-r", "."); g("checkout", "-q", "master", "--", ".");
  g("add", "-A"); g("commit", "-qm", "track content equal to master"); g("clean", "-qfd");
  g("checkout", "-q", "-B", "landed-sync", "landed~1"); g("merge", "-q", "--no-ff", "--no-edit", "-X", "theirs", "master");
  g("read-tree", "--reset", "-u", "master"); g("commit", "-q", "--amend", "--no-edit", "-a");
  assert.equal(syncBase(git, "master"), g("rev-parse", "master^{tree}"), "a conflicting sync whose tree is master's: master's tree"); n++;
  // (HEAD on master itself: never a sync)
  g("checkout", "-q", "master");
  assert.equal(syncBase(git, "master"), null, "master's own commit: no sync base"); n++;
  rmSync(d, { recursive: true, force: true });
}

console.log(`records: ${n} checks passed`);
