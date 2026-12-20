"""Run with CPython 3.14.10, NumPy 2.5.1, SciPy 1.18.1, Matplotlib 3.11.1 to record the .expected file."""
import sys
sys.tracebacklimit = 0
import numpy as np
from scipy.spatial import (Delaunay, ConvexHull, Voronoi, HalfspaceIntersection, tsearch,
                           delaunay_plot_2d, convex_hull_plot_2d, voronoi_plot_2d)


def row(name, fn):
    print("==", name)
    try:
        fn()
    except Exception as e:
        print(type(e).__name__, str(e))


def facets(obj):
    for attr in ("simplices", "neighbors", "equations", "coplanar", "good"):
        print(attr, repr(getattr(obj, attr)))
    if isinstance(obj, Delaunay):
        print(obj.paraboloid_scale, obj.paraboloid_shift)
        print(repr(obj.convex_hull), repr(obj.vertex_to_simplex), obj.vertex_neighbor_vertices)
    else:
        print(repr(obj.vertices), obj.volume, obj.area)


# sp-spatial and the Delaunay examples
def guide():
    points = np.array([[0, 0], [0, 1.1], [1, 0], [1, 1]])
    tri = Delaunay(points)
    i = 1
    print(repr(tri.simplices[i, :]))
    print(repr(points[tri.simplices[i, :]]))
    print(repr(tri.neighbors[i]))
    print(repr(points[tri.simplices[i, 1]]))
    print(repr(tri.simplices), repr(points[tri.simplices]))
    print(tri.equations.tobytes().hex())
    facets(tri)
    p = np.array([(0.1, 0.2), (1.5, 0.5), (0.5, 1.05)])
    print(repr(tri.find_simplex(p)))
    print(repr(tri.simplices[tri.find_simplex(p[[0, 2]])]))
    b = tri.transform[1, :2].dot(np.transpose(p - tri.transform[1, 2]))
    print(repr(np.c_[np.transpose(b), 1 - b.sum(axis=0)]))
    print(repr(tri.transform), repr(tri.lift_points(p)), repr(tri.plane_distance(p)))
    print(repr(tsearch(tri, [0.1, 0.2])), repr(tri.find_simplex(p, bruteforce=True)))
    print(repr(tri.find_simplex([[-1e-7, 0.1], [0.2, 0.2]], tol=1e-6)))


def duplicate():
    points = np.array([[0, 0], [0, 1], [1, 0], [1, 1], [1, 1]])
    tri = Delaunay(points)
    print(repr(np.unique(tri.simplices.ravel())))
    print(repr(tri.coplanar))
    facets(tri)
    tri = Delaunay(points, qhull_options="QJ Pp")
    print(repr(points[tri.simplices]))
    facets(tri)


def diagram(vor):
    print(repr(vor.vertices))
    print(vor.regions)
    print(vor.ridge_vertices)
    print(repr(vor.ridge_points))
    print(repr(vor.point_region))
    print(vor.ridge_dict)


def visible():
    generators = np.array([[.2, .2], [.2, .4], [.4, .4], [.4, .2], [.3, .6]])
    hull = ConvexHull(points=generators, qhull_options="QG4")
    print(hull.simplices)
    print(hull.good)
    facets(hull)
    facets(ConvexHull(generators, qhull_options="QG-4 Qc"))


spaces = np.array([[-1, 0., 0.], [0., -1., 0.], [2., 1., -4.], [-0.5, 1., -2.]])


def intersection():
    hs = HalfspaceIntersection(spaces, np.array([.5, .5]))
    print(hs.ndim, hs.nineq, hs.dual_facets, repr(hs.dual_vertices))
    print(hs.dual_volume, hs.dual_area)
    print(repr(hs.dual_points), repr(hs.dual_equations), repr(hs.intersections))
    print(repr(hs.min_bound), repr(hs.max_bound))


grid = np.array([[0, 0], [0, 1], [0, 2], [1, 0], [1, 1], [1, 2], [2, 0], [2, 1], [2, 2]])
cloud = [[0, 0, 0], [1, 0, 0], [0, 2, 0], [0, 0, 3], [2, 2, 2], [.4, .5, .3]]
sites = [[0, 0], [0, 2], [2, 0], [3, 3], [.5, .5]]
def scaled():
    p = np.array([[0., 0], [2, 0], [0, 3], [2, 3], [1, 2]])
    hull = ConvexHull(p, qhull_options="Qbb")
    print(repr(p), repr(hull.points), repr(hull.max_bound))
    facets(hull)


def error(fn):
    # The diagnostic trailer includes a run ID and unordered options.
    try:
        fn()
    except Exception as e:
        print(type(e).__name__, str(e).splitlines()[0])


