import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { preparse } from "../src/sagepre";

// The documented deviations from Sage (design/sage-deviations.md), pinned with both texts: a change to any of these
// lines is a change to that list.

test("a literal after a comment inside an f-string field is preparsed (Sage 10.10 leaves it, which is invalid Python)", () => {
  const src = "f'''{1.5 # := comment\n + 2r}'''";
  const sage = "f'''{RealNumber('1.5') # := comment\n + 2r}'''"; // Sage 10.10's preparse(src)
  const sagebrush = "f'''{RealNumber('1.5') # := comment\n + 2}'''";
  assert.equal(preparse(src), sagebrush);
  assert.notEqual(preparse(src), sage);
});

test("algebraic numbers and exact constants: the values Sage 10.10 refuses or gives without the modulus", () => {
  // [input, Sage 10.10, Sagebrush]
  const rows: [string, string, string][] = [
    ["pow(t, -1, t^2 + 1)", "1/t", "-t"],
    ["pow(t, -2, t^2 + 1)", "1/t^2", "-1"],
    ["pow(t, -1, t)", "1/t", "ZeroDivisionError"],
    ["pow(t - 1, -1, t^2 - 1)", "1/(t - 1)", "ZeroDivisionError"],
    ["pow(t, -1, AA['t'](1))", "1/t", "0"],
    ["(AA['t'](2^21 + 1) == RealField(20)(2^21 + 1), RealField(20)(2^21 + 1) == 2^21)", "(True, True)", "(False, True)"],
    ["(AA['t'](1/2^1100) == RDF(1/2^1100), RDF(1/2^1100) == 0)", "(True, True)", "(False, True)"],
    ["(AA['t'](10^400) == RDF(10^400), RDF(10^400))", "(True, +infinity)", "(False, +infinity)"],
    ["Integer((sqrt(2) + 1)^2 - 2*sqrt(2))", "TypeError", "3"],
    ["Integer(log(12)/log(2) - log(3)/log(2))", "TypeError", "2"],
    ["Integer(Decimal('2'))", "TypeError", "2"],
    ["Integer(Fraction(4, 2))", "TypeError", "2"],
    ["SR('golden_ratio')", "golden_ratio", "1/2*sqrt(5) + 1/2"],
    ["SR('log2')", "log2", "log(2)"],
    ...["catalan", "khinchin", "glaisher", "twinprime", "mertens"].map((n): [string, string, string] => [`SR('${n}')`, n, "NotImplementedError"]),
  ];
  const src = "from decimal import Decimal\nfrom fractions import Fraction\nt = AA['t'].gen()\n" +
    rows.map(([s]) => `try:\n    print(${s})\nexcept Exception as e:\n    print(type(e).__name__)\n`).join("");
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", src], { encoding: "utf8", timeout: 120000 });
  assert.deepEqual(out.trimEnd().split("\n"), rows.map((r) => r[2]));
  for (const [s, sage, ours] of rows) assert.notEqual(sage, ours, s);
});
