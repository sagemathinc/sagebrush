# test_permgroup_cayley: differences from Sage 10.10

Every line of test_permgroup_cayley.out is Sage 10.10's output of this file.

One input is not in it, because Sage does not answer: `SymmetricGroup(3).cayley_graph(elements=['(1,2)', '()'])` ends Sage 10.10 with a segmentation fault. Sagebrush raises TypeError, as Sage does for `elements=[5]`: elements must be permutations.

The rows give the generators, or use a symmetric group's own. By default the labels number `gens()`, which Sage sorts and Sagebrush keeps as given, so they can differ (as with `side='right'`):

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `G = PermutationGroup([(1,2),(2,3)])`, `G.cayley_graph(side='twosided').edge_label(G('(1,3)'), G('(1,3,2)'))` | `(1, 'right')` | `(1, 'left')` |
