"""Spatial distances, nearest neighbours, triangulations, convex hulls, Voronoi diagrams and geometric transformations."""

from . import distance
from ._kdtree import KDTree, cKDTree
from ._qhull import Delaunay, HalfspaceIntersection, QhullError, tsearch
from ._hull import ConvexHull
from ._voronoi import Voronoi
from ._plotutils import convex_hull_plot_2d, delaunay_plot_2d, voronoi_plot_2d
from ._geometry import distance_matrix, minkowski_distance, minkowski_distance_p, procrustes, geometric_slerp


try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
