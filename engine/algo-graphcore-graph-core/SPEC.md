# k.graph-core: the graph type, its builders and operations

One immutable type for finite graphs on the vertices `0..n`, for other packs
to build on. Rust, standard library only, no `unsafe`, no recursion.

## 1. The graph

- **Vertices** are `0, 1, ..., n-1` (`u32`). n = 0 is allowed.
- **Edges** are `0, 1, ..., m-1` (`u32`), in the order given to the builder.
  Parallel edges are different ids. Ids never change; there is no mutation.
- **Directed or undirected** is a property of the whole graph. No mixed graphs.
- **Ends.** `edges()[e]` is (tail, head) if directed and (smaller, larger) if
  undirected: the order in which an undirected edge was given is not kept.
- **Loops** and **parallel edges** are always allowed. Two edges are parallel
  if they have the same ends (same tail and head if directed: opposite arcs
  are not parallel). Two loops at one vertex are parallel.
- **Weights**: none, or one `f64` per edge. +inf and -inf are allowed, NaN is
  refused, -0.0 is stored as 0.0. `weight(e)` is 1 if there are none. A weight
  has no built-in meaning; +inf does not mean "no edge".
- **Colours**: none, or one `u32` per vertex. `color(v)` is 0 if there are none.
- **Maximum**: n and m at most `MAX_VERTICES` = `MAX_EDGES` = 2^31 - 1. Ids fit
  an i32, every degree and every row position (at most 2m) fits a u32, and
  `NONE` = 2^32 - 1 is never an id.

`==` is equality of labelled graphs: direction, n, ends by edge id, weights,
colours. The same edges in another order are a different graph. An unweighted
graph differs from one with all weights 1. It is not isomorphism.

`Graph` is `Eq`, `Debug` (one short line), `Send` and `Sync`, and not `Clone`.

## 2. Rows

| call | undirected | directed |
|---|---|---|
| `neighbors(v)` | other ends of the edges at v | heads of the arcs out of v |
| `in_neighbors(v)` | the same slice | tails of the arcs into v |
| `neighbor_edges(v)`, `in_neighbor_edges(v)` | the edge behind each entry | the same |

- **Order**: ascending by (neighbour, edge id). It depends on the graph only.
- A neighbour appears **once per parallel edge**; for distinct neighbours skip
  equal consecutive entries.
- A **loop** at v appears **once** in `neighbors(v)`, and if directed once in
  `in_neighbors(v)` too.
- `edges_between(u, v)`: ids ascending, of the edges u -> v (between u and v if
  undirected). `has_edge(u, v)` likewise.
- A vertex or edge outside the range is no error: empty slice, degree 0,
  `false`, or `None`.

**Degrees.** `degree(v)` counts edge ends: **a loop counts 2**, a parallel edge
each time. If directed it is `in_degree + out_degree`, where a loop counts 1
in each. If undirected, `in_degree` = `out_degree` = `degree`. So the degrees
always sum to 2m, and in an undirected graph
`neighbors(v).len() = degree(v) - (loops at v)`.

**Counts.** `loop_count()`; `adjacent_pair_count()`, pairs of *different*
vertices joined by an edge (ordered pairs if directed); `parallel_count()`,
edges parallel to one with a smaller id; `is_simple()`: no loops, no parallel
edges (a directed graph with opposite arcs is simple).

## 3. Builders

- `Graph::from_edges(n, directed, edges, weights, colors, ctx)`. Edge i is
  `edges[i]`.
- `Graph::from_adjacency(directed, lists, ctx)`, n = `lists.len()`, no weights
  or colours. Directed: entry x of `lists[v]` is an arc v -> x. Undirected: an
  edge must be listed at both ends and a loop once, so `lists[v]` =
  `neighbors(v)` in any order. Edges are numbered by v, then by position in the
  list; an undirected edge is numbered at its smaller end.

## 4. Operations

"Lexicographic" is the order of the pairs in `edges()`. Two operands must be
both directed or both undirected (`MixedDirection`).

| operation | vertices | edges, in id order | weights | colours |
|---|---|---|---|---|
| `permute(g, new)` | v becomes `new[v]` | same ids | kept | move with v |
| `induced_subgraph(g, list)` | i is `list[i]` | all edges among them, loops and parallels too, old order; `edges[i]` is the old id | kept | kept |
| `complement(g)` | same | lexicographic | dropped | kept |
| `line_graph(g)` | the edge ids of g | lexicographic | none | none |
| `disjoint_union(g, h)` | g, then h shifted by n(g) | g's, then h's shifted by m(g) | kept | kept |
| `join(g, h)` | as the union | the union's, then (x, n(g)+y) lexicographic; if directed then (n(g)+y, x) in the same order of (x, y) | kept, new edges 1 | kept |
| `product(g, h, kind)` | (x, y) is x n(h) + y | below | none | none |

In a union or join, if only one operand has weights (colours), the other
counts as having weights 1 (colours 0).

