# Matrix: vectors of expressions, jacobian, subs with a list of pairs, and a
# NumPy array of the result for numpy.linalg.eig.
import numpy as np
from sympy import Matrix, diff
from sympy.abc import N, P, X, Y


def show(label, v):
    lx = getattr(v, "_repr_latex_", None)
    print(label, "|", str(v), "|", lx() if lx else "")


F = Matrix([0.8*N*(1 - N/40) - 0.05*N*P, 0.02*N*P - 0.4*P])
show("F", F)
show("shape", F.shape)
J = F.jacobian(Matrix([N, P]))
show("J", J)
show("J by list", F.jacobian([N, P]))
eq = [(N, 20.0), (P, 8.0)]
Js = J.subs(eq)
show("J at eq", Js)
A = np.array(Js, dtype=float)
print(A.shape, A.dtype, [round(float(x), 6) for x in A.ravel()])
w = np.linalg.eig(A)[0]
print(sorted(round(float(np.real(x)), 6) for x in w), sorted(round(float(abs(np.imag(x))), 6) for x in w))
show("F at eq", F.subs(eq))
show("column", Matrix([X**2, 3*X*Y]))
show("rows", Matrix([[X, 1], [0, Y]]))
show("entry", J[0, 1])
show("flat", J[2])
print(len(J), list(Matrix([1, 2.5])))
show("diff", diff(Matrix([X**2, X*Y]), X))
try:
    np.array(J, dtype=float)
    print("no error")
except TypeError:
    print("TypeError")

# a number entry substituted too (Codex review: Matrix([2, X]).subs(2, 5) kept 2)
show("subs number", Matrix([2, X]).subs(2, 5))
show("subs dict", Matrix([[X * Y, X], [2, Y]]).subs({X: 2, X * Y: 5}))
# 2-D indexing as SymPy's: a slice or a list of indices gives a Matrix (Codex review: M[:, 0] was [X, 3])
M = Matrix([[X, 3], [4, Y]])
for k in [(slice(None), 0), (0, slice(None)), (1, [0, 1, 0]), ([1, 0], 1), (slice(None, None, -1), 0),
          (slice(None), slice(None)), (slice(0, 0), slice(None)), (-1, -1), (np.int64(1), 0), -1, slice(1, 3)]:
    show("M%r" % (k,), M[k])
for k in [(2, 0), (0, -3), 4]:
    try:
        M[k]
    except IndexError as e:
        print("IndexError", e)
show("empty", Matrix([]))
# NumPy arrays of a Matrix have its 2-D shape, integers exactly (Codex review: Matrix([]) gave (0,), an object
# dtype a 0-d array of the Matrix)
for m, dt in [(Matrix([]), float), (Matrix([X, 1]), object), (Matrix([[1, 2]]), np.int64), (Matrix([2**53 - 1, 3]), int),
              (Matrix([2**60 + 1]), object), (Matrix([[1, 2.5]]), None)]:
    a = np.array(m) if dt is None else np.array(m, dtype=dt)
    print(a.shape, a.dtype, a.tolist())
