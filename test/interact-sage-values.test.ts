// Sage's interact controls pass Sage's values: what each callback receives
// here is what Sage 10.10's receives (measured black-box), except where
// design/sage-deviations/interact-controls.md names a difference (the words
// of errors, exact rationals and quartiles): input boxes evaluated as Sage
// evaluates them, sliders from their middle at a step, exact integers,
// elements of RR and QQ, clamped defaults, quartiles for a range, a
// selector's values themselves, dropdowns for lists, dicts and ranges,
// the text of a text control, a Color, and Sage's errors.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

const cli = (...args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });

const harness = `
import _interact
LOG = []
def f(x):
    LOG.append(x)
def val(make, edit=None):
    del LOG[:]
    try:
        c = make()
        interact(f, x=c)
        out = repr(LOG[-1])
        if edit is not None:
            c = _interact._interacts[max(_interact._interacts)].controls['x']
            out += " " + repr(c.convert(edit))
        return out
    except Exception as e:
        return "%s: %s" % (type(e).__name__, e)
`;

function run(lines: string[]): string[] {
  return cli("--sage", "-c", harness + lines.map((l) => "print(" + l + ")").join("\n")).trim().split("\n");
}

test("Sage's input_box: the text evaluated as Sage evaluates it, then given to the type", () => {
  assert.deepEqual(run([
    "val(lambda: input_box(3), '2^3')",
    "val(lambda: input_box(3), '1/3')",
    "val(lambda: input_box(3), '2.5')",
    "val(lambda: input_box(3, type=int), '1/3')",
    "val(lambda: input_box(3, type=str), '1/3')",
    "val(lambda: 'abc', 'xyz')",
  ]), ["3 8", "3 1/3", "3 2.50000000000000", "3 0", "'3' '1/3'", "'abc' 'xyz'"]);
});

test("Sage's slider: parents kept, defaults clamped, the values of a rational step", () => {
  assert.deepEqual(run([
    "val(lambda: slider(2**53 + 1, 2**53 + 2))",
    "val(lambda: slider(RR(0), RR(1))), parent(LOG[-1])",
    "val(lambda: slider(0, 10, RR(2))), parent(LOG[-1])",
    "val(lambda: slider(0, 1, 1, 2)), val(lambda: slider(0, 2, 1, 1.5)), val(lambda: slider(0, 2, 1, 3/2))",
    "val(lambda: slider(0, 5, 1, 2.7)), val(lambda: slider(0, 5, 1, -1)), val(lambda: slider(0, 1, 0.1, 0.55)), val(lambda: slider(3))",
    "val(lambda: slider(1, 0))",
    "val(lambda: slider(0, 10, QQ(2))), val(lambda: slider(0, 1, 1/3)), val(lambda: slider(0, 1, 1/4, 1/3)), val(lambda: slider(0, 1, 1/4, 0.45))",
    "val(lambda: slider(0, 1, 1/4, 5))",
    "val(lambda: slider(QQ(0), QQ(10)))",
    "val(lambda: slider([1, 2, 4, 8], default=3)), val(lambda: slider([1, 2, 4, 8], default=3.5)), val(lambda: slider([1, 2, 4, 8], default=100))",
  ]), [
    "9007199254740993",
    "0.000000000000000 Real Field with 53 bits of precision",
    "0.000000000000000 Real Field with 53 bits of precision",
    "1 1 1",
    "2 0 0.550000000000000 3",
    "ValueError: slider bounds must be ordered and the step positive",
    "4 1/3 1/4 1/4",
    "ValueError: the rational default is outside the slider",
    "ValueError: give both bounds and a step for rational choices",
    "2 4 8",
  ]);
});

