import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// str, bytes and bytearray: bytearray += in place, its insert, remove, reverse, clear, copy and resize, str.format's
// fields, the format specifications a str, an int 'c' and a complex refuse, %d of an infinity; what CPython 3.14.10
// prints for each (found by fuzz/python's strings domain).
const ROOT = join(__dirname, "../..");
const CASES = join(ROOT, "test/str_bytes_cases.py");
const OUT = join(ROOT, "test/str_bytes_cases.out");

test("str, bytes and bytearray methods and formatting are CPython 3.14.10's", () => {
  assert.equal(execFileSync(process.execPath, [join(__dirname, "../src/cli.js"), CASES], { encoding: "utf8" }), readFileSync(OUT, "utf8"));
});

test("str_bytes_cases.out is what CPython 3.14.10 prints", (t) => {
  let v = "";
  try {
    v = execFileSync("python3", ["-c", "import sys; print('%d.%d.%d' % sys.version_info[:3])"], { encoding: "utf8" }).trim();
  } catch {
    return t.skip("no python3");
  }
  if (v !== "3.14.10") return t.skip(`python3 is ${v}, not 3.14.10`);
  assert.equal(execFileSync("python3", ["-I", CASES], { encoding: "utf8" }), readFileSync(OUT, "utf8"));
});
