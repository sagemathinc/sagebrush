"""MATLAB's polynomials, interpolation and counting functions, for
lib/_matlab.py: polyfit, polyval, roots, conv, deconv, interp1, trapz,
accumarray, histc, nchoosek, rat, mode, magic and factor.
Not imported by MATLAB mode's start: the first call of one of them loads
this file (in the chunk matlab-numeric, web/lib-chunks.mts).
"""

import array as _array
import math as _math
import sys as _sys

import numpy as np

import _matlab as _m
from _matlab import _bi, _box, _bs, _dims, _err, _farr, _finish, _isnumlike, _istext, _mat, _numel, _scalar, _text, _unmat, Cell, Char, class_, Str, StrArr


# (the most element steps conv, polyval or interp1 may do in single arithmetic: conv's
# products, polyval's coefficients times points, interp1's queries times columns)
_SINGLE_STEPS_WORK = 20_000_000


@_bs("nchoosek")
def nchoosek_(n, k):
    kcls = class_(k)
    k = _m._int_arg(k)
    ncls = class_(n)
    # (one char, logical or complex value is a set of one choice: a count is a real number)
    if _numel(n) == 1 and ncls not in ("char", "logical") and not np.any(np.imag(_m._arr(n))):
        # (the classes first: an error that depends on them only comes before any work)
        if ncls != kcls and "double" not in (ncls, kcls):
            raise _err("nchoosek: N and K must be the same class, or one of them double.")
        nn = _m._int_arg(n)
        if not 0 <= k <= nn:
            raise _err("nchoosek: K must be an integer between 0 and N.")
        # (a single or integer n or k gives that class, as nchoosek's page says; an integer
        # class's result past its range, or past the 53 bits Sagebrush's 64-bit integers
        # keep, is refused rather than saturated or rounded)
        cls = ncls if ncls != "double" else kcls
        # (a lower bound on the result's size before the exact binomial is computed: with
        # j = min(K, N - K), C(N, K) >= (N/j)^j, so j*log2(N/j) bits past the class's range,
        # with 8 to spare for rounding, is refused unbuilt. Below it j <= 1032 and N is
        # bounded too, so the exact product is small; K = 1 and K = N - 1 stay exact)
        j = min(k, nn - k)
        if j > 0:
            bits = j * (_math.log2(nn) - _math.log2(j))
            if not bits <= (64 if cls in _m._INTS else 128 if cls == "single" else 1024) + 8:
                raise _err("nchoosek: the result, at least 2^%d, is outside %s's range: not supported in Sagebrush." % (int(min(bits, 1e9)), cls))
        c = _math.comb(nn, j)
        if cls in _m._INTS:
            if c > _m._INTS[cls][2]:
                raise _err("nchoosek: the result %d is outside %s's range: not supported in Sagebrush." % (c, cls))
            return _m._canon(np.array([[_m._exact_int(c) if cls in ("int64", "uint64") else c]], dtype=_m._INTS[cls][0]))
        try:
            f = float(c)
        except OverflowError:
            raise _err("nchoosek: the result, about 2^%d, is outside %s's range: not supported in Sagebrush." % (c.bit_length() - 1, cls))
        return _finish(np.array([[f]]), "single") if cls == "single" else f
    import itertools
    if k < 0:
        raise _err("nchoosek: K must be a nonnegative integer.")
    if len(_dims(n)) > 2 or min(_dims(n)) > 1:
        raise _err("nchoosek: the choices must be a vector.")
    v = _m._arr(n).reshape(-1)
    # (row by row the combinations of v's elements, of v's class: nchoosek('abc', 2) is char, complex values stay so)
    at = np.array(list(itertools.combinations(range(v.size), k)), dtype=np.int64).reshape((-1, k) if k else (1, 0))
    return _m._unmat_like(v[at], n)


@_bi("rat")
def rat_(nargout, x, tol=None):
    """[N, D] = rat(X) as its page describes: each element as N./D by continued fraction
    expansion (each term rounded to the nearest integer), stopped once abs(X - N./D) is
    within tol, by default 1e-6*norm(X(:), 1); D is positive; Inf is 1/0 (or -1/0) and
    NaN 0/0. The one-output form, the expansion as text, is refused"""
    if nargout < 2:
        raise _err("rat with one output (the continued fraction as text) is not supported in Sagebrush; use [N, D] = rat(X), which gives X as N./D.")
    cls = class_(x)
    if cls not in ("double", "single"):
        raise _err("rat: X must be double or single.")
    A = _farr(x)
    if A.dtype.kind == "c":
        raise _err("rat of complex values is not supported in Sagebrush.")
    flat = A.reshape(-1)
    fin = flat[np.isfinite(flat)]
    if tol is not None and (_istext(tol) or _numel(tol) != 1 or not _m.isreal_(tol) or not _scalar(tol) >= 0):
        raise _err("rat: tol must be a real nonnegative scalar.")
    t = 1e-6 * float(np.sum(np.abs(fin))) if tol is None else float(_scalar(tol))
    N = np.zeros(flat.size)
    D = np.zeros(flat.size)
    for i, v in enumerate(flat):
        v = float(v)
        if v != v:
            continue
        if v in (_math.inf, -_math.inf):
            N[i], D[i] = (1.0 if v > 0 else -1.0), 0.0
            continue
        n, d = float(round(v)), 1.0
        ln, ld = 1.0, 0.0
        frac = v - round(v)
        k = 0
        while abs(v - n / d) >= t and frac != 0 and k < 64:
            flip = 1.0 / frac
            step = float(round(flip))
            frac = flip - step
            n, ln = n * step + ln, n
            d, ld = d * step + ld, d
            k += 1
        if d < 0:
            n, d = -n, -d
        # (a tolerance the expansion can't reach, such as 0 for pi: refused, not missed)
        if abs(v - n / d) > t:
            raise _err("rat: the tolerance %g cannot be reached for %.17g (the closest ratio found is %.17g/%.17g)." % (t, v, n, d))
        N[i], D[i] = n, d
    shape = A.shape
    return [_finish(N.reshape(shape), cls), _finish(D.reshape(shape), cls)] + [_m.NOVAL] * (nargout - 2)


@_bi("mode")
def mode_(nargout, x, *args):
    """[M, F, C] = mode(A, dim): as mode's page says, NaN is ignored, the smallest of equally
    frequent values is M, F counts it (double), C holds every value as frequent, sorted, as a
    column; M keeps A's class"""
    if _m._arr(x).dtype.kind == "c":
        raise _err("mode of complex numbers is not supported in Sagebrush.")
    if class_(x) == "char":
        raise _err("mode of a char array is not supported in Sagebrush; convert it with double().")
    store = []

    def slices(A, ax):
        A2 = np.moveaxis(A, ax, -1)
        res = []
        for row in A2.reshape((int(np.prod(A2.shape[:-1])), A2.shape[-1])):
            row = row[~np.isnan(row)]
            vals, counts = np.unique(row, return_counts=True)
            if vals.size:
                top = counts.max()
                res.append((float(vals[np.argmax(counts)]), float(top), vals[counts == top]))
            else:
                res.append((_math.nan, 0.0, None))
        return A2.shape[:-1] or (1,), res

    def part(k):
        def f(A, ax):
            shp, res = slices(A, ax)
            if k < 2:
                return np.array([r[k] for r in res]).reshape(shp)
            out = []
            for r in res:
                out.append(len(store))
                store.append(r[2])
            return np.array(out, dtype=float).reshape(shp)
        return f
    cls = class_(x)
    # (M keeps A's class: integer, single or logical; F is double)
    M = _m._reduce(x, args, part(0), "mode", empty_value=_math.nan, out_cls=cls if cls in _m._INTS or cls in ("single", "logical") else "double")
    if nargout < 2:
        return M
    F = _m._reduce(x, args, part(1), "mode", out_cls="double")
    if nargout < 3:
        return [M, F]
    I = _m._reduce(x, args, part(2), "mode", empty_value=-1.0, out_cls="double")
    cells = []
    for i in np.asarray(_m._arr(I), dtype=float).reshape(-1):
        v = store[int(i)] if i >= 0 else None
        if v is None:
            raise _err("mode: C for values that are all NaN, or for no values, is not supported in Sagebrush.")
        cells.append(_finish(_m._contig(np.asarray(v, dtype=float).reshape((1, -1))), class_(M)))
    return [M, F, Cell(cells, _dims(I))]


