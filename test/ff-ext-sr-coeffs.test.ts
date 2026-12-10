// Issue #5389 (and #5387): an extension field refuses a coefficient list or tuple holding a symbolic value, as it
// refuses a symbolic value itself (Sage 10.10: GF(257^2, 'c', modulus=[3,0,1])((SR(1/5), 1)) is a TypeError), while
// GF(p) alone still converts a symbolic constant by its value.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

const cli = __dirname + "/../src/cli.js";

function rows(setup: string, cases: [string, string][]) {
  const source = setup + "\n" + cases.map(([expr]) => [
    "try:",
    `    print('ok', ${expr})`,
    "except Exception as err:",
    "    print(type(err).__name__)",
  ].join("\n")).join("\n");
  const run = spawnSync(process.execPath, [cli, "--sage", "-c", source], { encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(run.stdout.trimEnd().split("\n"), cases.map(([, expected]) => expected));
}

for (const [field, gen, p] of [["GF(257**2, 'c', modulus=[3,0,1])", "c", 257], ["GF(9, 'a')", "a", 3]] as const) {
  test(`#5389 symbolic coefficients in ${field}`, () => {
    rows(`k = ${field}`, [
      ["k((SR(QQ(1)/5), 1))", "TypeError"],
      ["k([SR(QQ(1)/5), 1])", "TypeError"],
      ["k((SR(2), 1))", "TypeError"],
      ["k([1, SR(pi)])", "TypeError"],
      ["k([SR(0)])", "TypeError"],
      // non-symbolic coefficients still convert
      ["k((QQ(1)/5, 1))", `ok ${gen} + ${p === 257 ? 103 : 2}`],
      ["k([2, 1])", `ok ${gen} + 2`],
      ["k((GF(k.characteristic())(2), 1))", `ok ${gen} + 2`],
      ["k([])", "ok 0"],
      // GF(p) itself is unchanged: a symbolic constant converts by its value (#5351)
      [`GF(${p})(SR(QQ(1)/5))`, `ok ${p === 257 ? 103 : 2}`],
    ]);
  });
}
