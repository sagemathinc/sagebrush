import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const cli = join(__dirname, "..", "src", "cli.js");
const run = (program: string, ...mode: string[]) => execFileSync("node", [cli, ...mode, "-c", program], { encoding: "utf8" }).trim().split("\n");
// (each call's answer, or the kind of error with the words before "is not implemented")
const SAY = `
import numpy as np
def say(f, *a):
    try:
        r = f(*a)
        return r.tolist() if isinstance(r, np.ndarray) else str(r)
    except NotImplementedError as e:
        return "refused: " + str(e).split(" not implemented in Sagebrush")[0]
`;

test("np.isreal and np.iscomplex of Sage's integers, rationals and floating-point numbers: the same answer alone, in a list and in an array of objects", () => {
  const out = run(`${SAY}
real = [2, 1/2, 1.0, RDF(1), RealField(100)(2), 3^50, 2^70/3]
for f in (np.isreal, np.iscomplex):
    print([say(f, v) for v in real], [say(f, [v]) for v in real], say(f, np.array(real, dtype=object)))
    print([say(f, v) for v in (CC(1, 0), CC(0, 1), CDF(1, 2), ComplexField(100)(1, 2), ComplexField(100)(1, 0))], say(f, [CC(0, 1), RealField(100)(1)]), say(f, [[1.0, 2], [3, 1/2]]))
    print(say(f, vector([1, 2])), say(f, matrix([[1, 1/2]])), say(f, np.array(1.0)))
`, "--sage");
  const all = (n: number, s: string) => `[${Array(n).fill(s).join(", ")}]`;
  assert.deepEqual(out, [
    `${all(7, "'True'")} ${all(7, "[True]")} ${all(7, "True")}`,
    "['True', 'False', 'False', 'False', 'True'] [False, True] [[True, True], [True, True]]",
    "[True, True] [[True, True]] True",
    `${all(7, "'False'")} ${all(7, "[False]")} ${all(7, "False")}`,
    "['False', 'True', 'True', 'True', 'False'] [True, False] [[False, False], [False, False]]",
    "[False, False] [[False, False]] False",
  ]);
});

test("np.isreal and np.iscomplex of Sage's symbols, infinities and other elements: refused in words, in lists and arrays too", () => {
  const out = run(`${SAY}
for f in (np.isreal, np.iscomplex):
    for v in (pi, sqrt(2), oo, -oo, I, sqrt(-1), 1 + 2*I, x, GF(5)(2), QQbar(2)):
        forms = (v, [v], [v, 0, 1], [1.0, v], np.array(v), np.array([v]), np.array([v, 0, 1]))
        print(f.__name__, set(say(f, a) for a in forms) == {"refused: numpy.%s of %s is" % (f.__name__, v)})
print(say(np.isreal, vector([pi, 2])), "|", say(np.iscomplex, matrix([[I]])))
`, "--sage");
  assert.deepEqual(out, [...Array(10).fill("isreal True"), ...Array(10).fill("iscomplex True"), "refused: numpy.isreal of pi is | refused: numpy.iscomplex of I is"]);
});

test("np.emath's functions: of Sage's numbers that have a type of NumPy's answered, of the others refused in words", () => {
  const out = run(`${SAY}
print(say(np.emath.sqrt, -1), say(np.emath.sqrt, -1.0), say(np.emath.sqrt, [-4, 9]), say(np.emath.sqrt, 3^50), say(np.emath.power, [2, 4], -1))
for f in (np.emath.sqrt, np.emath.log, np.emath.log2, np.emath.log10, np.emath.arccos, np.emath.arcsin, np.emath.arctanh):
    print(f.__name__, set(say(f, a) for a in (pi, [1.0, pi], np.array([pi, 2]))) == {"refused: numpy.emath's functions of pi are"}, say(f, oo)[:7], say(f, [I, 1])[:7], say(f, RealField(100)(-1))[:7])
z = RealField(100)(2)
print(set(say(f, a)[:7] for f in (np.emath.arccos, np.lib.scimath.arcsin, np.emath.arctanh) for v in (z, -z) for a in (v, [v], np.array([v]))), say(np.emath.logn, 2, -oo)[:7], say(np.emath.arcsin, np.array([2.0, 3], dtype=object)) == say(np.emath.arcsin, [2.0, 3]))
print([say(np.emath.power, *a)[:7] for a in ((2, pi), (pi, 2))], [say(np.emath.logn, *a)[:7] for a in ((2, pi), (pi, 2))])
`, "--sage");
  assert.deepEqual(out, ["1j 1j [2j, (3+0j)] 847288609443 [0.5, 0.25]",
    ...["sqrt", "log", "log2", "log10", "arccos", "arcsin", "arctanh"].map((n) => `${n} True refused refused refused`),
    "{'refused'} refused True",
    "['refused', 'refused'] ['refused', 'refused']"]);
});

