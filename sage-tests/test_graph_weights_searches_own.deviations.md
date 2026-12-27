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
| `wiener_index(by_weight=True)` and `average_distance(by_weight=True)` of a graph in two parts, an edge of weight -1 in one of them | `ValueError` with the edges (0,1,-1) and (2,3,1); `+Infinity` with one edge more in the other part | `+Infinity` | Vertices in different parts are infinitely far apart, whichever part comes first |
| `periphery(by_weight=True, algorithm='DHV')` with weights 1/10, 1/5, 3/10, 1 and an edge of weight NaN | `[0]` | `[0, 3]` | An edge of weight NaN is as if it weren't there, and the other weights are compared as they are |
| `eccentricity` and `wiener_index` with `algorithm='Floyd-Warshall-Python'`, a path of two edges of weight 1 and an edge of weight NaN between its ends | `[1, 1, 1]`, `NaN` | `[2, 1, 2]`, `4` | The same rule |
| `plot(color_by_label=True)` | an order of the colours that no document gives | the labels in order along the rainbow: `'a'` is red, `'b'` cyan | An order of our own |
| the order of the texts and lines in `plot(color_by_label=...)` and `plot(edge_colors=...)` | the edges of a label or colour together | the order of `edges()` | An order of our own; the other rows compare sorted lists |
| `string` of a vertex's text in a plot, where `vertex_labels` gives `None` or a number | `None`, `5` | `''`, `'5'` | Here the `string` of a text is always a string. The picture is the same |
