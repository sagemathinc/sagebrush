# Sources

Read:
- M. Hellmuth, L. Ostermeier, P. F. Stadler, *A Survey on Hypergraph Products (Erratum)*,
  arXiv:1705.06037v1, Part 1 (Introduction): the definitions of the four
  standard graph products, their units and commutativity.
- G. H. Fath-Tabar, S. Alikhani, *Linear Colourings and Treedepth of Graph
  Products*, arXiv:2612.31388v1: only the lines of the text that define the
  products (Definitions 2.3 Cartesian, 2.4 direct, 2.5 strong, which uses the two
  before it, and 2.6 lexicographic), as a second statement.
- H. Cuypers, *Line graphs of Multi-Graphs and the forbidden graph E_6*, arXiv:2105.08618,
  through a summary with short quotations, not the full text: the convention
  in which parallel edges are not adjacent.
- Wikipedia, "Line graph", through such a summary: definition, line digraph,
  and the edge count it cites from Harary, *Graph Theory* (1972), Theorem 8.1.
- networkx 3.7 documentation of `line_graph`, through such a summary.
- P. Morin, *Open Data Structures* (Java edition), sections 11.2.1 Counting Sort
  and 11.2.2 Radix-Sort, through a summary with short quotations: starting
  places by a running sum of the counts, stability, and that stable passes from
  the least to the most significant digit sort by the whole key. `starts`,
  `incidence` and `rows` in src/graph.rs are such a sort of the edge ends with
  two digits, the far end first and then the near end. We go through the edges
  forwards from the start of each place; the book goes backwards from its end.
  No text or code was copied.

Not read (bibliographic only): Hammack, Imrich, Klavzar, *Handbook of Product
Graphs*; Cormen, Leiserson, Rivest, Stein, *Introduction to Algorithms*;
Harary; Harary and Norman, *Some properties of line digraphs* (1960). The
proof in SPEC.md section 7 is our own, and the products' extension to multiplicities is our own definition.

Run as black boxes, outputs and timings only: Sage 10.9, Magma 2.18.
networkx 3.6.1 and 3.7 (BSD) were run; its source was not read and no code was taken.
