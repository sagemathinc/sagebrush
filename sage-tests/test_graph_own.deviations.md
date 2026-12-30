# Graphs: where the answers differ from Sage 10.10 on purpose

The answers in `test_graph_own.out` are Sagebrush's own. The rows of the files `inputs`, `listing`, `named`,
`copies_rings`, `sizes`, `orientation_exact` and `orientation_distances` are Sage's, all of them.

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
- `edges(sort=True)` sorts None before numbers; Sage raises an error for some kinds of numbers.
- `has_multiple_edges(to_undirected=True)`: one loop is not parallel to itself; Sage says that it is.
- `relabel` with a permutation group on other points leaves those vertices as they are.

Copies and matrices
- After `allow_loops(False, check=False)` the hidden loops are left out by `deepcopy` and by pickling, as by `copy()`; Sage's
  `deepcopy` is an error, and its pickle can't be read again.
- `weighted_adjacency_matrix(base_ring=R)` has what our R makes of a label. A text that a number field or GF(4) can't read is a
  TypeError; Sage has other errors for some.

`minimum_outdegree_orientation`
- The result is proved best, with exact weights of any size, negative and infinite ones too (not both infinities in one graph,
  and no NaN: ValueError). Of several best orientations it can be another one than Sage's.
- Weights that differ by less than a float shows (`sqrt(2)` and `sqrt(2) + 10^-400`): the least load is exact; Sage has a tolerance.
- If two sums of symbolic weights can't be told apart by 81920 bits, and aren't proved equal, or a weight is known to some digits
  only (`zeta(3)`): NotImplementedError; Sage answers by its tolerance.
  Equal pairs that are refused: `(pi^3+3*pi^2+3*pi+1)^(1/3)` beside `pi+1`, `log(pi^2+2*pi+1)` beside `2*log(pi+1)`,
  `arctan(pi)+arctan(1/pi)` beside `pi/2`, and `sqrt(a^2-2*a*b+b^2)` beside `abs(a-b)` for some written-out squares.
- A float in a symbolic weight, `sqrt(2) + 0.1`, is the exact fraction that it is.

Named graphs
- A rational integer such as 6/2 is taken as a size everywhere; Sage takes it in some of the functions.
- `GridGraph` refuses 5/2, "2" and "23" as sizes, `KneserGraph(5/2, 1)` its first; Sage cuts or reads them.
- A symbolic integer, `SR(3)`, is a size everywhere; Sage refuses it in PathGraph, DeBruijn and KneserGraph's first argument.
- `CubeGraph(n)` with n < 0 is a ValueError; Sage's has the name `-1-Cube`. `CubeGraph(0, embedding=2)` is the one vertex; Sage: KeyError.
  With `embedding=2` and n >= 5 other vertices can stand at some places of a column.
- `DeBruijn(k, n)`: negative numbers are ValueErrors; an alphabet with which two words get the same name is one too (Sage makes one
  vertex of them).
- The random graphs for a seed are not Sage's.
- `digraphs.RandomDirectedGNC(0)` has no vertex; Sage's has one.
