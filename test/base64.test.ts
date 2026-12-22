import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// base64 and binascii refuse what CPython 3.14.10 refuses (#22455): b64decode ignored validate=True and wrong padding, so
// damaged text decoded to wrong bytes with no error.  test/base64_cases.py, its .out CPython's (python3 -I).
const ROOT = join(__dirname, "../..");
const cases = join(ROOT, "test/base64_cases.py"), out = join(ROOT, "test/base64_cases.out");

test("base64 and binascii as CPython 3.14.10: padding, validate, alphabets, argument types", () => {
  const want = readFileSync(out, "utf8").split("\n");
  const got = execFileSync(process.execPath, [join(__dirname, "../src/cli.js"), cases], { encoding: "utf8" }).split("\n");
  assert.ok(want.length > 400, "the recording has every case");
  for (let i = 0; i < Math.max(want.length, got.length); i++) assert.equal(got[i], want[i], `line ${i + 1} of the output`);
});

test("base64_cases.out is what CPython 3.14.10 prints", (t) => {
  const v = spawnSync("python3", ["-I", "-c", "import sys; print('%d.%d.%d' % sys.version_info[:3])"], { encoding: "utf8" }).stdout.trim();
  if (v !== "3.14.10") return t.skip(`python3 is ${v}, not the recording's`);
  assert.equal(execFileSync("python3", ["-I", cases], { encoding: "utf8" }), readFileSync(out, "utf8"));
});
