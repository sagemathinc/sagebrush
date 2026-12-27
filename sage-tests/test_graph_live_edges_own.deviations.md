# Where test_graph_live_edges_own.sage differs from Sage 10.10 on purpose

| Input | Sage 10.10 | Sagebrush | Why |
|---|---|---|---|
| `min_spanning_tree()` of a weighted graph with parallel edges of weights 5 and 2, 7 and 9 | the edges of weights 5 and 7 | 2 and 7 | A tree of weight 9 is lighter than one of weight 12. Sage takes the parallel edge that was added first |
| `D = DiGraph([(0,1), (1,2)]); (0,1) in D.edges(vertices=[1], labels=False)` | `True` | `False` | The edge doesn't leave 1, and `list(...)` is `[(1, 2)]` in both systems |
| `G.edges() == [(0,1,None), (1,2,None)]` | `False` | `True` | They are the same edges in the same order; programs that compare them with a list went on working so far |
| `E = G.edges(); E.index(e)`, `E.count(e)`, `E.append(x)`, `E.sort()` | `AttributeError` | work | As before. Once `E` is changed itself it is a plain list that doesn't follow the graph any more |
| `([1], 2) in G.edges(labels=False)` | `TypeError` | `False` | A list can't be a vertex, so it is in no edge |
| The path and the cycle with a vertex named `None`: diameter, `is_hamiltonian()` | `+Infinity`, `False` | `2`, `True` | A name changes neither |
| `Graph([(0,1), (1,2), (0,0), (2,2)], loops=True).edge_connectivity()` | `2` | `1` | Without the edge from 0 to 1 the graph falls apart; a loop joins nothing |
| `Graph([(0,1), (1,2), (2,0)], multiedges=True).chromatic_number()` | `ValueError` | `3` | There are no parallel edges in it, and they wouldn't matter |
