"""Linear algebra on each page of an array: pageeig, pageinv, pagelsqminnorm, pagemldivide, pagemrdivide, pagenorm,
pagepinv and pagesvd (lib/_matlab_fn/__init__.py: a file for each area, loaded at its first call).

A page is X(:,:,k), k running over the dimensions after the second.  Each page is computed by the function for one
matrix (eig, inv, \\, /, norm, pinv, svd), and the results are put together in an array of the same page dimensions.
"""

import math as _math
from fractions import Fraction

import numpy as np

import _matlab as _m
from _matlab import _arr, _dims, _err, _farr, _isnumlike, _istext, _numel, _prod, _text, Sparse, class_
from _matlab_fn import bi, bs


# ------------------------------------------------------------------ pages

class _Pages:
    """a full double or single array as its pages: r-by-c each, dims the dimensions after the second"""

    def __init__(self, v, name):
        if type(v) is Sparse or _istext(v) or not _isnumlike(v) or class_(v) not in ("double", "single"):
            raise _err("%s: the arrays must be full arrays of class double or single." % name)
        d = _dims(v)
        self.r, self.c, self.dims, self.cls = d[0], d[1], tuple(d[2:]), class_(v)
        self.a = _arr(v).reshape((_prod(self.dims), self.c, self.r))

    def __len__(self):
        return self.a.shape[0]

    def value(self, k):
        """page k as a MATLAB matrix"""
        return _m._box(_m._contig(self.a[k]))

    def matrix(self, k):
        """page k as a numpy matrix in MATLAB's orientation, in double"""
        return np.transpose(_farr(_m._contig(self.a[k])))


def _join(name, pages, r, c, dims, cls):
    """the r-by-c MATLAB matrices `pages` as one array, their number that of the page dimensions dims"""
    n = _prod(dims)
    _m._admit_bytes(r * c * n * 16, name)
    parts = [_farr(p) for p in pages]
    out = np.zeros((n, c, r), dtype=np.complex128 if any(p.dtype.kind == "c" for p in parts) else np.float64)
    for k, p in enumerate(parts):
        out[k] = p.reshape((c, r))
    return _m._finish(out.reshape(tuple(reversed((r, c) + tuple(dims)))), cls)


def _expand(name, A, B):
    """the page dimensions of A and B together, one of length 1 repeated, and which page of A and of B each one takes"""
    n = max(len(A.dims), len(B.dims))
    da, db = A.dims + (1,) * (n - len(A.dims)), B.dims + (1,) * (n - len(B.dims))
    if any(x != y and x != 1 and y != 1 for x, y in zip(da, db)):
        raise _err("%s: the sizes past the second dimension are not compatible." % name)
    dims = tuple(y if x == 1 else x for x, y in zip(da, db))
    ia, ib = [0] * _prod(dims), [0] * _prod(dims)
    sa = sb = step = 1
    for x, y, d in zip(da, db, dims):
        for k in range(len(ia)):
            i = k // step % d
            ia[k] += sa * i * (x != 1)
            ib[k] += sb * i * (y != 1)
        sa, sb, step = sa * x, sb * y, step * d
    return dims, ia, ib


def _per_page(name, what, v, dims, size, classes=("double", "single")):
    """a nonnegative option given once, or as a 1-by-1-by-dims array: its value for each page; size is dims in words"""
    if _istext(v) or not _isnumlike(v) or type(v) is Sparse or class_(v) not in classes or _arr(v).dtype.kind == "c":
        raise _err("%s: %s must be real, of class %s." % (name, what, " or ".join(classes)))
    if _numel(v) != 1 and tuple(_dims(v)) != _canon_dims((1, 1) + dims):
        raise _err("%s: %s must be a scalar, or have the size [1 1 size(%s, 3:ndims(%s))]." % (name, what, size, size))
    x = [float(t) for t in _farr(v).reshape(-1).tolist()]
    if not all(t >= 0 for t in x):
        raise _err("%s: %s must not be negative or NaN." % (name, what))
    return x * _prod(dims) if len(x) == 1 else x


def _canon_dims(d):
    """MATLAB's size without its trailing ones"""
    d = tuple(d)
    while len(d) > 2 and d[-1] == 1:
        d = d[:-1]
    return d


