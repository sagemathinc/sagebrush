import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// The methods of bytes, bytearray and str for the type and for a subclass of it: which give the base type and which the
// object itself; what CPython 3.14.10 prints for each.
const ROOT = join(__dirname, "../..");
const CASES = join(ROOT, "test/bytes_subclass_cases.py");
const OUT = join(ROOT, "test/bytes_subclass_cases.out");

test("the results of a bytes, bytearray or str subclass's methods have CPython 3.14.10's types", () => {
  const got = execFileSync(process.execPath, [join(__dirname, "../src/cli.js"), CASES], { encoding: "utf8" }).split("\n");
  readFileSync(OUT, "utf8").split("\n").forEach((want, i) => assert.equal(got[i], want, `line ${i + 1}`));
});

test("bytes_subclass_cases.out is what CPython 3.14.10 prints", (t) => {
  let v = "";
  try {
    v = execFileSync("python3", ["-c", "import sys; print('%d.%d.%d' % sys.version_info[:3])"], { encoding: "utf8" }).trim();
  } catch {
    return t.skip("no python3");
  }
  if (v !== "3.14.10") return t.skip(`python3 is ${v}, not 3.14.10`);
  assert.equal(execFileSync("python3", ["-I", CASES], { encoding: "utf8" }), readFileSync(OUT, "utf8"));
});