def cube():
    halfspaces = np.column_stack([np.vstack([np.eye(3), -np.eye(3)]), -np.ones(6)])
    h = HalfspaceIntersection(halfspaces, np.zeros(3), qhull_options="Qx")
    print(h.dual_facets, repr(h.dual_vertices), repr(h.intersections))
    facets(ConvexHull(h.intersections, qhull_options="Qc"))


row("guide", guide)
row("coplanar", duplicate)
row("visible", visible)
row("grid", lambda: diagram(Voronoi(grid)))
row("halfspaces", intersection)
row("3D hull", lambda: facets(ConvexHull(cloud, qhull_options="Qx Qt")))
row("3D delaunay", lambda: facets(Delaunay(cloud)))
row("3D voronoi", lambda: diagram(Voronoi(cloud)))
row("furthest", lambda: diagram(Voronoi(sites, furthest_site=True)))
row("upper", lambda: facets(Delaunay(sites, furthest_site=True)))
row("explicit", lambda: facets(Delaunay(sites, qhull_options="Qbb Qc Qz Q12")))
row("Qbb in place", scaled)
row("cube", cube)
row("too few", lambda: error(lambda: Delaunay([[0, 0], [1, 1]])))
row("flat", lambda: error(lambda: ConvexHull([[0, 0], [1, 1], [2, 2]])))
row("infeasible", lambda: error(lambda: HalfspaceIntersection(spaces, np.array([0., 0.]))))
row("bad QG", lambda: error(lambda: ConvexHull(sites, qhull_options="QG8")))
row("wrong hull rank", lambda: ConvexHull([1, 2, 3]))
row("wrong input rank", lambda: Delaunay([1, 2, 3]))
row("wrong dimension", lambda: Voronoi([[1], [2], [3]]))
row("wrong query", lambda: Delaunay(grid).find_simplex([0.]))
row("wrong plane", lambda: Delaunay(grid).plane_distance(np.array([0.])))
row("wrong feasible", lambda: HalfspaceIntersection(spaces, np.array([0.])))
row("closed", lambda: ConvexHull(grid).add_points([[10, 1]]))
row("3D plot", lambda: delaunay_plot_2d(Delaunay(cloud)))
row("3D hull plot", lambda: convex_hull_plot_2d(ConvexHull(cloud)))
row("3D diagram plot", lambda: voronoi_plot_2d(Voronoi(cloud)))


def draw(fn, obj, **kw):
    import matplotlib.pyplot as plt
    fig, ax = plt.subplots()
    collections, edges = [], []
    triplot = ax.triplot
    def record_tri(*args, **kwargs):
        lines = triplot(*args, **kwargs)
        edges.extend(lines)
        return lines
    ax.triplot = record_tri
    add = ax.add_collection
    def record(collection):
        collections.append(collection)
        return add(collection)
    ax.add_collection = record
    print(fn(obj, ax=ax, **kw) is fig, len(collections))
    if isinstance(obj, Delaunay):
        print(np.asarray(edges[0].get_xdata()).tolist(), np.asarray(edges[0].get_ydata()).tolist())
    print(list(map(float, ax.get_xlim())), list(map(float, ax.get_ylim())))
    for collection in collections:
        print(np.asarray(collection.get_segments()).round(6).tolist())
    plt.close(fig)


row("tri plot", lambda: draw(delaunay_plot_2d, Delaunay(sites)))
row("hull plot", lambda: draw(convex_hull_plot_2d, ConvexHull(sites)))
row("vor plot", lambda: draw(voronoi_plot_2d, Voronoi(grid), show_points=False,
                            show_vertices=False, line_colors="r", line_width=2, line_alpha=.8))
row("new axes", lambda: print(len(voronoi_plot_2d(Voronoi(grid), point_size=6).axes)))


def ordered_cloud():
    # Check every index in traversal order, and the unrounded floating-point bytes.
    p = np.random.default_rng(15).random((7, 5))
    tri = Delaunay(p)
    print(repr(tri.simplices), repr(tri.neighbors))
    print(tri.equations.tobytes().hex())
    vor = Voronoi(p)
    print(vor.vertices.tobytes().hex())
    print(vor.regions, vor.ridge_vertices, repr(vor.ridge_points))


row("5D ordered cloud", ordered_cloud)
row("duplicate regions", lambda: diagram(Voronoi([[0, 0], [0, 1], [1, 1], [1, 0],
                                                   [0, 0], [.5, .5], [.5, .5]])))


def lattice(n):
    return [[x, y, z] for z in range(n) for y in range(n) for x in range(n)]


def lattice_simplices():
    from hashlib import sha256
    for n in (3, 4):
        t = Delaunay(lattice(n))
        print(n, t.nsimplex, t.simplices[0].tolist())
        print(sha256(t.simplices.tobytes() + t.neighbors.tobytes()).hexdigest())


