"""Fixed and composite quadrature rules for Sagebrush, over the kernels of engine/algo-quadrature-fixed-rules:
scipy.integrate's cumulative_simpson, romb and newton_cotes.

The arguments, their checks, messages and result types follow SciPy 1.18.1's scipy/integrate/_quadrature.py (BSD 3-Clause,
see NOTICE.md).  The kernels compute in about 32 digits and round once; single-precision data are computed as doubles and
rounded at the end.  Where this differs from SciPy is said in each function."""

from operator import index

import numpy as np
import _algos

_EMPTY, _DOMAIN, _REPEATED, _NOT_INCREASING, _NON_FINITE, _OVERFLOW = range(-10, -16, -1)


def _call(kernel, arrays, numbers):
    return _algos.call("quadrature", "fixed-rules-" + kernel, arrays, numbers)


def _numeric(a, who):
    """a as an array of floats or complex numbers, as SciPy's xp_promote(force_floating=True) makes it.  Python's ints and
    floats may come in an array of objects; other objects are refused, since a double would lose what they hold."""
    a = np.asarray(a)
    if a.dtype.kind in "fc":
        return a
    if a.dtype.kind == "O":
        for v in a.reshape(-1).tolist():
            if not isinstance(v, (int, float)):
                raise TypeError(f"{who}: the numbers must be ints, floats or complex numbers, not {type(v).__name__}")
    return a.astype(np.float64)


def _doubles(a):
    return np.ascontiguousarray(a, dtype=np.float64)


def _parts(f, y, dt):
    """f of the real samples, or of their real and imaginary parts, as an array of dt"""
    if y.dtype.kind != "c":
        return f(_doubles(y), np.real).astype(dt, copy=False)
    re, im = f(_doubles(y.real), np.real), f(_doubles(y.imag), np.imag)
    r = np.empty(re.shape, dtype=np.complex128)
    r.real, r.imag = re, im
    return r.astype(dt, copy=False)


def _around(shape, axis):
    """how many lines are before and after the axis"""
    before = after = 1
    for d in shape[:axis]:
        before *= d
    for d in shape[axis + 1:]:
        after *= d
    return before, after


# ---------------------------------------------------------------- samples

def cumulative_simpson(y, x, dx, axis, initial):
    """Differs from SciPy: complex points with an imaginary part are refused; an infinite point twice is not increasing."""
    who = "cumulative_simpson"
    y = _numeric(y, who)
    shape, k = y.shape, index(axis)
    if not -y.ndim <= k < y.ndim:
        raise ValueError(f"`axis={axis}` is not valid for `y` with `y.ndim={y.ndim}`.")
    k %= y.ndim
    n, one = shape[k], shape[:k] + (1,) + shape[k + 1:]
    if n < 3:
        from scipy.integrate import cumulative_trapezoid
        r = cumulative_trapezoid(y, x, dx=dx, axis=k, initial=None)
        if initial is None:
            return r
        first = _initial(initial, one, r.dtype, who)
        r += first
        return np.concatenate((first, r), axis=k)

    if x is not None:
        x = _numeric(x, who)
        if not (x.shape == shape or x.ndim == 1 and x.shape[0] == n):
            raise ValueError("If given, shape of `x` must be the same as `y` or 1-D with the same length as `y` along `axis`.")
        dt = np.result_type(y, x)
        if x.dtype.kind == "c":
            d = np.diff(x, axis=0 if x.ndim == 1 else k)
            if np.any((d.real < 0) | (d.real == 0) & (d.imag <= 0)):  # (the order of NumPy's complex numbers)
                raise ValueError("Input x must be strictly increasing.")
            if np.any(x.imag != 0):
                raise NotImplementedError("cumulative_simpson: complex points are not implemented in Sagebrush")
            x = x.real
            y = y.astype(np.result_type(y, np.complex64))  # (`initial` can have an imaginary part, though y and x have none)
        spacing, kind, step = _doubles(x), 2 if x.ndim == 1 else 3, 1.0
    else:
        dx = _numeric(dx, who)
        if not (dx.ndim == 0 or dx.shape == one):
            raise ValueError("If provided, `dx` must either be a scalar or have the same shape as `y` but with only 1 point "
                             "along `axis`.")
        dt = np.result_type(y, dx)
        if dx.dtype.kind == "c":
            r = 1j * cumulative_simpson(y, None, dx.imag, k, None) + cumulative_simpson(y, None, dx.real, k, None)
            r = r.astype(dt)
            if initial is None:
                return r
            first = _initial(initial, one, dt, who)
            r += first
            return np.concatenate((first, r), axis=k)
        spacing, kind, step = (None, 0, float(dx)) if dx.ndim == 0 else (_doubles(dx).reshape(-1), 1, 1.0)

    first = None
    if initial is not None:
        first = _initial(initial, one, dt, who)
        dt = np.result_type(first, dt)
    out = shape[:k] + (n - (first is None),) + shape[k + 1:]
    if y.size == 0:
        return np.empty(out, dtype=dt)
    before, after = _around(shape, k)

    def lines(part, of):
        front = None if first is None else _doubles(of(first)).reshape(-1)
        got = _call("cumulative-simpson", (part, spacing, front), (before, n, after, kind, step))
        if type(got) is int:
            if got == _NOT_INCREASING:
                raise ValueError("Input x must be strictly increasing.")
            raise SystemError(f"cumulative_simpson: the kernel's error {got}")
        return got[0].reshape(out)

    return _parts(lines, y, dt)


