"""B-splines from SciPy 1.18.1, scipy/interpolate/_bsplines.py,
_fitpack_impl.py and src/__fitpack.cc (BSD 3-Clause, see NOTICE.md).

_fitpack_impl.py has this notice at its head:

    Copyright 2002 Pearu Peterson all rights reserved,
    Pearu Peterson <pearu@cens.ioc.ee>
    Permission to use, modify, and distribute this software is given under the
    terms of the SciPy (BSD style) license. See LICENSE.txt that came with
    this distribution for specifics.

    NO WARRANTY IS EXPRESSED OR IMPLIED.  USE AT YOUR OWN RISK.
"""
import math
import operator
import numpy as np


def _array(x, check=True):
    x = np.asarray(x)
    x = np.ascontiguousarray(x, dtype=np.complex128 if np.iscomplexobj(x) else np.float64)
    if check and not np.isfinite(x).all():
        raise ValueError("Array must not contain infs or nans.")
    return x


def _real(t, check):
    t = _array(t, check)
    if np.iscomplexobj(t):
        raise ValueError("Expected a 1-dim C contiguous array  of dtype = 12\n")
    return t


def _intervals(t, k, x):
    n = len(t) - k - 1
    if not np.any(t[k+1:n] < t[k:n-1]):
        return (np.searchsorted(t, x, side='right') - 1).clip(k, n - 1)
    # Unsorted knots, which only the FITPACK procedures accept: the search
    # moves from the previous point's interval, as SciPy's does.
    t, found, ell = t.tolist(), [], k
    for v in x.tolist():
        while not (v >= t[ell] or ell == k):
            ell -= 1
        while not (v < t[ell+1] or ell == n - 1):
            ell += 1
        found.append(ell)
    return np.array(found, dtype=int)


def _basis(t, k, x, nu=0):
    """_deBoor_D for all points in parallel. Return the first active
    coefficient index and the k+1 weights."""
    ell = _intervals(t, k, x)
    h = np.zeros((k + 1, len(x)))
    if nu > k:
        return ell - k, h
    h[0] = 1.
    for j in range(1, k + 1):
        hh = h[:j].copy()
        h[0] = 0.
        for i in range(1, j + 1):
            b, a = t[ell + i], t[ell + i - j]
            dt = np.where(b == a, 1., b - a)
            if j <= k - nu:
                w = np.where(b == a, 0., hh[i-1] / dt)
                h[i-1] = h[i-1] + w * (b - x)
                h[i] = w * (x - a)
            else:
                w = np.where(b == a, 0., j * hh[i-1] / dt)
                h[i-1] = h[i-1] - w
                h[i] = w
    return ell - k, h


def _evaluate(t, c, k, x, nu, extrapolate, nan=True):
    if np.iscomplexobj(c):
        # (the two parts apart: one that isn't finite leaves the other alone)
        out = np.zeros((len(x),) + c.shape[1:], dtype=c.dtype)
        out.real = _evaluate(t, c.real, k, x, nu, extrapolate, nan)
        out.imag = _evaluate(t, c.imag, k, x, nu, extrapolate, nan)
        return out
    if nu > k + 1:
        return np.zeros((len(x),) + c.shape[1:], dtype=c.dtype)
    n = len(t) - k - 1
    if extrapolate == 'periodic':
        x = t[k] + (x - t[k]) % (t[n] - t[k])
        extrapolate = False
    valid = (x == x) | (not nan) if extrapolate else (x >= t[k]) & (x <= t[n])
    idx, h = _basis(t, k, x, nu)
    out = np.zeros((len(x),) + c.shape[1:], dtype=c.dtype)
    for j in range(k + 1):
        out = out + c[idx + j] * h[j].reshape((len(x),) + (1,) * (c.ndim - 1))
    if not valid.all():
        out[~valid] = np.nan
    return out