def lattice_regions():
    from hashlib import sha256
    for n in (3, 4):
        v = Voronoi(lattice(n))
        print(n, v.ridge_points[0].tolist(), v.point_region[0], v.ridge_vertices[19])
        print(sha256(v.ridge_points.tobytes() + v.point_region.tobytes()
                     + repr((v.ridge_vertices, v.regions)).encode()).hexdigest())


def locate_vertices():
    p = [[0, 0], [101, 100], [102, 101]]
    t = Delaunay(p)
    print(t.transform.tolist())
    print(t.find_simplex(p), t.find_simplex(p, bruteforce=True), tsearch(t, p))
    p = [[0, 0], [3, 1], [3, 0]]
    t = Delaunay(p)
    for brute in (False, True):
        print(t.find_simplex(p, bruteforce=brute, tol=0))
        print(t.find_simplex([[-1e-14, 0], [-3e-14, 0]], bruteforce=brute))
        print(t.find_simplex(p + [[2, .25]], bruteforce=brute, tol=-1e-7))
    # A degenerate neighbor admits the broader tolerance across its face.
    t = Delaunay(lattice(3))
    x = [1.000000001, 0.33333333266666665, 1.3333333336666666]
    print(t.find_simplex(x, bruteforce=True), t.find_simplex(x, bruteforce=True, tol=0))
    # A multiply-add close to a halfway point in the triangular solve.
    t = Delaunay([[1, 6, 1, 2], [4, 4, 1, 4], [2, 5, 4, 1], [1, 6, 4, 6], [3, 5, 2, 1]])
    print(t.transform.tolist())


def triangles():
    import matplotlib.pyplot as plt
    fig, ax = plt.subplots()
    x, y = [0, 1, 0], [0, 0, 1]
    error(lambda: plt.triplot(x, y, [[0, 1, -1]]))
    error(lambda: plt.triplot(x, y, [[0, 1, 3]]))
    error(lambda: plt.triplot(x, y + [9], [[0, 1, 2]]))
    lines = plt.triplot(x, y, [[0., 1., 2.]])
    print(len(lines), np.asarray(lines[0].get_xdata()).tolist())
    plt.close(fig)


def properties():
    p = [[0, 0], [1, 0], [0, 1]]
    h = HalfspaceIntersection(np.array([[-1., 0, 0], [0, -1, 0], [1, 1, -1]]),
                              np.array([.25, .25]))
    for obj, names in [(ConvexHull(p), ("points", "vertices")),
                       (h, ("halfspaces", "dual_vertices")),
                       (Voronoi(p), ("points", "ridge_dict")),
                       (Delaunay(p), ("points", "transform", "convex_hull",
                                      "vertex_to_simplex", "vertex_neighbor_vertices"))]:
        for name in names:
            error(lambda: setattr(obj, name, None))


row("lattice simplices", lattice_simplices)
row("lattice regions", lattice_regions)
row("locate vertices", locate_vertices)
row("explicit triangles", triangles)
row("read-only properties", properties)


def simplex_vertices():
    from hashlib import sha256
    for seed, n, d in ((44, 7, 6), (7, 10, 7), (15, 9, 8)):
        p = np.random.default_rng(seed).random((n, d))
        t = Delaunay(p)
        print(d, sha256(t.transform.tobytes()).hexdigest())
        print(t.find_simplex(p), t.find_simplex(p, bruteforce=True), tsearch(t, p))
        print(t.find_simplex(p[0]), t.find_simplex(p[0], bruteforce=True))


def simplex_faces():
    from hashlib import sha256
    rng = np.random.default_rng(19)
    p = rng.random((11, 6))
    t = Delaunay(p)
    vertices = p[t.simplices[:10]]
    print(sha256(t.transform.tobytes()).hexdigest())
    for x in (vertices.mean(axis=1), vertices[:, :2].mean(axis=1),
              vertices[:, 1:].mean(axis=1), rng.random((11, 6))):
        for brute in (False, True):
            print(t.find_simplex(x, bruteforce=brute).tolist())


def simplex_panels():
    from hashlib import sha256
    # Exercise recursive LU, the 16-row solve and a short GEMM tail.
    for d in (13, 16, 27):
        p = np.random.default_rng(33).random((d+1, d))
        print(d, sha256(Delaunay(p).transform.tobytes()).hexdigest())


def simplex_condition():
    # Straddle the reciprocal condition threshold. The first simplex
    # passes the estimator even though the direct inverse norm rejects it.
    for scale in (2e-12, 1e-12):
        p = np.random.default_rng(15).random((4, 3))
        p[:, -2:] *= scale
        t = Delaunay(p)
        print(np.isnan(t.transform).sum(), t.find_simplex(p), t.find_simplex(p, bruteforce=True))


row("simplex vertices", simplex_vertices)
row("simplex faces", simplex_faces)
row("simplex panels", simplex_panels)
row("simplex reciprocal condition", simplex_condition)