def _square(name, X):
    if X.r != X.c:
        raise _err("%s: the pages must be square." % name)


def _form(name, args, forms):
    """each of args as one of `forms`, tuples of the words an option can be, in that order: the word or None"""
    out, k = [None] * len(forms), 0
    for a in args:
        t = _text(a).lower() if _istext(a) else None
        while k < len(forms) and t not in forms[k]:
            k += 1
        if k == len(forms):
            words = ", then ".join(" or ".join('"%s"' % w for w in f) for f in forms)
            raise _err("%s: the options are %s." % (name, words))
        out[k] = t
        k += 1
    return out


# ------------------------------------------------------------------ factorizations

def _each(name, X, nargout, sizes, one):
    """the outputs, of `sizes` for a page, of the function `one` of a page"""
    outs = [[] for _ in sizes]
    for k in range(len(X)):
        r = one(X.value(k))
        for o, v in zip(outs, r if type(r) is list else [r]):
            o.append(v)
    r = [_join(name, o, s[0], s[1], X.dims, X.cls) for o, s in zip(outs, sizes)]
    return r[0] if nargout <= 1 else r


@bi("pageeig", sparse=True)
def pageeig_(nargout, X, *args):
    """D = pageeig(X), [V, D] = pageeig(X) and [V, D, W] = pageeig(X), with "balance" or "nobalance", then "vector" or
    "matrix": eig of each page"""
    if nargout > 3:
        raise _err("Too many output arguments.", "MATLAB:TooManyOutputs")
    X = _Pages(X, "pageeig")
    _square("pageeig", X)
    bal, form = _form("pageeig", args, (("balance", "nobalance"), ("vector", "matrix")))
    form = form or ("vector" if nargout <= 1 else "matrix")
    n = X.r
    opts = [_m.Char(t) for t in (bal, form) if t]
    d = (n, 1 if form == "vector" else n)
    return _each("pageeig", X, nargout, [d] if nargout <= 1 else [(n, n), d, (n, n)][:nargout],
                 lambda p: _m._B["eig"].call(nargout, [p] + opts))


@bi("pagesvd", sparse=True)
def pagesvd_(nargout, X, *args):
    """S = pagesvd(X) and [U, S, V] = pagesvd(X), with "econ", then "vector" or "matrix": svd of each page"""
    if nargout > 3:
        raise _err("Too many output arguments.", "MATLAB:TooManyOutputs")
    X = _Pages(X, "pagesvd")
    econ, form = _form("pagesvd", args, (("econ",), ("vector", "matrix")))
    form = form or ("vector" if nargout <= 1 else "matrix")
    m, n, k = X.r, X.c, min(X.r, X.c)
    u, v = (k, k) if econ else (m, n)
    opts = [_m.Char(t) for t in (econ, form) if t]
    s = (k, 1) if form == "vector" else (u, v)
    return _each("pagesvd", X, nargout, [s] if nargout <= 1 else [(m, u), s, (n, v)][:nargout],
                 lambda p: _m._B["svd"].call(nargout, [p] + opts))


# ------------------------------------------------------------------ norms and inverses

def _squares(x):
    """the sum of the squares of the numbers x, all of them of moderate size, as a Fraction.  x is split into h + lo of at
    most 26 bits each, whose products are exact, so that x^2 = p + e with e = ((h^2 - p) + 2 h lo) + lo^2 (derived here);
    the sums of p and of e are correctly rounded, that of p with its own remainder"""
    p = x * x
    t = 134217729.0 * x
    h = t - (t - x)
    lo = x - h
    e = ((h * h - p) + 2.0 * h * lo) + lo * lo
    p = p.tolist()
    s = _math.fsum(p)
    return Fraction(s) + Fraction(_math.fsum(p + [-s])) + Fraction(_math.fsum(e.tolist()))


def _root(q):
    """the square root of the Fraction q as a double: one Newton step, in exact arithmetic, from the rounded root"""
    s = _math.sqrt(float(q))
    return s + float((q - Fraction(s) ** 2) / (2 * Fraction(s))) if s else 0.0


