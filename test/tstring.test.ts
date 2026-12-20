import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// Template strings (PEP 750, #5502): t"..." literals lowered to string.templatelib's Template and Interpolation
// (lib/string/templatelib.py), their fields' expression text as CPython's, and a t-string annotation stringized.
// test/tstring_cases.py; its .out is CPython 3.14.10's (python3 -I).
const ROOT = join(__dirname, "../..");
const CLI = join(__dirname, "../src/cli.js");
const CASES = join(ROOT, "test/tstring_cases.py");
const OUT = join(ROOT, "test/tstring_cases.out");

test("t-strings and string.templatelib, as CPython 3.14.10", () => {
  const want = readFileSync(OUT, "utf8").split("\n");
  const got = execFileSync(process.execPath, [CLI, CASES], { encoding: "utf8" }).split("\n");
  assert.ok(want.length > 80, "the recording has every case");
  for (let i = 0; i < Math.max(want.length, got.length); i++) assert.equal(got[i], want[i], `tstring_cases.py line ${i + 1}`);
});

// (the recording's provenance: CI's CPython, when it is 3.14.10, prints the committed .out)
test("tstring_cases.out is what CPython 3.14.10 prints", (t) => {
  const v = execFileSync("python3", ["-c", "import sys; print('%d.%d.%d' % sys.version_info[:3])"], { encoding: "utf8" }).trim();
  if (v !== "3.14.10") return t.skip(`python3 is ${v}, not the recording's 3.14.10`);
  assert.equal(execFileSync("python3", ["-I", CASES], { encoding: "utf8" }), readFileSync(OUT, "utf8"));
});

// (review of #10013) a literal imports nothing: a script's own module named string doesn't break it, and neither
// string nor string.templatelib is loaded by one, as CPython's
test("a t-string literal beside a local string module, as CPython 3.14.10", () => {
  const { mkdtempSync, writeFileSync, rmSync } = require("node:fs") as typeof import("node:fs");
  const { tmpdir } = require("node:os") as typeof import("node:os");
  const dir = mkdtempSync(join(tmpdir(), "tstring-"));
  try {
    writeFileSync(join(dir, "string.py"), "X = 1\n");
    writeFileSync(join(dir, "main.py"), "import sys\nprint(t'a{1}'.values, 'string' in sys.modules, 'string.templatelib' in sys.modules)\n");
    assert.equal(execFileSync(process.execPath, [CLI, join(dir, "main.py")], { encoding: "utf8", cwd: dir }), "(1,) False False\n");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
