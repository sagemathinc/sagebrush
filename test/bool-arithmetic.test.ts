// Bools in arithmetic: True and False are the ints 1 and 0 beside a number, and sum() counts them without leaving its
// loop over ints (#23494). Each result and its type are held to the same operation on the ints, which the ordinary
// path answers; the operations where a bool is not simply 1 or 0 are written out, as CPython 3.14.10 prints them.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

const py = (src: string) => execFileSync(process.execPath, ["dist/src/cli.js", "-c", src], { encoding: "utf8" }).trim().split("\n");

test("a bool beside a number is the int 1 or 0, in every operator and in sum()", () => {
  assert.deepEqual(py(`
import operator as o, itertools
numbers = [0, 1, -1, 2, -5, 2**52, 2**53 - 1, -2**53 + 1, 2**53, -2**53, 2**70, 0.0, -0.0, 1.0, 1.5, -2.5, 1e308, float("inf"), float("nan"), 1j]
bools = [True, False]
def r(f, *a):
    try: x = f(*a); return type(x).__name__, repr(x)
    except Exception as e: return type(e).__name__
n = bad = 0
for f in (o.add, o.sub, o.mul, o.lt, o.le, o.gt, o.ge, o.eq, o.ne, o.floordiv, o.mod, o.truediv, o.iadd, o.isub, o.imul):
    for a in bools:
        for b in numbers + bools:
            for x, y in ((a, b), (b, a)):
                n += 1
                as_int = [int(v) if type(v) is bool else v for v in (x, y)]
                if r(f, x, y) != r(f, *as_int): bad += 1; print(f.__name__, x, y, r(f, x, y), r(f, *as_int))
items = [True, False, 1, -2, 2**52, 2**53 - 1, -2**52, 2**70, 1.5, 0.1, 1j]
for k in (1, 2, 3):
    for t in itertools.product(items, repeat=k):
        as_int = [int(v) if type(v) is bool else v for v in t]
        for start in (0, 2**52, -2**52, 0.5, 2**60):
            n += 1
            if r(sum, t, start) != r(sum, as_int, start) or r(sum, iter(t), start) != r(sum, as_int, start): bad += 1; print("sum", t, start)
print(n, bad)
`), ["8635 0"]);
});

test("where a bool is not simply a number: starts, the type's own operators, and what is refused", () => {
  assert.deepEqual(py(`
class N(int):
    def __radd__(self, o): return ("radd", o)
    def __eq__(self, o): return ("eq", o)
    __hash__ = int.__hash__
def show(f):
    try: print(repr(f()))
    except Exception as e: print(type(e).__name__, e)
show(lambda: sum([], True)); show(lambda: sum([True])); show(lambda: sum([True, True], True)); show(lambda: sum([False]))
show(lambda: sum([2**52, True, 2**52, True, 2**52, True]))
show(lambda: True + N(3)); show(lambda: True == N(1)); show(lambda: sum([True, N(3)]))
show(lambda: True + "a"); show(lambda: "ab" * True); show(lambda: [1] * False); show(lambda: True < "a"); show(lambda: sum([True, "a"]))
show(lambda: True + None); show(lambda: True == None); show(lambda: True + True); show(lambda: False * -1.5)
`), ["True", "1", "3", "0", "13510798882111491", "4", "True", "('radd', 1)",
    "TypeError unsupported operand type(s) for +: 'bool' and 'str'", "'ab'", "[]", "TypeError '<' not supported between instances of 'bool' and 'str'",
    "TypeError unsupported operand type(s) for +: 'int' and 'str'", "TypeError unsupported operand type(s) for +: 'bool' and 'NoneType'", "False", "2", "-0.0"]);
});

test("sum() past a C long: from there CPython adds without compensation", () => {
  assert.deepEqual(py(`
L = 2**63
for t, start in (((L - 1, True, 0.0, True, -L), 0), ((L - 1, True, 0j, True, -L), 0), ((False, L, -L, 1e16, 1., -1e16), 0),
                 ((-L, -1, 0.0, True, L), 0), ((L - 2, True, 0.0, 1.0, -L), 0), ((True, 0., 1., -2**53), 2**53 - 1), ((2**70, True, -2**70), 0.0),
                 ((2**70, True, -2**70), 0j), ((2**62, 2**62, True, -2**63), 0), ((1e16, 1.0, -1e16), 0), ((2**70, 1e16, 1.0, -1e16), -2**70)):
    a, b, c = sum(t, start), sum(iter(t), start), sum((x for x in t), start)
    print(a, repr(a) == repr(b) == repr(c))
try: sum([10**400], 0.0)
except OverflowError as e: print(e)
`), ["0.0 True", "0j True", "0.0 True", "0.0 True", "1.0 True", "1.0 True", "1.0 True", "(1+0j) True", "1 True", "1.0 True", "0.0 True", "int too large to convert to float"]);
});