@_bi("polyval")
def polyval_(nargout, p, x, S=None, mu=None):
    """polyval(p, x), and polyval(p, x, [], mu) at (x - mu(1))/mu(2) as its page says; [y, delta] = polyval(p, x, S, mu)
    with polyfit's S: delta is the standard error of a new observation at x"""
    if nargout >= 2:
        if type(S) is not _m.Struct or len(S.a) != 1 or not {"R", "df", "normr"} <= set(S.fields):
            raise _err("[y, delta] = polyval(p, x, S): S must be the structure that polyfit returns.")
        return [polyval_(1, p, x, None, mu), _delta(p, x, S.a[0], mu)]
    if sum(1 for k in _dims(p) if k != 1) > 1:
        raise _err("polyval: p must be a vector of coefficients.")
    for v in (p, x):
        if class_(v) not in ("double", "single", "logical"):
            raise _err("polyval of %s input is not supported; it takes double or single values." % class_(v))
    c = _farr(p).reshape(-1)
    X = _farr(x)
    cls = _m._float_class(p, x)
    xs = class_(x) == "single"
    if cls == "single" and c.size * X.size > _SINGLE_STEPS_WORK:
        raise _err("polyval of a single polynomial with %d coefficients at %d points is not supported "
                   "in Sagebrush: too much work." % (c.size, X.size))
    if mu is not None:
        m = _farr(mu).reshape(-1)
        if m.size != 2:
            raise _err("polyval: centerScale must be a two-element vector.")
        if cls == "single":
            # ((x - mu(1)) / mu(2), each step single when an operand is)
            ms = class_(mu) == "single"
            X = X - m[0]
            if xs or ms:
                X = _m._single_values(X)
            X = X / m[1]
            xs = xs or ms
            if xs:
                X = _m._single_values(X)
        else:
            X = (X - m[0]) / m[1]
    cplx = X.dtype.kind == "c" or c.dtype.kind == "c"
    y = np.zeros(X.shape, dtype=np.complex128 if cplx else np.float64)
    if cls == "single":
        # (single arithmetic at each step of Horner's rule, each step as the operators compute it:
        # single by single in single, an operand that is double used at its own value and the
        # step's result made single, so polyval of singles is the single Horner sum)
        ps = class_(p) == "single"
        if c.size:
            y = y + c[0]
            for a in c[1:]:
                y = _m._single_values(_m._mul(y, X, ps and xs))
                y = _m._single_values(y + a)
                ps = True
        return _finish(y, "single")
    if c.size:
        # (Horner's rule from the leading coefficient: polyval([1 0 -1], Inf) is Inf)
        y = y + c[0]
        for a in c[1:]:
            y = y * X + a
    return _finish(y, cls)


def _delta(p, x, S, mu):
    """polyval's delta, by lib/_packs/polyfit_lsq_polyfit.py"""
    c, X, R = _farr(p).reshape(-1), _farr(x), _mat(S["R"])
    m = (0.0, 1.0) if mu is None else _farr(mu).reshape(-1)
    if len(m) != 2:
        raise _err("polyval: centerScale must be a two-element vector.")
    if R.shape != (c.size, c.size):
        raise _err("polyval: S.R must be a square matrix with as many rows as p has coefficients.")
    df, normr = _scalar(S["df"]), _scalar(S["normr"])
    cls = "single" if "single" in (class_(p), class_(x), class_(S["R"]), class_(S["normr"])) else "double"
    from _packs.polyfit_lsq_polyfit import matlab_delta
    d = matlab_delta(c, _m._contig(X).reshape(-1), R, df, normr, m, class_(S["R"]) == "single")
    if d is None:
        raise _err("polyval: S.R is too ill-conditioned for an error estimate with any correct digit. Center and scale x "
                   "with [p, S, mu] = polyfit(x, y, n), or reduce the degree.")
    if df == 0:
        _m.warning_("Zero degrees of freedom implies infinite error bounds.", "MATLAB:polyval:ZeroDOF")
    return _finish(d.reshape(X.shape), cls)


def _collinearity(R):
    """how nearly dependent the columns of a matrix with the triangular factor R are: the greatest norm(R(:,j)) *
    norm(row j of inv(R)), a lower bound for the condition number with columns of norm 1"""
    with np.errstate(all="ignore"):
        s = np.sqrt((np.abs(R) ** 2).sum(axis=0))
        try:
            c = float(np.sqrt((np.linalg.inv(R / s) ** 2).sum(axis=1)).max())
        except np.linalg.LinAlgError:
            return _math.inf
    return c if c == c else _math.inf


def _polyfit_kernel(x, y, n, normalize):
    """lib/_packs/polyfit_lsq_polyfit.py's fit, or None (without a connection its kernel isn't there)"""
    try:
        from _packs.polyfit_lsq_polyfit import matlab_fit
        return matlab_fit(x, y, n, normalize)
    except (ImportError, MemoryError, RuntimeError):
        return None


@_bi("polyfit")
def polyfit_(nargout, x, y, n, *opts):
    """p (highest power first); [p,S]: S.R, S.df, S.normr, S.rsquared; [p,S,mu]: fitted on (x - mu(1))/mu(2),
    with Normalize=true (the default with three outputs), mu = [0 1] with Normalize=false"""
    _m._need_float(x, "polyfit")
    _m._need_float(y, "polyfit")
    xv = _farr(x).reshape(-1)
    yv = _farr(y).reshape(-1)
    n = _m._int_arg(n)
    if n < 0:
        raise _err("polyfit: the degree n must be a nonnegative integer.")
    normalize = nargout >= 3
    if len(opts) % 2:
        raise _err("polyfit: name-value arguments must come in pairs.")
    for k in range(0, len(opts), 2):
        if not (_istext(opts[k]) and _text(opts[k]).lower() == "normalize"):
            raise _err("polyfit: the option %s is not supported in Sagebrush." % (_text(opts[k]) if _istext(opts[k]) else "given"))
        normalize = _m._flag_arg(opts[k + 1], "Normalize")
    if xv.size != yv.size:
        raise _err("polyfit: x and y must have the same number of elements.")
    not_unique = ("polyfit with degree n of at least the number of %spoints is not supported in Sagebrush: "
                  "the polynomial is not unique.")
    x0, mu = xv, None
    if nargout >= 3 and not normalize:
        mu = (0.0, 1.0)
    cplx = "c" in (xv.dtype.kind, yv.dtype.kind)
    if normalize and xv.dtype.kind != "c":
        m = float(np.mean(xv))
        with np.errstate(over="ignore", under="ignore"):
            t = float(np.sum((xv - m) ** 2))
        if 1e-290 < t < _math.inf or t != t:
            sd = float(np.sqrt(t / max(1, xv.size - 1)))
        else:
            # (the squares leave the double range: scaled)
            sd = float(_m._col_norms((xv - m).reshape((-1, 1)))[0]) / _math.sqrt(max(1, xv.size - 1))
        mu = (m, sd)
        xv = (xv - m) / sd
    if n + 1 > xv.size:
        # (MATLAB warns that the polynomial is not unique and returns one of them; which one is not
        # documented, so it is refused)
        raise _err(not_unique % "")
    if np.all(np.isfinite(x0)) and np.unique(x0).size <= n:
        raise _err(not_unique % "different ")
    fit = None
    if cplx:
        fit = _polyfit_kernel(x0, yv, n, normalize)
        if fit is None:
            raise _err("polyfit: this fit to complex values could not be computed in Sagebrush.")
        p, R, normr, rsquared, m, ill = fit
        mu = m if normalize else mu
    else:
        V = xv.reshape((-1, 1)) ** np.arange(n, -1, -1)
        Q, R = np.linalg.qr(V)
        c = _collinearity(R)
        finite = bool(np.all(np.isfinite(xv)) and np.all(np.isfinite(yv)))
        ill = finite and c >= 1.0 / (max(xv.size, n + 1) * _m._EPS)
        # (QR in doubles loses about as many digits as c has: such a fit is solved again without that loss, and R keeps the
        # signs of the first)
        if finite and c > 1e7:
            fit = _polyfit_kernel(x0, yv, n, normalize)
        if fit is not None:
            p, R1, normr, rsquared, m, ill = fit
            R = np.where(np.diag(R) < 0, -1.0, 1.0).reshape((-1, 1)) * R1
            mu = m if normalize else mu
        else:
            p = np.linalg.solve(R, Q.T @ yv)
    if ill:
        _m.warning_("Polynomial is badly conditioned. Add points with distinct X values" +
                    (" or reduce the degree of the polynomial." if normalize else ", reduce the degree of the polynomial, or "
                     "try centering and scaling as described in HELP POLYFIT."), "MATLAB:polyfit:RepeatedPointsOrRescale")
    # (single x or y gives single p and S.normr; S.R, the factor of the Vandermonde matrix of x,
    # and mu are single when x is: MathWorks' polyfit page takes single data; Sagebrush computes
    # in double and rounds once, as its eig does)
    single = "single" in (class_(x), class_(y))
    xsingle = class_(x) == "single"
    P = _finish(_m._contig(p.reshape((-1, 1))), "single" if single else "double")
    if nargout <= 1:
        return P
    def norm(r):
        with np.errstate(over="ignore", under="ignore"):
            t = float(np.sum(r * r))
        return _math.sqrt(t) if 1e-290 < t < _math.inf or t != t else float(_m._col_norms(r.reshape((-1, 1)))[0])

    if fit is None:
        normr = norm(yv - V @ p)
        # (the coefficient of determination: NaN for y that doesn't vary)
        total = norm(yv - np.mean(yv))
        rsquared = 1.0 - (normr / total) ** 2 if total else _math.nan
    S = _m._struct1({"R": _finish(_farr(_unmat(np.array(R))), "single") if xsingle else _unmat(np.array(R)),
                  "df": float(max(0, xv.size - (n + 1))),
                  "normr": _finish(np.array([[normr]]), "single") if single else normr,
                  "rsquared": _finish(np.array([[rsquared]]), "single") if single else rsquared})
    out = [P, S]
    if mu is not None:
        M = np.array([mu[0], mu[1]]).reshape((1, 2))
        out.append(_finish(M, "single") if xsingle else _box(M))
    return out[:nargout]


