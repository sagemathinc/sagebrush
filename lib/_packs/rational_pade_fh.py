"""scipy.interpolate.pade and FloaterHormannInterpolator for Sagebrush, over the kernels of engine/algo-rational-pade-fh.

The arguments, their checks and messages, and the results' shapes and types are those of SciPy 1.18.1's
scipy/interpolate/_pade.py and _bary_rational.py (BSD 3-Clause, see NOTICE.md).  Where the numbers part from SciPy's on
purpose is said at each function; engine/algo-rational-pade-fh/SPEC.md has the reasons.
"""

import math
import operator
import warnings

import numpy as np
import _algos

_ERRORS = {-12: (OverflowError, "the numbers are too large or too far apart for double precision"),
           -14: (ValueError, "the tolerance must satisfy 0 <= tol < 1"),
           -15: (MemoryError, "more numbers than an address space has room for"),
           -16: (np.linalg.LinAlgError, "SVD did not converge")}


def _call(kernel, arrays, numbers):
    got = _algos.call("rational", kernel, arrays, numbers)
    if type(got) is int:
        kind, message = _ERRORS.get(got, (ValueError, "the kernel refused the numbers"))
        raise kind(message)
    return got


def _doubles(a, pairs):
    """An array's numbers in a row for a kernel, complex ones as pairs."""
    if not pairs:
        return np.ascontiguousarray(a, dtype=np.float64).reshape(-1)
    a = np.asarray(a)
    out = np.empty((a.size, 2))
    out[:, 0], out[:, 1] = a.real.reshape(-1), a.imag.reshape(-1)
    return out.reshape(-1)


