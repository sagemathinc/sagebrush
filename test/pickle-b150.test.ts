import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const cases = join(__dirname, "../../test/pickle_b150_cases.py");
const cli = join(__dirname, "../src/cli.js");
const pinned: { oracle: string; items: Record<string, string[]>; wires: Record<string, string>; reads: Record<string, string> } =
  JSON.parse(readFileSync(join(__dirname, "../../test/pickle_b150_cpython.json"), "utf8"));

const lines = (output: string) => output.trimEnd().split("\n");
const sagebrush = (...args: string[]) => lines(execFileSync(process.execPath, [cli, cases, ...args], { encoding: "utf8" }));
const cpython = (...args: string[]) => lines(execFileSync("python3", [cases, ...args], { encoding: "utf8" }));
const refusals: Record<string, string> = {
  PickleBuffer: "pickle.PickleBuffer is unavailable",
  "codecs.escape_decode": "codecs.escape_decode is unavailable",
  "STRING.ascii": "codecs.escape_decode is unavailable",
  "STRING.escape": "codecs.escape_decode is unavailable",
  "typing.Union": "pickle reducers backed by typing.Union are unavailable",
  "typing.Union.load": "pickle reducers backed by typing.Union are unavailable",
  "array.w": 'array typecode "w" is unavailable',
  ...Object.fromEntries([0, 1, 2, 3, 4, 5].map((p) => [`array.w.${p}`, 'array typecode "w" is unavailable'])),
};
const expected = (row: string) => {
  const name = row.split("\t", 1)[0];
  return Object.hasOwn(refusals, name) ? `${name}\t('error', 'NotImplementedError', '${refusals[name]}')` : row;
};
const cross: Record<string, string[]> = {
  "3": ["ordered.0", "ordered.1"],
  "6": ["float"],
  "9": ["array", "array.foreign", "array.w.0", "array.w.1", "array.w.2", "array.w.3", "array.w.4", "array.w.5"],
  "10": ["deque"],
  "15": ["typing.Union.load"],
  "21": ["append"],
};

for (const [item, rows] of Object.entries(pinned.items)) {
  test(`B150 ${item} against ${pinned.oracle}`, () => {
    assert.deepEqual(sagebrush(item), rows.map(expected));
    for (const name of cross[item] ?? []) {
      assert.deepEqual(sagebrush("read", name, pinned.wires[name]), [expected(pinned.reads[name])]);
      if (!Object.hasOwn(refusals, name)) {
        const [wire] = sagebrush("write", name);
        assert.deepEqual(cpython("read", name, wire), [pinned.reads[name]]);
      }
    }
  });
}
