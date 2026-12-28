"""The seldom-used parts of numpy.random: most distributions, Generator's multivariate_normal and permuted (each takes
the Generator or RandomState as self), and the 64-bit words of a bit generator's state, key and counter.  A
module of its own, imported on first use, because numpy.random is loaded at every start of NumPy."""

import math as _math
import operator as _operator
import warnings as _warnings
import numpy as _np
import _numpy as _array_core
import _nprandom as _r
from numpy.random import (_LAM_MAX, _NOT_NEGATIVE, _NONNEG, _POSITIVE, _PROB, RandomState, _broadcast_dims, _buffer_array,
                          _c_integer, _cast_error, _constrain, _count_shape, _double, _doubles, _fill, _fit, _int64_array,
                          _long, _nonneg, _parameters, _safe_cast, _shuffle_axis, _size_dims)

# (constraints of numpy/random/_common.pyx, as random.py's)
_NOT_NAN = [*_POSITIVE, (7, "{0} must not be NaN", "{0} must not be NaN")]
_PROB_GT_0 = [(8, "{0} <= 0, {0} > 1 or {0} contains NaNs", "{0} <= 0, {0} > 1 or {0} contains NaNs")]
_PROB_LT_1 = [(9, "{0} < 0, {0} >= 1 or {0} is NaN", "{0} < 0, {0} >= 1 or {0} contains NaNs")]
_ABOVE_1 = [(10, "{0} <= 1 or {0} is NaN", "{0} <= 1 or {0} contains NaNs")]


def _source(self):
    return self._aug if isinstance(self, RandomState) else self._g


def draw(self, name, size, *params):
    """Draws of a distribution of numpy_random.ts's DISTRIBUTIONS, its params (value, name, constraint) each."""
    scalar, ps = _parameters(params) if params else (True, [])
    if not scalar:
        size, ps = _fit(size, ps)
    return _r.draw(_source(self), name, size, ps)


def geometric(self, p, size):
    return draw(self, "geometric", size, (p, "p", _PROB_GT_0))


def logseries(self, p, size):
    return draw(self, "logseries", size, (p, "p", _PROB_LT_1))


def zipf(self, a, size):
    return draw(self, "zipf", size, (a, "a", _ABOVE_1))


def negative_binomial(self, n, p, size):
    if isinstance(self, RandomState):
        # (a NaN: NumPy's gives 0)
        return draw(self, "negative_binomial", size, (n, "n", _NOT_NAN), (p, "p", _PROB))
    p, n = _doubles(p), _doubles(n)
    scalar = not p.ndim and not n.ndim
    if scalar:
        n, p = n.item(), p.item()
    _constrain(n, "n", _NOT_NAN, scalar)
    _constrain(p, "p", _PROB_GT_0, scalar)
    if _np.any((1 - p) / p * (n + 10 * _np.sqrt(n)) > _LAM_MAX):
        raise ValueError("n too large or p too small, see Generator.negative_binomial Notes")
    return draw(self, "negative_binomial", size, (n, "n", None), (p, "p", None))


def triangular(self, left, mode, right, size):
    a, m, b = _doubles(left), _doubles(mode), _doubles(right)
    if not (a.ndim or m.ndim or b.ndim):
        a, b, m = _double(left), _double(right), _double(mode)
    if _np.any(a > m):
        raise ValueError("left > mode")
    if _np.any(m > b):
        raise ValueError("mode > right")
    if _np.any(a == b):
        raise ValueError("left == right")
    return draw(self, "triangular", size, (a, "", None), (m, "", None), (b, "", None))


def _gamma_shape(x):
    scalar, (k,) = _parameters([(x, "shape", _NONNEG)])
    return scalar, k


def _gamma_shape_f(x):
    # (cont_f's: any array is cast to float32, safely or not)
    x = _buffer_array(x)
    v = x if isinstance(x, _np.ndarray) else _doubles(x)
    a = v.astype(_np.float32, copy=False)
    if v.dtype.kind == "f" and _np.any(_np.isinf(a) & _np.isfinite(v)):
        _warnings.warn("overflow encountered in cast", RuntimeWarning, stacklevel=6)
    if a.ndim:
        _constrain(a, "shape", _NONNEG, False)
        return False, a
    k = float(x.item()) if v is x else _double(x)
    _constrain(a.item(), "shape", _NONNEG, True)
    return True, k


