# Where test_graph_exact.sage differs from Sage 10.10 on purpose

Its expected output is Sagebrush's own; each row's comment has the argument.

- `minimum_outdegree_orientation` with weights: the largest load is the least possible for exact weights of any size and
  sign, checked against all orientations of small graphs (rows 1 to 15 and 38 to 44: edges of weight `10^400/3` too).
  Sage's solvers raise MIPSolverException for `10^400`, `+Infinity` and `-Infinity`, and round the others.
- A NaN weight is a ValueError, as a label that is no number is; Sage's solver raises MIPSolverException. A
  weight_function that returns None with check_weight=False is a TypeError (Sage: AttributeError).
- The orientation is one of least largest load; where there are several it can be another one than Sage's solver finds.
  `solver`, `verbose` and `integrality_tolerance` change nothing (a solver Sage does not know is refused).
- `distance(..., by_weight=True)` adds exact weights exactly (`5/6`, `sqrt(2) + 1`). A residue such as `Mod(3, 8)` counts
  as its lift; Sage raises TypeError on adding one.
- A negative weight that no path from the start can reach is no error.
- `Graph(D, multiedges=True)` of a digraph with edges both ways keeps both; Sage keeps the last.
- `DiGraph('A_')` has the loop its dig6 string says; Sage refuses the string unless loops=True is given.
- The curves of parallel edges in a picture are Sagebrush's own (`bend`), so there is no row of Sage's for them.
- A graph that is pickled and read back keeps the order of its vertices and of its parallel edges: after
  `G = Graph([(0, 1)]); G.add_vertex(2); G.relabel({0: 2, 1: 0, 2: 1})` both list `[2, 0, 1]`, and Sage's read back `[0, 1, 2]`.
- Unsorted lists of edges and neighbours go by the vertices' places. In Sage a mutable graph with places above 15 lists them
  by a hash table, whose order depends on the history of insertions.
- `Sandpile(D).dict()` of a weighted digraph has no entry for an arrow that is not there; Sage has one of weight 0 where
  the opposite arrow is there.
- `Sandpile` refuses a weight that is no integer; Sage computes with it (a group of order 1/2).
- `data_structure='dense'` and `sparse=False` change nothing, so such a graph can have multiple edges (Sage: RuntimeError).
- `get_pos()` is a copy of the positions; in Sage changing it moves the vertices.
- An exact distance past the double range is that number; in Sage it is `inf`, so of two such paths Sage can take the
  longer one: `Graph([(0,1,W),(1,2,1),(0,2,W)]).shortest_path(0,2,by_weight=True)` is `[0, 2]`, of length W = 10^400/3,
  and `[0, 1, 2]`, of length W + 1, in Sage. A Python int of that size is a weight too (Sage: ValueError).
- After `allow_loops(False, check=False)` a graph that can be changed still counts its loops in `size()` and `degree()`,
  as `edges()` lists them; Sage's `size()` leaves out loops its `edges()` has. (An immutable graph counts them in both.)
- Equal immutable graphs have equal hashes, as Python requires; Sage's differ if the vertices were given in another order.
- `copy(data_structure='dense')` and `sparse=False` keep the edges' labels; Sage drops them.
- `Graph(matrix, format='rule')` is a ValueError (Sage: TypeError), as a vector is something one can call here; so is
  the format `igraph`, for which there is no such package (Sage: AttributeError unless it is given an igraph graph).
