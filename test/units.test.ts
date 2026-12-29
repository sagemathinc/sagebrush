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

test("the common cases by Sage mode's .convert(), and each of its 295 units there and back", () => {
  assert.match(run(process.execPath, [cli, join(root, "test/units/sage.sage"), join(root, "test/units/cases.txt")]), /^ok: 295 units, 295 there and back, \d{3} cases, \d+ with a unit Sage lacks\n$/);
});

test("no answer of solve(), assume() or simplify() changes once the units were used", () => {
  assert.equal(run(process.execPath, [cli, join(root, "test/units/sage_before_after.sage")]), "[] 295 units, 120 answers\n");
});

test("units cost a Sage session nothing until one is used", () => {
  const code = `import sys
def loaded(): return [m for m in ("_sage_units", "_units", "_units.table") if m in sys.modules]
print(loaded()); y = x^2 + 1; print(loaded()); u = units; print(loaded()); f = u.length.foot.convert(); print(f, loaded())`;
  assert.equal(run(process.execPath, [cli, "--sage", "-c", code]), `[]
[]
['_sage_units']
381/1250*meter ['_sage_units', '_units', '_units.table']
`);
});
