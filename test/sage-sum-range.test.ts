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
    ["2^k, k, -oo, I", "2*2^I"],
    ["k - 10^17, k, 10^17 + 0.0, 10^17 + 5", "15.0"],
    ["1e-200*k^(-80), k, 100, 1201", "sum((1e-200)/k^80, k, 100, 1201)"],
    ["0.1^k, k, 330, 340", "ValueError the sum, or a coefficient in it, is too small for a float; use exact numbers"],
    ["factorial(k), k, 1.0, 200", "ValueError the sum, or a coefficient in it, is too large for a float; use exact numbers"],
    ["(-1)^k*k, k, 0.1, 2.1", "1.046162167924669 + 0.33991869381244133*I"],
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

// Terms that grow long stop being added early, and the sum stays a sum (each took minutes, or all memory, when every
// term was built). The limit is far above the time needed, about a second each.
test("symbolic sums: many long terms leave the sum unevaluated in a short time", () => {
  const rows = [
    ["x^k/factorial(k), k, 1, 5000", "sum(x^k/factorial(k), k, 1, 5000)"],
    ["k^k, k, 7/3, 10^4", "sum(k^k, k, 7/3, 10000)"],
    ["k^k, k, 1/2, 5000", "sum(k^k, k, 1/2, 5000)"],
    ["x^k*k^50, k, 1, 10^4", "sum(k^50*x^k, k, 1, 10000)"],
    ["(k + x)^(10^6), k, 1, 3", "(x + 3)^1000000 + (x + 2)^1000000 + (x + 1)^1000000"],
    ["k^(10^6), k, 1, 20", "sum(k^1000000, k, 1, 20)"],
    ["k^(10^8), k, 1, 3", "sum(k^100000000, k, 1, 3)"],
    ["0.1*k^(10^8), k, 1, 3", "sum(0.1*k^100000000, k, 1, 3)"],
  ];
  const src = ["var('k x')", ...rows.map(([c]) => `print(sum(${c}))`)].join("\n");
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", src], { encoding: "utf8", timeout: 120_000 * Number(process.env.SAGEBRUSH_TIME_SCALE ?? 1) });
  assert.deepEqual(out.trimEnd().split("\n"), rows.map(([, a]) => a));
});

// An assumption on abs(x) doesn't keep a sum from being found.
test("symbolic sums: beside an assumption on abs(x)", () => {
  const src = "var('k n x')\nassume(abs(x) < 1)\nprint(sum(x^k, k, 0, oo), sum(k, k, 1, n))";
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", src], { encoding: "utf8" });
  assert.equal(out.trim(), "-1/(x - 1) 1/2*n^2 + 1/2*n");
});
