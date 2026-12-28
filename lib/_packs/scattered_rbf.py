"""scipy.interpolate.RBFInterpolator for Sagebrush, over the kernels of engine/algo-scattered-rbf.

The arguments, their checks and messages, the attributes and the pickled state are those of SciPy 1.18.1's
scipy/interpolate/_rbfinterp.py (BSD 3-Clause, see NOTICE.md).  The system is solved another way, by refinement in twice the
working precision, and an answer is only given if its error at the data points can be shown to be at most 1e-6 of the largest
value: SciPy returns whatever its solver leaves, for equal points and nearly singular systems too (SPEC.md there).
"""

from itertools import combinations_with_replacement
from math import comb, isfinite

import numpy as np
import _algos

# (in the order of the pack's list: a kernel's place is its number)
_KERNELS = ("linear", "thin_plate_spline", "cubic", "quintic", "multiquadric", "inverse_multiquadric",
            "inverse_quadratic", "gaussian")
_SCALE_INVARIANT = _KERNELS[:4]
_MIN_DEGREE = {"multiquadric": 0, "linear": 0, "thin_plate_spline": 1, "cubic": 1, "quintic": 2}


def _names(kernels):
    return "{" + ", ".join(map(repr, kernels)) + "}"


def _call(kernel, self, arrays, *more):
    """the kernel's results, or its refusal in words"""
    # (r**2 is all that a kernel sees of epsilon's sign)
    epsilon = abs(self.epsilon)
    if epsilon == 0 or not isfinite(epsilon):
        raise np.linalg.LinAlgError("Singular matrix. `epsilon` must be finite and not 0.")
    n, d = self.y.shape
    m = len(self.powers)
    got = _algos.call("scattered", kernel, arrays,
                      (n, d, arrays[1].shape[1], m, _KERNELS.index(self.kernel), epsilon, _degree(self), *more))
    if len(got) > 1 or got[0].ndim > 1:
        return got
    # (what `refuse` in engine/algos-scattered/src/rbf.rs says)
    code, a, b = got[0].tolist()
    if code == 1:
        which = f"{int(a)} and {int(b)}" if self.neighbors is None else "near an evaluation point"
        raise np.linalg.LinAlgError(f"Singular matrix. Data points {which} are equal and have no smoothing.")
    if code == 2:
        raise np.linalg.LinAlgError("Singular matrix. The matrix of monomials evaluated at the data point coordinates does "
                                    f"not have full column rank ({int(a)}/{int(b)}).")
    if code == 3:
        advice = "" if self.kernel in _SCALE_INVARIANT else "a larger `epsilon`, "
        raise np.linalg.LinAlgError("Ill-conditioned matrix: rounding errors may change the interpolant at the data points by "
                                    f"more than 1e-6 of the largest value. What may help: {advice}`smoothing` above "
                                    "0, `neighbors` or another `kernel`.")
    if code == 4:
        raise OverflowError("RBFInterpolator: the numbers leave the range of float64")
    if code == 5:
        raise ValueError(f"RBFInterpolator takes at most {int(a)} points")
    raise ValueError("RBFInterpolator: `y`, `d`, `smoothing` and `x` must be finite")


