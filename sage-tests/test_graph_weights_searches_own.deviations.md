# Where test_graph_weights_searches_own.sage differs from Sage 10.10 on purpose

| Input | Sage 10.10 | Sagebrush | Why |
|---|---|---|---|
| `eccentricity(by_weight=True, algorithm='DHV')` with weights 1/100, 1/100, 1, 1/10 | `[0.1, 0.11, 0.12, 0.12]` | `[0.1, 0.11, 0.12000000000000001, 0.12]` | The last digit of a sum of doubles depends on the end it is begun from |
| `periphery(by_weight=True, algorithm='DHV')` with weights 1/10, 1/5, 3/10, 1 | `[0]` | `[0, 3]` | Both vertices are at the distance 3/5 from the other. Rational weights are compared as they are |
| `min_spanning_tree()` of parallel edges of weights NaN and 3, in this order | `[]` | `[(1, 0, 3)]` | The edge of weight 3 is a spanning tree; Sage finds it with the edges in the other order |
| `shortest_path_lengths(0, by_weight=True)` with an edge of weight -1 that can be reached, in a graph that isn't connected | `{0: -2, 1: -3, 2: -4}` | `ValueError` | There is no shortest walk: going there and back along the edge makes it shorter each time. Sage says so for a connected graph |
| `Graph(2).eccentricity([0,0,1], with_labels=True)` | `{0: +Infinity}` | both vertices | Vertex 1 was asked for |
| `has_perfect_matching(algorithm='LP')` of two parallel edges; of two vertices with a loop each | `False`; `True` | `True`; `False` | One of the parallel edges is a perfect matching; a loop joins no two vertices. Sage's other algorithms agree |
| `vertex_connectivity()` of a wheel with a loop at its hub | `2`, and not 3-connected | `3`, and 3-connected | Loops don't matter for connectivity; without the loop Sage gives 3 |
