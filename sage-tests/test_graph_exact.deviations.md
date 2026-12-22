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
