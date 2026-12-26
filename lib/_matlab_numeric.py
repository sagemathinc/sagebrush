"""More of MATLAB's numerical functions, for lib/_matlab.py: special
matrices and matrix functions.  Each registers a built-in in _matlab's table
(_bs/_bi), the same way lib/_matlab.py's do.
"""

import itertools as _itertools
import math as _math

import numpy as np

import _matlab as _m
from _matlab import _bs, _bi, _err, _mat, _unmat, _box, _arr, _scalar, _istext, _text, Char


def _n_arg(n, what="n"):
    v = _m._real_scalar(n, what)
    if v != _math.floor(v):
        raise _err("Input must be a nonnegative integer.")
    return max(0, int(v))


def _class_arg(args, default="double"):
    """a trailing class name ('double' or 'single')"""
    if args and _istext(args[-1]):
        c = _text(args[-1])
        if c not in ("double", "single"):
            raise _err("Class must be 'double' or 'single'.")
        return list(args[:-1]), c
    return list(args), default


def _as_class(M, cls):
    r = _unmat(M)
    if cls == "single":
        return _m._canon(_arr(r).astype(np.float32))
    return r


# ------------------------------------------------------------------ special matrices

@_bs("hilb")
def hilb_(n, *args):
    _, cls = _class_arg(args)
    n = _n_arg(n)
    i = np.arange(1, n + 1, dtype=np.float64)
    return _as_class(1.0 / (i.reshape((-1, 1)) + i.reshape((1, -1)) - 1.0), cls)


@_bs("invhilb")
def invhilb_(n, *args):
    """the exact inverse of hilb(n), entry by entry from the closed form
    (H_n^-1)_ij = (-1)^(i+j) (i+j-1) C(n+i-1, n-j) C(n+j-1, n-i) C(i+j-2, i-1)^2
    (Choi, "Tricks or treats with the Hilbert matrix", Amer. Math. Monthly
    90, 1983), in exact integers, then rounded once to double"""
    _, cls = _class_arg(args)
    n = _n_arg(n)
    H = np.zeros((n, n))
    for i in range(1, n + 1):
        for j in range(i, n + 1):
            v = (i + j - 1) * _math.comb(n + i - 1, n - j) * _math.comb(n + j - 1, n - i) * _math.comb(i + j - 2, i - 1) ** 2
            H[i - 1, j - 1] = H[j - 1, i - 1] = float(-v if (i + j) % 2 else v)
    return _as_class(H, cls)


@_bs("pascal")
def pascal_(n, k=0.0, *args):
    """pascal(n): binomial coefficients, P(i,j) = (i+j-2 choose j-1); pascal(n,1): the
    lower triangular Cholesky factor, with alternating column signs; pascal(n,2):
    a transposed and permuted version of it (a cube root of the identity)"""
    if _istext(k):
        args = (k,) + args
        k = 0.0
    _, cls = _class_arg(args)
    n = _n_arg(n)
    k = _m._int_arg(k)
    if k not in (0, 1, 2):
        raise _err("K must be 0, 1, or 2.")
    L = np.zeros((n, n))
    for i in range(n):
        for j in range(i + 1):
            L[i, j] = (-1) ** j * _math.comb(i, j)
    if k == 0:
        P = np.array([[float(_math.comb(i + j, j)) for j in range(n)] for i in range(n)]).reshape((n, n))
    elif k == 1:
        P = L
    else:
        P = np.rot90(L, 3) if n else L
        P = np.array(P)
        if n % 2 == 0:
            P = -P
    return _as_class(P, cls)


def _built_class(*parts):
    """the class of toeplitz's or hankel's matrix, made of the elements of its arguments, joined in the order given: the
    first integer class, then single, else double, as [a; b] has it (their pages accept integers and state no class for
    the result; in Octave toeplitz joins r and c, hankel c and r)"""
    ks = [_m.class_(v) for v in parts if v is not None]
    return next((k for k in ks if k in _m._INTS), "single" if "single" in ks else "double")


@_bs("vander")
def vander_(v, n=None):
    c = _arr(v).reshape(-1).astype(np.complex128 if _arr(v).dtype.kind == "c" else np.float64)
    m = c.size if n is None else _n_arg(n)
    V = np.ones((c.size, m), dtype=c.dtype)
    for j in range(m - 2, -1, -1):
        V[:, j] = V[:, j + 1] * c
    return _m._finish(_m._contig(V.T), _m._float_class(v))


@_bs("toeplitz")
def toeplitz_(c, r=None):
    """toeplitz(c, r): c down the first column, r along the first row (c(1)
    winning, with a warning, when they differ); toeplitz(r): symmetric, or
    Hermitian for complex r"""
    cls = _built_class(r, c)
    if r is None:
        rr = _arr(c).reshape(-1)
        cc = np.conj(rr) if rr.dtype.kind == "c" else rr
        cc = np.array(cc)
        if cc.size:
            cc[0] = rr[0]
    else:
        cc = _arr(c).reshape(-1)
        rr = _arr(r).reshape(-1)
        if cc.size and rr.size and rr[0] != cc[0]:
            _m.warning_("First element of input column does not match first element of input row. \n         Column wins diagonal conflict.")
    m, n = cc.size, rr.size
    cplx = cc.dtype.kind == "c" or rr.dtype.kind == "c"
    T = np.zeros((m, n), dtype=np.complex128 if cplx else np.float64)
    for i in range(m):
        for j in range(n):
            T[i, j] = cc[i - j] if i >= j else rr[j - i]
    return _unmat(T) if cls == "double" else _m._finish(_m._contig(T.T), cls)


@_bs("hankel")
def hankel_(c, r=None):
    """hankel(c): c in the first column, zeros below the anti-diagonal;
    hankel(c, r): c in the first column, r in the last row (c(end) wins)"""
    cls = _built_class(c, r)
    cc = _arr(c).reshape(-1)
    m = cc.size
    if r is None:
        rr = np.zeros(m, dtype=cc.dtype)
    else:
        rr = _arr(r).reshape(-1)
        if m and rr.size and rr[0] != cc[-1]:
            _m.warning_("Last element of input column does not match first element of input row. \n         Column wins anti-diagonal conflict.")
    n = rr.size
    cplx = cc.dtype.kind == "c" or rr.dtype.kind == "c"
    H = np.zeros((m, n), dtype=np.complex128 if cplx else np.float64)
    for i in range(m):
        for j in range(n):
            k = i + j
            H[i, j] = cc[k] if k < m else rr[k - m + 1]
    return _unmat(H) if cls == "double" else _m._finish(_m._contig(H.T), cls)


@_bs("rosser")
def rosser_(*args):
    _, cls = _class_arg(args)
    R = np.array([[611, 196, -192, 407, -8, -52, -49, 29], [196, 899, 113, -192, -71, -43, -8, -44],
                  [-192, 113, 899, 196, 61, 49, 8, 52], [407, -192, 196, 611, 8, 44, 59, -23],
                  [-8, -71, 61, 8, 411, -599, 208, 208], [-52, -43, 49, 44, -599, 411, 208, 208],
                  [-49, -8, 8, 59, 208, 208, 99, -911], [29, -44, 52, -23, 208, 208, -911, 99]], dtype=np.float64)
    return _as_class(R, cls)


@_bs("wilkinson")
def wilkinson_(n, *args):
    _, cls = _class_arg(args)
    n = _n_arg(n)
    m = (n - 1) / 2.0
    W = np.diag(np.abs(np.arange(n) - m)) if n else np.zeros((0, 0))
    W = np.array(W, dtype=np.float64)
    for i in range(n - 1):
        W[i, i + 1] = W[i + 1, i] = 1.0
    return _as_class(W, cls)


# ------------------------------------------------------------------ matrix functions

def _square(M, name):
    if M.ndim != 2 or M.shape[0] != M.shape[1]:
        raise _err("Input matrix must be square.")


@_bi("sqrtm")
def sqrtm_(nargout, x):
    """X = sqrtm(A), the principal square root, and [X, residual] = sqrtm(A), residual
    norm(A - X^2, 1) / norm(A, 1) (computed in range): by the complex Schur form A = Q T Q^H
    (exactly T = A for a triangular A or a permutation of one) and the Bjorck-Hammarling
    recurrence on T, T's zero eigenvalues made contiguous first (a semisimple zero eigenvalue
    then has a finite root), or by A's eigenvectors when they are a well-conditioned basis of
    a real A.  One output warns
    when A is exactly singular (a zero eigenvalue), as the page says"""
    from _matlab_matfun import sqrtm
    return sqrtm(nargout, x)


@_bi("logm")
def logm_(nargout, x):
    """L = logm(A), the principal logarithm, and [L, exitflag] = logm(A): by A's eigenvectors
    when they are a well-conditioned basis of a real A, else by the complex Schur form
    A = Q T Q^H (exactly T = A for a triangular A) and the Schur-Parlett method: close
    eigenvalues in blocks, log of each block by its Taylor series, the Parlett recurrence
    between them.  exitflag is 1 when a block's Taylor series did not converge.  A warning
    when an eigenvalue is on the closed negative real axis, where the principal logarithm
    is not defined (a nonprincipal one is returned), as the page says"""
    from _matlab_matfun import logm
    return logm(nargout, x)


@_bi("funm")
def funm_(nargout, x, f, options=None):
    """F = funm(A, fun), F = funm(A, fun, options) and [F, exitflag] = funm(...): f(A) by the
    Schur-Parlett method (Davies and Higham): the complex Schur form A = Q T Q^H (exactly
    T = A for a triangular A), T's eigenvalues within TolBlk (0.1) of each other in blocks,
    f of each block by f's Taylor series at the mean of its eigenvalues (fun(x, k), the k-th
    derivative, k = 0 for f itself), summed until Davies and Higham's bound on the remainder
    is below TolTay (eps) relative, at most MaxTerms (250), then the block Parlett recurrence between the blocks.  The named
    built-ins @sin, @cos, @sinh and @cosh have their own derivatives; @exp is expm, @log
    logm (without its warning) and @sqrt sqrtm.  A real A whose
    eigenvectors are a well-conditioned basis is evaluated through them, fun(x, 0) at its
    eigenvalues.  Sagebrush's own: a callback of one input is called with x alone (no
    derivatives: a block of close eigenvalues of size over 1 that is not diagonal is then
    refused); options' Ord is
    not supported (MaxSqrt and Display are accepted, Display ignored).  exitflag is 1 when a
    Taylor series did not converge (with one output, a warning)"""
    from _matlab_matfun import funm
    return funm(nargout, x, f, options)


@_bs("orth")
def orth_(x, tol=None):
    """an orthonormal basis of the range: the left singular vectors of the singular values above tol (by default
    max(size(A))*eps(norm(A)))"""
    A = _m._svd_finite(_mat(x), "orth")
    tol = _m._basis_tol(tol, "orth")
    cls = _m._float_class(x)
    if A.size == 0:
        return _m._finish(np.zeros((0, A.shape[0])), cls)
    U, s, _ = np.linalg.svd(A, full_matrices=False)
    r = _m._svd_count(s, A.shape, cls, tol)
    return _m._finish(np.array(U[:, :r].T), cls)


@_bs("rcond")
def rcond_(x):
    """the 1-norm reciprocal condition number, estimated (Higham's estimator,
    as _matlab._rcond_estimate): MATLAB documents rcond as an estimate"""
    A = _mat(x)
    _square(A, "rcond")
    n = A.shape[0]
    if n == 0:
        r = _math.inf
    elif not np.all(np.isfinite(A)):
        r = _math.nan
    else:
        r = _m._rcond_estimate(A)
    # (C has A's class: a single matrix's estimate is single, audit B1861)
    return _m._canon(np.array([[r]], dtype=np.float32)) if _m.class_(x) == "single" else r


_LINSOLVE_OPTS = ("LT", "UT", "UHESS", "SYM", "POSDEF", "RECT", "TRANSA")


@_bs("linsolve")
def linsolve_(a, b, opts=None):
    """A \\ B, or with opts: TRANSA solves A' X = B; LT and UT use only the
    lower or upper triangle (as LAPACK's triangular solve, which reads no
    other part); RECT, and UHESS, SYM and POSDEF when A has that property
    (they choose an algorithm, not the equation)"""
    if type(a) is _m.Sparse or type(b) is _m.Sparse:
        raise _err("Sparse inputs are not supported.", "MATLAB:linsolve:SparseInput")
    if opts is None:
        return _m.mldivide(a, b)
    if type(opts) is not _m.Struct:
        raise _err("Third argument must be a struct.", "MATLAB:linsolve:opts")
    d = opts.a[0] if opts.a else {}
    flags = {}
    for k in d:
        if k not in _LINSOLVE_OPTS:
            raise _err("Invalid field name '%s' in options structure." % k, "MATLAB:linsolve:InvalidFieldName")
        flags[k] = bool(_scalar(d[k]))
    A = _mat(a)
    if flags.get("LT") and flags.get("UT"):
        raise _err("Invalid option combination: LT and UT cannot both be true.", "MATLAB:linsolve:CombinationOfFieldsNotCurrentlySupported")
    if (flags.get("LT") or flags.get("UT") or flags.get("UHESS") or flags.get("SYM") or flags.get("POSDEF")) and A.shape[0] != A.shape[1]:
        raise _err("Matrix must be square for the options given.", "MATLAB:linsolve:SquareMatrixRequired")
    if flags.get("LT"):
        A = np.tril(A)
    elif flags.get("UT"):
        A = np.triu(A)
    else:
        for k, ok in (("UHESS", lambda M: np.array_equal(M, np.triu(M, -1))),
                      ("SYM", lambda M: np.array_equal(M, np.conj(M.T))),
                      ("POSDEF", lambda M: np.array_equal(M, np.conj(M.T)))):
            if flags.get(k) and not ok(A):
                raise _err("linsolve: the matrix is not %s, which Sagebrush's linsolve does not assume." %
                           {"UHESS": "upper Hessenberg", "SYM": "symmetric (Hermitian)", "POSDEF": "Hermitian"}[k],
                           "MATLAB:linsolve:unsupported")
    if flags.get("TRANSA"):
        A = np.conj(A.T)
    # (A in its own class: a single A gives a single X, as without options)
    return _m.mldivide(_m._finish(_m._contig(A.T), _m._float_class(a)), b)