def _initial(initial, one, dt, who):
    initial = _numeric(initial, who)
    if not (initial.ndim == 0 or initial.shape == one):
        raise ValueError("If provided, `initial` must either be a scalar or have the same shape as `y` but with only 1 point "
                         "along `axis`.")
    # (SciPy adds it in place: a complex number to real sums is NumPy's error)
    none = np.empty(0, dtype=dt)
    none += np.empty(0, dtype=initial.dtype)
    return np.broadcast_to(initial, one)


def romb(y, dx, axis, show):
    """Differs from SciPy: whole numbers and truth values are added as numbers (SciPy's sums of int8 wrap around)."""
    y = np.asarray(y)
    n = y.shape[axis]
    if n < 2 or (n - 1) & (n - 2):
        raise ValueError("Number of samples must be one plus a non-negative power of 2.")
    y, dx, k = _numeric(y, "romb"), np.asarray(dx, dtype=np.float64), axis % y.ndim
    dt = np.complex128 if y.dtype.kind == "c" else np.float64
    if y.ndim == 1 and dx.ndim == 0:
        if show:
            r = _parts(lambda part, _: _call("romb-table", (part,), (float(dx),))[0], y, dt)
            _print_table(r, n, show)
            return r[-1]
        return _parts(lambda part, _: _call("romb", (part, None), (1, n, 1, 0, float(dx)))[0], y, dt)[0]
    if show:
        print("*** Printing table only supported for integrals of a single data set.")
    lines = shape = y.shape[:k] + y.shape[k + 1:]
    steps = None
    if dx.ndim:
        try:
            shape = np.broadcast_shapes(lines, dx.shape)
        except ValueError:
            raise ValueError(f"operands could not be broadcast together with shapes {lines} {dx.shape} ") from None
        steps = _doubles(np.broadcast_to(dx, shape)).reshape(-1)
        if shape != lines:
            y, k = np.broadcast_to(np.moveaxis(y, k, -1), shape + (n,)), len(shape)
    before, after = _around(y.shape, k)
    if y.size == 0:
        return np.empty(shape, dtype=dt)
    numbers = (before, n, after, 0, float(dx)) if steps is None else (before, n, after, 1, 1.0)
    return _parts(lambda part, _: _call("romb", (part, steps), numbers)[0].reshape(shape), y, dt)


def _print_table(r, n, show):
    try:
        precis = show[0]
    except (TypeError, IndexError):
        precis = 5
    try:
        width = show[1]
    except (TypeError, IndexError):
        width = 8
    formstr = f"%{width}.{precis}f"
    title = "Richardson Extrapolation Table for Romberg Integration"
    print(title, "=" * len(title), sep="\n", end="\n")
    at = 0
    for i in range((n - 1).bit_length()):
        for j in range(i + 1):
            print(formstr % r[at], end=" ")
            at += 1
        print()
    print("=" * len(title))


# ---------------------------------------------------------------- weights

_TABLE = dict.fromkeys(range(1, 15))  # (the orders for which SciPy has a table, and gives the constant as a Python float)


def newton_cotes(rn, equal):
    """Differs from SciPy: every weight and constant is the double nearest to the exact value (SciPy's have no right digit from
    order 40 on); positions may come in a list; the constant of a rule that is exact for the degree n + 1 is 0, not a rounding error."""
    try:
        n = len(rn) - 1
        if equal:
            rn = np.arange(n + 1)
        elif np.all(np.diff(rn) == 1):
            equal = 1
    except Exception:
        n = rn
        rn = np.arange(n + 1)
        equal = 1
    table = equal and n in _TABLE
    at, bits = None, 0
    if not table and (rn[0] != 0 or rn[-1] != n):
        raise ValueError("The sample positions must start at 0 and end at N")
    n = int(n)
    if not equal:
        at = np.asarray(rn)
        if at.ndim != 1:
            raise ValueError("The sample positions must be one-dimensional")
        if at.dtype.kind == "c":
            raise TypeError("The sample positions must be real numbers")
        at = _doubles(_numeric(at, "newton_cotes"))
        if not np.all(np.isfinite(at)):
            raise ValueError("The sample positions must be finite")
        points = at.tolist()
        bits = max(p.as_integer_ratio()[1].bit_length() for p in points) + int(max(map(abs, points))).bit_length() + 1
    got = _call("newton-cotes", (at,), (n, max(bits, n.bit_length() + 1)))
    if type(got) is int:
        if got == _REPEATED:
            raise np.linalg.LinAlgError("Singular matrix")
        if got == _OVERFLOW:
            raise OverflowError("math range error")
        if got == _DOMAIN:
            raise ValueError("expected a positive input")
        raise SystemError(f"newton_cotes: the kernel's error {got}")
    weights, (degree, constant) = got[0], got[1].tolist()
    if not equal and degree > n:
        constant = 0.0
    return weights, constant if table else np.float64(constant)
