"""Array geometry following SciPy 1.18.1 spatial (see NOTICE.md)."""

import warnings
import numpy as np


def minkowski_distance_p(x, y, p=2):
    """Sum of powered absolute differences along the last dimension."""
    x, y = np.asarray(x), np.asarray(y)
    dtype = np.result_type(x.dtype, y.dtype, np.float64)
    d = abs(y.astype(dtype) - x.astype(dtype))
    if p == np.inf:
        return np.max(d, axis=-1)
    return np.sum(d if p == 1 else d ** p, axis=-1)


def minkowski_distance(x, y, p=2):
    """Minkowski distances, broadcasting over all but the last dimension."""
    d = minkowski_distance_p(x, y, p)
    return d if p in (1, np.inf) else d ** (1.0 / p)


def distance_matrix(x, y, p=2, threshold=1000000):
    """Pairwise distances between rows, limiting the intermediate array size."""
    x, y = np.asarray(x), np.asarray(y)
    m, k = x.shape
    n, other = y.shape
    if k != other:
        raise ValueError(f"x contains {k}-dimensional vectors but y contains {other}-dimensional vectors")
    if m * n * k <= threshold:
        return minkowski_distance(x[:, None, :], y[None, :, :], p)
    result = np.empty((m, n))
    if m < n:
        for i in range(m):
            result[i] = minkowski_distance(x[i], y, p)
    else:
        for j in range(n):
            result[:, j] = minkowski_distance(x, y[j], p)
    return result


def procrustes(data1, data2):
    """Centre and scale two point sets, then fit an orthogonal transformation."""
    a, b = np.asarray(data1, dtype=float), np.asarray(data2, dtype=float)
    if a.ndim != 2 or b.ndim != 2:
        raise ValueError("Input matrices must be two-dimensional")
    if a.shape != b.shape:
        raise ValueError("Input matrices must be of same shape")
    if not a.size:
        raise ValueError("Input matrices must be >0 rows and >0 cols")
    a = a - np.mean(a, 0)
    b = b - np.mean(b, 0)
    na, nb = np.linalg.norm(a), np.linalg.norm(b)
    if na == 0 or nb == 0:
        raise ValueError("Input matrices must contain >1 unique points")
    a, b = a / na, b / nb
    u, s, vt = np.linalg.svd(a.T @ b)
    b = (b @ (u @ vt).T) * s.sum()
    return a, b, np.sum((a - b) ** 2)


def geometric_slerp(start, end, t, tol=1e-7):
    """Interpolate along a great circle between two points on the unit sphere."""
    a, b = np.asarray(start, dtype=float), np.asarray(end, dtype=float)
    t = np.asarray(t, dtype=float)
    if t.ndim > 1:
        raise ValueError("The interpolation parameter value must be one dimensional.")
    if a.ndim != 1 or b.ndim != 1:
        raise ValueError("Start and end coordinates must be one-dimensional")
    if a.size != b.size:
        raise ValueError("The dimensions of start and end must match (have same size)")
    if a.size < 2:
        raise ValueError("The start and end coordinates must both be in at least two-dimensional space")
    if np.array_equal(a, b):
        return np.tile(a, (t.size, 1))
    for x in (a, b):
        if not abs(np.linalg.norm(x) - 1) <= 1e-9:  # (a NaN is not on the sphere)
            raise ValueError("start and end are not on a unit n-sphere")
    if not isinstance(tol, float):
        raise ValueError("tol must be a float")
    if abs(np.linalg.norm(a - b) - 2) <= abs(tol):
        warnings.warn("start and end are antipodes using the specified tolerance; "
                      "this may cause ambiguous slerp paths", stacklevel=2)
    # Form the first two columns of Q from the Householder vectors.
    # Scaling the tails by -tau preserves signed zeros on coordinate axes.
    h, tau = np.linalg.qr(np.vstack((a, b)).T, mode="raw")
    x = -tau[0] * h[0]
    x[0] = 1 - tau[0]
    y = -tau[1] * h[1]
    y[0], y[1] = 0., 1 - tau[1]
    if tau[0] != 0:
        v = h[0].copy()
        v[0] = 1.
        y = y - v * (tau[0] * np.dot(v, y))
    if h[0, 0] < 0:
        x = -x
    if h[1, 1] < 0:
        y = -y
    angle = np.arctan2(abs(h[0, 0] * h[1, 1]), np.dot(a, b))
    theta = t.reshape(-1, 1) * angle
    result = x * np.cos(theta) + y * np.sin(theta)
    return result.ravel() if t.ndim == 0 else result