test("np.asarray_chkfinite: Sage's infinities are infinities, alone, in lists and in arrays; its other numbers pass", () => {
  const out = run(`${SAY}
def check(v):
    try:
        return say(np.asarray_chkfinite, v)
    except ValueError as e:
        return str(e)
print(set(check(a) for v in (oo, -oo, I*oo, RealField(100)(1)/0) for a in (v, [v], [1, v], [pi, v], np.array(v), np.array([v]))))
print(check([pi, float("inf")]), "|", check([pi, float("nan")]))
parts = [(a, b) for bad in (oo, -oo, float("nan")) for a, b in ((1, bad), (bad, 1), (bad, bad))]
for F in (ComplexField(100), CC, CDF, lambda a, b: complex(float(a), float(b))):
    print(set(str(check(a)) for z in (F(*p) for p in parts) for a in (z, [z], [z, pi], [1, z, 1/2, pi], np.array([z, pi]))))
print(set(str(check(np.array([F(*p)], dtype=object))) for F in (ComplexField(100), CC, CDF) for p in parts))
print(check([CC(1, 2), CDF(3, 4), ComplexField(100)(5, 6), complex(7, 8), pi]))
class Nested:
    def __ne__(self, other): raise ValueError("compared")
a = np.array([None, pi, None, None, None], dtype=object)
a[0], a[2], a[3], a[4] = np.array([0, 1]), Nested(), vector([1, 2]), matrix([[1]])
print(np.asarray_chkfinite(a) is a, check(np.array([pi, np.complex64(complex(1, float("inf")))], dtype=object)))
print(check(pi), check([pi, 1/2]), check([1/2, 1.0]), check([x, 3^4000])[:1], check([None, "a"]), check(np.array([float("inf"), None])))
`, "--sage");
  assert.deepEqual(out, ["{'array must not contain infs or NaNs'}", "array must not contain infs or NaNs | array must not contain infs or NaNs",
    ...Array(5).fill("{'array must not contain infs or NaNs'}"),
    "[1.00000000000000 + 2.00000000000000*I, 3.0 + 4.0*I, 5.0000000000000000000000000000 + 6.0000000000000000000000000000*I, (7+8j), pi]",
    "True array must not contain infs or NaNs",
    "pi [pi, 1/2] [0.5, 1.0] [x] [None, 'a'] [inf, None]"]);
});

test("scipy.special's sph_harm_y_all and sph_legendre_p_all: an order of Sage's that isn't a whole number is refused", () => {
  const out = run(`
import scipy.special as s
def kind(f):
    try:
        return f().shape
    except (TypeError, ValueError) as e:
        return type(e).__name__
for f in (lambda n, m: s.sph_harm_y_all(n, m, 1, 1), lambda n, m: s.sph_legendre_p_all(n, m, 1)):
    print(set(kind(lambda: f(1, m)) for m in (I, -I, 2*I, pi, 1/2, oo, complex(0, 1), 1.0)), kind(lambda: f(I, 1)), kind(lambda: f(1, 1)), kind(lambda: f(1, 4/2)), kind(lambda: f(1, I - I + 1)))
`, "--sage");
  assert.deepEqual(out, ["{'TypeError'} ValueError (2, 3) (2, 5) (2, 3)", "{'TypeError'} ValueError (1, 2, 3) (1, 2, 5) (1, 2, 3)"]);
});

test("np.isreal and np.iscomplex of Python's and NumPy's own numbers and of other objects: NumPy's answers", () => {
  // (printed by NumPy 2.5.1)
  const out = run(`${SAY}
from fractions import Fraction
from decimal import Decimal
class M:
    def imag(self): return 0
for f in (np.isreal, np.iscomplex):
    print([say(f, v) for v in (1, 1.5, 1 + 0j, 1 + 2j, True, Fraction(1, 2), Decimal(2), np.float64(1), np.complex128(2j), None, M())])
    print(say(f, [1, 2.5]), say(f, [1j, 2]), say(f, np.array([1j, 2, "a", None, Fraction(1, 2), M()], dtype=object)), say(f, np.array([], dtype=object)), say(f, "a"))
`);
  assert.deepEqual(out, [
    "['True', 'True', 'True', 'False', 'True', 'True', 'True', 'True', 'False', 'True', 'False']",
    "[True, True] [False, True] [False, True, True, True, True, False] [] False",
    "['False', 'False', 'False', 'True', 'False', 'False', 'False', 'False', 'True', 'False', 'False']",
    "[False, False] [True, False] [False, False, False, False, False, False] [] False",
  ]);
});

