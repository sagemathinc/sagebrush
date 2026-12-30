"""Pictures of scipy.spatial's hulls, triangulations and Voronoi diagrams in the plane (matplotlib is imported when one is drawn)."""

import numpy as np


def _axes(ax):
    import matplotlib.pyplot as plt
    return plt.figure().gca() if ax is None else ax


def _limits(ax, points):
    low, high = points.min(axis=0), points.max(axis=0)
    edge = 0.1 * (high - low)
    ax.set_xlim(low[0] - edge[0], high[0] + edge[0])
    ax.set_ylim(low[1] - edge[1], high[1] + edge[1])
    return ax.figure


def delaunay_plot_2d(tri, ax=None):
    """Draw a Delaunay triangulation of the plane, its points and its edges, on the axes ax or on new ones; returns the figure."""
    if tri.points.shape[1] != 2:
        raise ValueError("Delaunay triangulation is not 2-D")
    from matplotlib.collections import LineCollection
    ax = _axes(ax)
    ax.plot(tri.points[:, 0], tri.points[:, 1], "o")
    edges = np.unique(np.sort(tri.simplices[:, [0, 1, 1, 2, 2, 0]].reshape(-1, 2), axis=1), axis=0)
    ax.add_collection(LineCollection(list(tri.points[edges])))
    return _limits(ax, tri.points)


def convex_hull_plot_2d(hull, ax=None):
    """Draw a hull in the plane, its points and its edges, on the axes ax or on new ones; returns the figure."""
    if hull.points.shape[1] != 2:
        raise ValueError("Convex hull is not 2-D")
    from matplotlib.collections import LineCollection
    ax = _axes(ax)
    ax.plot(hull.points[:, 0], hull.points[:, 1], "o")
    ax.add_collection(LineCollection([hull.points[s] for s in hull.simplices], colors="k", linestyle="solid"))
    return _limits(ax, hull.points)


def voronoi_plot_2d(vor, ax=None, *, show_points=True, show_vertices=True, line_colors="k", line_width=1.0, line_alpha=1.0,
                    point_size=None):
    """Draw a Voronoi diagram of the plane on the axes ax or on new ones: points, vertices, ridges, and dashed, as far as the
    picture needs, those that go to infinity.  Returns the figure."""
    if vor.points.shape[1] != 2:
        raise ValueError("Voronoi diagram is not 2-D")
    from matplotlib.collections import LineCollection
    ax = _axes(ax)
    points = vor.points
    if show_points:
        ax.plot(points[:, 0], points[:, 1], ".", **({} if point_size is None else {"markersize": point_size}))
    if show_vertices:
        ax.plot(vor.vertices[:, 0], vor.vertices[:, 1], "o")
    middle, spread = points.mean(axis=0), np.ptp(points, axis=0)
    bounded, rays = [], []
    for (i, j), (a, b) in zip(vor.ridge_points.tolist(), vor.ridge_vertices):
        end = vor.vertices[b]
        if a >= 0:
            bounded.append([vor.vertices[a], end])
            continue
        # a ray runs along the bisector, away from the other points
        along = points[j] - points[i]
        out = np.array([-along[1], along[0]]) / np.hypot(*along)
        if np.dot((points[i] + points[j]) / 2 - middle, out) < 0:
            out = -out
        rays.append([end, end + out * (1.5 * spread.max() + np.hypot(*(end - middle)))])
    style = {"colors": line_colors, "lw": line_width, "alpha": line_alpha}
    ax.add_collection(LineCollection(bounded, linestyle="solid", **style))
    ax.add_collection(LineCollection(rays, linestyle="dashed", **style))
    return _limits(ax, points)
