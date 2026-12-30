"""scipy.interpolate's BarycentricInterpolator and KroghInterpolator for Sagebrush, over the kernels of
engine/algo-chebyshev-barycentric.

Arguments, checks, messages and shapes are those of SciPy 1.18.1's scipy/interpolate/_polyint.py (BSD 3-Clause, see
NOTICE.md); the numbers come from weights that neither overflow nor depend on the nodes' order and, where the usual formula
loses digits, from double-double arithmetic; high derivatives, where even that can lose them all, from Newton's form (SciPy's
way) if its error bound is smaller.  So results are nearer to the polynomial through the data than SciPy's, and
its random permutation of the nodes isn't needed.  On purpose otherwise:
- complex nodes and points are taken by KroghInterpolator with real data too, and in derivatives;
- derivatives of the order of the number of data and above are exactly 0;
- after add_xi to an even number of nodes SciPy 1.18.1 has weights of the wrong sign, and so wrong values: here they are right;
  it refuses a node that is there already, and weights that the caller gave;
- KroghInterpolator refuses nodes that aren't finite, and gives NaN at infinity.
"""

import warnings
from operator import index

import numpy as np
import _algos


def _weights(x, multiplicities, first, equal):
    """what the kernel keeps for distinct nodes, those of `first` among them known; `equal`: the message if they aren't distinct"""
    z = x.dtype.kind == "c"
    rows, most = (len(x), 1) if multiplicities is None else (int(multiplicities.sum()), int(multiplicities.max()))
    # (arrays and numbers: WEIGHTS in engine/algos-chebyshev/src/barycentric.rs)
    got = _algos.call("chebyshev", "barycentric-weights", (_floats(x), multiplicities, first), (z, len(x), rows, most))
    if type(got) is int:
        raise ValueError(equal if got == -10 else _ERRORS.get(got, "the kernel refused the nodes"))
    return got[0]


_ERRORS = {-11: "the nodes, values and points must be finite", -12: "too many nodes for the address space"}


def _floats(a):
    """the numbers of an array in a row, C-contiguous; a complex one is two"""
    if a.dtype.kind == "c":
        a = np.stack((a.real, a.imag), axis=-1)
    return np.ascontiguousarray(a).reshape(-1)


def _numbers(a):
    """an array as float64 or complex128"""
    a = np.asarray(a)
    if a.dtype.kind == "O":
        # (astype makes NaN of None: a TypeError)
        a = np.array([v + 0.0 for v in a.reshape(-1).tolist()]).reshape(a.shape)
    return a.astype(np.complex128 if a.dtype.kind == "c" else np.float64)


