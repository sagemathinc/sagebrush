import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// The SyntaxWarning for an invalid escape sequence in a str or bytes literal ("\z", an octal escape past \377), as
// CPython 3.14.10 gives it from compile(), exec(), eval(), ast.literal_eval and an imported module (issue #6535): its
// message, filename and line, once per literal, and the SyntaxError in its place under an "error" filter.
// test/syntax_warning_escapes_cases.py; its .out is CPython 3.14.10's (python3 -I).
const ROOT = join(__dirname, "../..");
const CLI = join(__dirname, "../src/cli.js");
const CASES = join(ROOT, "test/syntax_warning_escapes_cases.py");
const OUT = join(ROOT, "test/syntax_warning_escapes_cases.out");

test("invalid escape sequences warn as CPython 3.14.10's", () => {
  const want = readFileSync(OUT, "utf8").split("\n");
  const got = execFileSync(process.execPath, [CLI, CASES], { encoding: "utf8" }).split("\n");
  assert.ok(want.length > 100, "the recording has every case");
  for (let i = 0; i < Math.max(want.length, got.length); i++) assert.equal(got[i], want[i], `syntax_warning_escapes_cases.py line ${i + 1}`);
});

// (the recording's provenance: CI's CPython, when it is 3.14.10, prints the committed .out)
test("syntax_warning_escapes_cases.out is what CPython 3.14.10 prints", (t) => {
  const v = execFileSync("python3", ["-c", "import sys; print('%d.%d.%d' % sys.version_info[:3])"], { encoding: "utf8" }).trim();
  if (v !== "3.14.10") return t.skip(`python3 is ${v}, not the recording's 3.14.10`);
  assert.equal(execFileSync("python3", ["-I", CASES], { encoding: "utf8" }), readFileSync(OUT, "utf8"));
});

// (a script's own literal: shown on stderr at its line before the script runs, as `python3 -c` shows it)
test("a script's invalid escape is shown on stderr at its line", () => {
  const p = spawnSync(process.execPath, [CLI, "-c", "x = 1\nprint('\\d+')"], { encoding: "utf8" });
  assert.equal(p.status, 0);
  assert.equal(p.stdout, "\\d+\n");
  assert.equal(p.stderr, `<string>:2: SyntaxWarning: "\\d" is an invalid escape sequence. Such sequences will not work in the future. Did you mean "\\\\d"? A raw string is also an option.\n`);
});