**Induced subgraph.** The vertices must differ; their order is the numbering.

**Complement.** The result is simple: u and v, u != v, are joined exactly if no
edge of g joins them (ordered pairs if directed). Loops and multiplicities of g
are ignored. The complement twice is g without loops, parallels and weights,
renumbered lexicographically.

**Line graph.** Undirected: edges a != b are joined, by **one** edge, if they
share at least one end. So parallel edges are adjacent, once, and a loop is
adjacent to every other edge at its vertex. No loops, no parallel edges.
Directed: an arc a -> b if head(a) = tail(b), a = b included, so a loop of g
gives a loop, and opposite arcs give two opposite arcs. No parallel edges.

**Products.** Let A, B be the matrices of edge multiplicities of g, h, *a loop
counting once on the diagonal*, I the identity, J all ones, ⊗ the Kronecker
product. The multiplicity matrix of the product is

| kind | matrix | m, simple undirected | m, directed |
|---|---|---|---|
| `Cartesian` | A⊗I + I⊗B | m(g) n(h) + n(g) m(h) | the same |
| `Tensor` | A⊗B | 2 m(g) m(h) | m(g) m(h) |
| `Strong` | A⊗I + I⊗B + A⊗B | the two above added | the same |
| `Lexicographic` | A⊗J + I⊗B | m(g) n(h)² + n(g) m(h) | the same |

For simple graphs these are the four standard products, and the result is
simple. For loops and parallel edges the multiplicities **add**: e.g. a loop at
x and a loop at y give two loops at (x, y) in the Cartesian product.

Edge order: term by term in the order written. With e an edge (u, v) of g, f an
edge (p, q) of h, and lexicographic order of the index in brackets:
A⊗I [e, y]: (u,y)(v,y). I⊗B [x, f]: (x,p)(x,q). A⊗J [e, y, z]: (u,y)(v,z), only
y <= z if e is an undirected loop. A⊗B [e, f]: (u,p)(v,q), directly followed by
(u,q)(v,p) if undirected and neither e nor f is a loop.

## 5. Context, errors, cost

Every builder and operation takes a `Ctx::new(max_bytes, cancel)`.

- **Memory.** `max_bytes` bounds the heap requested by this call, its result
  included and its inputs not. The need is computed and compared before the
  allocation (`Limit { needed, limit }`; `needed` is the bound given
  below, and may grow in a second attempt for `induced_subgraph`, which counts
  edges between two admissions).
  Building needs `build_bytes(..)`: 32m + 12n + 8 bytes undirected,
  28m + 16n + 12 directed, + 8m weighted, + 4n coloured. Extra:
  `permute` n; `induced_subgraph` 4n(g) + 4m(result); `line_graph`
  8n(g) + 4 + 4·(row entries of g); undirected `from_adjacency` the larger of
  the build and 28·entries + 16n + 12. Allocator overhead is not counted. The
  allocator's refusal is `Alloc`. This limit stands in for the ledger
  dependency: a caller reserves `max_bytes` there and passes the number.
- **Cancelling.** `cancel` is asked at the start of every builder and
  operation, `encode` and `decode` included. From then on **at most
  2^15 - 1 = 32,767 steps** pass from one question to the next, and from the last
  one to the return; there are often fewer. A step is one vertex, edge, row
  entry or list entry handled by a loop in src/, or one entry of an array filled
  or copied; it takes constant time. An edge put into the rows of both its ends
  is one step, so counting each end the number is up to 65,534. Passes that only
  hand out blocks, operands or directions are no steps; there are a few
  between two questions. (Arrays are filled and copied in blocks of up to 2^14 steps. A
  question comes before the block it is due in, and up to 2^14 - 1 steps may
  follow the block before the next one.) True gives `Cancelled` and nothing else
  happens. The allocator's own calls are no steps and are not interrupted: after
  a stop, freeing several GB can take about a second. `Length`, size and
  direction errors may be returned before the first question.
- **Size.** `TooManyVertices { n }`, `TooManyEdges { m }`: the exact size the
  result would have. For `from_adjacency`, undirected, m is the number
  of entries x >= v in the lists of all v, or, if that is within the limit but
  there are more than 2·MAX_EDGES entries, the number of entries x < v (which
  is then over the limit; such lists are not symmetric).
- **Input.** `Length { what, expected, got }`: `what` is "weights", "colors"
  or "permutation", the other two are numbers of entries. The others name the
  first offending entry, counted from 0. `Vertex { index, vertex, n }`: `vertex`
  is not in `0..n`; `index` is the edge id in `from_edges` (if both ends are bad,
  `vertex` is the first as given), the position in the list for `permute` and
  `induced_subgraph`, and the position in all lists joined end to end for
  `from_adjacency`. `Duplicate { index, vertex }`: the entry that repeats an
  earlier one. `NanWeight { edge }`: the edge id. `Asymmetric { u, v }`: the
  smallest u, then smallest v, such that v occurs in `lists[u]` not as often as
  u in `lists[v]`.

