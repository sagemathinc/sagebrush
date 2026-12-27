"""gallery, MATLAB's test matrices (lib/_matlab_fn/__init__.py: a file for each area, loaded at its first call).

The definitions are those of gallery's documentation page.  Where the page gives a matrix only in words, the entries
come from what N. J. Higham published about it, as written beside the family here:
- "TMT": N. J. Higham, The Test Matrix Toolbox for MATLAB (Version 3.0), Numerical Analysis Report 276, Manchester,
  1995: its text and the documentation it prints;
- a paper or web page named there.
A family whose entries neither gives is refused (_OPEN).  The random families have the documented distribution or
property, by constructions derived here: their numbers aren't MATLAB's.

A handler h(nargout, a, g) gets the arguments after the family's name and returns a matrix M[i, j] (or a sparse one, or
a list of outputs); g notes whether an argument that isn't a size or an option is single, as the result then is.
"""

import math as _math

import numpy as np

import _matlab as _m
from _matlab import _arr, _err, _finish, _farr, _isnumlike, _istext, _numel, _real_scalar, _text, Sparse
from _matlab_fn import bi

_F = {}  # family -> (handler, fewest arguments, most arguments, most outputs)

_OPEN = {
    "binomial": "its documentation gives a property of the matrix, not its entries",
    "chebspec": "its documentation leaves the order of the points, and so the signs, open",
    "condex": "its documentation names the counterexamples without their entries",
    "dorr": "its documentation gives properties of the matrix, not its entries",
    "dramadah": "its documentation doesn't give the entries for every size",
    "integerdata": "MATLAB's numbers for a seed can't be reproduced; use rng and randi",
    "invol": "its documentation doesn't give the scaling of the Hilbert matrix",
    "normaldata": "MATLAB's numbers for a seed can't be reproduced; use rng and randn",
    "smoke": "its documentation leaves the order of the roots of unity on the diagonal open",
    "uniformdata": "MATLAB's numbers for a seed can't be reproduced; use rng and rand",
}


class _G:
    """one call: the family's name, for messages, and the result's class"""

    def __init__(self, name):
        self.name, self.single = name, False

    def err(self, msg):
        return _err('gallery("%s"): %s' % (self.name, msg))

    def refuse(self, msg):
        return self.err(msg + " is not supported in Sagebrush.")

    def n(self, v, what="n", least=0):
        """a size or an option: an integer"""
        x = _real_scalar(v, what)
        if x != _math.floor(x) or x < least:
            raise self.err("%s must be an integer, at least %d." % (what, least))
        return int(x)

    def size(self, v):
        """n, or [m n]"""
        if _isnumlike(v) and _numel(v) == 2:
            a = _arr(v).reshape(-1)
            return self.n(a[:1].reshape(1, 1), "size"), self.n(a[1:].reshape(1, 1), "size")
        n = self.n(v)
        return n, n

    def flag(self, v, what, values):
        x = _real_scalar(v, what)
        if x not in values:
            raise self.err("%s must be %s." % (what, ", ".join(["%d" % k for k in values[:-1]]) + " or %d" % values[-1]))
        return int(x)

    def full(self, v, what):
        """numeric data as M[i, j] in double (complex) precision; notes its class"""
        if not _isnumlike(v) or _istext(v):
            raise self.err("%s must be numeric." % what)
        if _m.class_(v) == "single":
            self.single = True
        a = _farr(v)
        if a.ndim != 2:
            raise self.err("%s must be a scalar, a vector or a matrix." % what)
        return a.T.astype(np.complex128 if a.dtype.kind == "c" else np.float64)

    def vec(self, v, what="the argument"):
        a = self.full(v, what)
        if 1 not in a.shape and a.size:
            raise self.err("%s must be a vector." % what)
        return a.reshape(-1)

    def vec_or_n(self, v, what="the argument"):
        """a vector; a scalar n stands for 1:n"""
        x = self.vec(v, what)
        return _upto(self.n(v)) if x.size == 1 else x

    def num(self, v, what):
        x = self.vec(v, what)
        if x.size != 1:
            raise self.err("%s must be a scalar." % what)
        return x[0]

    def real(self, v, what):
        x = self.num(v, what)
        if isinstance(x, np.complexfloating) and x.imag != 0 or not np.isfinite(x):
            raise self.err("%s must be real and finite." % what)
        return float(x.real)


def _family(name, lo, hi, outs=1):
    def deco(f):
        _F[name] = (f, lo, hi, outs)
        return f
    return deco


def _opt(a, k, default=None):
    return a[k] if len(a) > k else default


def _upto(n):
    return np.arange(1, n + 1, dtype=np.float64)


def _ij(m, n=None):
    """the row and column numbers, from 1, as integers that broadcast to an m-by-n matrix"""
    n = m if n is None else n
    return np.arange(1, m + 1, dtype=np.int64).reshape(-1, 1), np.arange(1, n + 1, dtype=np.int64).reshape(1, -1)


def _cospi(p, q):
    """cos(pi p/q) for integers, q > 0: by symmetry from an angle in [0, pi/4], so that 0, 1/2 and 1 are exact"""
    r = np.mod(p, 2 * q)
    r = np.minimum(r, 2 * q - r)
    neg = 2 * r > q
    r = np.where(neg, q - r, r)
    c = np.where(4 * r > q, np.sin(np.pi * ((q - 2 * r) / (2.0 * q))), np.cos(np.pi * (r / float(q))))
    c = np.where(3 * r == q, 0.5, c)
    return np.where(neg, -c, c)


def _sinpi(p, q):
    return _cospi(q - 2 * p, 2 * q)


def _uniform(n):
    return np.array(_m._rng[0].random_sample(n), dtype=np.float64) if n else np.zeros(0)


