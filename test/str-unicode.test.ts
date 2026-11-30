import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join } from "node:path";

test("str casing, predicates and repr match CPython's Unicode 16 behavior", () => {
  const name = "str_unicode_cases.py";
  const cases = join(__dirname, "..", "..", "test", name);
  const want = execFileSync("python3", [cases], { encoding: "utf8" }).split("\n");
  const got = execFileSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), cases], { encoding: "utf8" }).split("\n");
  for (let i = 0; i < Math.max(want.length, got.length); i++) assert.equal(got[i], want[i], `${name} line ${i + 1}`);
});

// (a review's HOLD: casing admitted its worst case, three UTF-16 units per code point, up front, so a result that
// fits the heap was refused; now the output is admitted as it grows)
test("casing a string whose worst-case output would not fit but whose result does: CPython's result", () => {
  const code = 'out = ("é" * 17_000_000).upper()\nprint(len(out), ord(out[0]), ord(out[-1]))';
  const got = execFileSync(process.execPath, ["--max-old-space-size=96", join(__dirname, "..", "src", "cli.js"), "-c", code], { encoding: "utf8", timeout: 120000 });
  assert.equal(got, "17000000 201 201\n");
});
