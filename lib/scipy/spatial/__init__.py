"""Spatial distances, nearest neighbours, transformations and Qhull geometry."""

from . import distance
from ._kdtree import KDTree, cKDTree
from ._geometry import distance_matrix, minkowski_distance, minkowski_distance_p, procrustes, geometric_slerp


_QHULL = ("ConvexHull", "Delaunay", "HalfspaceIntersection", "QhullError", "Voronoi", "tsearch")
_PLOTS = ("convex_hull_plot_2d", "delaunay_plot_2d", "voronoi_plot_2d")
__all__ = ("distance", "KDTree", "cKDTree", "distance_matrix", "minkowski_distance",
           "minkowski_distance_p", "procrustes", "geometric_slerp") + _QHULL + _PLOTS


def __dir__():
    return sorted(set(globals()).union(__all__))


def __getattr__(name):
    if name in _QHULL:
        from . import _qhull as module
    elif name in _PLOTS:
        from . import _plotutils as module
    else:
        from scipy import _missing
        raise _missing("module 'scipy.spatial' has no attribute %r" % name, name, __name__)
    value = getattr(module, name)
    globals()[name] = value
    return value


try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