class BSpline:
    """Spline with knots t, coefficients c and degree k."""

    def __init__(self, t, c, k, extrapolate=True, axis=0):
        self.k = operator.index(k)
        self.c = np.asarray(c)
        self.t = np.ascontiguousarray(t, dtype=np.float64)

        if extrapolate == 'periodic':
            self.extrapolate = extrapolate
        else:
            self.extrapolate = bool(extrapolate)

        n = self.t.shape[0] - self.k - 1

        axis = np._normalize_axis_index(axis, self.c.ndim)

        self.axis = axis
        if axis != 0:
            self.c = np.moveaxis(self.c, axis, 0)

        if k < 0:
            raise ValueError("Spline order cannot be negative.")
        if self.t.ndim != 1:
            raise ValueError("Knot vector must be one-dimensional.")
        if n < self.k + 1:
            raise ValueError(f"Need at least {2*k + 2} knots for degree {k}")
        if (np.diff(self.t) < 0).any():
            raise ValueError("Knots must be in a non-decreasing order.")
        if len(np.unique(self.t[k:n+1])) < 2:
            raise ValueError("Need at least two internal knots.")
        if not np.isfinite(self.t).all():
            raise ValueError("Knots should not have nans or infs.")
        if self.c.ndim < 1:
            raise ValueError("Coefficients must be at least 1-dimensional.")
        if self.c.shape[0] < n:
            raise ValueError("Knots, coefficients and degree are inconsistent.")

        dt = np.complex128 if np.iscomplexobj(self.c) else np.float64

        self.c = np.ascontiguousarray(self.c, dtype=dt)

    @classmethod
    def construct_fast(cls, t, c, k, extrapolate=True, axis=0):
        """Construct a spline without making checks.

        Accepts same parameters as the regular constructor. Input arrays
        `t` and `c` must of correct shape and dtype.
        """
        self = object.__new__(cls)
        self.k = k
        self.axis = axis
        self.extrapolate = extrapolate

        self.t, self.c = np.asarray(t), np.asarray(c)
        return self

    @classmethod
    def basis_element(cls, t, extrapolate=True):
        t = np.asarray(t)
        k = t.shape[0] - 2

        if k < 0:
            raise ValueError("BSpline.basis_element requires at least 2 knots")

        t = _array(t, False)
        t = np.concatenate((np.full(k, t[0]-1), t, np.full(k, t[-1]+1)))
        c = np.zeros_like(t)
        c[k] = 1.

        return cls.construct_fast(t, c, k, extrapolate)

    @classmethod
    def design_matrix(cls, x, t, k, extrapolate=False):
        x = _array(x, True)
        t = _array(t, True)

        if extrapolate != 'periodic':
            extrapolate = bool(extrapolate)

        if k < 0:
            raise ValueError("Spline order cannot be negative.")
        if t.ndim != 1 or np.any(t[1:] < t[:-1]):
            raise ValueError(f"Expect t to be a 1-D sorted array_like, but "
                             f"got t={t}.")
        # There are `nt - k - 1` basis elements in a BSpline built on the
        # vector of knots with length `nt`, so to have at least `k + 1` basis
        # elements we need to have at least `2 * k + 2` elements in the vector
        # of knots.
        if len(t) < 2 * k + 2:
            raise ValueError(f"Length t is not enough for k={k}.")

        if extrapolate == 'periodic':
            # With periodic extrapolation we map x to the segment
            # [t[k], t[n]].
            n = t.size - k - 1
            x = t[k] + (x - t[k]) % (t[n] - t[k])
            extrapolate = False
        elif not extrapolate and (
            # (Python's min, SciPy's choice, for its errors: no points, a matrix)
            ((x.min() if x.ndim == 1 and x.size else min(x)) < t[k]) or
            (x.max() > t[t.shape[0] - k - 1])
        ):
            # Checks from `find_interval` function
            raise ValueError(f'Out of bounds w/ x = {x}.')
        if x.ndim > 1 or np.iscomplexobj(x) or np.iscomplexobj(t):
            raise ValueError("Expected a 1-dim C contiguous array  of dtype = 12\n")
        from _packs.interpolate_bspline import design
        return design(np.atleast_1d(x), t, operator.index(k), extrapolate)

    @property
    def tck(self):
        return self.t, self.c, self.k

    def __call__(self, x, nu=0, extrapolate=None):
        nu = _c_int(nu)
        if nu < 0:
            raise NotImplementedError(f"Cannot do derivative order nu= {nu}")
        if extrapolate is None:
            extrapolate = self.extrapolate
        x = np.asarray(x, dtype=float)
        out = _evaluate(self.t, self.c, _c_int(self.k), x.ravel(), nu, extrapolate)
        out = out.reshape(x.shape + self.c.shape[1:])
        if self.axis:
            dims = list(range(out.ndim))
            out = out.transpose(dims[x.ndim:x.ndim+self.axis] + dims[:x.ndim] +
                                dims[x.ndim+self.axis:])
        return out

    def _padded(self):
        c = self.c.copy()
        extra = len(self.t) - len(c)
        if extra > 0:
            c = np.concatenate((c, np.zeros((extra,) + c.shape[1:])))
        return self.t, c, self.k

    def derivative(self, nu=1):
        return self.construct_fast(*splder(self._padded(), nu),
                                   extrapolate=self.extrapolate, axis=self.axis)

    def antiderivative(self, nu=1):
        ext = False if self.extrapolate == 'periodic' else self.extrapolate
        return self.construct_fast(*splantider(self._padded(), nu),
                                   extrapolate=ext, axis=self.axis)

    def integrate(self, a, b, extrapolate=None):
        if extrapolate is None:
            extrapolate = self.extrapolate
        if np.iscomplexobj(self.c):
            raise NotImplementedError("BSpline.integrate with complex coefficients")
        sign = 1
        if b < a:
            a, b = b, a
            sign = -1
        ts, te = self.t[self.k], self.t[-self.k-1]
        if not extrapolate:
            a, b = max(a, ts), min(b, te)
            if self.c.ndim == 1:
                return np.asarray(sign * splint(a, b, self.tck))
        anti = self.antiderivative()
        anti.axis = 0

        def diff(lo, hi):
            values = anti([lo, hi], extrapolate=False if extrapolate == 'periodic' else extrapolate)
            return values[1] - values[0]

        if extrapolate == 'periodic':
            period = te - ts
            count, left = divmod(b - a, period)
            total = diff(ts, te) * count if count > 0 else np.zeros(self.c.shape[1:])
            a = ts + (a - ts) % period
            b = a + left
            if b <= te:
                total = total + diff(a, b)
            else:
                total = total + diff(a, te)
                total = total + diff(ts, ts + b - te)
        else:
            total = diff(a, b)
        return np.asarray(total * sign).reshape(self.c.shape[1:])


