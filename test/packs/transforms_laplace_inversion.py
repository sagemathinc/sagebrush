# scipy.signal's partial fractions (engine/algo-transforms-laplace-inversion) against SciPy 1.18.1, whose output is
# transforms_laplace_inversion.expected.  From the row "exact" on the rows are ours alone: there the right values follow from the formulas beside
# them (SciPy misses them, or has no such function), or they are promises about memory, errors and a missing kernel.
import sys
import numpy as np
from scipy.signal import residue, residuez, unique_roots

nan = float("nan")


def number(z):
    z = complex(z)
    x, y = (0.0 if abs(v) < 1e-9 * (1 + abs(z)) else v for v in (z.real, z.imag))
    return f"{x:.7g}" + (f"{y:+.7g}j" if y else "")


def show(tag, f, *args, **more):
    before = [np.array(a) for a in args[:2]]
    try:
        r, p, k = f(*args, **more)
    except Exception as e:
        return print(tag, type(e).__name__, e)
    assert all(np.array_equal(x, np.array(y), equal_nan=x.dtype.kind == "f") for x, y in zip(before, args))
    # (poles of one magnitude come in the order of rounding errors: here by their digits)
    order = sorted(range(len(p)), key=lambda i: (round(abs(p[i]), 7), round(p[i].real, 7), round(p[i].imag, 7), i))
    print(tag, f.__name__, r.dtype, p.dtype, k.dtype, *(f"{number(r[i])}@{number(p[i])}" for i in order), "|", *map(number, k))


for f in (residue, residuez):
    show("simple", f, [1, 2], [1, 3, 2])
    show("improper", f, [1, 2, 3, 4], [2, 3, -2])
    show("double", f, [1., 0, 3], [1, 4, 5, 2])
    show("triple", f, [2, 1], [1, 3, 3, 1])
    show("complex pair", f, [1, 0], [1, 2, 5])
    show("complex", f, [1j, 2], [1, 3 - 1j, 2])
    show("with zeros", f, [1, 2, 3, 0], [1, 5, 6, 0])
    show("Chebyshev", f, [0.02, 0.08, 0.12, 0.08, 0.02], [1., -1.5, 1.6, -0.9, 0.3])
    show("no poles", f, [1, 2, 3], [2])
    show("b = 0", f, [0, 0], [1, 3, 2])
    show("b empty", f, [], [1, 2])
    show("numbers", f, 3, 4)
    show("float32", f, np.array([1, 2], np.float32), np.array([1, 2.5, 1.5], np.float32))
    show("int32, strided", f, np.arange(1, 7, dtype=np.int32)[::2], np.arange(1, 9)[::-2])
    show("tuple, bool", f, (True, False, True), (1, 7, 12))
    fixed = np.array([1., 3, 2])
    fixed.flags.writeable = False
    show("read-only", f, fixed, fixed)
    for how in ("avg", "mean", "min", "maximum"):
        show(f"within tol, {how}", f, [1, 2, 3], [1, 8, 17, 10], tol=1.5, rtype=how)
    show("tol 0", f, [1], [1, 3, 2], 0)
    show("NaN in b", f, [nan], [1, 2])
    show("NaN in a", f, [1], [1, nan])
    show("a = 0", f, [1], [0, 0])
    show("a empty", f, [1], [])
    show("rtype", f, [1], [1, 3, 2], 1e-3, "median")
    show("text", f, [1], [1, 3, 2], "a")
show("a[0] = 0", residuez, [1], [0, 1, 2])
show("a[0] = 0", residue, [0, 1], [0, 1, 2])

for args in (([0, 1.3, 1.31, 2.8, 1.25, 2.2, 10.3], 2e-2, "avg"), ([],), ([1, 2, 1],), ([1 + 1j, 1 + 1.0001j], 1e-3, "max"), ([1 + 1j, 1 + 1.0001j],),
             ([3, 2, 1], 1, "max"), (np.array([1, 1, 2], np.float32),), ([1, 2], 1, "mode"), ([nan, 1],), (3,)):
    try:
        u, m = unique_roots(*args)
        print("unique_roots", u.dtype, m.dtype, u.tolist(), m.tolist())
    except Exception as e:
        print("unique_roots", type(e).__name__, e)

# ---- exact: poles -1, ..., -12, F = 1/prod(s + k), the residue at -k being (-1)^(k-1)/((k-1)! (12-k)!); numpy.roots has them to 3 digits
from math import factorial
r, p, k = residue([1.], np.poly(-np.arange(1., 13)))
want = np.array([(-1) ** (j - 1) / (factorial(j - 1) * factorial(12 - j)) for j in range(1, 13)])
print("exact: 12 poles", np.abs(p + np.arange(1, 13)).max() < 1e-14, np.abs(r / want - 1).max() < 1e-14)
# one pole of order 10, where numpy.roots has ten, up to 0.05 away; (s + 1 + 1)/(s + 1)^10
r, p, k = residue([1, 2], np.poly([-1.] * 10))
print("order 10", p.tolist() == [-1] * 10, r.tolist() == [0] * 8 + [1, 1], k.tolist())
r, p, k = residuez([1.], np.poly([.5] * 8))
print("order 8 in 1/z", p.tolist() == [.5] * 8, r.tolist() == [0] * 7 + [1])
# of a real function, poles and residues come in exact conjugate pairs or are real, also where rounding has moved them far
r, p, k = residue([1.], np.poly(-np.sqrt(np.arange(1., 18))))
print("pairs", *(np.array_equal(np.sort_complex(x), np.sort_complex(np.conj(x))) for x in (p, r)), np.count_nonzero(p.imag) % 2)
# s^61/(s^60 - 1): 60 poles on a circle, residues p^2/60
r, p, k = residue([1.] + [0] * 61, [1.] + [0] * 59 + [-1.])
print("60 poles", np.abs(r - p ** 2 / 60).max() < 1e-16, np.array_equal(np.sort_complex(p), np.sort_complex(np.conj(p))), k.tolist())
# 100 poles, more than the pack once allowed
r, p, k = residue([1.], [1.] + [0] * 99 + [-1.])
print("100 poles", np.abs(r - p / 100).max() < 1e-16)
for f in (lambda: residue([[1, 2]], [1, 2]), lambda: residuez([1], [1, 2], nan), lambda: residue([1.], [1.] + [0] * 960 + [1.])):
    try:
        f()
    except Exception as e:
        print(type(e).__name__, e)

# memory: a call that starts has what it needs.  Its heap may grow by no more than the kernel said, and a call refused in another
# module, which has run before, gives back what this one had grown to: each of these runs in no more than that
import _skltree
from _packs import transforms_laplace_inversion as side
from scipy.cluster.hierarchy import linkage
linkage([[0.], [1.], [3.]])


r = np.random.default_rng(1)
late = 0
for f in (lambda: residue(np.ones(20000), [1., .8, .15]),
          lambda: side._fractions([1.], -np.arange(1., 951), [1] * 950),
          lambda: side._fractions([1.], -np.arange(1., 101), [4] * 100),
          lambda: side._fractions(r.normal(size=300), [.5], [300])):
    _skltree._test_bound(1)
    try:
        linkage([[0.], [1.], [3.]])
        print("not refused")
    except MemoryError:
        pass
    _skltree._test_bound(None)
    try:
        f()
    except MemoryError:
        late += 1
print("refused after the start:", late)

# without the kernels' files: what needs none works
sys.modules["_packs"] = None
print(unique_roots([1, 1, 2])[1].tolist())
try:
    residue([1], [1, 2])
except ImportError:
    print("ImportError")
