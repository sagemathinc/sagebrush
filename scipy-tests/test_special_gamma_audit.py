# gammaln, gammasgn, loggamma and rgamma against SciPy to the last bit: Cephes's lgam_sgn and gammasgn and
# xsf's complex loggamma and rgamma, as lib/scipy/_xsf_gamma.py ports them.  Compared exactly: the real
# functions over poles and their neighbours, the negative roots of log|Gamma|, the reflection region below
# -34, the polynomial ranges, the asymptotic ranges past 13, 1000 and 1e8 and the overflow past 2.556348e305;
# the audit's witnesses; complex points in every region of xsf's loggamma (Stirling's series, the recurrence,
# the Taylor series about 1 and 2, the reflection formula, the conjugate half plane), with signed zeros,
# subnormal parts and nonfinite parts; dtypes and shapes.  Compared to 1e-15 by check(): grids over the
# complex regions, since a value whose computation passes glibc's sin, cos or atan2 at an argument where
# glibc's last bit is not the correctly rounded one (Sagebrush's are) can differ in its last bit (about 0.2%
# of random points).  (Real rgamma, Cephes's rgamma, is not part of this port.)
import math
import numpy as np
import scipy.special as sp
from _check import check


def nb(x, k):
    out = []
    a = b = x
    for _ in range(k):
        a = math.nextafter(a, math.inf)
        b = math.nextafter(b, -math.inf)
        out += [b, a]
    return out


REAL = [0.0, -0.0, 5e-324, -5e-324, 1e-310, 1e-300, -1e-300, 1e-9, -1e-9, 0.5, -0.5, 1.0, 1.5, 2.0, 2.5, 3.0,
        12.999999999999998, 13.0, 33.5, -33.5, 34.0, -34.0, -34.5, -35.25, 100.5, 171.6, 171.7, -171.5, -190.5,
        999.9999999999999, 1000.0, 1e8, 100000000.00000001, 1e9, 2.556348e305, 2.5563480000000004e305, 1e306,
        1.7976931348623157e308, -1e15 - 0.5, -2.0 ** 31 - 0.5, -2.0 ** 40 - 0.5, -4503599627370495.5,
        math.inf, -math.inf, math.nan]
for k in range(0, 41, 3):
    REAL += nb(-float(k), 2) + [-k - 0.5, -k - 0.25, -k - 1e-9]
# (near the roots of log|Gamma(x)| = 0 below 0, where lgam's cancellation shows)
for r in [-2.4570247382208006, -2.7476826467274127, -3.1435636546591161, -3.9552942848585138]:
    REAL += [r] + nb(r, 3)
REAL += [-200.0 + 0.37 * i for i in range(0, 1081, 7)]
REAL += [10.0 ** (0.5 * i) for i in range(-20, 617, 11)]

xr = np.array(REAL)
with np.errstate(all="ignore"):
    for name in ("gammaln", "gammasgn", "loggamma"):
        f = getattr(sp, name)
        for x, y in zip(REAL, f(xr).tolist()):
            print(name, repr(x), repr(y))

# the audit's witnesses
print(repr(sp.rgamma(-160.5 + 3.709451259898305j)))
print(repr(sp.gammaln(-2.4570247382208006)))
print(repr(sp.rgamma(1 + 5e-324j)))
print(repr(sp.rgamma(complex(-math.inf, 0.0))))
print(repr(sp.gammasgn(-0.5)))

CPLX = [complex(-160.5, 3.709451259898305), complex(1, 5e-324), complex(1, -5e-324), complex(2, 5e-324),
        0j, complex(-0.0, 0.0), complex(0.0, -0.0), complex(-1, 0), complex(-1, -0.0), complex(-1, 1e-300),
        complex(-0.5, 0), complex(-0.5, -0.0), complex(0.5, 0), complex(1, 0), complex(2, 0), complex(1.1, 0.1),
        complex(1.9, -0.1), complex(2.15, 0.05), complex(0.85, -0.05), complex(7.0, 0.5), complex(7.000000000000001, 0.5),
        complex(0.5, 7.0), complex(0.5, 7.000000000000001), complex(0.1, 1), complex(0.09999999999999999, 1),
        complex(-3.5, 1e-12), complex(-3.5, -1e-12), complex(-170.5, 0.5), complex(-171.5, 2.0), complex(-200.5, 1),
        complex(1e300, 1e300), complex(-1e300, 1e-300), complex(1e-300, 1e300), complex(3, 1e308),
        complex(math.inf, 0), complex(-math.inf, 1), complex(0, math.inf), complex(1, -math.inf),
        complex(math.nan, 0), complex(0, math.nan), complex(math.inf, math.nan)]
