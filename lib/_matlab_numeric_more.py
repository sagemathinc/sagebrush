"""MATLAB's rref, nextpow2, cumtrapz, unwrap, deg2rad, rad2deg, cart2pol and pol2cart (astra3's batch 1 of
missing functions), and vecnorm, dec2base, residue, validatestring, isoutlier, rmoutliers, paddata,
trimdata, resize and allfinite, for lib/_matlab.py.  Loaded lazily: lib/_matlab.py registers each name as a stub that imports
this module the first time one of them is called (MATLAB mode's start doesn't import it, so it is in the lazy
matlab-more chunk, web/lib-chunks.mts); importing it registers the real built-ins over the stubs.
"""

import math as _math

import numpy as np

import _matlab as _m
from _matlab import _bs, _bi, _err, _mat, _unmat, _box, _arr, _scalar, _istext, _text, Char

# ---- rref, nextpow2, cumtrapz, unwrap, deg2rad, rad2deg, cart2pol, pol2cart (the correctness review's batch 1 of missing
# functions, each from its documentation page; Octave 11.1's values where the page is silent)

def _call(name, *args):
    """the built-in name on args (its class and implicit-expansion rules), one output"""
    return _m._B[name].call(1, list(args))


def _floating(x, name):
    """x's class, which must be double or single"""
    c = _m.class_(x)
    if c not in ("double", "single"):
        raise _err("%s: the input must be double or single, not %s." % (name, c))
    return c


@_bs("deg2rad")
def deg2rad_(d):
    """deg2rad(D): the angles D in degrees as radians, (pi/180)*D, element by element (double or single)"""
    _floating(d, "deg2rad")
    return _m.times(_math.pi / 180, d)


@_bs("rad2deg")
def rad2deg_(r):
    """rad2deg(R): the angles R in radians as degrees, (180/pi)*R, element by element (double or single)"""
    _floating(r, "rad2deg")
    return _m.times(180 / _math.pi, r)


@_bs("nextpow2")
def nextpow2_(x):
    """nextpow2(A): for each element the smallest integer p with 2^p >= abs(A); 0 for 0, Inf for Inf, NaN for
    NaN. An integer or single A gives that class."""
    cls = _m.class_(x)
    a = np.abs(_m._farr(x))
    with np.errstate(invalid="ignore", divide="ignore"):
        fin = np.isfinite(a) & (a > 0)
        b = np.where(fin, a, 1.0)
        p = np.ceil(np.log2(b))
        # (exact on both sides: log2 may round across an integer near a power of two)
        p = np.where(np.power(2.0, p) < b, p + 1, p)
        p = np.where(np.power(2.0, p - 1) >= b, p - 1, p)
        p = np.where(fin, p, np.where(np.isinf(a), np.inf, np.where(np.isnan(a), np.nan, 0.0)))
    return _m._finish(p, cls if cls not in ("logical", "char") else "double")


@_bi("cart2pol")
def cart2pol_(nargout, x, y, z=None):
    """[theta, rho] = cart2pol(x, y), [theta, rho, z] = cart2pol(x, y, z): the angle atan2(y, x) and the
    distance hypot(x, y) of each point (implicit expansion), z passed through"""
    theta, rho = _call("atan2", y, x), _call("hypot", x, y)
    if nargout <= 2 and z is None:
        return [theta, rho][:max(nargout, 1)] if nargout > 1 else theta
    # (z is a value of its own: a copy, so that changing the output leaves the caller's z alone)
    return [theta, rho, _m.cp(z) if z is not None else _m._box(np.zeros((0, 0)))][:max(nargout, 1)]


@_bi("pol2cart")
def pol2cart_(nargout, theta, rho, z=None):
    """[x, y] = pol2cart(theta, rho), [x, y, z] = pol2cart(theta, rho, z): rho.*cos(theta) and
    rho.*sin(theta) (implicit expansion), z passed through"""
    x, y = _m.times(rho, _call("cos", theta)), _m.times(rho, _call("sin", theta))
    if nargout <= 1:
        return x
    # (z is a value of its own: a copy, as in cart2pol)
    return [x, y, _m.cp(z) if z is not None else _m._box(np.zeros((0, 0)))][:nargout]


@_bs("cumtrapz")
def cumtrapz_(*args):
    """cumtrapz(Y), cumtrapz(X, Y), cumtrapz(Y, dim), cumtrapz(X, Y, dim): the running trapezoidal integral
    along dim (the first non-singleton by default), the same size as Y with 0 first; X a scalar spacing or
    the points along dim"""
    args = list(args)
    dim = None
    if len(args) == 3:
        dim = _m._int_arg(args.pop(), "dimension")
    elif len(args) == 2 and _m._numel(args[1]) == 1 and _m._numel(args[0]) > 1:
        dim = _m._int_arg(args.pop(), "dimension")
    x, y = (None, args[0]) if len(args) == 1 else (args[0], args[1])
    d = _m._dims(y)
    if len(d) > 2:
        from _matlab_poly import _along_dim
        return _along_dim(cumtrapz_, x, y, d, dim, True)
    if dim is None:
        dim = _m._default_dim(d)
    elif dim < 1:
        raise _err("Dimension argument must be a positive integer scalar within indexing range.", "MATLAB:getdimarg:invalidDim")
    single = _m.class_(y) == "single" or (x is not None and _m.class_(x) == "single")
    Y = _mat(y)
    cplx = Y.dtype.kind == "c" or x is not None and _arr(x).dtype.kind == "c"
    Y = Y.astype((np.complex64 if cplx else np.float32) if single else (np.complex128 if cplx else np.float64))
    if dim > 2:
        Q = np.zeros(Y.shape, dtype=Y.dtype)
        return _m._finish(Q.T, "single") if single else _unmat(Q)
    A = Y if dim == 1 else Y.T
    n = A.shape[0]
    if x is not None and _m._numel(x) != 1 and _m._numel(x) != n:
        raise _err("Point spacing must be a scalar specifying uniform spacing or a vector of x-coordinates with "
                   "length equal to the size of Y along the integration dimension.")
    Q = np.zeros(A.shape, dtype=A.dtype)
    if n > 1:
        pair = (A[1:] + A[:-1]) / 2
        if x is not None and _m._numel(x) != 1:
            dx = np.diff(_m._farr(x).reshape(-1)).astype(A.dtype).reshape((-1, 1))
            pair = dx * pair
        Q[1:] = np.cumsum(pair, axis=0, dtype=A.dtype)
        if x is not None and _m._numel(x) == 1:
            Q = (A.dtype.type(_arr(x).reshape(-1)[0]) * Q).astype(A.dtype)
    Q = Q if dim == 1 else Q.T
    return _m._finish(_m._contig(Q.T), "single") if single else _unmat(Q)


