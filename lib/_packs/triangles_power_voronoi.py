"""Voronoi and power diagrams in the plane, over the kernels of engine/algo-triangles-power-voronoi: `plane` for
scipy.spatial.Voronoi (lib/scipy/spatial/_voronoi.py), `power_diagram` and `lloyd` for diagrams with weights and a window."""

from collections import namedtuple
from math import frexp

import numpy as np
import _algos

FLAT = -13
_ERRORS = {-10: "the sites, the weights and the window must be finite",
           -11: "there must be one weight for each site",
           -12: "the window must be a convex polygon with an area",
           FLAT: "the sites lie on one line",
           -14: "too many sites, or too many corners of the window"}


def _bits(points, weights=None):
    """how long the numbers are at most as integers over one power of two (the weights' roots), for the kernel's need"""
    def ends(x):
        # 2^low divides all numbers, and all are below 2^top
        x = np.abs(x[x != 0])
        return (frexp(x.min())[1] - 53, frexp(x.max())[1]) if x.size else (0, 0)
    low, top = ends(points)
    if weights is not None:
        a, b = ends(weights)
        low, top = min(low, a // 2), max(top, (b + 1) // 2)
    elif top - low > 60 and abs(top) < 900:
        # most data are whole numbers of 60 bits all the same, random numbers of NumPy's for instance
        x = points * 2.0 ** (60 - top)
        if (x == np.rint(x)).all():
            return 60
    return top - low


def _call(kernel, arrays, numbers):
    got = _algos.call("triangles", kernel, arrays, numbers)
    if type(got) is int and got not in _ERRORS:
        raise RuntimeError("Sagebrush's Voronoi kernel stopped at a state that should not occur; please report the points")
    return got


def plane(points, join=True):
    """the Voronoi diagram of a C-contiguous (n, 2) float64 array of finite points, or FLAT when they lie on one line:
    vertices, ridges (pairs of points) with their two ends, the starts of the points' regions among the corners, the corners
    counterclockwise, and each point's owner, the first point at its place, whose region it shares; -1 is the vertex at
    infinity.  join: vertices that the coordinates' last digits can keep apart are one, by the rule
    of SPEC.md, section 10."""
    n = len(points)
    if n < 3:
        return FLAT
    got = _call("power_voronoi_plane", (points,), (n, bool(join), _bits(points)))
    if type(got) is int:
        if got == FLAT:
            return got
        raise ValueError(_ERRORS[got])
    vertices, ridges, ends, starts, corners, owner = got
    return vertices, ridges.astype(np.int32), ends.astype(np.int32), starts, corners.astype(np.int32), owner


CELL, DUPLICATE, HIDDEN, OUTSIDE = range(4)

PowerDiagram = namedtuple("PowerDiagram", "starts corners sides status owner area centroid moment neighbors")


def power_diagram(sites, weights=None, window=(0.0, 0.0, 1.0, 1.0)):
    """The power diagram of sites in the plane, clipped to a convex window; without weights the Voronoi diagram.

    The cell of site i is where |x - sites[i]|^2 - weights[i] is least.  window: (xmin, ymin, xmax, ymax), or the corners of a
    convex polygon in order.  What bounds a cell is decided exactly, and each corner is the nearest float64.

    The result: corners[starts[i]:starts[i + 1]] are the corners of cell i, counterclockwise, and sides, beside them, what lies
    beyond the side that starts there: site j, or -1 - e for side e of the window (of a box: bottom, right, top, left).
    status: CELL; DUPLICATE, at the place of site owner[i], which has a larger weight or comes first; HIDDEN, no cell even
    without the window; OUTSIDE, none in it.  area, centroid, moment (of |x - sites[i]|^2 over the cell; nan for no cell), and
    neighbors, the pairs i < j of cells with a common side."""
    sites = np.ascontiguousarray(sites, dtype=np.float64)
    if sites.size == 0 and sites.ndim < 3:
        sites = sites.reshape(0, 2)
    if sites.ndim != 2 or sites.shape[1] != 2:
        raise ValueError("sites must be an array of shape (n, 2)")
    n = len(sites)
    if weights is not None:
        weights = np.ascontiguousarray(weights, dtype=np.float64)
        if weights.shape != (n,):
            raise ValueError(_ERRORS[-11])
    window = np.ascontiguousarray(window, dtype=np.float64)
    if window.shape == (4,):
        x0, y0, x1, y1 = window.tolist()
        if x0 >= x1 or y0 >= y1:
            raise ValueError("the window must have xmin < xmax and ymin < ymax")
        window = np.array([[x0, y0], [x1, y0], [x1, y1], [x0, y1]])
    if window.ndim != 2 or window.shape[1] != 2:
        raise ValueError("window must be (xmin, ymin, xmax, ymax) or an array of corners of shape (m, 2)")
    if not (np.isfinite(sites).all() and np.isfinite(window).all() and (weights is None or np.isfinite(weights).all())):
        raise ValueError(_ERRORS[-10])
    bits = _bits(np.concatenate([sites.ravel(), window.ravel()]), weights)
    got = _call("power_voronoi", (sites, weights if n else None, window), (n, len(window), bits))
    if type(got) is int:
        raise ValueError(_ERRORS[got])
    starts, corners, sides, status, owner, measures, pairs = got
    sides = sides.astype(np.int64)
    return PowerDiagram(starts.astype(np.int64), corners, np.where(sides < n, sides, n - 1 - sides), status.astype(np.int64),
                        owner.astype(np.int64), measures[:, 0].copy(), measures[:, 1:3].copy(), measures[:, 3].copy(),
                        pairs.astype(np.int64))


def lloyd(sites, weights=None, window=(0.0, 0.0, 1.0, 1.0)):
    """One step of Lloyd's iteration: each site moved to the centroid of its cell in the window; one without a cell stays."""
    d = power_diagram(sites, weights, window)
    sites = np.array(sites, dtype=np.float64).reshape(-1, 2)
    there = d.status == CELL
    sites[there] = d.centroid[there]
    return sites
