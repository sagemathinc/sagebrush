"""Cases where Sagebrush keeps a right answer that SciPy 1.18.1 loses. Each prints True after an independent check."""
import warnings
from fractions import Fraction
import numpy as np
import scipy.sparse as s
from scipy.sparse import linalg

warnings.simplefilter("ignore")
R = s.csr_array


def check(name, ok):
    print(name, bool(ok))


# SciPy scales every integer by 1/n and adds the rounded terms. The sum of integers is exact here and one division
# rounds correctly, as Fraction to float does.
for n in (49, 98, 103, 107):
    a = R(np.full((1, n), 7))
    check("mean of %d sevens" % n, a.mean() == 7. and a.mean(dtype="int64") == 7 and a.mean(axis=1)[0] == 7.)
data = np.arange(1, 211).reshape(14, 15) ** 2
for f in ("csr", "csc", "coo", "lil", "dok", "dia"):
    a = getattr(s, f + "_array")(data)
    check("mean " + f, a.mean() == float(Fraction(int(data.sum()), 210))
          and a.mean(axis=0).tolist() == [float(Fraction(int(c.sum()), 14)) for c in data.T])
# SciPy rounds a float32 mean to float32 before the requested wider dtype. NumPy's mean of the dense array doesn't.
a = np.array([[1, 0, 0]], dtype="float32")
check("float32 mean in double", abs(R(a).mean(dtype=float) - Fraction(1, 3)) < 2**-53
      and R(a).mean(dtype=complex) == a.mean(dtype=complex))
# A complex divisor: SciPy drops the imaginary part of the quotient. q * divisor gives back the dividend.
q = R([[3., 4.]]) / R([[1 + 1j, 2j]])
check("complex quotient", q.dtype == complex and np.allclose(q * np.array([[1 + 1j, 2j]]), [[3, 4]], rtol=1e-15))
# SciPy forgets the entries of a one-dimensional DOK array when a scalar is added.
d = s.dok_array([1, 0, 2])
check("dok vector + 0", (d + 0).toarray().tolist() == [1, 0, 2])
check("dok vector + 1", (d + 1).toarray().tolist() == (d.toarray() + 1).tolist() == [2, 1, 3])
# SciPy reads an uninitialized value when a product of vectors cancels.
check("cancelling vectors", (R([1, 1]) @ R([1, -1])).item() == 0)
# SciPy raises for DIA sums whose dtypes differ and for DIA products without a common diagonal.
x, y = np.array([[1, 2], [0, 3]], dtype="int8"), np.array([[.5, 0], [0, .5]])
check("dia sum", ((s.dia_array(x) + s.dia_array(y)).toarray() == x + y).all()
      and ((s.dia_array(x) - s.dia_array(y)).toarray() == x - y).all())
check("dia product", (s.dia_array((2, 2)) @ s.dia_array(y)).toarray().tolist() == [[0, 0], [0, 0]])
# SciPy keeps the dtype of an integer LIL or DOK array divided by a scalar, so toarray() truncates the quotients.
a = np.array([[1, 2], [0, 3]])
check("integer quotients", all((lambda q: q.dtype == float and (q.toarray() == a / 2).all())(cls(a) / 2)
                               for cls in (s.lil_array, s.dok_array, s.lil_matrix, s.dok_matrix)))
# nan compares false. SciPy takes >= as the complement of <, so it gives True at a stored nan.
rng = np.random.RandomState(5)
ok = []
for shape in ((2, 3), (50, 60)):
    x, y = (np.where(rng.rand(*shape) < .3, np.nan, np.floor(rng.rand(*shape) * 3)) for _ in range(2))
    for f in ("csr", "csc", "coo", "lil", "dok", "dia"):
        a, b = getattr(s, f + "_array")(x), getattr(s, f + "_array")(y)
        for got, want in ((a >= b, x >= y), (a <= b, x <= y), (a == b, x == y), (a != b, x != y), (a < b, x < y),
                          (a >= 0, x >= 0), (a <= 1, x <= 1), (a != 1, x != 1), (a >= -1., x >= -1), (a > 0, x > 0)):
            ok.append(bool((got.toarray() == want).all()))
check("nan comparisons", len(ok) == 120 and all(ok))
