// Units of measurement (design/units.md): the exact core under Sage's units, MATLAB's symunit and R's units package,
// lib/_units, in Sagebrush and in CPython.  The common cases are test/units/cases.txt, which each language's front end
// runs too.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

const root = join(__dirname, "../.."), cli = join(__dirname, "../src/cli.js"), program = join(root, "test/units/core.py");
const OK = /^ok: \d+ units, \d+ cases, \d+ factors of SP 811(, CODATA 2022 as scipy.constants)?\n$/;

function run(command: string, args: string[]): string {
  const r = spawnSync(command, args, { encoding: "utf8", env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" } });
  return r.stdout + r.stderr;
}

test("the table, the common cases, NIST's factors, the reader and temperatures, in Sagebrush", () => {
  const out = run(process.execPath, [cli, program]);
  assert.match(out, OK);
  assert.match(out, /, CODATA 2022/);
});

test("the same in CPython, which the Python package runs on", () => {
  assert.match(run("python3", [program, join(root, "lib")]), OK);
});