test("Sage's abbreviations: a tuple from its middle at a step, a list, dict or range a dropdown", () => {
  assert.deepEqual(run([
    "val(lambda: (0, 10, 2)), val(lambda: (0, 10, 3)), val(lambda: (1, 10, 2)), val(lambda: (0, 9)), val(lambda: (-5, 5, 3))",
    "val(lambda: (0, 10, 2.5)), val(lambda: (0.0, 1.0, 0.3)), val(lambda: (0, 1.0)), val(lambda: (1/2, 3/2)), val(lambda: (0, 2**60))",
    // (Sage 10.10's: no step, no grid, (0.1, 3.0) starts at 1.55; the middle of integer ends is an integer's, whatever
    // the step: (0, 1, 0.3) starts at 0.0)
    "val(lambda: (0.1, 3.0)), val(lambda: (0.1, 3.0, 0.1)), val(lambda: (0, 1, 0.3)), val(lambda: (1, 2, 0.4)), val(lambda: (-5, 5, 0.25)), val(lambda: (1/3, 2))",
    // (a tuple of rationals starts and steps in floats, as Sage's; a range wider than the largest double doesn't overflow)
    "val(lambda: (1/10, 1/2, 1/5)), val(lambda: (1/3, 2, 1/3)), val(lambda: (1/10, 3/10, 1/10)), val(lambda: (0.1, 0.5, 0.2))",
    "val(lambda: (-1e308, 1e308)), val(lambda: (float('-1e308'), float('1e308')))",
    "val(lambda: (float('5e-324'), float('1.5e-323'))), val(lambda: (float('5e-324'), float('1.5e-323'), float('5e-324')))",
    "val(lambda: (1, 0, 0.3))",
    "val(lambda: (1,))",
    "val(lambda: (0, 1, 0))",
    "val(lambda: (2, 0))",
    "val(lambda: range(3)), val(lambda: range(1, 8, 2)), val(lambda: range(0)), val(lambda: []), val(lambda: ['a', 'b'])",
    "val(lambda: [('A', 7)]), val(lambda: [(7, 'A')]), val(lambda: {'A': 7})",
  ]), [
    "4 3 5 4 -2",
    "5.0 0.3 0.5 1.0 576460752303423488",
    "1.55 1.5000000000000002 0.0 1.0 0.0 1.1666666666666667",
    "0.3 1.0 0.2 0.30000000000000004",
    "0.0 0.0",
    "1e-323 1e-323",
    "ValueError: slider bounds must be ordered and the step positive",
    "ValueError: use two slider bounds and an optional step",
    "ValueError: a tuple slider needs a positive step",
    "ValueError: slider bounds must be ordered and the step positive",
    "0 1 None None 'a'",
    "7 'A' 7",
  ]);
});

test("Sage's range_slider, selector, text_control and color_selector", () => {
  assert.deepEqual(run([
    "val(lambda: range_slider(0, 4)), val(lambda: range_slider(0, 10)), val(lambda: range_slider(0, 9)), val(lambda: range_slider(1, 2)), val(lambda: range_slider(0.0, 1.0))",
    "val(lambda: range_slider(RR(0), RR(1)))",
    "val(lambda: range_slider(0, 2, 1, (0, 1, 2)))",
    "val(lambda: range_slider(0, 1, 1/4))",
    "val(lambda: selector([(7, 'A')])), val(lambda: selector({'A': 7})), val(lambda: selector([('A', 7)])), val(lambda: selector([1, 2, 3], default=2)), val(lambda: selector([])), val(lambda: selector([[1, 2], [3, 4]]))",
    "val(lambda: selector([1], default=2))",
    "val(lambda: text_control('hello'))",
    "val(lambda: color_selector('red'), '#00ff00')",
    "val(lambda: color_selector()), val(lambda: color_selector('green')), val(lambda: color_selector(__import__('_sage_interact').Color(0.1, 0.2, 0.3)))",
    "color_selector((0.5, 0.25, 1)).spec()['value'], color_selector('seagreen').spec()['value']",
    "val(lambda: color_selector('nosuch'))",
  ]), [
    "(1, 3) (2, 7) (2, 6) (1, 1) (0.250000000000000, 0.750000000000000)",
    "(0.250000000000000, 0.750000000000000)",
    "TypeError: a range needs a pair of values",
    "NotImplementedError: a rational range needs two separate sliders",
    "7 7 'A' 2 None 2",
    "ValueError: the initial selection is absent from the options",
    "'hello'",
    "RGB color (1.0, 0.0, 0.0) RGB color (0.0, 1.0, 0.0)",
    "RGB color (0.0, 0.0, 1.0) RGB color (0.0, 0.5019607843137255, 0.0) RGB color (0.09803921568627451, 0.2, 0.2980392156862745)",
    "#7f3fff #2e8b57",
    "ValueError: unknown color 'nosuch'",
  ]);
});

