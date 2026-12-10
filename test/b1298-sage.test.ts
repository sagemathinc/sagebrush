// Audit B1298, Sage mode: a string converts into GF(p) and Integers(n) as an integer only (#5347).
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

const cli = __dirname + "/../src/cli.js";
type Row = [string, string[]];

function sage(name: string, rows: Row[]) {
  test(`B1298 ${name}`, () => {
    const source = "from sage.all import *\nimport json\n" + rows.map(([expr]) => [
      "try:",
      `    result = ['ok', str(${expr})]`,
      "except Exception as err:",
      "    result = [type(err).__name__]",
      "print(json.dumps(result))",
    ].join("\n")).join("\n");
    const run = spawnSync(process.execPath, [cli, "--sage", "-c", source], { encoding: "utf8" });
    assert.equal(run.status, 0, run.stderr);
    assert.deepEqual(run.stdout.trimEnd().split("\n").map((line) => JSON.parse(line)), rows.map(([, expected]) => expected));
  });
}

// Sage 10.10 (the audit's run): a fraction string is refused, never read as a quotient in the field
sage("#5347 matrix(GF(3), [['1/2']])", [
  ["matrix(GF(3), [['1/2']]).det()", ["TypeError"]],
]);
// the scalar conversion the matrix's entries go through, read as Sage's ZZ reads a string
// (sage-tests/test_integer_conversion: '1/2', 'abc' and '12.0' are its TypeError, ' 12 ' is 12)
sage("#5347 a string into GF(p) and Integers(n)", [
  ["GF(3)('1/2')", ["TypeError"]],
  ["GF(7)('-3/4')", ["TypeError"]],
  ["Integers(12)('1/5')", ["TypeError"]],
  ["Integers(12)('1/2')", ["TypeError"]],
  ["Mod('1/3', 7)", ["TypeError"]],
  ["GF(3)('abc')", ["TypeError"]],
  ["GF(3)('1.5')", ["TypeError"]],
  ["GF(3)('12.0')", ["TypeError"]],
  ["GF(3)('')", ["TypeError"]],
  ["GF(3)('4')", ["ok", "1"]],
  ["GF(3)(' 7 ')", ["ok", "1"]],
  ["Integers(12)('-1')", ["ok", "11"]],
  ["Mod('23', 5)", ["ok", "3"]],
  ["matrix(GF(3), [['2', '4']]).list()", ["ok", "[2, 1]"]],
]);