def _length(x):
    """the 2-norm of the finite numbers x, real or complex"""
    x = np.concatenate([x.real, x.imag]) if x.dtype.kind == "c" else x
    k = _math.frexp(float(np.max(np.abs(x))))[1] if x.size else 0
    return _m._ldexp(_root(_squares(_m._scale2(x, -k))), k)


def _stretch(M, v):
    """norm(M*v)/norm(v), v the computed right singular vector of a singular value of the real matrix M of moderate size.
    With v off by d, the square of this quotient is off by about d^2 norm(M)^2, so that it is the singular value but for
    its rounding where the computed one is off by some units in the last place (derived here: M'M's Rayleigh quotient)"""
    # (M*v as hi + lo: each product and its error as in _squares)
    t, u = 134217729.0 * M, 134217729.0 * v
    mh, vh = t - (t - M), u - (u - v)
    ml, vl = M - mh, v - vh
    p = M * v
    e = ((mh * vh - p) + mh * vl + ml * vh) + ml * vl
    hi, lo = [], []
    for a, b in zip(p.tolist(), e.tolist()):
        h = _math.fsum(a + b)
        hi.append(h)
        lo.append(_math.fsum(a + b + [-h]))
    hi, lo = np.array(hi), np.array(lo)
    return _root((_squares(hi) + 2 * Fraction(_math.fsum((hi * lo).tolist()))) / _squares(v))


def _norm2(M):
    """the largest singular value of the finite matrix M"""
    M = _m._realified(M) if M.dtype.kind == "c" else M
    if not np.any(M):
        return 0.0
    k = _math.frexp(float(np.max(np.abs(M))))[1]
    M = _m._scale2(M, -k)
    vh = np.linalg.svd(M, full_matrices=False)[2]
    return _m._ldexp(_stretch(M, vh[0]), k)


@bs("pagenorm", sparse=True)
def pagenorm_(X, p=None):
    """pagenorm(X), pagenorm(X, p) and pagenorm(X, "fro"): the norm of each page, a vector's when the pages are vectors;
    NaN for a page with a NaN"""
    X = _Pages(X, "pagenorm")
    if p is not None:
        if _istext(p):
            if _text(p).lower() not in ("fro", "inf"):
                raise _err('pagenorm: the norm must be a positive number, Inf or "fro".')
            p = _m.Char(_text(p).lower())
        elif not _isnumlike(p) or _numel(p) != 1 or _arr(p).dtype.kind == "c" or not _farr(p).reshape(-1)[0] > 0:
            raise _err('pagenorm: the norm must be a positive number, Inf or "fro".')
        elif X.r != 1 and X.c != 1 and float(_farr(p).reshape(-1)[0]) not in (1.0, 2.0, _math.inf):
            raise _err('pagenorm: the norm of a matrix must be 1, 2, Inf or "fro".')
    f = _m._B["norm"]
    fro = p is not None and _istext(p) and _text(p) == "fro"
    two = p is None or not _istext(p) and float(_farr(p).reshape(-1)[0]) == 2

    def one(k):
        a = X.a[k]
        if np.any(np.isnan(a)):
            return _math.nan
        if a.size and (fro or two) and np.all(np.isfinite(a)):
            M = X.matrix(k)
            return _length(M.reshape(-1)) if fro or X.r == 1 or X.c == 1 else _norm2(M)
        return f.call(1, [X.value(k)] + ([] if p is None else [p]))

    out = [one(k) for k in range(len(X))]
    return _join("pagenorm", out, 1, 1, X.dims, X.cls)


def _own_tol(A, k, tol):
    """tol, or, for a singular value of page k that is tol itself but computed a little above it, that computed value: the
    page's rule is that singular values equal to tol are left out"""
    if A.cls == "single" or A.a.dtype.kind == "c" or not A.a[k].size or not 1e-100 < tol < 1e100:
        return tol
    M = A.matrix(k)
    if not np.all(np.isfinite(M)) or _m._extreme(M, -459, 459):
        return tol
    # (as pinv computes them)
    _, s, vh = np.linalg.svd(M, full_matrices=False)
    for i in range(s.size):
        if tol < s[i] <= tol + 1e-13 * s[0] and _stretch(M, vh[i]) <= tol:
            return float(s[i])
    return tol


