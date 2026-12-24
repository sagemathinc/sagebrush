import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// Slices and indices whose __index__ changes its answer or the sequence, a released, strided or Python-made buffer given
// to whatever takes one, and the texts of a wrong index: what CPython 3.14.10 prints for each.
const ROOT = join(__dirname, "../..");
const CASES = join(ROOT, "test/buffer_index_cases.py");
const OUT = join(ROOT, "test/buffer_index_cases.out");

test("indices and slices with a changing __index__, and buffers of every kind, are CPython 3.14.10's", () => {
  assert.equal(execFileSync(process.execPath, [join(__dirname, "../src/cli.js"), CASES], { encoding: "utf8" }), readFileSync(OUT, "utf8"));
});

test("buffer_index_cases.out is what CPython 3.14.10 prints", (t) => {
  let v = "";
  try {
    v = execFileSync("python3", ["-c", "import sys; print('%d.%d.%d' % sys.version_info[:3])"], { encoding: "utf8" }).trim();
  } catch {
    return t.skip("no python3");
  }
  if (v !== "3.14.10") return t.skip(`python3 is ${v}, not 3.14.10`);
  assert.equal(execFileSync("python3", ["-I", CASES], { encoding: "utf8" }), readFileSync(OUT, "utf8"));
});
