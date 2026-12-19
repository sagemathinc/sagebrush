"""Weight-2 modular symbols for Gamma0(N), sign +1 or a specified sign (the Rust engine).

The computations release the GIL. For parallel calls, threads=0 uses all cores. Invalid arguments raise ValueError.
"""

from ._native import modsym as _native

farey_space = _native.farey_space
farey_coordinates = _native.farey_coordinates
farey_hecke = _native.farey_hecke
charpoly_exact = _native.charpoly_exact
batch_exact = _native.batch_exact
hecke_charpoly = _native.hecke_charpoly
level_data = _native.level_data
estimate = _native.estimate
commute = _native.commute
rational_newforms = _native.rational_newforms

__all__ = ["farey_space", "farey_coordinates", "farey_hecke", "charpoly_exact", "batch_exact", "hecke_charpoly", "level_data", "estimate", "commute", "rational_newforms"]
