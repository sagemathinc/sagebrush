"""scipy.fft's fht, ifht and fhtoffset, over the kernels of engine/algo-transforms-hankel-abel (its SPEC.md has the
definitions and what is known of the errors): arguments, results, warnings and exceptions as SciPy 1.18.1 shows them."""

import warnings

import numpy as np
import _algos

NONFINITE, DOMAIN, LENGTH, TOOLARGE, NOTLOGARITHMIC, SINGULAR = range(-10, -16, -1)

_WORDS = {
    NONFINITE: "NaN or infinity in the data, in the function's values or in the result",
    DOMAIN: "an argument is outside the range of the transform",
    LENGTH: "the lengths of the arrays do not fit, or one is too short",
    TOOLARGE: "the sizes are beyond the range of the arithmetic",
    NOTLOGARITHMIC: "the points must be positive and increase by a constant factor",
    SINGULAR: "the operator is singular for these parameters",
}


def _call(kernel, arrays, numbers, functions=()):
    got = _algos.call("transforms", kernel, arrays, numbers, functions)
    if type(got) is int:
        raise ValueError(_WORDS[got])
    return got


def _floats(x):
    """An array as the kernels take it: float64, C-contiguous."""
    x = np.asarray(x)
    if x.dtype.kind == "c":
        raise TypeError("the data must be real")
    return np.ascontiguousarray(x, dtype=np.float64).reshape(x.shape)


def _number(x):
    """A parameter of scipy.fft's as a float: an array of one number is one."""
    return float(x.reshape(-1)[0]) if isinstance(x, np.ndarray) and x.size == 1 else float(x)


# ---- scipy.fft

def _mirrored(mu):
    """J of a negative whole order is that of the positive one, times (-1)^mu: the order to use, and the sign.

    The gamma functions of the negative order have poles that cancel, and SciPy takes a wrong limit there: for odd mu
    its transform of a constant has the wrong sign."""
    if mu < 0 and mu == int(mu):
        return -mu, -1.0 if mu % 2 else 1.0
    return mu, 1.0


def _fht(a, dln, mu, offset, bias, inverse):
    a = np.asarray(a)
    n = a.shape[-1]  # (IndexError for a single number, as SciPy)
    # the operations SciPy begins with: their TypeErrors and the division by zero (no samples, or dln = 0)
    bias * 1.0 if inverse else -bias
    mu + 1, 0.0 - offset
    1.0 / (n * dln)
    if a.dtype.kind == "c":
        raise TypeError("x must be a real sequence")
    dln, mu, offset, bias = [_number(x) for x in (dln, mu, offset, bias)]
    single = bias == 0 and a.dtype.name in ("float16", "float32")
    rows = _floats(a)
    if not np.isfinite([dln, mu, offset, bias]).all():
        out = np.full(a.shape, np.nan)
    elif a.size == 0:
        out = np.empty(a.shape)
    else:
        if dln == 0:
            raise ZeroDivisionError("division by zero")
        if not (1e-8 <= abs(dln) <= 1e150 and abs(mu) <= 1e6 and abs(bias) <= 1000):
            raise ValueError("abs(dln) must lie in [1e-8, 1e150], mu in [-1e6, 1e6] and bias in [-1000, 1000]")
        if dln < 0:  # the grid runs backwards, and so does the result
            rows = np.ascontiguousarray(rows[..., ::-1])
        order, sign = _mirrored(mu)
        got = _algos.call("transforms", "fht", (rows,), (a.size // n, n, abs(dln), order, offset, bias, inverse))
        if got == NONFINITE:
            warnings.warn("overflow encountered in exp", RuntimeWarning, stacklevel=4)
            out = np.full(a.shape, np.nan)
        elif type(got) is int:
            raise ValueError(_WORDS[got])
        else:
            out, (lost,) = got
            if lost:
                warnings.warn(f"singular {'inverse ' if inverse else ''}transform; consider changing the bias", stacklevel=4)
            out = out.reshape(a.shape)
            if dln < 0:
                out = out[..., ::-1].copy()
            if sign < 0:
                out = -out
    return out.astype(np.float32) if single else out


def fht(a, dln, mu, offset, bias):
    return _fht(a, dln, mu, offset, bias, False)


def ifht(A, dln, mu, offset, bias):
    return _fht(A, dln, mu, offset, bias, True)


def fhtoffset(dln, mu, initial, bias):
    # (SciPy's first operations, for their TypeErrors and the division by zero)
    mu + 1, 2 * dln, 0.0 / dln, initial + bias
    arrays = np.broadcast_arrays(*[_floats(x) for x in (dln, mu, initial, bias)])
    shape = arrays[0].shape
    dln, mu, initial, bias = [np.array(x, dtype=np.float64).reshape(-1) for x in arrays]
    finite = np.isfinite(dln) & np.isfinite(mu) & np.isfinite(initial) & np.isfinite(bias) & (dln != 0)
    out = np.full(dln.shape, np.nan)
    dln, mu, initial, bias = np.abs(dln[finite]), mu[finite], initial[finite], bias[finite]
    if dln.size:
        if not ((dln >= 1e-8) & (dln <= 1e150) & (np.abs(mu) <= 1e6) & (np.abs(bias) <= 1000)).all():
            raise ValueError("abs(dln) must lie in [1e-8, 1e150], mu in [-1e6, 1e6] and bias in [-1000, 1000]")
        # (the sign of a mirrored order moves the phase by pi, which is one step of the offsets)
        mu = np.where((mu < 0) & (mu == np.floor(mu)), -mu, mu)
        out[finite] = _call("fhtoffset", (dln, mu, initial, bias), ())[0]
    return out.reshape(shape)[()]