def splder(tck, n=1):
    if isinstance(tck, BSpline):
        return tck.derivative(n)
    if n < 0:
        return splantider(tck, -n)
    t, c, k = tck
    if n > k:
        raise ValueError(f"Order of derivative (n = {n!r}) must be <= order of spline (k = {k!r})")
    sh = (slice(None),) + (None,) * len(c.shape[1:])
    for j in range(n):
        dt = (t[k+1:-1] - t[1:-k-1])[sh]
        hi, lo = c[1:-1-k], c[:-2-k]
        with np.errstate(invalid='ignore', divide='ignore'):
            step = (hi - lo) * k
            c = step / dt
        # SciPy raises on NumPy's divide and invalid flags, which a NaN
        # operand does not set.
        if np.any((dt == 0) & ~np.isnan(step)) or np.any(np.isnan(step) & ~np.isnan(hi) & ~np.isnan(lo)):
            raise ValueError("The spline has internal repeated knots "
                             f"and is not differentiable {n} times")
        c = np.concatenate((c, np.zeros((k,) + c.shape[1:])))
        t, k = t[1:-1], k - 1
    return t, c, k


def splantider(tck, n=1):
    if isinstance(tck, BSpline):
        return tck.antiderivative(n)
    if n < 0:
        return splder(tck, -n)
    t, c, k = tck
    sh = (slice(None),) + (None,) * len(c.shape[1:])
    for j in range(n):
        dt = (t[k+1:] - t[:-k-1])[sh]
        c = np.cumsum(c[:-k-1] * dt, axis=0) / (k + 1)
        c = np.concatenate((np.zeros((1,) + c.shape[1:]), c,
                            np.repeat(c[-1:], k+2, axis=0)))
        t, k = np.concatenate((t[:1], t, t[-1:])), k + 1
    return t, c, k