@_bs("unwrap")
def unwrap_(p, tol=None, dim=None):
    """unwrap(P), unwrap(P, tol), unwrap(P, [], dim): along dim (the first non-singleton by default), each jump
    between consecutive angles of at least tol (pi when smaller or omitted) is replaced by its equivalent in
    (-pi, pi] by adding multiples of 2*pi; NaN elements are skipped"""
    cls = _floating(p, "unwrap")
    d = _m._dims(p)
    if len(d) > 2:
        raise _err("unwrap: Sagebrush unwraps arrays of at most 2 dimensions.")
    t = _math.pi if tol is None or _m._numel(tol) == 0 else max(float(_scalar(tol)), _math.pi)
    dim = _m._default_dim(d) if dim is None else _m._positive_dim(dim)
    P = _mat(p)
    if P.dtype.kind == "c":
        raise _err("unwrap: the angles must be real.")
    if dim > 2:
        return _m._finish(_m._contig(P.T), cls)
    A = (P if dim == 1 else P.T).copy()
    for j in range(A.shape[1]):
        keep = np.nonzero(~np.isnan(A[:, j]))[0]
        v = A[keep, j]
        if v.size < 2:
            continue
        dp = np.diff(v)
        dps = np.mod(dp + _math.pi, 2 * _math.pi) - _math.pi
        dps[(dps == -_math.pi) & (dp > 0)] = _math.pi
        corr = dps - dp
        corr[np.abs(dp) < t] = 0
        A[keep, j] = v + np.concatenate(([0.0], np.cumsum(corr)))
    A = A if dim == 1 else A.T
    return _m._finish(_m._contig(A.T), cls)


@_bi("rref")
def rref_(nargout, a, tol=None):
    """R = rref(A), R = rref(A, tol), [R, p] = rref(A): the reduced row echelon form by Gauss-Jordan
    elimination with partial pivoting; a column whose largest remaining magnitude is at most tol (by default
    max(size(A))*eps*norm(A, inf)) is taken as zero. p: the pivot columns, a row vector. The page doesn't say what
    a NaN gives; here it is never taken for a zero: the largest number is the pivot, a column that has a NaN and no
    number above tol has the NaN as its pivot, and NaNs stay out of the default tol."""
    cls = _floating(a, "rref")
    A = _mat(a).astype(np.complex128 if _arr(a).dtype.kind == "c" else np.float64)
    m, n = A.shape
    # (values near the ends of the range: times a power of two, which leaves the reduced form as it is; not where the
    # smallest ones would be rounded by it, or the products of the largest and the smallest are out of range)
    s = _m._extreme(A, -900, 900)
    B = _m._scale2(A, s) if s else A
    size = np.abs(np.concatenate([A.real.reshape(-1), A.imag.reshape(-1)])) if A.dtype.kind == "c" else np.abs(A.reshape(-1))
    finite = bool(np.all(np.isfinite(size)))
    size = size[size > 0]
    if finite and size.size and (not np.array_equal(_m._scale2(B, -s), A) or _math.frexp(float(np.max(size)))[1] - _math.frexp(float(np.min(size)))[1] > 900):
        R, piv = _rref_wide(A, tol, cls)
        R = _m._finish(_m._contig(R.T), cls)
        return R if nargout <= 1 else [R, _m._box(np.array(piv, dtype=np.float64).reshape((-1, 1)) if piv else np.zeros((0, 1)))]
    if s and not np.array_equal(_m._scale2(B, -s), A, equal_nan=True):
        s, B = 0, A
    A = B
    if tol is None:
        eps = 2.0 ** -23 if cls == "single" else 2.0 ** -52
        tol = max(m, n) * eps * (float(np.max(np.sum(np.where(np.isnan(A), 0, np.abs(A)), axis=1))) if A.size else 0.0)
    else:
        tol = float(_m._scale2(np.array([float(_scalar(tol))]), s)[0])
    piv = []
    i = j = 0
    while i < m and j < n:
        col = np.abs(A[i:, j])
        k = int(np.argmax(col))
        if col[k] != col[k]:
            # (argmax finds a NaN first: the largest number instead, if one is above tol)
            q = int(np.argmax(np.where(np.isnan(col), -1.0, col)))
            k = q if col[q] > tol else k
        elif not col[k] > tol:
            A[i:, j] = 0
            j += 1
            continue
        piv.append(float(j + 1))
        k += i
        if k != i:
            A[[i, k], j:] = A[[k, i], j:]
        row = A[i, j:]
        if A.dtype.kind == "c":
            # (a complex quotient squares the pivot: a tiny one brought near 1 first)
            row = _m._scale2(row, _m._extreme(row[:1], -400, 1024))
        row = row / row[0]
        f = A[:, j].copy()
        f[i] = 0
        A[:, j:] -= np.outer(f, row)
        A[i, j:] = row
        if A.dtype.kind == "c":
            # (the pivot column is a column of the identity, exactly, as p/p = 1 makes a real one: a complex p/p may
            # round; a NaN stays)
            c = A[:, j]
            nan = np.isnan(c)
            c = np.where(nan, c, 0)
            c[i] = c[i] if nan[i] else 1
            A[:, j] = c
        i += 1
        j += 1
    R = _m._finish(_m._contig(A.T), cls)
    if nargout <= 1:
        return R
    return [R, _m._box(np.array(piv, dtype=np.float64).reshape((-1, 1)) if piv else np.zeros((0, 1)))]


def _rref_wide(A, tol, cls):
    """(R, pivot columns) as rref_ finds them, for finite A, in numbers whose exponents have no bounds"""
    from _matlab_matfun import _wadd, _wfloat, _wnorm
    m, n = A.shape
    W = _wnorm(np.array(A), np.zeros((m, n)))
    if tol is None:
        # (the largest sum of a row's magnitudes, over 2^top)
        top = float(np.max(W[1]))
        eps = 2.0 ** -23 if cls == "single" else 2.0 ** -52
        tol = max(m, n) * eps * float(np.max(np.sum(np.abs(_wfloat(W, -top)), axis=1)))
    else:
        top, tol = 0.0, float(_scalar(tol))
        if 0 < tol < _math.inf:
            tol, top = _math.frexp(tol)
    piv = []
    i = j = 0
    while i < m and j < n:
        c, e = W[0][i:, j], W[1][i:, j]
        near = float(np.max(e))
        k = int(np.argmax(np.abs(c) * 2.0 ** np.maximum(e - near, -1000.0)))
        # (compared as logarithms: the difference of the exponents may be out of range)
        if c[k] == 0 or tol > 0 and not _math.log2(abs(c[k])) + near > _math.log2(tol) + top:
            W[0][i:, j], W[1][i:, j] = 0, -1e9
            j += 1
            continue
        piv.append(float(j + 1))
        k += i
        if k != i:
            for a in W:
                a[[i, k], j:] = a[[k, i], j:]
        row = _wnorm(W[0][i, j:] / W[0][i, j], W[1][i, j:] - W[1][i, j])
        f, g = np.array(W[0][:, j:j + 1]), np.array(W[1][:, j:j + 1])
        f[i], g[i] = 0, -1e9
        P = _wnorm(-f * row[0].reshape((1, -1)), g + row[1].reshape((1, -1)))
        P = _wadd((W[0][:, j:], W[1][:, j:]), P)
        W[0][:, j:], W[1][:, j:] = P
        W[0][i, j:], W[1][i, j:] = row
        # (the pivot column is a column of the identity)
        W[0][:, j], W[1][:, j] = 0, -1e9
        W[0][i, j], W[1][i, j] = 1, 0
        i += 1
        j += 1
    return _wfloat(W) + 0.0, piv


# ------------------------------------------------------------------ vecnorm

