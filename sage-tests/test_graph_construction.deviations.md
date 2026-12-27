# Where graphs differ from Sage 10.9 on purpose

Rows left out of test_graph_construction.sage, with the reason.

- `Graph([(0, 1, 1/2), (1, 2, 1/3)]).distance(0, 2, by_weight=True)` is `5/6`; Sage gives the float
  `0.8333333333333333`. The weights are exact, so their sum is (likewise `sqrt(2) + 1`).
- `DiGraph([[0, 1, 2], [(2, 1, -1)]], format='vertices_and_edges').distance(0, 1, by_weight=True)` is `+Infinity`;
  Sage raises ValueError (a negative weight). Vertex 0 has no outgoing edge, so there is no path, whatever the
  weights. A negative weight on an edge that can be reached is a ValueError, as in Sage.
- `Graph([(int(1), 'a'), (float(1), 'a')]).order()` is `2`; Sage says 3. `int(1) == float(1)` with equal hashes, so
  they are one vertex, as they are one key of a dict.
- The values of an adjacency dict can be any iterables (`{0: (1, 2)}`, `{0: {1, 2}}`); Sage takes lists only and
  refuses the others.
- `minimum_outdegree_orientation` reads weights such as `sqrt(2)` to 200 bits after the point, so the largest load is
  within (number of edges) / 2^199 of the least; Sage rounds them to floats.
- `DiGraph('A_')` has the loop its dig6 string says; Sage refuses the string unless loops=True is given.
- `graphs.CubeGraph(0)` is the graph with one vertex; Sage raises ZeroDivisionError.
- `Graph(matrix([[0, 1], [0, 0]]), format='adjacency_matrix')` is a ValueError, and so is a weighted adjacency matrix
  that isn't symmetric; Sage reads the upper triangle. No undirected graph has such a matrix.
- `Graph([(0, 1, float('nan'))]).distance(0, 1, by_weight=True)` is a ValueError; Sage gives `nan`. NaN has no order,
  so there is no least total.
