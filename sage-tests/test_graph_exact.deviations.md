# Where test_graph_exact.sage differs from Sage 10.9 on purpose

Its expected output is Sagebrush's own; each row's comment has the argument.

- `minimum_outdegree_orientation(use_edge_labels=True)`: the largest load is the least possible for exact weights of any
  size and sign, checked against all orientations. Sage's GLPK fails on `10^400` and on `+Infinity`, and rounds.
- `distance(..., by_weight=True)` adds exact weights exactly (`5/6`, `sqrt(2) + 1`). A residue such as `Mod(3, 8)` counts
  as its lift; Sage raises TypeError on adding one.
- A negative weight that no path from the start can reach is no error.
- `Graph(D, multiedges=True)` of a digraph with edges both ways keeps both; Sage keeps the last.
- `DiGraph('A_')` has the loop its dig6 string says; Sage refuses the string unless loops=True is given.
- The curves of parallel edges in a picture are Sagebrush's own (`bend`), so there is no row of Sage's for them.
- A copy of a graph (`copy`, `relabel(inplace=False)`, `Graph(G)`, ...) lists parallel edges with labels in the order of
  the original, newest first, and `delete_edge(u, v)` deletes the same edge in both. Sage reverses them in every copy, so
  there the copy loses another edge than the original.
- The default root of `DiGraph.spanning_trees_count` is Sage's where the integers among the vertices are below 10 or below
  the number of vertices: the first vertex that is no such integer, else the least one. From there on Sage's own order
  depends on the storage it has reserved: `DiGraph([(15, 0), (0, 1)] + [(0, k) for k in range(2, 15)])` has the root 0
  (0 trees); Sage takes 15 (1 tree). Give `root_vertex` to be sure. The same order says which label is left of two
  opposite arrows in `Graph(D)` and `D.to_undirected()` (that of the later tail); between a string and an integer that
  can be Sage's other one.
- `Sandpile(D).dict()` of a weighted digraph has no entry for an arrow that is not there; Sage has one of weight 0 where
  the opposite arrow is there.
- `Sandpile` refuses a weight that is no integer; Sage computes with it (a group of order 1/2).
- `data_structure='dense'` and `sparse=False` change nothing, so such a graph can have multiple edges (Sage: RuntimeError).
- `get_pos()` is a copy of the positions; in Sage changing it moves the vertices.