@bs("pagepinv", sparse=True)
def pagepinv_(A, tol=None):
    """pagepinv(A) and pagepinv(A, tol), tol a scalar or one for each page: the pseudoinverse of each page"""
    A = _Pages(A, "pagepinv")
    t = None if tol is None else _per_page("pagepinv", "the tolerance", tol, A.dims, "A")
    f = _m._B["pinv"]
    out = [f.call(1, [A.value(k)] + ([] if t is None else [_own_tol(A, k, t[k])])) for k in range(len(A))]
    return _join("pagepinv", out, A.c, A.r, A.dims, A.cls)


def _rconds(name, A):
    """rcond of each page of A, 1-by-1 pages"""
    f = _m._B["rcond"]
    return _join(name, [f.call(1, [A.value(k)]) for k in range(len(A))], 1, 1, A.dims, A.cls)


@bi("pageinv", sparse=True)
def pageinv_(nargout, X):
    """Y = pageinv(X) and [Y, RC] = pageinv(X): the inverse of each page and its estimated reciprocal condition number;
    no warning for a page that is singular or nearly so"""
    if nargout > 2:
        raise _err("Too many output arguments.", "MATLAB:TooManyOutputs")
    X = _Pages(X, "pageinv")
    _square("pageinv", X)
    f = _m._B["inv"]
    out, _ = _m._held(lambda: [f.call(1, [X.value(k)]) for k in range(len(X))])
    Y = _join("pageinv", out, X.r, X.r, X.dims, X.cls)
    return Y if nargout <= 1 else [Y, _rconds("pageinv", X)]


# ------------------------------------------------------------------ linear systems

def _transposition(name, t):
    t = _text(t).lower() if _istext(t) else None
    if t not in ("none", "transpose", "ctranspose"):
        raise _err('%s: the transposition must be "none", "transpose" or "ctranspose".' % name)
    return t


def _applied(name, A, t):
    """A with the transposition t applied to each page, as new pages"""
    if t == "none":
        return A
    T = object.__new__(_Pages)
    T.r, T.c, T.dims, T.cls = A.c, A.r, A.dims, A.cls
    T.a = _m._contig(np.swapaxes(A.a, 1, 2))
    if t == "ctranspose" and T.a.dtype.kind == "c":
        T.a = np.conj(T.a)
    for k in range(len(T)):
        # (which elements are Inf and which NaN depends on the order of the elimination, which isn't documented)
        if T.r == T.c and T.r > 1 and _singular_diagonal(T.a[k]):
            raise _err("%s: a transposed diagonal page with a zero on its diagonal is not supported in Sagebrush." % name)
    return T


def _singular_diagonal(M):
    d = np.diag(M)
    return bool(np.any(d == 0)) and not np.any(M - np.diag(d))


def _solve_transposed(A, B, conj):
    """A.'\\B, or A'\\B, from the factors of A itself, P A = L U: A.' = U.' L.' P (which a singular page's published
    solution shows); None for a page that the quotient treats in another way, by its shape or its structure"""
    n = A.shape[0]
    if n != A.shape[1] or n < 2 or not B.size or not (np.all(np.isfinite(A)) and np.all(np.isfinite(B))):
        return None
    if np.array_equal(A, np.conj(A.T)) or not np.any(np.tril(A, -1)) or not np.any(np.triu(A, 1)):
        return None
    if _m._extreme(A) or _m._extreme(B):
        return None
    L, U, p = _m._B["lu"].call(3, [_m._unmat(A), _m.Char("vector")])
    L, U, p = _m._mat(L), _m._mat(U), _farr(p).reshape(-1).astype(np.intp) - 1
    if conj:
        L, U = np.conj(L), np.conj(U)
    if np.any(np.diag(U) == 0):
        return None
    Y = np.array(B, dtype=np.complex128 if "c" in (U.dtype.kind, L.dtype.kind, B.dtype.kind) else np.float64)
    for i in range(n):
        Y[i] = Y[i] / U[i, i]
        Y[i + 1:] -= np.outer(U[i, i + 1:], Y[i])
    for i in range(n - 1, 0, -1):
        Y[:i] -= np.outer(L[i, :i], Y[i])
    X = np.zeros_like(Y)
    X[p] = Y
    return X