def _c_int(v):
    # PyArg_ParseTuple's "i"
    v = operator.index(v)
    if not -2**31 <= v < 2**31:
        if -2**63 <= v < 2**63:
            raise OverflowError("signed integer is %s" % ("greater than maximum" if v > 0 else "less than minimum"))
        raise OverflowError("Python int too large to convert to C long")
    return v


def _c_double(v):
    # and its "d"
    if not (hasattr(type(v), '__float__') or hasattr(type(v), '__index__')):
        name = type(v).__name__
        raise TypeError("must be real number, not %s" % ('numpy.' + name if isinstance(v, np.generic) else name))
    return float(v)


def _c_vector(v):
    # PyArray_ContiguousFromObject(v, NPY_FLOAT64, 1, 1): an array is cast
    # by the safe rule, a list's items are converted one by one.
    if isinstance(v, (np.ndarray, np.generic)):
        v = np.asarray(v)
        if v.dtype.kind not in 'biuf':
            raise TypeError("Cannot cast array data from %r to dtype('float64') according to the rule 'safe'" % v.dtype)
    v = np.asarray(v, dtype=float)
    if v.ndim == 1:
        v = np.ascontiguousarray(v)  # (a copy of a strided array: splprep returns u)
    else:
        raise ValueError("object %s for desired array" % ("too deep" if v.ndim else "of too small depth"))
    return v


def _parametric(c):
    try:
        c[0][0]
    except Exception:
        return False
    return True


def _knots_and_coefficients(t, c, k, message):
    t, c = _c_vector(t), _c_vector(c)
    if len(c) < len(t) - k - 1:
        raise ValueError(message)
    if k < 0 or len(t) < 2*k + 2:
        # FITPACK reads outside its arrays here.
        raise ValueError("Invalid input data")
    return t, c


def splev(x, tck, der=0, ext=0):
    if isinstance(tck, BSpline):
        if tck.c.ndim > 1:
            raise ValueError("Calling splev() with BSpline objects with c.ndim > 1 is "
                             "not allowed. Use BSpline.__call__(x) instead.")
        if ext != 0:
            raise ValueError(f"Extrapolation mode {ext} is not supported by BSpline.")
        return tck(x, der, extrapolate=True)
    t, c, k = tck
    if _parametric(c):
        return [splev(x, (t, col, k), der, ext) for col in c]
    if not 0 <= der <= k:
        raise ValueError(f"0<=der={der}<=k={k} must hold")
    if ext not in (0, 1, 2, 3):
        raise ValueError(f"ext = {ext} not in (0, 1, 2, 3) ")
    x = np.asarray(x)
    shape = x.shape
    k, der, ext = _c_int(k), _c_int(der), _c_int(ext)
    t, c = _c_vector(t), _c_vector(c)
    x = _c_vector(x.ravel())
    t, c = _knots_and_coefficients(t, c, k, "c array is too small")
    if not x.size:
        raise ValueError("Invalid input data")
    a, b = t[k], t[-k-1]
    out = (x < a) | (x > b)
    if ext == 2 and np.any(out):
        raise ValueError("Found x value not in the domain")
    if ext == 3 and not der:
        x = np.where(x < a, a, np.where(x > b, b, x))
    # dfitpack.c splder skips a zero denominator, unlike splder(tck).
    c = c[:len(t)-k-1]
    for j in range(der):
        dt = t[k+1:-1] - t[1:-k-1]
        c = np.where(dt > 0, k * np.diff(c) / np.where(dt > 0, dt, 1.), c[:-1])
        t, k = t[1:-1], k - 1
    # A NaN stops in the last interval, whose constant a degree 0 returns.
    y = _evaluate(t, c, k, x, 0, True, k > 0)
    return (np.where(out, 0., y) if ext == 1 else y).reshape(shape)


def _divide(a, b):
    # C's division
    if b:
        return a / b
    return math.nan if a != a or not a else math.copysign(math.inf, a) * math.copysign(1., b)


