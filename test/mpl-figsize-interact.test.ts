import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// A figure's width and height, one at a time (set_figwidth, set_figheight, their getters and get_size_inches), as
// matplotlib's: the values below are what CPython with matplotlib 3.11 prints for the same program. And interact's
// sliders given a parameter's own default: as ipywidgets, it is made the slider's type (int() truncating) and held
// within the slider's range; one int() or float() can't take is ignored and the slider keeps its own starting value.
const py = (code: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", code], { encoding: "utf8" });

test("Figure.set_figwidth / set_figheight and their getters, as matplotlib's", () => {
  const out = py(`
import matplotlib.pyplot as plt
f = plt.figure()
print(f.get_figwidth(), f.get_figheight(), f.get_size_inches())
print(f.set_figheight(6), f.get_size_inches())
f.set_figwidth(5.5, forward=False)
print(f.get_size_inches(), type(f.get_figwidth()).__name__)
f.set_size_inches(3, 4)
print(f.get_figwidth(), f.get_figheight())
for bad in (-1, float("nan")):
    try:
        f.set_figheight(bad)
    except ValueError as e:
        print("ValueError", e)
fig, ax = plt.subplots(1)
fig.set_figheight(4.5)
fig.set_figwidth(5)
print(fig.get_size_inches())
`);
  assert.equal(out, [
    "6.4 4.8 [6.4 4.8]",
    "None [6.4 6. ]",
    "[5.5 6. ] float64",
    "3.0 4.0",
    "ValueError figure size must be positive finite not [ 3. -1.]",
    "ValueError figure size must be positive finite not [ 3. nan]",
    "[5.  4.5]",
    "",
  ].join("\n"));
});

test("a figure's size set this way is the size it is drawn at", () => {
  const out = py(`
import matplotlib.pyplot as plt
fig = plt.figure()
fig.set_figwidth(3)
fig.set_figheight(2)
s = fig._svg()
import re
print(re.search(r'<svg[^>]* width="([0-9.]+)[a-z]*" height="([0-9.]+)', s).groups())
`);
  assert.equal(out, "('300', '200')\n");
});

test("interact: a parameter's own default that is not a number leaves the slider's start; a number is held in range", () => {
  const out = py(`
from ipywidgets import interact
def f(r=(0.3, 0.6, 0.01)):
    print("r", r)
interact(f, r=(0.3, 0.6, 0.01))
def g(n=7):
    print("n", n)
interact(g, n=(0, 5))
interact(g, n=(0, 10))
def h(s="text"):
    print("s", s)
interact(h, s=(0, 10))
`);
  const lines = out.split("\n").filter((l) => /^[rnsh] /.test(l));
  assert.equal(lines.length, 4, out);
  assert.match(lines[0], /^r 0\.4\d*$/); // (a number in the slider's range, never the tuple)
  assert.equal(lines[1], "n 5");
  assert.equal(lines[2], "n 7");
  assert.equal(lines[3], "s 5");
});

// (review fixes) The values below are CPython's with matplotlib 3.11.1 and NumPy 2.5.1 for the same program.
test("a figure's width or height may be zero, as matplotlib's; a PNG of it is matplotlib's empty-image error", () => {
  const out = py(`
import io
import matplotlib.pyplot as plt
f = plt.figure(figsize=(5, 4))
f.set_size_inches(0, 4)
print(f.get_size_inches(), f.canvas.get_width_height())
f.set_size_inches(5, 4)
f.set_figwidth(0)
print(f.get_size_inches())
f.set_figheight(0)
print(f.get_size_inches())
try:
    f.savefig(io.BytesIO(), format="png")
except ValueError as e:
    print("ValueError", e)
f.set_size_inches(0.005, 2)
try:
    f.savefig(io.BytesIO(), format="png")
except ValueError as e:
    print("ValueError", e)
`);
  assert.equal(out, ["[0. 4.] (0, 400)", "[0. 4.]", "[0. 0.]", "ValueError cannot write empty image", "ValueError cannot write empty image", ""].join("\n"));
});

test("set_figwidth / set_figheight / set_size_inches check their values as matplotlib's", () => {
  const out = py(`
import numpy as np
import matplotlib.pyplot as plt
from decimal import Decimal
f = plt.figure(figsize=(5, 4))
for setter, v in [("w", "3"), ("h", np.array([3.0])), ("w", None), ("h", None), ("w", -1), ("w", float("inf")),
                  ("h", Decimal(3)), ("w", [3])]:
    f.set_size_inches(5, 4)
    try:
        (f.set_figwidth if setter == "w" else f.set_figheight)(v)
        print("set", f.get_size_inches())
    except Exception as e:
        print(type(e).__name__, str(e)[:40] if v is not None or setter == "w" else "")
for args in [([3], [4]), ((3, 4, 5),), (3,), (None, 4)]:
    try:
        f.set_size_inches(*args)
        print("set", f.get_size_inches())
    except Exception as e:
        print(type(e).__name__, str(e)[:40])
f.set_size_inches(5, 4)
f.set_figwidth(np.int64(3))
f.set_figheight(np.float32(2.5))
print(f.get_size_inches(), f.get_size_inches().dtype)
f.set_size_inches(-0.0, 1)
print(f.get_size_inches())
`);
  assert.equal(out, [
    "TypeError ufunc 'isfinite' not supported for the i",
    "ValueError setting an array element with a sequence",
    "ValueError Figure.set_size_inches does not accept N",
    "TypeError ",
    "ValueError figure size must be positive finite not ",
    "ValueError figure size must be positive finite not ",
    "TypeError ufunc 'isfinite' not supported for the i",
    "ValueError setting an array element with a sequence",
    "ValueError could not broadcast input array from sha",
    "ValueError too many values to unpack (expected 2, g",
    "TypeError cannot unpack non-iterable int object",
    "ValueError Figure.set_size_inches does not accept N",
    "[3.  2.5] float64",
    "[-0.  1.]",
    "",
  ].join("\n"));
});

test("interact: a keyword-only default and a Decimal or Fraction default are held in the slider's range, as ipywidgets 8.1", () => {
  const out = py(`
from decimal import Decimal
from fractions import Fraction
from ipywidgets import interact
def kw(*, n=50): print("kw", n)
interact(kw, n=(0, 10))
def dec(n=Decimal("50")): print("dec", n, type(n).__name__)
interact(dec, n=(0, 10))
def dec2(n=Decimal("3.7")): print("dec2", n, type(n).__name__)
interact(dec2, n=(0, 10))
def dec3(n=Decimal("-3.7")): print("dec3", n)
interact(dec3, n=(0, 10))
def decnan(n=Decimal("NaN")): print("decnan", n)
interact(decnan, n=(0, 10))
def frac(n=Fraction(7, 2)): print("frac", n, type(n).__name__)
interact(frac, n=(0, 10))
def fdec(x=Decimal("0.25")): print("fdec", x, type(x).__name__)
interact(fdec, x=(0.0, 1.0))
def fdec2(x=Decimal("3.7")): print("fdec2", x)
interact(fdec2, x=(0.0, 1.0))
def fstep(x=Decimal("0.33")): print("fstep", x)
interact(fstep, x=(0.0, 1.0, 0.25))
def kwfl(*, x=7.5): print("kwfl", x)
interact(kwfl, x=(0.0, 5.0))
`);
  assert.equal(out, ["kw 10", "dec 10 int", "dec2 3 int", "dec3 0", "decnan 5", "frac 3 int", "fdec 0.25 float",
    "fdec2 1.0", "fstep 0.33", "kwfl 5.0", ""].join("\n"));
});

test("interact: a float slider's NaN Decimal default is refused, never another start", () => {
  assert.throws(() => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", `
from decimal import Decimal
from ipywidgets import interact
def f(x=Decimal("NaN")): print(x)
interact(f, x=(0.0, 1.0))
`], { encoding: "utf8", stdio: "pipe" }), /NotImplementedError: interact: a float slider's NaN default/);
});

// (#3815) The issue's rows are ipywidgets 8.1's; the others follow from its CInt / CFloat value traits and its
// tuple start (the middle, then a whole number of steps from the minimum, truncated).
test("interact: a str, bool, non-integer or NaN default and a stepped tuple's start as ipywidgets 8.1", () => {
  const out = py(`
import numpy as np
from ipywidgets import interact
for d in [3.7, "3", True, float("nan"), np.float64(3.5), "3.7", "abc", float("inf"), -2.5, (1, 2)]:
    def f(n=d): print(repr(n))
    interact(f, n=(0, 10))
for d in [True, "0.25", "abc", 10**400, float("inf")]:
    def g(x=d): print(repr(x))
    interact(g, x=(0.0, 1.0))
def h(x=(0.3, 0.6, 0.01)): print(repr(x))
interact(h)
def k(n=(0, 10, 3)): print(repr(n))
interact(k)
def m(n=(0, 10, 4)): print(repr(n))
interact(m)
`);
  assert.equal(out, ["3", "3", "1", "5", "3", "5", "5", "5", "0", "5",
    "1.0", "0.25", "0.5", "0.5", "1.0", "0.44", "3", "4", ""].join("\n"));
});

// (#8135 review) Each value below is what ipywidgets 8.1.8 / 8.1.9 under CPython 3.14 with NumPy 2.5.1 gives, as the
// review reports it.
test("interact: a NaN string, bytes and exact big-int starts, and an out-of-range start, as ipywidgets 8.1", () => {
  const out = py(`
from ipywidgets import interact
def f(x="nan"): print(repr(x))
interact(f, x=(0.0, 1.0))
for d in [b"0.25", bytearray(b"0.25"), memoryview(b"0.25")]:
    def g(x=d): print(repr(x))
    interact(g, x=(0.0, 1.0))
def big(x="9007199254740993"): print(x)
interact(big, x=(0, 2**53 + 2))
def p(x): print(x)
interact(p, x=(2**53, 2**53 + 6, 3))
interact(p, x=(0, 2*(3*2**53 - 1), 3))
for t in [(-1e308, 1e308), (10, 0)]:
    try:
        interact(p, x=t)
    except ValueError as e:
        print("ValueError")
`);
  assert.equal(out, ["nan", "0.25", "0.25", "0.25", "9007199254740993", "9007199254740995",
    "27021597764222976", "ValueError", "ValueError", ""].join("\n"));
});

test("scipy.stats.linregress: a near-perfect fit's r one ulp below 1, as SciPy 1.18.1's (correctly rounded sums)", () => {
  // (SciPy 1.18.1 on the reviewer's machine: rvalue 0.9999999999999999, pvalue 2.4355054507854153e-142, stderr
  // 3.512237378548616e-10; the exact values are r = 1 - 3.7e-17, p = 1.33e-146, stderr 2.04e-10, out of float64's
  // reach through SciPy's formula, whose 1 - r^2 is all rounding error and depends on the BLAS dot's order)
  const out = py(`
import scipy.stats as st
x = list(range(20))
y = [0.1*i + 0.7 + (1e-8 if i % 2 else 0) for i in x]
r = st.linregress(x, y)
print(repr(r.slope), repr(r.intercept), repr(r.rvalue), repr(r.stderr))
print(abs(r.pvalue / 2.4355054507854153e-142 - 1) < 1e-12)
`);
  assert.equal(out, "np.float64(0.10000000007518797) np.float64(0.7000000042857144) np.float64(0.9999999999999999) np.float64(3.512237378548616e-10)\nTrue\n");
});

// (final review fixes) Each value below is what ipywidgets 8.1.9 or SciPy 1.18.1 under CPython prints for the same program.
test("interact: a positional-only parameter gets no slider and runs with its own default, as ipywidgets 8.1.9", () => {
  const out = py(`
from ipywidgets import interact
def f(n=50, /): print("f", n)
interact(f, n=(0, 10))
def g(n=50, /, m=3): print("g", n, m)
interact(g, n=(0, 10), m=(0, 10))
def p(n=50, /, **a): print("p", n, a)
interact(p, n=(0, 10))
`);
  assert.equal(out, "f 50\ng 50 3\np 50 {'n': 5}\n");
});

test("scipy.stats.linregress, axis=None: keepdims keeps the samples' dimensions; samples of 3 and 1 are too small", () => {
  const out = py(`
import warnings
import scipy.stats as st
r = st.linregress([[1, 2], [3, 4]], [[2, 4], [7, 8]], axis=None, keepdims=True)
print([v.shape for v in r], r.intercept_stderr.shape, float(r.slope[0, 0]))
with warnings.catch_warnings(record=True) as ws:
    warnings.simplefilter("always")
    r = st.linregress([1, 2, 3], [4], axis=None)
print(list(r), r.intercept_stderr, [w.category.__name__ for w in ws])
`);
  assert.equal(out, ["[(1, 1), (1, 1), (1, 1), (1, 1), (1, 1)] (1, 1) 2.1",
    "[np.float64(nan), np.float64(nan), np.float64(nan), np.float64(nan), np.float64(nan)] nan ['SmallSampleWarning']", ""].join("\n"));
});