test("np.isreal and np.iscomplex of one object, alone and in an array without dimensions: NumPy's answers, and their types", () => {
  // (recorded from NumPy 2.5.1: isreal gives what the object's own comparison gives, so a bool of Python's or of NumPy's)
  const PY = "bool True", NP = "np True", numpy: Record<string, [string, string, string, string]> = {
    "None": [PY, PY, "np False", "np False"], "1": [PY, PY, "np False", "np False"], "True": [PY, PY, "np False", "np False"], "1.5": [PY, PY, "np False", "np False"],
    "1j": ["bool False", "bool False", "np True", "np False"], "complex(1, 0)": [PY, PY, "np False", "np False"], "'a'": ["np False", PY, "np False", "np False"],
    "2**100": [PY, PY, "np False", "np False"], "Fraction(1, 2)": [PY, PY, "np False", "np False"], "Decimal(1)": [PY, PY, "np False", "np False"], "{1: 2}": [PY, PY, "np False", "np False"],
    "{1}": [PY, PY, "np False", "np False"], "len": [PY, PY, "np False", "np False"], "M()": [PY, PY, "np False", "np False"], "int": ["bool False", "bool False", "np False", "np False"],
    "np.int8(1)": [NP, NP, "np False", "np False"], "np.float64(1.5)": [NP, NP, "np False", "np False"], "np.bool_(True)": [NP, NP, "np False", "np False"],
    "np.complex64(1j)": ["np False", "np False", "np True", "np False"], "np.complex128(1)": [NP, NP, "np False", "np False"],
  };
  const out = run(`
import numpy as np
from fractions import Fraction
from decimal import Decimal
class M: pass
def boxed(v):
    a = np.empty(tuple(), dtype=object)
    a[()] = v
    return a
def say(r): return ("np " if type(r) is np.bool_ else type(r).__name__ + " ") + str(r)
for v in [${Object.keys(numpy).join(", ")}]:
    print(say(np.isreal(v)), say(np.isreal(boxed(v))), say(np.iscomplex(v)), say(np.iscomplex(boxed(v))), sep=" | ")
`);
  assert.deepEqual(out, Object.values(numpy).map((l) => l.join(" | ")));
});

test("np.isreal and np.iscomplex of an array inside an array of objects without dimensions: isreal answers for each of its elements, as NumPy does", () => {
  assert.deepEqual(run(`
import numpy as np
for v in [np.array([1, 2j]), np.array([1, 2]), np.array([[0.5, 1j]]), np.array([]), np.array([True, False]), np.array(3), [1, 2j], (1,)]:
    a = np.empty((), dtype=object)
    a[()] = v
    r, c = np.isreal(a), np.iscomplex(a)
    print(type(r).__name__, r.tolist() if isinstance(r, np.ndarray) else r, type(c) is np.bool_, c)
`), ["ndarray [True, False] True False", "ndarray [True, True] True False", "ndarray [[True, False]] True False", "ndarray [] True False", "ndarray [True, True] True False",
    "bool True True False", "bool True True False", "bool True True False"]);
});

test("np.isreal and np.iscomplex: a person's own classes, whatever their module is called, aren't taken for Sage's", () => {
  const folder = mkdtempSync(join(tmpdir(), "sagebrush-isreal-"));
  try {
    for (const name of ["_sagehelper", "_sage_mine", "sagething"]) writeFileSync(join(folder, `${name}.py`), "class Reading:\n    imag = 0\n");
    const out = run(`${SAY}
import sys
sys.path.insert(0, ${JSON.stringify(folder)})
import _sagehelper, _sage_mine, sagething
class Nameless:
    imag = 0
Nameless.__module__ = None
for R in (_sagehelper.Reading, _sage_mine.Reading, sagething.Reading, Nameless):
    print([(say(f, R()), say(f, [1, R()]), say(f, [1/2, R()])) for f in (np.isreal, np.iscomplex)])
`, "--sage");
    assert.deepEqual(out, Array(4).fill("[('True', [True, True], [True, True]), ('False', [False, False], [False, False])]"));
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
