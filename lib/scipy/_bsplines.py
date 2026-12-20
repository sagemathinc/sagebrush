"""B-splines from SciPy 1.18.1, scipy/interpolate/_bsplines.py,
_fitpack_impl.py and src/__fitpack.cc (BSD 3-Clause, see NOTICE.md).
"""
import math
import operator
import numpy as np


def _array(x, check=True):
    x = np.ascontiguousarray(x)
    x = x.astype(np.complex128 if np.iscomplexobj(x) else np.float64, copy=False)
    if check and not np.isfinite(x).all():
        raise ValueError("Array must not contain infs or nans.")
    return x


def _basis(t, k, x, nu=0, integral=False):
    """_deBoor_D for all points in parallel. Return the first active
    coefficient index and the k+1 weights. For fpintb, accumulate the
    integrals of the basis functions during the same recurrence."""
    n = len(t) - k - 1
    ell = (np.searchsorted(t, x, side='right') - 1).clip(k, n - 1)
    h = np.zeros((k + 1, len(x)))
    if nu > k:
        return ell - k, h
    h[0] = 1.
    if integral:
        acc = np.zeros_like(h)
        acc[0] = (x - t[ell]) / (t[ell + 1] - t[ell])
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
        if integral:
            for i in range(j + 1):
                a = t[ell + i - j]
                acc[i] = acc[i] + h[i] * (x - a) / (t[ell + i + 1] - a)
    return ell - k, acc if integral else h


def _evaluate(t, c, k, x, nu, extrapolate):
    if nu > k + 1:
        return np.zeros((len(x),) + c.shape[1:], dtype=c.dtype)
    n = len(t) - k - 1
    if extrapolate == 'periodic':
        x = t[k] + (x - t[k]) % (t[n] - t[k])
        extrapolate = False
    valid = x == x if extrapolate else (x >= t[k]) & (x <= t[n])
    idx, h = _basis(t, k, x, nu)
    out = np.zeros((len(x),) + c.shape[1:], dtype=c.dtype)
    for j in range(k + 1):
        out = out + c[idx + j] * h[j].reshape((len(x),) + (1,) * (c.ndim - 1))
    if not valid.all():
        out[~valid] = complex(np.nan, np.nan) if np.iscomplexobj(c) else np.nan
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
            (min(x) < t[k]) or (max(x) > t[t.shape[0] - k - 1])
        ):
            # Checks from `find_interval` function
            raise ValueError(f'Out of bounds w/ x = {x}.')
        raise NotImplementedError("BSpline.design_matrix requires scipy.sparse.csr_array")

    @property
    def tck(self):
        return self.t, self.c, self.k

    def __call__(self, x, nu=0, extrapolate=None):
        nu = operator.index(nu)
        if nu < 0:
            raise NotImplementedError(f"Cannot do derivative order nu= {nu}")
        if extrapolate is None:
            extrapolate = self.extrapolate
        x = np.asarray(x, dtype=float)
        out = _evaluate(self.t, self.c, self.k, x.ravel(), nu, extrapolate)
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
    for j in range(n):
        dt = t[k+1:-1] - t[1:-k-1]
        if np.any(dt == 0):
            raise ValueError("The spline has internal repeated knots "
                             f"and is not differentiable {n} times")
        dt = dt.reshape((-1,) + (1,) * (c.ndim - 1))
        c = (c[1:-1-k] - c[:-2-k]) * k / dt
        c = np.concatenate((c, np.zeros((k,) + c.shape[1:])))
        t, k = t[1:-1], k - 1
    return t, c, k


def splantider(tck, n=1):
    if isinstance(tck, BSpline):
        return tck.antiderivative(n)
    if n < 0:
        return splder(tck, -n)
    t, c, k = tck
    for j in range(n):
        dt = (t[k+1:] - t[:-k-1]).reshape((-1,) + (1,) * (c.ndim - 1))
        c = np.cumsum(c[:-k-1] * dt, axis=0) / (k + 1)
        c = np.concatenate((np.zeros((1,) + c.shape[1:]), c,
                            np.repeat(c[-1:], k+2, axis=0)))
        t, k = np.concatenate((t[:1], t, t[-1:])), k + 1
    return t, c, k