# ------------------------------------------------------------------ polynomials

def _poly_row(p):
    a = _arr(p).reshape(-1)
    return a.astype(np.complex128) if a.dtype.kind == "c" else a.astype(np.float64)


def _trim(c):
    """leading zeros dropped (one element kept)"""
    k = 0
    while k < c.size - 1 and c[k] == 0:
        k += 1
    return c[k:]


def _deriv(c):
    n = c.size
    if n <= 1:
        return np.zeros(1, dtype=c.dtype)
    return c[:-1] * np.arange(n - 1, 0, -1)


@_bi("polyder")
def polyder_(nargout, a, b=None):
    """polyder(p); polyder(a, b): the derivative of a*b; [q, d] = polyder(b, a): of b/a"""
    A = _poly_row(a)
    if b is None:
        return _m._finish(_trim(_deriv(A)).reshape((-1, 1)), _m._float_class(a))
    B = _poly_row(b)
    out = lambda c: _m._finish(np.array(c.reshape((-1, 1))), _m._float_class(a, b))
    if nargout < 2:
        # (the product a*b: a' b + a b')
        return out(_trim(_add_poly(np.convolve(_deriv(A), B), np.convolve(A, _deriv(B)))))
    # (the quotient a/b: (a' b - a b') / b^2)
    num = _add_poly(np.convolve(_deriv(A), B), -np.convolve(A, _deriv(B)))
    den = np.convolve(B, B)
    return [out(_trim(num)), out(_trim(den))]


def _add_poly(p, q):
    n = max(p.size, q.size)
    r = np.zeros(n, dtype=np.result_type(p.dtype, q.dtype))
    r[n - p.size:] += p
    r[n - q.size:] += q
    return r


@_bs("polyint")
def polyint_(p, k=0.0):
    c = _poly_row(p)
    n = c.size
    # (the constant may be complex, as the page says, also when p is real)
    if _m._isnumlike(k) and _m._numel(k) > 1:
        raise _err("polyint: the constant of integration must be a scalar, not %d values." % _m._numel(k))
    kv = _arr(k).reshape(-1)[0] if _m._isnumlike(k) and _arr(k).dtype.kind == "c" and _m._numel(k) else _scalar(k)
    r = np.zeros(n + 1, dtype=np.complex128 if isinstance(kv, (complex, np.complexfloating)) else c.dtype)
    r[:n] = c / np.arange(n, 0, -1)
    r[n] = kv
    return _m._finish(r.reshape((-1, 1)), _m._float_class(p, k))


@_bs("polyvalm")
def polyvalm_(p, X):
    c = _poly_row(p)
    M = _mat(X)
    if M.ndim != 2 or M.shape[0] != M.shape[1]:
        raise _err("Input X must be a square matrix.")
    n = M.shape[0]
    Y = np.zeros((n, n), dtype=np.result_type(c.dtype, M.dtype))
    for a in c:
        Y = Y @ M + a * np.eye(n)
    return _m._finish(_m._contig(Y.T), _m._float_class(p, X))


# ------------------------------------------------------------------ piecewise polynomials

def _pp(breaks, coefs, pieces, order, dim, bcls="double", ccls="double"):
    """the piecewise polynomial's struct, its breaks and coefs of the classes bcls and ccls"""
    return _m._struct1({"form": Char("pp"),
                        "breaks": _m._finish(np.array(np.asarray(breaks, dtype=np.float64).reshape((-1, 1))), bcls),
                        "coefs": _m._finish(_m._contig(np.asarray(coefs).T), ccls), "pieces": float(pieces), "order": float(order),
                        "dim": float(dim) if type(dim) is int else _box(np.array([[float(k)] for k in dim]))})


def _pp_parts(pp):
    if type(pp) is not _m.Struct or "coefs" not in pp.fields:
        raise _err("Input must be a piecewise polynomial structure.")
    d = pp.a[0]
    br = _arr(d["breaks"]).reshape(-1).astype(np.float64)
    C = _mat(d["coefs"])
    dim = _m._prod(_pp_dims(pp))
    return br, C, dim


def _pp_dims(pp):
    """the size of a piecewise polynomial's values: dim, a number or a vector"""
    d = pp.a[0]
    return [int(k) for k in _arr(d["dim"]).reshape(-1).tolist()] if "dim" in d else [1]


def _pp_shaped(vals, dims, xq):
    """vals, a row for each entry of a value and a column for each query, as pchip's, spline's and ppval's pages size
    them: xq's size for scalar values; else the values' size, then the length of a vector xq or the size of an array"""
    qd = list(_m._dims(xq))
    if len(dims) == 1 and dims[0] == 1:
        return _box(np.array(vals.reshape(tuple(reversed(qd)))))
    size = list(dims) + ([max(qd)] if len(qd) == 2 and 1 in qd else qd)
    size += [1] * (2 - len(size))
    return _box(_m._canon(np.array(vals.T.reshape(tuple(int(k) for k in reversed(size))))))


def _ppval(br, C, dim, xs):
    """values at xs (a flat array): each piece's polynomial in x - breaks(i),
    the end pieces extended beyond the breaks; one row per dimension"""
    pieces = br.size - 1
    k = np.searchsorted(br[1:-1], xs, side="right") if pieces > 1 else np.zeros(xs.size, dtype=np.int64)
    t = xs - br[k]
    out = np.zeros((dim, xs.size), dtype=C.dtype)
    for di in range(dim):
        rows = C[k * dim + di]
        v = np.zeros(xs.size, dtype=C.dtype)
        for j in range(C.shape[1]):
            v = v * t + rows[:, j]
        out[di] = v
    out[:, np.isnan(xs)] = np.nan
    return out


def _cubic_coefs(x, y, d):
    """the Hermite cubic of each piece, in x - x(k): [c3 c2 c1 c0]"""
    h = np.diff(x)
    y = np.asarray(y)
    d = np.asarray(d)
    if y.dtype.kind == "c" or d.dtype.kind == "c":
        # (the real and imaginary parts apart: either may be a straight line)
        return _m._cplx(_cubic_coefs(x, y.real, d.real), _cubic_coefs(x, y.imag, d.imag))
    delta = np.diff(y) / h
    # (from the slopes' differences to the chord's, delta. Where both are within its rounding, 2^-49, the piece is the
    # line: their errors would grow as the square and cube of the distance far outside the data)
    e0, e1 = d[:-1] - delta, d[1:] - delta
    near = 2.0 ** -49 * np.abs(delta)
    line = (np.abs(e0) <= near) & (np.abs(e1) <= near)
    e0, e1 = np.where(line, 0.0, e0), np.where(line, 0.0, e1)
    # (divided by h twice: h^2 may underflow)
    return np.stack([(e0 + e1) / h / h, -(2 * e0 + e1) / h, np.where(line, delta, d[:-1]), y[:-1]], axis=1)


def _xy_data(x, y):
    X = _arr(x).reshape(-1).astype(np.float64)
    d = _m._dims(y)
    # (an N-D y: its last dimension goes with x, the others one after the other)
    Y = _mat(y) if len(d) == 2 else np.array(_m._farr(y).reshape((d[-1], _m._prod(d[:-1]))).T)
    vec = Y.shape[0] == 1 or Y.shape[1] == 1
    if vec:
        Y = Y.reshape((1, -1))
    if np.any(np.diff(X) <= 0):
        order = np.argsort(X, kind="stable")
        X = X[order]
        if Y.shape[1] == X.size:
            Y = Y[:, order]
        elif Y.shape[1] == X.size + 2:
            # (spline's end slopes stay at the ends: the page has y(1) at min(x), y(end) at max(x))
            Y = Y[:, np.concatenate([[0], order + 1, [X.size + 1]])]
        if np.any(np.diff(X) == 0):
            raise _err("The data sites should be distinct.")
    return X, Y, vec


# (the most data sites times rows of values spline and pchip set up slopes for, one site at a
# time, and the most n^3 times solves, for n sites, of the spline's dense systems: made only
# when an entry of its tridiagonal system is not finite, or a clamped spline's values are
# complex; otherwise it is solved in its band, _tridiag_solve)
_CUBIC_SETUP_MAX = 1_000_000
# (and for a spline, whose setup and banded solve are slower: 1,000,000 sites took about 40 s
# and 0.9 GB, 200,000 about 7 s)
_SPLINE_SETUP_MAX = 200_000
_SPLINE_SOLVE_WORK = 1_000_000_000


def _tridiag_solve(sub, diag, sup, r):
    """the solution, as a list, of the tridiagonal system whose row k has sub[k], diag[k] and
    sup[k] at columns k - 1, k and k + 1 (sub[0] and sup[-1] unused), right-hand side r: the
    elimination numpy.linalg.solve does on the dense matrix (partial pivoting, the first
    largest pivot, a zero multiplier skipping its row, then the two substitutions), with
    the same operations in the same order on the entries that are not zero, so the same
    values, in time and memory linear in n"""
    n = len(diag)
    # (the rows of U, at columns k, k + 1 and k + 2: a row swapped up brings one more)
    U0, U1, U2 = [0.0] * n, [0.0] * n, [0.0] * n
    z = [0.0] * n
    # (row k as reduced so far, and its right-hand side)
    c0, c1, c2, rk = diag[0], sup[0] if n > 1 else 0.0, 0.0, r[0]
    singular = False
    for k in range(n):
        if k + 1 < n:
            l, d, u, rn = sub[k + 1], diag[k + 1], sup[k + 1] if k + 2 < n else 0.0, r[k + 1]
            if abs(l) > abs(c0):
                c0, c1, c2, rk, l, d, u, rn = l, d, u, rn, c0, c1, c2, rk
        U0[k], U1[k], U2[k], z[k] = c0, c1, c2, rk
        if c0 == 0:
            singular = True
        elif k + 1 < n:
            f = l / c0
            if f != 0:
                d -= f * c1
                u -= f * c2
                rn -= f * rk
        if k + 1 < n:
            c0, c1, c2, rk = d, u, 0.0, rn
    if singular:
        raise np.linalg.LinAlgError("Singular matrix")
    for k in range(n - 1, -1, -1):
        z[k] /= U0[k]
        if k >= 2 and U2[k - 2] != 0:
            z[k - 2] -= U2[k - 2] * z[k]
        if k >= 1 and U1[k - 1] != 0:
            z[k - 1] -= U1[k - 1] * z[k]
    return z


def _cubic_admit(name, n, dim, setups, solves):
    """refuse, before any slopes are set up, a spline or pchip whose setup (setups rows of n
    sites) or dense solves (solves systems of n unknowns) would be too much work"""
    rows = "%d row%s of values" % (dim, "s" * (dim != 1))
    if n * setups > (_SPLINE_SETUP_MAX if name == "spline" else _CUBIC_SETUP_MAX):
        raise _err("%s with %d data sites for %s is not supported in Sagebrush: too much work." % (name, n, rows))
    if solves and n ** 3 * solves > _SPLINE_SOLVE_WORK:
        raise _err("%s with %d data sites for %s is not supported in Sagebrush: its dense solve would be "
                   "too much work." % (name, n, rows))


def _spline_pp(x, y):
    """spline: the not-a-knot cubic spline, or clamped when y has two values
    more than x (the end slopes), as MATLAB documents; with 2 or 3 points,
    as it also documents, linear or quadratic interpolation, each one
    polynomial piece over [x(1), x(end)] (the form Octave's spline gives)"""
    X, Y, vec = _xy_data(x, y)
    n = X.size
    dim = Y.shape[0]
    clamped = Y.shape[1] == n + 2
    if not clamped and Y.shape[1] != n:
        raise _err("The number of sites, %d, is incompatible with the number of values, %d." % (n, Y.shape[1]))
    # (a clamped spline solves once per row, complex or not; a not-a-knot one of more than three
    # sites once per real row, a complex row being two)
    parts = dim * (2 if np.iscomplexobj(Y) else 1)
    _cubic_admit("spline", n, dim, parts, 0)
    # (the dense solve only when the banded one can't be used: its work, admitted then)
    dense = lambda: _cubic_admit("spline", n, dim, 0, dim if clamped else parts)
    rows = []
    order = 4
    for di in range(dim):
        yv = Y[di]
        if clamped:
            s0, s1, yv = yv[0], yv[-1], yv[1:-1]
            d = _clamped_slopes(X, yv, s0, s1, dense)
            rows.append(_cubic_coefs(X, yv, d))
        elif n == 2:
            order = 2
            rows.append(np.array([[(yv[1] - yv[0]) / (X[1] - X[0]), yv[0]]]))
        elif n == 3:
            # (the parabola through the three points by Newton's divided
            # differences, in powers of x - x(1): f123 t^2 + (f12 - f123 (x2 - x1)) t + y1)
            order = 3
            f12 = (yv[1] - yv[0]) / (X[1] - X[0])
            f23 = (yv[2] - yv[1]) / (X[2] - X[1])
            # (a second difference within the rounding of the first is a straight line's: the two parts of a complex
            # one apart, as either may be far smaller than the other)
            bend = lambda a, b: b - a if abs(b - a) > 2.0 ** -49 * abs(a) else 0.0
            f123 = (complex(bend(f12.real, f23.real), bend(f12.imag, f23.imag)) if np.iscomplexobj(yv) else bend(f12, f23)) \
                / (X[2] - X[0])
            rows.append(np.array([[f123, f12 - f123 * (X[1] - X[0]), yv[0]]]))
        else:
            d = _m._spline_slopes(list(X), [float(t) for t in yv], dense) if not np.iscomplexobj(yv) else \
                [complex(a, b) for a, b in zip(_m._spline_slopes(list(X), [float(t) for t in yv.real], dense), _m._spline_slopes(list(X), [float(t) for t in yv.imag], dense))]
            rows.append(_cubic_coefs(X, yv, np.array(d)))
    pieces = rows[0].shape[0]
    C = np.zeros((pieces * dim, rows[0].shape[1]), dtype=np.result_type(*[r.dtype for r in rows]))
    for di in range(dim):
        C[di::dim] = rows[di]
    if n == 3 and not clamped:
        X = np.array([X[0], X[-1]])
    return X, C, dim, vec


