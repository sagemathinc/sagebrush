# Where test_graph_live_edges_more_own.sage differs from Sage 10.10 on purpose

| Input | Sage 10.10 | Sagebrush | Why |
|---|---|---|---|
| `E = Graph(2).edges(); G.add_edge(0,1); E == [(0,1,None)]` | `False` | `True` | The list of the same edges, as in `test_graph_live_edges_own` |
| `5 in E`, `(0,1) in E`, `([0],1,None) in E` for edges with labels | `TypeError` or `ValueError` | `False` | Nothing of that form is among them |
| `I = iter(G.edges()); next(I); G.add_edge(6,7); list(I)` | with `(6, 7, None)` | without it | A loop meets the edges that there were when it began, without those that are deleted before their turn. A loop that adds edges ends |
| `E = G.edges(sort=True, key=...)`, then a label that is a list is changed itself: `G.edge_label(0,1)[0] = 0` | `E` in the new order | in the old order, until the graph changes | The graph isn't told of it. `G.edges(sort=True, key=...)` asked again has the new order |
| `Graph(3).subgraph([0,1,7], edges=[]).order()`, `Graph([(0,1)]).subgraph([5], edges=[(0,1)]).order()` | `3`, `1` | `2`, `0` | A vertex that the graph doesn't have isn't in a subgraph; without `edges` Sage leaves it out too |
