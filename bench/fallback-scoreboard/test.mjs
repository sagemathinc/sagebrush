// Offline checks using native outputs. Optionally re-score a saved python.json.
import assert from "node:assert/strict";
import { join } from "node:path";
import { dir, hash, json, pin, rows } from "./common.mjs";
import { score, table } from "./score.mjs";

const corpus = rows(), { expected, ...oracle } = json(join(dir, "ORACLE.json"));
assert.equal(oracle.integrity, pin().integrity);
assert.equal(oracle.corpus_sha256, hash(JSON.stringify(corpus)));
assert.deepEqual(Object.keys(expected), corpus.map(r => r.id));

function check(row, mutate, status) {
  const ref = expected[row.id];
  const actual = { ...structuredClone(ref), elapsed_ms: row.code.map(() => 1), first_ms: 1, interrupted: !!row.stop };
  mutate(actual);
  assert.equal(score(row, ref, actual).status, status, row.id);
}
for (const row of corpus) {
  const cold = row.category === "cold-start";
  check(row, () => {}, cold ? "report" : "pass");
  check(row, a => a.cells.at(-1).pop(), cold ? "skip" : "fail");
}
function probe(id, mutate, status = "fail") {
  check(corpus.find(r => r.id === id), mutate, status);
}
probe("import-pandas", a => a.cells[0][0].stdout = "other\n");
probe("dict-frame", a => delete a.cells[0][0]["text/html"]);
probe("read-text", a => a.cells[0][0].stdout = a.cells[0][0].stdout.trim());
probe("linear-solve", a => a.cells[0][0]["text/plain"] = "[2.000000001,3]", "pass");
for (const text of ["[2,3.001]", "[2,3,0]", "[[2,3]]", "2,3", "[2,null]"])
  probe("linear-solve", a => a.cells[0][0]["text/plain"] = text);
probe("line", a => a.cells[0][0].image.nonblank = false);
probe("scatter", a => a.cells[0][0].image.width++);
probe("busy-stop", a => a.interrupted = false);
probe("busy-stop", a => a.elapsed_ms[0] = 2000, "pass");
probe("busy-stop", a => a.elapsed_ms[0] = 2001);
probe("huge-array", a => a.cells[1][0].error = "ValueError");
probe("huge-array", a => a.elapsed_ms[1] = 2001);
probe("write-text", a => delete a.writes["answer.txt"]);
probe("write-csv", a => a.writes["out.csv"] = "changed");
probe("savefig", a => a.writes["plot.png"].nonblank = false);
probe("cached", a => a.first_ms = null, "skip");
console.log(`ok: ${corpus.length} native outputs, missing outputs and targeted mutations`);

if (process.argv[2]) {
  const run = json(process.argv[2]);
  assert.deepEqual(run.oracle, oracle);
  assert.equal(run.rows.length, corpus.length);
  for (const [i, { actual, ...record }] of run.rows.entries()) {
    const row = corpus[i], { id, category } = row;
    assert.deepEqual(record, { id, category, ...score(row, expected[id], actual) });
  }
  console.log(table(run));
}