def _clamped_slopes(X, y, s0, s1, dense=None):
    n = X.size
    h = np.diff(X)
    delta = np.diff(y) / h
    if s0 == s1 and np.all(delta == s0):
        # (a straight line)
        return np.full(n, s0)
    h = np.array(_m._even_steps(h.tolist()))
    r = np.zeros(n, dtype=np.result_type(y.dtype, np.float64))
    r[0] = s0
    r[n - 1] = s1
    sub, diag, sup = [0.0] * n, [1.0] * n, [0.0] * n
    for k in range(1, n - 1):
        sub[k] = float(h[k])
        diag[k] = float(2 * (h[k - 1] + h[k]))
        sup[k] = float(h[k - 1])
        r[k] = 3 * (h[k] * delta[k - 1] + h[k - 1] * delta[k])
    # (the banded solve, unless an entry is not finite or r is complex: then the dense one,
    # whose results for those are kept)
    if r.dtype.kind != "c" and all(_math.isfinite(v) for band in (sub, diag, sup) for v in band):
        return np.array(_tridiag_solve(sub, diag, sup, [float(v) for v in r]))
    if dense is not None:
        dense()
    A = np.zeros((n, n))
    A[0, 0] = 1.0
    A[n - 1, n - 1] = 1.0
    for k in range(1, n - 1):
        A[k, k - 1], A[k, k], A[k, k + 1] = sub[k], diag[k], sup[k]
    return np.linalg.solve(A, r)


def _pchip_pp(x, y, name="pchip"):
    X, Y, vec = _xy_data(x, y)
    if Y.shape[1] != X.size:
        raise _err("The number of sites, %d, is incompatible with the number of values, %d." % (X.size, Y.shape[1]))
    dim = Y.shape[0]
    _cubic_admit(name, X.size, dim, dim * (2 if np.iscomplexobj(Y) else 1), 0)

    def slopes(yv):
        # (complex values: the real and imaginary parts' own pchip slopes)
        if np.iscomplexobj(yv):
            return np.array(slopes(yv.real)) + 1j * np.array(slopes(yv.imag))
        if name == "pchip":
            f = _m._pchip_slopes
        else:
            from _matlab_poly import _makima_slopes as f  # (loaded here: it isn't in MATLAB's start)
        return np.array(f(list(X), [float(t) for t in yv]))
    rows = [_cubic_coefs(X, Y[di], slopes(Y[di])) for di in range(dim)]
    pieces = rows[0].shape[0]
    C = np.zeros((pieces * dim, 4), dtype=np.result_type(*[r.dtype for r in rows]))
    for di in range(dim):
        C[di::dim] = rows[di]
    return X, C, dim, vec


