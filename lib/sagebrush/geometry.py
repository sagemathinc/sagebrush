__doc__ = """Computational geometry with exact decisions: which side, which circle, polygons cut into triangles, weighted cells.

    from sagebrush.geometry import orient2d, triangulate_polygon
    orient2d([0, 0], [1, 0], [0, 1])                             # 1: counterclockwise
    triangles, neighbors = triangulate_polygon([[[0, 0], [4, 0], [4, 4], [0, 4]], [[1, 1], [2, 1], [1, 2]]])

    orient2d, orient3d    on which side of a line or plane a point is: the sign of the exact determinant
    incircle, insphere    whether a point is inside the circle or sphere through others
    triangulate_polygon   the triangles of a polygon with holes, a constrained Delaunay triangulation
    power_diagram         the cells of weighted points in a window (a Voronoi diagram without weights), with their areas and centroids
    lloyd                 one step of Lloyd's iteration, which spreads points evenly
    minkowski_sum         the sum of two convex polygons or polytopes

Delaunay triangulations, convex hulls, Voronoi diagrams and intersections of half-spaces are in scipy.spatial.

Each is also in `sagebrush` itself: sagebrush.orient2d.  Each has its own help, help(sagebrush.geometry.orient2d).
"""

from _sagebrush_homes import subject as _subject

# (a function comes from its file in lib/_packs, and its kernel, at the first use)
__all__, __getattr__, __dir__ = _subject("sagebrush.geometry")
