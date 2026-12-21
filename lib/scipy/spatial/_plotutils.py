"""2-D plotting helpers adapted from SciPy 1.18.1 spatial/_plotutils.py."""
import numpy as np


def _axes(points, ax, name):
    if points.shape[1] != 2:
        raise ValueError(name + " is not 2-D")
    if ax is None:
        import matplotlib.pyplot as plt
        ax = plt.figure().gca()
    return ax


def _finish(ax, points):
    lo, hi = points.min(axis=0), points.max(axis=0)
    margin = 0.1 * (hi - lo)
    ax.set_xlim(lo[0] - margin[0], hi[0] + margin[0])
    ax.set_ylim(lo[1] - margin[1], hi[1] + margin[1])
    return ax.figure


def delaunay_plot_2d(tri, ax=None):
    """Draw the points and each edge once."""
    p = tri.points
    ax = _axes(p, ax, "Delaunay triangulation")
    ax.plot(p[:, 0], p[:, 1], "o")
    ax.triplot(p[:, 0], p[:, 1], tri.simplices.copy())
    return _finish(ax, p)


def convex_hull_plot_2d(hull, ax=None):
    """Draw a convex hull and its input points."""
    from matplotlib.collections import LineCollection
    p = hull.points
    ax = _axes(p, ax, "Convex hull")
    ax.plot(p[:, 0], p[:, 1], "o")
    ax.add_collection(LineCollection([p[s] for s in hull.simplices], colors="k", linestyle="solid"))
    return _finish(ax, p)


def voronoi_plot_2d(vor, ax=None, **kw):
    """Draw finite ridges as solid lines and infinite ridges as dashed rays."""
    from matplotlib.collections import LineCollection
    p = vor.points
    ax = _axes(p, ax, "Voronoi diagram")
    if kw.get("show_points", True):
        sizes = {"markersize": kw["point_size"]} if "point_size" in kw else {}
        ax.plot(p[:, 0], p[:, 1], ".", **sizes)
    if kw.get("show_vertices", True):
        ax.plot(vor.vertices[:, 0], vor.vertices[:, 1], "o")
    center = p.mean(axis=0)
    span = p.max(axis=0) - p.min(axis=0)
    finite, rays = [], []
    for pair, ridge in zip(vor.ridge_points, vor.ridge_vertices):
        if -1 not in ridge:
            finite.append(vor.vertices[ridge])
            continue
        origin = vor.vertices[max(ridge)]
        a, b = p[pair]
        t = (b - a) / np.linalg.norm(b - a)
        normal = np.array([-t[1], t[0]])
        direction = np.sign(np.dot((a+b)*0.5 - center, normal)) * normal
        if vor.furthest_site:
            direction = -direction
        far = origin + direction * span.max() * abs(span.max() / span.min())
        rays.append([origin, far])
    for segments, style in ((finite, "solid"), (rays, "dashed")):
        ax.add_collection(LineCollection(segments, colors=kw.get("line_colors", "k"),
                                         lw=kw.get("line_width", 1.0),
                                         alpha=kw.get("line_alpha", 1.0), linestyle=style))
    return _finish(ax, p)