def _randn(m, n):
    return _farr(_m._B["randn"].f(1, float(m), float(n))).T


def _sparse(m, n, rows, cols, vals):
    import _matlab_sparse as sp
    return sp.make(m, n, rows, cols, vals)


def _dense(x):
    return np.array(x, dtype=np.complex128 if np.asarray(x).dtype.kind == "c" else np.float64)


# ------------------------------------------------------------------ given by a formula on the page

@_family("cauchy", 1, 2)
def _cauchy(nargout, a, g):
    x = g.vec_or_n(a[0], "x")
    y = g.vec_or_n(a[1], "y") if len(a) > 1 else x
    if x.size != y.size:
        raise g.err("x and y must have the same length.")
    with np.errstate(all="ignore"):
        return 1.0 / (x.reshape(-1, 1) + y.reshape(1, -1))


@_family("chebvand", 1, 2)
def _chebvand(nargout, a, g):
    x = g.vec(a[-1], "x")
    if x.size == 1:
        n = g.n(a[-1])
        # (n equally spaced points on [0, 1]; the page doesn't say which one a single point is)
        if n == 1:
            raise g.refuse("a scalar x of 1, one point on [0, 1],")
        x = np.arange(n, dtype=np.float64) / max(n - 1, 1)
    m = g.n(a[0], "m") if len(a) > 1 else x.size
    T = np.ones((m, x.size), dtype=x.dtype)
    if m > 1:
        T[1] = x
    for i in range(2, m):
        T[i] = 2.0 * x * T[i - 1] - T[i - 2]
    return T


@_family("chow", 1, 3)
def _chow(nargout, a, g):
    n = g.n(a[0])
    alpha = g.num(a[1], "alpha") if len(a) > 1 else 1.0
    delta = g.num(a[2], "delta") if len(a) > 2 else 0.0
    i, j = _ij(n)
    k = i - j + 1
    p = np.asarray(alpha) ** np.arange(n + 1, dtype=np.float64)
    return np.where(k >= 0, p[np.maximum(k, 0)], 0.0) + delta * np.eye(n)


@_family("circul", 1, 1)
def _circul(nargout, a, g):
    v = g.vec_or_n(a[0], "v")
    i, j = _ij(v.size)
    return v[np.mod(j - i, max(v.size, 1))]


@_family("clement", 1, 2)
def _clement(nargout, a, g):
    # (the entries: the page's symmetric case fixes the products of the pairs, and R. Oste and J. Van der Jeugt,
    # arXiv:1612.07619, equations (1) and (2), say which one is above the diagonal)
    n = g.n(a[0])
    k = _real_scalar(a[1], "k") if len(a) > 1 else 0.0
    up = _upto(max(n - 1, 0))
    down = up[::-1]
    if k:
        up = down = np.sqrt(up * down)
    return np.diag(up, 1) + np.diag(down, -1) if n > 1 else np.zeros((n, n))


@_family("compar", 1, 2)
def _compar(nargout, a, g):
    B = g.full(a[0], "B")
    k = g.flag(a[1], "k", (0, 1)) if len(a) > 1 else 0
    n = B.shape[0]
    if B.shape[1] != n:
        raise g.err("B must be a square matrix.")
    A = np.abs(B)
    d = np.eye(n, dtype=bool)
    if k == 0:
        return np.where(d, A, 0.0 - A)
    i, j = _ij(n)
    off = np.where(d, 0.0, A)
    low, high = np.any(off[(i > j)]), np.any(off[(i < j)])
    keep = np.ones((n, n), dtype=bool) if low and high else (i > j) if low else (i < j) if high else np.zeros((n, n), dtype=bool)
    top = off.max(axis=1).reshape(-1, 1) if n else np.zeros((0, 1))
    return np.where(d, A, np.where(keep, 0.0 - top, 0.0))


@_family("cycol", 1, 2)
def _cycol(nargout, a, g):
    m, n = g.size(a[0])
    k = g.n(a[1], "k", 1) if len(a) > 1 else int(_math.floor(n / 4.0 + 0.5))
    if k < 1:
        raise g.err("k's default, round(n/4), is 0 for this n: give a k of at least 1.")
    return _randn(m, k)[:, np.arange(n) % k]


@_family("fiedler", 1, 1)
def _fiedler(nargout, a, g):
    x = g.vec_or_n(a[0], "x")
    return np.abs(x.reshape(-1, 1) - x.reshape(1, -1))


def _jordan(n, lam):
    A = np.zeros((n, n), dtype=np.asarray(lam).dtype)
    k = np.arange(n)
    A[k, k] = lam
    A[k[:-1], k[1:]] = 1.0
    return A


@_family("forsythe", 1, 3)
def _forsythe(nargout, a, g):
    n = g.n(a[0])
    alpha = g.num(a[1], "alpha") if len(a) > 1 else 2.0 ** -26
    lam = g.num(a[2], "lambda") if len(a) > 2 else 0.0
    A = _jordan(n, np.asarray(lam) + 0.0 * np.asarray(alpha if np.isfinite(alpha) else 0.0))
    if n:
        A[n - 1, 0] = alpha
    return A


@_family("frank", 1, 2)
def _frank(nargout, a, g):
    # (the entries: TMT, section 9.2, and its example of order 8)
    n = g.n(a[0])
    k = g.flag(a[1], "k", (0, 1)) if len(a) > 1 else 0
    i, j = _ij(n)
    F = np.where(i - j <= 1, n + 1 - np.maximum(i, j), 0)
    return F[::-1, ::-1].T if k else F


@_family("gcdmat", 1, 1)
def _gcdmat(nargout, a, g):
    i, j = _ij(g.n(a[0]))
    return np.gcd(i, j)