def _singles(a, pairs):
    """A kernel's numbers back in a row."""
    a = a.reshape(-1)
    if not pairs:
        return a
    out = np.empty(a.size // 2, np.complex128)
    # (not a + 1j * b: that makes NaN of an infinity)
    out.real, out.imag = a[0::2], a[1::2]
    return out


def _numbers(a, message="ufunc 'isfinite' not supported for the input types, and the inputs could not be safely coerced to any "
                        "supported types according to the casting rule ''safe''"):
    if a.dtype.kind not in "biufc":
        raise TypeError(message)


# ------------------------------------------------------------ Pade

def pade(an, m, n):
    """SciPy's pade.  Computed in double precision also for float32; an ill-conditioned system is found by its condition number,
    where SciPy asks LAPACK's estimate, which can be too good; unsigned integers don't wrap around."""
    an = np.asarray(an)
    if n is None:
        n = len(an) - 1 - m
        if n < 0:
            raise ValueError("Order of q <m> must be smaller than len(an)-1.")
    if n < 0:
        raise ValueError("Order of p <n> must be greater than 0.")
    if m + n > len(an) - 1:
        raise ValueError("Order of q+p <m+n> must be smaller than len(an).")
    if isinstance(m, (bool, np.bool_)):
        raise TypeError("an integer is required")
    try:
        m, n = operator.index(m), operator.index(n)
    except TypeError:
        raise TypeError("slice indices must be integers or None or have an __index__ method") from None
    if m < 0:
        raise ValueError("negative dimensions are not allowed")
    if an.ndim != 1:
        raise ValueError("`an` must be 1-D.")
    if an.dtype.kind == "O":
        raise ValueError("object arrays are not supported")
    _numbers(an, "ufunc 'negative' did not contain a loop with signature matching types %r -> None" % type(an.dtype))
    if an.dtype.kind == "b":
        raise TypeError("The numpy boolean negative, the `-` operator, is not supported, use the `~` operator or the "
                        "logical_not function instead.")
    an = an[:m + n + 1]
    pairs = an.dtype.kind == "c"
    if not np.isfinite(an).all():
        raise ValueError("array must not contain infs or NaNs")
    got = _algos.call("rational", "pade", (_doubles(an, pairs),), (m, pairs))
    if got == -10:
        raise np.linalg.LinAlgError("A singular matrix detected: slice(s) [0] are singular.")
    if type(got) is int:
        kind, message = _ERRORS.get(got, (ValueError, "the kernel refused the numbers"))
        raise kind(message)
    single = an.dtype.kind in "fc" and an.dtype.itemsize == (8 if pairs else 4)
    p, q = (_singles(a, pairs) for a in got[:2])
    if single:
        p, q = (a.astype(np.complex64 if pairs else np.float32) for a in (p, q))
    rcond = float(got[2][0])
    if rcond < np.finfo(np.float32 if single else np.float64).eps:
        from scipy.linalg import LinAlgWarning
        warnings.warn(f"An ill-conditioned matrix detected: slice 0 has rcond = {rcond}.", LinAlgWarning, stacklevel=3)
    return np.poly1d(p[::-1]), np.poly1d(q[::-1])


def padeapprox(c, m, n, tol=1e-14, *, published=False):
    """The robust Pade approximant of type (m, n) (Gonnet, Guettel and Trefethen 2013) from Taylor coefficients c, ascending.

    m is the degree of the NUMERATOR, n of the denominator, the reverse of SciPy's `pade`.  Returns a, b (ascending, b[0] = 1, of
    lower degrees than asked where the data don't hold more) and how it ended: "fits", "misses" (the order condition isn't
    met to the tolerance, often a false alarm) or "negligible" (0, NOT an approximant).  published=True: Algorithm 2 of the
    paper and nothing else.  (No public name leads here yet.)"""
    c = np.asarray(c)
    if c.ndim != 1:
        raise ValueError("c must be 1-D")
    m, n, pairs = operator.index(m), operator.index(n), c.dtype.kind == "c"
    if m < 0 or n < 0:
        raise ValueError("m and n must not be negative")
    if len(c) < m + n + 1:
        # (a series that ends is a polynomial, as in Chebfun's program)
        c = np.concatenate([c, np.zeros(m + n + 1 - len(c), c.dtype)])
    c = _doubles(c[:m + n + 1], pairs)
    if not np.isfinite(c).all():
        raise ValueError("array must not contain infs or NaNs")
    a, b, told = _call("padeapprox", (c,), (m, n, float(tol), bool(published), pairs))
    return _singles(a, pairs), _singles(b, pairs), ("fits", "misses", "negligible")[int(told[0])]


# ------------------------------------------------------------ Floater and Hormann

def build(self, points, values, d, axis):
    """FloaterHormannInterpolator.__init__."""
    x, y = np.asarray(points), np.asarray(values)
    d = operator.index(d)
    if not (0 <= d < len(x)):
        raise ValueError("`d` must satisfy 0 <= d < n")
    if x.ndim != 1:
        raise ValueError("`x` must be 1-D.")
    if not y.ndim >= 1:
        raise ValueError("`y` must be at least 1-D.")
    if x.size != y.shape[axis]:
        raise ValueError(f"`x` be of size {y.shape[axis]} but got size {x.size}.")
    _numbers(x), _numbers(y)
    if not np.all(np.isfinite(x)):
        raise ValueError("`x` must be finite.")
    y = np.moveaxis(y, axis, 0)
    if x.dtype.kind == "b":
        raise TypeError("numpy boolean subtract, the `-` operator, is not supported, use the bitwise_xor, the `^` operator, "
                        "or the logical_xor function instead.")
    # the rows with a value that isn't finite go, and of equal nodes the first stays
    keep = np.isfinite(y).reshape(len(y), math.prod(y.shape[1:])).all(axis=1)
    x, y = x[keep], y[keep]
    x, first = np.unique(x, return_index=True)
    y = y[first]
    if d >= len(x):
        raise ValueError("`d` must satisfy 0 <= d < n, and of the nodes only %d are left: different ones with finite values" % len(x))
    if x.dtype.kind in "iu" and max(-int(x[0]), int(x[-1])) > 2 ** 53 and any(int(float(v)) != v for v in x.tolist()):
        raise ValueError("`x` has integers that no float64 is equal to")
    self._axis, self._shape, self._d = axis, y.shape[1:], d
    self._support_points, self._support_values = x, y
    pairs = x.dtype.kind == "c"
    w, e = _call("fh_weights", (_doubles(x, pairs),), (d, pairs))
    w, e = _singles(w, pairs), int(e[0])
    # (the same but for 2**e: the formula divides it out)
    self._plain = w
    full, left = _doubles(w, pairs), max(-4000, min(4000, e))
    with np.errstate(over="ignore", under="ignore", invalid="ignore"):
        while left:
            step = max(-1000, min(1000, left))
            full, left = full * 2.0 ** step, left - step
        self.weights = _singles(full, pairs).astype(np.result_type(x, 1.0))
    self._poles = self._residues = self._roots = None


def values(self, z):
    """FloaterHormannInterpolator.__call__.  Far outside real nodes the values have their digits, where SciPy's have none.  NaN where
    no digit is certain, and at infinity where the limit isn't finite (d > 0, or an even number of nodes)."""
    z = np.asarray(z)
    zv = np.ravel(z)
    x, y = self._support_points, self._support_values
    _numbers(zv, "ufunc 'subtract' did not contain a loop with signature matching types (%r, %r) -> None" % (zv.dtype, x.dtype))
    kind = np.result_type(zv, x, self.weights, y)
    columns = math.prod(self._shape)
    pairs, split = x.dtype.kind == "c", y.dtype.kind == "c"
    if not columns or not zv.size:
        r = np.zeros((zv.size, columns), kind)
    elif pairs:
        r = _call("fh_values", (_doubles(x, True), _doubles(y, True), _doubles(zv, True)), (self._d, columns, 2, 0))[0]
        r = _singles(r, True)
    else:
        # (complex values are two columns of real ones)
        x, y, c = _doubles(x, False), _doubles(y, split), columns * (1 + split)

        def real(z):
            z = _doubles(z, False)
            finite = z[np.isfinite(z)]
            outside = finite.size > 0 and bool(finite.min() < x[0] or finite.max() > x[-1])
            return _call("fh_values", (x, y, z), (self._d, c, 0, outside))[0]

        if zv.dtype.kind != "c":
            r = _singles(real(zv), split)
        else:
            r = np.empty((zv.size, columns), np.complex128)
            on = zv.imag == 0  # (points of the real line: by the better formulas for it)
            if on.any():
                r[on] = _singles(real(zv.real[on]), split).reshape(-1, columns)
            if not on.all():
                v = _call("fh_values", (x, y, _doubles(zv[~on], True)), (self._d, c, 1, 0))[0]
                v = _singles(v, True).reshape(-1, c)
                # (the values' imaginary parts were real columns: here i times theirs)
                r[~on] = v[:, 0::2] + 1j * v[:, 1::2] if split else v
    with np.errstate(over="ignore", under="ignore"):
        res = np.reshape(r, z.shape + self._shape).astype(kind)
    return np.moveaxis(res, 0, self._axis) if z.ndim > 0 else res


# (a prime, and a number whose square is -1 modulo it: complex numbers with whole parts can be counted with too)
_PRIME = 2 ** 64 - 59
_I = pow(2, (_PRIME - 1) // 4, _PRIME)


def _vanishing(x, y, d):
    """How many of the sums over k of w_k y_k x_k^j, j = 0, 1, ..., are exactly 0 from the first on, for the interpolant's weights w and
    the doubles as they are.  In whole numbers modulo a prime: one of these sums that isn't 0 is taken for 0 once in 10^18."""
    p = _PRIME

    def whole(a):
        # (all times one power of two, which changes no sum's being 0)
        parts = [v.as_integer_ratio() for v in _doubles(a, a.dtype.kind == "c").tolist()]
        most = max(q for _, q in parts)
        r = [n * (most // q) % p for n, q in parts]
        return [(b + _I * c) % p for b, c in zip(r[0::2], r[1::2])] if a.dtype.kind == "c" else r

    x, n = whole(x), len(x)
    v = [1] * (n - d)
    # (the pyramid of SPEC.md 3.2)
    for l in range(d - 1, -1, -1):
        carry, row = 0, []
        for i, a in enumerate(v):
            a = a * pow(x[i + l + 1] - x[i], -1, p) % p
            row.append((carry + a) % p)
            carry = a
        v = row + [carry]
    terms = [(-a if k % 2 else a) * b % p for k, (a, b) in enumerate(zip(v, whole(y)))]
    for j in range(n):
        if sum(terms) % p:
            return j
        terms = [a * b % p for a, b in zip(terms, x)]
    return n


def _zeros(u, x, d, vanishing):
    """The zeros z of sum u_k/(z - x_k), where sum u_k x_k^j is 0 for j < `vanishing` and not for that: n - 1 - `vanishing` of them.

    With t the nodes moved and scaled to [-1, 1]: at a zero, v_k = 1/(z - t_k) is orthogonal to u, u t, ..., u t^vanishing, for
    sum u t^j v = z sum u t^(j-1) v - sum u t^(j-1); and t v - 1 = z v.  So with V the vectors orthogonal to all of these, and W
    those orthogonal to all but the last (V, and one direction more), [t V, 1] (v, -1) = z V v is a square problem in W.
    With a shift s that is no zero it becomes one for 1/(z - s), of the size of V, and no zero at infinity is left in it.  (SciPy solves
    a pencil of n + 1 dimensions, whose infinite eigenvalues can come out as large zeros that aren't there.)"""
    from scipy.linalg import eigvals, solve
    n = len(x)
    if vanishing >= n - 1:
        return np.empty(0, complex)
    middle = x.real.min() / 2 + x.real.max() / 2
    if x.dtype.kind == "c":
        middle = middle + 1j * (x.imag.min() / 2 + x.imag.max() / 2)
    size = float(np.abs(x - middle).max())
    t = (x - middle) / size
    u = u / np.abs(u).max()
    basis = [u / np.linalg.norm(u)]
    for _ in range(vanishing):
        # the next of u, u t, u t^2, ... made orthogonal (twice, for the digits) to those before
        new = basis[-1] * t
        for _ in range(2):
            for b in basis:
                new = new - np.vdot(b, new) * b
        basis.append(new / np.linalg.norm(new))
    # a unitary matrix whose first columns are those of `basis`, but for factors of size 1, by reflections
    whole = np.eye(n, dtype=basis[0].dtype)
    for j, b in enumerate(basis):
        h = (whole.conj().T @ b)[j:]
        first = abs(h[0])
        h[0] += (h[0] / first if first else 1) * np.linalg.norm(h)
        whole[:, j:] -= np.outer(whole[:, j:] @ h, h.conj()) * (2 / np.vdot(h, h).real)
    whole = whole.conj()
    v, last = whole[:, vanishing + 1:], whole[:, vanishing:vanishing + 1]
    # the shift: real, for real zeros and exact pairs of conjugates; where the sum cancels least
    shifts = np.linspace(-1.9, 2.1, 41) + 1 / 97
    shifts = shifts[np.abs(np.subtract.outer(shifts, t)).min(axis=1) > 0]
    near = 1 / np.subtract.outer(shifts, t)
    s = shifts[np.argmax(np.abs(near @ u) / (np.abs(near) @ np.abs(u)))]
    m = n - 1 - vanishing
    w = np.concatenate([v, last], axis=1).conj().T
    a = w @ np.concatenate([(t - s)[:, None] * v, np.ones((n, 1))], axis=1)
    near = eigvals(solve(a, np.eye(m + 1, m))[:m]).astype(complex)
    z = s + 1 / near[near != 0]
    # Far out, a zero without a certain digit may not be there at all: it goes.  (Rounding moves the sum over u by up to `off` times that of
    # its terms' sizes; that over |z| times the sum's derivative is the zero's relative error.)
    off = (3 * d + n + 10) * 2.0 ** -53
    each = 1 / np.subtract.outer(z, t)
    sure = 10 * off * (np.abs(each) @ np.abs(u)) < np.abs(z * (each ** 2 @ u))
    return z[sure | (np.abs(z) < 10)] * size + middle


def _found(self, zeros):
    return zeros.astype(np.result_type(self.weights, self._support_points, np.complex64))


def poles(self):
    """FloaterHormannInterpolator.poles.  Of n nodes n - d - 1 where that is even, else one fewer (SciPy can give more)."""
    if self._poles is None:
        x = self._support_points
        x = x.astype(np.result_type(x, np.float64))
        n, d = len(x), self._d
        if x.dtype.kind == "c":
            vanishing = _vanishing(x, np.ones(n), d)
        else:
            # (sum w x^j is, but for a factor, the sum of (-1)^i f[x_i..x_(i+d)] for f = x^j: 0 for j < d; for d that of the
            # (-1)^i; and for d + 1 that of the (-1)^i (x_i + .. + x_(i+d)), not 0 where the other is)
            vanishing = d + (n - d + 1) % 2
        self._poles = _found(self, _zeros(self._plain, x, d, vanishing))
    return self._poles


def residues(self):
    """FloaterHormannInterpolator.residues."""
    if self._support_values.ndim > 1:
        raise NotImplementedError("Residues not implemented for multi-dimensional data.")
    if self._residues is None:
        with np.errstate(divide="ignore", invalid="ignore"):
            near = 1 / np.subtract.outer(poles(self).astype(complex), self._support_points)
            self._residues = _found(self, near @ (self._support_values * self._plain) / -(near ** 2 @ self._plain))
    return self._residues


def roots(self):
    """FloaterHormannInterpolator.roots: the zeros of the numerator (where it is 0 at a pole too, that isn't a zero of the
    interpolant: SciPy gives these as well), without those so far out that no digit of them is certain."""
    if self._support_values.ndim > 1:
        raise NotImplementedError("Roots not implemented for multi-dimensional data.")
    if self._roots is None:
        x, y = (a.astype(np.result_type(a, np.float64)) for a in (self._support_points, self._support_values))
        top = np.abs(y).max()
        self._roots = _found(self, _zeros(self._plain * (y / top if top else y), x, self._d, _vanishing(x, y, self._d)))
    return self._roots
