# Graphs: where the answers differ from Sage 10.10 on purpose

The answers in `test_graph_own.out` are Sagebrush's own. The rows of `test_graph_inputs.sage`, `test_graph_listing.sage`
and `test_graph_named.sage` are Sage's, all of them.

Input
- A square matrix that isn't symmetric, given to `Graph` with `format='adjacency_matrix'` or `'weighted_adjacency_matrix'`:
  ValueError. Sage reads the upper half, so it gives a graph that isn't the matrix's.
- NaN, infinity and irrational QQbar entries of a matrix are weights; Sage passes on a conversion's error.
- `~~` starts the 8-character size of graph6, sparse6 and dig6, as in their description; Sage takes the second `~` for a
  digit of the 4-character size.
- `DiGraph('A_')` has the loop its string says; Sage needs `loops=True`.
- The neighbours in a dictionary may be a tuple, a set, a range or an iterator (read once); Sage refuses them, or loses the
  edges of an iterator.
- Equal vertices of two types (1, 1.0, True) are one vertex; which of them is shown can differ.
- Positions that are no dictionary: a TypeError for every kind of object.
- A NaN label with `by_weight=True`: a ValueError that names the edge, since NaN has no order.
- A graph that needs more than a quarter of the memory: a MemoryError before it is built.

Equality, listing, relabelling
- `==` of weighted graphs: the label None equals only None. In Sage the answer depends on which graph stands first.
- 1/2 and 0.5 are the same vertex, as they are the same key of a dictionary.
- `edges(sort=True)` sorts None before numbers; Sage raises an error for some kinds of numbers.
- `has_multiple_edges(to_undirected=True)`: one loop is not parallel to itself; Sage says that it is.
- `relabel` with a permutation group on other points leaves those vertices as they are.

`minimum_outdegree_orientation`
- The result is proved best, with exact weights of any size, negative and infinite ones too (not both infinities in one graph,
  and no NaN: ValueError). Of several best orientations it can be another one than Sage's.

Named graphs
- A rational integer such as 6/2 is taken as a size everywhere; Sage takes it in some of the functions.
- `GridGraph` refuses 5/2, "2" and "23" as sizes; Sage cuts or reads them.
- `CubeGraph(n)` with n < 0 is a ValueError; Sage's has the name `-1-Cube`. `CubeGraph(0, embedding=2)` is the one vertex; Sage: KeyError.
  With `embedding=2` and n >= 5 other vertices can stand at some places of a column.
- `DeBruijn(k, n)`: negative numbers are ValueErrors; an alphabet with which two words get the same name is one too (Sage makes one
  vertex of them).
- The random graphs for a seed are not Sage's.
- `digraphs.RandomDirectedGNC(0)` has no vertex; Sage's has one.
