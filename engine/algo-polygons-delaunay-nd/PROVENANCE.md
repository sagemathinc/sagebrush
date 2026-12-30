# Sources
All code was written for this pack, except the generator named under "Adapted". No source of a geometry program was read: not Qhull's, SciPy's, CGAL's or TetGen's.
SciPy was run as a black box for times and counts.

## Read and used
* J. R. Shewchuk, *Lecture Notes on Delaunay Mesh Generation*, UC Berkeley, February 5, 2012 (the author's PDF): sections 3.3 to 3.5 and 5.2 to 5.5: inserting a
  point by removing the cells in conflict, ghost cells, biased randomized rounds with a z-order curve, walking. `delaunay.rs`, `sphere.rs`, `Geo::order`, `Geo::curve`.
* H. Edelsbrunner, N. R. Shah, *Incremental topological flipping works for regular triangulations*, Algorithmica 15 (1996) 223-241: the lift to a convex function and
  the order of simplices seen from a point (why the walk ends). Their flips are not used. SPEC.md, 3.
* H. Edelsbrunner, E. P. Muecke, *Simulation of simplicity*, ACM Trans. Graphics 9 (1990) 66-104, and the authors' version arXiv:math/9410209: infinitesimals of falling order; ours is used on the heights
  only (SPEC.md, 2). `Geo::inside`.
* C. B. Barber, D. P. Dobkin, H. Huhdanpaa, *The Quickhull algorithm for convex hulls*, ACM Trans. Math. Softw. 22 (1996) 469-483: outside sets, the farthest point, the
  horizon. Their merging of facets is not used. `hull.rs`.
* J. R. Shewchuk, *Adaptive precision floating-point arithmetic and fast robust geometric predicates*, Discrete Comput. Geom. 18 (1997) 305-363: Theorem 7 (two-sum) and Theorem 18 with the splitting before it (two-product), `exact.rs`; the idea of
  a filter with a bound proportional to the sum of absolute values. His code was not read.
* J. R. Shewchuk, *Tetrahedral mesh generation by Delaunay refinement*, Proc. 14th Symp. Comput. Geom. (1998) 86-95: read to decide that refinement is left out (SPEC.md, 8).
* A. J. Menezes, P. C. van Oorschot, S. A. Vanstone, *Handbook of Applied Cryptography* (1996), chapter 14 (the authors' PDF): Fact 14.29 and Algorithm 14.32 (Montgomery's reduction; ours has one digit of 32 bits),
  Algorithm 14.71 (Garner; ours has digits of both signs, SPEC.md, 4). `exact.rs`.

## Named in the task, not read
* A. Bowyer, *Computing Dirichlet tessellations*, and D. F. Watson, *Computing the n-dimensional Delaunay tessellation*, both Computer J. 24 (1981): the publisher's pages answered with a check for robots, which was not got around. The method that has their
  names is taken from Shewchuk's notes.

## Adapted
* `Geo::order` (`geo.rs`): the generator SplitMix64, adapted from splitmix64.c (S. Vigna, 2015, prng.di.unimi.it/splitmix64.c), dedicated to the public domain: the increment, two multipliers, three shifts. Notice: `LICENSE-SPLITMIX64.txt`. No result
  depends on it but the time. (In December 2026 the address leads to splitmix.c there.)

* The random numbers of the tests and examples: the recurrence x -> a x + 1 mod 2^64 with a = 0xd1342543de82ef95 from G. Steele, S. Vigna, *Computationally easy, spectrally good multipliers for congruential
  pseudorandom number generators*, arXiv:2001.05304v2, Table 5 (read for our pack `al.c-power-voronoi`). Nothing is claimed about them.

## Used by path
* `al.c-predicates` (our own): `orient2d`, `orient3d`, `incircle`, `insphere`.

## Needs no source
* The verified inverse (`filter.rs`): |I - R M| < 1 makes M regular, and M^-1 = (I - (I - R M))^-1 R by the geometric series; the bounds are derived in SPEC.md, 4, and in the comments.
* The primes are found by trial division, not taken from a table. 2^30.9 is a bound below them, checked at run time.
* Joining vertices whose difference can be rounding, and the size of a unit in each column (`round.rs`; SPEC.md, 6): our own rule. The factors 32, 4, 4096, 1/8, 16, 1024, 2^20, 1/1024 and the numbers of bits (10, 20, 52) were chosen by trials with
  turned, moved and centred lattices and tables with times (RESULTS.md of the pack); 16 and 64 in the place of 32, and 4 to 256 in the place of 16, lose no more of the lattices.
* `tests/fixed.txt`: computed by `check/fixed.py` in exact fractions from the definitions.
