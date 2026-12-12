import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// lib/board_checks.py, the helpers for a board question's check: numbers
// within a tolerance (exact when every number is rational), sets,
// multisets, sequences, permutations and groups, and symbolic equality
// (right only when the difference simplifies to 0, wrong only with a proof:
// an exact counterexample, or each side's interval enclosure (RIF) disjoint
// at a point where both are defined; else undecided); text answers read by parsers that never
// evaluate code. Each Verdict printed as its ok and the value the board's
// check runtime gets from __sagebrush_verdict__ (test/board_checks_cases.sage).
const TEST = __dirname + "/../../test/";
const CLI = __dirname + "/../src/cli.js";
test("board check helpers: verdicts, reasons, bounds and refusals", () => {
  const out = execFileSync(process.execPath, [CLI, "--sage", TEST + "board_checks_cases.sage"], { encoding: "utf8", timeout: 120000 });
  assert.deepEqual(out.trim().split("\n"), [
    "True True",
    "False 'off by about $0.00159$, more than the tolerance'",
    "True True",
    "False 'it is not a number'",
    "True True",
    "None {'undecided': 'the check could not decide whether these are close'}",
    "ValueError: close: give a tolerance, rel= or abs=",
    "ValueError: close: a tolerance is a finite number, at least 0",
    "TypeError: close: the answer: list is not a number",
    "True True",
    "False 'it is missing $2$; $5$ is not in it'",
    "False 'it is missing $1$, $2$, $3$ and 2 more'",
    "True True",
    "False '$2$ appears 1 time, not 2'",
    "True True",
    "False 'item 3 is $4$, not $3$'",
    "False 'it has 2 items, not 3'",
    "True True",
    "ValueError: same_set: the answer: more than 100000 items",
    "True True",
    "False 'it sends $1$ to $3$, not to $2$'",
    "True True",
    "False 'it has order $3$, not $6$'",
    "False 'it has order $4$, not $8$'",
    "True True",
    "False 'they differ at $x = 1/2$'",
    "True True",
    "True True",
    "False 'they are different numbers'",
    "False they differ at $x = 1/2$",
    "CannotDecide: hard",
    "True True",
    "False 'off by $0.1$ (relative $0.1$), more than the tolerance'",
    "True True",
    "True True",
    "True True",
    "True True",
    "False 'off by $2 \\\\times 10^{-20}$ (relative $1.99 \\\\times 10^{-20}$), more than the tolerance'",
    "ValueError: not a number: '2**10'",
    "ValueError: not a number: a fraction over 0",
    "ValueError: not a number: 'pi'",
    "ValueError: not a number: '1e99999'",
    "ValueError: not a number: ''",
    "False 'it is a complex infinity, not a complex infinity'",
    "None {'undecided': 'the expected value is not a number'}",
    "True True",
    "False '$2$ appears 2 times, not 1'",
    "False 'item 2 is $2$, not $3$'",
    "True True",
    "TypeError: same_set: items must be hashable (cannot use 'list' as a set element (unhashable type: 'list'))",
    "ValueError: parse_list: a list inside a list is not read",
    "True True",
    "False '$(1,2)$ is in it, but not in the expected group'",
    "True True",
    "True True",
    "True True",
    "False 'they differ at $x = 2/3$'",
    "True True",
    "False 'they differ at $x = 1/2, y = 2/3$'",
    "ValueError: parse_expression: unexpected '\"' at 11",
    "ValueError: parse_expression: unexpected '.' at 1",
    "ValueError: parse_expression: a power above 1000",
    "ValueError: parse_expression: more than 100 levels of parentheses",
    "ValueError: parse_expression: unexpected ':' at 6",
    "ValueError: parse_expression: unexpected '[' at 1",
    "x^10000000000",
    "False 'off by $1$ (relative $1.11 \\\\times 10^{-16}$), more than the tolerance'",
    "False 'off by $1 \\\\times 10^{-400}$, more than the tolerance'",
    "True True",
    "True True",
    "False 'off by $5$, more than the tolerance'",
    "ValueError: close: a tolerance is a finite number, at least 0",
    "False 'off by $1 \\\\times 10^{-400}$, more than the tolerance'",
    "False 'off by $1 \\\\times 10^{400}$, more than the tolerance'",
    "False 'off by $1$ (relative $9.99 \\\\times 10^{-401}$), more than the tolerance'",
    "False 'off by $1$ (relative $8.67 \\\\times 10^{-19}$), more than the tolerance'",
    // (3.141592653589793 has 16 digits: a 54-bit literal, as in Sage, whose
    // value is 3.45e-16 from pi; Sage gives 3.445092848397666e-16)
    "False 'off by about $3.45 \\\\times 10^{-16}$, more than the tolerance'",
    "False 'off by about $1 \\\\times 10^{400}$, more than the tolerance'",
    "False 'off by $1 \\\\times 10^{-20}$, more than the tolerance'",
    "False 'off by $7.88 \\\\times 10^{-31}$ (relative $7.88 \\\\times 10^{-31}$), more than the tolerance'",
    "False 'off by $2.82 \\\\times 10^{308}$ (relative $2$), more than the tolerance'",
    "1/1000 2000 1200 2*e 1200",
    "ValueError: parse_expression: a number in scientific notation followed by a name: write 2e3*",
    "ValueError: not a number: an exponent beyond 1000",
    "True True True",
    "ValueError: parse_expression: a number of more than 30 digits",
    "ValueError: parse_expression: a number of more than 30 digits",
    "ValueError: parse_expression: a number of more than 30 digits",
    "ValueError: parse_expression: a number of more than 30 digits",
    "False 'off by $1$, more than the tolerance'",
    "False 'off by about $3.14$, more than the tolerance'",
    "False 'off by $1 \\\\times 10^{400}$ (relative $0.5$), more than the tolerance'",
    "False 'off by $1.03 \\\\times 10^{-61}$ (relative $3.11 \\\\times 10^{-61}$), more than the tolerance'",
    "True True",
    "True True",
    "True True",
    "False 'off by $8.7 \\\\times 10^{-603}$, more than the tolerance'",
    "ValueError: close: a tolerance is a finite number, at least 0",
    "True True",
    // (1.4142135623730951 has 17 digits: a 57-bit literal, as in Sage, whose
    // value is 5.5e-17 from sqrt(2); Sage gives 5.503956971108576e-17)
    "False 'off by about $5.5 \\\\times 10^{-17}$, more than the tolerance'",
    "False 'off by about $2.65 \\\\times 10^{-6}$, more than the tolerance'",
    "ValueError: close: a tolerance is a finite real number (an int, a fraction, a float or a Sage real), at least 0",
    "False 'they differ at $t = 2/3$'",
    // (B1320, the second part)
    "True True",
    "True True",
    "True True",
    "True True",
    "True True",
    "False 'off by $1$, more than the tolerance'",
    "False 'they are different numbers'",
    "True True",
    "ValueError: parse_list: a list inside a list is not read",
    "TypeError: close: the answer: list is not a number",
    // (B1320, the second part, round 2)
    "False 'they differ at $p2w = 1/2$'",
    "ValueError: parse_expression: a number in scientific notation followed by a name: write 2e3*x or 2*e3x",
    "True True",
    "ValueError: parse_list: a list inside a list is not read",
    "True True",
    "True True",
    "False 'they are different numbers'",
    // (B1320, the second part, final round)
    "False 'they differ at $a = 1/2, b = 2/3, c = 3/5, d = 5/7, f = 7/3, g = 1/2, h = 2/3, j = 3/5, k = 5/7, l = 7/3, m = 1/2, n = 2/3, o = 3/5, p = 5/7, q = 7/3, r = 1/2$'",
    "ValueError: parse_expression: a number in scientific notation followed by a name: write 2e3*x or 2*e3x",
    "ValueError: parse_expression: unexpected '\u0663' at 4",
    // (B1931)
    "False False False False False",
    "True [1] [1] [1] [1, 2] [1, '', 2]",
    "True True True False False False False False",
    "True False False False",
  ]);
});

test("board check helpers in a Python board: numbers, collections and permutations", () => {
  const out = execFileSync(process.execPath, [CLI, "-c", "from board_checks import *\nprint(close(0.1 + 0.2, 0.3, rel=1e-12).ok, same_set('{1, 2}', [2, 1]).ok, same_permutation([2, 1, 3], '(1,2)').ok, close('0.3', 0.3, abs=1e-12).ok)"], { encoding: "utf8" });
  assert.equal(out.trim(), "True True True True");
});
