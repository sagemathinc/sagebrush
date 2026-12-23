// A comparison whose left operand declines it asks the right operand's class, as CPython: its mirrored method, except
// that a class with _sage_rel_from_left_ (Sage mode's symbolic expressions) gets the comparison as typed first, so
// 2 == x keeps its sides (#1634); its NotImplemented falls back to the mirrored method.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

const cli = join(__dirname, "..", "src", "cli.js");

function run(args: string[], input: string): string {
  const r = spawnSync(process.execPath, [cli, ...args], { input, encoding: "utf8", timeout: 60000 * (Number(process.env.SAGEBRUSH_TIME_SCALE) || 1) });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
}

test("a reflected comparison: the mirrored method, and the typed one for a class that asks for it", () => {
  assert.equal(run(["-"], String.raw`
class Plain:
    def __eq__(self, o): return ("eq", o)
    def __lt__(self, o): return ("lt", o)
    def __gt__(self, o): return ("gt", o)
class Typed(Plain):
    def _sage_rel_from_left_(self, o, op):
        return NotImplemented if type(o) is float else (op, o)
p, t = Plain(), Typed()
print(2 == p, 2 < p, 2.5 > p)
print(2 == t, 2 < t, 2 > t, 2.5 == t, 2.5 < t)
print(t == 2, t < 2)
`), [
    "('eq', 2) ('gt', 2) ('lt', 2.5)",
    "('__eq__', 2) ('__lt__', 2) ('__gt__', 2) ('eq', 2.5) ('gt', 2.5)",
    "('eq', 2) ('lt', 2)",
  ].join("\n") + "\n");
});

test("Sage mode: a number on the left stays there; a Python float swaps", () => {
  assert.equal(run(["--sage", "-"], "x = var('x')\nprint(2 == x, 1/2 < x, 1.5r <= x, AA(2) > x)\n"), "2 == x (1/2) < x x >= 1.50000000000000 2 > x\n");
});