def _need_vector(x, name, empty=True):
    """refuse a matrix or N-D array where the page takes a vector"""
    if not (_m._isvec(x) or _numel(x) == 1 or empty and _numel(x) == 0):
        raise _err("%s: the input must be a vector, not a matrix." % name)


@_bs("roots")
def roots_(p):
    _m._need_float(p, "roots")
    _need_vector(p, "roots")
    c = _farr(p).reshape(-1)
    nz = np.nonzero(c)[0]
    if nz.size == 0:
        return np.zeros((0, 0))
    trailing = c.size - 1 - int(nz[-1])
    c = c[int(nz[0]):int(nz[-1]) + 1]
    n = c.size - 1
    if n < 1:
        r = np.zeros(0)
    else:
        def eigenvalues():
            C = np.zeros((n, n), dtype=c.dtype)
            C[0, :] = -c[1:] / c[0]
            for k in range(1, n):
                C[k, k - 1] = 1
            return np.linalg._eigvals(C)
        r = np._poly_roots(c, eigenvalues)
        if not np.any(r.imag):
            r = r.real
        # (the trailing zeros are removed, so the constant term is not 0 and 0 is not a root:
        # an eigenvalue of exactly 0 is one the eigensolver lost)
        if np.any(np.asarray(r) == 0):
            raise _err("roots: a root of this polynomial could not be computed accurately in "
                       "Sagebrush (its coefficients are too widely scaled).")
    r = np.concatenate([r, np.zeros(trailing)])
    if r.size == 0:
        # (a column with no roots, 0-by-1: MathWorks' roots page returns the roots as a column)
        return _unmat(np.zeros((0, 1)))
    return _unmat(r.reshape((-1, 1)))


@_bs("conv")
def conv_(a, b, shape=None):
    _need_vector(a, "conv")
    _need_vector(b, "conv")
    A = _farr(a).reshape(-1)
    B = _farr(b).reshape(-1)
    if _m._float_class(a, b) == "single" and A.size and B.size:
        # (in single at each step: each output sums its products from the last of a's to the
        # first, as a filter by a does; a product or sum is single when an operand is)
        if A.size * B.size > _SINGLE_STEPS_WORK:
            raise _err("conv of single vectors of %d and %d elements is not supported in Sagebrush: "
                       "too much work." % (A.size, B.size))
        both = class_(a) == "single" and class_(b) == "single"
        cplx = A.dtype.kind == "c" or B.dtype.kind == "c"
        r = np.zeros(A.size + B.size - 1, dtype=np.complex128 if cplx else np.float64)
        # (over the shorter vector: b's terms first to last add each output's products in the
        # same order as a's terms last to first)
        if B.size <= A.size:
            for j in range(B.size):
                prod = _m._single_values(_m._mul(A, B[j:j + 1], both))
                r[j:j + A.size] = _m._single_values(r[j:j + A.size] + prod)
        else:
            for i in range(A.size - 1, -1, -1):
                prod = _m._single_values(_m._mul(A[i:i + 1], B, both))
                r[i:i + B.size] = _m._single_values(r[i:i + B.size] + prod)
    else:
        r = np.convolve(A, B) if A.size and B.size else np.zeros(max(A.size + B.size - 1, 0))
    s = "full" if shape is None else (_text(shape).lower() if _istext(shape) else None)
    if s == "same":
        # (an empty kernel: every sum is empty, so 0, as many as a's elements)
        st = B.size // 2
        r = r[st:st + A.size] if B.size else np.zeros(A.size)
    elif s == "valid":
        r = (r[B.size - 1:A.size] if A.size >= B.size else np.zeros(0)) if B.size else np.zeros(A.size)
    elif s != "full":
        raise _err("SHAPE must be 'full', 'same', or 'valid'.")
    # (conv's page: "same" and "valid" are oriented as a; the full convolution is a row unless both inputs are columns,
    # since R2026a. A scalar is a row and a column)
    da, db = _dims(a), _dims(b)
    col = da[1] == 1 and da[0] > 1 if s != "full" else da[1] == 1 and db[1] == 1 and da[0] + db[0] > 2
    return _finish(_m._contig(r.reshape((1, -1)) if col else r.reshape((-1, 1))), _m._float_class(a, b))