def _unpack(tck):
    t, c, k = tck
    t, c = np.asarray(t, dtype=float), np.asarray(c)
    if np.iscomplexobj(c):
        raise NotImplementedError("FITPACK with complex coefficients")
    if k < 0 or t.ndim != 1 or len(t) < 2*k+2 or c.shape[-1] < len(t)-k-1:
        raise ValueError("Invalid input data")
    return t, c.astype(float, copy=False), k


def splev(x, tck, der=0, ext=0):
    if isinstance(tck, BSpline):
        if tck.c.ndim > 1:
            raise ValueError("Calling splev() with BSpline objects with c.ndim > 1 is "
                             "not allowed. Use BSpline.__call__(x) instead.")
        if ext != 0:
            raise ValueError(f"Extrapolation mode {ext} is not supported by BSpline.")
        return tck(x, der, extrapolate=True)
    t, c, k = _unpack(tck)
    if c.ndim > 1:
        return [splev(x, (t, col, k), der, ext) for col in c]
    if not 0 <= der <= k:
        raise ValueError(f"0<=der={der}<=k={k} must hold")
    if ext not in (0, 1, 2, 3):
        raise ValueError(f"ext = {ext} not in (0, 1, 2, 3) ")
    x = np.asarray(x, dtype=float)
    if not x.size:
        raise ValueError("Invalid input data")
    a, b = t[k], t[-k-1]
    out = (x < a) | (x > b)
    if ext == 2 and np.any(out):
        raise ValueError("Found x value not in the domain")
    if ext == 3 and not der:
        x = x.clip(a, b)
    # dfitpack.c splder skips a zero denominator, unlike splder(tck).
    c = c[:len(t)-k-1]
    for j in range(der):
        dt = t[k+1:-1] - t[1:-k-1]
        c = np.where(dt > 0, k * np.diff(c) / np.where(dt > 0, dt, 1.), c[:-1])
        t, k = t[1:-1], k - 1
    y = _evaluate(t, c, k, x.ravel(), 0, True).reshape(x.shape)
    return np.where(out, 0., y) if ext == 1 else y


def splint(a, b, tck, full_output=0):
    if isinstance(tck, BSpline):
        if tck.c.ndim > 1:
            raise ValueError("Calling splint() with BSpline objects with c.ndim > 1 is "
                             "not allowed. Use BSpline.integrate() instead.")
        return tck.integrate(a, b, extrapolate=False)
    t, c, k = _unpack(tck)
    if c.ndim > 1:
        return [splint(a, b, (t, col, k)) for col in c]
    # dfitpack.c fpintb: Gaffney's indefinite integrals, scaled only
    # after differencing and adding the intervening complete intervals.
    sign = 1
    if a > b:
        a, b, sign = b, a, -1
    a, b = max(a, t[k]), min(b, t[-k-1])
    total = 0.
    if a < b:
        # The repeated final knot of a degree-zero spline can give 0/0.
        # FITPACK returns NaN without a NumPy warning.
        with np.errstate(invalid='ignore', divide='ignore'):
            idx, h = _basis(t, k, np.array([a, b]), integral=True)
        i, j = int(idx[0]), int(idx[1])
        w = np.zeros(len(t) - k - 1)
        w[i:i+k+1] = -h[:, 0]
        w[j:j+k+1] = w[j:j+k+1] + h[:, 1]
        w[i:j] = w[i:j] + 1.
        w = w * (t[k+1:] - t[:-k-1]) * (1. / (k+1)) * sign
        for term in (c[:len(w)] * w).tolist():
            total += term
    return (total, None) if full_output else total


def _knots(x, k, left, right):
    # _not_a_knot: odd degrees use data sites, even degrees midpoints.
    sites = x if k % 2 else (x[1:] + x[:-1]) / 2
    trim = (k + 1) // 2
    return np.concatenate((np.full(k+1, float(left)), sites[trim:-trim],
                           np.full(k+1, float(right))))


def _boundary(spec, shape, k, point):
    if spec is None:
        return []
    if isinstance(spec, str):
        if spec not in ('clamped', 'natural'):
            raise ValueError(f"Unknown boundary condition : {spec}")
        spec = [(1 if spec == 'clamped' else 2, np.zeros(shape))]
    try:
        orders, values = zip(*spec)
    except TypeError as e:
        raise ValueError("Derivatives, `bc_type`, should be specified as a pair of "
                         "iterables of pairs of (order, value).") from e
    if not all(0 <= order <= k for order in orders):
        raise ValueError(f"Bad boundary conditions at {point}.")
    return list(zip(orders, values))


