// Sage's interact controls pass Sage's values: what each callback receives
// here is what Sage 10.10's receives (its sage_interactive, the
// expectations below, measured black-box): input boxes evaluated as Sage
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
    "2 0 0.55 3",
    "TraitError: setting min > max",
    "4 1/3 1/4 1/4",
    "ValueError: value must be between min and max (min=0, value=5, max=1)",
    "ValueError: step argument must not be zero",
    "2 4 8",
  ]);
});

test("Sage's abbreviations: a tuple from its middle at a step, a list, dict or range a dropdown", () => {
  assert.deepEqual(run([
    "val(lambda: (0, 10, 2)), val(lambda: (0, 10, 3)), val(lambda: (1, 10, 2)), val(lambda: (0, 9)), val(lambda: (-5, 5, 3))",
    "val(lambda: (0, 10, 2.5)), val(lambda: (0.0, 1.0, 0.3)), val(lambda: (0, 1.0)), val(lambda: (1/2, 3/2)), val(lambda: (0, 2**60))",
    "val(lambda: (1,))",
    "val(lambda: (0, 1, 0))",
    "val(lambda: (2, 0))",
    "val(lambda: range(3)), val(lambda: range(1, 8, 2)), val(lambda: range(0)), val(lambda: []), val(lambda: ['a', 'b'])",
    "val(lambda: [('A', 7)]), val(lambda: [(7, 'A')]), val(lambda: {'A': 7})",
  ]), [
    "4 3 5 4 -2",
    "5.0 0.3 0.5 1.0 576460752303423488",
    "ValueError: (1,) cannot be transformed to a widget",
    "ValueError: step must be >= 0, not 0",
    "ValueError: value must be between min and max (min=2, value=1, max=0)",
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
    "(1, 3) (2, 7) (2, 6) (1, 1) (0.25, 0.75)",
    "(0.250000000000000, 0.750000000000000)",
    "TraitError: The 'value' trait of an IntRangeSlider instance requires 2 elements, but a value of (0, 1, 2) <class 'tuple'> was specified.",
    "NotImplementedError: range_slider does not support rational numbers",
    "7 7 'A' 2 None 2",
    "TraitError: Invalid selection: value not found",
    "'hello'",
    "RGB color (1.0, 0.0, 0.0) RGB color (0.0, 1.0, 0.0)",
    "RGB color (0.0, 0.0, 1.0) RGB color (0.0, 0.5019607843137255, 0.0) RGB color (0.09803921568627451, 0.2, 0.2980392156862745)",
    "#7f3fff #2e8b57",
    "ValueError: unknown color 'nosuch'",
  ]);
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