@_bs("vecnorm")
def vecnorm_(A, p=2.0, dim=None):
    """vecnorm(A), vecnorm(A, p), vecnorm(A, p, dim): the p-norm of each vector along dim, by default the first
    dimension whose size isn't 1; p is a positive scalar or Inf. abs(A) when A's size along dim is 1. A norm is
    computed without the overflow or underflow of its powers."""
    cls = _floating(A, "vecnorm")
    if _istext(p) or not _m._isinstance_num(p) or not _scalar(p) > 0:
        raise _err("vecnorm: p must be a positive real scalar or Inf.")
    p = float(_scalar(p))
    if _m._dims(A) == (0, 0) and dim is None:
        raise _err("vecnorm of a 0-by-0 array needs the dimension in Sagebrush.")
    M = np.transpose(_m._farr(A))
    # (a complex value with a NaN part is NaN, though its magnitude may be Inf)
    nan, M = np.isnan(M), np.abs(M)
    ax = _first_axis(M.shape) if dim is None else _axis_arg(dim)
    if ax >= M.ndim or M.shape[ax] == 1:
        return _m._finish(_m._contig(np.transpose(M)), cls)
    if M.shape[ax] == 0:
        return _back(np.zeros([1 if k == ax else s for k, s in enumerate(M.shape)]), cls)
    with np.errstate(all="ignore"):
        big = np.max(M, axis=ax, keepdims=True)
        if p == _math.inf:
            r = big
        elif p == 1:
            r = np.sum(M, axis=ax, keepdims=True)
        else:
            # (the values over the largest, or for p = 2 only at the ends of the range, over a power of two: exact)
            fin = np.isfinite(big) & (big > 0)
            if p == 2:
                s = np.where(big > 1e150, 2.0 ** 600, np.where(big < 1e-140, 2.0 ** -600, 1.0))
            else:
                s = np.where(fin, big, 1.0)
            Q = M / np.where(fin, s, 1.0)
            t = np.sum(Q * Q if p == 2 else np.power(Q, p), axis=ax, keepdims=True)
            r = np.sqrt(t) if p == 2 else np.power(t, 1.0 / p)
            r = np.where(fin, r * np.where(fin, s, 1.0), big)
            over = fin & np.isinf(r)
            if p < 1 and np.any(over):
                # (the root of the sum overflowed, not its product with the largest value perhaps: by its logarithm)
                e = np.minimum(np.log2(np.where(over, t, 1.0)) / p, 5000.0)
                k = np.floor(e)
                r = np.where(over, _times2(np.where(over, s, 1.0) * np.exp2(e - k), k), r)
        r = np.where(np.any(nan, axis=ax, keepdims=True), _math.nan, r)
    return _back(r, cls)


def _first_axis(shape):
    for k, s in enumerate(shape):
        if s != 1:
            return k
    return 0


def _axis_arg(d):
    if _istext(d) or not _m._isinstance_num(d) or not _scalar(d) >= 1 or _scalar(d) != _math.floor(_scalar(d)) or \
            _math.isinf(_scalar(d)):
        raise _err("Dimension argument must be a positive integer scalar within indexing range.", "MATLAB:getdimarg:invalidDim")
    return int(_scalar(d)) - 1


def _outputs(vals, nargout):
    """the outputs asked for, a single one by itself"""
    return vals[0] if nargout <= 1 else vals[:nargout]


def _back(M, cls):
    """an array in MATLAB's axis order as a value of class cls"""
    return _m._finish(_m._canon(_m._contig(np.transpose(M))), cls)


# ------------------------------------------------------------------ dec2base

_DIGITS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"


def _base_arg(n, name):
    if _istext(n) or not _m._isinstance_num(n) or _scalar(n) not in range(2, 37):
        raise _err("%s: the base must be an integer between 2 and 36." % name)
    return int(_scalar(n))


@_bs("dec2base")
def dec2base_(D, n, minDigits=0.0):
    """baseStr = dec2base(D, n), dec2base(D, n, minDigits): the digits in base n, 2 to 36, of the nonnegative
    integers in D, one row per element, at least minDigits of them: 0-9, then A-Z"""
    n = _base_arg(n, "dec2base")
    if not _m._isnumlike(D) or type(D) is _m.Sparse or _arr(D).dtype.kind == "c":
        raise _err("dec2base: D must be an array of nonnegative integers.")
    k = _scalar(minDigits) if _m._isinstance_num(minDigits) else -1
    if not 0 <= k <= 100000 or k != _math.floor(k):
        raise _err("dec2base: minDigits must be a nonnegative integer.")
    A = _arr(D)
    if A.size == 0:
        raise _err("dec2base: Sagebrush does not convert an empty array (MATLAB's documentation leaves the result open).")
    rows = []
    for x in A.reshape(-1).tolist():
        x = int(x) if isinstance(x, (bool, int)) else x
        if not 0 <= x <= 2 ** 53 or x != _math.floor(x):
            raise _err("dec2base: D must be an array of nonnegative integers, each at most flintmax.")
        v, s = int(x), ""
        while v:
            v, d = divmod(v, n)
            s = _DIGITS[d] + s
        rows.append(s or "0")
    w = max(int(k), max(len(s) for s in rows))
    _m._admit_bytes(8 * w * len(rows), "dec2base")
    return _m._rows_char([s.rjust(w, "0") for s in rows])


# ------------------------------------------------------------------ residue

def _pole_groups(p):
    """the poles in groups of equal ones: lists of positions, by decreasing magnitude, a pole within 0.1% of a group's
    first (within 0.001 of 0) belonging to it, as mpoles's page describes its default tolerance"""
    order = sorted(range(len(p)), key=lambda k: -abs(p[k]))
    groups = []
    while order:
        c = p[order[0]]
        tol = 1e-3 * abs(c) if c != 0 else 1e-3
        g = [k for k in order if abs(p[k] - c) < tol] or [order[0]]
        groups.append(g)
        order = [k for k in order if k not in g]
    return groups


def _coef_vector(v, name, what):
    if not _m._isnumlike(v) or _m.class_(v) not in ("double", "single") or type(v) is _m.Sparse or \
            sum(1 for d in _m._dims(v) if d != 1) > 1 and _m._numel(v):
        raise _err("%s: %s must be a vector of doubles or singles." % (name, what))
    a = [complex(x) for x in _m._farr(v).reshape(-1).tolist()]
    if not all(_math.isfinite(x.real) and _math.isfinite(x.imag) for x in a):
        raise _err("%s: %s must be finite." % (name, what))
    if len(a) > 200:
        raise _err("%s: polynomials of more than 200 coefficients are not supported in Sagebrush." % name)
    return a


def _pmul(a, b):
    r = [0j] * (len(a) + len(b) - 1)
    for i, x in enumerate(a):
        for j, y in enumerate(b):
            r[i + j] += x * y
    return r


def _pdiv(b, a):
    """quotient and remainder of polynomials, highest power first"""
    b, q = list(b), []
    while len(b) >= len(a):
        c = b[0] / a[0]
        q.append(c)
        b = [x - c * (a[i] if i < len(a) else 0) for i, x in enumerate(b)][1:]
    return q, b


def _group_mean(p, g):
    """the mean of the poles p at the positions g, each part's sum rounded once: a conjugate group's is the conjugate"""
    if all(p[t] == p[g[0]] for t in g):
        return p[g[0]]
    return complex(_math.fsum(p[t].real for t in g) / len(g), _math.fsum(p[t].imag for t in g) / len(g))


def _col_or_row(v, row, cls):
    z = np.array(v, dtype=complex)
    if not np.any(z.imag):
        z = np.array(z.real)
    if z.size == 0:
        return np.zeros((0, 0), dtype=np.float32 if cls == "single" else np.float64)
    return _m._finish(_m._contig(z.reshape((-1, 1)) if row else z.reshape((1, -1))), cls)


