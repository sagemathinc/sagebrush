# test_polyhedra_unbounded: recorded deviations from Sage 10.10

Every line of test_polyhedra_unbounded.out is Sage 10.10's, but for the 7 named here. They print numbers of rows, and the computed side of a polyhedron is sorted here (design/sage-deviations.md, "The order of the rows of a polyhedron"). The faces and neighbors are the same.

- Lines 17, 18, 20, 21, 22 and 25: the lists `[f.ambient_V_indices() for f in P.faces(k)]`. Sage begins line 17 with `[(2,), (0,)]`, Sagebrush with `[(0,), (2,)]`. The numbers of the vertices are the same; the order of the faces follows the order of the inequalities.
- Line 54: the rows of `vertex_adjacency_matrix()` and the neighbors of each vertex of `polytopes.hypercube(2)`. The first vertex is (1, -1) in Sage and (-1, -1) in Sagebrush.

With the faces sorted, and the vertices of line 54 taken by their coordinates, all 128 lines are the same in both.