def standard_gamma(self, shape, size, dtype, out):
    if out is not None and not (isinstance(out, _np.ndarray) and out.flags.c_contiguous):
        raise ValueError("Supplied output array must be C-contiguous, writable, aligned, and in machine byte-order.")
    def draws(kernel, parameter):
        def fill(g, dims):
            scalar, k = parameter(shape)
            if not scalar:
                dims, (k,) = _fit(dims, [k])
            # (into out as they are made: a shape in out's memory is read anew for each draw)
            return kernel(g, k, dims, out)
        return fill
    return _fill("standard_gamma", (draws(_r.standard_gamma, _gamma_shape), draws(_r.standard_gamma_f, _gamma_shape_f)),
                 self._g, size, dtype, out)


def _rows(size, d):
    # (a shape of rows of d, as NumPy's (operator.index(size), d), else tuple(size) + (d,))
    if size is None:
        return (d,)
    try:
        return (_operator.index(size), d)
    except Exception:
        return tuple(size) + (d,)


def _zeros(shape):
    if any(d < 0 for d in shape):
        raise ValueError("negative dimensions are not allowed")
    return _np.zeros(shape, dtype=_np.int64)


def _float64_array(x, most):
    # (x as float64, an array only by a safe cast; at most `most` dimensions, unless that is 0)
    a = _buffer_array(x)
    if isinstance(a, _np.ndarray):
        if most and a.ndim > most:
            raise ValueError("object too deep for desired array")
        if not _safe_cast(a.dtype, _np.float64):
            raise _cast_error(a, "float64")
        return _np.asarray(a, float)
    if most and isinstance(a, (list, tuple)) and any(not isinstance(v, (float, int, str, bytes)) and _np.ndim(v)
                                                         for v in a):
        raise ValueError("setting an array element with a sequence. The requested array would exceed the maximum number of "
                         "dimension of 1.")
    return _np.asarray(a, float)


def _check_sums(a, pvals, where):
    # (NumPy's Kahan sum of all but the last)
    d = a.shape[-1]
    for row in a.reshape(-1, d).tolist():
        total = row[0] if d > 1 else 0.0
        c = 0.0
        for x in row[1:-1]:
            y = x - c
            t = total + y
            c = (t - total) - y
            total = t
        if total > 1.0 + 1e-12:
            if (isinstance(pvals, _np.ndarray) and _np.issubdtype(pvals.dtype, _np.floating) and pvals.dtype != float
                    and pvals.sum() < 1.0001):
                raise ValueError(f"sum(pvals{where}.astype(np.float64)) > 1.0. The pvals array is cast to 64-bit floating"
                                 " point prior to checking the sum. Precision changes when casting may cause problems even "
                                 "if the sum of the original pvals is valid.")
            raise ValueError(f"sum(pvals{where}) > 1.0")


def multinomial(self, n, pvals, size):
    count, p = _int64_array(n), _float64_array(pvals, 0)
    d = p.shape[-1] if p.ndim else 0
    if not d:
        raise ValueError("pvals must have at least 1 dimension and the last dimension of pvals must be greater than 0.")
    _constrain(p, "pvals", _PROB, False)
    _check_sums(p, pvals, "[:-1]" if p.ndim == 1 else "[...,:-1]")
    one = isinstance(count, int)
    if one and p.ndim == 1:
        out = _zeros(_size_dims(_rows(size, d)))
        if type(n) is not int:
            count = _long(_c_integer(n))  # (read again as a C integer: text has none)
        _nonneg(count, "n")
    else:
        _nonneg(count, "n")
        dims = [] if size is None else [_size_dims(size)]
        if dims and min(dims[0], default=0) < 0:
            raise ValueError("negative dimensions are not allowed")
        lead = _broadcast_dims([() if one else count.shape, p.shape[:-1]] + dims)
        if size is not None and lead != _rows(size, d)[:-1]:
            raise ValueError(f"Output size {_rows(size, d)[:-1]} is not compatible with broadcast dimensions of inputs {lead}.")
        out = _zeros(lead + (d,))
    if not one:
        count = _np.broadcast_to(count, out.shape[:-1])
    return _r.multinomial(self._g, out, count, _np.broadcast_to(p, out.shape))