def _fpintb(t, k, a, b):
    # Gaffney's indefinite integrals of the basis, scaled only after
    # differencing and adding the intervening complete intervals.
    n = len(t) - k - 1
    w = [0.] * n
    if a == b:
        return w
    flip = a > b
    if flip:
        a, b = b, a
    if a < t[k]:
        a = t[k]
    if b > t[n]:
        b = t[n]
    if a > b:
        return w
    l = k + 1
    ends = []
    for arg in (a, b):
        while not (arg < t[l] or l == n):
            l += 1
        total = [0.] * (k + 1)
        total[0] = _divide(arg - t[l-1], t[l] - t[l-1])
        h = [1.] + [0.] * k
        for j in range(1, k + 1):
            old = h[:j]
            h[0] = 0.
            for i in range(1, j + 1):
                hi, lo = t[l+i-1], t[l+i-j-1]
                f = _divide(old[i-1], hi - lo)
                h[i-1] += f * (hi - arg)
                h[i] = f * (arg - lo)
            for i in range(j + 1):
                hi, lo = t[l+i], t[l+i-j-1]
                total[i] += _divide(h[i] * (arg - lo), hi - lo)
        ends.append((l - k - 1, total))
    (first, lower), (last, upper) = ends
    for i, v in enumerate(lower, first):
        w[i] = -v
    for i, v in enumerate(upper, last):
        w[i] += v
    for i in range(first, last):
        w[i] += 1.
    f = 1. / (k + 1)
    w = [v * (t[i+k+1] - t[i]) * f for i, v in enumerate(w)]
    return [-v for v in w] if flip else w


def splint(a, b, tck, full_output=0):
    if isinstance(tck, BSpline):
        if tck.c.ndim > 1:
            raise ValueError("Calling splint() with BSpline objects with c.ndim > 1 is "
                             "not allowed. Use BSpline.integrate() instead.")
        return tck.integrate(a, b, extrapolate=False)
    t, c, k = tck
    if _parametric(c):
        return [splint(a, b, (t, col, k)) for col in c]
    k, a, b = _c_int(k), _c_double(a), _c_double(b)
    t, c = _knots_and_coefficients(t, c, k, "The length of c must be >=n-k-1")
    total = 0.
    for u, v in zip(c.tolist(), _fpintb(t.tolist(), k, a, b)):
        total += u * v
    return (total, None) if full_output else total


def _knots(x, k, left, right):
    # _not_a_knot: odd degrees use data sites, even degrees midpoints.
    sites = x if k % 2 else (x[1:] + x[:-1]) / 2
    trim = (k + 1) // 2
    return np.concatenate((np.full(k+1, float(left)), sites[trim:-trim],
                           np.full(k+1, float(right))))


def _boundary(spec, shape, k, point):
    if isinstance(spec, str):
        if spec not in ('clamped', 'natural'):
            raise ValueError(f"Unknown boundary condition : {spec}")
        spec = [(1 if spec == 'clamped' else 2, np.zeros(shape))]
    if spec is None:
        return np.empty(0), np.empty(0)
    try:
        orders, values = zip(*spec)
    except TypeError as e:
        raise ValueError("Derivatives, `bc_type`, should be specified as a pair of "
                         "iterables of pairs of (order, value).") from e
    orders, values = np.atleast_1d(orders), np.atleast_1d(values)
    if not all(0 <= order <= k for order in orders):
        raise ValueError(f"Bad boundary conditions at {point}.")
    return orders, values


