# Polynomials (B86): np.polynomial's series classes with their domains and windows, complex coefficients,
# integration constants and fits; the legacy routines' complex data, roots of complex polynomials, poly's
# real/complex rule, polyfit's rank cutoff, covariance and warnings, and their argument checks.
# (Values from least squares and eigenvalues are rounded: those are not computed by LAPACK here.)
import warnings

import numpy as np
from numpy.polynomial import Chebyshev, Hermite, HermiteE, Laguerre, Legendre, Polynomial as P

warnings.simplefilter("always")


def r(a, n=8):
    # (rounded, -0.0 made 0.0)
    a = np.asarray(a)
    if a.dtype.kind == "c":
        return repr(np.round(a.real, n) + 0 + 1j * (np.round(a.imag, n) + 0))
    return repr(np.round(a, n) + 0)


def cs(a, n=8):
    # (sorted after rounding, so that ties are ties)
    a = np.asarray(a)
    return r(np.sort_complex(np.round(a.real, n) + 1j * np.round(a.imag, n)), n)


def show(f):
    try:
        out = f()
    except Exception as e:
        print("  %s: %s" % (type(e).__name__, e))
        return
    print(" ", out if isinstance(out, str) else repr(out))


def warned(f):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            out = f()
        except Exception as e:
            out = "%s: %s" % (type(e).__name__, e)
    return out, [(x.category.__name__, str(x.message)) for x in w]