def _divide(nargout, name, A, t, B, left):
    if nargout > 2:
        raise _err("Too many output arguments.", "MATLAB:TooManyOutputs")
    A, B = _Pages(A, name), _Pages(B, name)
    T = _applied(name, A, t)
    scalar = T.r == T.c == 1
    if not scalar and (T.r != B.r if left else T.c != B.c):
        which = "rows" if left else "columns"
        raise _err("%s: the pages of A%s and B must have the same number of %s." % (name, "" if t == "none" else ", transposed,", which),
                   "MATLAB:dimagree")
    if nargout == 2 and A.r != A.c:
        raise _err("%s: the reciprocal condition number of pages that are not square is not supported in Sagebrush." % name)
    dims, ia, ib = _expand(name, T, B)

    def solve(i, j):
        if left and t != "none":
            x = _solve_transposed(A.matrix(i), B.matrix(j), t == "ctranspose")
            if x is not None:
                return _m._unmat(x)
        a, b = T.value(i), B.value(j)
        if left:
            return _m.mldivide(a, b)
        if not scalar and T.r == T.c and np.all(np.isfinite(B.a[j])) and _singular_diagonal(T.a[i]):
            # (from the last unknown to the first, as published output shows: a zero pivot's Inf makes the ones before it
            # NaN. The quotient goes from the first to the last, so in the opposite order)
            x = _m.mrdivide(_flip(B.a[j], True), _flip(_flip(T.a[i], True), False))
            return _flip(_farr(x).reshape((T.r, B.r)), True)
        return _m.mrdivide(b, a)

    out, _ = _m._held(lambda: [solve(i, j) for i, j in zip(ia, ib)])
    r, c = (B.r if scalar else T.c, B.c) if left else (B.r, B.c if scalar else T.r)
    cls = "single" if "single" in (A.cls, B.cls) else "double"
    X = _join(name, out, r, c, dims, cls)
    return X if nargout <= 1 else [X, _rconds(name, A)]


def _flip(M, first):
    return _m._contig(M[::-1] if first else M[:, ::-1])


@bi("pagemldivide", sparse=True)
def pagemldivide_(nargout, A, *args):
    """X = pagemldivide(A, B), pagemldivide(A, transpA, B) and [X, rcondA] = pagemldivide(...): A\\B of each pair of pages,
    without warnings, and the estimated reciprocal condition number of each page of A"""
    if len(args) not in (1, 2):
        raise _err("pagemldivide: give A and B, or A, transpA and B.")
    t = _transposition("pagemldivide", args[0]) if len(args) == 2 else "none"
    return _divide(nargout, "pagemldivide", A, t, args[-1], True)


@bi("pagemrdivide", sparse=True)
def pagemrdivide_(nargout, B, A, transpA=None):
    """X = pagemrdivide(B, A), pagemrdivide(B, A, transpA) and [X, rcondA] = pagemrdivide(...): B/A of each pair of pages,
    without warnings, and the estimated reciprocal condition number of each page of A"""
    t = "none" if transpA is None else _transposition("pagemrdivide", transpA)
    return _divide(nargout, "pagemrdivide", A, t, B, False)


def _pivoted(M, most):
    """Q, d and the order of the columns of a QR factorization of M with column pivoting, at most `most` steps: Gram-Schmidt,
    each column orthogonalized twice (Q's columns orthonormal to rounding), d the magnitudes of R's diagonal"""
    W = np.array(M)
    Q = np.zeros((M.shape[0], most), dtype=M.dtype)
    d, order = [], []
    left = np.ones(M.shape[1], dtype=bool)
    for j in range(most):
        norms = np.where(left, _m._col_norms(W), -1.0)
        q = int(np.argmax(norms >= float(np.max(norms)) * (1 - 1e-12)))
        if not norms[q] > 0:
            break
        v = W[:, q] / norms[q]
        P = Q[:, :j]
        if j:
            v = v - P @ (np.conj(P.T) @ v)
            v = v / _m._col_norms(v.reshape((-1, 1)))[0]
        Q[:, j] = v
        d.append(float(norms[q]))
        order.append(q)
        left[q] = False
        W = W - np.outer(v, np.conj(v) @ W)
    return Q[:, :len(d)], np.array(d), order