class _Wide:
    """a real number n * 2^e, n an integer of up to 2200 bits: arithmetic that can't leave the range of doubles on the way
    to a result inside it, nor lose a small number beside a large one"""
    __slots__ = ("n", "e")

    def __init__(self, x, e=0):
        if type(x) is float:
            m, k = _math.frexp(x)
            x, e = int(_math.ldexp(m, 53)), k - 53
        k = x.bit_length() - 2200
        self.n, self.e = (x >> k, e + k) if k > 0 else (x, e)

    def over(self, e):
        """this number over 2^e, as a double"""
        n, e = abs(self.n), self.e - e
        k = n.bit_length() - 64
        if k > 0:
            # (64 bits, the last one set when any after it is: rounded once)
            n, e = n >> k | (n & (1 << k) - 1 != 0), e + k
        try:
            r = _math.ldexp(float(n), e)
        except OverflowError:
            r = _math.inf
        return -r if self.n < 0 else r

    def top(self):
        """e with 2^(e-1) <= |this number| < 2^e"""
        return self.n.bit_length() + self.e

    def __float__(self):
        return self.over(0)

    def __add__(self, o):
        o = o if type(o) is _Wide else _Wide(o)
        a, b = (self, o) if self.e >= o.e else (o, self)
        if a.n == 0 or a.top() - b.top() > 2300 and b.n:
            return b if a.n == 0 else a
        return _Wide((a.n << a.e - b.e) + b.n, b.e) if b.n else a

    def __mul__(self, o):
        o = o if type(o) is _Wide else _Wide(o)
        return _Wide(self.n * o.n, self.e + o.e)

    def __truediv__(self, o):
        o = o if type(o) is _Wide else _Wide(o)
        k = max(2200 + o.n.bit_length() - self.n.bit_length(), 0)
        return _Wide((self.n << k) // o.n, self.e - k - o.e)

    __radd__, __rmul__ = __add__, __mul__

    def __rtruediv__(self, o):
        return _Wide(o) / self

    def __pow__(self, n):
        return self if n == 1 else self * self ** (n - 1)

    def __neg__(self):
        return _Wide(-self.n, self.e)

    def __abs__(self):
        return _Wide(abs(self.n), self.e)

    def __sub__(self, o):
        return self + -o

    def __rsub__(self, o):
        return -self + o

    def _sign(self, o):
        return (self + -o).n

    def __eq__(self, o):
        return self._sign(o) == 0

    def __ne__(self, o):
        return self._sign(o) != 0

    def __lt__(self, o):
        return self._sign(o) < 0

    def __le__(self, o):
        return self._sign(o) <= 0

    def __gt__(self, o):
        return self._sign(o) > 0

    def __ge__(self, o):
        return self._sign(o) >= 0


def _ordinary(X, y, spline=False):
    """whether a cubic through the values y (real) at the sorted points X has its slopes, and their products with the
    steps, well inside the range of doubles. (With an infinity or NaN nothing is to be gained: True)"""
    X, y = np.asarray(X, dtype=np.float64), np.asarray(y, dtype=np.float64)
    if not (np.all(np.isfinite(X)) and np.all(np.isfinite(y))):
        return True
    top, h = float(np.max(np.abs(y))), np.diff(X)
    if spline and h.size > 1 and max(float(np.max(h[1:] / h[:-1])), float(np.max(h[:-1] / h[1:]))) > 2.0 ** 20:
        # (a step far smaller than the next: a spline's equations lose the digits of their ratio)
        return False
    return max(abs(float(X[0])), abs(float(X[-1]))) < 2.0 ** 200 and float(np.min(h)) > 2.0 ** -200 \
        and (top == 0 or 2.0 ** -300 < top < 2.0 ** 300)


def _wide_cubic(kind, X, y, qs, slopes=None):
    """the values at qs (extrapolating with the end pieces) of the cubic interpolant kind ("pchip", "makima", "spline" or
    "cubic") through the finite values y at the sorted finite points X, with the end slopes slopes for a clamped spline:
    its coefficients as _Wide numbers, for data that are not _ordinary"""
    n = len(X)
    x, v = [_Wide(t) for t in X], [_Wide(t) for t in y]
    h = [b - a for a, b in zip(x, x[1:])]
    # (each piece in powers of t = (q - x(k)) / h(k))
    if kind == "spline" and n == 3 and slopes is None:
        # (the parabola through the points)
        a, b = (v[1] - v[0]) / h[0], (v[2] - v[1]) / h[1]
        c = (b - a) / (h[0] + h[1]) if abs(b - a) > 2.0 ** -49 * abs(a) else _Wide(0.0)
        rows = [(v[k], v[k + 1] - v[k] - c * h[k] * h[k], c * h[k] * h[k], _Wide(0.0)) for k in (0, 1)]
    else:
        if slopes is not None:
            d = _wide_clamped(h, v, *slopes)
        elif kind == "pchip":
            d = _m._pchip_slopes(x, v)
        elif kind == "spline":
            d = _m._spline_slopes(x, v, True)
        else:
            import _matlab_poly as mp  # (loaded here: it isn't in MATLAB's start)
            d = (mp._makima_slopes if kind == "makima" else mp._keys_slopes)(x, v)
        rows = []
        for k in range(n - 1):
            s = (v[k + 1] - v[k]) / h[k]
            a, b = d[k] - s, d[k + 1] - s
            if max(abs(a), abs(b)) <= 2.0 ** -49 * abs(s):
                # (slopes within the chord's rounding: the line, as _cubic_coefs has it)
                rows.append((v[k], v[k + 1] - v[k], _Wide(0.0), _Wide(0.0)))
            else:
                rows.append((v[k], h[k] * d[k], -(2 * a + b) * h[k], (a + b) * h[k]))

    pieces = len(rows)
    q = np.asarray(qs, dtype=np.float64)
    k = np.clip(np.searchsorted(np.array(X), q, side="right") - 1, 0, pieces - 1)
    unit = [_math.frexp(max(abs(X[i]), abs(X[i + 1])))[1] for i in range(pieces)]
    size = [max([c.top() for c in r if c.n] or [0]) for r in rows]
    C = np.array([[c.over(e) for c in r] for r, e in zip(rows, size)])[k]
    two = lambda e: np.array([_math.ldexp(1.0, max(-1000, min(1000, t))) for t in e])[k]
    a, b = two([-(e // 2) for e in unit]), two([-(e - e // 2) for e in unit])
    with np.errstate(all="ignore"):
        away = q * a * b - np.array(X)[k] * a * b
        t = away / np.array([w.over(e) for w, e in zip(h, unit)])[k]
        part = [C[:, g] * t ** g for g in range(4)]
        r = C[:, 0] + t * (C[:, 1] + t * (C[:, 2] + t * C[:, 3]))
        # (one by one: queries whose t is itself out of range, and where the terms cancel)
        far = np.abs(r) < 2.0 ** -20 * np.maximum(np.maximum(np.abs(part[0]), np.abs(part[1])), np.maximum(np.abs(part[2]), np.abs(part[3])))
        far |= (q != np.array(X)[k]) & ~((np.abs(t) > 2.0 ** -900) & (np.abs(t) < 2.0 ** 60)) | (np.abs(np.array(size)[k]) > 1900)
        far &= ~np.isnan(q)
        r = r * two([e // 2 for e in size]) * two([e - e // 2 for e in size])
    for i in np.flatnonzero(far).tolist():
        c, p = rows[int(k[i])], float(q[i])
        if _math.isinf(p):
            lead = [g for g in (3, 2, 1) if c[g].n]
            r[i] = (_math.inf if (c[lead[0]].n > 0) == (p > 0 or lead[0] % 2 == 0) else -_math.inf) if lead else float(c[0])
        else:
            w = (_Wide(p) - x[int(k[i])]) / h[int(k[i])]
            r[i] = float(c[0] + w * (c[1] + w * (c[2] + w * c[3])))
    return r


def _wide_clamped(h, v, s0, s1):
    """_clamped_slopes for wide steps h and values v"""
    n = len(v)
    s0, s1 = _Wide(s0), _Wide(s1)
    delta = [(b - a) / w for a, b, w in zip(v, v[1:], h)]
    if s0 == s1 and all([t == s0 for t in delta]):
        return [s0] * n
    r, sub, diag, sup = [s0] + [0.0] * (n - 2) + [s1], [0.0] * n, [1.0] * n, [0.0] * n
    for k in range(1, n - 1):
        sub[k], diag[k], sup[k] = h[k], 2 * (h[k - 1] + h[k]), h[k - 1]
        r[k] = 3 * (h[k] * delta[k - 1] + h[k - 1] * delta[k])
    return _tridiag_solve(sub, diag, sup, r)


def _cubic_values(kind, X, y, qs, usual, slopes=None):
    """the values at qs of the cubic interpolant kind through the real values y at the sorted points X: usual() in the
    arithmetic of doubles, and _wide_cubic's where that leaves their range"""
    if not _ordinary(X, y, kind == "spline") or slopes is not None and not _ordinary([0.0, 1.0], slopes):
        return _wide_cubic(kind, X, y, qs, slopes)
    r = usual()
    if np.all(np.isfinite(X)) and np.all(np.isfinite(y)):
        redo = (np.abs(qs) > 2.0 ** 200) & np.isfinite(qs)
        if np.any(redo):
            r[redo] = _wide_cubic(kind, X, y, qs[redo], slopes)
    return r


def _pp_or_values(kind, x, y, xq):
    # (single data give a single result, computed in double and rounded)
    # (the samples with a NaN value left out, for all the values at that site: the pages say that only generated code
    # keeps them)
    S, Y, vec = _xy_data(x, y)
    dims = [1] if vec else [int(k) for k in _m._dims(y)[:-1]]
    ends = 1 if Y.shape[1] == S.size + 2 else 0
    sites = (x, y)
    if Y.shape[1] == S.size + 2 * ends:
        nan = np.any(np.isnan(Y), axis=0)
        if ends:
            nan[0] = nan[-1] = False
        if np.any(nan):
            S, Y = S[~nan[ends:nan.size - ends]], Y[:, ~nan]
            if S.size < 2:
                raise _err("There must be at least two data sites whose values are not NaN.")
            sites = (_box(np.array(S.reshape((-1, 1)))), _unmat(Y))
    builder = _spline_pp if kind == "spline" else lambda a, b: _pchip_pp(a, b, kind)
    if xq is None:
        X, C, dim, _ = builder(*sites)
        return _pp(X, C, X.size - 1, C.shape[1], dims if len(dims) > 1 else dim, _m._float_class(x), _m._float_class(x, y))
    qs = _arr(xq).astype(np.float64).reshape(-1)
    parts = [Y.real, Y.imag] if np.iscomplexobj(Y) else [Y]
    far = S.size > 1 and Y.shape[1] == S.size + 2 * ends and np.all(np.isfinite(S)) and np.all(np.isfinite(Y))
    if far and not all([_ordinary(S, r[ends:r.size - ends], kind == "spline") and (not ends or _ordinary([0.0, 1.0], [r[0], r[-1]])) for P in parts for r in P]):
        # (points, values or slopes far from 1)
        _cubic_admit(kind, S.size, Y.shape[0], Y.shape[0] * len(parts), 0)
        vals = [np.array([_wide_cubic(kind, S.tolist(), r[ends:r.size - ends].tolist(), qs, [float(r[0]), float(r[-1])] if ends else None)
                          for r in P]) for P in parts]
        vals = vals[0] if len(parts) == 1 else _m._cplx(*vals)
    else:
        X, C, dim, _ = builder(*sites)
        vals = _ppval(X, C, dim, qs)
        redo = (np.abs(qs) > 2.0 ** 200) & np.isfinite(qs)
        if far and np.any(redo):
            for i in range(dim):
                v = [_wide_cubic(kind, S.tolist(), P[i, ends:P.shape[1] - ends].tolist(), qs[redo], [float(P[i, 0]), float(P[i, -1])] if ends else None)
                     for P in parts]
                vals[i, redo] = v[0] if len(v) == 1 else _m._cplx(*v)
    # (at a data site its value, which the piece that ends there only rounds to)
    k = np.minimum(np.searchsorted(S, qs), S.size - 1)
    at = S[k] == qs
    vals[:, at] = Y[:, k[at] + ends]
    return _single_of(_pp_shaped(vals, dims, xq), x, y, xq)


def _single_of(r, *xs):
    """r, computed in double: single when one of xs is"""
    return _m._finish(_m._farr(r), "single") if "single" in [_m.class_(x) for x in xs] else r


@_bs("spline")
def spline_(x, y, xq=None):
    return _pp_or_values("spline", x, y, xq)


@_bs("pchip")
def pchip_(x, y, xq=None):
    return _pp_or_values("pchip", x, y, xq)


@_bs("makima")
def makima_(x, y, xq=None):
    """makima(x, y, xq): the modified Akima piecewise cubic through y at x, at the points xq; pp = makima(x, y) is it
    as a piecewise polynomial for ppval. y's last dimension goes with x; samples whose value is NaN are left out"""
    for a in (x, y) if xq is None else (x, y, xq):
        if _m.class_(a) not in ("double", "single"):
            raise _err("makima: x, y and xq must be double or single, not %s." % _m.class_(a))
        if a is not y and (_arr(a).dtype.kind == "c" or a is x and np.any(np.isnan(_arr(a)))):
            raise _err("makima: %s must be real%s." % (("x", ", without NaN") if a is x else ("xq", "")))
    if _m._numel(x) < 2:
        raise _err("makima: at least two data sites are needed.")
    return _pp_or_values("makima", x, y, xq)


@_bs("ppval")
def ppval_(pp, xx):
    br, C, dim = _pp_parts(pp)
    d = pp.a[0]
    r = _pp_shaped(_ppval(br, C, dim, _arr(xx).astype(np.float64).reshape(-1)), _pp_dims(pp), xx)
    return _single_of(r, d["breaks"], d["coefs"], xx)


@_bs("mkpp")
def mkpp_(breaks, coefs, d=1.0):
    br = _arr(breaks).reshape(-1).astype(np.float64)
    dims = [_m._int_arg(float(k), "dimension") for k in _arr(d).reshape(-1).tolist()] or [1]
    dim = _m._prod(dims)
    C = _m._farr(coefs)
    pieces = br.size - 1
    if C.size % (pieces * dim):
        raise _err("The number of coefficients does not match the number of pieces and the dimension.")
    order = C.size // (pieces * dim)
    # (coefs of another shape, a vector or an N-D array say: in MATLAB's element order, down the columns, as reshape does)
    C = C.reshape((order, pieces * dim)).T
    return _pp(br, C, pieces, order, dims if len(dims) > 1 else dim, _m._float_class(breaks), _m._float_class(coefs))


@_bi("unmkpp")
def unmkpp_(nargout, pp):
    br, C, dim = _pp_parts(pp)
    d = pp.a[0]
    out = [_m._finish(np.array(br.reshape((-1, 1))), _m._float_class(d["breaks"])),
           _m._finish(_m._contig(C.T), _m._float_class(d["coefs"])), float(br.size - 1), float(C.shape[1]), d.get("dim", 1.0)]
    return out[0] if nargout <= 1 else out[:nargout]


# ------------------------------------------------------------------ interp2

def _fill_value(v, fname):
    """the value for queries outside the grid: a real or complex scalar"""
    if _m._numel(v) != 1 or _m.class_(v) not in ("double", "single"):
        raise _err("%s: the extrapolation value must be a double or single scalar." % fname)
    return _m._farr(v).reshape(-1).tolist()[0]


@_bs("interp2")
def interp2_(*args):
    """interp2(X, Y, V, Xq, Yq[, method[, extrapval]]), interp2(V, Xq, Yq), interp2(V[, k]):
    linear (the default), nearest, cubic (Keys's cubic convolution, on a
    uniform grid) or spline (a tensor-product not-a-knot spline, which
    extrapolates unless given extrapval); the grid increasing or decreasing"""
    args = list(args)
    vcls = _m.class_(args[2] if sum(1 for a in args if not _istext(a)) >= 5 else args[0]) if args else "double"
    single = vcls == "single"
    method, extrap = "linear", None
    if args and not _istext(args[-1]) and len(args) >= 2 and _istext(args[-2]):
        extrap = _fill_value(args.pop(), "interp2")
    if args and _istext(args[-1]):
        method = _text(args.pop()).lower().lstrip("*")
    if method not in ("linear", "nearest", "cubic", "spline"):
        raise _err("Invalid interpolation method." if method not in ("makima", "pchip") else
                   "interp2: the '%s' method is not supported in Sagebrush." % method)
    if vcls in _m._INTS and method != "nearest":
        # (the page: "If V has an integer type, then the interpolation method must be "nearest"")
        raise _err("interp2: values of an integer class are interpolated only by the 'nearest' method.")
    if len(args) in (1, 2):
        V = _mat(args[0])
        k = _m._int_arg(args[1]) if len(args) == 2 else 1
        m, n = V.shape
        x = np.arange(1.0, n + 1)
        y = np.arange(1.0, m + 1)
        step = 2.0 ** -k
        Xq, Yq = np.meshgrid(np.arange(1.0, n + step / 2, step), np.arange(1.0, m + step / 2, step))
    elif len(args) == 3:
        _same_query_type(args[1:3])
        V = _mat(args[0])
        m, n = V.shape
        x, y = np.arange(1.0, n + 1), np.arange(1.0, m + 1)
        Xq, Yq = _mat(args[1]), _mat(args[2])
    else:
        _same_query_type(args[3:5])
        Xa, Ya, V, Xq, Yq = _mat(args[0]), _mat(args[1]), _mat(args[2]), _mat(args[3]), _mat(args[4])
        x = Xa[0, :] if Xa.ndim == 2 and Xa.shape[0] > 1 and Xa.shape == V.shape else Xa.reshape(-1)
        y = Ya[:, 0] if Ya.ndim == 2 and Ya.shape[1] > 1 and Ya.shape == V.shape else Ya.reshape(-1)
    x = np.asarray(x, dtype=np.float64)
    y = np.asarray(y, dtype=np.float64)
    if V.shape != (y.size, x.size):
        raise _err("The lengths of X and Y must match the size of V.")
    # (a decreasing grid: the same data, increasing)
    for axis, g in ((1, x), (0, y)):
        dg = np.diff(g)
        if dg.size and not np.all(dg > 0):
            if not np.all(dg < 0):
                raise _err("The grid vectors must be strictly monotonic.", "MATLAB:griddedInterpolant:NonMonotonicCompVecsErrId")
            V = V[:, ::-1] if axis == 1 else V[::-1, :]
            if axis == 1:
                x = x[::-1]
            else:
                y = y[::-1]
    # (a vector of x queries and one of y queries, of different orientations: their grid)
    if Xq.size > 1 and Yq.size > 1 and (Xq.shape[0] == 1 and Yq.shape[1] == 1 or Xq.shape[1] == 1 and Yq.shape[0] == 1):
        Xq, Yq = np.meshgrid(Xq.reshape(-1), Yq.reshape(-1))
    shape = Xq.shape
    xq, yq = Xq.reshape(-1).astype(np.float64), Yq.reshape(-1).astype(np.float64)
    (x, y), (xq, yq) = _within_range([x, y], [xq, yq])
    out = np.full(xq.size, np.nan, dtype=np.complex128 if V.dtype.kind == "c" or isinstance(extrap, complex) else np.float64)
    inside = (xq >= x[0]) & (xq <= x[-1]) & (yq >= y[0]) & (yq <= y[-1])
    if method == "spline" and extrap is None:
        # (the spline's own extrapolation, where the query is a number)
        inside = ~(np.isnan(xq) | np.isnan(yq))
    if method == "cubic":
        _uniform_step(x, "x")
        _uniform_step(y, "y")
        res = _interp_axes([y, x], V, [yq, xq], "cubic", None)
    elif method == "spline":
        # (along x for each row, then along y)
        res = np.zeros(xq.size, dtype=V.dtype)
        rowsplines = [_spline_pp(_box(np.array(x.reshape((-1, 1)))), _box(np.array(V[i].reshape((-1, 1)))))[:2] for i in range(y.size)]
        for q in range(xq.size):
            col = np.array([_ppval(br, C, 1, np.array([xq[q]]))[0, 0] for br, C in rowsplines])
            br, C, _, _ = _spline_pp(_box(np.array(y.reshape((-1, 1)))), _box(np.array(col.reshape((-1, 1)))))
            res[q] = _ppval(br, C, 1, np.array([yq[q]]))[0, 0]
    else:
        i = np.clip(np.searchsorted(x, xq, side="right") - 1, 0, max(x.size - 2, 0))
        j = np.clip(np.searchsorted(y, yq, side="right") - 1, 0, max(y.size - 2, 0))
        if method == "nearest":
            ii = np.where((x.size > 1) & (xq - x[i] >= x[np.minimum(i + 1, x.size - 1)] - xq), np.minimum(i + 1, x.size - 1), i)
            jj = np.where((y.size > 1) & (yq - y[j] >= y[np.minimum(j + 1, y.size - 1)] - yq), np.minimum(j + 1, y.size - 1), j)
            res = V[jj, ii]
        else:
            # (along x, then along y, each step (1 - t) a + t b: MATLAB's rounding)
            i1, j1 = np.minimum(i + 1, x.size - 1), np.minimum(j + 1, y.size - 1)
            with np.errstate(invalid="ignore", divide="ignore"):
                tx = np.where(i1 > i, (xq - x[i]) / (x[i1] - x[i]), 0.0)
                ty = np.where(j1 > j, (yq - y[j]) / (y[j1] - y[j]), 0.0)
            if single:
                # (single data in single, as MATLAB computes it: t rounded to single, then each step; complex data's
                # real and imaginary parts each so, observed MATLAB R2026b, 2026-11-24)
                tx, ty = tx.astype(np.float32), ty.astype(np.float32)

            def mix(t, a, b):
                # (at a grid line, its own values, whatever is beside it)
                with np.errstate(invalid="ignore", over="ignore"):
                    return np.where(t == 0, a, np.where(t == 1, b, (1 - t) * a + t * b))

            def lerp(W):
                return mix(ty, mix(tx, W[j, i], W[j, i1]), mix(tx, W[j1, i], W[j1, i1]))
            res = _by_parts(V, lerp) if single else _parts(V, lerp)
    out[inside] = res[inside]
    out[~inside] = _math.nan if extrap is None else extrap
    r = _unmat(out.reshape(shape))
    if vcls in _m._INTS and not isinstance(extrap, complex):
        # (V's elements in V's class; a query outside the grid, NaN, is that class's 0. There are no complex integers:
        # with a complex extrapolation value the result is double)
        return _m._finish(_m._farr(r), vcls)
    # (a single V gives a single result, as in MATLAB: linear and nearest computed in single; cubic and spline in
    # double, then rounded)
    return _m._canon(_arr(r).astype(np.float32 if out.dtype.kind != "c" else np.complex64)) if single else r


def _keys(t):
    """Keys's cubic convolution kernel (a = -1/2)"""
    t = np.abs(t)
    return np.where(t <= 1, (1.5 * t - 2.5) * t * t + 1,
                    np.where(t < 2, ((-0.5 * t + 2.5) * t - 4) * t + 2, 0.0))


def _keys_extend(V, axis):
    """V with a point more at each end of an axis, by Keys's boundary
    condition (the cubic through the end values): 3 f0 - 3 f1 + f2"""
    M = np.moveaxis(V, axis, 0)
    lo = 3 * M[0] - 3 * M[1] + M[2]
    hi = 3 * M[-1] - 3 * M[-2] + M[-3]
    return np.moveaxis(np.concatenate([lo[None], M, hi[None]], axis=0), 0, axis)


def _uniform_step(g, what):
    if g.size < 3:
        raise _err("interp2: the 'cubic' method needs at least 3 grid points in each dimension.")
    h = (g[-1] - g[0]) / (g.size - 1)
    # (relative to the step, with a few units in the last place of the
    # coordinates for their rounding: the same answer wherever the grid is)
    tol = 64 * 2.220446049250313e-16 * abs(h) + 4 * 2.220446049250313e-16 * max(abs(g[0]), abs(g[-1]))
    if np.max(np.abs(np.diff(g) - h)) > tol:
        raise _err("interp2: the 'cubic' method needs uniformly spaced %s grid points (Sagebrush has no other cubic)." % what)
    return h


# ------------------------------------------------------------------ interp3

def _nd(v):
    """a value as a float array in MATLAB's index order (rows, columns, pages)"""
    a = _m._farr(v)
    a = np.array(a.T)
    while a.ndim < 3:
        a = a.reshape(a.shape + (1,))
    return a


def _un_nd(a):
    """an array in MATLAB's index order as a MATLAB value"""
    a = np.asarray(a)
    if a.ndim == 1:
        a = a.reshape((-1, 1))
    return _box(_m._contig(a.T))


def _grid_vec(G, axis, shape):
    """a grid's coordinates along axis: a vector of shape[axis] values, or a full grid array of V's shape
    varying only along axis"""
    a = _m._farr(G)
    if sum(1 for k in a.shape if k != 1) <= 1:
        if a.size != shape[axis]:
            raise _err("GridVectors must define a grid whose size is compatible with the Values array.", "MATLAB:griddedInterpolant:MixedGridCoordSizeErrId")
        return np.array(a.reshape(-1), dtype=np.float64)
    A = _nd(G)
    if A.shape != tuple(shape):
        raise _err("GridVectors must define a grid whose size is compatible with the Values array.", "MATLAB:griddedInterpolant:MixedGridCoordSizeErrId")
    idx = [0, 0, 0]
    idx[axis] = slice(None)
    g = A[tuple(idx)]
    if not np.all(A == np.expand_dims(g, tuple(k for k in range(3) if k != axis))):
        raise _err("Input grid is not a valid MESHGRID.", "MATLAB:interp3:InvalidMeshgrid")
    return np.array(g, dtype=np.float64)


def _within_range(grids, qs):
    """the grid vectors and query coordinates, a dimension's divided by 4 where the grid's extent overflows"""
    for k, g in enumerate(grids):
        if abs(float(g[-1]) - float(g[0])) == _math.inf:
            grids, qs = list(grids), list(qs)
            grids[k], qs[k] = g / 4, qs[k] / 4
    return grids, qs


def _spline_slopes_along(g, V, k):
    """the slopes at the grid points g of V's not-a-knot splines along its axis k"""
    M = np.moveaxis(V, k, 0)
    rows = M.reshape((g.size, -1))
    with np.errstate(all="ignore"):
        d = _m._spline_slopes([float(x) for x in g], list(rows), lambda: _cubic_admit("spline", g.size, 1, 0, 1))
        d = np.stack(d)
        delta = np.diff(rows, axis=0) / np.diff(g).reshape((-1, 1))
        # (a straight line's slopes are its chords')
        d = np.where((delta == delta[0]).all(axis=0), delta[0], d)
    return np.moveaxis(d.reshape(M.shape), 0, k)


def _spline_step(s, h, y0, y1, d0, d1):
    """the cubic with values y0, y1 and slopes d0, d1 at 0 and h, at s: as steps from y0, so that no large terms cancel"""
    with np.errstate(all="ignore"):
        delta, u = (y1 - y0) / h, s / h
        r = y0 + s * (d0 + u * ((3 * delta - 2 * d0 - d1) + u * (d0 + d1 - 2 * delta)))
        near = 2.0 ** -49 * np.abs(delta)
        # (outside the cell, slopes within the chord's rounding: the line, as _cubic_coefs has it)
        r = np.where(((s < 0) | (s > h)) & (np.abs(d0 - delta) <= near) & (np.abs(d1 - delta) <= near), y0 + s * delta, r)
        return np.where(s == h, y1 + 0 * r, r)


def _spline_at(grids, V, qs, seq):
    """V's tensor-product spline at scattered points. Its value in a cell comes from V and V's slopes along each set of
    axes at the cell's corners"""
    n = len(grids)
    cells = [np.clip(np.searchsorted(g, q, side="right") - 1, 0, g.size - 2) for g, q in zip(grids, qs)]
    slopes = {0: V}
    for m in range(1, 1 << n):
        k = m.bit_length() - 1
        slopes[m] = _spline_slopes_along(grids[k], slopes[m ^ (1 << k)], k)

    def value(level, at, m):
        if level < 0:
            return slopes[m][tuple(at)]
        k = seq[level]
        lo, hi = at[:k] + [cells[k]] + at[k + 1:], at[:k] + [cells[k] + 1] + at[k + 1:]
        x = grids[k][cells[k]]
        return _spline_step(qs[k] - x, grids[k][cells[k] + 1] - x, value(level - 1, lo, m), value(level - 1, hi, m),
                            value(level - 1, lo, m | 1 << k), value(level - 1, hi, m | 1 << k))
    r = value(n - 1, [None] * n, 0)
    # (value refers to itself: unbound, so that its arrays are freed now, not when a cycle is collected)
    del value
    return r


def _parts(V, f):
    """f of a complex V's real and imaginary parts apart, so that an Inf or NaN in one leaves the other"""
    if V.dtype.kind != "c":
        return f(V)
    re, im = f(V.real), f(V.imag)
    z = np.zeros(re.shape, dtype=np.complex128)
    z.real = re
    z.imag = im
    return z


def _by_parts(V, f):
    """f of single data V, a complex V's real and imaginary parts each in single, put together without arithmetic"""
    if V.dtype.kind != "c":
        return f(V.astype(np.float32))
    re, im = f(V.real.astype(np.float32)), f(V.imag.astype(np.float32))
    z = np.zeros(re.shape, dtype=np.complex64)
    z.real = re
    z.imag = im
    return z


def _interp_axes(grids, V, qs, method, extrap, seq=None):
    """V (in MATLAB's index order) on the increasing grid vectors grids[k] along axis k, at the query
    coordinates qs[k] (flat, one per axis): linear, nearest, cubic or spline, along the axes
    in the order seq (MATLAB's: columns, then rows, then pages); NaN, or extrap, outside the grid (a spline
    extrapolates when no extrap is given)"""
    n = len(grids)
    seq = list(seq) if seq is not None else ([1, 0] + list(range(2, n)) if n >= 2 else [0])
    grids, qs = _within_range(grids, qs)
    nq = qs[0].size
    inside = np.ones(nq, dtype=bool)
    for g, q in zip(grids, qs):
        inside &= (q >= g[0]) & (q <= g[-1])
    sel = inside if method != "spline" or extrap is not None else ~np.any([np.isnan(q) for q in qs], axis=0)
    if V.dtype.kind == "c":
        # (the real and imaginary parts apart: an Inf or NaN in one leaves the other)
        out = (_by_parts if V.dtype == np.complex64 else _parts)(V, lambda W: _interp_axes(grids, W, qs, method, None if extrap is None else 0.0, seq))
        out[~sel] = np.nan if extrap is None else extrap
        return out
    out = np.full(nq, np.nan)
    if method == "spline":
        out[sel] = _spline_at(grids, V, [q[sel] for q in qs], seq)
    elif method == "cubic":
        E = V
        with np.errstate(over="ignore", invalid="ignore"):
            for k in range(n):
                E = _keys_extend(E, k)
        # (the cell and the place in it from the grid points themselves: at one of them, exactly 0 or 1)
        ii, ts = [], []
        for g, q in zip(grids, qs):
            i = np.clip(np.searchsorted(g, q[inside], side="right") - 1, 0, g.size - 2)
            ii.append(i)
            ts.append((q[inside] - g[i]) / (g[i + 1] - g[i]))

        def conv(level, fixed):
            if level < 0:
                return E[tuple(fixed)]
            k = seq[level]
            acc = 0.0
            for o in range(4):
                w = _keys(ts[k] - (o - 1))
                with np.errstate(over="ignore", invalid="ignore"):
                    acc = acc + np.where(w == 0, 0.0, w * conv(level - 1, fixed[:k] + [ii[k] + o] + fixed[k + 1:]))
            return acc
        out[inside] = conv(n - 1, [None] * n)
        # (conv refers to itself: unbound, so that its arrays are freed now, not when a cycle is collected)
        del conv
    else:
        qi = [q[inside] for q in qs]
        lo, hi, t = [], [], []
        for g, q in zip(grids, qi):
            i = np.clip(np.searchsorted(g, q, side="right") - 1, 0, max(g.size - 2, 0))
            i1 = np.minimum(i + 1, g.size - 1)
            with np.errstate(invalid="ignore", divide="ignore"):
                tk = np.where(i1 > i, (q - g[i]) / (g[i1] - g[i]), 0.0)
            lo.append(i)
            hi.append(i1)
            t.append(tk)
        if method == "nearest":
            idx = tuple(np.where(tk >= 0.5, h, l) for l, h, tk in zip(lo, hi, t))
            out[inside] = V[idx]
        else:
            # (one axis at a time, in seq's order: each step (1 - t) a + t b between two values, as MATLAB rounds it)
            if V.dtype == np.float32:
                # (single data in single, as MATLAB computes it: t rounded to single, then each step; complex data's
                # real and imaginary parts each so, observed MATLAB R2026b, 2026-11-24)
                t = [tk.astype(np.float32) for tk in t]

            def mix(tk, a, b):
                # (at a grid line, its own values, whatever is beside it)
                with np.errstate(invalid="ignore", over="ignore"):
                    return np.where(tk == 0, a, np.where(tk == 1, b, (1 - tk) * a + tk * b))

            def corner(W, level, fixed):
                if level < 0:
                    return W[tuple(fixed)]
                k = seq[level]
                a = corner(W, level - 1, fixed[:k] + [lo[k]] + fixed[k + 1:])
                b = corner(W, level - 1, fixed[:k] + [hi[k]] + fixed[k + 1:])
                return mix(t[k], a, b)
            out[inside] = corner(V, n - 1, [None] * n)
            # (as conv above)
            del corner
    if extrap is not None:
        if isinstance(extrap, complex):
            out = out.astype(np.complex128)
        out[~inside] = extrap
    return out


def _same_query_type(qs):
    """MATLAB's refusal of query coordinates of single and double mixed (griddedInterpolant's)"""
    kinds = {_m.class_(q) for q in qs}
    if "single" in kinds and "double" in kinds:
        raise _err("All query coordinates must have the same type. Query coordinates must be of type double or single.",
                   "MATLAB:griddedInterpolant:QueryOfMixedDataTypesErrId")


def interp_method(m, fname):
    """a gridded interpolation method's name, lowercase; 'pchip', which MATLAB supports only in 1-D, is
    'linear' with MATLAB's warning"""
    method = _text(m).lower().lstrip("*")
    if method in ("linear", "nearest", "cubic", "spline"):
        return method
    if method == "pchip":
        _m.warning_("The 'pchip' method is only supported in 1D.\nReverting to the default 'linear' method because this condition is not met.")
        return "linear"
    if method in ("makima", "next", "previous"):
        raise _err("%s: the '%s' method is not supported in Sagebrush." % (fname, method), "Sagebrush:%s:unsupportedMethod" % fname)
    raise _err("The interpolation method must be 'linear', 'nearest', 'next', 'previous', 'pchip', 'cubic', 'spline', or 'makima'.",
               "MATLAB:griddedInterpolant:BadInterpTypeErrId")


def _cubic_or_else(grids, method):
    """'cubic' as MATLAB runs it on these grids: 'linear' when a dimension has fewer than 3 points, 'spline'
    when the spacing isn't uniform, each with MATLAB's warning"""
    if method != "cubic":
        return method
    if any(g.size < 3 for g in grids):
        _m.warning_("The 'cubic' method requires at least 3 points in each dimension.\nReverting to the default 'linear' method because this condition is not met.")
        return "linear"
    for g in grids:
        h = (g[-1] - g[0]) / (g.size - 1)
        tol = 64 * 2.220446049250313e-16 * abs(h) + 4 * 2.220446049250313e-16 * max(abs(g[0]), abs(g[-1]))
        if np.max(np.abs(np.diff(g) - h)) > tol:
            _m.warning_("The 'cubic' method requires the grid to have a uniform spacing.\nSwitching the method from 'cubic' to 'spline' because this condition is not met.")
            return "spline"
    return "cubic"


def _increasing(V, grids):
    """(grids, V) with each grid vector increasing: a decreasing one, and V along it, reversed"""
    grids = list(grids)
    for axis, g in enumerate(grids):
        if g.size != V.shape[axis]:
            raise _err("GridVectors must define a grid whose size is compatible with the Values array.", "MATLAB:griddedInterpolant:MixedGridCoordSizeErrId")
        dg = np.diff(g)
        if dg.size and not np.all(dg > 0):
            if not np.all(dg < 0):
                raise _err("The grid vectors must be strictly monotonic.", "MATLAB:griddedInterpolant:NonMonotonicCompVecsErrId")
            grids[axis] = g[::-1]
            V = np.flip(V, axis)
    return grids, V


def volume_args(args, fname):
    """(x, y, z, V, rest) from (X, Y, Z, V, ...) or (V, ...): the grid vectors as given and V in MATLAB's
    index order; n_rest is how many arguments follow the volume (3 for interp3's queries or slice's planes)"""
    if len(args) == 7:
        V = _nd(args[3])
        # (full grid arrays: all three of one 3-D size, or MATLAB's grid-structure error; then V's size)
        full = [_m._dims(G) for G in args[:3] if sum(1 for k in _m._dims(G) if k != 1) > 1]
        if full and (len(full) != 3 or len(set(full)) != 1 or len(full[0]) != 3):
            raise _err("Grid arrays must have NDGRID structure.", "MATLAB:griddedInterpolant:BadGridErrId")
        return _grid_vec(args[0], 1, V.shape), _grid_vec(args[1], 0, V.shape), _grid_vec(args[2], 2, V.shape), V, list(args[4:])
    if len(args) == 4:
        V = _nd(args[0])
        y, x, z = (np.arange(1.0, s + 1) for s in V.shape)
        return x, y, z, V, list(args[1:])
    raise _err("Wrong number of input arguments.")


def interp_volume(x, y, z, V, xq, yq, zq, method="linear", extrap=None):
    """V on the grid vectors x, y, z (any monotonic order) at flat query coordinates"""
    grids, W = _increasing(V, [y, x, z])
    grids, qs = _within_range(grids, [yq, xq, zq])
    return _interp_axes(grids, W, qs, _cubic_or_else(grids, method), extrap)


@_bs("interp3")
def interp3_(*args):
    """interp3(X, Y, Z, V, Xq, Yq, Zq[, method[, extrapval]]), interp3(V, Xq, Yq, Zq), interp3(V[, k]):
    linear (the default), nearest, cubic (Keys's cubic convolution on a uniform grid, else as MATLAB falls
    back) or spline (tensor-product not-a-knot, which extrapolates); NaN outside the grid unless given
    extrapval; the grid increasing or decreasing"""
    args = list(args)
    method, extrap = "linear", None
    if len(args) >= 2 and not _istext(args[-1]) and _istext(args[-2]):
        extrap = _fill_value(args.pop(), "interp3")
    if args and _istext(args[-1]):
        method = interp_method(args.pop(), "interp3")
    if len(args) in (1, 2):
        V = _nd(args[0])
        k = _m._int_arg(args[1]) if len(args) == 2 else 1
        step = 2.0 ** -k
        y, x, z = (np.arange(1.0, s + 1) for s in V.shape)
        Yq, Xq, Zq = np.meshgrid(*(np.arange(1.0, s + step / 2, step) for s in V.shape), indexing="ij")
    elif len(args) == 4:
        _same_query_type(args[1:4])
        V = _nd(args[0])
        y, x, z = (np.arange(1.0, s + 1) for s in V.shape)
        Xq, Yq, Zq = _nd(args[1]), _nd(args[2]), _nd(args[3])
    elif len(args) == 7:
        _same_query_type(args[4:7])
        x, y, z, V, q = volume_args(args, "interp3")
        Xq, Yq, Zq = (_nd(a) for a in q)
    else:
        raise _err("Wrong number of input arguments.")
    grids, V = _increasing(V, [y, x, z])
    # (vectors of queries of different orientations: their grid, as meshgrid makes it)
    vecs = [q for q in (Xq, Yq, Zq) if sum(1 for s in q.shape if s != 1) <= 1]
    if len(vecs) == 3 and len({tuple(q.shape) for q in (Xq, Yq, Zq)}) == 3:
        Yq, Xq, Zq = np.meshgrid(Yq.reshape(-1), Xq.reshape(-1), Zq.reshape(-1), indexing="ij")
    shapes = {q.shape for q in (Xq, Yq, Zq)}
    if len(shapes) != 1:
        raise _err("The query arrays must all be the same size.")
    shape = Xq.shape
    grids, qs = _within_range(grids, [Yq.reshape(-1), Xq.reshape(-1), Zq.reshape(-1)])
    method = _cubic_or_else(grids, method)
    single = _m.class_(args[3] if len(args) == 7 else args[0]) == "single"
    if method == "linear" and single:
        # (single data's linear interpolation in single, as MATLAB computes it; complex data stays complex)
        V = V.astype(np.complex64 if V.dtype.kind == "c" else np.float32)
    out = _interp_axes(grids, V, qs, method, extrap)
    r = _un_nd(out.reshape(shape))
    if single:
        return _m._canon(_arr(r).astype(np.complex64 if np.iscomplexobj(out) else np.float32))
    return r


# ------------------------------------------------------------------ interpn

def _spline_on_grid(grids, V, gq, extrap):
    """V's spline (see _interp_axes) on the grid of the query vectors gq, one axis at a time"""
    grids, gq = _within_range(grids, gq)
    if V.dtype.kind == "c":
        r = _parts(V, lambda W: _spline_on_grid(grids, W, gq, None if extrap is None else 0.0)).reshape(tuple(q.size for q in gq))
    else:
        r = V
    sel = np.ones(tuple(q.size for q in gq), dtype=bool)
    for k, (g, q) in enumerate(zip(grids, gq)):
        ok = ~np.isnan(q) if extrap is None else (q >= g[0]) & (q <= g[-1])
        sel &= ok.reshape(tuple(-1 if j == k else 1 for j in range(len(gq))))
        if V.dtype.kind != "c":
            i = np.clip(np.searchsorted(g, q, side="right") - 1, 0, g.size - 2)
            M, d = np.moveaxis(r, k, 0), np.moveaxis(_spline_slopes_along(g, r, k), k, 0)
            wide = (-1,) + (1,) * (M.ndim - 1)
            r = np.moveaxis(_spline_step((q - g[i]).reshape(wide), (g[i + 1] - g[i]).reshape(wide), M[i], M[i + 1], d[i], d[i + 1]), 0, k)
    if isinstance(extrap, complex):
        r = r.astype(np.complex128)
    r = np.array(r)
    r[~sel] = np.nan if extrap is None else extrap
    return r.reshape(-1)


def _along(dims):
    """the dimension a vector's values run along, None for one value, -1 for what isn't a vector"""
    long = [k for k, s in enumerate(dims) if s != 1]
    return None if not long else long[0] if len(long) == 1 else -1


def _real_floats(vs, message, ident=""):
    for v in vs:
        if _m.class_(v) not in ("double", "single") or _arr(v).dtype.kind == "c":
            raise _err(message, ident)


@_bs("interpn")
def interpn_(*args):
    """interpn(X1, ..., Xn, V, Xq1, ..., Xqn[, method[, extrapval]]), interpn(V, Xq1, ..., Xqn), interpn(V[, k]):
    interp3's methods in any number of dimensions, on an ndgrid grid (Xk along V's dimension k); in one dimension
    also pchip and makima. V's dimensions past the n-th are data sets of their own"""
    args = list(args)
    name, extrap = None, None
    if len(args) >= 2 and not _istext(args[-1]) and _istext(args[-2]):
        extrap = _fill_value(args.pop(), "interpn")
    if args and _istext(args[-1]):
        name = args.pop()
    m = len(args)
    if m == 0 or any(_istext(a) for a in args):
        raise _err("Wrong number of input arguments.")
    first = _m._dims(args[0])
    vec = _along(first) != -1
    # (which form: V and k; the grid, V and the queries; or V and the queries)
    refine = m == 1 or m == 2 and _m._numel(args[1]) == 1
    n = m // 2
    if refine:
        n, X, V, Xq = 1 if vec else len(first), None, args[0], None
    elif m == 2:
        X, V, Xq = None, args[0], args[1:]
    elif m % 2 and len(first) <= max(n, 2) and (n > 1 or vec):
        X, V, Xq = args[:n], args[n], args[n + 1:]
    else:
        n, X, V, Xq = m - 1, None, args[0], args[1:]
    method = "linear" if name is None else _text(name).lower().lstrip("*")
    if n > 1 or method not in ("pchip", "makima"):
        method = "linear" if name is None else interp_method(name, "interpn")

    cls = _m.class_(V)
    whole = cls.startswith(("int", "uint"))
    if not whole and cls not in ("double", "single"):
        raise _err("interpn: the values must be numeric, not %s." % cls)
    if whole and method != "nearest":
        raise _err("interpn: integer values need the 'nearest' method.")
    A = np.array(_arr(V).T) if whole else _nd(V)
    dims = tuple(_m._dims(V))
    if n == 1 and _along(dims) != -1:
        shape, rest = (_m._numel(V),), ()
    else:
        dims = dims + (1,) * (n - len(dims))
        shape, rest = dims[:n], dims[n:]
    if min(shape) < 2:
        raise _err("Interpolation requires at least two sample points in each dimension.")
    A = A.reshape(shape + (_m._prod(rest),))

    if X is None:
        grids = [np.arange(1.0, s + 1) for s in shape]
    else:
        _real_floats(X, "interpn: the grid coordinates must be real double or single values.")
        bad = _err("GridVectors must define a grid whose size is compatible with the Values array.", "MATLAB:griddedInterpolant:MixedGridCoordSizeErrId")
        if all(_along(_m._dims(G)) != -1 for G in X):
            grids = [np.array(_m._farr(G).reshape(-1), dtype=np.float64) for G in X]
            if tuple(g.size for g in grids) != tuple(shape):
                raise bad
        else:
            sizes = {tuple(_m._dims(G)) for G in X}
            if len(sizes) != 1:
                raise _err("Grid arrays must have NDGRID structure.", "MATLAB:griddedInterpolant:BadGridErrId")
            size = sizes.pop()
            if size + (1,) * (n - len(size)) != tuple(shape):
                raise bad
            grids = []
            for k, G in enumerate(X):
                a = np.moveaxis(_nd(G).reshape(shape), k, 0)
                g = a[(slice(None),) + (0,) * (n - 1)]
                if not np.all(a == g.reshape((-1,) + (1,) * (n - 1))):
                    raise _err("Grid arrays must have NDGRID structure.", "MATLAB:griddedInterpolant:BadGridErrId")
                grids.append(np.array(g, dtype=np.float64))

    gq = None
    if refine:
        k = 1.0
        if m == 2:
            _real_floats(args[1:], "interpn: k must be a nonnegative integer scalar.")
            k = _scalar(args[1])
            if not (0 <= k < _math.inf and k == _math.floor(k)):
                raise _err("interpn: k must be a nonnegative integer scalar.")
        if k == 0:
            return V
        gq = [np.arange(1.0, s + 2.0 ** -k / 2, 2.0 ** -k) for s in shape]
        qshape = tuple(gq[0].size if s != 1 else 1 for s in dims) if vec else tuple(q.size for q in gq)
    else:
        _same_query_type(Xq)
        _real_floats(Xq, "Query coordinates must be of type double or single, and real.")
        sizes = [tuple(_m._dims(q)) for q in Xq]
        grids, qs = _within_range(grids, [np.array(_nd(q).reshape(-1), dtype=np.float64) for q in Xq])
        ways = {_along(s) for s in sizes}
        if len(set(sizes)) == 1:
            qshape = sizes[0]
            if n == 1:
                gq = qs
        elif -1 not in ways and len(ways - {None}) > 1:
            # (vectors of different orientations: their grid)
            gq = qs
            qshape = tuple(q.size for q in gq)
        else:
            raise _err("interpn: the query arrays must be of one size, or vectors of different orientations for a grid.")
    if gq is not None and (method != "spline" or n == 1):
        qs = [np.array(g.reshape(-1)) for g in np.meshgrid(*gq, indexing="ij")]

    grids, A = _increasing(A, grids)  # (A's last axis, the data sets, has no grid)
    method = _cubic_or_else(grids, method)
    if whole:
        # (the nearest value itself, whatever its size: no trip through a double)
        at = _interp_axes(grids, np.arange(float(_m._prod(shape))).reshape(shape), qs, "nearest", None, range(n))
        if np.isnan(at).any():
            raise _err("interpn: query points outside the grid are not supported for integer values in Sagebrush.")
        out = A.reshape((_m._prod(shape), A.shape[-1]))[at.astype(np.int64)]
        return _un_nd(out.reshape(tuple(qshape) + tuple(rest)))
    if method == "linear" and cls == "single":
        A = A.astype(np.complex64 if A.dtype.kind == "c" else np.float32)
    pages = []
    for p in range(A.shape[-1]):
        W = A[..., p]
        if method in ("pchip", "makima"):
            import _matlab_poly
            r = np.array(_m._farr(_matlab_poly.interp1_n(_un_nd(grids[0]), _un_nd(W), _un_nd(qs[0]), Char(method))).reshape(-1))
            out_of = ~((qs[0] >= grids[0][0]) & (qs[0] <= grids[0][-1]))
            if method == "makima" and extrap is None:
                out_of = np.isnan(qs[0])
            if isinstance(extrap, complex):
                r = r.astype(np.complex128)
            r[out_of] = np.nan if extrap is None else extrap
        elif method == "spline" and gq is not None:
            r = _spline_on_grid(grids, W, gq, extrap)
        else:
            r = _interp_axes(grids, W, qs, method, extrap, range(n))
        pages.append(r)
    out = np.stack(pages, axis=-1) if pages else np.zeros((_m._prod(qshape), 0))
    r = _un_nd(out.reshape(tuple(qshape) + tuple(rest)))
    if cls == "single":
        return _m._canon(_arr(r).astype(np.complex64 if out.dtype.kind == "c" else np.float32))
    return r


# ------------------------------------------------------------------ numgrid, delsq

@_bs("numgrid")
def numgrid_(region, n):
    """numgrid(R, n): the points of an n-by-n grid over -1 <= x <= 1,
    -1 <= y <= 1 that lie in the region R, numbered 1, 2, ... down the
    columns, 0 elsewhere (the boundary is always 0), as MATLAB's
    documentation describes it.  'S' is the whole square; 'L' the L-shaped
    domain, the square without one quarter: with x_i = -1 + 2(i-1)/(n-1),
    the points with x_row >= 0 and x_col <= 0 are left out, which gives the
    published numgrid('L',10) and the published counts 675 (n = 32), 75
    (n = 12) and 2945 (n = 65).  The other regions the documentation names
    ('C', 'D', 'A', 'H', 'B', 'N') are only described in words, which do not
    fix their shapes on the grid, so Sagebrush refuses them"""
    if not _istext(region) or len(_text(region)) != 1:
        raise _err("numgrid: the region must be one character.")
    r = _text(region)
    if r not in ("S", "L"):
        if r in ("C", "D", "A", "H", "B", "N"):
            raise _err("numgrid: the region '%s' is not supported in Sagebrush (only 'S' and 'L')." % r)
        raise _err("numgrid: unknown region '%s'." % r)
    if type(n) is Char or not _m._isnumlike(n) or _m._numel(n) != 1:
        raise _err("numgrid: n must be a positive integer.")
    nn = _scalar(n)
    if nn != _math.floor(nn) or nn < 1:
        raise _err("numgrid: n must be a positive integer.")
    nn = int(nn)
    x = np.array([-1.0 + 2.0 * i / (nn - 1) for i in range(nn)]) if nn > 1 else np.array([0.0])
    inside = np.zeros((nn, nn), dtype=bool)
    inside[1:nn - 1, 1:nn - 1] = True
    if r == "L":
        inside &= ~((x[:, None] >= 0) & (x[None, :] <= 0))
    G = np.zeros((nn, nn))
    k = 0
    for j in range(nn):
        for i in range(nn):
            if inside[i, j]:
                k += 1
                G[i, j] = k
    return _unmat(G)


@_bi("delsq")
def delsq_(nargout, g):
    """delsq(G): the five-point finite difference Laplacian on the grid G
    that numgrid makes, a sparse matrix as MATLAB's documentation describes
    it: for each numbered point p, 4 at (p, p) and -1 at (p, q) for each of
    its four neighbours (up, down, left, right) numbered q; the published
    nnz(delsq(numgrid('S',200))) = 195228 is this stencil's"""
    import _matlab_sparse as _sp
    if type(g) is Char or not _m._isnumlike(g):
        raise _err("delsq: the input must be a numbered grid, as numgrid makes.")
    G = _mat(g)
    if G.ndim != 2:
        raise _err("delsq: the input must be a matrix.")
    G = np.array(G, dtype=float)
    N = int(np.max(G)) if G.size else 0
    rows, cols, vals = [], [], []
    m, n = G.shape
    for i in range(m):
        for j in range(n):
            p = int(G[i, j])
            if p <= 0:
                continue
            rows.append(p - 1)
            cols.append(p - 1)
            vals.append(4.0)
            for di, dj in ((-1, 0), (1, 0), (0, -1), (0, 1)):
                a, b = i + di, j + dj
                if 0 <= a < m and 0 <= b < n and G[a, b] > 0:
                    rows.append(p - 1)
                    cols.append(int(G[a, b]) - 1)
                    vals.append(-1.0)
    return _sp.make(N, N, rows, cols, vals)


# ------------------------------------------------------------------ isosurface (marching cubes)

# A cube's corners are numbered by their offsets: bit 0 one step along x (a column), bit 1 along y (a row),
# bit 2 along z (a page); its 12 edges join corners that differ in one bit.  Each corner is inside (its value
# above the level) or not, and the surface crosses each edge whose two corners differ.  The triangles of
# each of the 256 cases are worked out here, by walking the cube's faces rather than from a stored table:
# around each face, counterclockwise as seen from outside the cube, every edge the walk enters the inside
# by is joined to the next edge it leaves by.  On a face with two inside corners at opposite ends of a
# diagonal that keeps them apart, and two cubes sharing a face join the same edges there, so the surface
# has no cracks.  Each face's segments meet the next face's at the edge they share, closing into loops;
# each loop is cut into triangles fanning from one of its edges, and all are wound the same way round.
_CUBE_EDGES = [(a, a | b) for b in (1, 2, 4) for a in range(8) if not a & b]


def _cube_faces():
    """the cube's 6 faces, each its 4 corners counterclockwise as seen from outside"""
    out = []
    for axis in range(3):
        u, v = (axis + 1) % 3, (axis + 2) % 3
        for side in (0, 1):
            ring = [(side << axis) | (a << u) | (b << v) for a, b in ((0, 0), (1, 0), (1, 1), (0, 1))]
            out.append(ring if side else ring[::-1])
    return out


def _mc_cases():
    """for each of the 256 cases (bit c set: corner c inside), its triangles as triples of cube edges"""
    edge_of = {frozenset(e): k for k, e in enumerate(_CUBE_EDGES)}
    faces = _cube_faces()
    # (the faces each edge is on, as bits)
    on_face = [sum(1 << f for f, ring in enumerate(faces) if a in ring and b in ring) for a, b in _CUBE_EDGES]
    cases = []
    for mask in range(256):
        inside = [(mask >> c) & 1 for c in range(8)]
        nxt = {}
        for ring in faces:
            cross = [(i, inside[ring[i]]) for i in range(4) if inside[ring[i]] != inside[ring[(i + 1) % 4]]]
            for q, (i, leaving) in enumerate(cross):
                if not leaving:
                    # (entering the inside here: joined to the next edge, where the walk leaves it)
                    j = cross[(q + 1) % len(cross)][0]
                    nxt[edge_of[frozenset((ring[i], ring[(i + 1) % 4]))]] = edge_of[frozenset((ring[j], ring[(j + 1) % 4]))]
        tris = []
        while nxt:
            # (each loop fans from the edge just before its highest-numbered one)
            top = max(nxt)
            loop = [top]
            e = nxt.pop(top)
            while e != top:
                loop.append(e)
                e = nxt.pop(e)
            loop = loop[-1:] + loop[:-1]
            # (unless one of its triangles would then lie in a face of the cube, three of its corners on that face,
            # where the neighbouring cube's triangles would lie over it: then from the next edge round that leaves
            # none there)
            for turn in range(len(loop)):
                fan = loop[turn:] + loop[:turn]
                if not any(on_face[fan[0]] & on_face[fan[t]] & on_face[fan[t + 1]] for t in range(1, len(fan) - 1)):
                    loop = fan
                    break
            # (wound so that the right-hand normal points out of the region below the level, as MATLAB's
            # faces are: a closed surface around low values has a positive signed volume)
            tris += [(loop[0], loop[t + 1], loop[t]) for t in range(1, len(loop) - 1)]
        cases.append(tris)
    return cases


_MC = []


def isosurface_mesh(x, y, z, V, iso, C=None, share=True, held=0):
    """the isosurface V == iso of V on the grid vectors x, y, z (V in MATLAB's index order: rows follow y,
    columns x, pages z): (faces, vertices, colors), faces an F-by-3 array of 1-based vertex indices, the
    vertices on the grid's edges where V crosses iso (linearly between the two corners), each edge's one
    vertex shared by the faces around it unless share is false; colors C interpolated there the same way.
    A face with a corner on an edge to a NaN or infinite value is dropped.  held: the bytes the caller keeps
    alive meanwhile (its copies of V and C), counted in each admission"""
    if not _MC:
        _MC.extend(_mc_cases())
    m, n, p = V.shape
    empty = (np.zeros((0, 3)), np.zeros((0, 3)), np.zeros((0, 1)))
    if m < 2 or n < 2 or p < 2:
        return empty
    # (admitted before anything is made: each point's inside flag and the two comparisons it is made of, each cell's
    # case and its copies, about 32 bytes)
    _m._admit_bytes(held + 3 * m * n * p + (m - 1) * (n - 1) * (p - 1) * 32, "An isosurface of a %dx%dx%d volume" % (m, n, p))
    with np.errstate(invalid="ignore"):
        # (a NaN or infinite corner is never inside: an infinite one is taken as a NaN, its faces dropped below)
        inside = (V > iso) & np.isfinite(V)
    case = np.zeros((m - 1, n - 1, p - 1), dtype=np.int64)
    for c in range(8):
        sl = (slice((c >> 1) & 1, (c >> 1 & 1) + m - 1), slice(c & 1, (c & 1) + n - 1), slice((c >> 2) & 1, (c >> 2 & 1) + p - 1))
        case |= inside[sl].astype(np.int64) << c
    # (the cells in MATLAB's order, rows fastest, then columns, then pages)
    flat = np.ascontiguousarray(case.transpose(2, 1, 0)).reshape(-1)
    cells = np.flatnonzero((flat > 0) & (flat < 255))
    if not cells.size:
        return empty
    ntri = np.array([len(t) for t in _MC])
    width = int(ntri.max())
    table = np.full((256, width, 3), -1, dtype=np.int64)
    for k, t in enumerate(_MC):
        if t:
            table[k, :len(t)] = t
    cs = flat[cells]
    # (and the faces' arrays, with the cases still held: each corner's edge, its corners' indices and values, its
    # point, and the sort that merges the points, about 240 bytes; each cut cell's 12 edges)
    _m._admit_bytes(held + m * n * p + case.size * 16 + int(ntri[cs].sum()) * 3 * 240 + cells.size * 12 * 8 * 2,
                    "An isosurface of %d faces" % int(ntri[cs].sum()))
    i = cells % (m - 1)
    j = (cells // (m - 1)) % (n - 1)
    k = cells // ((m - 1) * (n - 1))
    # (the grid's edges numbered x-edges first, then y, then z, each set in MATLAB's order)
    nx, ny = m * (n - 1) * p, (m - 1) * n * p
    gid = np.empty((cells.size, 12), dtype=np.int64)
    for e, (a, b) in enumerate(_CUBE_EDGES):
        di, dj, dk = i + ((a >> 1) & 1), j + (a & 1), k + ((a >> 2) & 1)
        bit = a ^ b
        if bit == 1:
            gid[:, e] = di + m * (dj + (n - 1) * dk)
        elif bit == 2:
            gid[:, e] = nx + di + (m - 1) * (dj + n * dk)
        else:
            gid[:, e] = nx + ny + di + m * (dj + n * dk)
    T = table[cs]
    keep = np.arange(width)[None, :] < ntri[cs][:, None]
    rows = np.repeat(np.arange(cells.size), width).reshape(cells.size, width)[keep]
    G = gid.reshape(-1)[rows.reshape(-1, 1) * 12 + T[keep]]
    if not np.isfinite(V).all():
        # (a face with a corner on an edge to a NaN corner is dropped, as MATLAB drops them; to an infinite one
        # likewise, where MATLAB gives NaN vertices instead)
        G = G[np.isfinite(_edge_values(G.reshape(-1), V, nx, ny)).reshape(G.shape).all(axis=1)]
        if not G.size:
            return empty
    # (a vertex for each face's corner, merged below unless share is false)
    edges = G.reshape(-1)
    faces = np.arange(edges.size).reshape(G.shape)
    # (each edge's two corners, and where between them V reaches iso)
    ax = np.where(edges < nx, 0, np.where(edges < nx + ny, 1, 2))
    r = edges - np.where(ax == 0, 0, np.where(ax == 1, nx, nx + ny))
    cm = np.where(ax == 1, m - 1, m)
    cn = np.where(ax == 0, n - 1, n)
    ei, ej, ek = r % cm, (r // cm) % cn, r // (cm * cn)
    fi, fj, fk = ei + (ax == 1), ej + (ax == 0), ek + (ax == 2)
    v0, v1 = V[ei, ej, ek], V[fi, fj, fk]
    with np.errstate(invalid="ignore", divide="ignore"):
        t = (iso - v0) / (v1 - v0)
    xs, ys, zs = (np.asarray(g, dtype=float).reshape(-1) for g in (x, y, z))
    P = np.column_stack([xs[ej] + t * (xs[fj] - xs[ej]), ys[ei] + t * (ys[fi] - ys[ei]), zs[ek] + t * (zs[fk] - zs[ek])])
    cols = np.zeros((0, 1))
    if C is not None:
        c0, c1 = C[ei, ej, ek], C[fi, fj, fk]
        cols = (c0 + t * (c1 - c0)).reshape(-1, 1)
    if share:
        # (one vertex for each point, the faces' corners on an edge, or edges meeting at a grid point whose value
        # is the level; a face two of whose corners became one is dropped, so no face is collapsed)
        keep, rows = _first_seen_rows(P)
        P = P[keep]
        cols = cols[keep] if C is not None else cols
        faces = rows[faces]
        faces = faces[(faces[:, 0] != faces[:, 1]) & (faces[:, 1] != faces[:, 2]) & (faces[:, 0] != faces[:, 2])]
        used, faces = _first_seen(faces.reshape(-1))
        faces = faces.reshape(-1, 3)
        P = P[used]
        cols = cols[used] if C is not None else cols
    return (faces + 1).astype(float), P, cols


def _edge_values(edges, V, nx, ny):
    """the sum of V at each grid edge's two corners (not finite where either is not)"""
    m, n, p = V.shape
    ax = np.where(edges < nx, 0, np.where(edges < nx + ny, 1, 2))
    r = edges - np.where(ax == 0, 0, np.where(ax == 1, nx, nx + ny))
    cm, cn = np.where(ax == 1, m - 1, m), np.where(ax == 0, n - 1, n)
    ei, ej, ek = r % cm, (r // cm) % cn, r // (cm * cn)
    return V[ei, ej, ek] + V[ei + (ax == 1), ej + (ax == 0), ek + (ax == 2)]


def _first_seen(ids):
    """the distinct values of ids in the order they first appear, and each id's place among them"""
    keep, rank = _first_seen_rows(np.asarray(ids).reshape(-1, 1))
    return np.asarray(ids).reshape(-1)[keep], rank


def _first_seen_rows(P):
    """the rows of P to keep (each distinct row's first), and each row's place among them, in the order the
    distinct rows first appear (a stable sort of the rows, each run of equal ones a group)"""
    n = P.shape[0]
    if not n:
        return np.zeros(0, dtype=np.int64), np.zeros(0, dtype=np.int64)
    P = P + 0 if P.dtype.kind in "iub" else P + 0.0
    order = np.lexsort(tuple(P[:, c] for c in range(P.shape[1] - 1, -1, -1)))
    S = P[order]
    start = np.ones(n, dtype=bool)
    start[1:] = (S[1:] != S[:-1]).any(axis=1)
    group = np.cumsum(start) - 1
    # (the sort is stable, so a group's first row in it is the first in P)
    firsts = order[start]
    seen = np.argsort(firsts, kind="stable")
    rank_of_group = np.empty(seen.size, dtype=np.int64)
    rank_of_group[seen] = np.arange(seen.size)
    rank = np.empty(n, dtype=np.int64)
    rank[order] = rank_of_group[group]
    return firsts[seen], rank


# ------------------------------------------------------------------ isocaps

# A boundary plane's square cells, corners numbered counterclockwise in the plane's (u, v) axes: 0 (0, 0), 1 (1, 0),
# 2 (1, 1), 3 (0, 1); edge k joins corner k to corner k + 1.  A cell's cap is the part inside (above the level, or
# below it): each run of inside corners around the square, with the edge points where the run starts and ends, is a
# polygon.  Inside corners at the ends of a diagonal are kept apart, as isosurface's marching cubes keep them on a
# cube's face, so the caps meet the isosurface edge for edge.
def _cap_cases(below):
    """for each of the 16 cases (bit c set: corner c above the level), the polygons of the part above it (below:
    the part below), as lists of ("c", corner) and ("e", edge) items counterclockwise around the square.  Above:
    each run of corners above, between the edge points where it starts and ends.  Below: what is left, every
    corner below and every edge point in order, one polygon (on a square whose corners above are kept apart, the
    hexagon between them); all its points are on the square's sides, so it is convex"""
    cases = []
    for mask in range(16):
        up = [(mask >> c) & 1 for c in range(4)]
        if below:
            if all(up):
                cases.append([])
                continue
            poly = []
            for c in range(4):
                if not up[c]:
                    poly.append(("c", c))
                if up[c] != up[(c + 1) % 4]:
                    poly.append(("e", c))
            cases.append([poly])
            continue
        if all(up):
            cases.append([[("c", c) for c in range(4)]])
            continue
        polys = []
        for c in range(4):
            # (a run starts at a corner above whose predecessor is not)
            if up[c] and not up[(c - 1) % 4]:
                poly = [("e", (c - 1) % 4)]
                k = c
                while up[k]:
                    poly.append(("c", k))
                    k = (k + 1) % 4
                poly.append(("e", (k - 1) % 4))
                polys.append(poly)
        cases.append(polys)
    return cases


_CAPS = {}
_CAP_PLANES = {"xmin": (1, 0), "xmax": (1, 1), "ymin": (0, 0), "ymax": (0, 1), "zmin": (2, 0), "zmax": (2, 1)}


# (the most one boundary cell's work takes in _cap_plane: its corners' classes and case, and for a cell with
# faces its corners' and edges' ids and its faces; measured at up to 461 bytes, for a checkerboard's caps below
# the level, four triangles a cell)
_CAP_CELL = 560


def _cap_plane(V, iso, axis, side, cases, width, below):
    """one boundary plane's faces for isocaps_mesh, as a (k, 3) array of items: grid points' ids (below the
    number of points) and edges' (that number plus isosurface's edge id); None when it has none.  Only what is
    returned outlives the call"""
    m, n, p = V.shape
    shape = (m, n, p)
    npts, nx, ny = m * n * p, m * (n - 1) * p, (m - 1) * n * p
    u, v = [a for a in range(3) if a != axis]
    s = 0 if side == 0 else shape[axis] - 1
    nv = shape[v] - 1
    at = [slice(None), slice(None), slice(None)]
    at[axis] = s
    W = V[tuple(at)]
    # (the case by the corners above the level, as isosurface classifies them; a non-finite corner is never
    # above, and its faces are dropped by isocaps_mesh.  Corners counterclockwise in (u, v): (0,0) (1,0) (1,1) (0,1))
    case = np.zeros((shape[u] - 1, nv), dtype=np.int64)
    with np.errstate(invalid="ignore"):
        for bit, w in enumerate((W[:-1, :-1], W[1:, :-1], W[1:, 1:], W[:-1, 1:])):
            case |= ((w > iso) & np.isfinite(w)).astype(np.int64) << bit
    case = case.reshape(-1)
    # (the plane's faces are wound as isosurface's: their normals, in the grid's own axes (x the column, y the
    # row, z the page), toward the values above the level; so into the volume for the caps above it, out of it
    # for those below.  The square's corners go counterclockwise about the u-v normal; reversed when that
    # points the other way)
    e = [np.zeros(3), np.zeros(3)]
    e[0][[1, 0, 2][u]] = 1.0
    e[1][[1, 0, 2][v]] = 1.0
    into = 1.0 if side == 0 else -1.0
    reverse = np.cross(e[0], e[1])[[1, 0, 2][axis]] * into * (-1.0 if below else 1.0) < 0
    table = np.full((16, width, 3), -1, dtype=np.int64)
    ntri = np.zeros(16, dtype=np.int64)
    for k, polys in enumerate(cases):
        tris = []
        for poly in polys:
            ats = [c if kind == "c" else 4 + c for kind, c in poly]
            tris += [(ats[0], ats[t + 1], ats[t]) if reverse else (ats[0], ats[t], ats[t + 1]) for t in range(1, len(ats) - 1)]
        ntri[k] = len(tris)
        if tris:
            table[k, :len(tris)] = tris
    sel = np.flatnonzero(ntri[case] > 0)
    if not sel.size:
        return None
    case = case[sel]
    cu, cv = sel // nv, sel % nv
    del sel

    def where(du, dv):
        idx = [s, s, s]
        idx[u], idx[v] = cu + du, cv + dv
        return idx
    # (each cell's items: its four corners' ids, then its four edges' as isosurface numbers them, from the edge's
    # lower corner; edge k joins corners k and k + 1)
    items = np.empty((case.size, 8), dtype=np.int64)
    for k, (du, dv) in enumerate(((0, 0), (1, 0), (1, 1), (0, 1))):
        i, j, l = where(du, dv)
        items[:, k] = i + m * (j + n * l)
    for k, (du, dv, along) in enumerate(((0, 0, u), (1, 0, v), (0, 1, u), (0, 0, v))):
        i, j, l = where(du, dv)
        if along == 1:
            g = i + m * (j + (n - 1) * l)
        elif along == 0:
            g = nx + i + (m - 1) * (j + n * l)
        else:
            g = nx + ny + i + m * (j + n * l)
        items[:, 4 + k] = npts + g
    del cu, cv
    T = table[case]
    keep = np.arange(width)[None, :] < ntri[case][:, None]
    del case
    rows = np.repeat(np.arange(items.shape[0]), width).reshape(-1, width)[keep]
    return items.reshape(-1)[rows.reshape(-1, 1) * 8 + T[keep]]


def isocaps_mesh(x, y, z, V, iso, below=False, planes=("xmin", "xmax", "ymin", "ymax", "zmin", "zmax"), held=0):
    """the caps of the isosurface V == iso on the volume's boundary planes (V in MATLAB's index order: rows y,
    columns x, pages z): (faces, vertices, colors), faces triangles of 1-based indices wound as isosurface's are
    (normals toward higher values); vertices the boundary's grid points on the enclosed side (above iso, or below
    it with below) and the edge points where V crosses iso, computed as isosurface computes them, so that the
    caps' edges are the isosurface's; colors V at the vertices.  A face with a corner at, or on an edge to, a NaN
    or infinite value is dropped.  held: the bytes the caller keeps alive meanwhile, counted in the admissions"""
    if below not in _CAPS:
        _CAPS[below] = _cap_cases(below)
    cases = _CAPS[below]
    m, n, p = V.shape
    empty = (np.zeros((0, 3)), np.zeros((0, 3)), np.zeros((0, 1)))
    if m < 2 or n < 2 or p < 2:
        return empty
    shape = (m, n, p)
    nx, ny = m * (n - 1) * p, (m - 1) * n * p
    npts = m * n * p
    width = max(1, max(sum(len(poly) - 2 for poly in polys) for polys in cases))
    ids_all = []
    for q in planes:
        axis, side = _CAP_PLANES[q]
        u, v = [a for a in range(3) if a != axis]
        # (admitted before the plane's arrays are made, with the copies held and the faces found so far; the
        # plane's own work is freed before the next plane's admission)
        _m._admit_bytes(held + sum(a.nbytes for a in ids_all) + (shape[u] - 1) * (shape[v] - 1) * _CAP_CELL + (64 << 10),
                        "isocaps of a %dx%dx%d volume" % (m, n, p))
        got = _cap_plane(V, iso, axis, side, cases, width, below)
        if got is not None:
            ids_all.append(got)
    if not ids_all:
        return empty
    # (and the faces' arrays: each corner's point, value and place, and the sort that merges the points, measured at
    # up to 234 bytes, for a checkerboard's caps; the planes' work is freed by now)
    corners = sum(a.size for a in ids_all)
    _m._admit_bytes(held + corners * 288, "isocaps of %d faces" % (corners // 3))
    G = np.concatenate(ids_all)
    # (a face with a corner at a non-finite value, or on an edge to one, is dropped)
    flat = G.reshape(-1)
    isp = flat < npts
    fin = np.ones(flat.size, dtype=bool)
    pi_ = flat[isp]
    fin[isp] = np.isfinite(V[pi_ % m, (pi_ // m) % n, pi_ // (m * n)])
    if (~isp).any():
        fin[~isp] = np.isfinite(_edge_values(flat[~isp] - npts, V, nx, ny))
    good = fin.reshape(G.shape).all(axis=1)
    G = G[good]
    if not G.size:
        return empty
    flat = G.reshape(-1)
    isp = flat < npts
    P = np.empty((flat.size, 3))
    C = np.empty(flat.size)
    xs, ys, zs = (np.asarray(g, dtype=float).reshape(-1) for g in (x, y, z))
    pi_ = flat[isp]
    i0, j0, k0 = pi_ % m, (pi_ // m) % n, pi_ // (m * n)
    P[isp] = np.column_stack([xs[j0], ys[i0], zs[k0]])
    C[isp] = V[i0, j0, k0]
    edges = flat[~isp] - npts
    if edges.size:
        ax = np.where(edges < nx, 0, np.where(edges < nx + ny, 1, 2))
        r = edges - np.where(ax == 0, 0, np.where(ax == 1, nx, nx + ny))
        cm, cn = np.where(ax == 1, m - 1, m), np.where(ax == 0, n - 1, n)
        ei, ej, ek = r % cm, (r // cm) % cn, r // (cm * cn)
        fi, fj, fk = ei + (ax == 1), ej + (ax == 0), ek + (ax == 2)
        v0, v1 = V[ei, ej, ek], V[fi, fj, fk]
        with np.errstate(invalid="ignore", divide="ignore"):
            t = (iso - v0) / (v1 - v0)
        P[~isp] = np.column_stack([xs[ej] + t * (xs[fj] - xs[ej]), ys[ei] + t * (ys[fi] - ys[ei]), zs[ek] + t * (zs[fk] - zs[ek])])
        C[~isp] = v0 + t * (v1 - v0)
    faces = np.arange(flat.size).reshape(G.shape)
    # (one vertex for each point; a face two of whose corners became one is dropped)
    keepv, rowsv = _first_seen_rows(P)
    P, C = P[keepv], C[keepv]
    faces = rowsv[faces]
    faces = faces[(faces[:, 0] != faces[:, 1]) & (faces[:, 1] != faces[:, 2]) & (faces[:, 0] != faces[:, 2])]
    used, faces = _first_seen(faces.reshape(-1))
    return (faces.reshape(-1, 3) + 1).astype(float), P[used], C[used].reshape(-1, 1)
