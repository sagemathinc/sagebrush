"""scipy.signal's partial fractions: the arguments, rules and messages of SciPy 1.18.1's signal/_signaltools.py (BSD-3-Clause, see
NOTICE.md).  The expansion itself is a kernel's (lib/_packs/transforms_laplace_inversion.py says how it differs); unique_roots needs none."""

import numpy as np


def _reducer(rtype):
    if rtype in ("max", "maximum"):
        return np.max
    if rtype in ("min", "minimum"):
        return np.min
    if rtype in ("avg", "mean"):
        return np.mean
    raise ValueError("`rtype` must be one of {'max', 'maximum', 'min', 'minimum', 'avg', 'mean'}")


def _groups(p, tol):
    """The positions of the values within tol of the first one left, again and again."""
    tol = float(tol)
    if np.isnan(tol):
        raise ValueError("tol must not be NaN")  # (SciPy gives numbers that it never set)
    x, y = np.real(p).astype(float), np.imag(p).astype(float)
    left, out = np.ones(len(p), bool), []
    for i in range(len(p)):
        if left[i]:
            g = np.flatnonzero(left & ((x - x[i]) ** 2 + (y - y[i]) ** 2 <= tol * tol))
            left[g] = False
            out.append(g)
    return out


def unique_roots(p, tol=1e-3, rtype="min"):
    """The distinct values of p and how often each occurs, those within tol of each other being one."""
    reduce = _reducer(rtype)
    p = np.asarray(p)
    points = np.empty((len(p), 2))
    points[:, 0], points[:, 1] = np.real(p), np.imag(p)
    if not np.isfinite(points).all():
        raise ValueError("data must be finite, check for nan or inf values")
    groups = _groups(p, tol)
    return np.asarray([reduce(p[g]) for g in groups]), np.asarray([len(g) for g in groups])


def residue(b, a, tol=1e-3, rtype="avg"):
    """Partial fractions of b(s)/a(s), coefficients highest power first: the residues r, the poles p and the polynomial
    part k.  A pole that occurs m times has m residues in a row, of 1/(s - p) to 1/(s - p)**m."""
    from _packs import transforms_laplace_inversion as side
    return side.residue(b, a, tol, rtype)


def residuez(b, a, tol=1e-3, rtype="avg"):
    """Partial fractions of b(z)/a(z), coefficients of z**0, z**-1, ...: the residues r of 1/(1 - p/z) and its powers, the
    poles p, and the coefficients k of the polynomial part in 1/z."""
    from _packs import transforms_laplace_inversion as side
    return side.residuez(b, a, tol, rtype)