def _collocation(t, k, x, y, left, right, check_finite):
    # SciPy uses gbsv on the collocation band. Keep the active part of
    # each row aligned at column zero as we eliminate. A pivot can widen
    # the original upper band of k columns to 2*k.
    n = len(t) - k - 1
    if x[0] < t[k] or x[-1] > t[n]:
        raise np.linalg.LinAlgError("Colocation matrix is singular.")
    if not np.isfinite(x).all():
        # (with check_finite=False) every pivot of the elimination is NaN.
        return np.full((n,) + y.shape[1:], np.nan)
    for orders, _ in (left, right):
        if len(orders) and not np.issubdtype(orders.dtype, np.integer):
            raise TypeError("'numpy.%s' object cannot be interpreted as an integer" % orders.dtype.name)
    # The right side is a matrix, as SciPy's, whatever the shape of y.
    rhs = np.empty((n, math.prod(y.shape[1:])), dtype=y.dtype)
    rhs[len(left[0]):n-len(right[0])] = y.reshape((len(x), -1))
    for rows_, (orders, values) in [(slice(0, len(left[0])), left), (slice(n-len(right[0]), n), right)]:
        if len(orders):
            if values.size % rhs.shape[1]:
                raise ValueError(f"cannot reshape array of size {values.size} into shape ({rhs.shape[1]})")
            rhs[rows_] = values.reshape((-1, rhs.shape[1]))
    if n >= 40:
        # (a compiled kernel solves the same equations; without it, below)
        c = None
        try:
            from _packs.interpolate_bspline import interpolate
            c = interpolate(t, k, x, left[0], right[0], rhs)
        except (ImportError, MemoryError, RuntimeError):
            pass
        if c is not None:
            return c.reshape((n,) + y.shape[1:])
    rows = np.zeros((n, 2*k+1))
    offsets, h = _basis(t, k, x)
    for i, offset in enumerate(offsets.tolist()):
        row = i + len(left[0])
        start = offset - max(0, row-k)
        if start < 0 or start > k:
            raise np.linalg.LinAlgError("Colocation matrix is singular.")
        rows[row, start:start+k+1] = h[:, i]
    for start, point, orders in [(0, x[:1], left[0]), (n-len(right[0]), x[-1:], right[0])]:
        for row, order in enumerate(orders, start):
            offset, h = _basis(t, k, point, int(order))
            j = int(offset[0]) - max(0, row-k)
            rows[row, j:j+k+1] = h[:, 0]
    if check_finite and not (np.isfinite(rows).all() and np.isfinite(rhs).all()):
        raise ValueError("array must not contain infs or NaNs")
    # A row of derivatives is as large as a power of the knots' distance.  Far
    # from 1 (times in seconds) the pivots would come from the wrong rows, as
    # they do in SciPy, and the spline be wrong: then each row is brought to
    # about 1 by a power of 2.  Else the operations are SciPy's.
    size = np.abs(rows).max(axis=1).tolist()
    if any(v and not 2.**-10 < v < 2.**10 for v in size):
        scale = np.array([math.ldexp(1., min(1000, -math.frexp(v)[1])) for v in size])
        rows *= scale[:, None]
        rhs *= scale[:, None]
    for i in range(n):
        end = min(n, i+k+1)
        p = i + int(np.argmax(np.abs(rows[i:end, 0])))
        if p != i:
            rows[i], rows[p] = rows[p].copy(), rows[i].copy()
            rhs[i], rhs[p] = np.array(rhs[p]), np.array(rhs[i])
        if rows[i, 0] == 0:
            raise np.linalg.LinAlgError("Colocation matrix is singular.")
        for j in range(i+1, end):
            f = rows[j, 0] * (1. / rows[i, 0])
            rows[j, :-1] = rows[j, 1:] - f * rows[i, 1:]
            rows[j, -1] = 0.
            rhs[j] = rhs[j] - f * rhs[i]
    for i in range(n-1, -1, -1):
        rhs[i] = rhs[i] / rows[i, 0]
        for j in range(max(0, i-2*k), i):
            rhs[j] = rhs[j] - rows[j, i-j] * rhs[i]
    return rhs.reshape((n,) + y.shape[1:])


# From this many points on the compiled loops of engine/algo-interpolate-scipy-splines pay for their loading.
_MANY = 100


def _by_kernel(least, name, x, *rest):
    """What the kernel gives, or None where the loops here are to do it: for few points, without a connection, if it refuses."""
    if len(x) < least:
        return None
    try:
        from _packs import interpolate_scipy_splines as kernels
        return getattr(kernels, name)(x, *rest)
    except (ImportError, MemoryError, RuntimeError):
        return None


