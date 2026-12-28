"""Partial fractions of rational functions, over a kernel of engine/algo-transforms-laplace-inversion
(engine/algos-transforms/src/laplace_inversion.rs says what it takes).

residue and residuez are scipy.signal's, with SciPy 1.18.1's arguments and results.  They differ on purpose: the poles are the roots of
the given coefficients in double-double arithmetic, where SciPy takes numpy.roots, whose error the residues multiply.  Only the poles'
order and the results' types come from numpy.roots, so that they are SciPy's.
"""


import numpy as np
import _algos

_MOST = ("the partial fractions take poles whose multiplicities add up to at most 960: products of more differences "
         "than that are out of the range of a double")


def _pairs(z):
    """complex numbers as the kernels take them"""
    z = np.asarray(z, dtype=np.complex128).reshape(-1)
    out = np.empty(2 * len(z))
    out[::2], out[1::2] = z.real, z.imag
    return out


def _complex(a):
    a = a.reshape(-1)
    out = np.empty(len(a) // 2, dtype=np.complex128)
    out.real, out.imag = a[::2], a[1::2]
    return out


# ---------------------------------------------------------------- partial fractions

def _fractions(num, den, mult=None, lead=1.0, near=None):
    """The poles, their multiplicities, the coefficients pole by pole and the polynomial part of num/den, by ascending
    powers; den: the coefficients, or with mult the poles.  near: rough values of all roots of the denominator; then also
    the number of the pole that each is.  Or the kernel's error."""
    lead = complex(lead)
    degree = len(den) - 1 if mult is None else sum(mult)
    got = _algos.call("transforms", "partial-fractions",
                      (_pairs(num), _pairs(den), None if mult is None else np.array(mult, dtype=np.uint32),
                       None if near is None else _pairs(near)), (lead.real, lead.imag, degree))
    if type(got) is int:
        return got
    poles, m, c, k, place = got
    return _complex(poles), m.astype(np.int64), _complex(c), _complex(k), place.astype(np.int64)


def _poles(num, den, rough, inverted):
    """The poles of num/den (ascending powers) at the places of the rough ones, which numpy.roots gives (`inverted`:
    their reciprocals), and the fractions with the number of each place's pole; None if the kernel refuses the denominator."""
    got = _fractions(num, den, near=1 / rough if inverted else rough)
    if type(got) is int:
        return rough, None
    at, m, c, k, place = got
    if inverted:
        with np.errstate(all="ignore"):
            at = 1 / at + 0  # (no -0)
    fine = at[place]
    if not np.isfinite(fine).all():
        return rough, None
    return fine, (place, m, c, k)


def _by_size(rough, fine, sign=1):
    """The order of the poles by magnitude, sign * |p| ascending: that of the rough ones, so that poles as large as each
    other (a Butterworth filter's) come in the order they have there, unless the fine ones say another."""
    order = np.argsort(sign * np.abs(rough), kind="stable")
    size = np.abs(fine[order])
    if np.all(sign * (size[1:] - size[:-1]) >= -1e-9 * size[:-1]):
        return order
    return np.argsort(sign * np.abs(fine), kind="stable")


def _known(exact, groups):
    """whether each group holds one pole of the fractions, as often as it occurs"""
    place, m = exact[:2]
    return all(len(set(place[g].tolist())) == 1 and m[place[g[0]]] == len(g) for g in groups)


def _own(exact, groups):
    """the coefficients of the groups' poles"""
    place, m, c, _ = exact
    starts = np.cumsum(m) - m
    return np.concatenate([c[starts[place[g[0]]]:][:len(g)] for g in groups])


def _refused(count):
    if count > 960:
        return NotImplementedError(_MOST)
    return NotImplementedError("the poles, or the coefficients of the partial fractions, are out of the range of a double, "
                               "or two groups of poles have the same mean")


def _expand(b, a, tol, rtype, inverted):
    from scipy.signal._residues import _groups, _reducer
    reduce, tol = _reducer(rtype), float(tol)  # (the arguments' errors first)
    if np.isfinite(a).all() and len(_first(a[::-1])) > 961:
        raise NotImplementedError(_MOST)  # (before numpy.roots, which takes long)
    rough = np._companion_roots(a)  # (and its errors)
    n = len(rough)
    real = not np.iscomplexobj(rough)
    a_up, b_up = (a, b) if inverted else (a[::-1], b[::-1])  # by ascending powers of s, or of 1/z
    known = bool(np.isfinite(b).all())
    fine, exact = _poles(b_up if known else b_up[:0], a_up, rough.astype(complex), inverted) if n else (rough.astype(complex), None)

    def typed(z):
        return z.real.copy() if real and not np.any(z.imag) else z

    if b.size == 0:
        return np.zeros(n), typed(fine[_by_size(rough, fine)]), np.array([])

    def divided():
        """b/a as polynomials: the quotient, in the order of the coefficients, and what is left"""
        if len(b) < len(a):
            return np.empty(0), b
        if inverted:
            k, rest = np.polydiv(b[::-1], a[::-1])
            return k[::-1], rest[::-1]
        return np.polydiv(b, a)

    if n == 0:
        return np.zeros(0, rough.dtype), rough, divided()[0]
    groups = _groups(fine, tol)
    # each group's mean, of real numbers where they are
    means = np.array([reduce(typed(fine[g])) for g in groups], dtype=complex)
    order = _by_size(np.array([reduce(rough[g]) for g in groups]), means)
    groups, means = [groups[i] for i in order], means[order]
    count = np.array([len(g) for g in groups])
    if not known:
        return typed(np.full(n, np.nan, complex)), typed(np.repeat(means, count)), divided()[0]
    if exact is not None and _known(exact, groups):
        means = np.array([fine[g[0]] for g in groups])
        r, k = _own(exact, groups), exact[3]
        if len(b) < len(a):
            k = np.empty(0)
        else:
            k = k if inverted else k[::-1]
            k = k if np.iscomplexobj(b) or np.iscomplexobj(a) else k.real.copy()
    else:
        # the poles as they were put together, or as numpy.roots has them
        k, rest = divided()
        got = _fractions(rest if inverted else rest[::-1], 1 / means if inverted else means, count.tolist(), a_up[-1])
        if type(got) is int:
            raise _refused(n)
        r = got[2]
    if inverted:
        # 1/(x - 1/p)^j = (-p)^j / (1 - p x)^j
        power = np.concatenate([np.arange(1, m + 1) for m in count.tolist()])
        r = r * (-np.repeat(means, count)) ** power + 0
    p = np.repeat(means, count)
    if real and not np.any(p.imag):
        return r.real.copy(), p.real.copy(), k
    return r, p, k


def _coefficients(b, a):
    b, a = np.asarray(b), np.asarray(a)
    kind = complex if np.iscomplexobj(b) or np.iscomplexobj(a) else float
    b, a = np.atleast_1d(b.astype(kind)), np.atleast_1d(a.astype(kind))
    if b.ndim != 1 or a.ndim != 1:
        raise ValueError("Input must be a rank-1 array.")
    return b, a


def _first(c):
    """from the first coefficient that isn't 0 on"""
    at = np.flatnonzero(c)
    return c[at[0]:] if len(at) else c[:0]


def residue(b, a, tol, rtype):
    b, a = _coefficients(b, a)
    b, a = _first(b), _first(a)
    if a.size == 0:
        raise ValueError("Denominator `a` is zero.")
    return _expand(b, a, tol, rtype, False)


def residuez(b, a, tol, rtype):
    b, a = _coefficients(b, a)
    b, a = _first(b[::-1])[::-1], _first(a[::-1])[::-1]
    if a.size == 0:
        raise ValueError("Denominator `a` is zero.")
    if a[0] == 0:
        raise ValueError("First coefficient of determinant `a` must be non-zero.")
    return _expand(b, a, tol, rtype, True)
