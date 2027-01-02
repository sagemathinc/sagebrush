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


def _blocks(p, tol, rtype):
    """The poles, those in a row within tol of the first of them being one, and how often each occurs."""
    reduce = _reducer(rtype)
    blocks = []
    for v in p:
        if blocks and abs(v - blocks[-1][0]) <= tol:
            blocks[-1].append(v)
        else:
            blocks.append([v])
    return [reduce(b) for b in blocks], [len(b) for b in blocks]


def _together(r, p, k, tol, rtype, turn):
    """The quotient of polynomials, highest power of s first; turn(c) puts what is added into that order."""
    r, p = np.atleast_1d(r), np.atleast_1d(p)
    if len(r) != len(p):
        raise ValueError("r and p must have the same length")  # (our own message: SciPy has none here)
    poles, times = _blocks(p, tol, rtype)
    # the products of the factors before and after each pole's own
    before, after = [np.array([1])], [np.array([1])]
    for pole, m in zip(poles, times):
        before.append(before[-1])
        for _ in range(m):
            before[-1] = np.polymul(before[-1], np.array([1, -pole]))
    for pole, m in zip(poles[:0:-1], times[:0:-1]):
        after.append(after[-1])
        for _ in range(m):
            after[-1] = np.polymul(after[-1], np.array([1, -pole]))
    den = before[-1]
    num = np.polymul(turn(k), turn(den)) if len(k) else np.array([0])
    at = 0
    for i, (pole, m) in enumerate(zip(poles, times)):
        others = np.polymul(before[i], after[len(poles) - 1 - i])
        for j in range(m, 0, -1):  # r[at + j - 1] belongs to the pole's j-th power
            num = np.polyadd(num, r[at + j - 1] * turn(others))
            others = np.polymul(others, np.array([1, -pole]))
        at += m
    return turn(num), den


def invres(r, p, k, tol=1e-3, rtype="avg"):
    """The polynomials b and a, highest power first, with the partial fractions r, p and k: the inverse of residue.
    Poles in a row within tol of the first of them are taken as one pole of that multiplicity: their mean ('avg'), the least
    ('min') or the greatest of them ('max'), as rtype says; SciPy 1.18.1 keeps the first whatever rtype is.  tol=0 keeps
    poles apart that aren't equal."""
    return _together(r, p, np.trim_zeros(np.atleast_1d(k), "f"), tol, rtype, lambda c: c)


def invresz(r, p, k, tol=1e-3, rtype="avg"):
    """The polynomials b and a, coefficients of z**0, z**-1, ..., with the partial fractions r, p and k: the inverse of
    residuez.  Poles in a row within tol of the first of them are taken as one pole of that multiplicity: their mean ('avg'),
    the least ('min') or the greatest of them ('max'), as rtype says; SciPy 1.18.1 keeps the first whatever rtype is.  tol=0
    keeps poles apart that aren't equal."""
    return _together(r, p, np.trim_zeros(np.atleast_1d(k), "b"), tol, rtype, lambda c: c[::-1])