xc = np.array(CPLX)
with np.errstate(all="ignore"):
    for name in ("loggamma", "rgamma"):
        f = getattr(sp, name)
        for z, w in zip(CPLX, f(xc).tolist()):
            print(name, repr(z), repr(w))

# grids over the regions, by check(): a few of their values pass glibc's atan2 where it is not correctly
# rounded (Sagebrush's is), so those differ from SciPy's in the last bit
GRID = [complex(-8.0 + 1.3 * i, -8.0 + 1.1 * j) for i in range(13) for j in range(15)]
GRID += [complex(1.0 + 0.04 * i, 0.03 * j) for i in range(-4, 5) for j in range(-5, 6)]
GRID += [complex(2.0 + 0.04 * i, 0.03 * j) for i in range(-4, 5) for j in range(-5, 6)]
GRID += [complex(-60.0 + 9.7 * i, -40.0 + 13.3 * j) for i in range(15) for j in range(7)]
with np.errstate(all="ignore"):
    for name in ("loggamma", "rgamma"):
        w = getattr(sp, name)(np.array(GRID))
        check(name + " grid, real parts", w.real, 1e-15)
        check(name + " grid, imaginary parts", w.imag, 1e-15)

# dtypes, shapes and refusals
for label, fn in [
    ("gammasgn float32", lambda: sp.gammasgn(np.float32(-2.5))),
    ("gammasgn int array", lambda: sp.gammasgn(np.array([-3, -2, 0, 1, 5]))),
    ("gammasgn 2-d", lambda: sp.gammasgn(np.array([[-0.5, -1.5], [-2.5, 0.5]]))),
    ("gammasgn bool", lambda: sp.gammasgn(True)),
    ("gammasgn list", lambda: sp.gammasgn([-0.0, 0.0, -np.inf, np.inf])),
    ("gammasgn empty", lambda: sp.gammasgn(np.array([]))),
    ("gammasgn complex", lambda: sp.gammasgn(1j)),
    ("gammaln float32", lambda: sp.gammaln(np.float32(-2.4570247))),
    ("gammaln int64 array", lambda: sp.gammaln(np.arange(-2, 4))),
    ("loggamma complex64", lambda: sp.loggamma(np.complex64(-2.5 + 0.5j))),
    ("rgamma complex64", lambda: sp.rgamma(np.complex64(-2.5 + 0.5j))),
    ("rgamma complex array", lambda: sp.rgamma(np.array([[1 + 1j, -1 + 0j], [-2.5 - 1e-20j, 3j]]))),
]:
    try:
        v = fn()
        a = np.asarray(v)
        print(label, type(v).__name__, a.dtype, list(a.shape), repr([complex(x) if a.dtype.kind == "c" else float(x) for x in a.ravel()]))
    except Exception as e:
        print(label, "raises", type(e).__name__)
print("gammasgn" in sp.__all__)
import numpy as np, scipy.special as sp
for h in ["341200000000f87f", "010000000000f0ff", "000000000000f87f"]:
    a = np.frombuffer(bytes.fromhex(h), dtype="<f8")
    print(h, [f(a).tobytes().hex() for f in (sp.gammasgn, sp.gammaln, sp.loggamma)], sp.gammasgn(a[0]).tobytes().hex() if hasattr(sp.gammasgn(a[0]),'tobytes') else '')
    a32 = np.frombuffer(bytes.fromhex(h[8:]), dtype="<f4")
    print(' f32', [f(a32).tobytes().hex() for f in (sp.gammasgn, sp.gammaln, sp.loggamma)])
b = np.frombuffer(bytes.fromhex("341200000000f87f"+"000000000000e03f"), dtype="<f8")
print([f(b).tobytes().hex() for f in (sp.gammasgn, sp.gammaln)])
print([sp.gammasgn(x) for x in (-2147483648.25, -2147483647.5, -4503599627370495.5, -1e300, -171.5)])
# float32 signalling NaNs: gammaln and loggamma return them quiet (SciPy's float32 loops compute in double),
# gammasgn returns them unchanged; float64 signalling NaNs come back unchanged from all three
for h in ["0100807f", "010080ff", "ffff807f", "0100a07f"]:
    a32 = np.frombuffer(bytes.fromhex(h + "0000c03f"), dtype="<f4")
    print(h, [f(a32).tobytes().hex() for f in (sp.gammasgn, sp.gammaln, sp.loggamma)],
          [np.asarray(f(a32[0])).tobytes().hex() for f in (sp.gammasgn, sp.gammaln, sp.loggamma)])
a = np.frombuffer(bytes.fromhex("010000000000f07f" + "0abc00000000f0ff"), dtype="<f8")
print([f(a).tobytes().hex() for f in (sp.gammasgn, sp.gammaln, sp.loggamma)])
