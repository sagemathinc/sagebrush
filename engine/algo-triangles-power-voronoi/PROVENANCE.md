# Sources

All code was written for this pack. Nothing was adapted from a file of any other program, so there is no licence file. One
file was read, not adapted: `src/lib.rs` of num-rational (below).

## Read and used
* F. Aurenhammer, *Power diagrams: properties, algorithms and applications*, SIAM J. Comput. 16(1) (1987) 78-96, sections 2.2
  (chordales, cells as intersections of half-planes) and 4.1-4.2 (lifting, dual convex hull). `geo.rs` (rows), `tri.rs`.
* D. M. Mount, *CMSC 754 Computational Geometry*, lecture notes, spring 2020: lecture 6 (half-plane
  intersection) and lecture 13 (randomized incremental Delaunay triangulation, buckets, expected cost). `tri.rs`: his flips are
  replaced by whole cavities; ghosts and degenerate cases are argued in SPEC.md, 5.1. The half-plane routine in `cell.rs` is
  neither his divide and conquer nor a sweep; its proof is SPEC.md, 5.4.
* M. Joldes, J.-M. Muller, V. Popescu, *Tight and rigorous error bounds for basic building blocks of double-word arithmetic*,
  ACM Trans. Math. Softw. 44(2) (2017), article 15res: Algorithm 2 (2Sum), Dekker's product as described there, Algorithms 6,
  10 and 17 with Theorems 3.1, 5.1 and 7.1. `num.rs`.
* J. R. Shewchuk, *Adaptive precision floating-point arithmetic and fast robust geometric predicates*, Discrete Comput. Geom.
  18 (1997) 305-363 (the author's PDF): the idea of a floating-point filter with a bound proportional to the permanent, and
  the constant for ORIENT2D. `geo.rs`. His code was not read.

* G. Steele, S. Vigna, *Computationally easy, spectrally good multipliers for congruential pseudorandom number generators*,
  arXiv:2001.05304v2 (2021): the recurrence x -> a x + c mod m (section 1) and the multiplier 0xd1342543de82ef95 from Table 5 (linear
  congruential generators, m = 2^64). `tri.rs`, `below`. The random numbers of the tests (`Rng` in `num.rs`,
  `tests/diagram.rs` and `examples/rational_rows.rs`) use the same recurrence with 5^27 as multiplier and a scrambled output; nothing is claimed about them.

* num-rational 0.4 (MIT or Apache-2.0; a dependency of `sagebrush-bigint`), `src/lib.rs`, `Ord` and `PartialEq` of `Ratio`: read, not
  adapted, to see how a comparison recurses (SPEC.md, section 2).

## Named in the entry, not read
* H. Imai, M. Iri, K. Murota (SIAM J. Comput. 14, 1985): the publisher's page refused the download.
* M. de Berg et al., *Computational Geometry*, 3rd ed.: no copy at hand.

## Needs no source
* The order of the sites in memory (`geo.rs`, `renumber`): sorted by x, cut into runs of about 4 sqrt(n), each run sorted by y.
  Two calls of the library's sort. It replaces the Hilbert curve numbering of round 1, which had no source and is removed.
* The 256-bit product (`num.rs`): (a1 2^64 + a0)(b1 2^64 + b0) multiplied out.
* The shuffle (`tri.rs`, `build`): position i, from the last one down, is swapped with a random position at most i, so by induction
  every order comes from exactly one sequence of choices.
No result depends on the memory order or the shuffle: every order gives the same diagram (SPEC.md, 5).

* The fixed numbers of the tests (`tests/fixed.txt`): calculated by `check/fixed.py` in exact fractions.

* `round.rs` (SPEC.md, section 10): our own rule, the same file as in algo-polygons-delaunay-nd, where the trials behind its factors are named.
* `plane.rs` (SPEC.md, section 10): the classes of triangles follow from 5.1 to 5.3; the bound on the determinant of four points moved by
  rounding is worked out in SPEC.md.  scipy 1.18.1's `Voronoi` was run as a black box to see what it joins; its source and Qhull's
  were not read.

## Documentation read
The docstring of `scipy.spatial.Voronoi` (1.18.1); the pages `voronoin` and `voronoiDiagram` of MATLAB's documentation (R2026b);
the reference manual of the R package deldir (2.0-4). Nothing was copied from them, and nothing in the code comes from them.

## Black boxes
scipy 1.18.1 `scipy.spatial.Voronoi` and `ConvexHull` (Qhull) were run by `check/timing.py`; their source was not read. R (deldir)
was not run: the rules of this work forbid it. mutool was used to turn the PDFs into text.

## Engine crates
`sagebrush-bigint` (`BigInt`, `BigRational`, `gcd`) from the frozen base.
