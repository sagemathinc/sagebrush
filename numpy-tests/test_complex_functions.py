# The complex loops of the elementary functions: log2, log10, log1p, exp2, expm1, tan, the inverse and the hyperbolic
# functions, and exp, log, sin, cos and sqrt beside them. Values to 11 digits (4 in complex64), as the last ones depend
# on the C library; infinities, NaNs and the signs of zeros exactly; which errors np.errstate reports; dtypes, out=,
# where=, dtype= and scalars, as NumPy 2.5.1. log1p near 0, where NumPy's loses the digits, is in
# design/python-deviations.md.
import math
import random
import numpy as np

NAMES = ("log2 log10 log1p expm1 exp2 arcsin arccos arctan arcsinh arccosh arctanh sinh cosh tanh tan sin cos exp log "
         "sqrt").split()
inf, nan = math.inf, math.nan
OFF = dict(divide="ignore", over="ignore", under="ignore", invalid="ignore")


def part(x, digits):
    return repr(x) if x == 0 or x != x or abs(x) == inf else "%.*g" % (digits, x)


def text(z, digits):
    return part(z.real, digits) + "," + part(z.imag, digits)


r = random.Random(20261228)
points = []
while len(points) < 60:
    k = r.choice([1, 1, 3, 10, 30, 1e-3, 1e4])
    z = complex(r.uniform(-k, k), r.uniform(-k, k))
    if abs(z) > 1e-2 and abs(abs(z + 1) - 1) > 1e-2 and abs(abs(z) - 1) > 1e-2:
        points.append(z)
print("== values")
with np.errstate(**OFF):
    for n in NAMES:
        for z, w in zip(points, getattr(np, n)(np.array(points)).tolist()):
            print(n, z, text(w, 11))
        few = [z for z in points if abs(z) < 20][:12]
        w = getattr(np, n)(np.array(few, np.complex64))
        print(n, w.dtype, *[text(x, 4) for x in w.tolist()])

print("== the branch cuts, zeros, infinities and NaNs")
edges = [0.0, -0.0, 1.0, -1.0, 2.0, -745.0, 1e200, inf, -inf, nan]
with np.errstate(**OFF):
    for n in NAMES:
        for a in edges:
            print(n, a, *[text(w, 11) for w in getattr(np, n)(np.array([complex(a, b) for b in edges])).tolist()])

print("== the errors reported")
for n in NAMES:
    for a in edges:
        got = []
        for b in edges:
            s = ""
            for k in ("divide", "over", "invalid"):
                with np.errstate(**dict(OFF, **{k: "raise"})):
                    try:
                        getattr(np, n)(np.array([complex(a, b)]))
                    except FloatingPointError as e:
                        s += k[0]
            got.append(s or "-")
        print(n, a, *got)
for f in (lambda: np.log2(np.array([0j])), lambda: np.arctanh(np.array([1 + 0j])), lambda: np.sinh(np.array([800 + 1j])),
          lambda: np.tan(np.array([complex(inf, 1)])), lambda: np.cosh(np.complex128(1e4))):
    with np.errstate(all="raise"):
        try:
            print(f())
        except FloatingPointError as e:
            print(e)

print("== calls")
z = np.array([[0.5 + 2j, -3j, 1.25], [4 - 1j, -2, 0.75j]])


def show(label, x):
    print(label, type(x).__name__, x.dtype, x.shape, *[text(complex(w), 11 if x.dtype == np.complex128 else 4) for w in np.ravel(x)])


for n in NAMES[:15]:
    f = getattr(np, n)
    show(n + " scalar", f(np.complex64(0.5 + 2j)))
    show(n + " number", f(0.5 + 2j))
    show(n + " list", f([0.5 + 2j, 3]))
    show(n + " transposed", f(z.T))
    print(n, f(z.T).flags.f_contiguous, f(np.zeros((0, 2), complex)).shape)
    show(n + " slice", f(z[:, ::-2]))
    show(n + " dtype", f([0.25, 0.5], dtype=np.complex128))
    show(n + " dtype", f(z, dtype=np.complex64, casting="same_kind"))
    out = np.full((2, 3), 7 + 0j)
    print(n, f(z, out=out, where=z.real > 0) is out)
    show(n + " where", out)
    try:
        f(z, out=np.empty((2, 3)))
    except TypeError as e:
        print(type(e).__name__, e)
    show(n + " matrix", f(np.matrix(z)))
    np.testing.assert_allclose(f(z.astype(np.complex64)), f(z), rtol=1e-5)
for n in ("cbrt", "deg2rad", "logaddexp", "arctan2"):
    try:
        print(getattr(np, n)(*[z] * getattr(np, n).nin))
    except TypeError as e:
        print(type(e).__name__, e)
