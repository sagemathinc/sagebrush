"""Modular symbols for Gamma_0(N), weight 2, sign +1 or a specified sign (sagebrush.modsym)."""

from ._farey import _integer, _level

from ._engine import call

_P = 67108859


def _exact(d):
    if "error" in d:
        return d
    d = dict(d)
    d["charpoly"] = [int(c) for c in d["charpoly"]]
    return d


def hecke_charpoly(n, q, p=_P, threads=0):
    """The charpoly of T_q mod p, with dimension and timings."""
    return call("hecke_charpoly", n=int(n), q=int(q), p=int(p))


def charpoly_exact(n, q, threads=0):
    """T_q's characteristic polynomial over Z (constant term first), proven
    by CRT with a coefficient bound: status, checks."""
    return _exact(call("charpoly_exact", n=int(n), q=int(q)))


def batch_exact(levels, q, threads=0):
    return [_exact(d) for d in call("batch_exact", levels=[int(n) for n in levels], q=int(q))]


def level_data(n):
    """psi(N), genus, cusps, Eisenstein dimension and dimension."""
    return call("level_data", n=int(n))


def commute(n, q, r, p=_P, threads=0):
    return call("commute", n=int(n), q=int(q), r=int(r), p=int(p))


def estimate(n, q):
    """Predicted dimension, primes, bytes and seconds, without computing."""
    return call("estimate", n=int(n), q=int(q))


def rational_newforms(n, bound=1000, threads=0, details=False):
    """The rational newforms of level N: a list of [(p, a_p)] for primes
    p <= bound not dividing N.  Computed modulo a prime and checked, not
    proven: every a_p is within the Hasse bound and the computation modulo a
    second prime gives the same newforms (otherwise ValueError).  With
    details=True, a dict: forms, status ("checked") and checks."""
    r = call("rational_newforms", n=int(n), bound=int(bound), details=bool(details))
    if details:
        r["forms"] = [[tuple(t) for t in f] for f in r["forms"]]
        return r
    return [[tuple(t) for t in f] for f in r]


def _farey_inverse(n, sign, kept, budget):
    return call("_farey_inverse", n=n, sign=sign, kept=kept, budget=budget)


def _farey_sage(n, sign):
    f = call("_farey_sage", n=n, sign=sign)
    f["points"] = [tuple(t) for t in f["points"]]
    return f


def farey_space(n, sign):
    """Weight-two dimension, boundary pairs (gens) and counts t, s, r."""
    return call("farey_space", n=_level(n), sign=_integer(sign))


def farey_coordinates(n, sign):
    """Basis indices and paths in P1List order. For each path (a,b,m),
    add m*x to column j for every (j,x) in terms[a:b]."""
    f = call("farey_coordinates", n=_level(n), sign=_integer(sign))
    for key in ("paths", "terms"):
        f[key] = [tuple(t) for t in f[key]]
    return f


def farey_hecke(n, sign, p):
    """Exact T_p or U_p, with rows in farey_coordinates basis order.

    Deliberately refuse non-integral p. Sage's hecke_matrix may truncate it.
    """
    return call("farey_hecke", n=_level(n), sign=_integer(sign), p=_integer(p))