def _taylor(c, x, m):
    """the first m Taylor coefficients at x of the polynomial c (highest power first)"""
    c, out = list(c), []
    for _ in range(m):
        if not c:
            out.append(0j)
            continue
        for i in range(1, len(c)):
            c[i] += c[i - 1] * x
        out.append(c.pop())
    return out


@_bi("residue")
def residue_(nargout, *args):
    """[r, p, k] = residue(b, a): the residues, poles and direct polynomial of b(s)/a(s)'s partial fractions;
    [b, a] = residue(r, p, k): the polynomials back from them. A pole of multiplicity m has m consecutive residues, of
    the powers 1 to m of 1/(s - p); poles within 0.1% are one pole, of their mean value."""
    cls = "single" if any(_m.class_(v) == "single" for v in args) else "double"
    if len(args) == 2:
        b = _coef_vector(args[0], "residue", "b")
        a = _coef_vector(args[1], "residue", "a")
        real = not any(x.imag for x in a + b)
        while a and a[0] == 0:
            a.pop(0)
        if not a:
            raise _err("residue: a must have a nonzero coefficient.")
        while len(b) > 1 and b[0] == 0:
            b.pop(0)
        k, rem = _pdiv(b, a) if b else ([], [0j])
        n = len(a) - 1
        ps = [complex(x) for x in _m._farr(_call("roots", _box(_m._farr(args[1])))).reshape(-1).tolist()] if n else []
        r, p = [], []
        groups = _pole_groups(ps)
        # (each group's mean; a real polynomial's groups are real or in conjugate pairs)
        cs = [_group_mean(ps, g) for g in groups]
        for gi, g in enumerate(groups):
            c, m = cs[gi], len(g)
            if real and m > 1 and abs(c.imag) <= 1e-12 * abs(c):
                c = cs[gi] = complex(c.real, 0.0)
        for gi, g in enumerate(groups):
            c, m = cs[gi], len(g)
            # (b/q's Taylor series at c, a(s) being (s - c)^m q(s))
            q = [a[0]] + [0j] * (m - 1)
            for hi, h in enumerate(groups):
                if hi != gi:
                    for _ in h:
                        d = c - cs[hi]
                        q = [q[t] * d + (q[t - 1] if t else 0) for t in range(m)]
            num, t = _taylor(rem, c, m), []
            for i in range(m):
                t.append((num[i] - sum(q[j] * t[i - j] for j in range(1, i + 1))) / q[0])
            if real and c.imag == 0:
                t = [complex(x.real, 0.0) for x in t]
            r += t[::-1]
            p += [c] * m
        return _outputs([_col_or_row(r, False, cls), _col_or_row(p, False, cls), _col_or_row(k, True, cls)], nargout)
    if len(args) != 3:
        raise _err("Not enough input arguments." if len(args) < 2 else "Too many input arguments.")
    r = _coef_vector(args[0], "residue", "r")
    p = _coef_vector(args[1], "residue", "p")
    k = _coef_vector(args[2], "residue", "k")
    if len(r) != len(p):
        raise _err("residue: r and p must have the same length.")
    group = {}
    for g in _pole_groups(p):
        c = _group_mean(p, g)
        for t in g:
            group[t], p[t] = g, c
    a = [1 + 0j]
    for x in p:
        a = _pmul(a, [1, -x])
    out = _pmul(k, a) if k else [0j] * len(p)
    for j in range(len(p)):
        # (residue j's power: how many of its group's poles come up to it)
        m = sum(1 for t in group[j] if t <= j)
        q, left = [r[j]], m
        for t in range(len(p)):
            if left and t in group[j]:
                left -= 1
            else:
                q = _pmul(q, [1, -p[t]])
        for i, x in enumerate(q[::-1]):
            out[-1 - i] += x

    def closed():
        """whether the terms come in conjugate pairs, the polynomials then real"""
        have = [(p[t], r[t], sum(1 for u in group[t] if u <= t)) for t in range(len(p))]
        rest = list(have)
        for x, y, m in have:
            w = (x.conjugate(), y.conjugate(), m)
            if w not in rest:
                return False
            rest.remove(w)
        return not any(x.imag for x in k)
    if closed():
        a = [complex(x.real, 0) for x in a]
        out = [complex(x.real, 0) for x in out]
    return _outputs([_col_or_row(out, True, cls), _col_or_row(a, True, cls)], nargout)


# ------------------------------------------------------------------ validatestring

@_bs("validatestring")
def validatestring_(s, valid, *rest):
    """validatestring(str, validStrings), with (…, argIdx), (…, funcName), (…, funcName, varName) and (…, funcName,
    varName, argIdx): the valid string that str begins, letters of either case; of several, the shortest if each
    begins the next, else an error"""
    if type(s) not in (Char, _m.Str) or type(s) is _m.Str and s.s is None or \
            type(s) is Char and _m._numel(s) and _m._dims(s) != (1, _m._numel(s)):
        raise _err("validatestring: the text to check must be a character vector or string scalar.")
    strings = type(valid) in (_m.Str, _m.StrArr)
    if not strings and not (type(valid) is _m.Cell and valid.a and all(
            type(e) is Char and _m._dims(e) in ((1, _m._numel(e)), (0, 0)) for e in valid.a)):
        raise _err("validatestring: the valid strings must be a cell array of character vectors or a string array.")
    texts = _m._strings_of(valid) if strings else [e.text() for e in valid.a]
    if any(t is None for t in texts):
        raise _err("validatestring: the valid strings must not be missing.")
    rest, idx = list(rest), None
    if len(rest) in (1, 3) and not _istext(rest[-1]):
        idx = rest.pop()
        if not _m._isinstance_num(idx) or not _scalar(idx) >= 1 or _scalar(idx) != _math.floor(_scalar(idx)):
            raise _err("validatestring: argIdx must be a positive integer.")
    if len(rest) > 2 or not all(_istext(a) for a in rest):
        raise _err("validatestring: after the valid strings come funcName, varName and argIdx.")
    func = _text(rest[0]) if rest else ""
    var = _text(rest[1]) if len(rest) > 1 else ""
    t = _text(s)
    low = t.lower()
    hit = [v for v in texts if v.lower().startswith(low)] if t else []
    exact = [v for v in hit if len(v) == len(t)]
    best = None
    if exact:
        best = exact[0]
    elif hit:
        by = sorted(hit, key=len)
        if all(b.lower().startswith(a.lower()) for a, b in zip(by, by[1:])):
            best = by[0]
    if best is not None:
        return _m.Str(best) if strings else Char(best)
    what = "input" if idx is None and not var else "input number %d%s" % (int(_scalar(idx)), ", %s," % var if var else "") \
        if idx is not None else var
    shown = t if type(s) is _m.Str else "'%s'" % t
    raise _err("Expected %s to match one of these values:\n\n%s\n\nThe input, %s, %s" % (
        what, ", ".join("'%s'" % v for v in texts), shown,
        "matched more than one valid value." if hit else "did not match any of the valid values."),
        "MATLAB:%s%s" % (func + ":" if func else "", "ambiguousStringChoice" if hit else "unrecognizedStringChoice"))


# ------------------------------------------------------------------ var and std: weights, and extreme values

_POWERS = []


def _times2(M, k):
    """M times 2^k, k a whole number or an array of them, in three factors, exact unless the result is out of range"""
    if not _POWERS:
        _POWERS.append(np.array([_math.ldexp(1.0, i) for i in range(-1074, 1024)]))
    k = np.clip(np.asarray(k, dtype=np.int64), -3000, 3000)
    a = k // 3
    b = (k - a) // 2
    P = _POWERS[0]
    return M * P[a + 1074] * P[b + 1074] * P[k - a - b + 1074]