def _min_norm(A, B, tol, alpha, single):
    """the X of least norm among those that minimize norm(A*X - B), A taken as of the rank that tol gives it: with
    A P = Q R, Q's first r columns Q1 and T = Q1' A, X = T^+ Q1' B; with alpha the minimizer of
    norm(A*X - B)^2 + alpha^2 norm(X)^2, which is T' (T T' + alpha^2 I)^-1 Q1' B (derived here: X is in T's row space)"""
    m, n = A.shape
    dt = np.complex128 if "c" in (A.dtype.kind, B.dtype.kind) else np.float64
    X = np.zeros((n, B.shape[1]), dtype=dt)
    if not X.size or not m:
        return X
    k = _m._extreme(A, -459, 459)
    A = (_m._scale2(A, k) if k else A).astype(dt)
    Q, d, _ = _pivoted(A, min(m, n))
    if not d.size:
        return X
    if tol is None:
        cut = max(m, n) * (_m._EPS_SINGLE if single else _m._EPS) * d[0]
        if np.any((d > cut) & (d <= 10 * cut)):
            raise _err("pagelsqminnorm: a page is so close to a matrix of lower rank that its rank depends on the default "
                       "tolerance, which isn't documented: give the tolerance.")
    else:
        cut = _m._ldexp(tol, k)
    r = int(np.sum(d > cut))
    if r == 0:
        return X
    Q = Q[:, :r]
    C = np.conj(Q.T) @ B
    T = np.conj(Q.T) @ A
    if alpha:
        # (T T' + alpha^2 I = [T, alpha I] [T, alpha I]', so the least-norm solution y of [T, alpha I] y = Q1' B has
        # T' (T T' + alpha^2 I)^-1 Q1' B as its first n rows)
        T = np.concatenate([T, _m._ldexp(alpha, k) * np.eye(r)], axis=1)
    # (T' P = Z S, so T^+ = Z S^-H P')
    Z, _, order = _pivoted(np.conj(T.T), r)
    S = np.conj(Z.T) @ np.conj(T.T)[:, order]
    Y = np.zeros((r, B.shape[1]), dtype=dt)
    for i in range(r):
        Y[i] = (C[order[i]] - np.conj(S[:i, i]) @ Y[:i]) / np.conj(S[i, i])
    X = (Z @ Y)[:n]
    return _m._scale2(X, k) if k else X


@bs("pagelsqminnorm", sparse=True)
def pagelsqminnorm_(A, B, *args):
    """pagelsqminnorm(A, B), pagelsqminnorm(A, B, tol) and RegularizationFactor=alpha: the least-squares solution of least
    norm of A*X = B for each pair of pages; tol and alpha are scalars, or one for each page of A (tol) or of X (alpha)"""
    name = "pagelsqminnorm"
    A, B = _Pages(A, name), _Pages(B, name)
    args = list(args)
    tol = [None] * len(A)
    if args and not _istext(args[0]):
        tol = _per_page(name, "the tolerance", args.pop(0), A.dims, "A", ("double",))
    dims, ia, ib = _expand(name, A, B)
    alpha = [0.0] * len(ia)
    while args:
        if len(args) < 2 or not _istext(args[0]) or _text(args[0]).lower() != "regularizationfactor":
            raise _err("pagelsqminnorm: the arguments after B are the tolerance and RegularizationFactor=alpha.")
        alpha = _per_page(name, "RegularizationFactor", args[1], dims, "X")
        if not all(_math.isfinite(x) for x in alpha):
            raise _err("pagelsqminnorm: RegularizationFactor must be finite.")
        del args[:2]
    if A.r != B.r:
        raise _err("pagelsqminnorm: the pages of A and B must have the same number of rows.", "MATLAB:dimagree")
    if A.c and B.c and not (np.all(np.isfinite(A.a)) and np.all(np.isfinite(B.a))):
        raise _err(_m._NONFINITE_SOLVE % name)
    single = "single" in (A.cls, B.cls)
    out = [_m._unmat(_min_norm(A.matrix(i), B.matrix(j), tol[i], x, single)) for i, j, x in zip(ia, ib, alpha)]
    return _join(name, out, A.c, B.c, dims, "single" if single else "double")
