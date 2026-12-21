"""Spatial distances, nearest neighbours and geometric transformations."""

from . import distance
from ._kdtree import KDTree, cKDTree
from ._geometry import distance_matrix, minkowski_distance, minkowski_distance_p, procrustes, geometric_slerp


try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
