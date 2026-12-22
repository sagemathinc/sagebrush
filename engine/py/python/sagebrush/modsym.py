"""Weight-2 modular symbols for Gamma0(N), sign +1 or a specified sign (the Rust engine).

The computations release the GIL. For parallel calls, threads=0 uses all cores. Invalid arguments raise ValueError.
"""

from ._native import modsym as _native
from ._farey import _integer, _level

_farey_sage = _native._farey_sage
_farey_inverse = _native._farey_inverse


def farey_space(n, sign):
    """Weight-two dimension, boundary pairs (gens) and counts t, s, r."""
    return _native.farey_space(_level(n), _integer(sign))


def farey_coordinates(n, sign):
    """Basis indices and paths in P1List order. For each path (a,b,m),
    add m*x to column j for every (j,x) in terms[a:b]."""
    return _native.farey_coordinates(_level(n), _integer(sign))


def farey_hecke(n, sign, p):
    """Exact T_p or U_p, with rows in farey_coordinates basis order.

    Deliberately refuse non-integral p. Sage's hecke_matrix may truncate it.
    """
    return _native.farey_hecke(_level(n), _integer(sign), _integer(p))


charpoly_exact = _native.charpoly_exact
batch_exact = _native.batch_exact
hecke_charpoly = _native.hecke_charpoly
level_data = _native.level_data
estimate = _native.estimate
commute = _native.commute
rational_newforms = _native.rational_newforms

__all__ = ["farey_space", "farey_coordinates", "farey_hecke", "charpoly_exact", "batch_exact", "hecke_charpoly", "level_data", "estimate", "commute", "rational_newforms"]
