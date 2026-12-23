import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { numpyOracle } from "./numpy-oracle";

// Sequences other than list and tuple in NumPy (test/numpy_sequences_cases.py; their items, numpy_sequence_items_cases.py), line by line as CPython's NumPy.
const TEST = __dirname + "/../../test/";
test("deques, UserLists, array.arrays and classes with __len__ and __getitem__ are read as NumPy reads them", () => {
  for (const [name, lines] of [["numpy_sequences_cases.py", 1000], ["numpy_sequence_items_cases.py", 1300]] as const) {
    const want = numpyOracle(TEST + name);
    const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", TEST + name], { encoding: "utf8" }).split("\n");
    assert.ok(want.length > lines, `${want.length} lines`);
    for (let i = 0; i < Math.max(want.length, got.length); i++) assert.equal(got[i], want[i], `${name} line ${i + 1}`);
  }
});
