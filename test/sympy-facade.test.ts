import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// lib/sympy: a subset of SymPy's interface over the symbolic engine.  The
// expected lines are SymPy 1.14's own output for the same programs
// (sympy-tests/run.py compares the rest with SymPy itself when it is
// installed); what is not part of the subset raises NotImplementedError.
const py = (code: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", code], { encoding: "utf8" });

test("sympy: float powers, diff, subs with a NumPy number, and SymPy's printed and LaTeX forms", () => {
  const out = py(`
import numpy as np
from sympy import diff
from sympy.abc import X, Y
f = 1.25*X**3.2/(2.5**3.2 + X**3.2)
print(f)
print(diff(f, X))
print(f._repr_latex_())
print(diff(3*X*Y, Y))
m = diff(f, X).subs(X, np.float64(1.75))
print(m, round(m, 4), float(m) > 0)
`);
  assert.equal(out, [
    "1.25*X**3.2/(X**3.2 + 18.7675692809599)",
    "4.0*X**2.2/(X**3.2 + 18.7675692809599) - 4.0*X**5.4/(X**3.2 + 18.7675692809599)**2",
    "$\\displaystyle \\frac{1.25 X^{3.2}}{X^{3.2} + 18.7675692809599}$",
    "3*X",
    "0.419365758682269 0.4194 True",
    "",
  ].join("\n"));
});

test("sympy: a product to a Float power, its number factor out as a Float and its sign kept inside, as SymPy's Mul._eval_power", () => {
  const out = py(`
from sympy import Rational
from sympy.abc import X, Y
print((X*Y/2)**0.5, (2*X)**0.5, (-X/2)**0.5, (-2*X*Y)**1.5, (X/2)**-0.5, (-3*X)**-1.5)
print((2*X)**2.0, (2.5*X)**0.5, (-1.5*X)**3.0, (1.0*X)**0.5, (-1.0*X)**0.5, (-X)**0.5, (X*Y)**0.5)
print((2*X)**Rational(1, 2), (2*X**2)**0.5, (2*X + 1)**0.5, Rational(1, 2)**-0.5, Rational(78, 283)**0.3)
print(((X*Y/2)**0.5)._repr_latex_())
`);
  assert.equal(out, [
    "0.707106781186548*(X*Y)**0.5 1.4142135623731*X**0.5 0.707106781186548*(-X)**0.5 2.82842712474619*(-X*Y)**1.5 1.4142135623731/X**0.5 0.192450089729875/(-X)**1.5",
    "4.0*X**2.0 1.58113883008419*X**0.5 3.375*(-X)**3.0 1.0*X**0.5 1.0*(-X)**0.5 (-X)**0.5 (X*Y)**0.5",
    "sqrt(2)*sqrt(X) 1.4142135623731*(X**2)**0.5 (2*X + 1)**0.5 1.41421356237310 0.679348233030414",
    "$\\displaystyle 0.707106781186548 \\left(X Y\\right)^{0.5}$",
    "",
  ].join("\n"));
});

test("sympy: a Float power of a number as SymPy's mpmath rounds it, a power of a power below 1 combined, values past a float's range through subs, and an infinite or NaN factor kept inside", () => {
  const out = py(`
from sympy import Rational, Float
from sympy.abc import X, Y
print((2*X**0.5)**0.5, (X**0.5)**0.5, (X**Rational(1, 3))**0.5, (2*X**0.5)**2.0, (X**1.5)**0.5, (X**-1.0)**0.5)
print(((1e150*X)**2.0).subs(X, 1e-200), ((1e-150*X)**2.0).subs(X, 1e200), ((1e150*X)**2.0).subs(X, -1e-200), Rational(1, 2)**1075.0)
print(((Float("inf")*X)**0.5).subs(X, 4), ((Float("nan")*X)**0.5).subs(X, 4))
print(float(Rational(9384, 3007)**0.46938775510204084).hex(), float(((Rational(9384, 3007)*X)**0.46938775510204084).subs(X, 1)).hex(), float(Rational(9051, 5681)**2.306122448979592).hex())
`);
  assert.equal(out, [
    "1.4142135623731*X**0.25 X**0.25 X**0.166666666666667 4.0*X**1.0 (X**1.5)**0.5 (X**(-1.0))**0.5",
    "1.00000000000000e-100 1.00000000000000e+100 1.00000000000000e-100 2.47032822920623e-324",
    "oo nan",
    "0x1.b4c10de6b1088p+0 0x1.b4c10de6b1088p+0 0x1.76b0f027af117p+1",
    "",
  ].join("\n"));
});

test("sympy: a power of a power past a float's range stays one, and subs through values past it (a long integer power, a sum cancelling to 0), as SymPy", () => {
  const out = py(`
from sympy import Rational
from sympy.abc import X
print(((X**1e-200)**1e-200).subs(X, 0), ((X**Rational(1, 10**400))**1e300).subs(X, 0), ((X**(10**400))**0.5).subs(X, 1))
print(((1e15*X)**20.0).subs(X, 1e-20), (((2.0**500*X)**2.0) - 2.0**-200).subs(X, 2.0**-600), (1.1*X)**40.0, Rational(7, 3)**31.0)
`);
  assert.equal(out, [
    "0 0 1",
    "9.99999999999999e-101 0 45.2592555681761*X**40.0 255434964471.606",
    "",
  ].join("\n"));
});

test("sympy: Matrix data and jacobian's X read as SymPy 1.14's Matrix constructor reads them (NumPy vectors, nested lists, ragged rows, iterators)", () => {
  const out = py(`
import numpy as np
from sympy import Matrix
from sympy.abc import X, Y
F = Matrix([X*Y, X + Y])
G = Matrix([[X, Y], [Y, X]])
for f, a in [(F, np.empty((0, 1), dtype=object)), (F, np.array([], dtype=object)), (F, [[X, Y]]), (F, ((X, Y),)), (F, np.array([[X, Y]], dtype=object)),
             (F, np.array([X, Y], dtype=object)), (F, [[X, Y], [Y, X]]), (F, np.array([[X, Y], [Y, X]], dtype=object)), (G, [[X, Y], [X]]),
             (F, [[X, Y], [X]]), (F, iter([X, Y])), (F, {X: 1, Y: 2}), (F, [X, Y]), (F, Matrix([[X], [Y]])), (F, []), (Matrix([]), [X]),
             (F, np.zeros((1, 1, 2), dtype=object))]:
    try:
        print(f.jacobian(a))
    except Exception as e:
        print(type(e).__name__, str(e).strip())
`);
  assert.equal(out, [
    "Matrix(2, 0, [])",
    "Matrix(2, 0, [])",
    "Matrix([[Y, X], [1, 1]])",
    "Matrix([[Y, X], [1, 1]])",
    "Matrix([[Y, X], [1, 1]])",
    "Matrix([[Y, X], [1, 1]])",
    "TypeError X must be a row or a column matrix",
    "TypeError X must be a row or a column matrix",
    "ValueError mismatched dimensions",
    "ValueError mismatched dimensions",
    "TypeError Data type not understood; expecting list of lists or lists of values.",
    "TypeError Data type not understood; expecting list of lists or lists of values.",
    "Matrix([[Y, X], [1, 1]])",
    "Matrix([[Y, X], [1, 1]])",
    "TypeError X must be a row or a column matrix",
    "TypeError ``self`` must be a row or a column matrix",
    "NotImplementedError SymPy supports just 1D and 2D matrices",
    "",
  ].join("\n"));
});

test("sympy: Matrix data is any indexable sequence but a string or a dict (range, deque, array, bytes), as SymPy 1.14's", () => {
  const out = py(`
import collections, array
import numpy as np
from sympy import Matrix
from sympy.abc import X, Y
class S:
    def __getitem__(s, i):
        if i < 2:
            return i
        raise IndexError
    def __len__(s):
        return 2
for a in [range(3), range(0), collections.deque([1, 2]), array.array("i", [1, 2]), S(), {1, 2}, b"ab", "ab", iter([1]), {1: 2},
          (x for x in [1]), [range(2), range(2)], [np.array([1, 2]), np.array([3, 4])], [(X, Y)], [[X], Y]]:
    try:
        print(type(a).__name__, Matrix(a).shape)
    except Exception as e:
        print(type(a).__name__, type(e).__name__, str(e).strip())
print(Matrix([X*Y, X]).jacobian(range(0)) if False else Matrix([X*Y, X]).jacobian(collections.deque([X, Y])))
`);
  assert.equal(out, [
    "range (3, 1)",
    "range (0, 0)",
    "deque (2, 1)",
    "array (2, 1)",
    "S (2, 1)",
    "set TypeError Data type not understood; expecting list of lists or lists of values.",
    "bytes (2, 1)",
    "str TypeError Data type not understood; expecting list of lists or lists of values.",
    "list_iterator TypeError Data type not understood; expecting list of lists or lists of values.",
    "dict TypeError Data type not understood; expecting list of lists or lists of values.",
    "generator TypeError Data type not understood; expecting list of lists or lists of values.",
    "list (2, 2)",
    "list (2, 2)",
    "list (1, 2)",
    "list ValueError expecting list of lists",
    "Matrix([[Y, X], [1, 0]])",
    "",
  ].join("\n"));
});

test("sympy: a NumPy array's entries reach Matrix as its own elements (float32 refused, a bool no number), and an empty receiver's Jacobian keeps its columns", () => {
  const out = py(`
import numpy as np
from sympy import Matrix
from sympy.abc import X, Y
F = Matrix([X*Y, X + Y])
print(Matrix(np.empty((0, 1), dtype=object)).jacobian([X, Y]).shape, Matrix(np.empty((1, 0), dtype=object)).jacobian([X, Y]).shape, F.jacobian(np.empty((0, 1), dtype=object)).shape)
print(Matrix(np.array([1.5, 2], dtype=np.float64)).tolist(), Matrix(np.array([[1, 2], [3, 4]], dtype=np.int64)).tolist())
from sympy import Symbol
class TypedSymbol(Symbol):
    ndim, shape, dtype = 0, (), np.dtype(object)
    def item(self):
        return self
x = TypedSymbol("x")
class ndarray(Symbol):
    __module__ = None
w = ndarray("w")
class ModuleName(str):
    def __str__(self):
        return self.lower()
class ndarray2(Symbol):
    __module__ = ModuleName("NumPy")
ndarray2.__name__ = "ndarray"
u = ndarray2("u")
print(Matrix([u]), Matrix([u*Y]).jacobian([u]))
class LocalType(type):
    def __getattribute__(cls, name):
        if name == "__module__":
            raise RuntimeError("module metadata unavailable")
        return super().__getattribute__(name)
class LocalSymbol(Symbol, metaclass=LocalType):
    pass
ls = LocalSymbol("ls")
print(Matrix([ls]), Matrix([ls*Y]).jacobian([ls]))
print(Matrix([np.array([1, 2]), np.array([3, 4])]).tolist(), Matrix([x]), Matrix([x*Y]).jacobian([x]), Matrix([w]), Matrix([w*Y]).jacobian([w]))
for f in (lambda: Matrix(np.array([0.1], dtype=np.float32)), lambda: Matrix(np.array([True, False])), lambda: Matrix([np.array([[1], [2]])]),
          lambda: Matrix([[np.array([1, 2])]]), lambda: Matrix([np.array(0.1, dtype=np.float32)]), lambda: Matrix([[np.array(X, dtype=object)]]),
          lambda: Matrix([[np.array(True, dtype=object), np.array(False, dtype=object)]])):
    try:
        f()
    except (NotImplementedError, TypeError) as e:
        print(type(e).__name__)  # (SymPy: a float32 Float; True and False; entries kept whole, deprecated; a float32; 0-d object arrays kept whole)
`);
  assert.equal(out, [
    "(0, 2) (0, 2) (2, 0)",
    "[[1.50000000000000], [2.00000000000000]] [[1, 2], [3, 4]]",
    "Matrix([[u]]) Matrix([[Y]])",
    "Matrix([[ls]]) Matrix([[Y]])",
    "[[1, 2], [3, 4]] Matrix([[x]]) Matrix([[Y]]) Matrix([[w]]) Matrix([[Y]])",
    "NotImplementedError",
    "TypeError",
    "NotImplementedError",
    "NotImplementedError",
    "NotImplementedError",
    "NotImplementedError",
    "NotImplementedError",
    "",
  ].join("\n"));
});

test("sympy: a 0-d NumPy array, of any dtype, is no number to Matrix or sympify (SymPy's Array), but is an operand (#5371)", () => {
  const out = py(`
import numpy as np
import sympy
from sympy import Matrix, Integer, Float
from sympy.abc import X
cases = [np.array(3), np.array(-3, dtype=np.int8), np.array(3, dtype=np.uint64), np.array(3.5), np.array(float("nan")), np.array(-0.0),
         np.array(True), np.array(X, dtype=object), np.array(0.1, dtype=np.float32), np.array(1 + 2j)]
for v in cases:
    for f in (lambda: Matrix([v]), lambda: Matrix([[v]]), lambda: Matrix([[1, v]]), lambda: sympy.sympify(v)):
        try:
            print(type(f()[0]).__name__)
        except NotImplementedError:
            print("NotImplementedError", end=" ")
    print()
for f in (lambda: sympy.sympify(np.array([5])), lambda: sympy.sympify(np.empty(0)), lambda: sympy.sympify(np.array([[1, 2]]))):
    try:
        print(f())
    except NotImplementedError:
        print("NotImplementedError")
# (an operand or a subs value is read as SymPy's strict sympify reads it, the 0-d array as its element; NumPy scalars are numbers)
print(X.subs(X, np.array(3)), Float(0.5).subs(0.5, np.array(3)), X + np.array(3), Matrix([X]).subs(X, np.array(3)))
print(Matrix([np.int64(3), np.float64(3.5)]), Matrix(np.array([3, 4])), sympy.sympify(np.int64(3)), sympy.sympify(np.float64(3.5)))
# (a string subs value of a subnormal Float is still read as sympify reads one, as SymPy 1.14: Codex review of #8554)
z = Float(2.0**-1022) / 3
r = z.subs(z, "3")
print(type(r).__name__, r, z.subs(z, "X + 1"), z.subs({z: "3"}), z.subs([(z, "2/4")]))
`);
  assert.equal(out, [
    ...Array(10).fill("NotImplementedError NotImplementedError NotImplementedError NotImplementedError "),
    "NotImplementedError",
    "NotImplementedError",
    "NotImplementedError",
    "3 3 X + 3 Matrix([[3]])",
    "Matrix([[3], [3.50000000000000]]) Matrix([[3], [4]]) 3 3.50000000000000",
    "Integer 3 X + 1 3 1/2",
    "",
  ].join("\n"));
});

test("sympy: a Matrix in a script named numpy.py: the facade never imports numpy for plain entries", () => {
  // (a check for NumPy arrays among the entries that imported numpy loaded the script itself as numpy)
  const dir = mkdtempSync(join(tmpdir(), "sympy-numpy-name-"));
  try {
    writeFileSync(join(dir, "numpy.py"), 'from sympy import Matrix\nif __name__ == "__main__":\n    print(Matrix([[1, 2], [3, 4]]))\n');
    const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "numpy.py"], { cwd: dir, encoding: "utf8" });
    assert.equal(out, "Matrix([[1, 2], [3, 4]])\n");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("sympy: jacobian's arguments checked as SymPy 1.14's: each a row or a column, an empty one refused", () => {
  const out = py(`
from sympy import Matrix
from sympy.abc import X, Y
print(Matrix([X]).jacobian([X]).shape, Matrix([X*Y, X]).jacobian(Matrix([[X, Y]])).shape, Matrix([[X, Y]]).jacobian((X,)).shape)
for f, a in ((Matrix([X]), []), (Matrix([X]), ()), (Matrix([X]), Matrix([])), (Matrix([X]), Matrix([[X, Y], [X, Y]])),
             (Matrix([]), [X]), (Matrix([[X, Y], [Y, X]]), [X])):
    try:
        f.jacobian(a)
    except TypeError as e:
        print("TypeError", e)
`);
  assert.equal(out, [
    "(1, 1) (2, 2) (2, 1)",
    "TypeError X must be a row or a column matrix",
    "TypeError X must be a row or a column matrix",
    "TypeError X must be a row or a column matrix",
    "TypeError X must be a row or a column matrix",
    "TypeError ``self`` must be a row or a column matrix",
    "TypeError ``self`` must be a row or a column matrix",
    "",
  ].join("\n"));
});

test("sympy: Matrix jacobian, subs with a list of pairs, and a NumPy array of the result", () => {
  const out = py(`
import numpy as np
from sympy import Matrix
from sympy.abc import N, P
F = Matrix([0.8*N*(1 - N/40) - 0.05*N*P, 0.02*N*P - 0.4*P])
J = F.jacobian(Matrix([N, P]))
print(J)
print(J._repr_latex_())
A = np.array(J.subs([(N, 20.0), (P, 8.0)]), dtype=float)
print(A.shape, [round(float(x), 9) for x in A.ravel()])
`);
  assert.equal(out, [
    "Matrix([[-0.04*N - 0.05*P + 0.8, -0.05*N], [0.02*P, 0.02*N - 0.4]])",
    "$\\displaystyle \\left[\\begin{matrix}- 0.04 N - 0.05 P + 0.8 & - 0.05 N\\\\0.02 P & 0.02 N - 0.4\\end{matrix}\\right]$",
    "(2, 2) [-0.4, -1.0, 0.16, 0.0]",
    "",
  ].join("\n"));
});

test("sympy: diff's integer order and subs with a dict", () => {
  const out = py(`
from sympy import diff
from sympy.abc import X, Y
print(diff(X**4, X, 2))
print((3*X*Y).subs({X: 2}))
`);
  assert.equal(out, "12*X**2\n6*Y\n");
});

test("sympy: solve of irrational roots raises NotImplementedError; a symbolic matrix is no float array", () => {
  const out = py(`
import numpy as np
from sympy import solve, Matrix
from sympy.abc import X
try:
    solve(X**2 - 2, X)
    print("no error")
except NotImplementedError as e:
    print("NotImplementedError", str(e).split(" (")[0])
try:
    np.array(Matrix([X, 1]), dtype=float)
    print("no error")
except TypeError:
    print("TypeError")
`);
  assert.equal(out, "NotImplementedError sympy.solve of X**2 - 2, whose roots are not all rational\nTypeError\n");
});

test("sympy: round's digits argument and constants, Integer's round, and diff's orders checked as SymPy 1.14", () => {
  const out = py(`
from sympy import Integer, Float, diff
from sympy.abc import X, Y
third, root = Integer(1)/3, (Integer(1)/2)**(Integer(1)/2)
print(round(third, Integer(2)), round(Integer(17)), type(round(Integer(17))).__name__, round(Integer(17), -1), round(Integer(3)/2, 0), round(Integer(51)/2, -1))
print(round(root, 4), round(root*10), round((Integer(3)/7)**(Integer(1)/3), 6), round(root/10**6, 9))
print(diff(3, (X, 2**32)), diff(X**4, (X, 2**32)), diff(X**4, Y, (X, 10**9)), diff(X**4, X, 0), diff(3, (X, 0)), diff(Float(3.5), (X, 0)))
print(diff(Float(0.0), (X, 0)), diff(X, (X, 0)) is X, diff(X**4, (X, Integer(2))), diff(X**4*Y, X, Y, (X, 2)), diff(True, X))
r2 = Integer(2)**(Integer(1)/2)
print(round((r2 - Integer(141421356)/10**8)*10**8, 8), round((r2 - Integer(1414213562373095)/10**15)*10**15, 4), diff(X**2, (X + 1, 0)), diff(X**2, X, (X + 1, 0)))
print(round((1 + r2)**(-10**6)), round((1 + r2)**1000 / 10**383, 2))
for f in (lambda: round(third, True), lambda: round(third, 2.0), lambda: diff(X**4, (X, 2), 0), lambda: diff(X**4*Y, X, 2, 2),
          lambda: diff(X**4, 2), lambda: diff(X**4, (X, -1)), lambda: diff(X**4, X, -1), lambda: diff(X**4, (X, True)),
          lambda: diff(X, X, Y + 1), lambda: diff(3, X + 1)):
    try:
        f()
    except (ValueError, TypeError) as e:
        print(type(e).__name__, str(e).strip())
for f in (lambda: round(Integer(1)/10**325, 325), lambda: diff(X**4, (X, 2.0)), lambda: round(root/10**325, 325)):
    try:
        f()
    except NotImplementedError as e:
        # (SymPy: 1.e-325, which a float can't hold, an unevaluated Derivative, and 1.e-325 again)
        print(str(e).split(" is not part")[0].split(" digits ")[-1])
`);
  assert.equal(out, [
    "0.33 17 Integer 20 2.00000000000000 30.0000000000000",
    "0.7071 7 0.753947 7.07e-7",
    "0 0 0 X**4 3 3.50000000000000",
    "0.0 True 12*X**2 24*X 0",
    "0.23730950 0.0488 X**2 2*X",
    "0 0.60",
    "ValueError True is not an integer",
    "ValueError 2.0 is not an integer",
    "TypeError tuple (X, 2) followed by number 0",
    "TypeError tuple (X, 2) followed by number 2",
    "ValueError First variable cannot be a number: 2",
    "ValueError order of differentiation must be nonnegative",
    "ValueError order of differentiation must be nonnegative",
    "TypeError BooleanAtom not allowed in this context.",
    "ValueError Can't calculate derivative wrt Y + 1.",
    "ValueError Can't calculate derivative wrt X + 1.",
    "(a number beyond a float's range)",
    "a derivative of order 2.0 (SymPy's unevaluated Derivative)",
    "(a number beyond a float's range)",
    "",
  ].join("\n"));
});

test("sympy: what SymPy computes but this sympy can't is refused, never a different answer (Codex review)", () => {
  // (SymPy gives 16777216.0 for the float32 case, computing at its precision; exact int64 entries beyond 2**53
  // aren't in Sagebrush's NumPy; a dict whose sums of one size SymPy orders by a sort key that isn't here, giving
  // different results in different orders; a symbolic exponent with the same base)
  const out = py(`
import numpy as np
from sympy import Matrix, Float
from sympy.abc import X, Y, Z
for f in [lambda: float((X + 1).subs(X, np.float32(2**24))),
          lambda: X + np.float32(1.5),
          lambda: Float(2.5) * np.float32(1.5),
          lambda: np.array(Matrix([2**54 + 1]), dtype=np.int64),
          lambda: (X + Y + Z).subs({X + Y: 1, Y + Z: 2}),
          lambda: (X**(2*Y)).subs(X**Y, Z)]:
    try:
        print("no error", f())
    except NotImplementedError as e:
        print("NotImplementedError", str(e).split(" is not")[0])
print((X + Y + Z).subs([(X + Y, 1), (Y + Z, 2)]), float((X + 1).subs(X, np.float64(2**24))))
`);
  assert.equal(out, [
    "NotImplementedError a NumPy float32",
    "NotImplementedError a NumPy float32",
    "NotImplementedError a NumPy float32",
    "NotImplementedError int64 values beyond 2**53 are not supported yet",
    "NotImplementedError subs with a dict whose keys of the same size give different results in different orders (SymPy orders them by its sort key; pass a list of pairs)",
    "NotImplementedError subs of X**Y in X**(2*Y) (a symbolic exponent)",
    "Z + 1 16777217.0",
    "",
  ].join("\n"));
});

test("sympy: subs that divides by zero on the way (a pole: SymPy's zoo or nan) is refused by name, not the engine's division error", () => {
  const out = py(`
from sympy import Matrix, Rational
from sympy.abc import X, Y
print((X/Y).subs(X, 0), (1/X).subs(X, 1), (X/(X - 1)).subs(X, 2))
for f in (lambda: (1/X).subs(X, 0), lambda: (1/X + Y).subs(X, 0), lambda: (X**-2).subs({X: 0}), lambda: (Y/X).subs([(X, 0), (Y, 0)]),
          lambda: (X**Rational(-1, 2)).subs(X, 0), lambda: (1/X).subs(X, 0.0), lambda: Matrix([1/X, X]).subs(X, 0),
          lambda: (1/(X*Y)).subs(X*Y, 0), lambda: (1/(X*Y)).subs({X*Y: 0}), lambda: (1/(1/X + 1)).subs(X, 0)):
    try:
        f()
    except NotImplementedError as e:
        print(str(e).split(" is not part")[0])  # (SymPy: zoo, Y + zoo, zoo, nan, zoo, zoo, [[zoo], [0]], zoo, zoo, 0)
print((X**-0.5).subs(X, Rational(1, 10**400)))
`);
  assert.equal(out, [
    "0 1 2",
    "subs that divides by zero on the way (SymPy's zoo or nan at a pole, or a value SymPy reaches another way)",
    "subs that divides by zero on the way (SymPy's zoo or nan at a pole, or a value SymPy reaches another way)",
    "subs that divides by zero on the way (SymPy's zoo or nan at a pole, or a value SymPy reaches another way)",
    "subs that divides by zero on the way (SymPy's zoo or nan at a pole, or a value SymPy reaches another way)",
    "subs that divides by zero on the way (SymPy's zoo or nan at a pole, or a value SymPy reaches another way)",
    "subs that divides by zero on the way (SymPy's zoo or nan at a pole, or a value SymPy reaches another way)",
    "subs that divides by zero on the way (SymPy's zoo or nan at a pole, or a value SymPy reaches another way)",
    "subs that divides by zero on the way (SymPy's zoo or nan at a pole, or a value SymPy reaches another way)",
    "subs that divides by zero on the way (SymPy's zoo or nan at a pole, or a value SymPy reaches another way)",
    "subs that divides by zero on the way (SymPy's zoo or nan at a pole, or a value SymPy reaches another way)",
    "1.00000000000000e+200",
    "",
  ].join("\n"));
});

test("sympy: a product's sum factors in SymPy's order ((X - 1)*(X + 2)), and a lone sum numerator unparenthesized in LaTeX's \\frac, as SymPy 1.14", () => {
  const out = py(`
from sympy import Float
from sympy.abc import X, Y
for e in ((X+2)*(X-1), (X+Y)*(X-Y), 3*(X+2)*(X-1), (X+2)**2*(X-1), (X-1)*X*(Y+1), (2*X+1)*(X-3), (X**2+1)*(X+1), Y*(X+1), (X+2)*(X-1)/3, (2-X)*(X+2)):
    print(e)
for e in ((X + 1)/(Y - 5), 2*(X + 1)/Y, (X + 1)**2/(Y + 1), (X - 1)*(X + 2)/(Y + 3)):
    print(e._repr_latex_())
print(Float(1e-5))
from sympy import Integer, Rational
from sympy.abc import Z
for e in ((X*Y)**0.5*(X + 1), (X + 1)**Y*(Z + 1), (X**Y + 1)*(Y + 2), (X + 1)*Integer(2)**Rational(1, 3), Z*X**Y, (X + 1)**(Y + 1)*(X + 2)):
    print(e)
f = Y
for _ in range(8):
    f = (1 + f)/X
print(f, f._repr_latex_())
print(X + Integer(2)**Rational(1, 2), (X + Integer(2)**Rational(1, 2))._repr_latex_())
str(Z*(X + 0.5000000000000001*Y + 1))
e = (X + 0.5*Y + 1)*(X + Rational(10000000000000001, 20000000000000000)*Y + 2)
print(e)
# (SymPy prints the sum X**Y + Y; the facade's term order is the printer's, unchanged here, and the factors stay in
# SymPy's order)
print((X**Y + Y)*(Y - 1), ((Y - 1)/(Y + X**Y))._repr_latex_())
print((X + 1)*(X + Integer(2)**Rational(1, 2)), 1/((X + 1)*(X + Integer(2)**Rational(1, 2))))
g = 0.5*Y
for _ in range(8):
    g = (1 + g)/X
print(g)
`);
  assert.equal(out, [
    "(X - 1)*(X + 2)",
    "(X - Y)*(X + Y)",
    "(X - 1)*(3*X + 6)",
    "(X - 1)*(X + 2)**2",
    "X*(X - 1)*(Y + 1)",
    "(X - 3)*(2*X + 1)",
    "(X + 1)*(X**2 + 1)",
    "Y*(X + 1)",
    "(X - 1)*(X + 2)/3",
    "(2 - X)*(X + 2)",
    "$\\displaystyle \\frac{X + 1}{Y - 5}$",
    "$\\displaystyle \\frac{2 X + 2}{Y}$",
    "$\\displaystyle \\frac{\\left(X + 1\\right)^{2}}{Y + 1}$",
    "$\\displaystyle \\frac{\\left(X - 1\\right) \\left(X + 2\\right)}{Y + 3}$",
    "1.00000000000000e-5",
    "(X*Y)**0.5*(X + 1)",
    "(X + 1)**Y*(Z + 1)",
    "(X**Y + 1)*(Y + 2)",
    "2**(1/3)*(X + 1)",
    "X**Y*Z",
    "(X + 1)**(Y + 1)*(X + 2)",
    "(1 + (1 + (1 + (1 + (1 + (1 + (1 + (Y + 1)/X)/X)/X)/X)/X)/X)/X)/X $\\displaystyle \\frac{1 + \\frac{1 + \\frac{1 + \\frac{1 + \\frac{1 + \\frac{1 + \\frac{1 + \\frac{Y + 1}{X}}{X}}{X}}{X}}{X}}{X}}{X}}{X}$",
    "X + sqrt(2) $\\displaystyle X + \\sqrt{2}$",
    "(X + 0.5*Y + 1)*(X + 10000000000000001*Y/20000000000000000 + 2)",
    "(X**Y + Y)*(Y - 1) $\\displaystyle \\frac{Y - 1}{X^{Y} + Y}$",
    "(X + 1)*(X + sqrt(2)) 1/((X + 1)*(X + sqrt(2)))",
    "(1 + (1 + (1 + (1 + (1 + (1 + (1 + (0.5*Y + 1)/X)/X)/X)/X)/X)/X)/X)/X",
    "",
  ].join("\n"));
});

test("sympy: a complex result (SymPy's I) is refused by name, wherever it appears, never left to fail when printed", () => {
  const out = py(`
from sympy import Rational, Integer
from sympy.abc import X, Y
from sympy import Float
print((X**Rational(1, 3)).subs(X, -8), (X**1.5).subs(X, 4), Integer(2)**Rational(1, 2), (X**0.5 + Y).subs(X, 4), (X**2).subs(X, -4))
real = lambda c: (X**Rational(1, 2) - Y**Rational(1, 2) + c).subs([(X, -4), (Y, -4)])
print(real(0.5), (X**0.5).subs(X, float("nan")), (Y + X**0.5 - X**0.5).subs(X, -4), Integer(4)**0.5, real(1.0) == 1, real(0.5) + 1)
for f in (lambda: real(1e-200)**2, lambda: real(1e200)*1e200, lambda: round(real(2.675), 2)):
    try:
        f()
    except NotImplementedError:
        print("NotImplementedError")  # (SymPy: 1.00000000000000e-400, 1.00000000000000e+400, 2.68; refused as before)
for f in (lambda: (X**0.5).subs(X, -4), lambda: (X**Rational(1, 2)).subs(X, -4), lambda: (X**1.5).subs(X, -1), lambda: (X**0.5 + Y).subs(X, -4),
          lambda: (Y*X**Rational(1, 2)).subs(X, -4), lambda: Integer(-4)**0.5, lambda: Float(-4)**0.5, lambda: (-4)**Float(0.5)):
    try:
        f()
    except NotImplementedError as e:
        print(str(e).split(" (in")[0])  # (SymPy: 2.0*I, 2*I, -1.0*I, Y + 2.0*I, 2*I*Y, 2.0*I, 2.0*I, 2.0*I)
`);
  assert.equal(out, [
    "2*(-1)**(1/3) 8.00000000000000 sqrt(2) Y + 2.0 16",
    "0.500000000000000 nan Y 2.00000000000000 False 1.50000000000000",
    "NotImplementedError",
    "NotImplementedError",
    "NotImplementedError",
    "a complex number",
    "a complex number",
    "a complex number",
    "a complex number",
    "a complex number",
    "a complex number",
    "a complex number",
    "a complex number",
    "",
  ].join("\n"));
});

test("sympy facade: a dict's tied orders and Matrix index lists are bounded before any work (SEC review of b97f93e5)", () => {
  // (ten sums of one size would be 10! orders, refused before any is built; a 1 x 1 matrix indexed by two
  // 5000-entry lists would be 25 million entries, refused before they are built)
  const out = py(`
from sympy import Matrix, Symbol
xs = [Symbol("a%d" % i) for i in range(10)]
try:
    print("no error", sum(xs).subs({xs[i] + xs[(i + 1) % 10]: i for i in range(10)}))
except NotImplementedError as e:
    print("NotImplementedError", str(e).split(" (pass")[0])
try:
    print("no error", Matrix([[1]])[[0] * 5000, [0] * 5000].shape)
except MemoryError as e:
    print("MemoryError", e)
print(Matrix([[1, 2], [3, 4]])[[1, 1, 0], [0, 0]])
`);
  assert.equal(out, [
    "NotImplementedError subs with a dict of 10 expressions of the same size",
    "MemoryError Matrix indexing would build 5000 x 5000 entries from a 1 x 1 matrix",
    "Matrix([[3, 3], [3, 3], [1, 1]])",
    "",
  ].join("\n"));
});

test("sympy: exact negative integer powers, round of an exact number, diff of a constant and diff's (symbol, order) pairs, and Float's exponent form, as SymPy 1.14", () => {
  const out = py(`
from sympy import Integer, Float, diff
from sympy.abc import X, Y
for v in [1e-4, 1e-5, 9.99e-5, 1.5e-5, 1e15, 1e14, 123456789012345.0, 1e16, 0.0001234]:
    print(Float(v), X + Float(v))
print(Integer(3)**-2, Integer(2)**-1, (-2)**Integer(-3), 2**Integer(-2), (X + 1).subs(X, 2)**-2)
print(round((X/3).subs(X, 1), 4), round((7*X/2).subs(X, 1)), round((5*X/2).subs(X, 1)), round((-X/3).subs(X, 1), 2))
print(diff(3), diff(3, X), diff(X**4, (X, 2)), diff(X**4, X, X), diff(X**4, (X, 0)), diff(X*Y, (X, 1), (Y, 1)))
t, f, h = (X/3).subs(X, 1), (5*X/2).subs(X, 1), (X/2).subs(X, 1)
print(round(t, 0), round(t, -1), round(f, 0), round(f, -1), round(-f, 0), round((X*1234/10**8).subs(X, 1), 6), round(t/10**5, 8))
print(round((X*996/10**5).subs(X, 1), 3), round((X*9996/10**10).subs(X, 1), 7), round((X*6/10**3).subs(X, 1), 2), round(f*1000, -2))
for b in (True, False):
    try:
        diff(b)
    except ValueError as e:
        print("ValueError", str(e).split()[-1], diff(b, X))
print(round((h + X/10**12).subs(X, 1)), round((h - X/10**12).subs(X, 1)), round((575*X/1000 - X/10**11).subs(X, 1), 2))
for r, n in (((h + X/10**16).subs(X, 1), None), ((h + X/10**20).subs(X, 1), None), ((h - X/10**18).subs(X, 1), None),
             ((575*X/1000 + X/10**17).subs(X, 1), 2), ((X*(10**15 + 1)/2).subs(X, 1), None), ((X/3).subs(X, 10**15), 2)):
    try:
        print(round(r, n))
    except NotImplementedError as e:
        # (SymPy: 0, 0, 0, 0.58, 500000000000000 and 333333333333333.33, by its 16 significant digits)
        print(str(e).split(", which")[0])
`);
  assert.equal(out, [
    "0.000100000000000000 X + 0.0001",
    "1.00000000000000e-5 X + 1.0e-5",
    "9.99000000000000e-5 X + 9.99e-5",
    "1.50000000000000e-5 X + 1.5e-5",
    "1.00000000000000e+15 X + 1.0e+15",
    "100000000000000. X + 100000000000000.0",
    "123456789012345. X + 123456789012345.0",
    "1.00000000000000e+16 X + 1.0e+16",
    "0.000123400000000000 X + 0.0001234",
    "1/9 1/2 -1/8 1/4 1/9",
    "0.3333 4 2 -0.33",
    "0 0 12*X**2 12*X**2 X**4 1",
    "0.0 0.0 2.00000000000000 0.0 -2.00000000000000 1.2e-5 3.33e-6",
    "0.01 1.e-6 0.01 2500",
    "ValueError True 0",
    "ValueError False 0",
    "1 0 0.57",
    "round of 5000000000000001/10000000000000000 to 0 digits",
    "round of 50000000000000000001/100000000000000000000 to 0 digits",
    "round of 499999999999999999/1000000000000000000 to 0 digits",
    "round of 57500000000000001/100000000000000000 to 2 digits",
    "round of 1000000000000001/2 to 0 digits",
    "round of 1000000000000000/3 to 2 digits",
    "",
  ].join("\n"));
});

test("sympy: symbols() with commas, spaces, ranges and seq, and exact Rational numbers, as SymPy 1.14", () => {
  const out = py(`
from sympy import symbols, Rational
print(symbols("x"), symbols("x,"), symbols("x y"), symbols("x, y,z"), symbols(["x", "y"]))
print(symbols("b a b"), symbols("x:3"), symbols("x1:4"), symbols("a:d"), symbols("alpha beta"), symbols("x", seq=True))
print(symbols("x:0"), symbols("x3:3"), symbols("d:a"), symbols("x:0 y"), symbols("y x:0"), symbols("x:1"), symbols("a:a"), symbols("x:0,"))
print(symbols("x:0, y"), symbols("y, x:0"), symbols("x,", seq=False), symbols("x:3", seq=False), symbols("z:B"), symbols("A:z"), symbols("x(1:3)y"), symbols("u:2, v:0"))
print(symbols("x:1", seq=False), symbols("a:a", seq=False), symbols("x:0", seq=False), symbols("x:0, y", seq=False), symbols("y", seq=True), symbols("x(1:2)y", seq=False))
b1, a, b2 = symbols("b a b")
print(b1 == b2, b1 == a)
print(type(symbols({"x"})).__name__, symbols({"x"}), symbols(frozenset(["y"])), symbols(("x", "y")), symbols({"x:2"}))
for bad in ("", "x,,y", ",x", "x:"):
    try:
        symbols(bad)
    except ValueError as e:
        print("ValueError", e)
print(Rational(1, 10), Rational(3), Rational(6, 4), Rational(1, -3), Rational(-2, 4), Rational(0.5, 2))
print(Rational(0.1), Rational("0.1"), Rational("1/3"), Rational(1.5), Rational(2**64, 3))
print(Rational(1, 10) + Rational(1, 5), Rational(1, 3)*3, type(Rational(4, 2)).__name__)
from fractions import Fraction
print(Rational(Fraction(2, 3)), Rational(Rational(1, 2), Rational(3, 5)), Rational(Rational(5, 3), 2), Rational(1, Rational(6, 5)), Rational(Fraction(1, 2), Fraction(3, 5)))
t = symbols("t")
print((t + Rational(1, 2))**2, Rational(1, 3)*t)
print(Rational(2, None), Rational("1/3", None), Rational(0.5, q=None), type(Rational(2, None)).__name__)
print(Rational("3/-4"), Rational("0.1/0.2"), Rational(2, "0.1/0.2"), Rational("-3/-4"), Rational("1 / 3"), Rational("0.5/-0.25"), Rational("1.5e-1/3"), Rational("1/2", "1/3"))
try:
    Rational("1/2/3")
except TypeError:
    print("TypeError")
class Text(str):
    def split(self, *args):
        return ["2", "3"]
    def __contains__(self, x):
        raise RuntimeError
print(Rational(Text("3/4")), Rational(Text("0.5")), Rational("1 / - 2"), Rational("0. 1/0.2"), Rational(2, "2 / + 4"), Rational("- 0.5"), Rational("1 2"))
class RoundedDecimal(str):
    def as_integer_ratio(self):
        return (1, 3)
    def replace(self, old, new):
        text = super().replace(old, new)
        return self if text == self else text
x = RoundedDecimal("0.333")
print(Rational(x), Rational(x, 2), Rational(2, x))
`);
  assert.equal(out, [
    "x (x,) (x, y) (x, y, z) [x, y]",
    "(b, a, b) (x0, x1, x2) (x1, x2, x3) (a, b, c, d) (alpha, beta) (x,)",
    "() () () y y (x0,) (a,) ()",
    "y y x (x0, x1, x2) (z, A, B) () (x1y, x2y) (u0, u1)",
    "(x0,) (a,) () y (y,) (x1y,)",
    "True False",
    "set {x} frozenset({y}) (x, y) {(x0, x1)}",
    "ValueError no symbols given",
    "ValueError missing symbol between commas",
    "ValueError missing symbol between commas",
    "ValueError missing end range",
    "1/10 3 3/2 -1/3 -1/2 1/4",
    "3602879701896397/36028797018963968 1/10 1/3 3/2 18446744073709551616/3",
    "3/10 1 Integer",
    "2/3 5/6 5/6 5/6 5/6",
    "(t + 1/2)**2 t/3",
    "2 1/3 1/2 Integer",
    "-3/4 1/2 4 3/4 1/3 -2 1/20 3/2",
    "TypeError",
    "3/4 1/2 -1/2 1/2 4 -1/2 12",
    "1/3 1/6 6",
    "",
  ].join("\n"));
});

test("sympy: Rational is a class with p, q, numerator and denominator, and an Integer or an exact quotient is an instance of it, as SymPy 1.14 (#5172)", () => {
  const out = py(`
from sympy import Rational, Integer, Float, Expr, sympify, diff
from sympy.abc import X
for r in (Rational(2), Rational(2, 3), Rational(-4, 6), Rational(6, -4), Rational(0), Rational("1/3"), Rational(0.5), Integer(-7),
          Rational(1, 2) + 1, Integer(1) / 3, sympify("3/4"), Rational(1, 2)*2, (X/2).subs(X, 3), diff(X**2/3, X).subs(X, 1)):
    print(r, isinstance(r, Rational), isinstance(r, Integer), isinstance(r, Expr) or isinstance(r, Integer), r.p, r.q, r.numerator, r.denominator, type(r.p) is int and type(r.q) is int)
print(isinstance(X, Rational), isinstance(X + 1, Rational), isinstance(X**-1, Rational), isinstance(Float(1.5), Rational), isinstance(1.5, Rational), isinstance(2, Rational), isinstance(True, Rational))
print(issubclass(Integer, Rational), issubclass(Rational, Expr), issubclass(int, Rational), Rational.__name__, type(Rational(2, 3)).__name__)
print(Rational(3, 4) == Rational(6, 8), hash(Rational(3, 4)) == hash(Rational(6, 8)), Rational(5, 2).p * 2, Rational(2, 3) * 3, -Rational(1, 2), Rational(1, 2)**2, float(Rational(1, 4)))
`);
  assert.equal(out, [
    "2 True True True 2 1 2 1 True",
    "2/3 True False True 2 3 2 3 True",
    "-2/3 True False True -2 3 -2 3 True",
    "-3/2 True False True -3 2 -3 2 True",
    "0 True True True 0 1 0 1 True",
    "1/3 True False True 1 3 1 3 True",
    "1/2 True False True 1 2 1 2 True",
    "-7 True True True -7 1 -7 1 True",
    "3/2 True False True 3 2 3 2 True",
    "1/3 True False True 1 3 1 3 True",
    "3/4 True False True 3 4 3 4 True",
    "1 True True True 1 1 1 1 True",
    "3/2 True False True 3 2 3 2 True",
    "2/3 True False True 2 3 2 3 True",
    "False False False False False False False",
    "True True False Rational Rational",
    "True True 10 2 -1/2 1/4 0.25",
    "",
  ].join("\n"));
});

test("sympy: a Rational copies and pickles, a subclass of Rational (with abc.ABC too) makes its own instances, as SymPy 1.14 (#5172)", () => {
  const out = py(`
import copy, pickle
from abc import ABC
from sympy import Rational, Integer
for r in (Rational(2, 3), Integer(2) / 3, Rational(-5, 7)):
    print(copy.copy(r), copy.deepcopy(r), [pickle.loads(pickle.dumps(r, protocol=k)) for k in range(2, 6)], type(copy.copy(r)).__name__, copy.deepcopy(r) == r, pickle.loads(pickle.dumps(r)).p)
class R(Rational):
    pass
x = R(2, 3)
print(isinstance(x, R), type(x).__name__, isinstance(x, Rational), x, x.p, x.q, type(R(4, 2)).__name__, R(4, 2), isinstance(Integer(2), R), issubclass(Integer, R), issubclass(R, Rational))
y = copy.deepcopy(x); z = pickle.loads(pickle.dumps(x))
print(type(y).__name__, y, type(z).__name__, z, type(x + 1).__name__)
class S(Rational, ABC):
    pass
s = S(2, 3)
print(isinstance(s, S), type(s).__name__, s, isinstance(s, Rational), isinstance(Integer(2), Rational), issubclass(Integer, Rational), issubclass(int, Rational), isinstance(2, Rational), isinstance(True, Rational))
`);
  assert.equal(out, [
    "2/3 2/3 [2/3, 2/3, 2/3, 2/3] Rational True 2",
    "2/3 2/3 [2/3, 2/3, 2/3, 2/3] Rational True 2",
    "-5/7 -5/7 [-5/7, -5/7, -5/7, -5/7] Rational True -5",
    "True R True 2/3 2 3 Integer 2 False False True",
    "R 2/3 R 2/3 Rational",
    "True S 2/3 True True True False False False",
    "",
  ].join("\n"));
});

test("sympy: copying or pickling a Rational subclass keeps its state and __getnewargs__, and pickle protocols 0 and 1 are refused, as SymPy 1.14 (#5172)", () => {
  const out = py(`
import copy, pickle
from sympy import Rational

def trip(x):
    return [copy.copy(x), copy.deepcopy(x)] + [pickle.loads(pickle.dumps(x, protocol=k)) for k in (2, 3, 4, 5)]

class Labeled(Rational):
    def __getstate__(self):
        return {"label": self.label}
    def __setstate__(self, state):
        self.label = state["label"]
x = Labeled(2, 3); x.label = "units"
print([(type(y).__name__, y, getattr(y, "label", None)) for y in trip(x)])
class Plain(Rational):
    pass
y = Plain(2, 3); y.tag = 7
print([(type(z).__name__, z, getattr(z, "tag", None)) for z in trip(y)])
class NewArgs(Rational):
    def __new__(cls, p, q, unit="m"):
        o = Rational.__new__(cls, p, q)
        o.unit = unit
        return o
    def __getnewargs__(self):
        return (self.p, self.q, self.unit)
print([(type(z).__name__, z, getattr(z, "unit", None)) for z in trip(NewArgs(2, 3, "kg"))])
class Red(Rational):
    def __reduce__(self):
        return (Rational, (1, 7))
class Sl(Rational):
    __slots__ = ("u",)
print([(type(z).__name__, z) for z in trip(Red(2, 3)) + trip(Sl(-2, 3))])
r = Rational(4, 9)
l = pickle.loads(pickle.dumps([r, r, {"k": r}], 5))
print(l, l[0] is l[1], l[0] is l[2]["k"], Rational(2, 3).__getstate__())
for k in (0, 1):
    try:
        print(k, pickle.loads(pickle.dumps(Rational(2, 3), protocol=k)))
    except Exception as e:
        print(k, type(e).__name__)
`);
  assert.equal(out, [
    "[('Labeled', 2/3, 'units'), ('Labeled', 2/3, 'units'), ('Labeled', 2/3, 'units'), ('Labeled', 2/3, 'units'), ('Labeled', 2/3, 'units'), ('Labeled', 2/3, 'units')]",
    "[('Plain', 2/3, 7), ('Plain', 2/3, 7), ('Plain', 2/3, 7), ('Plain', 2/3, 7), ('Plain', 2/3, 7), ('Plain', 2/3, 7)]",
    "[('NewArgs', 2/3, 'kg'), ('NewArgs', 2/3, 'kg'), ('NewArgs', 2/3, 'kg'), ('NewArgs', 2/3, 'kg'), ('NewArgs', 2/3, 'kg'), ('NewArgs', 2/3, 'kg')]",
    "[('Rational', 1/7), ('Rational', 1/7), ('Rational', 1/7), ('Rational', 1/7), ('Rational', 1/7), ('Rational', 1/7), ('Sl', -2/3), ('Sl', -2/3), ('Sl', -2/3), ('Sl', -2/3), ('Sl', -2/3), ('Sl', -2/3)]",
    "[4/9, 4/9, {'k': 4/9}] True True None",
    "0 NotImplementedError",
    "1 NotImplementedError",
    "",
  ].join("\n"));
});

test("sympy: symbols() with escaped literal separators names Symbols that are not Python identifiers, as SymPy 1.14 (#5167)", () => {
  const out = py(String.raw`
from sympy import symbols, Symbol, diff
x = symbols(r"x\:3")
print(x, x.name, symbols(r"x\,y").name, symbols(r"a\ b").name, symbols(r"x\:3, y"), Symbol("for"))
print(x == Symbol("x:3"), diff(x**2, x), (x**2).subs(x, 3), (x + 1).free_symbols == {x})
try:
    Symbol(3)
except TypeError as e:
    print("TypeError", e)
u, v = symbols("u v")
w = symbols(r"u\ +\ v")
print(w, w == u + v, len({w: 0, u + v: 1}), Symbol("1") == 1, 1 == Symbol("1"), u + v == v + u)
print(symbols(r"-\ name") + Symbol("A"), -u - 2*v - 1)
for bad in ("", "a\x1fb", "\ud800"):
    try:
        Symbol(bad)
    except NotImplementedError as e:
        print("NotImplementedError", str(e).split(" is not part")[0])
for n in ("a\u200db", "a\u200cb", "\u0915\u094d\u200d\u0937"):
    z = Symbol(n)
    print(z.name == n, diff(z**2, z) == 2*z, (z + 1).subs(z, 4))
`);
  assert.equal(out, [
    "x:3 x:3 x,y a b (x:3, y) for",
    "True 2*x:3 9 True",
    "TypeError name should be a string, not <class 'int'>",
    "u + v False 2 False False True",
    "- name + A -u - 2*v - 1",
    "NotImplementedError Symbol(''): an empty name, or one with a control character or a lone surrogate,",
    "NotImplementedError Symbol('a\\x1fb'): an empty name, or one with a control character or a lone surrogate,",
    "NotImplementedError Symbol('\\ud800'): an empty name, or one with a control character or a lone surrogate,",
    "True True 5",
    "True True 5",
    "True True 5",
    "",
  ].join("\n"));
});

test("sympy: sympify of a string (numbers, symbols, + - * / ** ^, parentheses; rational=True) and comparisons of numbers, as SymPy 1.14", () => {
  const out = py(`
from sympy import sympify, Rational, Float, Integer, Symbol, diff
print(sympify("1/10"), sympify("1e-3"), sympify("1e-3", rational=True), sympify("0.5", rational=True), sympify(" 2 "))
print(sympify("x**2 - 4"), sympify("2*x + 3*y"), sympify("(x+1)/3"), sympify("x^2"), sympify("-x + 2.5"))
print(sympify("-x**2"), sympify("2**3**2"), sympify("x/2/3"), sympify("2*-x"), sympify("(x+1)**-1"), sympify(".5"), sympify("3e2"))
for bad in ("import os", "x y", "2**", ""):
    try:
        sympify(bad)
    except ValueError as e:
        print(type(e).__name__)
print(Rational(13, 32) < 0, Rational(13, 32) > 0, Rational(1, 3) <= Rational(1, 3), Float(0.5) < Rational(1, 2), Rational(1, 2) >= 0.5, 2 > Rational(1, 3))
q = Symbol("q")
r = (q/3 + 1).subs(q, Rational(1, 2))
print(r, r < r + Rational(1, 10**20), sympify("1/10") < sympify("0.2"))
X = Symbol("X")
s = diff((Integer(1)/4)*X*(1 - X/20)*(X/2 - 1), X).subs(X, 3)
print(s, s < 0)
print(sympify("3**-1"), sympify("2**-2"), sympify("(-2)**-3"), sympify("3**-1") < Rational(1, 3), sympify("2**-2") == Rational(1, 4), sympify("x**-2"))
print(Rational(1, 10) < Float(0.1), Float(0.1) > Rational(1, 10), Rational(1, 10) > Float(0.1), Float(0.1) < Rational(1, 10), Rational(1, 10) == Float(0.1))
print(Rational(1, 10) < 0.1, 0.1 > Rational(1, 10), 0.1 < Rational(1, 10), sympify("0.1", rational=True) < sympify("0.1"))
m = sympify("0.3 / (5**-1) - 1.5")
print(m, m < 0, float(Float(0.3) / Rational(1, 5)).hex(), float(0.3 / Rational(1, 5)).hex(), float(Rational(1, 5) / Float(0.3)).hex())
print(sympify("alpha + theta*mu"), sympify("x1 + delta"), sympify(" True"), sympify("False"), sympify("None"))
print(Float(2.0**1000) / Rational(2**1026, 3), Float(2.0**-1022) / Rational(1, 2**1076), Float(2.0**-1022) / Rational(3, 2**1075))
print(float(Float(2.0**-1000) / Rational(2**60, 1)).hex(), float(Float(2.0**-1022) / 2).hex())
w = Float(31 * 2.0**-1022) / Rational(31 * 2**52 + 41, 2**52)
v = Float(5 * 2.0**-1022) / Rational(5 * 2**52 + 11, 2**52)
print(float(w).hex(), w, w < Rational(2**52 - 1, 2**1074), float(v).hex(), -v, 0.0 < v)
t = Float(2.0**-1022) / Rational(3 * 2**54, 5)
print(v + 1, v - v, v == v, bool(t), t > 0, Rational(t) == 0, Float(t), float(2 * v).hex(), float(v / 3).hex(), float(7 / Float(3.0)).hex())
import math
z = Float(2.0**-1022) / 3
print(round(z), math.trunc(z), math.floor(z), math.ceil(z), math.floor(-z), math.ceil(-z), divmod(z, 1), z % 1, z // 1, -z % 1, -z // 1, divmod(-z, 1))
b = Float(2.0**-1022) / 15
d = divmod(-z, Float(2.0**-1030))
print(z // b, z % b, divmod(z, b), d[0], float(d[1]).hex(), round(z, 2), z % Rational(1, 3 * 2**1022), divmod(z, Float(2.0**-1022) / 10**15))
from sympy import Symbol, Integer, diff, Matrix
t, mm, xs = 2.0**-1022, 2.0**-1074, Symbol("xs")
print(0 // z, float(Float(t/4) % z).hex(), divmod(Float(t/4), z)[0], float(divmod(Float(t/4), z)[1]).hex(), z < float("inf"), z > -float("inf"), z + float("inf"))
print(diff(z, xs), z.subs(z, 2), Rational(Float(t) * (1 - 2.0**-53)) < Rational(t), Rational(1, 2**1030) / Float(2), Float(t) * Rational(1, 3), Float(mm) + Rational(1, 3*2**1074))
print(2**1024 / Float(2.0**1023), Float(2.0**1023) / 2**1024, z % 0, Float(Float(mm)/3, 15), bool(Float(Float(mm)/3, 15)), float(1.5 / Rational(7, 3)).hex(), float(Integer(7) / Float(3.0)).hex())
ainf, xs2 = Float(float("inf")), Symbol("xs2")
dz = divmod(Rational(1, 5*2**1022), Float(t)/5)
print(z.subs([(z, xs2), (xs2, 2)]), Float(0.4) % 0, ainf % z, divmod(ainf, z), Integer(2**1024) % Float(3), Integer(2**1024) // Float(2.0**1023), dz[0], dz[1], ainf // z)
print(z.subs({z: xs, xs: 2}), z.subs({xs: 2, z: xs}), z.subs([(z, xs), (z, xs2)]), z.subs({z: 1.5, 1.5: ainf}), Integer(2**1023 + 1) // Float(-2.0**1023), Integer(3 * 2**1022 + 1) // Float(-2.0**1023), Float(z, "15") * Float(2.0**1023), Float(z, 15.5) == z)
for f in (lambda: Float(2.0**1000) / Rational(1, 3 * 2**30), lambda: v**2, lambda: divmod(z, 0), lambda: Integer(2) * Float(1.7e308), lambda: z % Float(0), lambda: Float(0.5) % 0, lambda: Float(z, 1), lambda: Float(z, "16"), lambda: Float(z, ""), lambda: Float(z, "x")):
    try:
        f()
    except (NotImplementedError, ZeroDivisionError, ValueError) as e:
        print(type(e).__name__)  # (SymPy: 3.45157081893565e+310, 4.95095367581212e-616, ZeroDivisionError, 3.4e+308, ZeroDivisionError, ZeroDivisionError, 0.664062500000000, 7.416912861690671e-309, ValueError, ValueError)
`);
  assert.equal(out, [
    "1/10 0.00100000000000000 1/1000 1/2 2",
    "x**2 - 4 2*x + 3*y x/3 + 1/3 x**2 2.5 - x",
    "-x**2 512 x/6 -2*x 1/(x + 1) 0.500000000000000 300.000000000000",
    "SympifyError",
    "SympifyError",
    "SympifyError",
    "SympifyError",
    "False True True False True True",
    "7/6 True True",
    "13/32 False",
    "1/3 1/4 -1/8 False True x**(-2)",
    "True True False False False",
    "True True False True",
    "-2.22044604925031e-16 True 0x1.7ffffffffffffp+0 0x1.8000000000000p+0 0x1.5555555555556p-1",
    "alpha + mu*theta delta + x1 True False None",
    "4.47034835815430e-8 1.80143985094820e+16 3.00239975158033e+15",
    "0x0.0000000004000p-1022 0x0.8000000000000p-1022",
    "0x0.ffffffffffffep-1022 2.22507385850720e-308 True 0x0.ffffffffffffep-1022 -2.22507385850720e-308 True",
    "1.00000000000000 0 True True True False 2.05860685767186e-324 0x1.ffffffffffffbp-1022 0x0.5555555555554p-1022 0x1.2aaaaaaaaaaaap+1",
    "0 0 0 1 -1 0 (0, 7.41691286169067e-309) 7.41691286169067e-309 0 1.00000000000000 -1 (0, 0.0)",
    "5 0.0 (5, 0.0) -86 0x0.00aaaaaaaaaabp-1022 0.0 7.41691286169067e-309 (333333333333333, 6.17582057301558e-324)",
    "0 0x0.4000000000000p-1022 0 0x0.4000000000000p-1022 True True oo",
    "0 2 True 4.34584737989688e-311 7.41691286169067e-309 6.58754194454995e-324",
    "2.00000000000000 0.500000000000000 7.41691286169067e-309 1.64688548613749e-324 True 0x1.4924924924924p-1 0x1.2aaaaaaaaaaaap+1",
    "2 0.400000000000000 nan (nan, nan) 1.00000000000000 2 0 4.45014771701440e-309 oo",
    "xs xs xs 1.50000000000000 -1 -2 0.666666666666667 True",
    "NotImplementedError",
    "NotImplementedError",
    "ZeroDivisionError",
    "NotImplementedError",
    "ZeroDivisionError",
    "ZeroDivisionError",
    "NotImplementedError",
    "NotImplementedError",
    "ValueError",
    "ValueError",
    "",
  ].join("\n"));
});

test("sympy: a decimal sympify can't hold as a float (more than 15 digits, past the range) is refused, and NaN comparisons raise TypeError, as SymPy 1.14's", () => {
  const out = py(`
from sympy import sympify, Rational, Float
print(sympify("0.1"), sympify("12345678901234.5"), sympify("1.5e300"), sympify("0.000000000000000000001"), sympify("0.0"), sympify("1e-5"))
print(Rational(1, 2) < float("inf"), Rational(1, 2) > float("-inf"), Float(1.0) < float("inf"))
for f in (lambda: sympify("1.0000000000000001") > 1, lambda: sympify("1e-400") > 0, lambda: sympify("1e309") != float("inf"), lambda: sympify("1e-310"),
          lambda: sympify("1.000000000000000"), lambda: Rational(1, 2) < float("nan"), lambda: float("nan") > Rational(1, 2), lambda: Float(float("nan")) <= Rational(1, 3)):
    try:
        print(f())
    except NotImplementedError as e:
        # (SymPy: True, True, True, 1.00000000000000e-310 and 1.000000000000000, its Floats keeping these digits)
        print("NotImplementedError", str(e).split(",")[0])
    except TypeError as e:
        print("TypeError", e)
`);
  assert.equal(out, [
    "0.100000000000000 12345678901234.5 1.50000000000000e+300 1.00000000000000e-21 0.0 1.00000000000000e-5",
    "True True True",
    "NotImplementedError sympify of 1.0000000000000001",
    "NotImplementedError sympify of 1e-400",
    "NotImplementedError sympify of 1e309",
    "NotImplementedError sympify of 1e-310",
    "NotImplementedError sympify of 1.000000000000000",
    "TypeError Invalid NaN comparison",
    "TypeError Invalid NaN comparison",
    "TypeError Invalid NaN comparison",
    "",
  ].join("\n"));
});

test("sympy: a comparison with a symbol and sympify of a function call are refused by name", () => {
  const out = py(`
from sympy import sympify, Symbol
for f in (lambda: Symbol("X") < 0, lambda: sympify("sinh(x)"), lambda: sympify("I")**2, lambda: sympify("x + E"),
          lambda: sympify("2*pi"), lambda: sympify("gamma + 1"), lambda: sympify("0**-1"), lambda: sympify("x + True")):
    try:
        f()
    except NotImplementedError as e:
        print(str(e).split(" is not part")[0])
`);
  assert.equal(out, ["a comparison with a symbol (SymPy's Relational)", "sympify of a function call (sinh(...))",
    "sympify of 'I' (a SymPy constant, function or class)", "sympify of 'E' (a SymPy constant, function or class)",
    "sympify of 'pi' (a SymPy constant, function or class)", "sympify of 'gamma' (a SymPy constant, function or class)",
    "sympify of 0 to a negative power (SymPy's zoo)", "sympify of 'True' (a SymPy constant, function or class)", ""].join("\n"));
});

test("sympy: solve of a polynomial in one symbol with rational roots, symbols(..., real=True) and expand, as SymPy 1.14 (#4152)", () => {
  const out = py(`
from sympy import symbols, solve, expand, Rational, Integer, diff
from sympy.abc import x, y, X
for f in [x**2 - 4, (x - 3)*(x + 1)*(x - 2), x**3 - x, 2*x - 1, x**2, (x - 1)**2*(x + 2), 6*x**2 - x - 1, x**5,
          0.5*x - 1, x**2 - 0.09, x**3 - 1.5*x**2, Rational(1, 2)*x - Rational(1, 3), (x - 1)**20*(x + Rational(7, 3))**3]:
    print(solve(f, x))
print(solve(x**2 - 4), solve(Integer(5)), solve(5, x), solve(x - x, x), solve(x**2 - 4, y), solve(x**2 - 4, x, dict=True))
r = solve(x**2 - 4, x)
print(r[0] < 0, [v**2 for v in r])
F = (Integer(1)/4)*X*(1 - X/20)*(X/2 - 1)
print([(e, diff(F, X).subs(X, e) < 0) for e in solve(F, X)])
xr = symbols("x", real=True)
print(xr, symbols("a b", real=True), solve(xr**2 + 1, xr), solve(xr**4 - 1, xr), solve((xr**2 + 1)*(xr**2 + 2)*(xr - 5), xr))
for bad in (lambda: solve(x**2 + 1, x), lambda: solve(xr**3 - 2, xr), lambda: solve(x*y, x), lambda: solve(1/x - 2, x),
            lambda: solve(x**2 - 4, x, set=True), lambda: symbols("p", integer=True), lambda: symbols("p", real=False)):
    try:
        print(bad())
    except NotImplementedError as e:
        print("NotImplementedError", str(e).split(" is not part")[0].split(" (")[0])
for f in [(x + 1)**2, (x + y)**3, x*(x - 1)/2, 1.5*(x + 1)**2, (x - Rational(1, 2))**3, 1/(x + 1)**2, (x + 1)/(x - 1),
          (x + 1)**2.0, F, 1/(x*(x + 1)), (x + 1)/(x*(x - 1)), (x + y)**2/(x*y), x*(1/x + 1)]:
    print(expand(f))
print(expand(3), expand(0.5), ((x + 1)**2).expand())
`);
  assert.equal(out, [
    "[-2, 2]",
    "[-1, 2, 3]",
    "[-1, 0, 1]",
    "[1/2]",
    "[0]",
    "[-2, 1]",
    "[-1/3, 1/2]",
    "[0]",
    "[2.00000000000000]",
    "[-0.300000000000000, 0.300000000000000]",
    "[0.0, 1.50000000000000]",
    "[2/3]",
    "[-7/3, 1]",
    "[-2, 2] [] [] [] [] [{x: -2}, {x: 2}]",
    "True [4, 4]",
    "[(0, True), (2, False), (20, True)]",
    "x (a, b) [] [-1, 1] [5]",
    "NotImplementedError sympy.solve of x**2 + 1, whose roots are not all rational",
    "NotImplementedError sympy.solve of x**3 - 2, whose roots are not all rational",
    "NotImplementedError sympy.solve of x*y, whose coefficients in x are not all numbers",
    "NotImplementedError sympy.solve of -2 + 1/x, which is not a polynomial in x",
    "NotImplementedError sympy.solve with set=True",
    "NotImplementedError symbols(..., integer=True)",
    "NotImplementedError symbols(..., real=False)",
    "x**2 + 2*x + 1",
    "x**3 + 3*x**2*y + 3*x*y**2 + y**3",
    "x**2/2 - x/2",
    "1.5*x**2 + 3.0*x + 1.5",
    "x**3 - 3*x**2/2 + 3*x/4 - 1/8",
    "1/(x**2 + 2*x + 1)",
    "x/(x - 1) + 1/(x - 1)",
    "(x + 1)**2.0",
    "-X**3/160 + 11*X**2/80 - X/4",
    "1/(x**2 + x)",
    "x/(x**2 - x) + 1/(x**2 - x)",
    "x/y + 2 + y/x",
    "x + 1",
    "3 0.500000000000000 x**2 + 2*x + 1",
    "",
  ].join("\n"));
});

test("sympy: solve keeps a real symbol it finds by name, reads each Float before expanding, keeps tiny Float roots; expand joins nested denominators and keeps a Symbol (#8522 review)", () => {
  const out = py(`
from sympy import Symbol, solve, expand, Integer, Float
from sympy.abc import x
r = Symbol("rr", real=True)  # (not a letter: sympy.abc made each letter plain, and a name made both ways is taken as plain)
def t(f):
    try:
        print(f())
    except NotImplementedError as e:
        print("NotImplementedError", str(e).split(",")[0])
t(lambda: solve(r**4 - 1)); t(lambda: solve(r**2 + 1, next(iter((r + 1).free_symbols)))); t(lambda: solve(r**2 + 1, expand(r)))
t(lambda: solve((x - 0.123456789)**2, x)); t(lambda: solve(0.1*(x - 3)*(x + 7)**2, x))
t(lambda: solve((x - 1.000000000000001)*(x - 1.000000000000004), x)); t(lambda: solve((x - 1.0)*(x + 1.0) + 1.0, x))
t(lambda: solve(10**200*x - 1e-200, x)); t(lambda: solve(x**2 - 1e-200, x)); t(lambda: solve(1e-200*x - 10**200, x))
t(lambda: expand((1/x + 1)/(x + 1))); t(lambda: expand(((1/x + 1)/(x + 1) + 1)/(x + 2))); t(lambda: expand((2/x + 3)/(x - 1)))
t(lambda: (type(expand(x)).__name__, solve(x - 2, expand(x)))); t(lambda: (Integer(3).expand(), Float(0.5).expand()))
`);
  assert.equal(out, [
    "[-1, 1]",
    "[]",
    "[]",
    "[0.123456789000000]",
    "[-7.00000000000000, 3.00000000000000]",
    "[1.00000000000000]",
    "[0.0]",
    "[1.00000000000000e-400]",
    "[-1.00000000000000e-100, 1.00000000000000e-100]",
    "NotImplementedError a Float result of 1.00000000000000e+400",
    "1/(x**2 + x) + 1/(x + 1)",
    "1/(x**3 + 3*x**2 + 2*x) + 1/(x**2 + 3*x + 2) + 1/(x + 2)",
    "2/(x**2 - x) + 3/(x - 1)",
    "('Symbol', [2])",
    "(3, 0.500000000000000)",
    "",
  ].join("\n"));
});

test("sympy: sqrt and positive symbols refuse complex roots and unsupported assumptions by name (#11829)", () => {
  const out = py(`
import sympy as sp
t = sp.symbols('t', positive=True)
print(sp.sqrt(t**2))
r = sp.symbols("r", real=True)
for f in (lambda: sp.symbols("n", integer=True), lambda: sp.Symbol("s", nonnegative=True),
          lambda: sp.symbols("x", positive=False), lambda: sp.symbols("x", positive=True, real=False),
          lambda: sp.sqrt(-1), lambda: sp.sqrt(-t), lambda: sp.sqrt([t]), lambda: sp.sqrt(t, evaluate=False),
          lambda: t + sp.Symbol("t"), lambda: sp.Symbol("t", real=True)*t, lambda: (t + 1).subs(t + 1, sp.Symbol("t")),
          lambda: sp.solve(t**2 - 2, t)):
    try:
        print(f())
    except NotImplementedError as e:
        print(e)
`);
  // (#13899 review, item 7: the engine keys symbols by name, so an expression never has a positive t and another t)
  const assumptions = " is not part of Sagebrush's sympy, which takes the names, seq, real=True and positive=True";
  const covered = " is not part of Sagebrush's sympy, which covers symbols (sympy.abc and symbols(), real=True and positive=True), " +
    "Rational, N, evalf (n), sqrt, exp, log, sin, cos, tan, pi, E, sympify of a string, numeric comparisons, arithmetic, diff, subs, expand, solve of a polynomial with rational roots, " +
    "nsolve of one equation in one variable, and Matrix (jacobian, subs, NumPy arrays)";
  const mixed = "an expression with both a positive symbol t and a t that isn't positive" +
    covered.replace("sympy, which", "sympy (its symbols are keyed by name), which");
  assert.equal(out, [
    "t",
    "symbols(..., integer=True)" + assumptions,
    "Symbol(..., nonnegative=True)" + assumptions,
    "symbols(..., positive=False)" + assumptions,
    "symbols(..., positive=True, real=False)" + assumptions,
    "sympy.sqrt of -1 (a complex result)" + covered,
    "sympy.sqrt of -t (a complex result)" + covered,
    "sympy.sqrt of [t]" + covered,
    "sympy.sqrt with evaluate=False" + covered,
    mixed,
    mixed,
    mixed,
    "sympy.solve of t**2 - 2, whose roots are not all rational (SymPy gives them with sqrt, I or CRootOf)" + covered,
    "",
  ].join("\n"));
});

test("sympy: solve refuses a name made both plain and real when the answer depends on it; Float roots are distinct and exact to 53 bits (#8522 final review)", () => {
  const out = py(`
from sympy import Symbol, solve
x = Symbol("x")
u = Symbol("u")
f = (u - 1)*(u**2 + 1)
ur = Symbol("u", real=True)
v = Symbol("v", real=True)
def t(g):
    try:
        print(g())
    except NotImplementedError as e:
        print("NotImplementedError", str(e).split(",")[0])
t(lambda: solve(f)); t(lambda: solve(f, next(iter(f.free_symbols)))); t(lambda: solve(f, u)); t(lambda: solve(u**2 - 4))
t(lambda: solve(v**4 - 1)); t(lambda: solve(v**2 + 1, next(iter((v + 1).free_symbols))))
t(lambda: solve(0.5*(x - 10**16)*(x - (10**16 + 1)), x)); t(lambda: solve(0.5*(x - 1)*(x - 2), x))
a = solve(10**200*x - 1e-200, x)[0]
print(a, a*1 == a, 1*a == a, a + 0 == a, a*2 == 2*a, a == 1e-400 * 1)
`);
  assert.equal(out, [
    "NotImplementedError sympy.solve of (u - 1)*(u**2 + 1)",
    "NotImplementedError sympy.solve of (u - 1)*(u**2 + 1)",
    "NotImplementedError sympy.solve of (u - 1)*(u**2 + 1)",
    "[-2, 2]",
    "[-1, 1]",
    "[]",
    "[1.00000000000000e+16]",
    "[1.00000000000000, 2.00000000000000]",
    "1.00000000000000e-400 True True True True False",
    "",
  ].join("\n"));
});

test("sympy: nsolve, one equation in one variable from a starting point, as SymPy 1.14 (#4152)", () => {
  const out = py(`
from sympy import diff, nsolve, symbols, Rational
from sympy.abc import X
fx = 14*107**4.5/(107**4.5 + X**4.5)
d_fx = diff(fx, X)
r = nsolve(40*d_fx - (fx.subs(X, X + 40) - fx), 80)
print(r, type(r).__name__)
x = symbols('x')
print(nsolve(x**2 - 2, 1))
print(nsolve(x**2 - 2, -1))
print(nsolve(x**3 - x - 1, 1.5))
print(nsolve(x - Rational(1, 3), 0))
print(nsolve(x**0.5 - 2, 3))
print(nsolve(x**2 - 2, x, 1))
print(nsolve(2.5*x**3.2/(1.5 + x**3.2) - 1, 1))
for f, x0 in [(x**2 + 1, 1), (x**2 + 1, 0.5), (1/x, 1)]:
    try:
        print(nsolve(f, x0))
    except ValueError as e:
        m = str(e)
        print("ValueError", m.split(" (")[0], "|", m.split("\\n")[-1])
print(nsolve(x**3, 1))
print(nsolve(x**2 - Rational(1, 10**20), 1))
print(nsolve(x**4, 1))
print(nsolve(x**2, 0.5))
print(nsolve(x - 1e17, 0))
print(nsolve(x - 1e20, 0))
for n in (1000, 10000):
    try:
        print(nsolve(x**n - 2, 1.01))
    except ValueError as e:
        m = str(e)
        print("ValueError", m.split(" (")[0], "|", m.split("\\n")[-1])
print(nsolve(x**2 + x - Rational(1, 10**14), 1))
print(nsolve(x**2 - Rational(1, 10**10), 0.001))
print(nsolve((x - 1)*(4*x - 5), 1.0))
print(nsolve((1 - x)**0.5, 1))
print(nsolve(x, 1))
print(nsolve((x + 1.0)**2 - 1.0000000000000002, 0))
for f, x0 in [(1/x, 0), (x - Rational(1, 10**330), 1), (x - 2, 10**309), (x*x + 1, 1j), (x**0.5 - 1, 10), ((x - 2)/10**30, 10**16)]:
    try:
        print(nsolve(f, x0))
    except (ZeroDivisionError, NotImplementedError) as e:
        print(type(e).__name__)
`);
  assert.equal(out, [
    "84.5805206973553 Float",
    "1.41421356237310",
    "-1.41421356237310",
    "1.32471795724475",
    "0.333333333333333",
    "4.00000000000000",
    "1.41421356237310",
    "1.00000000000000",
    "ValueError Could not find root within given tolerance. | Try another starting point or tweak arguments.",
    "ValueError Could not find root within given tolerance. | Try another starting point or tweak arguments.",
    "ValueError Could not find root within given tolerance. | Try another starting point or tweak arguments.",
    "0.000224835521515931",
    "5.23819328088735e-7",
    "0.00267117593442144",
    "2.89092092791624e-7",
    "1.00000000000000e+17",
    "1.00000000000000e+20",
    "ValueError Could not find root within given tolerance. | Try another starting point or tweak arguments.",
    "ValueError Could not find root within given tolerance. | Try another starting point or tweak arguments.",
    "9.99999999999990e-15",
    "1.00000000000000e-5",
    "1.00000000000000",
    "1.00000000000000",
    "0",
    // (the root to 100 bits; SymPy's, 1.11022328932806e-16, has f's cancellation at 53 bits)
    "1.11022302462515e-16",
    "ZeroDivisionError",
    "NotImplementedError",
    "NotImplementedError",
    "NotImplementedError",
    "NotImplementedError",
    // (x0 + 1/4 is x0 as a double: SymPy's 2.0 needs finer points (Codex final round))
    "NotImplementedError",
  ].join("\n") + "\n");
});

test("sympy: N and evalf print SymPy 1.14's digits and refuse unsupported options and operations (#16006)", () => {
  const out = py(`
from sympy import N, Rational, pi, sqrt, symbols
x = symbols("x")
print(N(sqrt(2)), N(Rational(1, 3), 5), N(pi*2), (x**2 + 1).n(subs={x: Rational(3, 2)}))
print(N(Rational(13, 4), 1), N(Rational(1, 3*10**6), 1), N(Rational(10**20, 3), 20))
v = N(Rational(1, 3), 20)
for f in (lambda: N(10**400), lambda: N(x**2 + 1), lambda: v + 1, lambda: 1 * v,
          lambda: v.subs(x, 1), lambda: x.evalf(strict=True), lambda: N(1, quad="osc"),
          lambda: N(1, chop=True), lambda: N(1, maxn=20), lambda: N(1, verbose=True)):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__)
`);
  assert.equal(out, [
    "1.41421356237310 0.33333 6.28318530717959 3.25000000000000",
    "3.0 3.e-7 33333333333333333333.",
    ...Array(10).fill("NotImplementedError"),
    "",
  ].join("\n"));
});

test("sympy: evalf refuses unsupported poles, substitutions and nested powers by name (#16006)", () => {
  const out = py(`
from sympy import Integer, N, Rational, sqrt, symbols
x = symbols("x")
for f in (lambda: N(1/x, subs={x: 0}), lambda: N(x, subs={"x": sqrt(2)}),
          lambda: N((Integer(20)**Rational(1, 4))**0.3),
          lambda: N((Integer(18)**Rational(3, 4))**2.0)):
    try:
        print(f())
    except NotImplementedError as e:
        print(str(e).split(" is not part")[0])
print(N((Integer(12)**Rational(2, 3))**2.0))
`);
  assert.equal(out, [
    "sympy.evalf of a singular power",
    "sympy.evalf with an expression for a string key",
    "sympy.numeric product with a Float exponent",
    "sympy.numeric product with a Float exponent",
    "27.4731418212800",
    "",
  ].join("\n"));
});

test("sympy: symmetric numeric keys (sympy-tests/test_evalf.deviations.md)", () => {
  const out = py(`
from decimal import Decimal
from fractions import Fraction
from sympy import Float, Integer, N, Rational

def check(a, b, equal):
    for x, y in ((a, b), (b, a)):
        assert (x == y) == equal and (x != y) != equal, (x, y)
        assert not equal or hash(x) == hash(y), (x, y)
        assert len({x, y}) == (1 if equal else 2), (x, y)
        d = {x: 1, y: 2}
        assert len(d) == len({x, y}) and d[x] == (2 if equal else 1), (x, y)

assert issubclass(Integer, int)
for n in (0, 1, -1, -42):
    keys = (Integer(n), n, float(n), Float(n), Float(n, 5), N(n, 3), N(n, 30), Fraction(n), Decimal(n))
    for a in keys:
        for b in keys:
            check(a, b, True)
    assert len(set(keys)) == len(set(reversed(keys))) == 1
check(Integer(2), Fraction(2), True)
check(Integer(2), Decimal("2"), True)
check(Integer(2**53 + 1), Float(2**53 + 1, 30), True)
check(Integer(2**53 + 1), Float(2**53 + 1, 15), False)
check(Integer(1), Float("1.00000000000000000001", 30), False)
check(Integer(0), Rational(1, 2)**1075.0, False)
check(Integer(0), Float("1e-400", 30), False)
print("ok")
`);
  assert.equal(out, "ok\n");
});

// Building polynomials and solving them loads no Sage layer: neither
// sage_all nor _sage_poly, which a rational coefficient's complexity check
// and solve's factorization loaded, costing a fresh kernel about 0.75 s on
// its first polynomial (the course labs' speed lane, #8522). A count, not a
// timing: both modules are absent after two solve() calls, and the roots are
// SymPy's.
test("sympy: polynomials and solve load no Sage layer (sage_all, _sage_poly), and the roots are unchanged", () => {
  const out = py(`
import sys
from sympy import symbols, solve, Rational
x = symbols('x')
before = [m for m in ('_sage_poly', 'sage_all') if m in sys.modules]
print(solve(x**2 - 5*x + 6, x), solve(x**3 - x, x), solve(4*x**2 - 1, x))
print(solve(x**2 - Rational(1, 4), x), solve(6*x**3 - 11*x**2 + 6*x - 1, x))
print(before, [m for m in ('_sage_poly', 'sage_all') if m in sys.modules])
`);
  assert.equal(out, "[2, 3] [-1, 0, 1] [-1/2, 1/2]\n[-1/2, 1/2] [1/3, 1/2, 1]\n[] []\n");
});

// The engine writes oo*(Y - 1) as oo*Y - oo, which is not the same at Y = 0
// (nan) or Y = 2 (nan): kept as SymPy keeps it.  A root of -oo is refused.
test("sympy: a replacement in a product with an infinity as SymPy's, and a root of -oo refused", () => {
  const out = py(`
from sympy import sqrt
from sympy.abc import X, Y, Z
inf = float("inf")
for f in (lambda: (X*(Y - 1)).subs([(X, inf), (Y, 0)]), lambda: (X*(Y - 1)).subs(X, inf).subs(Y, 2),
          lambda: (X - X*Y).subs({X: inf, Y: 1}), lambda: sqrt(X).subs(X, -inf), lambda: (X*sqrt(Y)).subs([(X, inf), (Y, -1)]),
          lambda: (X*Y).subs([(X, inf), (Y, 0)]), lambda: (X*Y + Z).subs([(X, inf), (Z, 2)])):
    try:
        print(f())
    except NotImplementedError:
        print("NotImplementedError")
`);
  assert.equal(out, "-oo\noo\nnan\n" + "NotImplementedError\n".repeat(2) + "nan\noo*Y + 2\n");
});

test("sympy: exp, log, sin, cos and tan have SymPy's values, normal forms, derivatives, subs, expand and printed forms", () => {
  const out = py(`
from sympy import E, Matrix, N, cos, diff, exp, expand, latex, log, pi, sin, sqrt, symbols, sympify, tan
from sympy.abc import x, y
r, p = symbols("r", real=True), symbols("p", positive=True)
for v in [exp(x)*exp(y), exp(x)*exp(2*x), exp(x)/exp(x), exp(1), exp(2*log(x)), exp(x + log(y)), exp(x)**2, E**x,
          sin(-x), cos(x - y) - cos(y - x), tan(1 - x), sin(x + pi), cos(x + pi/2), sin(pi/3), cos(pi/5), sin(pi/12),
          tan(pi/8), sin(pi/7), cos(2*pi), log(1), log(E**2), log(exp(r)), log(exp(x)), log(sympify("1/8")), sin(2), sin(0.5),
          exp(-2.5), N(sin(1), 30), N(exp(pi)), float(log(10)), sin(1) < sympify("17/20"), sqrt(sin(r)**2),
          diff(sin(2*x)*exp(-x), x), diff(log(x**2 + 1), x), diff(tan(x), x), diff(x**sin(x), x), diff(cos(x)**3, x),
          (x*exp(x)).subs(x, 0), (x*sin(y)).subs({x: 2, y: pi/6}), exp(2*x).subs(exp(x), y), exp(x).subs(x, 0.5),
          expand(exp(x + y)), expand(log(p*x)), expand((sin(x) + 1)**2), expand(sin(x*(x + 1))),
          Matrix([y, -sin(x) - y/4]).jacobian([x, y]), Matrix([y, -sin(x) - y/4]).jacobian([x, y]).subs(x, pi),
          sympify("sin(x)*exp(-x**2)"), x + pi/3 - 1, 1 - exp(-x), x*sin(x) + x**2 + cos(x)]:
    print(v)
for v in [exp(-x**2/2)/sqrt(2*pi), sin(x)**2 + log(x)**2, exp(x)**y, 1/sin(x), exp(-2)*x, x - exp(-1), sqrt(cos(x)), E*x]:
    print(latex(v))
`);
  assert.equal(out, [
    "exp(x)*exp(y)",
    "exp(3*x)",
    "1",
    "E",
    "x**2",
    "y*exp(x)",
    "exp(2*x)",
    "exp(x)",
    "-sin(x)",
    "0",
    "-tan(x - 1)",
    "-sin(x)",
    "-sin(x)",
    "sqrt(3)/2",
    "1/4 + sqrt(5)/4",
    "-sqrt(2)/4 + sqrt(6)/4",
    "-1 + sqrt(2)",
    "sin(pi/7)",
    "1",
    "0",
    "2",
    "r",
    "log(exp(x))",
    "-log(8)",
    "sin(2)",
    "0.479425538604203",
    "0.0820849986238988",
    "0.841470984807896506652502321630",
    "23.1406926327793",
    "2.302585092994046",
    "True",
    "Abs(sin(r))",
    "-exp(-x)*sin(2*x) + 2*exp(-x)*cos(2*x)",
    "2*x/(x**2 + 1)",
    "tan(x)**2 + 1",
    "x**sin(x)*(log(x)*cos(x) + sin(x)/x)",
    "-3*sin(x)*cos(x)**2",
    "0",
    "1",
    "y**2",
    "1.64872127070013",
    "exp(x)*exp(y)",
    "log(p) + log(x)",
    "sin(x)**2 + 2*sin(x) + 1",
    "sin(x**2 + x)",
    "Matrix([[0, 1], [-cos(x), -1/4]])",
    "Matrix([[0, 1], [1, -1/4]])",
    "exp(-x**2)*sin(x)",
    "x - 1 + pi/3",
    "1 - exp(-x)",
    "x**2 + x*sin(x) + cos(x)",
    "\\frac{\\sqrt{2} e^{- \\frac{x^{2}}{2}}}{2 \\sqrt{\\pi}}",
    "\\log{\\left(x \\right)}^{2} + \\sin^{2}{\\left(x \\right)}",
    "\\left(e^{x}\\right)^{y}",
    "\\frac{1}{\\sin{\\left(x \\right)}}",
    "\\frac{x}{e^{2}}",
    "x - e^{-1}",
    "\\sqrt{\\cos{\\left(x \\right)}}",
    "e x",
    "",
  ].join("\n"));
});

// (SymPy: zoo, nan, zoo, a complex number, -cot(x), an interval and a sum with I)
test("sympy: exp, log, sin, cos and tan refuse what SymPy answers with zoo, nan, I or cot", () => {
  const out = py(`
from sympy import exp, log, pi, sin, symbols, tan
from sympy.abc import x
for f in (lambda: log(0), lambda: (x*log(x)).subs(x, 0), lambda: tan(pi/2), lambda: log(-2), lambda: tan(x + pi/2),
          lambda: sin(float("inf")), lambda: log(x).subs(x, -1.5), lambda: sin(True), lambda: exp(exp(x)).subs(x, 100).subs(x, 1)):
    try:
        print(f())
    except NotImplementedError:
        print("NotImplementedError")
`);
  assert.equal(out, "NotImplementedError\n".repeat(8) + "exp(exp(100))\n");
});

// (the lines SymPy 1.14.0 prints for this program)
test("sympy: oo, -oo and nan, arithmetic, sums and products with them, sympify of them and the assumptions is_real and the like", () => {
  const out = py(`
from sympy import *
from sympy import oo, nan
import math
x, y = symbols("x y"); p = symbols("p", positive=True); r = symbols("r", real=True); f = Function("f")
def show(v):
    try: print(v, "->", eval(v))
    except Exception as e: print(v, "!!", type(e).__name__)
for v in """oo|-oo|oo - oo|oo*0|0*oo|2/oo|oo/oo|oo/0|-oo/0|oo//2|oo//-2|5//oo|oo % 2|5 % oo|Integer(5) % oo|Float(2.5) % oo|Rational(1, 2) % oo|Integer(5) % float("inf")|divmod(oo, 2)|divmod(5, oo)|divmod(-5, oo)|1**oo|Integer(1)**oo|(-1)**oo|1.0**oo|2**oo|Rational(1, 2)**oo|Rational(1, 2)**-oo|2**-oo|0**oo|oo**0|oo**-1|oo**oo|(-oo)**3|(-oo)**2|(-oo)**oo|oo**Rational(1, 2)
Float("inf") is oo|oo + 1 is oo|--oo is oo|oo == float("inf")|type(oo).__name__|type(-oo).__name__|int(oo)|round(oo)|math.floor(-oo)|math.ceil(oo)|float(-oo)|max(oo, 3)|pi < oo|oo < nan|oo.evalf()|oo.subs(oo, 1)|x.subs(oo, 1)|(x + oo).subs(oo, 5)
pi*oo|pi + oo|sqrt(2)*oo|oo*(sqrt(2) - 2)|p*oo|-p*oo|p + oo|r + oo|r - oo|oo*r|oo*x|oo*x*x|x + oo|x - oo|3 - oo*x|oo*(x + 1)|-(oo*(x + 1))|2*(x + oo)|oo*x - oo*x|x/oo|oo/x|pi/oo|oo//p|x**oo|oo**x|oo**p|oo**-p|(p + 1)**oo|(oo*x)**2|1/(oo*x)|sqrt(oo*x)|oo*x*0|oo*f(x)|exp(oo*x)|exp(x + oo)|exp(-oo)|log(oo)
(x*(y - 1)).subs(x, oo)|(x*(y - 1)).subs(x, oo).subs(y, 1)|(x**2 + 1).subs(x, -oo)|(x - x**2).subs(x, oo)|(x/(x + 1)).subs(x, oo)|exp(-x).subs(x, oo)|(x*y).subs({x: oo, y: 0})|(x*p).subs(x, oo)|r.subs(r, -oo)|(x + 1).evalf(subs={x: oo})|diff(oo*x**2, x)|diff(x**oo, x)|expand(oo*(x + 1))|Matrix([oo, x]).subs(x, 1)
latex(oo)|latex(-oo)|latex(oo*x)|latex(oo*(x + 1))|latex(x - oo)|latex(x**-oo)|latex(oo**x)|latex(Matrix([oo, -oo]))|oo._repr_latex_()
sympify("oo")|sympify("-oo")|sympify("oo+1")|sympify("nan")|sympify("x+oo")|sympify("log(8,2)")|sympify("log(8,)")|sympify("log(x,2)")|sympify("log(9,3)*x")|sympify("log(x,y)")|sympify("log(0.5,2)")|sympify("log(2*(3+x),x)")|sympify("sin(x,2)")|sympify("exp()")|sympify("log()")|sympify("log(1,2,3)")|sympify("1,2)")|log(oo, 2)|log(8, oo)|log(pi, pi)
nan == nan|oo - oo == nan|nan + 1|Integer(3).diff(x)|Float(2.5).diff(x)|Integer(3).free_symbols|(x + oo).free_symbols""".replace("\\n", "|").split("|"):
    show(v)
facts = "real positive negative zero nonzero nonnegative nonpositive finite infinite integer rational number even odd extended_real extended_positive extended_negative".split()
for v in "oo|-oo|nan|Integer(0)|Integer(-4)|Integer(3)|Float(2.5)|Float(2.0)|Float(0.0)|Rational(1, 2)|pi|sqrt(2) + 1|x|r|p|x + 1|1/x|f(x)|r + 1|r**2|-r**2|r**2 + 1|p - 1|1/p|exp(r)*2 + p".split("|"):
    print(v, "".join({True: "T", False: "F", None: "-"}[getattr(eval(v), "is_" + a)] for a in facts))
`);
  assert.equal(out, [
    "oo -> oo",
    "-oo -> -oo",
    "oo - oo -> nan",
    "oo*0 -> nan",
    "0*oo -> nan",
    "2/oo -> 0",
    "oo/oo -> nan",
    "oo/0 -> oo",
    "-oo/0 -> -oo",
    "oo//2 -> oo",
    "oo//-2 -> -oo",
    "5//oo -> 0",
    "oo % 2 -> nan",
    "5 % oo -> nan",
    "Integer(5) % oo -> nan",
    "Float(2.5) % oo -> nan",
    "Rational(1, 2) % oo -> nan",
    "Integer(5) % float(\"inf\") -> nan",
    "divmod(oo, 2) -> (nan, nan)",
    "divmod(5, oo) -> (0, 5)",
    "divmod(-5, oo) -> (-1, oo)",
    "1**oo -> nan",
    "Integer(1)**oo -> nan",
    "(-1)**oo -> nan",
    "1.0**oo -> nan",
    "2**oo -> oo",
    "Rational(1, 2)**oo -> 0",
    "Rational(1, 2)**-oo -> oo",
    "2**-oo -> 0",
    "0**oo -> 0",
    "oo**0 -> 1",
    "oo**-1 -> 0",
    "oo**oo -> oo",
    "(-oo)**3 -> -oo",
    "(-oo)**2 -> oo",
    "(-oo)**oo -> nan",
    "oo**Rational(1, 2) -> oo",
    "Float(\"inf\") is oo -> True",
    "oo + 1 is oo -> True",
    "--oo is oo -> True",
    "oo == float(\"inf\") -> True",
    "type(oo).__name__ -> Infinity",
    "type(-oo).__name__ -> NegativeInfinity",
    "int(oo) !! TypeError",
    "round(oo) -> oo",
    "math.floor(-oo) -> -oo",
    "math.ceil(oo) -> oo",
    "float(-oo) -> -inf",
    "max(oo, 3) -> oo",
    "pi < oo -> True",
    "oo < nan !! TypeError",
    "oo.evalf() -> oo",
    "oo.subs(oo, 1) -> 1",
    "x.subs(oo, 1) -> x",
    "(x + oo).subs(oo, 5) -> x + 5",
    "pi*oo -> oo",
    "pi + oo -> oo",
    "sqrt(2)*oo -> oo",
    "oo*(sqrt(2) - 2) -> -oo",
    "p*oo -> oo",
    "-p*oo -> -oo",
    "p + oo -> oo",
    "r + oo -> oo",
    "r - oo -> -oo",
    "oo*r -> oo*r",
    "oo*x -> oo*x",
    "oo*x*x -> oo*x**2",
    "x + oo -> x + oo",
    "x - oo -> x - oo",
    "3 - oo*x -> -oo*x + 3",
    "oo*(x + 1) -> oo*(x + 1)",
    "-(oo*(x + 1)) -> -oo*(x + 1)",
    "2*(x + oo) -> 2*x + oo",
    "oo*x - oo*x -> nan",
    "x/oo -> 0",
    "oo/x -> oo/x",
    "pi/oo -> 0",
    "oo//p -> oo",
    "x**oo -> x**oo",
    "oo**x -> oo**x",
    "oo**p -> oo",
    "oo**-p -> 0",
    "(p + 1)**oo -> oo",
    "(oo*x)**2 -> oo*x**2",
    "1/(oo*x) -> 0",
    "sqrt(oo*x) -> oo*sqrt(x)",
    "oo*x*0 -> nan",
    "oo*f(x) -> oo*f(x)",
    "exp(oo*x) -> exp(oo*x)",
    "exp(x + oo) -> oo*exp(x)",
    "exp(-oo) -> 0",
    "log(oo) -> oo",
    "(x*(y - 1)).subs(x, oo) -> oo*(y - 1)",
    "(x*(y - 1)).subs(x, oo).subs(y, 1) -> nan",
    "(x**2 + 1).subs(x, -oo) -> oo",
    "(x - x**2).subs(x, oo) -> nan",
    "(x/(x + 1)).subs(x, oo) -> nan",
    "exp(-x).subs(x, oo) -> 0",
    "(x*y).subs({x: oo, y: 0}) -> nan",
    "(x*p).subs(x, oo) -> oo",
    "r.subs(r, -oo) -> -oo",
    "(x + 1).evalf(subs={x: oo}) -> oo",
    "diff(oo*x**2, x) -> oo*x",
    "diff(x**oo, x) -> oo*x**oo",
    "expand(oo*(x + 1)) -> oo*x + oo",
    "Matrix([oo, x]).subs(x, 1) -> Matrix([[oo], [1]])",
    "latex(oo) -> \\infty",
    "latex(-oo) -> -\\infty",
    "latex(oo*x) -> \\infty x",
    "latex(oo*(x + 1)) -> \\infty \\left(x + 1\\right)",
    "latex(x - oo) -> x - \\infty",
    "latex(x**-oo) -> x^{-\\infty}",
    "latex(oo**x) -> \\infty^{x}",
    "latex(Matrix([oo, -oo])) -> \\left[\\begin{matrix}\\infty\\\\-\\infty\\end{matrix}\\right]",
    "oo._repr_latex_() -> $\\displaystyle \\infty$",
    "sympify(\"oo\") -> oo",
    "sympify(\"-oo\") -> -oo",
    "sympify(\"oo+1\") -> oo",
    "sympify(\"nan\") -> nan",
    "sympify(\"x+oo\") -> x + oo",
    "sympify(\"log(8,2)\") -> 3",
    "sympify(\"log(8,)\") -> log(8)",
    "sympify(\"log(x,2)\") -> log(x)/log(2)",
    "sympify(\"log(9,3)*x\") -> 2*x",
    "sympify(\"log(x,y)\") -> log(x)/log(y)",
    "sympify(\"log(0.5,2)\") -> -0.693147180559945/log(2)",
    "sympify(\"log(2*(3+x),x)\") -> log(2*x + 6)/log(x)",
    "sympify(\"sin(x,2)\") !! TypeError",
    "sympify(\"exp()\") !! TypeError",
    "sympify(\"log()\") !! TypeError",
    "sympify(\"log(1,2,3)\") !! TypeError",
    "sympify(\"1,2)\") !! SympifyError",
    "log(oo, 2) -> oo",
    "log(8, oo) -> 0",
    "log(pi, pi) -> 1",
    "nan == nan -> True",
    "oo - oo == nan -> True",
    "nan + 1 -> nan",
    "Integer(3).diff(x) -> 0",
    "Float(2.5).diff(x) -> 0",
    "Integer(3).free_symbols -> set()",
    "(x + oo).free_symbols -> {x}",
    "oo FFFFFFFFTFFTFFTTF",
    "-oo FFFFFFFFTFFTFFTFT",
    "nan -----------T-----",
    "Integer(0) TFFTFTTTFTTTTFTFF",
    "Integer(-4) TFTFTFTTFTTTTFTFT",
    "Integer(3) TTFFTTFTFTTTFTTTF",
    "Float(2.5) TTFFTTFTFF-TFFTTF",
    "Float(2.0) TTFFTTFTF--T--TTF",
    "Float(0.0) TFFTFTTTFT-TTFTFF",
    "Rational(1, 2) TTFFTTFTFFTTFFTTF",
    "pi TTFFTTFTFFFTFFTTF",
    "sqrt(2) + 1 TTFFTTFTFFFTFFTTF",
    "x -----------F-----",
    "r T------TF--F--T--",
    "p TTFFTTFTF--F--TTF",
    "x + 1 -----------F-----",
    "1/x -----------F-----",
    "f(x) -----------F-----",
    "r + 1 T------TF--F--T--",
    "r**2 T-F--T-TF--F--T-F",
    "-r**2 TF----TTF--F--TF-",
    "r**2 + 1 TTFFTTFTF--F--TTF",
    "p - 1 T------TF--F--T--",
    "1/p TTFFTTFTF--F--TTF",
    "exp(r)*2 + p TTFFTTFTF--F--TTF",
    "",
  ].join("\n"));
});

// (SymPy 1.14.0 contradicts itself in the first two lines, and gives the values here with an Integer, in divmod or for a
// power 2**-oo: -1//oo is 0 there with an int, (-1.5)**-oo nan, pi**-oo stays, oo + True is a TypeError and the
// derivative nan; the rest are its zoo, I, intervals, and what this module can't decide)
test("sympy: the value where SymPy contradicts itself on an infinity, and what is refused", () => {
  const out = py(`
from sympy import *
from sympy import oo
x, y = symbols("x y"); p = symbols("p", positive=True); r = symbols("r", real=True)
print(-1//oo, Integer(-1)//oo, 5//-oo, -p//oo, divmod(-5, oo), divmod(-pi, oo))
print((-1.5)**-oo, oo + True, diff(oo*x*y, x), (1 - 2*x).evalf(subs={x: oo}), exp(-x).evalf(subs={x: oo}))
for v in """(-2)**oo|0**-oo|oo*x/0|(-oo)**0.5|oo**0.0|sin(oo)|sin(oo*x)|x//oo|oo//x|solve(x + oo)|(x + oo).evalf()|log(x, 1)
(r**2 + r + 1).is_negative|(1/r).is_zero|exp(x).is_zero|(pi + E).is_rational|(-p - 1)**oo|(pi - 5)**oo|(oo**x).subs(x, 0.0)|(x**oo*x**y).subs(x, 1)|(x**2 - x).evalf(subs={x: oo})|(r**0.0).is_real|log(2, 1.0)""".replace("\\n", "|").split("|"):
    try:
        print(v, eval(v))
    except (NotImplementedError, ZeroDivisionError):
        pass
`);
  assert.equal(out, "-1 -1 -1 -1 (-1, oo) (-1, nan)\n0 oo oo*y -oo 0\n");
});