def legacy_multinomial(self, n, pvals, size):
    n = _long(_c_integer(n))
    p = _float64_array(pvals, 1)
    if not p.ndim:
        raise TypeError("pvals must be a 1-d sequence")
    d = p.size
    _constrain(p, "pvals", _PROB, False)
    if d:
        _check_sums(p, pvals, "[:-1]")
    out = _zeros(_size_dims(_rows(size, d)))
    _nonneg(n, "n")
    if not d:
        return out
    return _r.multinomial(self._aug, out, n, _np.broadcast_to(p, out.shape))


def multivariate_hypergeometric(self, colors, nsample, size, method):
    if method not in ("count", "marginals"):
        raise ValueError('method must be "count" or "marginals".')
    try:
        nsample = _operator.index(nsample)
    except TypeError:
        raise ValueError("nsample must be an integer")
    top = 2**63 - 1
    if nsample < 0:
        raise ValueError("nsample must be nonnegative.")
    if nsample > top:
        raise ValueError("nsample must not exceed %d" % top)
    try:
        colors = _np.asarray(colors)
        bad = colors.ndim != 1 or colors.size and not _np.issubdtype(colors.dtype, _np.integer) or _np.any(colors < 0)
        colors = [] if bad else [int(c) for c in colors.tolist()]
    except ValueError:
        bad = True
    if bad or any(c > top for c in colors):
        raise ValueError("colors must be a one-dimensional sequence of nonnegative integers not exceeding %d." % top)
    total = sum(colors)
    if total > top:
        raise ValueError("sum(colors) must not exceed the maximum value of a 64 bit signed integer (%d)" % top)
    if method == "marginals" and total >= 10**9:
        raise ValueError('When method is "marginals", sum(colors) must be less than 1000000000.')
    if method == "count" and total > top // 8:
        raise ValueError("When method is 'count', sum(colors) must not exceed %d" % (top // 8))
    if nsample > total:
        raise ValueError("nsample > sum(colors)")
    lead = () if size is None else (size,) if _np.isscalar(size) else tuple(size)
    out = _np.zeros(lead + (len(colors),), dtype=_np.int64)
    return _r.mvhg(self._g, out, colors, nsample, method == "count") if colors else out


def legacy_hypergeometric(self, ngood, nbad, nsample, size):
    inputs = (ngood, nbad, nsample)
    counts = [_int64_array(x) for x in inputs]
    scalar = all(isinstance(x, int) for x in counts)
    if scalar:
        counts = [_long(_c_integer(x)) for x in inputs]
    good, bad, sample = counts
    if _np.any(good + bad < sample):
        raise ValueError("ngood + nbad < nsample")
    _nonneg(good, "ngood")
    _nonneg(bad, "nbad")
    if _np.any(sample < 1):
        raise ValueError("nsample < 1 or nsample %s" % ("is NaN" if scalar else "contains NaNs"))
    one = scalar and size is None
    if one and max(counts) < 2**52:
        return _r.legacy_hypergeometric(self._g, *counts)
    shape, counts = _fit(() if one else size, [_np.asarray(x) for x in counts], False)
    out = _r.hypergeometric_array(self._g, _np.empty(shape, dtype=_np.int64), *counts, True)
    return int(out[()]) if one else out


def _word_operand(v):
    # (the operand of NumPy's v // 2**64 and v % 2**64: a NumPy integer can't take 2**64 as an operand, a complex
    # or string can't floor-divide, a 0-d object array divides its element; an object array with dimensions
    # divides each element, and the array result can't be stored in a uint64)
    if isinstance(v, (_np.generic, _np.ndarray)) and _np.asarray(v).dtype.kind in "biu":
        raise OverflowError("Python int too large to convert to C long")
    if isinstance(v, _np.complexfloating):
        raise TypeError(f"unsupported operand type(s) for //: 'numpy.{type(v).__name__}' and 'int'")
    if isinstance(v, _np.ndarray):
        if v.dtype.kind in "cSUV":
            raise TypeError("ufunc 'floor_divide' not supported for the input types, and the inputs could not be "
                            "safely coerced to any supported types according to the casting rule ''safe''")
        if v.dtype.kind == "O":
            if not v.ndim:
                return v[()]
            for x in v.flat:
                x // 2**64
            raise ValueError("setting an array element with a sequence.")
    return v


def _u64_word(h):
    # (a value stored in a uint64 array element: an array with dimensions is a sequence; a NumPy float is cast
    # as C casts it (NaN, infinities and values out of range warn, NaN and values below -2**63 store 2**63, values
    # from 2**64 store 0, negatives wrap); anything else is converted by int() and must lie in [-2**63, 2**64), a
    # negative one then refused)
    if isinstance(h, _np.ndarray):
        if h.ndim:
            raise ValueError("setting an array element with a sequence.")
        h = h[()]
    if isinstance(h, _np.floating):
        x = float(h)
        if x != x or not -2.0**63 <= x < 2.0**64:
            _warnings.warn("invalid value encountered in cast", RuntimeWarning, stacklevel=3)
            return 0 if x >= 2.0**64 else 2**63
        return int(x) % 2**64
    n = int(h)
    if not -2**63 <= n < 2**64:
        raise OverflowError("Python int too large to convert to C long")
    if n < 0:
        raise OverflowError(f"Python integer {n} out of bounds for uint64")
    return n


def _uint64_words(x):
    """x's words and shape as np.asarray(x).astype(np.uint64) has them, each an exact Python int (an array of uint64
    can't hold every one here)."""
    try:
        a = _np.asarray(x)
        kind, shape = a.dtype.kind, a.shape
        a = list(a.flat) if kind in "SUO" else a.ravel().tolist()
    except NotImplementedError:
        # (integers past 2**53: a list of them is one of int64, of uint64, or of both, which NumPy makes float64)
        a, shape = list(x), (len(x),)
        if not all(isinstance(v, (int, _np.integer)) for v in a):
            raise
        kind = _np.result_type(*(v.dtype if isinstance(v, _np.integer) else _np.int64 if v < 2**63 else _np.uint64
                                 for v in a)).kind
    if kind in "biu":
        return [int(v) % 2**64 for v in a], shape
    if kind == "c":
        _warnings.warn("Casting complex values to real discards the imaginary part", _np.exceptions.ComplexWarning,
                       stacklevel=4)
        a = [v.real for v in a]
    return [_u64_word(_np.float64(v) if kind in "fc" else int(v)) for v in a], shape


def _wide_words(x, name, n):
    # (a key or counter of Philox: an integer below 2**(64 n), or n words)
    if isinstance(x, (int, _np.integer)) or not isinstance(x, (list, tuple)) and not _count_shape(x):
        x = int(x if isinstance(x, (int, _np.integer)) else _np.asarray(x)[()])
        if x < 0 or x >= 2**(64 * n):
            raise ValueError(f"{name} must be positive and less than 2**{64 * n}.")
        return x
    words, shape = _uint64_words(x)
    if shape != (n,):
        raise ValueError(f"{name} must have {n} elements when using array form")
    return sum(w << 64 * i for i, w in enumerate(words))


def _lascl(cfrom, cto, xs):
    # LAPACK's dlascl: xs times cto/cfrom, in steps that keep the factor from
    # overflowing or underflowing (so its rounding is LAPACK's)
    tiny, big = 2.0 ** -1022, 2.0 ** 1022
    while True:
        cfrom1 = cfrom * tiny
        if cfrom1 == cfrom:
            mul, done = cto / cfrom, True
        else:
            cto1 = cto / big
            if cto1 == cto:
                mul, done = cto, True
            elif abs(cfrom1) > abs(cto) and cto != 0:
                mul, done, cfrom = tiny, False, cfrom1
            elif abs(cto1) > abs(cfrom):
                mul, done, cto = big, False, cto1
            else:
                mul, done = cto / cfrom, True
                if mul == 1:
                    return xs
        xs = [x * mul for x in xs]
        if done:
            return xs


def _mvn_diagonal(cov, method):
    # NumPy factors cov with LAPACK (eigh: dsyevd, svd: dgesdd), and its eigenvector
    # order in tied eigenspaces and its singular-vector signs change the seeded output.
    # For a diagonal cov those reduce to these steps of the reference LAPACK (BSD):
    # no rotations, its scalings of extreme values, then its selection sorts, which are
    # not stable, so ties are kept in the order LAPACK leaves them.  Checked against
    # NumPy 2.5.1's output.
    # Returns (diag, inverse, singular, sign): x[:, j] = z[:, inverse[j]] * sqrt(singular[j]) * sign[j].
    for i in range(len(cov)):
        if _np.any(cov[i, :i]) or method == "svd" and _np.any(cov[i, i + 1:]):
            raise NotImplementedError(f"multivariate_normal: method={method!r} requires a diagonal covariance")
    diag = _np.diag(cov).tolist()
    n = len(diag)
    order, sign = list(range(n)), [1.0] * n
    s = [abs(x) for x in diag]

    def swap(d, i, k):
        d[i], d[k] = d[k], d[i]
        order[i], order[k] = order[k], order[i]

    def select(d, first):
        # selection sort that swaps the first strict minimum (maximum) into place
        for i in range(n - 1):
            swap(d, i, d.index(first(d[i:]), i))

    anrm = max(s)
    if not all(_math.isfinite(x) for x in diag):
        pass  # (refused by the caller when n > 1)
    elif method == "eigh":
        # dsyevd: a 1x1 as it is, else scaled into [2**-485, 2**485] and back
        rmin, rmax = 2.0 ** -485, 2.0 ** 485
        sigma = None if n == 1 else rmin / anrm if 0 < anrm < rmin else rmax / anrm if anrm > rmax else None
        w = _lascl(1.0, sigma, diag) if sigma else diag
        select(list(w), min)  # dsteqr / dstedc
        if sigma:
            unscale = 1.0 / sigma
            s = [abs(x * unscale) for x in w]
    else:
        # dgesdd: scaled into [2**-459, 2**459] and back
        small, large = 2.0 ** -459, 2.0 ** 459
        scl = small if 0 < anrm < small else large if anrm > large else None
        a = _lascl(anrm, scl, diag) if scl else diag
        s = [abs(x) for x in a]
        if n == 1:
            sign[0] = -1.0 if a[0] < 0 else 1.0  # dbdsdc puts a 1x1's sign in U (a -0.0 gives +1)
        elif n <= 25:
            d = list(s)  # dbdsqr: each last minimum to the end, then an ascending selection sort
            for e in range(n - 1, 0, -1):
                swap(d, e - d[e::-1].index(min(d[:e + 1])), e)
            select(d, min)
            select([s[i] for i in order], max)  # dbdsdc: descending
        elif max(s):
            # dbdsdc's divide and conquer: scaled by the largest, values below its eps raised
            # to it (with their sign), the last 1x1's sign in U, unscaled, sorted descending
            top, eps = max(s), 0.9 * 2.0 ** -53
            b = [_math.copysign(eps, x) if abs(x) < eps else x for x in _lascl(top, 1.0, a)]
            sign[-1] = _math.copysign(1.0, b[-1])
            s = _lascl(1.0, top, [abs(x) for x in b])
            select([s[i] for i in order], max)
        if scl:
            s = _lascl(scl, anrm, s)
    inverse = [0] * n
    for c, r in enumerate(order):
        inverse[r] = c
    return _np.asarray(diag), inverse, _np.asarray(s), _np.asarray(sign)


def multivariate_normal(self, mean, cov, size, check_valid, tol, method):
    if method not in ("svd", "eigh", "cholesky"):
        raise ValueError("method must be one of {'eigh', 'svd', 'cholesky'}")
    mean, cov = _np.asarray(mean), _np.asarray(cov)
    if mean.dtype.kind == "c" or cov.dtype.kind == "c":
        raise TypeError("mean and cov must not be complex")
    if mean.ndim != 1:
        raise ValueError("mean must be 1 dimensional")
    if cov.ndim != 2 or cov.shape[0] != cov.shape[1]:
        raise ValueError("cov must be 2 dimensional and square")
    n = len(mean)
    if n != len(cov):
        raise ValueError("mean and cov must have same length")
    if isinstance(size, _np.ndarray) and size.ndim == 0:
        raise IndexError("too many indices for array: array is 0-dimensional, but 1 were indexed")
    if isinstance(size, _np.generic) and not isinstance(size, (_np.integer, _np.flexible)):
        raise IndexError("invalid index to scalar variable.")
    if isinstance(size, bool):
        raise TypeError("an integer is required")
    if size is not None and not isinstance(size, (int, _np.integer)):
        # (NumPy takes any other size as a sequence, size[:]: an object with only __index__ is unsliceable)
        if not hasattr(type(size), "__getitem__"):
            raise TypeError(f"'{type(size).__name__}' object is unsliceable")
        size = list(size[:])
    shape = (() if size is None else _size_dims(size)) + (n,)
    if not n:
        raise ValueError("cannot reshape array of size 0 into shape (0)")
    _array_core._admit_work(3 * _math.prod(shape) * 8, "multivariate_normal")
    cov = _np.asarray(cov, float)
    if method != "cholesky":
        diag, inverse, singular, sign = _mvn_diagonal(cov, method)
        if n > 1 and not _np.all(_np.isfinite(diag)):
            raise NotImplementedError(f"multivariate_normal: method={method!r} requires finite covariance values")
    z = (_np.empty(shape) if 0 in shape else self.standard_normal(shape)).reshape(-1, n)
    if method == "cholesky":
        x = z @ _np.linalg.cholesky(cov).T
    else:
        if method == "svd" and _np.isnan(diag[0]):
            raise _np.linalg.LinAlgError("SVD did not converge")
        if method == "svd" and _np.isinf(diag[0]):
            singular = _np.array([_np.nan])
        if check_valid not in ("warn", "raise", "ignore"):
            raise ValueError("check_valid must equal 'warn', 'raise', or 'ignore'")
        if check_valid != "ignore":
            invalid = (_np.any(diag < -tol) if method == "eigh" else
                       not _np.allclose(singular, diag, rtol=tol, atol=tol))
            if invalid:
                msg = "covariance is not symmetric positive-semidefinite."
                if check_valid == "raise":
                    raise ValueError(msg)
                _warnings.warn(msg, RuntimeWarning, stacklevel=3)
        x = z[:, inverse] * (_np.sqrt(singular) * sign)
    if mean.dtype.kind in "SU":
        raise _np._UFuncTypeError("ufunc 'add' did not contain a loop with signature matching types (%r, dtype('float64')) -> None"
                                  % (mean.dtype,))
    return (mean + x).reshape(shape)


def dirichlet(self, alpha, size):
    if isinstance(alpha, _np.generic) and not isinstance(alpha, _np.flexible):
        raise TypeError(f"object of type 'numpy.{type(alpha).__name__}' has no len()")
    n = len(alpha)
    # (text, a dict and what has no elements by index are single objects)
    single = isinstance(alpha, (str, bytes, dict)) or not (hasattr(alpha, "__getitem__") or hasattr(alpha, "__array__"))
    alpha = None if single else _float64_array(alpha, 1)
    if single or not alpha.ndim:
        raise ValueError("object of too small depth for desired array")
    if n > alpha.size:
        raise ValueError("alpha has fewer elements than its reported length")
    alpha = alpha[:n]
    legacy = isinstance(self, RandomState)
    if legacy and _np.any(alpha <= 0):
        raise ValueError("alpha <= 0")
    if not _r.within(alpha, _NOT_NEGATIVE):
        raise ValueError("alpha < 0")
    if size is not None:
        # (NumPy's size: operator.index(size), else tuple(size), so a float size is not iterable and a
        # dict's keys or a range's items are the dimensions)
        if isinstance(size, _np.generic) and not isinstance(size, (_np.integer, _np.flexible)):
            raise TypeError(f"'numpy.{type(size).__name__}' object is not iterable")
        try:
            if isinstance(size, _np.ndarray) and size.ndim:
                raise TypeError("only integer scalar arrays can be converted to a scalar index")
            size = (_operator.index(size),)
        except Exception:
            size = tuple(size)
    shape = (() if size is None else _size_dims(size)) + (n,)
    return _r.dirichlet(_source(self), alpha, shape)


def hypergeometric(self, ngood, nbad, nsample, size):
    inputs = (ngood, nbad, nsample)
    counts = [_int64_array(x) for x in inputs]
    scalar = all(isinstance(x, int) for x in counts)
    if scalar:
        # (all three converted as arrays first, then each read again as a C integer, through its __int__ (a
        # string or bytes count, which the array conversion takes, has none), and that second value is drawn
        # with)
        counts = [_long(_c_integer(x)) for x in inputs]
    good, bad, sample = counts
    if _np.any(good >= 10**9) or _np.any(bad >= 10**9):
        raise ValueError("both ngood and nbad must be less than 1000000000")
    if _np.any(good + bad < sample):
        raise ValueError("ngood + nbad < nsample")
    for n, name in ((good, "ngood"), (bad, "nbad"), (sample, "nsample")):
        _nonneg(n, name)
    if scalar and size is None:
        return _r.hypergeometric(self._g, *counts)
    shape, counts = _fit(size, [_np.asarray(x) for x in counts], False)
    return _r.hypergeometric_array(self._g, _np.empty(shape, dtype=_np.int64), *counts)


def permuted(self, x, axis, out):
    x = _np.asarray(x)
    if out is None:
        # Slowest to fastest, breaking ties in C order.
        order = sorted(range(x.ndim), key=lambda i: -abs(x.strides[i]))
        if order == list(range(x.ndim)):
            out = x.copy()
        else:
            inverse = sorted(range(x.ndim), key=order.__getitem__)
            out = _array_core._own(x.transpose(order).copy().transpose(inverse), True)
    else:
        if not isinstance(out, _np.ndarray):
            raise TypeError("out must be a numpy array")
        if out.shape != x.shape:
            raise ValueError("out must have the same shape as x")
        if not out.flags.writeable:
            raise ValueError("out is read-only")
        if out is not x:
            if out.dtype.kind == "U":
                safe = _array_core._can_cast_to_unicode(x, out)
            else:
                safe = out.dtype.kind == "O" or (x.dtype.kind not in "OU" and _np.can_cast(x.dtype, out.dtype))
            if not safe:
                raise TypeError("Cannot cast array data from %r to %r according to the rule 'safe'" % (x.dtype, out.dtype))
            out[...] = x
    if axis is None:
        if out.ndim <= 1:
            self.shuffle(out)
            return out
        if out.size == 0:
            return out
        # C order unless out is only F-contiguous, as NumPy's ravel
        m = out.T if out.flags.f_contiguous and not out.flags.c_contiguous else out
        flat = m.ravel()
        self.shuffle(flat)
        if not m.flags.c_contiguous:
            m[...] = flat.reshape(m.shape)
        return out
    ax = _shuffle_axis(axis, out.ndim)
    if out.ndim > 32:
        raise RuntimeError(f"this function only supports up to 32 dimensions but the array has {out.ndim}.")
    if not out.size or out.shape[ax] <= 1:
        return out
    # Shuffle each 1-d slice independently, visiting the slices in C order.
    m = out.transpose([i for i in range(out.ndim) if i != ax] + [ax])
    shape = m.shape[:-1]
    for k in range(_math.prod(shape)):
        idx = []
        for d in reversed(shape):
            k, i = divmod(k, d)
            idx.append(i)
        self.shuffle(m[tuple(reversed(idx))])
    return out
