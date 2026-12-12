import test from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";

// The js-arraybuffer gate over this tree (plan-d0-2-gate r3): the checks that
// read the census of the whole tree, apart from arraybuffer-sites.test.ts's
// small fixtures (#6693).  A census of the whole tree builds a TypeScript
// program over the repository, about 1 GB and 20 s, so it is built once here
// and shared (nothing here mutates it); and in a file of its own, since V8
// kept that much heap for every fixture test after it (2.4 GB at the peak).
const ROOT = join(__dirname, "..", "..");
// eslint-disable-next-line @typescript-eslint/no-var-requires
const S = require(join(ROOT, "scripts/arraybuffer-sites.mjs"));
// eslint-disable-next-line @typescript-eslint/no-var-requires
const G = require(join(ROOT, "scripts/arraybuffer-sites-check.mjs"));

let tree: any;
const census = () => (tree ??= S.census(ROOT));

test("the gate passes on this tree: every record classified, nothing stale", () => {
  const g = G.gate(ROOT, { cur: census() });
  assert.deepEqual(g.problems.slice(0, 20), []);
  // r5 5b: the inventory's counts, per class
  const by: Record<string, number> = {};
  for (const v of g.classes.values()) by[v.class] = (by[v.class] ?? 0) + 1;
  for (const k of ["allocates", "view", "no-new-store", "delegating", "unproved-generated"]) assert.ok(by[k] > 0, k);
  assert.equal(g.classes.size, g.cur.records.length);
});

// section 3.1 over this tree (arraybuffer-sites.test.ts has its fixture): every non-constant sink says so, and is
// unproved-generated
test("section 3.1: every non-constant sink in this tree is local-incomplete and unproved", () => {
  const table = G.readTable(ROOT);
  for (const r of census().records.filter((x: any) => x.kind === "code-sink" && x.origin !== "constant")) {
    assert.equal(r.fingerprint, "local-incomplete", r.key);
    assert.equal(table.sites[r.key]?.class, "unproved-generated", r.key);
  }
});

// the record of this tree: every record by its kind, and the derived entries the gate computes
test("record(): this tree's records and derived entries, as the gate computes them", () => {
  const r = G.record(ROOT, { cur: census() });
  const g = G.gate(ROOT, { cur: census() });
  assert.equal(Object.keys(r.records).length, g.cur.records.length);
  assert.deepEqual(r.derived, g.derived);
});
