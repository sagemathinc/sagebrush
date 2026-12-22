// The coercion migration's replay gate (scripts/coercion_replay_gate.py, design/coercion.md section 9) on small
// joined corpora: a row that gains a disagreement with Sage fails it, unless the allow file gives its reason; fixed,
// better and changed rows are listed and pass; a row missing from the new run fails.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { writeFileSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const script = join(__dirname, "..", "..", "scripts", "coercion_replay_gate.py");
const dir = mkdtempSync(join(tmpdir(), "sb-gate-"));

const row = (id: string, ours: string, dis: string[]) => ({ id, pair: id.split("|").slice(1, 3), sage: { repr: "s" }, ours: { repr: ours }, disagreements: dis });
const write = (name: string, rows: object[]) => {
  const f = join(dir, name);
  writeFileSync(f, rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
  return f;
};
const gate = (...args: string[]) => spawnSync("python3", [script, ...args], { encoding: "utf8" });

const base = write("base.jsonl", [
  row("b|A|B|add", "x", []),            // agrees, then disagrees: moved away
  row("b|A|C|add", "y", ["parent"]),     // fixed
  row("b|A|D|add", "z", ["parent", "value"]), // better
  row("b|A|E|add", "w", ["parent"]),     // changed within
  row("b|A|F|add", "v", []),             // unchanged
]);
const next = [
  row("b|A|B|add", "x2", ["value"]),
  row("b|A|C|add", "s", []),
  row("b|A|D|add", "z2", ["parent"]),
  row("b|A|E|add", "w2", ["parent"]),
  row("b|A|F|add", "v", []),
];

test("a row moving away from Sage fails the gate; the others are listed", () => {
  const changes = join(dir, "changes.jsonl");
  const r = gate(base, write("new.jsonl", next), "--changes", changes);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /rows changed: 4 \(fixed 1, better 1, changed within 1, moved away 1 of which allowed 0\)/);
  assert.match(r.stdout, /FAIL moved_away b\|A\|B\|add \['value'\]/);
  // (the parents whose count of rows agreeing with Sage changed)
  assert.match(r.stdout, /^B \| 1 \| 1 \| 0$/m);
  assert.match(r.stdout, /^C \| 1 \| 0 \| 1$/m);
  assert.doesNotMatch(r.stdout, /^A \|/m);
  const kinds = readFileSync(changes, "utf8").trim().split("\n").map((l) => JSON.parse(l).kind).sort();
  assert.deepEqual(kinds, ["better", "changed_within", "fixed", "moved_away"]);
});

test("an allowed row needs its reason, and passes with it; a missing row fails", () => {
  const nf = write("new2.jsonl", next);
  const empty = join(dir, "allow0.json");
  writeFileSync(empty, JSON.stringify({ "b|A|B|add": " " }));
  assert.equal(gate(base, nf, "--allow", empty).status, 2);
  const allow = join(dir, "allow.json");
  writeFileSync(allow, JSON.stringify({ "b|A|B|add": "a known representation difference" }));
  const r = gate(base, nf, "--allow", allow);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /moved away 1 of which allowed 1/);
  assert.match(r.stdout, /no row moved away from Sage 10\.10/);
  const r2 = gate(base, write("new3.jsonl", next.slice(1)), "--allow", allow);
  assert.equal(r2.status, 1);
  assert.match(r2.stdout, /FAIL missing b\|A\|B\|add/);
});
