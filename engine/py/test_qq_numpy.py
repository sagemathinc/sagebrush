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

print("test_qq_numpy: ok")