If several errors apply, which one is reported is not part of the contract.

**Cost.** Time O(n + m) in input plus output for every operation;
`edges_between`, `has_edge` and, if undirected, `degree`, `in_degree` and
`out_degree` O(log degree); the other
accessors O(1). Rows are built by two stable counting sorts.

## 6. Encoding, version 1

Little-endian, no padding:

| offset | bytes | content |
|---|---|---|
| 0 | 4 | `SBGR` |
| 4 | 2 | version = 1 |
| 6 | 2 | flags: 1 directed, 2 weighted, 4 coloured; others 0 |
| 8 | 4 | n |
| 12 | 4 | m |
| 16 | 8m | per edge: u32, u32 as in `edges()` |
| | 8m | if weighted: f64 per edge |
| | 4n | if coloured: u32 per vertex |

`encode` needs `encoded_len(g)` bytes. `decode` treats its input as hostile: it
checks the header, the limits and the exact total length before it allocates,
admits `build_bytes`, and refuses with `Wire { offset, fault }` every byte
string that `encode` does not produce: ends out of range, undirected ends in
descending order, NaN, -0.0, unknown flags, missing or extra bytes. `offset` is
where the refused field starts: the number in the table for the header, the
first or second end for `Endpoint`, the edge for `Order`, the weight for
`Weight`. For `Length` it is the smaller of the actual and the expected length,
i.e. the end of the input if bytes are missing and the first extra byte
otherwise. Hence
`decode(encode(g)) == g`, and `encode(decode(b)) == b` for each accepted b.
**Note for callers:** n isolated uncoloured vertices take 16 bytes of input and
12n + 8 bytes of memory (16n + 12 directed), up to 32 GiB; only `max_bytes`
bounds that. A change of the layout gets a new version number.

## 7. Why it is right

- *Rows.* The first pass lists the edges by far end, each list ascending in id,
  because edges are placed in id order. The second goes through far ends in
  ascending order and appends to the near end's list, so each list is ascending
  in (far end, id). An undirected edge u != v is placed at both ends, a loop
  once. Positions are at most 2m < 2^32.
- *Line graph, count.* Let d(v) be the number of edges at v, a loop once. Then
  Σ d(v)(d(v)-1)/2 counts a pair of different edges once per shared end: twice
  exactly if they are parallel and no loops. Subtracting those pairs once
  leaves the number of adjacent pairs. For simple g this is Harary's
  Σ deg²/2 - m.
- *Line graph, edges.* Edges are used in ascending order and both lists of edge
  a = (u, v) are ascending, so what follows a in them are the larger edges at u
  and at v; the merge emits each once, ascending.
- *Complement, cost.* The scan takes n² steps, and n(n-1) is at most twice the
  pairs joined in g plus twice the edges of the result.
- *Products.* An undirected edge that is no loop stands for two unit entries of
  its matrix and a loop for one. The entries of A⊗B from e and f are thus 4, 2
  or 1, and form 2 edges if neither is a loop and otherwise 1 (an edge if one is
  a loop, a loop if both are). For A⊗J, an edge e that is no loop gives n(h)²
  edges; a loop gives the block J, i.e. n(h)(n(h)+1)/2 edges.

Only tested, not proved: the implementation as code, and the memory figures as
actual heap use.

## 8. Other systems

Observed by running Sage 10.9, Magma 2.18 and networkx 3.6.1; the networkx
column again, with the same outcome, with 3.7.

| | here | Sage | networkx | Magma |
|---|---|---|---|---|
| loop in the degree | 2 | 2 | 2 | not checked by itself |
| neighbours, parallel edges | repeated | once | once | once (`Neighbours` is a set; the printed listing repeats) |
| neighbours, undirected loop | once | once | once | once (twice in the printed listing) |
| diagonal of the adjacency matrix per loop | (1 in section 4) | 1 | 1 | not checked |
| complement with loops or parallels | ignored | error | ignored; a MultiGraph result has every edge twice | digraph: loops are **complemented** |
| line graph, parallel edges | adjacent once | adjacent once | adjacent once | refuses multigraphs |
| line graph, loop of a digraph | loop | loop | loop | loop |
| products with parallel edges | multiplicities add | error | the same as here if there are no loops | not checked |
| products with loops | coinciding edges stay parallel | merged | Graph: merged; MultiGraph: some are lost in all but the tensor product | not checked |
| subgraph vertex order | order of the list | keeps labels | keeps labels | not checked |
| join of digraphs | arcs both ways | no such method | arcs both ways | not checked |

Some authors define line graphs of multigraphs so that parallel edges, meeting
in two vertices, are *not* adjacent (see PROVENANCE.md). We follow the edge
colouring convention: colourings of the line graph are the proper edge
colourings.

## 9. Left out

Vertex and edge names, mixed graphs, edge labels other than f64, quotients and
contraction, removing loops and parallels as an operation, the engine's web and
Python front ends, conversion to matrices.