test("Sage's controls after the review: exact edits, range defaults, real fields, labelled tuples, list pairs, input text, colors", () => {
  assert.deepEqual(run([
    "val(lambda: slider(2**53 + 1, 2**53 + 4), 0), val(lambda: slider(2**53 + 1, 2**53 + 4), 3)",
    "val(lambda: range_slider(0, 10, default=(-2, 12))), val(lambda: range_slider(-3, 0)), val(lambda: range_slider(-7, -1))",
    "val(lambda: range_slider(0, 10, default=(8, 2)))",
    "val(lambda: slider(0.0, 1.0)), parent(LOG[-1]), val(lambda: slider(RealField(100)(1), RealField(100)(2))), parent(LOG[-1])",
    "val(lambda: slider(e, pi)), parent(LOG[-1]), val(lambda: slider(float(0), float(1)))",
    "val(lambda: slider(0, 1, 1/10, float(1.0))), val(lambda: slider(0, 1, 1/4, 0.45))",
    "val(lambda: input_box(5), ' [2..4] '), val(lambda: input_box(5), '  7')",
    "val(lambda: input_box(5), '')",
    "val(lambda: ('a', 'b')), val(lambda: ('number', (0, 10))), val(lambda: ('number', slider(0, 10, 1, 3))), val(lambda: ('pick', [1, 2, 3]))",
    "val(lambda: ())",
    "val(lambda: color_selector('#f00')), LOG[-1].hsv(), LOG[-1].hls()",
    "val(lambda: slider([('A', 7), ('B', 8)])), val(lambda: slider([(1, 2), (3, 4)]))",
    "val(lambda: slider([]))",
  ]), [
    "9007199254740993 9007199254740993 9007199254740993 9007199254740996",
    "(0, 10) (-2, 0) (-5, -2)",
    "ValueError: the lower handle must come first",
    "0.000000000000000 Real Field with 53 bits of precision 1.0000000000000000000000000000 Real Field with 100 bits of precision",
    "2.71828182845905 Real Field with 53 bits of precision 0.0",
    "1 1/4",
    "5 [2, 3, 4] 5 7",
    "SyntaxError: invalid syntax (<sage_eval>, line 0)",
    "'b' 5 3 1",
    "ValueError: use two slider bounds and an optional step",
    "RGB color (1.0, 0.0, 0.0) (0.0, 1.0, 1.0) (0.0, 0.5, 1.0)",
    "7 2",
    "ValueError: a slider needs at least one choice",
  ]);
});

test("a function's default sets an abbreviation's start (clamped), not an explicit control's", () => {
  const out = cli("--sage", "-c", `
def f20(x=20): print('f20', x)
interact(f20, x=(0, 10, 2))
def fk(*, x=20): print('fk', x)
interact(fk, x=(0, 10, 2))
def f7(x=7): print('f7', x)
interact(f7, x=(0, 10, 2))
def f9(x=9): print('f9', x)
interact(f9, x=slider(0, 10, 2))
def f3(x=3): print('f3', x)
interact(f3, x=selector([1, 2, 3]))
interact(f3, x=[1, 2, 3])
`);
  // (Sage 10.10: 10, 10, 7, 0, 1, 3)
  assert.equal(out, "f20 10\nfk 10\nf7 7\nf9 0\nf3 1\nf3 3\n");
});

test("interact's arguments: positional-only by position, a required one without a control refused at setup", () => {
  const out = cli("--sage", "-c", `
def g(v=3, /):
    print('g', v)
interact(g)
def k(a, b=2):
    print('k', a, b)
interact(k, a=5)
def h(v):
    print('h', v)
try:
    interact(h)
except ValueError as e:
    print('ValueError', e)
`);
  assert.equal(out, "g 3\nk 5 2\nValueError cannot find widget or abbreviation for argument: 'v'\n");
});

test("after the third review: a dict slider's keys, the lowest precision of mixed reals, a rational default as a start", () => {
  // (Sage 10.10's values, measured with its sage_interactive)
  assert.deepEqual(run([
    "val(lambda: slider({'A': 7, 'B': 8}), 1), val(lambda: slider({'B': 8, 'A': 7, 'C': 1}, default='A'))",
    "val(lambda: slider(RR(1), RealField(100)(2))), parent(LOG[-1])",
    "val(lambda: range_slider(RealField(128)(1), RealField(80)(2))), parent(LOG[-1][0])",
    "val(lambda: slider(RealField(80)(1), RealField(100)(2))), parent(LOG[-1])",
    "val(lambda: slider(RealField(100)(1), RealField(100)(2), RealField(70)(1/4))), parent(LOG[-1])",
  ]), [
    "'A' 'B' 'A'",
    "1.00000000000000 Real Field with 53 bits of precision",
    "(1.2500000000000000000000, 1.7500000000000000000000) Real Field with 80 bits of precision",
    "1.0000000000000000000000 Real Field with 80 bits of precision",
    "1.0000000000000000000 Real Field with 70 bits of precision",
  ]);
  const out = cli("--sage", "-c", `
def f1(*, x=3/2): print('f1', repr(x))
interact(f1, x=(0.0, 10.0, 2.0))
def f2(x=3/2): print('f2', repr(x))
interact(f2, x=(0, 10))
def f4(x=7/2): print('f4', repr(x))
interact(f4, x=(0, 10, 2))
def f5(x=QQ(30)): print('f5', repr(x))
interact(f5, x=(0.0, 10.0))
`);
  assert.equal(out, "f1 1.5\nf2 1\nf4 3\nf5 10.0\n");
});