def _run(x, multiplicities, saved, y, at, first, last):
    """derivatives first to last of the polynomials through finite data y, (rows, columns), at finite points:
    (order, point, column)"""
    given, points = y, at
    z = x.dtype.kind == "c" or at.dtype.kind == "c"
    kind = np.complex128 if z or y.dtype.kind == "c" else np.float64
    if z:
        nodes, y, at = x.astype(kind), y.astype(kind), at.astype(kind)
        columns = y.shape[1]
    else:
        # (complex data of real nodes at real points: twice as many real ones)
        nodes, columns = x, y.shape[1] * (2 if kind is np.complex128 else 1)
    most = 1 if multiplicities is None else int(multiplicities.max())
    got = _algos.call("chebyshev", "barycentric", (_floats(nodes), multiplicities, saved, _floats(y), _floats(at)),
                      (z, x.dtype.kind != "c", len(x), len(y), most, columns, len(at), first, last))
    if type(got) is int:
        raise ValueError(_ERRORS.get(got, "the kernel refused the problem"))
    r, bounds = (a.transpose(1, 0, 2) if a.size else None for a in got)
    if kind is not np.float64:
        out = np.empty(r.shape[:2] + (r.shape[2] // 2,), dtype=kind)
        out.real, out.imag = r[:, :, 0::2], r[:, :, 1::2]
        r = out
        if bounds is not None and not z:
            bounds = bounds[:, :, 0::2] + bounds[:, :, 1::2]
    if bounds is not None:
        _improve(r, bounds, x if multiplicities is None else np.repeat(x, multiplicities), given, points, first, last)
    return r


def _power(a):
    """a power of 2 near each of the positive numbers a"""
    return 2.0 ** np.clip(np.floor(np.log2(a)), -1000, 1000)


def _improve(r, bounds, x, y, at, first, last):
    """Where many digits are lost, take the derivative of Newton's form instead, if its error bound is smaller.

    The coefficients are divided differences, as in SciPy's KroghInterpolator; a node given s times in a row has s - 1
    derivatives in y.  Beside each number goes a magnitude, found by the same steps with absolute values and + for each -.
    No term goes through more than 6 n + 2 last + 6 operations, so the error is at most so many units of 2^-53 of the magnitude
    (4 times as many for complex numbers).  Nodes and data are scaled by powers of 2, exactly, to a size near 1, and
    1e-280 in each magnitude stands for what is lost below the number range."""
    n, z = len(x), "c" in (r.dtype.kind, x.dtype.kind)
    poor = np.flatnonzero((~(bounds <= 2.0**-40 * np.abs(r))).any(axis=(0, 2)))
    with np.errstate(all="ignore"):
        size, unit = np.abs(y).max(axis=0), _power(np.abs(x - x[0]).max() if n > 1 else 1.0)
        size = _power(np.where(size > 0, size, 1.0))
        data, nodes = y / size, x / unit
        # the divided differences, column by column of their table; `start`: the first row of a node
        start = np.zeros(n, dtype=np.int64)
        new = np.flatnonzero(x[1:] != x[:-1]) + 1
        start[new] = new
        start = np.maximum.accumulate(start)
        column = data[start]
        large = np.abs(column) + 1e-280
        c, m, factorial = [column[0]], [large[0]], 1.0
        for k in range(1, n):
            factorial *= k / unit
            gap = nodes[k:] - nodes[:-k]
            same = gap == 0
            gap[same] = 1
            column, large = (column[1:] - column[:-1]) / gap[:, None], (large[1:] + large[:-1]) / np.abs(gap)[:, None]
            if same.any():
                rows = np.flatnonzero(same)
                column[rows] = data[start[rows] + k] / factorial
                large[rows] = np.abs(column[rows]) + 1e-280
            c.append(column[0])
            m.append(large[0])
        scale = np.cumprod(np.append(1.0, np.arange(1, last + 1) / unit))[first:, None, None] * size
        steps = (6 * n + 2 * last + 6) * (4 if z else 1) * 1.01 * 2.0**-53
        piece = max(1, 2**18 // ((last + 1) * y.shape[1]))
        for i in range(0, len(poor), piece):
            some = poor[i:i + piece]
            # Horner's rule with the first coefficients of the Taylor polynomial at each point
            t = np.zeros((last + 1, len(some), y.shape[1]), dtype=r.dtype)
            s = np.zeros(t.shape)
            for k in range(n - 1, -1, -1):
                w = (at[some] / unit - nodes[k])[:, None]
                t[1:] = t[1:] * w + t[:-1]
                t[0] = t[0] * w + c[k]
                w = np.abs(w)
                s[1:] = s[1:] * w + s[:-1]
                s[0] = s[0] * w + m[k]
            value, bound = t[first:] * scale, s[first:] * scale * steps
            old = bounds[:, some]
            better = (bound < old) & np.isfinite(value)
            r[:, some] = np.where(better, value, r[:, some])


def _spread(self, x, first, last):
    """`_run` for an interpolant, any points and data: what isn't finite gives NaN, but for a constant"""
    y, n = _numbers(self._data()), self.n
    kind = np.complex128 if "c" in (x.dtype.kind, y.dtype.kind, self._x.dtype.kind) else np.float64
    good = np.isfinite(y).all(axis=0)
    fine = np.isfinite(x)
    shape, r = (last - first + 1, len(x), self.r), None
    if n == 1 and self._constant:
        out = np.empty(shape, dtype=kind)
        out[:] = y
        return out
    if good.any() and fine.any():
        # (an index only where it is needed: a copy of the data for each call otherwise)
        r = _run(self._x, self._m, self._saved, y if good.all() else y[:, good], x if fine.all() else x[fine], first, last)
        if good.all() and fine.all():
            return r
    # (made after the kernel, which refuses a problem too large for memory)
    out = np.full(shape, np.nan, dtype=kind)
    if r is not None:
        rows = np.flatnonzero(fine)
        out[:, rows[:, None], np.flatnonzero(good)] = r
    if first == 0 and not good.all() and not self._constant:
        # (an infinite or missing value: what the formula gives, and at a node its value)
        out[0][:, ~good] = _formula(x, self.xi, self.wi, y[:, ~good])
    return out


def _formula(x, xi, wi, y):
    """The second barycentric form with weights as they are, SciPy's _evaluate: for weights the caller gives."""
    wi = np.asarray(wi)
    out = np.zeros((len(x), y.shape[1]), dtype=np.result_type(x.dtype, wi.dtype, y.dtype, np.float64))
    piece = max(1, 2**20 // max(1, len(xi)))
    with np.errstate(all="ignore"):
        for i in range(0, len(x), piece):
            c = x[i:i + piece, None] - xi
            on = c == 0
            c[on] = 1
            c = wi / c
            p = np.dot(c, y) / np.sum(c, axis=-1)[:, None]
            at, node = np.nonzero(on)
            p[at] = y[node]
            out[i:i + piece] = p
    return out


def _formula_derivative(self, x, der):
    """a derivative by the differentiation matrix, as SciPy's, for weights the caller gives"""
    if der > self.n - 1:
        return np.zeros((len(x), self.r), dtype=self.dtype)
    y = _numbers(self.yi)
    if der:
        wi = np.asarray(self.wi)
        with np.errstate(all="ignore"):
            c = self.xi[:, None] - self.xi
            np.fill_diagonal(c, 1)
            c = wi / (c * wi[:, None])
            np.fill_diagonal(c, 0)
            np.fill_diagonal(c, -c.sum(axis=1))
        for _ in range(der):
            y = c @ y
    return _formula(x, self.xi, self.wi, y)


def _given(self):
    # (SciPy's object is used with other weights by setting the attribute, or numbers in it, too)
    return self._saved is None or _changed(self)


def _changed(self):
    return self._wi is None or not np.array_equal(self.wi, self._wi, equal_nan=True)


def _ready(self):
    if self._data() is None:
        raise TypeError("the interpolator has no y values yet: supply them with set_yi")


def evaluate(self, x):
    _ready(self)
    if x.size == 0 or self.r == 0:
        return np.zeros((len(x), self.r), dtype=self.dtype)
    x = _numbers(x)
    if not self._constant and _given(self):
        return _formula(x, self.xi, self.wi, _numbers(self.yi))
    return _spread(self, x, 0, 0)[0]


def derivative(self, x, der):
    if isinstance(der, (float, np.floating)) and der == int(der):
        der = int(der)
    der = index(der)
    if der < 0:
        raise ValueError("`der` must not be negative")
    x, x_shape = self._prepare_x(x)
    _ready(self)
    if der == 0:
        y = evaluate(self, x)
    elif x.size == 0 or self.r == 0 or der >= self.n:
        y = np.zeros((len(x), self.r), dtype=self.dtype)
    elif not self._constant and _given(self):
        y = _formula_derivative(self, _numbers(x), der)
    else:
        y = _spread(self, _numbers(x), der, der)[0]
    return self._finish_y(y, x_shape)


def derivatives(self, x, der):
    x, x_shape = self._prepare_x(x)
    _ready(self)
    der = self.n if der is None else index(der)
    if der < 0:
        raise ValueError("`der` must not be negative")
    known = min(der, self.n)
    if x.size == 0 or self.r == 0 or known == 0:
        y = np.zeros((der, len(x), self.r), dtype=self.dtype)
    else:
        x = _numbers(x)
        if not self._constant and _given(self):
            y = np.stack([_formula_derivative(self, x, k) for k in range(known)])
        else:
            y = _spread(self, x, 0, known - 1)
        if der > known:
            y = np.concatenate((y, np.zeros((der - known, len(x), self.r), dtype=y.dtype)))
    y = y.reshape((der,) + x_shape + self._y_extra_shape)
    if self._y_axis != 0 and x_shape != ():
        nx, ny, axis = len(x_shape), len(self._y_extra_shape), self._y_axis
        y = y.transpose([0] + list(range(nx + 1, nx + axis + 1)) + list(range(1, nx + 1)) + list(range(nx + 1 + axis, nx + ny + 1)))
    return y


# ------------------------------------------------------------ KroghInterpolator

def krogh(self, xi, yi):
    """the rest of KroghInterpolator.__init__"""
    self.xi = np.asarray(xi)
    self.yi = self._reshape_yi(yi)
    self.n, self.r = self.yi.shape
    if self.xi.ndim != 1:
        raise ValueError("`xi` must be 1-dimensional.")
    if (deg := self.xi.size) > 30:
        warnings.warn(f"{deg} degrees provided, degrees higher than about thirty cause problems with numerical instability "
                      "with 'KroghInterpolator'", stacklevel=3)
    self._constant = True
    # (the data as they are now, as SciPy's coefficients are)
    self._y = _numbers(self.yi)
    x = _numbers(self.xi)
    if self.n > 1 and not np.isfinite(x).all():
        raise ValueError("`xi` must contain only finite values.")
    starts = np.flatnonzero(np.concatenate(([True], x[1:] != x[:-1])))
    self._x, self._m, self._saved = x[starts], None, None
    if len(starts) < self.n:
        self._m = np.diff(np.append(starts, self.n)).astype(np.uint32)
    if self.n > 1:
        self._saved = _weights(self._x, self._m, None, "Elements of `xi` can't be equal.")


# ------------------------------------------------------------ BarycentricInterpolator

def generator(rng, random_state, missing):
    """the generator of SciPy's permutation, which is drawn here too, so that the caller's later numbers are SciPy's"""
    if random_state is missing:
        return np.random.mtrand._rand if rng is missing else np.random.default_rng(rng)
    if rng is not missing:
        raise TypeError("__init__() got multiple values for argument now known as `rng`. Specify one of `rng` or "
                        "`random_state`.")
    if random_state is None or random_state is np.random:
        return np.random.mtrand._rand
    if isinstance(random_state, (int, np.integer)):
        return np.random.RandomState(random_state)
    if isinstance(random_state, (np.random.RandomState, np.random.Generator)):
        return random_state
    raise ValueError(f"'{random_state}' cannot be used to seed a numpy.random.RandomState instance")


def barycentric(self, xi, yi, wi, gen):
    """the rest of BarycentricInterpolator.__init__"""
    self._constant, self._m = False, None
    self.xi = np.asarray(xi, dtype=np.float64)
    n = len(self.xi)
    if self.xi.ndim != 1:
        raise ValueError("`xi` must be 1-dimensional.")
    self.set_yi(yi)
    self.n = n
    self._x, self._saved, self._wi = self.xi, None, None
    if wi is not None:
        self.wi = wi
        return
    if n == 0:
        raise ValueError("at least one interpolation point is needed")
    gen.permutation(n)
    _weigh(self, self.xi, None, None)


def _weigh(self, xi, first, scale):
    """the weights of nodes, `first` being what is known of the first ones; self.wi are SciPy's: for the nodes times `scale`"""
    # (a copy: the caller's array may change)
    x, n = xi.copy(), len(xi)
    saved, wi = None, np.full(n, np.nan)
    if np.isfinite(x).all():
        saved = _weights(x, None, first, "Interpolation points xi must be distinct.")
        if scale is None or not np.isfinite(scale):
            # (halved, so that the ends of the number range are no further apart than it)
            width = np.max(x) / 2 - np.min(x) / 2
            scale = 2.0 / width if width > 0 else np.inf
        # 1 / (product scale^(n - 1)), the power by its logarithm: an error of it is one of all weights
        hi, e = saved[0::3], saved[2::3]
        with np.errstate(all="ignore"):
            power = (n - 1) * np.log2(scale) if n > 1 and 0 < scale < np.inf else 0.0
            whole = -e - np.floor(power)
            half = np.floor(whole / 2)
            # (times 2^whole in two steps: more than the number range has)
            wi = 1 / hi * 2.0 ** (np.floor(power) - power) * 2.0 ** half * 2.0 ** (whole - half)
    self.xi, self._x, self._saved, self._scale = xi, x, saved, scale
    self.wi, self._wi = wi, wi.copy()


def set_yi(self, yi, axis):
    if yi is None:
        self.yi = None
        return
    self._set_yi(yi, xi=self.xi, axis=axis)
    self.yi = self._reshape_yi(yi)
    self.n, self.r = self.yi.shape


def add_xi(self, xi, yi):
    y = None
    if yi is not None:
        if self.yi is None:
            raise ValueError("No previous yi value to update!")
        yi = self._reshape_yi(yi, check=True)
        y = np.vstack((self.yi, yi))
    elif self.yi is not None:
        raise ValueError("No update to yi provided!")
    if _changed(self):
        raise ValueError("add_xi needs the weights that BarycentricInterpolator computes: these were given as `wi`")
    x = np.concatenate((self.xi, xi)).astype(np.float64)
    if y is not None and len(y) != len(x):
        raise ValueError("x and y arrays must be equal in length along interpolation axis.")
    # (nothing is changed before this has worked)
    _weigh(self, x, self._saved, self._scale)
    self.n = len(x)
    if y is not None:
        self.yi = y
        self._set_dtype(y.dtype, union=True)