def make_interp_spline(x, y, k=3, t=None, bc_type=None, axis=0, check_finite=True):
    if bc_type in (None, 'not-a-knot', 'periodic'):
        dl = dr = None
    elif isinstance(bc_type, str):
        dl = dr = bc_type
    else:
        try:
            dl, dr = bc_type
        except TypeError as e:
            raise ValueError(f"Unknown boundary condition: {bc_type}") from e
    x, y = _real(x, check_finite), _array(y, check_finite)
    axis = np._normalize_axis_index(axis, y.ndim)
    y = np.moveaxis(y, axis, 0)
    if bc_type == 'periodic' and not np.allclose(y[0], y[-1], atol=1e-15):
        raise ValueError("First and last points does not match while periodic case expected")
    if x.size != y.shape[0]:
        raise ValueError(f'Shapes of x {x.shape} and y {y.shape} are incompatible')
    if np.any(x[1:] == x[:-1]):
        raise ValueError("Expect x to not have duplicates")
    if x.ndim != 1 or np.any(x[1:] < x[:-1]):
        raise ValueError("Expect x to be a 1D strictly increasing sequence.")
    k = operator.index(k)
    if k == 0:
        if t is not None or dl is not None or dr is not None:
            raise ValueError("Too much info for k=0: t and bc_type can only be None.")
        return BSpline.construct_fast(np.concatenate((x, [x[-1]])), np.ascontiguousarray(y), k, axis=axis)
    if k == 1 and t is None:
        if dl is not None or dr is not None:
            raise ValueError("Too much info for k=1: bc_type can only be None.")
        t = np.concatenate(([x[0]], x, [x[-1]]))
        return BSpline.construct_fast(t, np.ascontiguousarray(y), k, axis=axis)
    if k < 0:
        raise ValueError("Expect non-negative k.")
    if bc_type == 'periodic':
        if t is not None:
            raise NotImplementedError("For periodic case t is constructed automatically and can not be passed manually")
        from _packs import interpolate_scipy_splines as kernels
        return kernels.periodic(x, y, k, axis)
    if t is None:
        if dl is None and dr is None:
            t = _knots(x, k, x[0], x[-1])
        else:
            t = np.concatenate((np.full(k, x[0]), x, np.full(k, x[-1])))
    t = _real(t, check_finite)
    if t.ndim != 1 or np.any(t[1:] < t[:-1]):
        raise ValueError("Expect t to be a 1-D sorted array_like.")
    if t.size < x.size + k + 1:
        raise ValueError(f"Got {t.size} knots, need at least {x.size + k + 1}.")
    if x[0] < t[k] or x[-1] > t[-k]:
        raise ValueError(f'Out of bounds w/ x = {x}.')
    left = _boundary(dl, y.shape[1:], k, x[0])
    right = _boundary(dr, y.shape[1:], k, x[-1])
    n = t.size - k - 1
    if n - len(x) != len(left[0]) + len(right[0]):
        raise ValueError("The number of derivatives at boundaries does not "
                         f"match: expected {n-len(x)}, got {len(left[0])}+{len(right[0])}")
    if y.size:
        c = _by_kernel(0 if np.iscomplexobj(y) else _MANY, "interpolate", x, y, t, k, left, right)
        if c is None:
            if np.iscomplexobj(y):
                raise NotImplementedError("make_interp_spline with complex band solve")
            c = _collocation(t, k, x, y, left, right, check_finite)
    else:
        c = np.zeros((n,) + y.shape[1:])
    return BSpline.construct_fast(t, c, k, axis=axis)


def _back(R, rhs, n):
    # fpback, subtracting one product at a time in increasing column order.
    c = np.empty_like(rhs[:n])
    for i in range(n-1, -1, -1):
        s = rhs[i]
        for j in range(1, min(R.shape[1], n-i)):
            s = s - R[i, j] * c[i+j]
        c[i] = s / R[i, 0]
    return c


def _givens(f, g):
    # dlartg, as called by __fitpack.cc's qr_reduce
    if g == 0:
        return 1., 0., f
    if f == 0:
        return 0., math.copysign(1., g), abs(g)
    scale = 1.
    safe_min = 2.**-1022
    safe_max = 1./safe_min
    if min(abs(f), abs(g)) <= math.sqrt(safe_min) or max(abs(f), abs(g)) >= math.sqrt(safe_max/2):
        scale = min(safe_max, max(safe_min, abs(f), abs(g)))
        f, g = f / scale, g / scale
    d = math.sqrt(f*f + g*g)
    r = math.copysign(d, f)
    return abs(f)/d, g/r, r*scale