test("after the fourth review: a tuple key, a Python float with a higher-precision real, a large rational default", () => {
  // (Sage 10.10's values)
  assert.deepEqual(run([
    "val(lambda: slider({('a', 7): 1, 'b': 2}), 1)",
    "val(lambda: slider(RealField(100)(1), float(2))), type(LOG[-1]).__name__",
    "val(lambda: range_slider(RealField(100)(1), RealField(100)(2), float(0.25))), type(LOG[-1][0]).__name__",
  ]), ["('a', 7) 'b'", "1.0 float", "(1.25, 1.75) float"]);
  const out = cli("--sage", "-c", `
def f(x=QQ(10)**400): print('f', repr(x))
interact(f, x=(float(0), float(10)))
`);
  assert.equal(out, "f 10.0\n");
});

test("after the fifth review: a float subclass, a constant with a float, a selection slider's upper bound", () => {
  // (Sage 10.10's values)
  assert.deepEqual(run([
    "val(lambda: slider(RealField(100)(1), type('F', (float,), {})(2)), 1.5), type(LOG[-1]).__name__",
    "val(lambda: slider(e, float(4))), parent(LOG[-1])",
    "val(lambda: slider(RR(1), float(2))), parent(LOG[-1])",
    "val(lambda: slider({'a': 1, 'b': 2}, 10))",
    "val(lambda: slider([1, 2], 10))",
  ]), [
    "1.0 1.5 float",
    "2.71828182845905 Real Field with 53 bits of precision",
    "1.00000000000000 Real Field with 53 bits of precision",
    "TypeError: supply either options or numeric bounds and a step",
    "TypeError: supply either options or numeric bounds and a step",
  ]);
});

test("after the sixth review: a float subclass beside RR, and a field below 53 bits beside a float", () => {
  // (Sage 10.10's values)
  assert.deepEqual(run([
    "val(lambda: slider(RR(1), type('F', (float,), {})(2), default=1.25)), type(LOG[-1]).__name__",
    "val(lambda: range_slider(RR(1), type('F', (float,), {})(2), default=(1.25, 1.75))), type(LOG[-1][0]).__name__",
    "val(lambda: slider(type('F', (float,), {})(1), RealField(24)(2))), parent(LOG[-1])",
    "val(lambda: slider(float(1), RealField(24)(2))), parent(LOG[-1])",
  ]), [
    "1.25000000000000 RealNumber",
    "(1.25000000000000, 1.75000000000000) RealNumber",
    "1.00000 Real Field with 24 bits of precision",
    "1.00000 Real Field with 24 bits of precision",
  ]);
});

test("range_slider's default range: quartiles, exact for integers (#6203)", () => {
  // (in floats ipywidgets' default range, (0.75 min + 0.25 max, 0.25 min + 0.75 max); an integer range's quartiles
  // are exact, truncated toward zero. Sage's integer ones pass through floats: 2^53 and 2^53 + 4 in the first row)
  assert.deepEqual(run([
    "val(lambda: range_slider(2^53, 2^53 + 4))",
    "val(lambda: range_slider(-2^53 - 4, -2^53)), val(lambda: range_slider(2^53 + 1, 2^53 + 1))",
    "val(lambda: range_slider(float(-8.422975554501972), float(-3.0449958240946167)))",
  ]), [
    "(9007199254740993, 9007199254740995)",
    "(-9007199254740995, -9007199254740993) (9007199254740993, 9007199254740993)",
    "(-7.078480621900133, -4.389490756696455)",
  ]);
});

test("range_slider's default range past the floats' range, and quartiles that cross (#6203 review)", () => {
  // (Sage 10.10 refuses all five: an integer end past the floats' range makes an infinite quartile there, and on a
  // range a few last places wide its rounded quartiles cross. The exact quartiles do neither)
  assert.deepEqual(run([
    "val(lambda: range_slider(ZZ(10)^309, ZZ(10)^309 + 4))",
    "val(lambda: range_slider(-ZZ(10)^309, 0))",
    "val(lambda: range_slider(-ZZ(10)^309, ZZ(10)^309))",
    "val(lambda: range_slider(float('1.5000000000000004'), float('1.5000000000000007')))",
    "val(lambda: range_slider(13510798882111492, 13510798882111494))",
  ]), [
    `(1${"0".repeat(308)}1, 1${"0".repeat(308)}3)`,
    `(-75${"0".repeat(307)}, -25${"0".repeat(307)})`,
    `(-5${"0".repeat(308)}, 5${"0".repeat(308)})`,
    "(1.5000000000000004, 1.5000000000000007)",
    "(13510798882111492, 13510798882111493)",
  ]);
});
