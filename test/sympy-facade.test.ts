import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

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
print(Matrix([np.array(3), np.array(4)]), Matrix([[np.array(3), np.array(X, dtype=object)]]).tolist(), Matrix([np.array([1, 2]), np.array([3, 4])]).tolist())
for f in (lambda: Matrix(np.array([0.1], dtype=np.float32)), lambda: Matrix(np.array([True, False])), lambda: Matrix([np.array([[1], [2]])]),
          lambda: Matrix([[np.array([1, 2])]]), lambda: Matrix([np.array(0.1, dtype=np.float32)])):
    try:
        f()
    except (NotImplementedError, TypeError) as e:
        print(type(e).__name__)  # (SymPy: a float32 Float; True and False; entries kept whole, deprecated; a float32)
`);
  assert.equal(out, [
    "(0, 2) (0, 2) (2, 0)",
    "[[1.50000000000000], [2.00000000000000]] [[1, 2], [3, 4]]",
    "Matrix([[3], [4]]) [[3, X]] [[1, 2], [3, 4]]",
    "NotImplementedError",
    "TypeError",
    "NotImplementedError",
    "NotImplementedError",
    "NotImplementedError",
    "",
  ].join("\n"));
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

test("sympy: solve imports but raises NotImplementedError when called; a symbolic matrix is no float array", () => {
  const out = py(`
import numpy as np
from sympy import solve, Matrix
from sympy.abc import X
try:
    solve(X**2 - 1, X)
    print("no error")
except NotImplementedError as e:
    print("NotImplementedError", str(e).split(",")[0])
try:
    np.array(Matrix([X, 1]), dtype=float)
    print("no error")
except TypeError:
    print("TypeError")
`);
  assert.equal(out, "NotImplementedError sympy.solve is not part of Sagebrush's sympy\nTypeError\n");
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
          lambda: (X**Y).subs(X**2, Z)]:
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
    "NotImplementedError subs of X**2 in X**Y (a symbolic exponent)",
    "Z + 1 16777217.0",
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