def _in_range(A, ax, only_extreme):
    """(A over 2^k, k), k for each vector along ax bringing its largest finite magnitude near 1; with only_extreme, k is
    0 where the squares of the values are safe anyway"""
    M = np.abs(A.real)
    if A.dtype.kind == "c":
        M = np.where(np.abs(A.imag) > M, np.abs(A.imag), M)
    big = np.max(np.where(M < _math.inf, M, 0.0), axis=ax, keepdims=True)
    k = np.array([_math.frexp(x)[1] for x in big.reshape(-1).tolist()], dtype=np.int64).reshape(big.shape)
    if only_extreme:
        k = np.where((k > 480) | (k < -480), k, 0)
    return _times2(A, -k), k


def _var_rescaled(v, r, A, ax, sq):
    """r = v(A, ax), var or std along ax, computed again for the vectors whose squares overflow or underflow"""
    with np.errstate(all="ignore"):
        B, k = _in_range(A, ax, True)
        if not np.any(k):
            return r
        k = np.squeeze(k, axis=ax)
        return np.where(k == 0, r, _times2(v(B, ax), k if sq else 2 * k))


def _ratio(num, den, k, root):
    """num/den 2^k for whole numbers num and den > 0, or with root its square root (k even), rounded, without
    overflow on the way"""
    if num == 0:
        return 0.0
    s = abs(num).bit_length() - den.bit_length()
    s -= s % 2
    x = (num << -s) / den if s < 0 else num / (den << s)
    with np.errstate(over="ignore", under="ignore"):
        return float(_times2(_math.sqrt(x), (s + k) // 2) if root else _times2(x, s + k))


def _exact_spread(a, u, want):
    """the mean of the finite values a with the weights u, or their "var", "std" or "rms", from exact sums"""
    def whole(x):
        q = [t.as_integer_ratio() for t in x.tolist()]
        e = max(d.bit_length() for _, d in q) - 1
        return [n << (e + 1 - d.bit_length()) for n, d in q], e
    keep = u > 0
    U, _ = whole(u[keep])
    parts = [whole(p[keep]) for p in ((a.real, a.imag) if a.dtype.kind == "c" else (a,))]
    T = sum(U)
    S = [(sum(w * x for w, x in zip(U, X)), e) for X, e in parts]
    if want == "mean":
        m = [_ratio(s, T, -e, False) for s, e in S]
        return complex(*m) if len(m) == 2 else m[0]
    top = max(e for _, e in S)
    if want == "rms":
        return _ratio(sum(sum(w * x * x for w, x in zip(U, X)) << 2 * (top - e) for X, e in parts), T, -2 * top, True)
    # (T sum(w x^2) - sum(w x)^2 over T^2, the parts brought to one unit, 2^-top)
    n = sum((T * sum(w * x * x for w, x in zip(U, X)) - s * s) << 2 * (top - e) for (X, e), (s, _) in zip(parts, S))
    return _ratio(n, T * T, -2 * top, want == "std")


def _weighted_spread(A, U, ax, want):
    """along ax, the weighted mean sum(U A)/sum(U), or for "var" and "std" the weighted mean of abs(A - mean)^2 and its
    square root; for "rms" the root of the weighted mean of abs(A)^2. A finite value of weight 0 counts for nothing"""
    with np.errstate(all="ignore"):
        A = np.where((U == 0) & np.isfinite(A), 0, A)
        B, ka = _in_range(A, ax, False)
        W, _ = _in_range(U, ax, False)
        t = np.sum(W, axis=ax, keepdims=True)
        m = np.sum(W * B, axis=ax, keepdims=True) / t

        def between(m, B):
            # (rounded, still between the least and greatest value: equal values don't vary)
            lo = np.min(np.where(W > 0, B, _math.inf), axis=ax, keepdims=True)
            hi = np.max(np.where(W > 0, B, -_math.inf), axis=ax, keepdims=True)
            return np.where(m < lo, lo, np.where(m > hi, hi, m))
        if want == "rms":
            m = np.zeros(m.shape)
        elif m.dtype.kind == "c":
            m = np.array(m)
            m.real, m.imag = between(m.real, B.real), between(m.imag, B.imag)
        else:
            m = between(m, B)
        if want == "mean":
            r = _times2(m, ka)
        else:
            dev = np.where((W == 0) & np.isfinite(B) & np.isfinite(m), 0.0, np.abs(B - m))
            r = np.sum(W * dev ** 2, axis=ax, keepdims=True) / t
            r = _times2(np.sqrt(r), ka) if want != "var" else _times2(r, 2 * ka)
        # (weights so far apart that their products leave the range even so: those vectors from exact sums)
        far = np.any((U > 0) & (W < 2.0 ** -200), axis=ax, keepdims=True) & \
            np.all(np.isfinite(A) & np.isfinite(U), axis=ax, keepdims=True)
    r = np.squeeze(r, axis=ax)
    if np.any(far):
        Af, Uf = np.moveaxis(A, ax, -1), np.moveaxis(U, ax, -1)
        r = np.array(r)
        for i in np.ndindex(*r.shape):
            if np.squeeze(far, axis=ax)[i]:
                r[i] = _exact_spread(Af[i], Uf[i], want)
    return r


def _var_weighted(x, w, args, sq):
    """[V, M] of var(A, w, ...) for a vector w of weights, one for each element along the dimension: M the weighted mean
    sum(w A)/sum(w) and V the sum of w abs(A - M)^2 over sum(w), as var's page defines them; with "omitnan" the
    elements where A or w is NaN left out"""
    name = "std" if sq else "var"
    if not _m._isnumlike(w) or _m.class_(w) not in ("double", "single") or _arr(w).dtype.kind == "c" or not _m._isvec(w) or \
            type(w) is _m.Sparse:
        raise _err("%s: the weights must be a real vector of doubles or singles." % name)
    W = _m._farr(w).reshape(-1).astype(np.float64)
    if np.any(W < 0) or np.any(np.isinf(W)):
        raise _err("%s: the weights must be nonnegative and finite." % name)
    dim, _ = _m._dim_arg(args, _m._dims(x), name)
    if type(dim) is list or dim == "all":
        raise _err("%s: a vector of weights goes with one dimension." % name)
    d = _m._dims(x)
    if W.size != (d[dim - 1] if dim <= len(d) else 1):
        raise _err("%s: the weights must be as many as A's elements along the dimension, %d." % (
            name, d[dim - 1] if dim <= len(d) else 1))
    omit = _m._nan_flags(args)

    def v(want):
        def f(A, ax):
            U = W.reshape([-1 if k == ax else 1 for k in range(A.ndim)]) * np.ones(A.shape)
            if omit:
                bad = np.isnan(A) | np.isnan(U)
                A, U = np.where(bad, 0, A), np.where(bad, 0.0, U)
            return _weighted_spread(A, U, ax, want)
        return f
    cls = "single" if "single" in (_m.class_(x), _m.class_(w)) else "double"
    return [_m._reduce(x, args, v(k), "var", empty_value=_math.nan, out_cls=cls) for k in (name, "mean")]


# ------------------------------------------------------------------ isoutlier, rmoutliers

# (c = -1/(sqrt(2) erfcinv(3/2)), which makes the median absolute deviation of normal data its standard deviation)
_MAD_SCALE = 1.482602218505602
_OUTLIER_FACTOR = {"median": 3.0, "mean": 3.0, "quartiles": 1.5, "movmedian": 3.0, "movmean": 3.0}
# (a moving method's windows hold at least this many elements in all: by the packs' kernel)
_OUTLIER_CELLS = 20_000


def _median_col(v):
    s = np.sort(v)
    n = s.size
    if n == 0:
        return _math.nan
    return float(s[n // 2]) if n % 2 else float(_m._median_middle(s[n // 2 - 1:n // 2], s[n // 2:n // 2 + 1])[0])


def _mean_std(v):
    """the mean, kept between the least and greatest values (equal values have none outside their mean), and the
    standard deviation"""
    if v.size == 0:
        return _math.nan, _math.nan
    lo, hi = float(np.min(v)), float(np.max(v))
    if lo == hi:
        return lo, 0.0 if _math.isfinite(lo) else _math.nan
    with np.errstate(all="ignore"):
        m = float(np.sum(v))
        if not (_math.isfinite(lo) and _math.isfinite(hi)):
            return m, _math.nan
        # (over a power of two near the largest magnitude: no square overflows or underflows)
        k = _math.frexp(max(-lo, hi))[1]
        v, lo, hi = _times2(v, -k), _math.ldexp(lo, -k), _math.ldexp(hi, -k)
        m = min(max(float(np.sum(v)) / v.size, lo), hi)
        s = _math.sqrt(float(np.sum((v - m) ** 2)) / (v.size - 1))
        return float(_times2(m, k)), float(_times2(s, k))


def _limits(v, method, factor, pct):
    """(lower, upper, center) of one vector v without NaN; again from smaller values when a difference overflowed"""
    r = _bounds_of(v, method, factor, pct)
    if v.size and not all(t is None or _math.isfinite(t) for t in r) and np.all(np.isfinite(v)):
        r = _bounds_of(_times2(v, -40), method, factor, pct)
        with np.errstate(over="ignore"):
            r = [None if t is None else float(_times2(t, 40)) for t in r]
    return r


def _bounds_of(v, method, factor, pct):
    from _matlab_data import _quantiles
    if method in ("median", "movmedian"):
        c = _median_col(v)
        d = factor * _MAD_SCALE * _median_col(np.abs(v - c)) if v.size else _math.nan
        return c - d, c + d, c
    if method in ("mean", "movmean"):
        c, s = _mean_std(v)
        return c - factor * s, c + factor * s, c
    S = np.sort(v)
    q = _quantiles(S, np.array([25.0, 75.0] if method == "quartiles" else pct) / 100.0)
    lo, hi = float(q[0]), float(q[1])
    if method == "quartiles":
        w = factor * (hi - lo)
        return lo - w, hi + w, None
    return lo, hi, None


def _outlier_args(args, name):
    """(axis or None, method, window, percentiles or most outliers, factor, sample points or None)"""
    args, axis, points = list(args), None, None
    method, param = "median", None
    if args and not _istext(args[0]):
        axis = _axis_arg(args.pop(0))
    elif args and _text(args[0]).lower() not in ("thresholdfactor", "samplepoints", "datavariables", "maxnumoutliers",
                                                  "outputformat"):
        method = _text(args.pop(0)).lower()
        if method not in ("median", "mean", "quartiles", "grubbs", "gesd", "percentiles", "movmedian", "movmean"):
            raise _err("%s: the method must be 'median', 'mean', 'quartiles', 'grubbs', 'gesd', 'percentiles', 'movmedian' or "
                       "'movmean'." % name)
        if method in ("percentiles", "movmedian", "movmean"):
            if not args or _istext(args[0]):
                raise _err("%s: the '%s' method needs %s." % (name, method, "the percentiles, [lower upper]"
                                                              if method == "percentiles" else "a window length"))
            param = args.pop(0)
        if args and not _istext(args[0]):
            axis = _axis_arg(args.pop(0))
    factor = None
    while args:
        key = _text(args.pop(0)) if _istext(args[0]) else None
        if key is None or key.lower() not in ("thresholdfactor", "samplepoints", "maxnumoutliers") or not args:
            raise _err("%s: %s; Sagebrush takes 'ThresholdFactor', 'SamplePoints' and 'MaxNumOutliers'." % (
                name, "'%s' is not supported" % key if key else "options must be name-value pairs"))
        v = args.pop(0)
        if key.lower() == "samplepoints":
            points = v
            continue
        if key.lower() == "maxnumoutliers":
            if method != "gesd":
                raise _err("%s: MaxNumOutliers is only for the 'gesd' method." % name)
            if not _m._isinstance_num(v) or not 1 <= _scalar(v) < _math.inf or _scalar(v) != _math.floor(_scalar(v)):
                raise _err("%s: MaxNumOutliers must be a positive integer." % name)
            param = _scalar(v)
            continue
        if not _m._isinstance_num(v) or not 0 <= _scalar(v) < _math.inf:
            raise _err("%s: ThresholdFactor must be a nonnegative scalar." % name)
        if method in ("grubbs", "gesd") and _scalar(v) > 1:
            raise _err("%s: ThresholdFactor must be between 0 and 1 for the '%s' method." % (name, method))
        if method == "percentiles":
            raise _err("%s: ThresholdFactor is not supported with 'percentiles'." % name)
        factor = float(_scalar(v))
    if method == "percentiles":
        P = _m._farr(param).reshape(-1) if _m._isnumlike(param) else np.zeros(0)
        if P.size != 2 or P.dtype.kind == "c" or not 0 <= P[0] < P[1] <= 100:
            raise _err("%s: the percentiles must be two increasing values between 0 and 100." % name)
        param = [float(P[0]), float(P[1])]
    return axis, method, param, _OUTLIER_FACTOR.get(method) if factor is None else factor, points


def _outliers(A, axis, method, param, factor, name, need_center, points, need_limits):
    """(TF, L, U, C) in MATLAB's axis order"""
    from _matlab_data import _to_front, _from_front, _window
    cls = _floating(A, name)
    if type(A) is _m.Sparse or _arr(A).dtype.kind == "c":
        raise _err("%s: the data must be real and full." % name)
    if need_center and method in ("quartiles", "percentiles"):
        raise _err("%s: the center value C of the '%s' method is not supported in Sagebrush." % (name, method))
    if need_limits and method in ("grubbs", "gesd"):
        raise _err("%s: the thresholds and the center of the '%s' method are not supported in Sagebrush: MATLAB's page doesn't say how "
                   "it forms them." % (name, method))
    M = np.transpose(_m._farr(A)).astype(np.float64)
    axis = _first_axis(M.shape) if axis is None else axis
    F, how = _to_front(M, axis)
    n, R = F.shape
    moving = method in ("movmedian", "movmean")
    if moving and points is None:
        kb, kf = _window(param)
        if np.any(np.isnan(F)):
            raise _err("%s: '%s' of data with NaN is not supported in Sagebrush." % (name, method))
    if points is not None or method in ("grubbs", "gesd") or moving and F.size * min(kb + kf + 1, max(n, 1)) >= _OUTLIER_CELLS:
        from _matlab_fn.data_outliers import detect
        out = detect(F, method, param, factor, name, points)
        if cls == "single" and method not in ("grubbs", "gesd"):
            out[1:] = [o.astype(np.float32).astype(np.float64) for o in out[1:]]
            with np.errstate(invalid="ignore"):
                out[0] = (F < out[1]) | (F > out[2])
        return [_from_front(x, how) for x in out], cls
    out = [np.zeros((n if moving else 1, R)) for _ in range(3)]
    for c in range(R):
        col = F[:, c]
        if moving:
            rows = [_limits(col[max(0, i - kb):i + kf + 1], method, factor, None) for i in range(n)]
        else:
            rows = [_limits(col[~np.isnan(col)], method, factor, param)]
        for i, row in enumerate(rows):
            for t in range(3):
                out[t][i, c] = _math.nan if row[t] is None else row[t]
    if cls == "single":
        out = [o.astype(np.float32).astype(np.float64) for o in out]
    with np.errstate(invalid="ignore"):
        TF = (F < out[0]) | (F > out[1])
    return [_from_front(x, how) for x in [TF] + out], cls


@_bi("isoutlier")
def isoutlier_(nargout, A, *args):
    """[TF, L, U, C] = isoutlier(A), isoutlier(A, method), isoutlier(A, 'percentiles', [lo hi]), isoutlier(A,
    movmethod, window), with dim and 'ThresholdFactor': which elements are outside the limits L and U: 3 scaled median
    absolute deviations from the median (the default), 3 standard deviations from the mean, 1.5 interquartile ranges
    beyond the quartiles, the percentiles, or the moving forms of the first two; or by Grubbs' or the generalized ESD test
    ('grubbs', 'gesd'). NaN is left out."""
    axis, method, param, factor, points = _outlier_args(args, "isoutlier")
    out, cls = _outliers(A, axis, method, param, factor, "isoutlier", nargout > 3, points, nargout > 1)
    return _outputs([_back(out[0], "logical")] + [_back(x, cls) for x in out[1:]], nargout)


@_bi("rmoutliers")
def rmoutliers_(nargout, A, *args):
    """[B, TFrm, TFoutlier, L, U, C] = rmoutliers(A, ...): A without the elements of a vector, or the rows (or, with
    dim 2, the columns) of a matrix, that hold at least MinNumOutliers (1) outliers, found down each column by
    isoutlier's methods or given by OutlierLocations"""
    rest, keep, least, loc = list(args), [], 1, None
    while rest:
        a = rest.pop(0)
        key = _text(a).lower() if _istext(a) else None
        if key in ("minnumoutliers", "outlierlocations") and rest:
            v = rest.pop(0)
            if key == "outlierlocations":
                loc = v
            elif not _m._isinstance_num(v) or not _scalar(v) >= 1 or _scalar(v) != _math.floor(_scalar(v)):
                raise _err("rmoutliers: MinNumOutliers must be a positive integer.")
            else:
                least = _scalar(v)
        else:
            keep.append(a)
    axis, method, param, factor, points = _outlier_args(keep, "rmoutliers")
    d = _m._dims(A)
    if len(d) > 2:
        raise _err("rmoutliers: the data must be a vector or matrix.")
    if axis is not None and axis > 1:
        raise _err("rmoutliers: dim must be 1 or 2.")
    row = d[0] == 1 and d[1] != 1
    if row and axis is not None:
        raise _err("rmoutliers of a row vector with a dimension is not supported in Sagebrush.")
    rm = (1 if row else 0) if axis is None else axis
    if loc is not None:
        if any(not _m._isinstance_num(a) for a in keep):
            raise _err("rmoutliers: OutlierLocations is not used with a detection method.")
        if _m.class_(loc) != "logical" or _m._dims(loc) != d:
            raise _err("rmoutliers: OutlierLocations must be a logical array of A's size.")
        if nargout > 3:
            raise _err("rmoutliers: the limits L, U and C are not supported with OutlierLocations in Sagebrush.")
        _floating(A, "rmoutliers")
        out, cls = [np.transpose(_arr(loc)).astype(bool)], _m.class_(A)
    else:
        out, cls = _outliers(A, 1 if row else 0, method, param, factor, "rmoutliers", nargout > 5, points, nargout > 3)
    gone = np.sum(out[0], axis=1 - rm, keepdims=True) >= least
    stay = np.nonzero(~gone.reshape(-1))[0]
    M = np.transpose(_m._farr(A))
    B = M[stay, :] if rm == 0 else M[:, stay]
    res = [_back(B, cls), _back(gone, "logical"), _back(out[0], "logical")]
    return _outputs(res + [_back(x, cls) for x in out[1:]], nargout)


# ------------------------------------------------------------------ paddata, trimdata, resize

def _pad_index(n, m, side, pattern):
    """the positions in 0..n-1 of the m elements that n are padded or trimmed to; -1 for a fill value"""
    extra = abs(m - n)
    before = {"trailing": 0, "leading": extra, "both": extra // 2}[side]
    if m <= n:
        return np.arange(before, before + m)
    j = np.arange(m) - before
    inside = (j >= 0) & (j < n)
    if pattern == "constant" or pattern is None:
        return np.where(inside, j, -1)
    if n == 0:
        raise _err("Sagebrush can't pad an empty dimension by a pattern of its elements.")
    if pattern == "edge":
        return np.clip(j, 0, n - 1)
    if pattern == "circular":
        return j % n
    if pattern == "flip":
        k = j % (2 * n)
        return np.where(k >= n, 2 * n - 1 - k, k)
    if n == 1:
        return np.zeros(m, dtype=np.int64)
    k = j % (2 * n - 2)
    return np.where(k >= n, 2 * n - 2 - k, k)


def _resized(name, A, m, args, pads, trims):
    t = type(A)
    boxes = t in (_m.Cell, _m.Str, _m.StrArr, _m.Struct)
    if not boxes and (not _m._isnumlike(A) or t is _m.Sparse):
        raise _err("%s: the data must be a numeric, logical, char, string, cell or struct array in Sagebrush." % name)
    V = _m._farr(m).reshape(-1) if _m._isnumlike(m) and not _istext(m) else np.zeros(0)
    if V.size == 0 or V.dtype.kind == "c" or sum(1 for d in _m._dims(m) if d != 1) > 1 or \
            not all(x >= 0 and x == _math.floor(x) and x <= 2 ** 48 for x in V.tolist()):
        raise _err("%s: the size must be a nonnegative integer or a vector of them." % name)
    if len(args) % 2:
        raise _err("%s: options must be name-value pairs." % name)
    dimension, side, pattern, fill = None, "trailing", None, None
    for i in range(0, len(args), 2):
        key, v = _text(args[i]).lower() if _istext(args[i]) else "", args[i + 1]
        if key == "dimension":
            if not (_istext(v) and _text(v).lower() == "auto"):
                if _istext(v) or not _m._isnumlike(v) or not _m._numel(v) or sum(1 for k in _m._dims(v) if k != 1) > 1 or \
                        type(v) is _m.Sparse or _arr(v).dtype.kind == "c":
                    raise _err("%s: Dimension must be 'auto' or a vector of positive integers." % name)
                dimension = [_axis_arg(float(x)) for x in _m._farr(v).reshape(-1).tolist()]
        elif key == "side" and _istext(v) and _text(v).lower() in ("trailing", "leading", "both"):
            side = _text(v).lower()
        elif key == "pattern" and pads and _istext(v) and _text(v).lower() in ("constant", "edge", "circular", "flip", "reflect"):
            pattern = _text(v).lower()
        elif key == "fillvalue" and pads:
            fill = v
        elif key in ("side", "pattern", "fillvalue") and (pads or key == "side"):
            raise _err("%s: '%s' has no such value." % (name, _text(args[i])))
        else:
            raise _err("%s: the option '%s' is not supported in Sagebrush." % (name, _text(args[i]) if key else "?"))
    if fill is not None and pattern is not None:
        raise _err("%s: FillValue and Pattern can't be given together." % name)
    d = list(_m._dims(A))
    if dimension is None:
        dimension = [_first_axis(d)] if V.size == 1 else list(range(V.size))
    if len(set(dimension)) != len(dimension) or V.size not in (1, len(dimension)):
        raise _err("%s: give one size for each of the different operating dimensions." % name)
    if max(dimension) >= 64:
        raise _err("%s: an array of more than 64 dimensions is not supported in Sagebrush." % name)
    d += [1] * (max(dimension) + 1 - len(d))
    new, index = list(d), {}
    for i, ax in enumerate(dimension):
        k = int(V[i if V.size > 1 else 0])
        if k > d[ax] and pads or k < d[ax] and trims:
            new[ax] = k
    _m._admit_bytes(32 * _m._prod(new), "%s to %d elements" % (name, _m._prod(new)))
    for ax in range(len(d)):
        if new[ax] != d[ax]:
            index[ax] = _pad_index(d[ax], new[ax], side, pattern)
    if not index:
        return _m.cp(A)
    if boxes:
        S = np.arange(_m._prod(d), dtype=np.int64).reshape(tuple(reversed(d)))
    else:
        S = _arr(A).reshape(tuple(reversed(d)))
    S = np.transpose(S)
    # (the elements, then the places that no element comes to)
    hole = np.zeros(new, dtype=bool)
    # (the dimensions that are cut first: no array on the way is larger than A or the result)
    for ax, ix in sorted(index.items(), key=lambda e: new[e[0]] > d[e[0]]):
        if S.shape[ax] == 0:
            S = np.zeros([len(ix) if k == ax else s for k, s in enumerate(S.shape)], dtype=S.dtype)
        else:
            S = np.take(S, np.maximum(ix, 0), axis=ax)
        hole |= (ix < 0).reshape([-1 if k == ax else 1 for k in range(len(new))])
    if boxes:
        data = [A.s] if t is _m.Str else A.a
        if t is _m.Cell:
            f = np.zeros((0, 0)) if fill is None else fill.a[0] if type(fill) is _m.Cell and len(fill.a) == 1 else fill
            if fill is not None and type(fill) is not _m.Cell:
                raise _err("%s: the fill value of a cell array must be a cell in Sagebrush." % name)
        elif t is _m.Struct:
            if fill is not None and not (type(fill) is _m.Struct and len(fill.a) == 1 and set(fill.fields) == set(A.fields)):
                raise _err("%s: the fill value of a struct array must be one struct with the same fields." % name)
            f = {k: np.zeros((0, 0)) if fill is None else fill.a[0][k] for k in A.fields}
        else:
            f = None if fill is None else _text(fill) if type(fill) in (_m.Str, Char) else 0
            if f == 0:
                raise _err("%s: the fill value of a string array must be text." % name)
        I, H = np.transpose(S).reshape(-1).tolist(), np.transpose(hole).reshape(-1).tolist()
        cells = [_m.cp(f) if h else _m.cp(data[i]) for i, h in zip(I, H)] if t in (_m.Cell, _m.Struct) else \
            [f if h else data[i] for i, h in zip(I, H)]
        if t is _m.Struct:
            return A._like(cells, tuple(new))
        return _m.Cell(cells, tuple(new)) if t is _m.Cell else _m._strarr(cells, _m._canon_dims(new))
    S = _m._contig(S)
    if np.any(hole):
        if fill is None:
            S[hole] = 0
        else:
            if not _m._isnumlike(fill) or _m._numel(fill) != 1 or (t is Char) != (type(fill) is Char):
                raise _err("%s: the fill value must be a scalar of the data's kind." % name)
            if _m.class_(fill) not in (_m.class_(A), "double") or _m.class_(A) == "logical" and _m.class_(fill) != "logical":
                raise _err("%s: a %s fill value for %s data is not supported in Sagebrush." % (name, _m.class_(fill), _m.class_(A)))
            fv = _arr(fill if _m.class_(fill) == _m.class_(A) else _call(_m.class_(A), fill)).reshape(-1)[0]
            if np.iscomplexobj(fv) and not np.iscomplexobj(S):
                S = S.astype(np.complex128 if S.dtype == np.float64 else np.complex64)
            S[hole] = fv
    r = _m._canon(_m._contig(np.transpose(S)))
    return Char(r) if t is Char else _box(r)


@_bs("paddata")
def paddata_(A, m, *args):
    """paddata(A, m, ...): A padded to length m, or to the sizes m of its first dimensions, by 0 (or the class's own
    fill value) or as Dimension, FillValue, Pattern and Side say; a dimension already that long is left"""
    return _resized("paddata", A, m, args, True, False)


@_bs("trimdata")
def trimdata_(A, m, *args):
    """trimdata(A, m, ...): A cut to length m, or to the sizes m of its first dimensions, at the end or as Dimension and
    Side say; a dimension already that short is left"""
    return _resized("trimdata", A, m, args, False, True)


@_bs("resize")
def resize_(A, m, *args):
    """resize(A, m, ...): A padded or cut to length m, or to the sizes m of its first dimensions, as paddata and
    trimdata do"""
    return _resized("resize", A, m, args, True, True)


# ------------------------------------------------------------------ allfinite

@_bs("allfinite")
def allfinite_(A):
    """allfinite(A): whether every element of A is finite, true for an empty A"""
    if isinstance(A, _m.ValueObj) and A.mclass in ("datetime", "duration", "calendarDuration"):
        return bool(np.all(np.isfinite(A.a)))
    if not _m._isnumlike(A):
        raise _err("allfinite: the input must be numeric, logical, char, datetime or duration.")
    a = A.pr if type(A) is _m.Sparse else _arr(A)
    return bool(np.all(np.isfinite(a))) if a.dtype.kind in "fc" else True


_m._lazy_loaded(__name__)


# ---- cubic interpolation of data far from 1 (for lib/_matlab_numeric.py)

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


def _wide_cubic(kind, X, y, qs, slopes=None):
    """the values at qs (extrapolating with the end pieces) of the cubic interpolant kind ("pchip", "makima", "spline" or
    "cubic") through the finite values y at the sorted finite points X, with the end slopes slopes for a clamped spline:
    its coefficients as _Wide numbers, for data that aren't _matlab_numeric._ordinary"""
    n = len(X)
    x, v = [_Wide(t) for t in X], [_Wide(t) for t in y]
    h = [b - a for a, b in zip(x, x[1:])]
    # (each piece in powers of t = (q - x(k)) / h(k))
    if kind == "spline" and n == 3 and slopes is None:
        # (the parabola through the points)
        a, b = (v[1] - v[0]) / h[0], (v[2] - v[1]) / h[1]
        c = (b - a) / (h[0] + h[1]) if abs(b - a) > 2.0 ** -49 * abs(a) else _Wide(0.0)
        rows = [(v[k], v[k + 1] - v[k] - c * h[k] * h[k], c * h[k] * h[k], _Wide(0.0)) for k in (0, 1)]
    elif kind == "spline" and n == 2 and slopes is None:
        # (spline's page: with two points, the line through them)
        rows = [(v[0], v[1] - v[0], _Wide(0.0), _Wide(0.0))]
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
    import _matlab_numeric
    return _matlab_numeric._tridiag_solve(sub, diag, sup, r)