def make_lsq_spline(x, y, t, k=3, w=None, axis=0, check_finite=True, *, method="qr"):
    x, y = _real(x, check_finite), _array(y, check_finite)
    t = _real(t, check_finite)
    w = np.ones_like(x) if w is None else _real(w, check_finite)
    k = operator.index(k)
    axis = np._normalize_axis_index(axis, y.ndim)
    y = np.moveaxis(y, axis, 0)
    if x.ndim != 1:
        raise ValueError("Expect x to be a 1-D sequence.")
    if len(x) < k + 1:
        raise ValueError("Need more x points.")
    if k < 0:
        raise ValueError("Expect non-negative k.")
    if t.ndim != 1 or np.any(t[1:] < t[:-1]):
        raise ValueError("Expect t to be a 1D strictly increasing sequence.")
    if x.size != y.shape[0]:
        raise ValueError(f'Shapes of x {x.shape} and y {y.shape} are incompatible')
    if k > 0 and np.any((x < t[k]) | (x > t[-k])):
        raise ValueError(f'Out of bounds w/ x = {x}.')
    if x.size != w.size:
        raise ValueError(f'Shapes of x {x.shape} and w {w.shape} are incompatible')
    if method == "norm-eq":
        if np.any(x[1:] <= x[:-1]):
            raise ValueError("Expect x to be a 1D strictly increasing sequence.")
        if w.ndim != 1 or w.dtype.kind == "c" or x.dtype.kind == "c" or t.dtype.kind == "c":
            raise ValueError("Expected a 1-dim C contiguous array  of dtype = 12\n")
        if not y.size:
            raise ValueError("cannot reshape array of size 0 into shape (0)")
        from _packs.interpolate_bspline import least_squares
        c = least_squares(x, y.reshape((len(x), -1)), t, k, w)
        return BSpline.construct_fast(t, c.reshape((len(t)-k-1,) + y.shape[1:]), k, axis=axis)
    if method != "qr":
        raise ValueError(f"Unknown method ={method!r}.")
    if np.any(x[1:] < x[:-1]):
        raise ValueError("Expect x to be a 1D non-decreasing sequence.")
    if w.ndim != 1:
        raise ValueError("Expected a 1-dim C contiguous array  of dtype = 12\n")
    n = len(t) - k - 1
    if k >= 0 and len(x) < n:
        raise ValueError("nc = %d > m = %d" % (n, len(x)))
    if n < k+1:
        raise NotImplementedError("make_lsq_spline: underdetermined or invalid design matrix")
    if not y.size:
        raise ValueError("cannot reshape array of size 0 into shape (0)")
    outside = ~((x >= t[k]) & (x <= t[n]))
    if outside.any():
        raise RuntimeError("find_interval: out of bounds with x = %f" % x[outside][0])
    c = _by_kernel(_MANY, "least_squares", x, y, t, k, w)
    if c is not None:
        return BSpline.construct_fast(t, c, k, axis=axis)
    offset, h = _basis(t, k, x)
    R = h.T * w[:, None]
    # A complex y is two real columns.
    rhs = y.reshape((len(x), -1))
    if np.iscomplexobj(y):
        rhs = np.concatenate((rhs.real, rhs.imag), axis=1)
    rhs = rhs * w[:, None]
    for i in range(1, len(x)):
        for j in range(int(offset[i]), min(i, n)):
            c, s, r = _givens(float(R[j, 0]), float(R[i, 0]))
            R[j, 0] = r
            a, b = R[j, 1:].copy(), R[i, 1:].copy()
            R[j, 1:] = c*a + s*b
            R[i, :-1] = -s*a + c*b
            R[i, -1] = 0.
            a, b = rhs[j].copy(), rhs[i].copy()
            rhs[j] = c*a + s*b
            rhs[i] = -s*a + c*b
    c = _back(R, rhs, n)
    if np.iscomplexobj(y):
        half = c.shape[1] // 2
        re, im = c[:, :half], c[:, half:]
        c = np.empty(re.shape, dtype=complex)
        c.real, c.imag = re, im
    c = c.reshape((n,) + y.shape[1:])
    return BSpline.construct_fast(t, c, k, axis=axis)
