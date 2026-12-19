"""Spatial distances, nearest neighbours and geometric transformations."""

from . import distance
from ._kdtree import KDTree, cKDTree
from ._geometry import distance_matrix, minkowski_distance, minkowski_distance_p, procrustes, geometric_slerp