@_family("gearmat", 1, 3)
def _gearmat(nargout, a, g):
    n = g.n(a[0])
    i = g.n(a[1], "i", -n) if len(a) > 1 else n
    j = g.n(a[2], "j", -n) if len(a) > 2 else -n
    if n == 0:
        return np.zeros((0, 0))
    if abs(i) > n or abs(j) > n:
        raise g.err("i and j must be integers from -n to n.")
    if i == 0 or j == 0:
        raise g.refuse("i or j of 0, which names no position,")
    if n == 1 or abs(i) == 2 or abs(j) == 2:
        raise g.refuse("a corner entry at the place of another one (n = 1, or i or j of 2 or -2)")
    A = np.diag(np.ones(n - 1), 1) + np.diag(np.ones(n - 1), -1)
    A[0, abs(i) - 1] = 1 if i > 0 else -1
    A[n - 1, n - abs(j)] = 1 if j > 0 else -1
    return A


@_family("grcar", 1, 2)
def _grcar(nargout, a, g):
    n = g.n(a[0])
    k = g.n(a[1], "k") if len(a) > 1 else 3
    i, j = _ij(n)
    return np.where((j >= i) & (j - i <= k), 1, 0) - (i - j == 1)


@_family("hanowa", 1, 2)
def _hanowa(nargout, a, g):
    n = g.n(a[0])
    alpha = g.num(a[1], "alpha") if len(a) > 1 else -1.0
    if n % 2:
        raise g.err("n must be even.")
    D, E = np.diag(_upto(n // 2)), alpha * np.eye(n // 2)
    return np.concatenate([np.concatenate([E, 0.0 - D], axis=1), np.concatenate([D, E], axis=1)], axis=0)


@_family("house", 1, 2, 3)
def _house(nargout, a, g):
    # (H x = s e1 with abs(s) = norm(x) and v = x - s e1: TMT's derivation; beta is then 2/(v' v))
    x = g.full(a[0], "x")
    if x.ndim != 2 or x.shape[1] != 1:
        raise g.err("x must be a scalar or a column vector.")
    x = x.reshape(-1)
    k = g.flag(a[1], "k", (0, 1, 2)) if len(a) > 1 else 0
    if not np.all(np.isfinite(x)):
        raise g.refuse("an x with NaN or Inf")
    if k == 2 and x.dtype.kind == "c" and np.any(x.imag):
        raise g.err("x must be real for k = 2.")
    top = float(np.max(np.abs(x)))
    if top == 0:
        return [np.zeros((x.size, 1)), np.ones((1, 1)), np.zeros((1, 1))]
    # (scaled by a power of 2, so that no square overflows or vanishes; v is scaled back, beta by its square)
    e = _math.frexp(top)[1]
    y = _ldexp(x, -e)
    x1 = y[0]
    rest = float(np.sum(np.abs(y[1:]) ** 2))
    r1 = abs(x1)
    sign = x1 / r1 if r1 else x1 + 1.0
    norm = _math.sqrt(r1 * r1 + rest) if rest else float(r1)
    if k == 0 or k == 2 and sign.real < 0:
        s = 0.0 - sign * norm
        v1, vv = sign * (r1 + norm), rest + (r1 + norm) ** 2
    else:
        s = sign * norm
        # (abs(x1) - norm without cancellation)
        d = -rest / (r1 + norm)
        v1, vv = sign * d, rest + d * d
    if vv == 0:
        return [np.zeros((x.size, 1)), np.ones((1, 1)), np.array([[x[0]]])]
    v = np.array(y)
    v[0] = v1
    beta = 2.0 / vv
    if not (-125 if g.single else -1021) <= _math.frexp(beta)[1] - 2 * e <= (127 if g.single else 1023):
        raise g.refuse("an x so large or small that beta isn't a normal number of its class")
    return [_ldexp(v, e).reshape(-1, 1), np.array([[_math.ldexp(beta, -2 * e)]]), _ldexp(np.array([[s]]), e)]


def _ldexp(z, e):
    """z * 2^e, in two steps so that the power itself stays a double"""
    h = e // 2
    return z * 2.0 ** h * 2.0 ** (e - h)


@_family("invhess", 1, 2)
def _invhess(nargout, a, g):
    x = g.vec_or_n(a[0], "x")
    n = x.size
    y = g.vec(a[1], "y") if len(a) > 1 else -x[:-1]
    if y.size != max(n - 1, 0):
        raise g.err("y must have one element fewer than x.")
    i, j = _ij(n)
    y = np.concatenate([y, np.zeros(min(n, 1))])
    return np.where(i >= j, x.reshape(1, -1), y.reshape(-1, 1))


def _float(num, den=1):
    """an exact quotient, rounded once"""
    try:
        return num / den
    except OverflowError:
        return _math.copysign(_math.inf, num)


@_family("ipjfact", 1, 2, 2)
def _ipjfact(nargout, a, g):
    n = g.n(a[0])
    k = g.flag(a[1], "k", (0, 1)) if len(a) > 1 else 0
    f = [1]
    for i in range(1, 2 * n + 1):
        f.append(f[-1] * i)
    e = np.array([_float(1, v) if k else _float(v) for v in f])
    i, j = _ij(n)
    out = [e[i + j]]
    if nargout > 1:
        # (derived here.  k = 0: (i+j)! are the moments of x^2 exp(-x) on (0, Inf), whose monic orthogonal
        # polynomials have squared norms m! (m+2)!, and the determinant is their product.  k = 1: row i times
        # (i+n)! holds monic polynomials in i of the degrees n-1, ..., 0, so a Vandermonde determinant is left)
        num = den = 1
        if k == 0:
            for m in range(n):
                num *= f[m] * f[m + 2]
        else:
            for m in range(1, n):
                num *= f[m]
            for m in range(1, n + 1):
                den *= f[m + n]
            if n * (n - 1) // 2 % 2:
                num = -num
        out.append(np.array([[_float(num, den)]]))
    return out


@_family("jordbloc", 1, 2)
def _jordbloc(nargout, a, g):
    return _jordan(g.n(a[0]), g.num(a[1], "lambda") if len(a) > 1 else 1.0)


@_family("kahan", 1, 3)
def _kahan(nargout, a, g):
    # (the entries: the Matrix Market's page on its generator KAHAN, S*C + P with S = diag(1, s, s^2, ...) and C unit
    # upper triangular with -c above the diagonal)
    m, n = g.size(a[0])
    theta = g.real(a[1], "theta") if len(a) > 1 else 1.2
    pert = g.real(a[2], "pert") if len(a) > 2 else 1e3
    if m != n and pert != 0:
        raise g.refuse("a rectangular matrix with a perturbed diagonal (give pert = 0)")
    i, j = _ij(m, n)
    s, c = _math.sin(theta), _math.cos(theta)
    A = s ** (i - 1.0) * np.where(i == j, 1.0, np.where(i < j, -c, 0.0)) + 0.0
    if m == n:
        A[np.arange(n), np.arange(n)] += pert * 2.0 ** -52 * _upto(n)[::-1]
    return A


@_family("kms", 1, 2)
def _kms(nargout, a, g):
    n = g.n(a[0])
    rho = np.asarray(g.num(a[1], "rho") if len(a) > 1 else 0.5)
    i, j = _ij(n)
    A = (rho ** np.arange(max(n, 1), dtype=np.float64))[np.abs(i - j)]
    return np.where(i > j, np.conj(A), A) if rho.dtype.kind == "c" else A


@_family("krylov", 1, 3)
def _krylov(nargout, a, g):
    B = g.full(a[0], "B")
    if B.size == 1:
        n = g.n(a[0])
        B = _randn(n, n)
    n = B.shape[0]
    if B.shape[1] != n:
        raise g.err("B must be a square matrix.")
    x = g.vec(a[1], "x") if len(a) > 1 else np.ones(n)
    k = g.n(a[2], "k") if len(a) > 2 else n
    if x.size != n:
        raise g.err("x must have as many elements as B has rows.")
    K = np.zeros((n, k), dtype=np.result_type(B, x))
    for c in range(k):
        K[:, c] = x
        if c + 1 < k:
            x = np.dot(B, x)
    return K


@_family("lauchli", 1, 2)
def _lauchli(nargout, a, g):
    n = g.n(a[0])
    mu = g.num(a[1], "mu") if len(a) > 1 else 2.0 ** -26
    return np.concatenate([np.ones((1, n)), mu * np.eye(n)], axis=0)


@_family("lehmer", 1, 1)
def _lehmer(nargout, a, g):
    i, j = _ij(g.n(a[0]))
    return np.minimum(i, j) / np.maximum(i, j).astype(np.float64)


@_family("leslie", 1, 2)
def _leslie(nargout, a, g):
    if len(a) == 1:
        n = g.n(a[0])
        x, y = np.ones(n), np.ones(max(n - 1, 0))
    else:
        x, y = g.vec(a[0], "x"), g.vec(a[1], "y")
    n = x.size
    if y.size != max(n - 1, 0):
        raise g.err("y must have one element fewer than x.")
    A = np.zeros((n, n), dtype=np.result_type(x, y))
    if n:
        A[0] = x
        A[np.arange(1, n), np.arange(n - 1)] = y
    return A


@_family("lesp", 1, 1)
def _lesp(nargout, a, g):
    # (the entries: N. J. Higham, "What Is the Logarithmic Norm?", nhigham.com, 18 January 2022, which shows order 6)
    i, j = _ij(g.n(a[0]))
    return np.where(i == j, -(2.0 * i + 3), np.where(j == i + 1, j, np.where(i == j + 1, 1.0 / i, 0.0)))


@_family("lotkin", 1, 1)
def _lotkin(nargout, a, g):
    i, j = _ij(g.n(a[0]))
    return np.where(i == 1, 1.0, 1.0 / (i + j - 1))


@_family("minij", 1, 1)
def _minij(nargout, a, g):
    return np.minimum(*_ij(g.n(a[0])))


@_family("moler", 1, 2)
def _moler(nargout, a, g):
    n = g.n(a[0])
    alpha = g.num(a[1], "alpha") if len(a) > 1 else -1.0
    # (U' U written out, with r = min(i, j) - 1 rows above both diagonals: r abs(alpha)^2, plus alpha, conjugated below
    # the diagonal, or 1 on it)
    i, j = _ij(n)
    A = (np.minimum(i, j) - 1.0) * (alpha * np.conj(alpha))
    return A + np.where(i == j, 1.0, np.where(i < j, alpha, np.conj(alpha)))


@_family("orthog", 1, 2)
def _orthog(nargout, a, g):
    n = g.n(a[0])
    k = g.flag(a[1], "k", (1, 2, 3, 4, 5, 6, -1, -2)) if len(a) > 1 else 1
    i, j = _ij(n)
    if n == 0:
        return np.zeros((0, 0))
    if k == 1:
        return _math.sqrt(2.0 / (n + 1)) * _sinpi(i * j, n + 1)
    if k == 2:
        return 2.0 / _math.sqrt(2.0 * n + 1) * _sinpi(2 * i * j, 2 * n + 1)
    if k == 3:
        raise g.refuse("k = 3, for which the documentation's two definitions have opposite signs in the exponent,")
    if k == 4:
        # (Helmert's matrix in its standard form: row i has i - 1 equal positive entries, then a negative one)
        d = np.sqrt(np.maximum(i * (i - 1.0), 1.0))
        return np.where(i == 1, 1.0 / _math.sqrt(n), np.where(j < i, 1.0 / d, np.where(j == i, (1.0 - i) / d, 0.0)))
    if k == 5:
        p = 2 * (i - 1) * (j - 1)
        return (_sinpi(p, n) + _cospi(p, n)) / _math.sqrt(n)
    if k == 6:
        return _math.sqrt(2.0 / n) * _cospi((2 * i - 1) * (2 * j - 1), 4 * n)
    if k == -1:
        if n == 1:
            raise g.refuse("n = 1 with k = -1, where the documented formula divides by zero,")
        return _cospi((i - 1) * (j - 1), n - 1)
    return _cospi((i - 1) * (2 * j - 1), 2 * n)


@_family("parter", 1, 1)
def _parter(nargout, a, g):
    i, j = _ij(g.n(a[0]))
    return 1.0 / (i - j + 0.5)


@_family("pei", 1, 2)
def _pei(nargout, a, g):
    n = g.n(a[0])
    return (g.num(a[1], "alpha") if len(a) > 1 else 1.0) * np.eye(n) + np.ones((n, n))


@_family("prolate", 1, 2)
def _prolate(nargout, a, g):
    # (the entries: J. M. Varah, The prolate matrix, 1993, as the documentation of Matrix Depot quotes them:
    # a_0 = 2w, a_k = sin(2 pi w k)/(pi k))
    n = g.n(a[0])
    w = g.real(a[1], "alpha") if len(a) > 1 else 0.25
    k = np.arange(1, max(n, 1), dtype=np.float64)
    t = 2.0 * w * k
    t = t - 2.0 * np.round(t / 2.0)
    t = np.where(np.abs(t) > 0.5, np.sign(t) * 1.0 - t, t)
    v = np.concatenate([np.array([2.0 * w]), np.sin(np.pi * t) / (np.pi * k)])
    i, j = _ij(n)
    return v[np.abs(i - j)]


@_family("redheff", 1, 1)
def _redheff(nargout, a, g):
    i, j = _ij(g.n(a[0]))
    return np.where((j == 1) | (np.mod(j, i) == 0), 1, 0)


@_family("riemann", 1, 1)
def _riemann(nargout, a, g):
    i, j = _ij(g.n(a[0]))
    return np.where(np.mod(j + 1, i + 1) == 0, i, -1)


@_family("ris", 1, 1)
def _ris(nargout, a, g):
    n = g.n(a[0])
    i, j = _ij(n)
    return 0.5 / (n - i - j + 1.5)


@_family("sampling", 1, 1)
def _sampling(nargout, a, g):
    x = g.vec_or_n(a[0], "x")
    n = x.size
    d = x.reshape(-1, 1) - x.reshape(1, -1)
    eye = np.eye(n, dtype=bool)
    if np.any((d == 0) & ~eye):
        raise g.err("the elements of x must be distinct.")
    A = np.where(eye, 0.0, x.reshape(-1, 1) / np.where(eye, 1.0, d))
    return A + np.diag(A.sum(axis=0)) if n else A


@_family("toeppd", 1, 4)
def _toeppd(nargout, a, g):
    n = g.n(a[0])
    m = g.n(a[1], "m") if len(a) > 1 else n
    x = g.vec(a[2], "x") if len(a) > 2 else _uniform(m)
    theta = g.vec(a[3], "theta") if len(a) > 3 else _uniform(m)
    if x.size != m or theta.size != m:
        raise g.err("x and theta must have m elements.")
    k = np.arange(max(n, 1), dtype=np.float64)
    t = np.zeros(k.size)
    for xk, tk in zip(x, theta):
        t = t + xk * np.cos(2.0 * np.pi * tk * k)
    i, j = _ij(n)
    return t[np.abs(i - j)]


@_family("triw", 1, 3)
def _triw(nargout, a, g):
    m, n = g.size(a[0])
    alpha = g.num(a[1], "alpha") if len(a) > 1 else -1.0
    k = g.n(a[2], "k") if len(a) > 2 else max(m, n)
    i, j = _ij(m, n)
    return np.where(i == j, 1.0, np.where((j > i) & (j - i <= k), alpha, 0.0))


@_family("wilk", 1, 1)
def _wilk(nargout, a, g):
    n = g.n(a[0])
    if n in (3, 4):
        raise g.refuse("n = %d, a system whose numbers its documentation doesn't give," % n)
    if n not in (5, 21):
        raise g.err("n must be 3, 4, 5 or 21.")
    i, j = _ij(n)
    if n == 5:
        return 1.8144 / (i + j)
    return np.where(i == j, np.abs(i - 11), np.where(np.abs(i - j) == 1, 1, 0))


# ------------------------------------------------------------------ sparse matrices

def _band(n, diags):
    """the sparse n-by-n matrix with the vector v on diagonal k, for each (k, v)"""
    rows, cols, vals = [], [], []
    for k, v in diags:
        c = max(n - abs(k), 0)
        at = np.arange(c, dtype=np.int64)
        rows.append(at + max(-k, 0))
        cols.append(at + max(k, 0))
        vals.append(np.zeros(c, dtype=np.asarray(v).dtype) + v)
    return _sparse(n, n, np.concatenate(rows), np.concatenate(cols), np.concatenate(vals))


@_family("tridiag", 1, 4)
def _tridiag(nargout, a, g):
    if len(a) == 2:
        raise g.err("the arguments are n, or c, d and e, or n, c, d and e.")
    if len(a) == 3:
        c, d, e = g.vec(a[0], "c"), g.vec(a[1], "d"), g.vec(a[2], "e")
        if c.size != max(d.size - 1, 0) or e.size != c.size:
            raise g.err("c and e must have one element fewer than d.")
        return _band(d.size, [(-1, c), (0, d), (1, e)])
    n = g.n(a[0])
    c, d, e = (-1.0, 2.0, -1.0) if len(a) == 1 else (g.num(a[1], "c"), g.num(a[2], "d"), g.num(a[3], "e"))
    return _band(n, [(-1, c), (0, d), (1, e)])


@_family("toeppen", 1, 6)
def _toeppen(nargout, a, g):
    n = g.n(a[0])
    v = [1.0, -10.0, 0.0, 10.0, 1.0]
    for k in range(1, len(a)):
        v[k - 1] = g.num(a[k], "abcde"[k - 1])
    return _band(n, list(zip((-2, -1, 0, 1, 2), v)))


def _plus(A, m, B, n):
    """kron(A, speye(n)) + kron(speye(m), B) for the sparse A of order m and B of order n"""
    import _matlab_sparse as sp
    P, Q = sp.kron_(A, _band(n, [(0, 1.0)])), sp.kron_(_band(m, [(0, 1.0)]), B)
    return sp.make(m * n, m * n, np.concatenate([P.ir, Q.ir]), np.concatenate([sp._cols(P), sp._cols(Q)]), np.concatenate([P.pr, Q.pr]))


@_family("poisson", 1, 1)
def _poisson(nargout, a, g):
    n = g.n(a[0])
    T = _band(n, [(-1, -1.0), (0, 2.0), (1, -1.0)])
    return _plus(T, n, T, n)


@_family("neumann", 1, 1)
def _neumann(nargout, a, g):
    # (the five-point operator on the closed mesh, a point outside replaced by its mirror image inside: the entry next to
    # an end counts twice.  Derived here from the page's words)
    if _isnumlike(a[0]) and _numel(a[0]) == 2:
        m, n = g.size(a[0])
        if m != n:
            raise g.refuse("a mesh [m n] with m and n different, whose numbering the documentation leaves open,")
    else:
        N = g.n(a[0], "n", 1)
        m = _math.isqrt(N)
        if m * m != N:
            raise g.err("n must be a perfect square, or a vector [m n].")
    if m < 2:
        raise g.err("the mesh must have more than one point in each direction.")
    up = np.full(m - 1, -1.0)
    up[0] = -2.0
    T = _band(m, [(-1, up[::-1]), (0, 2.0), (1, up)])
    return _plus(T, m, T, m)


# (the mass matrix of the 8-node serendipity element of area 1 and density 1, times 180, its nodes row by row: derived
# here, by exact integration of the products of the shape functions (1+ax)(1+by)(ax+by-1)/4 at a corner (a, b),
# (1-x^2)(1+by)/2 and (1+ax)(1-y^2)/2 at a midside, over the square [-1, 1]^2, divided by its area)
_MASS = np.array([
    [6, -6, 2, -6, -8, 2, -8, 3],
    [-6, 32, -6, 20, 20, -8, 16, -8],
    [2, -6, 6, -8, -6, 3, -8, 2],
    [-6, 20, -8, 32, 16, -6, 20, -8],
    [-8, 20, -6, 16, 32, -8, 20, -6],
    [2, -8, 3, -6, -8, 6, -6, 2],
    [-8, 16, -8, 20, 20, -6, 32, -6],
    [3, -8, 2, -8, -6, 2, -6, 6]], dtype=np.float64)


@_family("wathen", 2, 3)
def _wathen(nargout, a, g):
    nx, ny = g.n(a[0], "nx", 1), g.n(a[1], "ny", 1)
    k = g.flag(a[2], "k", (0, 1)) if len(a) > 2 else 0
    n = 3 * nx * ny + 2 * nx + 2 * ny + 1
    # (the mesh's nodes numbered row by row: 2 nx + 1 on an element's edge, nx + 1 at the middle of its sides)
    y, x = np.repeat(np.arange(ny, dtype=np.int64), nx), np.tile(np.arange(nx, dtype=np.int64), ny)
    low, mid = y * (3 * nx + 2) + 2 * x, y * (3 * nx + 2) + 2 * nx + 1 + x
    top = low + 3 * nx + 2
    at = np.stack([low, low + 1, low + 2, mid, mid + 1, top, top + 1, top + 2], axis=1)
    rho = 1.0 - _uniform(nx * ny)
    rows = np.repeat(at, 8, axis=1).reshape(-1)
    cols = np.tile(at, (1, 8)).reshape(-1)
    A = _sparse(n, n, rows, cols, (rho.reshape(-1, 1) * (_MASS / 180.0).reshape(1, -1)).reshape(-1))
    if k == 0:
        return A
    import _matlab_sparse as sp
    c = sp._cols(A)
    d = np.zeros(n)
    d[A.ir[A.ir == c]] = A.pr[A.ir == c]
    return _sparse(n, n, A.ir, c, A.pr / d[A.ir])


# ------------------------------------------------------------------ random matrices with a property

def _orth(n):
    """a random orthogonal matrix, uniformly distributed: Q of a normal matrix's QR with R's diagonal positive"""
    if n == 0:
        return np.zeros((0, 0))
    Q, R = np.linalg.qr(np.array(_randn(n, n)))
    d = np.diagonal(R)
    return Q * np.where(d < 0, -1.0, 1.0).reshape(1, -1)


@_family("rando", 1, 2)
def _rando(nargout, a, g):
    m, n = g.size(a[0])
    k = g.flag(a[1], "k", (1, 2, 3)) if len(a) > 1 else 1
    u = _uniform(m * n).reshape(n, m).T
    return np.floor(2 * u) if k == 1 else 2 * np.floor(2 * u) - 1 if k == 2 else np.floor(3 * u) - 1


@_family("randhess", 1, 1)
def _randhess(nargout, a, g):
    if _isnumlike(a[0]) and _numel(a[0]) != 1:
        raise g.refuse("a vector x, whose use as parameters the documentation doesn't say,")
    n = g.n(a[0])
    H = np.eye(n)
    t = 2.0 * np.pi * _uniform(max(n - 1, 0))
    for k in range(n - 1):
        c, s = _math.cos(t[k]), _math.sin(t[k])
        p, q = np.array(H[:, k]), np.array(H[:, k + 1])
        H[:, k], H[:, k + 1] = c * p + s * q, c * q - s * p
    return H


def _spectrum(g, v, m_of, what):
    """the documented singular values or eigenvalues: random ones for n, else the vector's, whose sum is checked"""
    x = g.vec(v, "x")
    if x.size == 1:
        n = g.n(v)
        x = 1.0 - _uniform(n)
        return x * (n / m_of(x).sum() if what == "sum" else _math.sqrt(n / m_of(x).sum())) if n else x
    if x.dtype.kind == "c" or not np.all(x >= 0) or not np.all(np.isfinite(x)):
        raise g.err("x must have real nonnegative elements.")
    n = x.size
    if abs(m_of(x).sum() - n) > 100 * n * (2.0 ** -23 if g.single else 2.0 ** -52):
        raise g.err("the %s of the elements of x must be length(x)." % what)
    return x


def _unit_columns(A):
    """A times rotations of pairs of its columns, so that every column gets norm 1: its squared norms sum to their
    number.  Derived here: with a < 1 < b the squared norms of two columns and p their product, (c, -s) of them has
    squared norm c^2 a - 2 c s p + s^2 b, which is 1 for t = s/c with (b-1) t^2 - 2 p t + (a-1) = 0, whose roots are
    real; the other column gets a + b - 1.  Each step settles one column"""
    n = A.shape[1]
    d = (A * A).sum(axis=0)
    tol = 4.0 * n * 2.0 ** -52
    left = np.abs(d - 1.0) > tol
    while np.any(left & (d < 1)) and np.any(left & (d > 1)):
        i, j = int(np.argmin(np.where(left, d, np.inf))), int(np.argmax(np.where(left, d, -np.inf)))
        u, v = np.array(A[:, i]), np.array(A[:, j])
        p = float(np.dot(u, v))
        r = _math.sqrt(p * p + (d[j] - 1.0) * (1.0 - d[i]))
        t = (d[i] - 1.0) / (p + r if p >= 0 else p - r)
        c = 1.0 / _math.sqrt(1.0 + t * t)
        A[:, i], A[:, j] = c * (u - t * v), c * (v + t * u)
        d[j] = float(np.dot(A[:, j], A[:, j]))
        d[i] = 1.0
        left[i], left[j] = False, abs(d[j] - 1.0) > tol
    return A / np.sqrt((A * A).sum(axis=0)).reshape(1, -1) if n else A


@_family("randcorr", 1, 2)
def _randcorr(nargout, a, g):
    x = _spectrum(g, a[0], lambda v: v, "sum")
    k = g.flag(a[1], "k", (0, 1)) if len(a) > 1 else 0
    n = x.size
    B = _unit_columns(np.sqrt(x).reshape(-1, 1) * (np.eye(n) if k else _orth(n)))
    A = np.dot(B.T, B)
    A = (A + A.T) / 2.0
    A[np.arange(n), np.arange(n)] = 1.0
    return A


@_family("randcolu", 1, 3)
def _randcolu(nargout, a, g):
    x = _spectrum(g, a[0], lambda v: v * v, "sum of squares")
    n = x.size
    m = g.n(a[1], "m") if len(a) > 1 else n
    k = g.flag(a[2], "k", (0, 1)) if len(a) > 2 else 0
    if m < n:
        raise g.err("m must be at least n.")
    A = np.concatenate([np.diag(x) if n else np.zeros((0, 0)), np.zeros((m - n, n))], axis=0)
    if k == 0:
        A = np.dot(_orth(m)[:, :n] * x.reshape(1, -1), _orth(n))
    return _unit_columns(A)


@_family("randjorth", 1, 6)
def _randjorth(nargout, a, g):
    # (derived here from the hyperbolic CS decomposition, N. J. Higham, "What Is a Pseudo-Orthogonal Matrix?",
    # nhigham.com: orthogonal blocks around [C S; S C], C^2 - S^2 = I, whose singular values are c + s and c - s =
    # 1/(c + s): the largest c + s is sqrt(alpha))
    if len(a) == 1:
        N = g.n(a[0], "n", 1)
        n, m = N - N // 2, N // 2
    else:
        n, m = g.n(a[0], "n", 1), g.n(a[1], "m", 1)
    alpha = g.real(a[2], "alpha") if len(a) > 2 else 2.0 ** 26
    symm = _real_scalar(a[3], "symm") if len(a) > 3 else 0.0
    if len(a) > 4:
        _real_scalar(a[4], "method")
    if len(a) > 5:
        raise g.err("too many arguments.")
    if alpha < 1:
        raise g.err("alpha must be at least 1.")
    r = min(n, m)
    if r == 0:
        raise g.refuse("n = 1, whose J-orthogonal matrices have condition number 1,")
    h = np.concatenate([np.array([1.0]), _uniform(r - 1)]) * (_math.log(alpha) / 2.0)
    c, s = np.cosh(h), np.sinh(h)
    q = np.arange(r)
    D = np.eye(n + m)
    D[q, q] = D[n + q, n + q] = c
    D[q, n + q] = D[n + q, q] = s
    U = _blocks(_orth(n), _orth(m))
    A = np.dot(np.dot(U, D), U.T if symm else _blocks(_orth(n), _orth(m)))
    return (A + A.T) / 2.0 if symm else A


def _blocks(P, Q):
    n, m = P.shape[0], Q.shape[0]
    A = np.zeros((n + m, n + m))
    A[:n, :n], A[n:, n:] = P, Q
    return A


@_family("randsvd", 1, 6)
def _randsvd(nargout, a, g):
    m, n = g.size(a[0])
    # (an argument [] has its default)
    a = [None if _isnumlike(v) and _numel(v) == 0 else v for v in a] + [None] * (6 - len(a))
    kappa = 2.0 ** 26 if a[1] is None else g.real(a[1], "kappa")
    mode = 3 if a[2] is None else g.flag(a[2], "mode", (1, 2, 3, 4, 5, -1, -2, -3, -4, -5))
    if abs(kappa) < 1:
        raise g.err("abs(kappa) must be at least 1.")
    p, K = min(m, n), abs(kappa)
    if a[5] is not None:
        g.flag(a[5], "method", (0, 1))
    if kappa < 0 and m != n:
        raise g.err("a negative kappa needs a square matrix.")
    if p == 0:
        return np.zeros((m, n))
    e = np.arange(p) / float(max(p - 1, 1))
    x = {1: np.where(np.arange(p) == 0, 1.0, 1.0 / K), 2: np.where(np.arange(p) == p - 1, 1.0 / K, 1.0),
         3: K ** -e, 4: 1.0 - e * (1.0 - 1.0 / K)}.get(abs(mode))
    if x is None:
        # (log-uniform on [1/kappa, 1], the two ends taken, so that cond(A) is kappa)
        u = np.sort(_uniform(p))
        u[0] = 0.0
        if p > 1:
            u[-1] = 1.0
        x = K ** -u
    if mode < 0:
        x = x[::-1]
    if kappa < 0:
        Q = _orth(n)
        A = np.dot(Q * x.reshape(1, -1), Q.T)
        return (A + A.T) / 2.0
    kl = m - 1 if a[3] is None else g.n(a[3], "kl")
    ku = (kl if a[3] is not None else n - 1) if a[4] is None else g.n(a[4], "ku")
    if kl == 0 and ku == 0:
        A = np.zeros((m, n))
        A[np.arange(p), np.arange(p)] = x
        return A
    A = np.dot(_orth(m)[:, :p] * x.reshape(1, -1), _orth(n)[:p])
    return _to_band(A, kl, ku) if kl < m - 1 or ku < n - 1 else A


def _reflect(A, i, j):
    """a reflection of A's rows i, i+1, ... that puts zeros below row i in column j, in place"""
    x = A[i:, j]
    t = float(np.sqrt(np.sum(x[1:] * x[1:])))
    if t == 0:
        return
    v = np.array(x)
    r = _math.hypot(float(v[0]), t)
    s = r if v[0] >= 0 else -r
    v[0] += s
    w = np.dot(v, A[i:]) * (2.0 / float(np.dot(v, v)))
    A[i:] -= v.reshape(-1, 1) * w.reshape(1, -1)
    A[i, j] = -s
    A[i + 1:, j] = 0.0


def _to_band(A, kl, ku):
    """an orthogonally equivalent matrix of bandwidths kl and ku, not both 0: column j's reflection of the rows from j+kl
    on, then row j's of the columns from j+ku on; with ku = 0 the row's first, so that neither undoes the other"""
    A = np.array(A)
    m, n = A.shape
    for j in range(min(m, n)):
        if ku == 0:
            _reflect(A.T, j, j)
        if j + kl < m - 1:
            _reflect(A, j + kl, j)
        if ku and j + ku < n - 1:
            _reflect(A.T, j + ku, j)
    return A


# ------------------------------------------------------------------ the function

# (C. Moler's two matrices, gallery(3) and gallery(5), as the documentation page prints them)
_NUMBERED = {
    3: [[-149, -50, -154], [537, 180, 546], [-27, -9, -25]],
    5: [[-9, 11, -21, 63, -252], [70, -69, 141, -421, 1684], [-575, 575, -1149, 3451, -13801],
        [3891, -3891, 7782, -23345, 93365], [1024, -1024, 2048, -6144, 24572]],
}


def _out(M, cls):
    if type(M) is Sparse:
        import _matlab_sparse as sp
        return sp._cast(M, "single") if cls == "single" else M
    return _finish(np.ascontiguousarray(_dense(M).T), cls)


@bi("gallery", sparse=True)
def gallery_(nargout, matrixname, *args):
    """gallery(name, ...): a test matrix of the named family; gallery(3) and gallery(5): two with sensitive eigenvalues"""
    a = list(args)
    cls = None
    if a and _istext(a[-1]):
        cls = _text(a.pop())
        if cls not in ("double", "single"):
            raise _err("gallery: the class must be 'double' or 'single'.")
    if not _istext(matrixname):
        n = _real_scalar(matrixname, "matrix name or number")
        if n not in _NUMBERED or a:
            raise _err("gallery: the matrices with a number are gallery(3) and gallery(5).")
        if nargout > 1:
            raise _err("Too many output arguments.", "MATLAB:TooManyOutputs")
        return _out(_NUMBERED[int(n)], cls or "double")
    name = _text(matrixname)
    if name in _OPEN:
        raise _err('gallery("%s") is not supported in Sagebrush: %s.' % (name, _OPEN[name]))
    if name not in _F:
        raise _err('gallery: there is no matrix family "%s".' % name)
    f, lo, hi, outs = _F[name]
    if len(a) < lo:
        raise _err("Not enough input arguments.", "MATLAB:minrhs")
    if len(a) > hi:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    if nargout > outs:
        raise _err("Too many output arguments.", "MATLAB:TooManyOutputs")
    g = _G(name)
    r = f(nargout, a, g)
    cls = cls or ("single" if g.single else "double")
    if type(r) is list:
        r = [_out(M, cls) for M in r[:max(nargout, 1)]]
        return r if nargout > 1 else r[0]
    return _out(r, cls)