def _collocation(t, k, x, y, left, right, check_finite):
    # SciPy uses gbsv on the collocation band. Keep the active part of
    # each row aligned at column zero as we eliminate. A pivot can widen
    # the original upper band of k columns to 2*k.
    n = len(t) - k - 1
    rows = np.zeros((n, 2*k+1))
    rhs = np.empty((n,) + y.shape[1:], dtype=y.dtype)
    rhs[len(left):n-len(right)] = y
    offsets, h = _basis(t, k, x)
    for i, offset in enumerate(offsets.tolist()):
        row = i + len(left)
        start = offset - max(0, row-k)
        if start < 0 or start > k:
            raise np.linalg.LinAlgError("Colocation matrix is singular.")
        rows[row, start:start+k+1] = h[:, i]
    for start, point, bc in [(0, x[:1], left), (n-len(right), x[-1:], right)]:
        for row, (order, value) in enumerate(bc, start):
            offset, h = _basis(t, k, point, order)
            j = int(offset[0]) - max(0, row-k)
            rows[row, j:j+k+1] = h[:, 0]
            rhs[row] = value
    if check_finite and not (np.isfinite(rows).all() and np.isfinite(rhs).all()):
        raise ValueError("array must not contain infs or NaNs")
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
    return rhs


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
    x, y = _array(x, check_finite), _array(y, check_finite)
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
        return BSpline.construct_fast(np.concatenate((x, x[-1:])), np.ascontiguousarray(y), k, axis=axis)
    if k == 1 and t is None:
        if dl is not None or dr is not None:
            raise ValueError("Too much info for k=1: bc_type can only be None.")
        t = np.concatenate((x[:1], x, x[-1:]))
        return BSpline.construct_fast(t, np.ascontiguousarray(y), k, axis=axis)
    if k < 0:
        raise ValueError("Expect non-negative k.")
    if bc_type == 'periodic':
        raise NotImplementedError("make_interp_spline(bc_type='periodic') requires solve_banded")
    if np.iscomplexobj(y):
        raise NotImplementedError("make_interp_spline with complex band solve")
    if t is None:
        if dl is None and dr is None:
            t = _knots(x, k, x[0], x[-1])
        else:
            t = np.concatenate((np.full(k, x[0]), x, np.full(k, x[-1])))
    t = _array(t, check_finite)
    if t.ndim != 1 or np.any(t[1:] < t[:-1]):
        raise ValueError("Expect t to be a 1-D sorted array_like.")
    if t.size < x.size + k + 1:
        raise ValueError(f"Got {t.size} knots, need at least {x.size + k + 1}.")
    if x[0] < t[k] or x[-1] > t[-k]:
        raise ValueError(f'Out of bounds w/ x = {x}.')
    left = _boundary(dl, y.shape[1:], k, x[0])
    right = _boundary(dr, y.shape[1:], k, x[-1])
    n = t.size - k - 1
    if n - len(x) != len(left) + len(right):
        raise ValueError("The number of derivatives at boundaries does not "
                         f"match: expected {n-len(x)}, got {len(left)}+{len(right)}")
    if y.size:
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
    x, y, t = (_array(v, check_finite) for v in (x, y, t))
    w = np.ones_like(x) if w is None else _array(w, check_finite)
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
        raise NotImplementedError("make_lsq_spline(method='norm-eq') requires cholesky_banded")
    if method != "qr":
        raise ValueError(f"Unknown method ={method!r}.")
    if np.any(x[1:] < x[:-1]):
        raise ValueError("Expect x to be a 1D non-decreasing sequence.")
    n = len(t) - k - 1
    if n < k+1 or n > len(x) or w.ndim != 1:
        raise NotImplementedError("make_lsq_spline: underdetermined or invalid design matrix")
    offset, h = _basis(t, k, x)
    R = h.T * w[:, None]
    rhs = y.reshape((len(x), -1)) * w[:, None]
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
    c = _back(R, rhs, n).reshape((n,) + y.shape[1:])
    return BSpline.construct_fast(t, c, k, axis=axis)
