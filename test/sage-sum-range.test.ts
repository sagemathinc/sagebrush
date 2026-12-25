import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// The range of a symbolic sum (lib/_sage_sumrange.py), where Sagebrush differs from Sage 10.10 on purpose
// (design/sage-deviations.md). The rows where both agree are in sage-tests/test_sum_closed_ranges.sage.
test("symbolic sums: ranges that Sage 10.10 refuses or writes in another form", () => {
  const rows: [string, string][] = [
    ["k^k, k, 0, 3", "33"],
    ["2^k, k, -oo, 0", "2"],
    ["1/k^2, k, -oo, -1", "1/6*pi^2"],
    ["k, k, 1, (sqrt(2)+1)*(sqrt(2)-1)", "1"],
    ["1/k, k, -1, 1", "ValueError the summand has no value at k = 0, which lies in the range"],
    ["k, k, 1, I", "ValueError the distance between the ends of the sum must be real"],
    ["I, k, 1, oo", "ValueError Sum is divergent."],
    ["n, k, 1, oo", "ValueError the sign of n must be known for a sum without end; use assume()"],
  ];
  const src = [
    "var('k n')",
    "def show(*c):",
    "    try: print(sum(*c))",
    "    except Exception as e: print(type(e).__name__, e)",
    ...rows.map(([c]) => `show(${c})`),
    "print(bool((sum(1/k, k, n, n + 2) - (3*n^2 + 6*n + 2)/(n^3 + 3*n^2 + 2*n)).simplify_full() == 0))", // Sage's form
  ].join("\n");
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", src], { encoding: "utf8" });
  assert.deepEqual(out.trimEnd().split("\n"), [...rows.map(([, a]) => a), "True"]);
});