def setup(self, y, d, neighbors, smoothing, kernel, epsilon, degree):
    """RBFInterpolator.__init__"""
    y = np.asarray(y, dtype=np.float64, order="C")
    if y.ndim != 2:
        raise ValueError("`y` must be a 2-dimensional array.")
    ny, ndim = y.shape

    d = np.asarray(d)
    d_dtype = np.complex128 if d.dtype.kind == "c" else np.float64
    d = np.asarray(d, dtype=d_dtype, order="C")
    if d.shape[0] != ny:
        raise ValueError(f"Expected the first axis of `d` to have length {ny}.")
    d_shape = d.shape[1:]
    d = d.reshape((ny, -1))
    if d_dtype is np.complex128:
        # (two columns for each: the real parts and the imaginary ones)
        parts = np.empty((ny, 2 * d.shape[1]))
        parts[:, ::2], parts[:, 1::2] = d.real, d.imag
        d = parts

    if smoothing is None:
        raise TypeError("`smoothing` must be a number or an array, not None")
    smoothing = np.asarray(smoothing, dtype=np.float64, order="C")
    if smoothing.shape == ():
        smoothing = np.full(ny, smoothing, dtype=np.float64)
    elif smoothing.shape != (ny,):
        raise ValueError(f"Expected `smoothing` to be a scalar or have shape ({ny},).")

    kernel = kernel.lower()
    if kernel not in _KERNELS:
        raise ValueError(f"`kernel` must be one of {_names(_KERNELS)}.")
    if epsilon is None:
        if kernel not in _SCALE_INVARIANT:
            raise ValueError(f"`epsilon` must be specified if `kernel` is not one of {_names(_SCALE_INVARIANT)}.")
        epsilon = 1.0
    else:
        epsilon = float(epsilon)

    least = _MIN_DEGREE.get(kernel, -1)
    if degree is None:
        degree = max(least, 0)
    else:
        degree = int(degree)
        if degree < -1:
            raise ValueError("`degree` must be at least -1.")
        if degree < least:
            # (SciPy solves it, with a warning unless the degree is -1)
            raise NotImplementedError(f"RBFInterpolator with `degree` below {least} is not in Sagebrush for the kernel "
                                      f"'{kernel}': the interpolant may not be uniquely solvable")

    if neighbors is not None:
        neighbors = int(min(neighbors, ny))
    monomials = comb(degree + ndim, ndim)
    if monomials > (ny if neighbors is None else neighbors):
        raise ValueError(f"At least {monomials} data points are required when `degree` is {degree} and the number of "
                         f"dimensions is {ndim}.")
    if neighbors is not None and neighbors < 1:
        raise ValueError("`neighbors` must be at least 1.")
    if ndim == 0:
        raise ValueError("`y` must have at least one column.")
    powers = np.zeros((monomials, ndim), dtype=np.int64)
    row = 0
    for total in range(degree + 1):
        for mono in combinations_with_replacement(range(ndim), total):
            for var in mono:
                powers[row, var] += 1
            row += 1

    if not np.isfinite(y).all():
        if neighbors is not None:
            raise ValueError("data must be finite, check for nan or inf values")
        raise np.linalg.LinAlgError("Singular matrix. `y` must be finite.")
    if not np.isfinite(smoothing).all():
        raise np.linalg.LinAlgError("Singular matrix. `smoothing` must be finite.")
    if (smoothing < 0).any():
        raise ValueError("`smoothing` must not be negative.")

    self.y, self.d, self.d_shape, self.d_dtype = y, d, d_shape, d_dtype
    self.neighbors, self.smoothing, self.kernel, self.epsilon, self.powers = neighbors, smoothing, kernel, epsilon, powers
    if neighbors is None:
        # (a column with a NaN is NaN everywhere, as in SciPy)
        good = np.isfinite(d).all(axis=0)
        coeffs = np.full((ny + monomials, d.shape[1]), np.nan)
        self._shift, self._scale = np.zeros(ndim), np.ones(ndim)
        if good.any():
            values = d if good.all() else np.ascontiguousarray(d[:, good])
            a, b, self._shift, self._scale = _call("rbf_fit", self, (y, values, smoothing))
            coeffs[:, good] = np.concatenate((a, b))
        self._coeffs = coeffs


def _degree(self):
    return int(self.powers[-1].sum()) if len(self.powers) else -1


def _values(self, x):
    """the values at finite rows of x, all points together"""
    ny = len(self.y)
    good = np.isfinite(self._coeffs).all(axis=0)
    if not good.any():
        return np.full((len(x), good.size), np.nan)
    coeffs = self._coeffs if good.all() else np.ascontiguousarray(self._coeffs[:, good])
    got, = _call("rbf_values", self, (self.y, coeffs[:ny], coeffs[ny:], self._shift, self._scale, x), len(x))
    if good.all():
        return got
    out = np.full((len(x), good.size), np.nan)
    out[:, good] = got
    return out


def evaluate(self, x):
    """RBFInterpolator.__call__"""
    x = np.asarray(x, dtype=np.float64, order="C")
    if x.ndim != 2:
        raise ValueError("`x` must be a 2-dimensional array.")
    nx, ndim = x.shape
    if ndim != self.y.shape[1]:
        raise ValueError(f"Expected the second axis of `x` to have length {self.y.shape[1]}.")

    finite = np.isfinite(x).all(axis=1)
    columns = self.d.shape[1]
    if self.neighbors is not None:
        if not finite.all():
            raise ValueError("'x' must be finite, check for nan or inf values")
        if not np.isfinite(self.d).all():
            raise ValueError("`d` must be finite if `neighbors` is given")
        if nx and columns:
            out, = _call("rbf_local", self, (self.y, self.d, self.smoothing, x), nx, self.neighbors)
        else:
            out = np.empty((nx, columns))
    elif nx == 0 or columns == 0:
        out = np.empty((nx, columns))
    elif finite.all():
        out = _values(self, x)
    else:
        out = np.full((nx, columns), np.nan)
        if finite.any():
            out[finite] = _values(self, np.ascontiguousarray(x[finite]))
        if len(self.powers) < 2 and self.kernel in _KERNELS[5:]:
            # (these kernels are 0 at infinity, where only a constant is left)
            far = np.isinf(x).any(axis=1) & ~np.isnan(x).any(axis=1)
            out[far] = self._coeffs[len(self.y):].sum(axis=0) + 0 * self._coeffs.sum(axis=0)
    if self.d_dtype is np.complex128:
        parts, out = out, np.empty((nx, columns // 2), np.complex128)
        out.real, out.imag = parts[:, ::2], parts[:, 1::2]
    return out.reshape((nx,) + self.d_shape)
