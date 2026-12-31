import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// memoryview.count and memoryview.index for every format, slices, start and stop, and a value whose __eq__ writes to or
// releases the view; what CPython 3.14.10 prints for each.
const ROOT = join(__dirname, "../..");
const CASES = join(ROOT, "test/memoryview_count_cases.py");
const OUT = join(ROOT, "test/memoryview_count_cases.out");

test("memoryview.count and index are CPython 3.14.10's", () => {
  const got = execFileSync(process.execPath, [join(__dirname, "../src/cli.js"), CASES], { encoding: "utf8" }).split("\n");
  readFileSync(OUT, "utf8").split("\n").forEach((want, i) => assert.equal(got[i], want, `line ${i + 1}`));
});

test("memoryview_count_cases.out is what CPython 3.14.10 prints", (t) => {
  let v = "";
  try {
    v = execFileSync("python3", ["-c", "import sys; print('%d.%d.%d' % sys.version_info[:3])"], { encoding: "utf8" }).trim();
  } catch {
    return t.skip("no python3");
  }
  if (v !== "3.14.10") return t.skip(`python3 is ${v}, not 3.14.10`);
  assert.equal(execFileSync("python3", ["-I", CASES], { encoding: "utf8" }), readFileSync(OUT, "utf8"));
});