@_bi("deconv")
def deconv_(nargout, y, h, *args):
    """deconv as documented: [x, r] = deconv(y, h) by polynomial long
    division, with y = conv(x, h) + r; with Method="least-squares" (and a
    shape, "full", "same" or "valid", of the convolution y holds) the x that
    minimizes norm(r)^2 + norm(alpha*x)^2 for RegularizationFactor alpha
    (default 0), and of those the one of least norm.  x and r are oriented
    as y, single if y or h is; for the full convolution with h longer than
    y, x = 0 and r = y."""
    args = list(args)
    shape = "full"
    if args and _istext(args[0]) and _text(args[0]).lower() in ("full", "same", "valid"):
        shape = _text(args.pop(0)).lower()
    if len(args) % 2:
        raise _err("Name-value arguments must come in pairs.")
    method, alpha = "long-division", 0.0
    for k in range(0, len(args), 2):
        name = _text(args[k]).lower() if _istext(args[k]) else None
        if name == "method":
            method = _text(args[k + 1]).lower() if _istext(args[k + 1]) else None
            if method not in ("long-division", "least-squares"):
                raise _err("Method must be \"long-division\" or \"least-squares\".")
        elif name == "regularizationfactor":
            v = args[k + 1]
            # (one real number, double or single, as documented)
            if class_(v) not in ("double", "single") or _numel(v) != 1 or not _m.isreal_(v):
                raise _err("RegularizationFactor must be a real number.")
            alpha = _scalar(v)
        else:
            raise _err("deconv: the option '%s' is not supported." % (_text(args[k]) if name else "?"))
    if method == "long-division" and shape != "full":
        raise _err("The shape must be \"full\" when Method is \"long-division\".")
    if method == "long-division" and alpha != 0:
        raise _err("RegularizationFactor must be 0 when Method is \"long-division\".")
    for v in (y, h):
        _m._need_float(v, "deconv")
        _need_vector(v, "deconv")
    cls = "single" if "single" in (class_(y), class_(h)) else "double"
    Y = _farr(y).reshape(-1)
    H = _farr(h).reshape(-1)
    cplx = Y.dtype.kind == "c" or H.dtype.kind == "c"
    dt = np.complex128 if cplx else np.float64
    Y, H = Y.astype(dt), H.astype(dt)
    # (MathWorks' deconv page gives no results for Inf or NaN coefficients, and long division
    # spreads them in ways no rule fixes: refused, as the solves are)
    if not (np.all(np.isfinite(Y)) and np.all(np.isfinite(H))):
        raise _err("deconv of values that include Inf or NaN is not supported in Sagebrush: its result "
                   "for them is not certified. Divide finite values.")
    col = _dims(y)[1] == 1 and _dims(y)[0] > 1

    def orient(v):
        v = np.array(v, dtype=dt)
        return _finish(v.reshape((1, -1)) if col else v.reshape((-1, 1)), cls)
    if shape == "full" and H.size > Y.size:
        out = [orient([0.0]), orient(Y)]
    elif method == "long-division":
        if H.size == 0 or H[0] == 0:
            raise _err("First coefficient of h must be non-zero.")
        q = []
        r = list(Y)
        for k in range(len(Y) - len(H) + 1):
            c = r[k] / H[0]
            q.append(c)
            for j in range(len(H)):
                r[k + j] -= c * H[j]
        out = [orient(q), orient(r)]
    elif H.size == 0:
        # (as documented, with an empty h a "valid" y is as long as x, and so is
        # a "same" one: the convolution is 0, so x = 0 and r = y; a full
        # convolution with an empty h has no defined length)
        if shape == "full":
            raise _err("h must not be empty for the \"full\" shape.")
        out = [orient(np.zeros(Y.size)), orient(Y)]
    else:
        nh = H.size
        nx = {"full": Y.size - nh + 1, "same": Y.size, "valid": Y.size + nh - 1}[shape]
        # (the convolution's matrix: column j is conv(e_j, h), then the rows the shape keeps)
        F = np.zeros((nx + nh - 1, nx), dtype=dt)
        for j in range(nx):
            F[j:j + nh, j] = H
        if shape == "same":
            F = F[nh // 2:nh // 2 + nx, :]
        elif shape == "valid":
            F = F[nh - 1:nx, :]
        M, rhs = F, Y
        if alpha != 0:
            M = np.concatenate([F, alpha * np.eye(nx, dtype=dt)], axis=0)
            rhs = np.concatenate([Y, np.zeros(nx, dtype=dt)])
        # (the least-squares solution of least norm, by the SVD)
        x = np.linalg.lstsq(M, rhs, rcond=None)[0]
        out = [orient(x), orient(Y - F @ x)]
    return out[0] if nargout <= 1 else out


@_bs("magic")
def magic_(n):
    """magic squares by the classical constructions: de la Loubere's
    (siamese) method for odd n, from the middle of the top row stepping up
    and to the right, wrapping, and down one where a cell is taken; for n a
    multiple of 4, 1..n^2 in rows with each cell on the diagonals of its 4-by-4
    block replaced by n^2 + 1 - itself; for other even n, Strachey's method
    (W. W. Rouse Ball, "Mathematical Recreations and Essays"): an odd square
    A of order p = n/2 in quadrants [A, A + 2p^2; A + 3p^2, A + p^2], then
    the leftmost k = (n-2)/4 columns exchanged between the top and bottom
    halves (in the middle row, the k columns from the second), and the
    rightmost k - 1 columns too"""
    n = _m._int_arg(n)
    if n < 1:
        return np.zeros((0, 0))
    if n == 2:
        # (no magic square of order 2 exists; MATLAB returns [1 3; 4 2], observed R2026b)
        return _unmat(np.array([[1.0, 3.0], [4.0, 2.0]]))
    M = np.zeros((n, n))
    if n % 2 == 1:
        i, j = 0, n // 2
        for v in range(1, n * n + 1):
            M[i, j] = v
            ni, nj = (i - 1) % n, (j + 1) % n
            if M[ni, nj]:
                ni, nj = (i + 1) % n, j
            i, j = ni, nj
        return _unmat(M)
    if n % 4 == 0:
        for i in range(n):
            for j in range(n):
                v = i * n + j + 1
                on_diagonal = (i % 4 == j % 4) or (i % 4 + j % 4 == 3)
                M[i, j] = n * n + 1 - v if on_diagonal else v
        return _unmat(M)
    p = n // 2
    A = _mat(magic_(float(p)))
    M[:p, :p] = A
    M[p:, p:] = A + p * p
    M[:p, p:] = A + 2 * p * p
    M[p:, :p] = A + 3 * p * p
    k = (n - 2) // 4
    for i in range(p):
        cols = list(range(1, k + 1)) if i == p // 2 else list(range(k))
        cols += list(range(n - k + 1, n))
        for j in cols:
            M[i, j], M[i + p, j] = M[i + p, j], M[i, j]
    return _unmat(M)


@_bi("histc")
def histc_n(nargout, x, edges, *rest):
    A = _farr(x)
    E = _farr(edges).reshape(-1)
    d = _dims(x)
    if len(rest) > 1:
        raise _err("histc: too many input arguments.")
    dim = _m._int_arg(rest[0], "dimension") if rest else (2 if d[0] == 1 else _m._default_dim(d))
    if dim < 1:
        raise _err("histc: the dimension must be a positive integer.")
    # Stored axes reverse MATLAB's dimensions. Each row below is one histogram.
    A = A.reshape((1,) * max(0, dim - A.ndim) + A.shape)
    axis = A.ndim - dim
    B = np.moveaxis(A, axis, -1)
    rows = B.reshape((_m._prod(B.shape[:-1]), B.shape[-1]))
    C = np.zeros((rows.shape[0], E.size))
    I = np.zeros(rows.shape)
    for j, row in enumerate(rows):
        for i, v in enumerate(row):
            k = int(np.searchsorted(E, v, side="right")) - 1
            if 0 <= k < E.size and (k < E.size - 1 or v == E[-1]):
                C[j, k] += 1
                I[j, i] = k + 1
    counts = _box(_m._contig(np.moveaxis(C.reshape(B.shape[:-1] + (E.size,)), -1, axis)))
    if nargout <= 1:
        return counts
    ind = np.moveaxis(I.reshape(B.shape), -1, axis).reshape(_m._arr(x).shape)
    return [counts, _box(_m._contig(ind))]


def _spacing(x):
    """a scalar spacing's value, real or complex"""
    return _farr(x).reshape(-1).tolist()[0] if _isnumlike(x) and _m._arr(x).dtype.kind == "c" else _scalar(x)


def _along_dim(f, x, y, d, dim, keep):
    """trapz or cumtrapz (`keep`: the size stays) of an array of more than two dimensions: f of the matrix whose columns are
    its lines along dim"""
    if dim is None:
        dim = _m._default_dim(d)
    elif dim < 1:
        raise _err("Dimension argument must be a positive integer scalar within indexing range.", "MATLAB:getdimarg:invalidDim")
    a, x = _m._arr(y), 1.0 if x is None else x
    if dim > a.ndim:
        q = _m._arr(f(x, _m._contig(a).reshape((1, -1)), 3.0)).reshape(a.shape)
    else:
        k = a.ndim - dim
        moved = _m._contig(np.moveaxis(a, k, -1))
        n, lines = moved.shape[-1], moved.shape[:-1]
        q = _m._arr(f(x, moved.reshape((_math.prod(lines), n)), 1.0)).reshape(lines + (n if keep else 1,))
        q = _m._contig(np.moveaxis(q, -1, k))
    return _finish(q, "single") if q.dtype.name in ("float32", "complex64") else _box(q)


@_bs("trapz")
def trapz_n(*args):
    """trapz(Y), trapz(X, Y), trapz(Y, dim), trapz(X, Y, dim): the trapezoidal rule along dim
    (the first non-singleton by default), X a scalar spacing or the points along dim"""
    args = list(args)
    dim = None
    if len(args) == 3:
        dim = _m._int_arg(args.pop(), "dimension")
    elif len(args) == 2 and _numel(args[1]) == 1 and _numel(args[0]) > 1:
        dim = _m._int_arg(args.pop(), "dimension")
    x, y = (None, args[0]) if len(args) == 1 else (args[0], args[1])
    d = _dims(y)
    if len(d) > 2:
        return _along_dim(trapz_n, x, y, d, dim, False)
    if dim is None:
        dim = _m._default_dim(d)
    elif dim < 1:
        raise _err("Dimension argument must be a positive integer scalar within indexing range.", "MATLAB:getdimarg:invalidDim")
    Y = _mat(y).astype(np.complex128 if _m._arr(y).dtype.kind == "c" else np.float64)
    if dim > 2:
        return _unmat(np.zeros(Y.shape))
    A = Y if dim == 1 else Y.T
    n = A.shape[0]
    if x is not None and _numel(x) != 1 and _numel(x) != n:
        raise _err("Point spacing must be a scalar specifying uniform spacing or a vector of x-coordinates with length equal to the size of Y along the integration dimension.")
    ys = class_(y) == "single"
    xs = x is not None and class_(x) == "single"
    if (ys or xs) and n > 1:
        # (the single steps run one row of pair sums at a time: their work is admitted first)
        if (n - 1) * A.shape[1] > _SINGLE_STEPS_WORK:
            raise _err("trapz of single values with %d points for %d columns is not supported in Sagebrush: "
                       "too much work." % (n, A.shape[1]))
        q = _trapz_single(A, x, n, ys, xs)
    elif n > 1:
        if x is None or _numel(x) == 1:
            # (the halved sum of the pair sums, trapz(Y), times X: a scalar X gives X*trapz(Y) on
            # MathWorks' trapz page, finite where X times a pair sum would overflow, and nonzero
            # where X / 2 would underflow)
            with np.errstate(over="ignore", invalid="ignore"):
                q = np.sum(A[1:] + A[:-1], axis=0) / 2
            if x is not None:
                q = _spacing(x) * q
        else:
            dx = np.diff(_farr(x).reshape(-1)).reshape((-1, 1))
            with np.errstate(over="ignore", invalid="ignore"):
                q = np.sum(dx * (A[1:] + A[:-1]) / 2, axis=0)
    else:
        q = np.zeros(A.shape[1])
    q = q.reshape((1, -1)) if dim == 1 else q.reshape((-1, 1))
    r = _unmat(q)
    return _finish(_farr(r), "single") if ys or xs else r


def _trapz_single(A, x, n, ys, xs):
    """trapz in single at each step (a step single when an operand is, a double operand at its
    own value): the pair sums y(k) + y(k+1); for a scalar spacing d, their sum, first to last,
    halved, times d; for points x, the sum, first to last, of diff(x)(k) times each pair sum,
    halved. MathWorks' trapz page does not give the order of the steps (only that a scalar X
    gives X*trapz(Y), which fixes where d multiplies); this one alone matched Octave's
    results on single inputs chosen so that the orders tried (the spacing factored out or not;
    summed first to last, last to first or pairwise) all differ"""
    R = _m._single_values
    S = R(A[1:] + A[:-1]) if ys else A[1:] + A[:-1]
    if x is None or _numel(x) == 1:
        acc = S[0]
        for k in range(1, n - 1):
            acc = R(acc + S[k]) if ys else acc + S[k]
        half = R(acc / 2) if ys else acc / 2
        # (d times the halved sum, trapz(Y): MathWorks' trapz page makes trapz(X, Y) X*trapz(Y)
        # for a scalar X, finite where d times the sum would overflow, and nonzero where d / 2
        # would underflow)
        return half if x is None else R(_spacing(x) * half)
    dx = np.diff(_farr(x).reshape(-1)).reshape((-1, 1))
    if xs:
        dx = R(dx)
    T = R(dx * S)
    acc = T[0]
    for k in range(1, n - 1):
        acc = R(acc + T[k])
    return R(acc / 2)


@_bi("accumarray")
def accumarray_n(nargout, subs, vals, sz=None, func=None, fill=None, issparse=None):
    """accumarray(ind, data, sz, fun, fillval, issparse), as its page describes: ind a column of positive integers, a
    matrix with one output subscript in each row, or a cell array of index vectors, one for each dimension; data a
    scalar or one value for each row; fun's results, one scalar (or one-element cell) for each group, give the
    output its class; without fun the groups are summed"""
    return _accumarray(subs, vals, sz, func, fill, issparse is not None and _numel(issparse) == 1 and _m.cond(issparse))


def _accumarray(subs, vals, sz, func, fill, sparse):
    nv = _numel(vals)
    if not _isnumlike(vals):
        raise _err("accumarray: the data must be numeric, logical or char, not %s." % class_(vals))
    if type(subs) is Cell:
        cols = [_farr(c).reshape(-1) if _isnumlike(c) and _m._isvec(c) else None for c in subs.a]
        if not cols or any(c is None or c.size != cols[0].size for c in cols):
            raise _err("accumarray: a cell array of indices must hold numeric vectors of one length.")
        S = np.array([c.tolist() for c in cols]).reshape((len(cols), cols[0].size)).T
    else:
        S = _mat(subs)
        if S.shape[0] == 1 and nv != 1 and S.shape[1] == nv:
            S = S.T
    if S.size == 0:
        S = np.zeros((0, max(S.shape[1], 1)))
    # (as float64: 2^53 compared with a small integer class would overflow numpy's comparison)
    F = S.real.astype(np.float64)
    if S.dtype.kind == "c" and np.any(S.imag) or not np.all((F >= 1) & (F == np.floor(F)) & (F < 2.0 ** 53)):
        raise _err("accumarray: the indices must be positive integers.")
    S = F.astype(np.int64)
    n = S.shape[0]
    nd = S.shape[1]
    if nv != 1 and nv != n:
        raise _err("accumarray: the data must be a scalar or have one value for each of the %d indices, not %d values." % (n, nv))
    if nv > 1 and max(_dims(vals)) != nv:
        raise _err("accumarray: the data must be a vector or a scalar, not of size %s." % "-by-".join(str(x) for x in _dims(vals)))
    need = [int(np.max(S[:, k])) for k in range(nd)] if n else [0] * nd
    if sz is not None and _numel(sz):
        z = _farr(sz).reshape(-1)
        if z.dtype.kind == "c" or max(_dims(sz)) != z.size or not np.all((z >= 0) & (z == np.floor(z)) & (z < 2.0 ** 53)):
            raise _err("accumarray: the output size must be a vector of integers.")
        dims = [int(x) for x in z]
        dims += [1] * (max(nd, 2) - len(dims))
        if any(a > b for a, b in zip(need, dims)) or n and 0 in dims:
            raise _err("accumarray: the output size, %s, must be at least the largest indices, %s."
                       % ("-by-".join(str(x) for x in dims), "-by-".join(str(x) for x in (need if nd > 1 else need + [1]))))
    else:
        dims = need if nd > 1 else [need[0], 1 if _numel(subs) or _dims(subs) != (0, 0) else 0]
    while len(dims) > 2 and dims[-1] == 1:
        dims.pop()
    # (a sparse result with fill value 0 is computed as the column of the places that have data)
    places = None
    few = sparse and len(dims) == 2 and not (fill is not None and _numel(fill) == 1 and _isnumlike(fill) and _farr(fill).reshape(-1)[0] != 0)
    if few:
        _m._sp._size_limit(*dims)
    # each row's position in the output, in column order
    at = np.zeros(n, dtype=np.int64)
    step = 1
    for k in range(nd):
        at += (S[:, k] - 1) * step
        step *= dims[k] if k < len(dims) else 1
    height, width = dims[:2]
    if few:
        places, at = np.unique(at, return_inverse=True)
        at, dims = np.asarray(at, dtype=np.int64).reshape(-1), [places.size, 1]
    total = _m._prod(dims)

    def made(r):
        if places is None or class_(r) not in ("double", "single", "logical"):
            return _m._sp.from_full(r) if sparse else r  # (which refuses the classes no sparse matrix has)
        return _m._sp._in_order(height, width, places, _m._arr(r).reshape(-1))

    V = _farr(vals).reshape(-1)
    known = _builtin_of(func)
    if known == "sum" or not known and (func is None or _numel(func) == 0):
        # (sum's own classes: single for single data, double for any other)
        cls = "single" if class_(vals) == "single" else "double"
        fillv = _accum_fill(fill, cls)
        W = V if nv != 1 else np.full(n, V[0])
        # (the values added in their order, in the output's class; the two parts of complex data apart, so that an
        # infinite one leaves the other as it is)
        add = _single_sums if cls == "single" else lambda at, w, total: np.bincount(at, weights=w, minlength=total)
        with np.errstate(over="ignore", invalid="ignore"):
            out = add(at, W.real.astype(np.float64), total)
            if V.dtype.kind == "c":
                out = np.array([complex(a, b) for a, b in zip(out.tolist(), add(at, W.imag.astype(np.float64), total).tolist())],
                               dtype=np.complex128)
        if fillv != 0:
            hit = np.zeros(total, dtype=bool)
            hit[at] = True
            out = np.where(hit, out, fillv)
        return made(_finish(_m._canon(out.reshape(_m._stored(dims))), cls))
    # (from 500 values on by the kernels once they are loaded; before that from as many as take as long as a page's fetch)
    if (known in ("max", "min") and n >= (500 if "_packs.frames_groupby" in _sys.modules else 5_000) and total < 2 ** 31 - 1
            and (class_(vals) in ("double", "single") or class_(vals) in _m._INTS)):
        got = _group_extremes(at, total, V if nv != 1 else np.full(n, V[0]), known)
        if got is not None:
            cls = class_(vals)
            fillv = _accum_fill(fill, cls)
            return made(_finish(_m._canon(np.where(got[1], got[0], fillv).reshape(_m._stored(dims))), cls))
    # the groups: the rows sorted by position, each group's in the order given; the groups in the order they first appear
    by = np.argsort(at, kind="stable")
    ps = at[by]
    starts = np.nonzero(np.concatenate([np.ones(min(n, 1), dtype=bool), ps[1:] != ps[:-1]]))[0]
    raw = _m._arr(vals).reshape(-1)
    raw = raw[by] if nv != 1 else np.full(n, raw[0], dtype=raw.dtype)
    spans = sorted(zip(by[starts].tolist(), ps[starts].tolist(), starts.tolist(), starts.tolist()[1:] + [n]))
    results = {}
    cls = None
    for _, p, i, j in spans:
        # (the group's values as a column, in the data's class)
        r = _m._call(func, [_m._unmat_like(raw[i:j].reshape((-1, 1)).copy(), vals)])
        if type(r) is float and (cls is None or cls == "double"):
            cls = "double"
            results[p] = r
            continue
        if _numel(r) != 1 or not (_isnumlike(r) or type(r) is Cell):
            raise _err("accumarray: the function must return a numeric, logical or char scalar, or a scalar cell, for each group, "
                       "not a %s of size %s." % (class_(r), "-by-".join(str(x) for x in _dims(r))))
        if cls is None:
            cls = class_(r)
        elif class_(r) != cls:
            raise _err("accumarray: the function returned a %s for one group and a %s for another: its results must have one class."
                       % (cls, class_(r)))
        results[p] = r
    if cls == "cell":
        if fill is not None and _numel(fill):
            if type(fill) is not Cell or _numel(fill) != 1:
                raise _err("accumarray: the fill value must be a scalar cell, as the function's results are.")
            items = [_m.cp(fill.a[0]) for _ in range(total)]
        else:
            items = [np.zeros((0, 0)) for _ in range(total)]
        for p, r in results.items():
            items[p] = r.a[0]
        return made(Cell(items, tuple(dims)))
    if cls is None:
        # (no groups at all: max and min keep the data's class; another function's is not known, the fill value's then)
        cls = class_(vals) if known in ("max", "min") and class_(vals) != "char" else \
            class_(fill) if fill is not None and _numel(fill) and _isnumlike(fill) else "double"
    vs = {p: r if type(r) is float else _farr(r).reshape(-1)[0] for p, r in results.items()}
    out = np.full(total, _accum_fill(fill, cls), dtype=np.complex128 if any(isinstance(v, np.complexfloating) for v in vs.values()) else None)
    for p, v in vs.items():
        out[p] = v
    shaped = _m._canon(out.reshape(_m._stored(dims)))
    return made(Char(shaped) if cls == "char" else _finish(shaped, cls))


def _group_extremes(at, total, v, which):
    """the largest or smallest number at each position (NaN if all are NaN), and whether the position has any value; None
    where the kernels don't take them or aren't there (a page without a connection, a downloaded board).  at: -1 for a
    value that is left out"""
    if v.dtype.kind == "c":
        return None
    try:
        from _packs import frames_groupby as _kernels
        x, _ = _kernels.aggregate(at, total, np.array(v, dtype=np.float64), which)
    except (ImportError, MemoryError, RuntimeError):
        return None
    hit = np.zeros(total + 1, dtype=bool)
    hit[at] = True
    return x, hit[:-1]


def _builtin_of(f):
    """the name of the built-in a function or a handle is, or None"""
    if type(f) is _m.Handle:
        f = f.target if f.target is not None else _m._handle_target(f.name, f.file)
    return f.name if type(f) is _m.Builtin else None


def _single_sums(at, w, total):
    """the sums of the values w at each position, each addition rounded to single, as sum's are"""
    acc = _array.array("f", bytes(4 * total))
    for p, x in zip(at.tolist(), w.tolist()):
        acc[p] += x
    return np.array(acc.tolist(), dtype=np.float64)


def _accum_fill(fill, cls):
    """accumarray's fill value, 0 by default, checked against the output's class"""
    if fill is None or not _numel(fill):
        return 0.0
    if _numel(fill) != 1 or not _isnumlike(fill):
        raise _err("accumarray: the fill value must be a numeric, logical or char scalar.")
    v = _farr(fill).reshape(-1)[0]
    if class_(fill) != cls and not (v == 0 and class_(fill) == "double"):
        # (its page: the fill value's class must match the results'; the default, 0, is any class's)
        raise _err("accumarray: the fill value's class, %s, must match the class of the function's results, %s." % (class_(fill), cls))
    return v


def _keys_slopes(x, y):
    """the slopes of cubic convolution on evenly spaced points (Keys 1981, a = -1/2): the central differences, and at
    each end the condition 3 y1 - 3 y2 + y3 for the value beyond it"""
    h = (x[-1] - x[0]) / (len(x) - 1)
    return [(4 * y[1] - 3 * y[0] - y[2]) / (2 * h)] + [(y[k + 1] - y[k - 1]) / (2 * h) for k in range(1, len(x) - 1)] + \
        [(3 * y[-1] - 4 * y[-2] + y[-3]) / (2 * h)]


def _makima_slopes(x, y):
    """modified Akima slopes, by the formula of MathWorks' makima page: a weighted mean of the two adjacent
    differences, the weights |d2 - d1| + |d2 + d1|/2 of the opposite sides; two more differences beyond each end, in
    a straight line"""
    n = len(x)
    d = [(y[k + 1] - y[k]) / (x[k + 1] - x[k]) for k in range(n - 1)]
    if n == 2:
        return [d[0], d[0]]
    a = 2 * d[0] - d[1]
    b = 2 * d[-1] - d[-2]
    d = [2 * a - d[0], a] + d + [b, 2 * b - d[-1]]
    out = []
    for k in range(n):
        w1 = abs(d[k + 3] - d[k + 2]) + abs(d[k + 3] + d[k + 2]) / 2
        w2 = abs(d[k + 1] - d[k]) + abs(d[k + 1] + d[k]) / 2
        out.append(0.0 if w1 + w2 == 0 else w1 / (w1 + w2) * d[k + 1] + w2 / (w1 + w2) * d[k + 2])
    return out


def _hermite(x, y, d, q, k=None):
    """the piecewise cubic with values y and slopes d at q (extrapolating with the end pieces);
    k, when given, is q's piece"""
    if k is None:
        n = len(x)
        k = int(np.searchsorted(np.array(x), q, side="right")) - 1
        k = min(max(k, 0), n - 2)
    h = x[k + 1] - x[k]
    t = (q - x[k]) / h
    if t < 0 or t > 1:
        # (outside the piece: in powers of t, whose coefficients are 0 for a piece that is a straight line; the basis
        # below has terms that grow as t^3 and cancel)
        s = (y[k + 1] - y[k]) / h
        e0, e1 = d[k] - s, d[k + 1] - s
        if max(abs(e0), abs(e1)) <= 2.0 ** -49 * abs(s):
            # (slopes within the chord's rounding: the line, as _cubic_coefs has it)
            return y[k] + (q - x[k]) * s
        return ((e0 + e1) * h * t - (2 * e0 + e1) * h) * t * t + d[k] * h * t + y[k]
    h00 = (1 + 2 * t) * (1 - t) ** 2
    h10 = t * (1 - t) ** 2
    h01 = t * t * (3 - 2 * t)
    h11 = t * t * (t - 1)
    return h00 * y[k] + h10 * h * d[k] + h01 * y[k + 1] + h11 * h * d[k + 1]


# (the most queries times columns interp1's cubic methods evaluate, one point at a time, and
# the most samples times columns they set up slopes for; and the most n^3 times columns, for n
# samples, of the spline's dense solves, made only when its system has an entry that is not
# finite)
_INTERP1_CUBIC_POINTS = 1_000_000


_INTERP1_SPLINE_WORK = 1_000_000_000


# (and the most samples times columns of a spline, whose setup and banded solve are slower)
_INTERP1_SPLINE_SETUP = 200_000


@_bs("interp1")
def interp1_n(*args):
    args = list(args)
    method = "linear"
    extrap = None
    # (trailing options: a method name, 'extrap' or a value outside the domain)
    methods = []
    while args and (_istext(args[-1]) or (len(args) >= 4 and not _istext(args[-1]) and _istext(args[-2]))):
        a = args.pop()
        if _istext(a):
            t = _text(a).lower()
            if t == "extrap":
                extrap = "extrap"
            elif t == "pp":
                raise _err("interp1: the piecewise polynomial form, interp1(..., 'pp'), is not supported in Sagebrush.")
            elif t in ("linear", "nearest", "next", "previous", "pchip", "cubic", "v5cubic", "makima", "spline", "*linear", "*cubic"):
                methods.append({"*linear": "linear", "*cubic": "cubic", "v5cubic": "cubic"}.get(t, t))
            else:
                raise _err("interp1: invalid interpolation method '%s'." % _text(a), "MATLAB:interp1:InvalidMethod")
        else:
            if _numel(a) != 1 or class_(a) not in ("double", "single") or _m._arr(a).dtype.kind == "c":
                # (the page's extrapolation value is a real scalar)
                raise _err("interp1: the extrapolation value must be a real double or single scalar in Sagebrush.")
            extrap = a
    if len(methods) > 1:
        raise _err("interp1: only one interpolation method may be given.")
    if methods:
        method = methods[0]
    for a in args[:3]:
        if class_(a) not in ("double", "single"):
            raise _err("interp1 of %s input is not supported; x, v and xq are double or single, as its page says." % class_(a))
    single = _m._float_class(*args[:3]) == "single"
    # (which of x, v and xq are single: a step of the linear formula is single when an operand is)
    x_single, v_single, q_single = (False, class_(args[0]) == "single", class_(args[1]) == "single") \
        if len(args) == 2 else tuple(class_(a) == "single" for a in args[:3])
    if single and method in ("pchip", "spline", "makima", "cubic"):
        raise _err("interp1's '%s' method with single values is not supported in Sagebrush: its slopes would "
                   "have to be computed in single arithmetic at each step." % method)
    if len(args) == 2:
        v, xq = args
        n = _dims(v)[0] if not _m._isvec(v) else _numel(v)
        x = np.arange(1.0, n + 1)
    else:
        x, v, xq = args[0], args[1], args[2]
        x = _farr(x).reshape(-1)
    X = list(float(t) for t in x)
    vec = _m._isvec(v)
    # (each column of a matrix or N-D v apart; the result's dimensions after the queries' own)
    rest = _dims(v)[1:]
    V = _farr(v).reshape((-1, 1)) if vec else np.array(_farr(v).reshape((_m._prod(rest), _dims(v)[0])).T)
    # (the sample points: one per value, at least two, distinct and not NaN, as the page requires)
    if len(X) != V.shape[0]:
        raise _err("interp1: the sample points and the values must have the same length.", "MATLAB:interp1:YVectorInvalidNumRows")
    if len(X) < 2:
        raise _err("interp1: at least two sample points are required.")
    if any(t != t for t in X):
        raise _err("interp1: the sample points must not be NaN.")
    order = sorted(range(len(X)), key=lambda k: X[k])
    X = [X[k] for k in order]
    V = V[order]
    if any(X[k] == X[k + 1] for k in range(len(X) - 1)):
        # (MATLAB's message, observed MATLAB R2026b, 2026-11-21)
        raise _err("Sample points must be unique.", "MATLAB:griddedInterpolant:NonUniqueCompVecsPtsErrId")
    Q = _farr(xq)
    if Q.dtype.kind == "c":
        raise _err("interp1 at complex query points is not supported in Sagebrush.")
    qs = Q.reshape(-1).astype(np.float64)
    if single and qs.size * V.shape[1] > _SINGLE_STEPS_WORK:
        raise _err("interp1 at %d query points for %d column%s of values is not supported in Sagebrush: "
                   "too much work." % (qs.size, V.shape[1], "s" * (V.shape[1] != 1)))
    nofill = method in ("pchip", "spline", "makima")
    if method == "cubic":
        # (cubic convolution, since R2020b, for evenly spaced points; for others the page's fallback, spline)
        if len(X) < 3:
            raise _err("interp1: the 'cubic' method needs at least three sample points.")
        h = X[-1] / (len(X) - 1) - X[0] / (len(X) - 1) if _math.isinf(X[-1] - X[0]) else (X[-1] - X[0]) / (len(X) - 1)
        tol = 64 * 2.220446049250313e-16 * h + 4 * 2.220446049250313e-16 * max(abs(X[0]), abs(X[-1]))
        if any(abs(X[t + 1] - X[t] - h) > tol for t in range(len(X) - 1)):
            method = "spline"
    cubic = nofill or method in ("cubic", "spline")
    got = None
    if cubic:
        # (many samples or queries: a kernel; None: the loops below, one sample and one query at a time)
        from _matlab_numeric import _CUBIC_KERNEL_FROM, _cubic_kernel, _cubic_values
        got = _cubic_kernel(method, np.array(X), V, np.where(qs != qs, X[0], qs), qs.size * V.shape[1] >= _CUBIC_KERNEL_FROM)
    if cubic and got is None:
        # (the slopes are set up one sample at a time, a complex column as two real ones; a
        # spline's tridiagonal system is solved in its band, but densely when an entry is not
        # finite: n^2 entries and about n^3 steps for n samples, admitted by dense() below)
        cols = V.shape[1] * (2 if V.dtype.kind == "c" else 1)
        if qs.size * V.shape[1] > _INTERP1_CUBIC_POINTS:
            raise _err("interp1's '%s' method at %d query points for %d column%s of values is not supported "
                       "in Sagebrush: too much work." % (method, qs.size, V.shape[1], "s" * (V.shape[1] != 1)))
        if len(X) * cols > (_INTERP1_SPLINE_SETUP if method == "spline" else _INTERP1_CUBIC_POINTS):
            raise _err("interp1's '%s' method with %d sample points for %d column%s of values is not "
                       "supported in Sagebrush: too much work." % (method, len(X), V.shape[1], "s" * (V.shape[1] != 1)))

    def dense():
        # (a spline whose system has an entry that is not finite is solved densely: its work)
        if len(X) ** 3 * cols > _INTERP1_SPLINE_WORK:
            raise _err("interp1's 'spline' method with %d sample points for %d column%s of values is not "
                       "supported in Sagebrush: its dense solve would be too much work." % (len(X), V.shape[1], "s" * (V.shape[1] != 1)))
    out = np.zeros((qs.size, V.shape[1]), dtype=V.dtype if V.dtype.kind == "c" else np.float64)
    lo, hi = X[0], X[-1]
    Xa = np.array(X)
    nanq = qs != qs
    outside = (qs < lo) | (qs > hi) | nanq
    if extrap is not None and extrap != "extrap":
        fill, fv = outside, _scalar(extrap)
    else:
        fill, fv = (outside if extrap != "extrap" and not nofill else np.zeros(qs.size, dtype=bool)), _math.nan
    # (a NaN query that is not filled gives NaN; the rest are interpolated)
    nan_left = nanq & ~fill
    live = ~(fill | nan_left)
    k = np.clip(np.searchsorted(Xa, qs, side="right") - 1, 0, len(X) - 2)
    xk, xk1 = Xa[k], Xa[k + 1]
    def lin(y0, y1):
        if single:
            # (the piece's slope times the query's distance from the piece's start, plus the
            # start value; each step single when an operand is. Of the usual forms, this one
            # alone matched Octave's results on queries chosen so that the forms all differ)
            R = lambda z, on: _m._single_values(z) if on else z
            dy, w, dq = R(y1 - y0, v_single), R(xk1 - xk, x_single), R(qs - xk, q_single or x_single)
            sl = R(dy / w, v_single or x_single)
            up = R(sl * dq, True)
            r = R(up + y0, True)
            # (a step that leaves single's range, or its full precision at the small end: in double)
            out_ = np.zeros(qs.shape, dtype=bool)
            for a, b in ((dy, y1 - y0), (w, xk1 - xk), (dq, qs - xk), (sl, (y1 - y0) / (xk1 - xk)), (up, (y1 - y0) / (xk1 - xk) * (qs - xk))):
                out_ |= np.isfinite(b) & (np.isinf(a) | (b != 0) & (np.abs(b) < 2.0 ** -126))
            r = np.where(out_, _m._single_values(line(y0, y1)), r) if np.any(out_) else r
            return np.where(qs == xk, y0, np.where(qs == xk1, y1, r))
        # (at a sample point, the sample, whatever its neighbour: y0 + (y1 - y0) may round, or be NaN)
        return np.where(qs == xk, y0, np.where(qs == xk1, y1, line(y0, y1)))

    def line(y0, y1):
        w, dq = xk1 - xk, qs - xk
        # (points, or a query and a point, so far apart that their difference overflows: halves)
        t = np.where(np.isinf(w) | np.isinf(dq), (qs / 2 - xk / 2) / (xk1 / 2 - xk / 2), dq / w)
        dy = y1 - y0
        # (finite values so far apart that their difference overflows: each times its own weight)
        far = np.isinf(dy) & np.isfinite(y0) & np.isfinite(y1) & (t >= 0) & (t <= 1)
        return np.where(far, y0 * (1 - t) + y1 * t, y0 + t * dy)

    # (every query is computed, and the filled ones replaced afterwards)
    with np.errstate(all="ignore"):
        for j in range(V.shape[1]):
            col = V[:, j]
            if got is not None:
                vals = got[:, j]
            elif cubic:
                def piecewise(y):
                    def usual():
                        d = _m._pchip_slopes(X, y) if method == "pchip" else _m._spline_slopes(X, y, dense) if method == "spline" else \
                            _makima_slopes(X, y) if method == "makima" else _keys_slopes(X, y)
                        return np.array([_hermite(X, y, d, float(qs[i]), int(k[i])) for i in on.tolist()], dtype=np.float64)
                    vals, on = np.zeros(qs.size), np.flatnonzero(live)
                    if on.size:
                        vals[on] = _cubic_values(method, X, y, qs[on], usual)
                    if method in ("cubic", "makima"):
                        # (at a sample point the sample, beside a NaN too)
                        ya = np.array(y)
                        vals = np.where(qs == xk, ya[k], np.where(qs == xk1, ya[k + 1], vals))
                    return vals
                if V.dtype.kind == "c":
                    # (the real and imaginary parts apart: a NaN in one leaves the other)
                    vals = np.empty(qs.size, dtype=np.complex128)
                    vals.real = piecewise([float(z) for z in col.real])
                    vals.imag = piecewise([float(z) for z in col.imag])
                else:
                    vals = piecewise([float(z) for z in col])
            else:
                yk, yk1 = col[k], col[k + 1]
                if method == "nearest":
                    vals = np.where((qs - xk) < (xk1 - qs), yk, yk1)
                elif method == "previous":
                    vals = np.where(qs >= xk1, yk1, yk)
                elif method == "next":
                    vals = np.where(qs <= xk, yk, yk1)
                elif V.dtype.kind == "c":
                    # (a complex v is interpolated in its real and imaginary parts separately, x
                    # and xq being real: an Inf or NaN in one part leaves the other part as it is)
                    vals = np.empty(qs.size, dtype=np.complex128)
                    vals.real = lin(yk.real, yk1.real)
                    vals.imag = lin(yk.imag, yk1.imag)
                else:
                    vals = lin(yk, yk1)
            out[:, j] = np.where(fill, fv, np.where(nan_left, _math.nan, vals))
    if vec:
        r = _box(out.reshape(-1).reshape(Q.shape))
    else:
        qd = _dims(xq)
        dims = _m._canon_dims(([qs.size] if len(qd) == 2 and 1 in qd else list(qd)) + list(rest))
        r = _box(_m._contig(out.T.reshape(tuple(reversed(dims)))))
    # (a matrix of values: one column per column of v, a row per query; single if an input is)
    return _finish(_farr(r), "single") if single else r


@_bs("factor")
def factor_n(n):
    if _numel(n) != 1:
        raise _err("N must be a scalar.", "MATLAB:factor:NonScalarInput")
    cls = class_(n)
    if not _isnumlike(n):
        raise _err("N must be a real nonnegative integer.", "MATLAB:factor:InputNotPosInt")
    a = _m._arr(n)
    v = a.reshape(-1)[0]
    if a.dtype.kind == "c" or not _math.isfinite(v) or v < 0 or v != int(v):
        raise _err("N must be a real nonnegative integer.", "MATLAB:factor:InputNotPosInt")
    m = int(v)
    out = []
    d = 2
    while d * d <= m:
        while m % d == 0:
            out.append(float(d))
            m //= d
        d += 1
    if m > 1 or not out:
        out.append(float(m))
    r = np.array(out).reshape((len(out), 1))
    return _finish(r, cls) if cls in _m._INTS or cls == "single" else _box(r)


# (loaded lazily: wrapped for sparse arguments as the start's built-ins are, if sparse matrices are already active)
_m._lazy_loaded(__name__)
