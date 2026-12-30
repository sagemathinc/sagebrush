# Where test_graph_live_edges_loops_own.sage differs from Sage 10.10 on purpose

| Input | Sage 10.10 | Sagebrush | Why |
|---|---|---|---|
| Three parallel edges `'a'`, `'b'`, `'c'`; after the first one of the loop, `'c'`, the edge `'b'` is deleted | `KeyError` | goes on with `'a'` | It is the one that is still there |
| Two parallel edges and `(1, 2, 'c')`; after the first one of the loop both parallel edges are deleted | `KeyError` | goes on with `(1, 2, 'c')` | The same |
| `G = Graph([(0,1),(2,3),(4,5)])`; after the first edge of the loop `G.relabel({4: 6})` | the loop ends | goes on with `(2, 3, None)` | The graph still has it |
