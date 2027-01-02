"""QQ of a NumPy integer is exact (audit B1404 P1 item 1). Python's fractions
keep a numbers.Rational's own numerator, so QQ(np.uint64(2**53)) held a
NumPy uint64, and adding QQ(np.int64(1)) promoted it to float64:
9007199254740992.0 where Sage 10.10 has 9007199254740993.  Runs on the native
wheel with NumPy; without NumPy it says so and passes.

    python engine/py/test_qq_numpy.py
"""
import math
import sys

try:
    import numpy as np
except ImportError:
    print("test_qq_numpy: SKIPPED (no NumPy)")
    sys.exit(0)

import sagebrush.sage as S

QQ = S.QQ
big = 2 ** 53

for make in (np.uint64, np.int64, np.uint32, np.int8):
    q = QQ(make(5))
    assert type(q.numerator()) is not make and int(q) == 5, (make, type(q._numerator))
    assert type(q._numerator) is int and type(q._denominator) is int, (make, type(q._numerator))

# (Rational() of a NumPy integer too, the numbers.Rational branch on its own)
q = S.Rational(np.uint64(big))
assert type(q._numerator) is int and q + S.Rational(np.int64(1)) == big + 1, type(q._numerator)

r = QQ(np.uint64(big)) + QQ(np.int64(1))
assert r == big + 1 and r.round() == big + 1, r
assert type(r._numerator) is int, type(r._numerator)
assert QQ(np.uint64(2 ** 64 - 1)) == 2 ** 64 - 1
assert QQ(np.int64(-big - 1)) - 1 == -big - 2

# (math.floor and math.ceil of a rational are its exact floor and ceiling, as
# the Rational methods are; the reference's go through a double)
q = QQ(big + 1)
assert (math.floor(q), math.ceil(q)) == (big + 1, big + 1)
assert (math.floor(q / 2), math.ceil(q / 2)) == ((big + 1) // 2, (big + 2) // 2)

# (CDF's roots are NumPy's eigenvalues here, by numpy.roots itself: a helper of Sagebrush's own NumPy isn't there.
# Sage 10.10: [(1.0, 1)]; [(1.9999999999999993, 1), (2.9999999999999973, 1)]; 2.7755575615628914e-17 - 1.0*I and
# 0.9999999999999997*I; and three near 1, off by up to 1.1e-5)
R = S.CDF["x"]
assert str(R([-1, 1]).roots()) == "[(1.0, 1)]", R([-1, 1]).roots()
for c, want in (([6, -5, 1], [2, 3]), ([1, 0, 1], [-1j, 1j]), ([-1, 3, -3, 1], [1, 1, 1])):
    got = sorted((complex(z) for z, m in R(c).roots() for _ in range(m)), key=lambda z: (round(z.real, 4), z.imag))
    assert len(got) == len(want) and all(abs(z - w) < 1e-4 for z, w in zip(got, want)), (c, got)

# The entries of an array made from a vector or matrix, by its dtype, as Sage 10.10: elements of the ring for object, so that ~a
# and a/a.sum() are the ring's (not int's: [-2, -5, -2], and floats), and strings that NumPy itself can't make of an Integer.
for R, inverted in ((S.ZZ, "[1, 1/4, 1]"), (QQ, "[1, 1/4, 1]"), (S.GF(7), "[1, 2, 1]")):
    for v, shape in ((S.vector(R, [1, 4, 1]), (3,)), (S.matrix(R, [[1, 4, 1]]), (1, 3))):
        a = np.array(v, dtype=object)
        assert a.dtype == object and a.shape == shape and str((~a).ravel().tolist()) == inverted, (R, a)
        assert type(a.flat[0]) is type(v[0] if len(shape) == 1 else v[0, 0]) is not int, (R, type(a.flat[0]))
        assert (a / a.sum()).sum() == 1 and a.flat[1] / 3 == R(4) / R(3), (R, a / a.sum())
        for dtype, kind, want in ((None, "int64" if R is not S.GF(7) else "object", [1, 4, 1]), (int, "int64", [1, 4, 1]), (float, "float64", [1.0, 4.0, 1.0])):
            for b in (np.array(v, dtype=dtype), v.numpy(dtype=dtype)):
                assert (str(b.dtype), b.shape, b.ravel().tolist()) == (kind, shape, want), (R, dtype, b)
        if R is QQ:
            for dtype in (str, "<U5", "S5", np.str_):
                try:
                    v.numpy(dtype=dtype)
                except ValueError:
                    continue
                raise AssertionError("a string of a rational number: %r" % (dtype,))
            continue
        U, B = ("<U21", "|S21") if R is S.ZZ else ("<U1", "|S1")
        for dtype, kind in ((str, U), ("U", U), (np.str_, U), ("<U5", "<U5"), ("S5", "|S5"), ("S", B), (bytes, B)):
            want = ["1", "4", "1"] if kind[1] == "U" else [b"1", b"4", b"1"]
            for b in (np.array(v, dtype=dtype), v.numpy(dtype=dtype)):
                assert (b.dtype.str, b.shape, b.ravel().tolist()) == (kind, shape, want), (R, dtype, b.dtype, b)
# (past int64 too; np.array(v, dtype=str) doesn't tell which dtype it wants)
v = S.vector(S.ZZ, [2 ** 70, 1])
assert v.numpy(dtype=str).tolist() == [str(2 ** 70), "1"] and np.array(v, dtype="<U5").tolist() == ["11805", "1"]
assert type(np.array(v).flat[1]) is S.Integer and str(np.array(v)[0] / 3) == "1180591620717411303424/3"

# Matrices over RDF and CDF by NumPy's det, inv and solve: Sagebrush's own NumPy has these under private names too, which aren't here
A = S.matrix(S.RDF, [[4, 1, 0, 0], [1, 4, 1, 0], [0, 1, 4, 1], [0, 0, 1, 4]])
near = lambda X, Y: X.nrows() == Y.nrows() and all(abs(complex(x - y)) < 1e-12 for x, y in zip(X.list(), Y.list()))
one = S.identity_matrix(S.RDF, 4)
assert abs(A.det() - 209) < 1e-11 and near(A * ~A, one) and near((2 / A) * A, 2 * one), (A.det(), ~A, 2 / A)
assert near((S.CDF(1, 2) / A) * A, S.CDF(1, 2) * one) and near(A * A.solve_right(one), one)
assert max(abs(x - y) for x, y in zip(A * A.solve_right(S.vector(S.RDF, [1, 2, 3, 4])), [1, 2, 3, 4])) < 1e-12
B = A.change_ring(S.CDF) * S.CDF(0, 1)
assert abs(B.det() - 209) < 1e-11 and near(B * ~B, one)
# (the eigenvectors that RealField's and ComplexField's eigenvalues begin with: None would be a slower way)
import _sage_realmat
for a, b in (([[1, 2, 0], [0, 3, 1], [4, 0, 5]], None), ([[1, 2, 0], [0, 3, 1], [4, 0, 5]], [[0, 1, 0], [2, 0, 0], [0, 0, 1]])):
    assert _sage_realmat._Similar.start(a, b, 3) is not None, (a, b)

print("test_qq_numpy: ok")
