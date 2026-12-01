// ci: records order=10
// The generated records (scripts/records.mjs) and their acceptance (scripts/accepted.mjs): the comparison's classes
// on planted records, the acceptance's exact form, and both generators run twice on this tree with the same result.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildAll, compareAll, compareInterrupt, compareMatrixAlloc, generatorChanges, jobText, report, verdict } from "./records.mjs";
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

// ---- the js-arraybuffer record: a kind changed and a declaration newly allocating need a sign-off
{
  const D = (decl, cls, via) => ({ decl, class: cls, ...(via ? { via } : {}) });
  const base = { records: { k1: "opaque", k2: "store", gone: "opaque", s: "store", d: "delegating" }, derived: { f1: D("a.ts :: f", "no-new-store"), f2: D("a.ts :: g", "allocates", "x"), f3: D("a.ts :: h", "allocates", "y") } };
  const head = { records: { k1: "delegating", k2: "store", k3: "store" }, derived: { f1: D("a.ts :: f", "allocates", "z"), f2: D("a.ts :: g", "allocates", "x"), f3: D("a.ts :: h", "no-new-store"), f4: D("b.ts :: n", "allocates", "w") } };
  const c = compareRecords(base, head);
  assert.deepEqual(c["arraybuffer:kind-changed"], ["opaque -> delegating: k1"]);
  assert.deepEqual(c["arraybuffer:store-gone"], ["store: s", "delegating: d"]);
  assert.deepEqual(c["arraybuffer:allocates"], ["a.ts :: f, via z", "b.ts :: n (new), via w"]);
  assert.deepEqual(c.mechanical, ["new record (store): k3", "record gone: gone", "a.ts :: h: allocates -> no-new-store"]);
  n += 4;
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

console.log(`records: ${n} checks passed`);