# domain and window: x mapped from the domain to the window before evaluating, the roots mapped back
p = P([0, 1], domain=[0, 4])
print(p(1), p(np.array([0., 2, 4])), p.roots(), repr(p))
print(p.mapparms(), P([1, 2, 3], window=[0, 1])(0.5), P([1, 2, 3], domain=[1, 3], window=[0, 2]).roots())
q = P([1, 2, 3], domain=[0, 4])
print(q.linspace(3), q.convert(), q.convert(domain=[0, 4]).coef, q.deriv(), q.integ())
print(repr(q.copy()), q.has_samecoef(q), q.has_samedomain(P([1])), q.has_samewindow(P([1])))
show(lambda: P([1], domain=[0, 4]) + P([1]))
show(lambda: P([1], window=[0, 4]) * P([1]))
show(lambda: P([1]) + Chebyshev([1]))
print(q + q, q * 2, 2 - q, q ** 2, q // P([1, 1], domain=[0, 4]), q % P([1, 1], domain=[0, 4]))
print(P.identity(domain=[0, 2]), P.basis(2, domain=[0, 2]), P.fromroots([1, 2], domain=[0, 2]))
print(P.cast(Chebyshev([1, 2, 3])), Chebyshev([1, 2, 3]).convert(kind=P), q == P([1, 2, 3], domain=[0, 4]))
x = np.linspace(0, 4, 9)
f = P.fit(x, x ** 2 + 1, 2)
print(f.domain, f.window, r(f.coef), r(f.convert().coef), r(f(x)))
f = P.fit(x, x ** 2 + 1, 2, domain=[-1, 5], window=[0, 1])
print(f.domain, f.window, r(f.coef), r(f.convert().coef))
f = P.fit(x, x ** 2 + 1, [0, 2], domain=[])
print(f.domain, r(f.coef))
c, info = P.fit(x, x ** 2, 1, full=True)
print(r(c.coef), r(info[0]), info[1], r(info[2]), info[3])

# complex coefficients kept: the series classes and the legacy routines
print(repr(P(np.array([1j]))(0)), repr(P([1j, 2])(1 + 1j)), repr(P([1, 1j]).coef), repr(P([1, 1j]).roots()))
print(repr(P([1j, 0, 1]).deriv().coef), repr(P([1j, 2]).integ().coef), repr((P([1j]) * P([1, 1j])).coef))
f = P.fit([0, 1, 2], [1j, 2, 3 + 1j], 1)
print(r(f.coef))
print(repr(np.polyval([1j, 2], 3)), repr(np.polyval([1, 2], 1j)), repr(np.polyval(np.array([1, 2], np.float32), 2)))
print(repr(np.polyint([3j, 2])), repr(np.polyint([1, 2], k=1j)), repr(np.polyder([1j, 2, 3])))
print(repr(np.polydiv([1j, 2, 3], [1, 1])), repr(np.polydiv([1, 2, 3], [1j, 1])))
print(repr(np.polymul([1j, 1], [1, 2])), repr(np.polyadd([1j], [1, 2])), repr(np.polysub([1, 2], [1j])))
print(r(np.polyfit([0, 1, 2], [1j, 2, 3 + 1j], 1)))
c, res, rank, s, rc = np.polyfit([0, 1, 2, 3], [1j, 2, 3 + 1j, 5], 1, full=True)
print(r(c), r(res), rank, r(s), rc)

# roots: a complex companion matrix for complex coefficients
print(repr(np.roots([1, 1j])), cs(np.roots([1, 2j, -3, 4])), repr(np.roots([1, -3, 2])))
print(cs(np.roots(np.array([1, 0, 0, 0, 0, -1], complex))), repr(np.roots([0, 0, 1j, 0, 0])))
print(r(np.roots([1, 0, 1])), repr(np.roots(np.array([1, -3, 2], np.float32))), repr(np.roots([5])))
print(cs(np.linalg.eigvals(np.array([[1, 2j, 0], [3, 4 + 1j, 5], [1j, 0, 2]]))))
print(repr(np.linalg.eigvals(np.array([[0, 1j], [1, 0]]))), np.linalg.eigvals(np.eye(2, dtype=np.complex64)).dtype)
show(lambda: np.linalg.eigvals(np.array([[np.nan, 1j], [1, 0]])))
show(lambda: np.roots([[1, 2]]))

# poly: complex unless the roots are conjugate pairs (compared exactly)
print(repr(np.poly([1e-12j])), repr(np.poly([1j, -1j])), repr(np.poly([1 + 1e-12j, 1 - 1e-12j])), repr(np.poly([1, 2])))
print(repr(np.poly([[1, 0], [0, 2]])), repr(np.poly(np.array([1, 2], np.float32))), repr(np.poly([])))
show(lambda: np.poly([[1, 2, 3]]))

# integration constants, lower bounds and scales
print(repr(P([1]).integ(k=[3]).coef), repr(P([1]).integ(2, k=[1, 2]).coef), repr(P([1, 2]).integ(lbnd=1).coef))
print(repr(P([1, 2]).integ(1, k=2, lbnd=-1).coef), repr(P([1, 2], domain=[0, 2]).integ(k=1).coef))
print(repr(np.polynomial.polynomial.polyint([1, 2], 2, k=[1, 2], lbnd=1, scl=3)))
show(lambda: P([1]).integ(k=[1, 2, 3]))
show(lambda: P([1]).integ(-1))
print(repr(np.polyint([1, 2], 2, k=[3, 4])), repr(np.polyint([1, 2], 3, k=5)), repr(np.polyint([4, 2], 0)))
show(lambda: np.polyint([1], 2, k=[1, 2, 3][:0] + [1, 2][:0]))
show(lambda: np.polyint([1], -1))

# polyfit: the rank cutoff from x's own precision, the RankWarning, and the covariance
x32 = np.array([1, 1 + 2 ** -23], np.float32)
c, res, rank, s, rc = np.polyfit(x32, [0., 1.], 1, full=True)
print(r(c, 4), res, repr(rank), r(s), repr(rc))
print(warned(lambda: r(np.polyfit(x32, [0., 1.], 1), 4)))
print(warned(lambda: r(np.polyfit([1, 1, 1], [1, 2, 3], 2))))
print(warned(lambda: r(np.polyfit([1, 2, 3], [1, 2, 3], 1, rcond=0.9))))
for cv in (True, "unscaled"):
    c, V = np.polyfit([-1, 0, 1, 2], [1, 3, 2, 5], 1, cov=cv)
    print(r(c), r(V))
c, V = np.polyfit([-1, 0, 1], [1, 1, 1], 0, cov=True)
print(r(c), r(V, 12))
c, V = np.polyfit([-1, 0, 1, 2], [[1, 0], [3, 1], [2, 2], [5, 4]], 1, cov=True)
print(r(c), r(V), V.shape)
show(lambda: np.polyfit([1, 2], [1, 2], 1, cov=True))
print(r(np.polyfit([1, 2], [1, 2], 1, cov="unscaled")[1]))
c, V = np.polyfit([0, 1, 2, 3], [1, 2, 0, 3], 1, w=[1, 2, 1, 1], cov=True)
print(r(c), r(V))
show(lambda: np.polyfit([1, 2], [1, 2], -1))
show(lambda: np.polyfit([[1, 2]], [1, 2], 1))
show(lambda: np.polyfit([], [], 1))
show(lambda: np.polyfit([1, 2], [1, 2, 3], 1))
show(lambda: np.polyfit([1, 2], [1, 2], 1, w=[1]))

# the other series: classes, modules and their functions
print(Chebyshev([0, 0, 1])(0), Legendre([0, 0, 1])(0.5), Laguerre([0, 0, 1])(1), Hermite([0, 0, 1])(1), HermiteE([0, 0, 1])(1))
for K in (Chebyshev, Legendre, Laguerre, Hermite, HermiteE):
    k = K([1, 2, 3])
    print(K.__name__, k, repr(k), k.deriv().coef, k.integ().coef, r(k.roots()), k.convert(kind=P).coef, (k * k).coef)
    print(" ", r(K.fit(np.arange(5.), np.arange(5.) ** 2, 2).coef), K.basis(2).convert(kind=P).coef, r(K.fromroots([1, 2]).coef))
from numpy.polynomial import chebyshev as C, hermite as H, hermite_e as HE, laguerre as L, legendre as LG, polynomial as PP
print(C.chebval(0.5, [1, 2, 3]), LG.legval(0.5, [1, 2, 3]), L.lagval(0.5, [1, 2, 3]), H.hermval(0.5, [1, 2, 3]), HE.hermeval(0.5, [1, 2, 3]))
print(C.cheb2poly([1, 2, 3]), C.poly2cheb([1, 2, 3]), r(C.chebpts1(3)), r(C.chebpts2(3)), C.chebadd([1, 2], [1]), C.chebmul([1, 2], [1, 2]))
print(PP.polyval(2, [1, 2, 3]), PP.polyfromroots([1, 2]), PP.polyvander([1, 2], 2), PP.polyval2d(1, 2, [[1, 2], [3, 4]]), PP.polydiv([1, 2, 3], [1, 1]))
print(r(PP.polyfit([0, 1, 2], [1, 3, 7], 2)), PP.polyroots([2, -3, 1]), PP.polyline(1, 2), PP.polycompanion([1, 2, 3]))
print(r(np.polynomial.chebyshev.chebgauss(3)[0]), r(np.polynomial.legendre.leggauss(2)[0]), np.polynomial.polyutils.mapdomain(2, [0, 4], [-1, 1]))

# construction, normalization and printing
show(lambda: P([]))
show(lambda: P([[1, 2]]))
print(repr((P([1, 1]) + P([1, -1])).coef), repr((P([1, 1]) - P([0, 1])).coef), repr(P([1, 0, 0]).coef), repr(P([1, 0, 0]).trim().coef))
print(P([1, 0, 0]).degree(), P([1, 2, 3]).cutdeg(1), P([1, 1e-12]).trim(1e-10), P([1, 2, 3]).truncate(2), len(P([1, 2])))
print(str(P([1, 2])), str(P([1, -2.5, 3], symbol="t")), str(P([1j, 2])), str(Chebyshev([1, 2, 3])), format(P([1, 2]), "ascii"))
print(str(P([1e-9, 1e9, -0.0])), str(P([np.nan, np.inf])), str(P([1, 2], domain=[0, 4])), P([1, 2])._repr_latex_())
np.polynomial.set_default_printstyle("ascii")
print(str(P([1, 2, 3, 4])), str(Legendre([1, 2])))
np.polynomial.set_default_printstyle("unicode")
print(str(P([1, 2, 3, 4])), str(Hermite([1, 2])))
show(lambda: np.polynomial.set_default_printstyle("latex"))
show(lambda: format(P([1]), "x"))
show(lambda: P([1], symbol="1x"))
show(lambda: P([1]) ** -1)
show(lambda: P([1]) // P([0]))

# the legacy routines' inputs and returns
print(repr(np.polymul([], [1])), repr(np.polymul([0, 0, 1], [2])), repr(np.polymul(np.poly1d([1, 2]), [1])), repr(np.poly1d([])))
show(lambda: np.polyder([1], m=-1))
print(repr(np.polyder([1, 2, 3], 0)), repr(np.polyder([1, 2, 3], 5)), repr(np.polyder(np.poly1d([1, 2, 3]))))
# (np.polyfit([0.], [1.], 1) raises LinAlgError in both, but NumPy 2.5.1's LAPACK also prints a DLASCL message to
# stdout there, so it is not compared here)
print(repr(np.polyval(np.poly1d([1, 2]), np.poly1d([1, 0]))), repr(np.polyval([1, 2], [[1, 2]])), repr(np.polyval([], 3)))
print(repr(np.polydiv([1, 2, 3], [2])), repr(np.polydiv([1], [1, 2])), repr(np.polydiv(np.poly1d([1, 2, 1]), [1, 1])))
print(repr(np.polyadd(np.poly1d([1]), [1, 2])), repr(np.polysub([1, 2, 3], [1, 2, 3])), repr(np.polyadd([1, 2], np.array([1], np.int8))))
show(lambda: np.poly1d([[1, 2]]))

# complex eigenvalues as LAPACK's zgeev orders them (unsorted), at extreme scales too
print(r(np.roots([1, 1 + 1j, -2 + 1j, 2 + 2j, 1 - 2j]), 6), r(np.roots([1, 2j, -3, 4]), 6))
print(r(np.linalg.eigvals(np.array([[0, 1e-300j], [1e-300j, 0]])) * 1e300, 6), r(np.roots([1, 0, 1e-320j]) * 1e160, 6))
print(r(np.linalg.eigvals(1e300j * np.array([[0, 1, 0], [0, 0, 1], [1, 0, 0]])) / 1e300, 6))
# least squares: cutoffs as LAPACK's (0 or less, 1 or more: machine precision), pairs kept together, dtypes, checks
print(r(np.linalg.lstsq(np.array([[1j, 1j], [0j, 0j]]), np.array([1j, 0j]), rcond=-1)[0]))
print(np.linalg.lstsq(np.array([[1., 1], [0, 0]]), np.array([1., 0]), rcond=-1)[2], np.linalg.lstsq(np.array([[2.], [0]]), np.array([1., 1]), rcond=2))
c, res, rank, s, rc = np.polyfit([1j, 2j, 3j], [1, 2, 3], 1, rcond=2, full=True)
print(r(c), rank, r(s), rc)
a = np.array([[1 - 1j, -1 - 2j], [3 - 2j, -2 - 3j]])
x1, x2 = np.linalg.lstsq(a, np.array([1 + 2j, 2 - 1j]), 0.1)[0], np.linalg.lstsq(a, np.array([-2 + 1j, 1 + 2j]), 0.1)[0]
print(r(x1), r(x2), r(x2 - 1j * x1))
for t in (np.linalg.lstsq(np.eye(2, dtype=np.float32), np.array([1j, 2], dtype=np.complex64)),
          np.linalg.lstsq(np.eye(2, dtype=np.float32), np.array([1, 2], dtype=np.float32))):
    print(t[0].dtype, t[1].dtype, t[3].dtype)
show(lambda: np.linalg.lstsq(np.array([[1j]]), 1j))
show(lambda: np.linalg.lstsq(np.eye(2, dtype=complex), np.ones((2, 2, 1), complex)))
show(lambda: np.linalg.lstsq(np.eye(2), np.ones(3)))
print(np.linalg.lstsq(np.array([[1e-320j], [0j]]), np.array([0j, 1e-10j]))[1:], np.linalg.lstsq(np.array([[1e-320], [0.]]), np.array([0., 1e-10]))[1:])
x32 = np.arange(4, dtype=np.float32)
print(r(np.polyfit(x32, x32, 1, w=[1, 2, 1, 1]), 6), np.polyfit(x32, x32, 1, w=[1, 2, 1, 1]).dtype)
for f in (PP.polyfit, C.chebfit, LG.legfit, L.lagfit, H.hermfit, HE.hermefit):
    print(f(x32, x32, 1).dtype, end=" ")
print()
print("polynomial" in dir(np), str(P([1 + 2j, -1j, -2 - 3j, 1 + 1j])))

# least squares computed in double precision (float32 too: its cutoff), each right-hand side scaled on its own,
# residuals in range though x overflows; and a companion matrix whose root order needs LAPACK's arithmetic
d32 = np.array([1, 1e-8], dtype=np.float32)
print(np.linalg.lstsq(np.diag(d32), d32)[:3], np.linalg.lstsq(np.diag(d32), d32, rcond=-1)[2])
print(np.linalg.lstsq(np.diag(d32).astype(np.complex64), d32.astype(np.complex64))[:3])
x3 = np.array([1, 1 + 2 ** -23, 1 + 2 ** -22], np.float32)
print(PP.polyfit(x3, [0, 1, 2], 1, rcond=-1, full=True)[1][1])
print(np.linalg.lstsq(np.array([[1.0]]), np.array([[1e300, 1e-300]]))[0], np.linalg.lstsq(np.array([[1j]]), np.array([[1e300j, 1e-300j]]))[0])
print(np.linalg.lstsq(np.array([[1e-100j], [0j]]), np.array([1e300j, 0j]))[1], np.linalg.lstsq(np.array([[1e-100], [0.]]), np.array([1e300, 0.]))[:2])
print(r(np.roots([1, 3 + 1j, -2 - 1j, -2 - 2j, -2 - 3j, -3 + 3j, 0j, 1 - 3j]), 6))

# least squares with b in range left unscaled (a residual 1 beside a 1e200, a 1e-150 part beside a 1e200 one),
# a kept subnormal singular value divided by, not inverted; complex eigenvalues of entries near overflow
print(np.linalg.lstsq([[1.], [0.]], [1e200, 1.])[1], np.linalg.lstsq([[1j], [0j]], [1e200j, 1j])[1])
print(np.linalg.lstsq([[1 + 0j]], [1e200 + 1e-150j])[0], np.linalg.lstsq([[1.]], [1e200 + 1e-150j])[0])
d = np.array([1., 1e-310])
print(np.linalg.lstsq(np.diag(d), d, rcond=5e-311)[:3], np.linalg.lstsq(np.diag(d).astype(complex), d.astype(complex), rcond=5e-311)[0])
print(np.linalg.eigvals(np.array([[1.4e308 + 1.4e308j]])), np.linalg.eigvals(np.array([[1.4e308 + 1.4e308j, 1], [1, 0]])))
print(np.linalg.eigvals(np.array([[1e308 + 1e308j, 1e308], [1j, 2]])))
for bb in ([1, np.inf, 2], [1, np.nan, 2], [1, 1j * np.inf, 2]):
    print(np.linalg.lstsq(np.array([[1., 2], [3, 4], [5, 7]]), np.array(bb))[:2], np.linalg.lstsq(np.ones((3, 2)), np.array(bb))[:2])
# (review 4: a pair of complex singular values one of which the SVD rounds to 0; a complex residual that b - a x
# would swamp with rounding; a zero matrix with a nonfinite b; a NaN cutoff, which drops nothing)
print(r(np.linalg.lstsq([[1j, 1j], [1e-16j, -1e-16j]], [0j, 1e-16j], rcond=1e-16 / 10)[0]))
print(np.linalg.lstsq([[9j], [0j]], [1e200j, 1j])[1], np.linalg.lstsq([[9.], [0.]], [1e200j, 1j])[1], np.linalg.lstsq([[0j], [0j]], [1j, np.inf])[:3], np.linalg.lstsq([[0.], [0.]], [1., np.nan])[:3])
print(np.linalg.lstsq(np.diag([1 + 0j, 1e-18]), [1 + 0j, 1e-18], rcond=np.nan)[:3], np.linalg.lstsq(np.diag([1., 1e-18]), [1., 1e-18], rcond=np.nan)[:3])
# (review 5: a pair member lost to rounding signed as the pair's other member, so that x isn't reversed; an
# inconsistent system whose residual lies at b's rounding level isn't reported as a perfect fit (the minimum,
# about 2.1e30, isn't computable from b's rounding: NumPy 5.2e30, Sagebrush 2.9e30); a NaN cutoff's kept zero
# singular value: the residual from the orthogonal transformation, as LAPACK's)
print(r(np.linalg.lstsq([[1j, -2j], [1e-17j, 3e-17j]], [0j, 1e-17j], rcond=1e-19)[0]))
res = np.linalg.lstsq([[6 + 6j], [7 + 7j]], [6 * 2.**100 * 1j, 7 * (2.**100 + 2.**48) * 1j])[1]
print(res.shape, bool(1e30 < res[0] < 1e31))


def quiet(f):
    # (OpenBLAS's xerbla prints LAPACK's illegal-value message (dlascl's, for a zero singular value at a NaN cutoff)
    # to the C stdout: kept out of the compared output)
    import sys
    if sys.implementation.name != "cpython":
        return f()
    import ctypes, os
    sys.stdout.flush()
    fd, nul = os.dup(1), os.open(os.devnull, os.O_WRONLY)
    os.dup2(nul, 1)
    try:
        return f()
    finally:
        ctypes.CDLL(None).fflush(None)
        os.dup2(fd, 1)
        os.close(fd)
        os.close(nul)


for aa, bb in (([[1., 1.], [0., 0.], [0., 0.]], [1., 2., 3.]), ([[1., 0.], [0., 0.], [0., 0.]], [1., 1., 1.]), ([[1j, 1j], [0j, 0j], [0j, 0j]], [1j, 2, 3j])):
    print(quiet(lambda: np.linalg.lstsq(aa, bb, rcond=np.nan))[1:3])
# (review 6: LAPACK's QR residual with no column scaled that needn't be, so that b's small entries don't
# underflow; for a complex a, from the complex QR, whose rows below a's n differ from the real form's where a
# column of a is 0)
print(np.linalg.lstsq([[9j], [0j]], [1e200j, 1e-125j])[1:3])
for aa, bb in (([[1j, 0j], [0j, 0j], [0j, 0j]], [1j, 2, 3]), ([[1 + 1j, 0j], [2 - 1j, 0j], [1j, 0j]], [1, 2j, 3 - 1j])):
    res = quiet(lambda: np.linalg.lstsq(aa, bb, rcond=np.nan))
    print(r(res[1]), res[2])
