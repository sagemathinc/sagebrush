# Sources

**Read and used**
- H. Edelsbrunner, E. P. Muecke, *Three-dimensional alpha shapes*, ACM Trans. Graphics 13(1), 1994, 43-72 (preprint arXiv
  math/9410208): sections on alpha complexes, intervals and face classification, geometric primitives. Taken: definitions of
  attached, mu, singular/regular/interior, the alpha spectrum; the radius formulas were derived again by hand.
- J. R. Shewchuk, *Lecture Notes on Delaunay Mesh Generation* (UC Berkeley): 3.4 (ghost triangles), 5.1-5.5 (insertion in space,
  biased randomized insertion order, walking). Taken: the insertion algorithm with ghosts, rounds with alternating direction.
- J. R. Shewchuk, *Adaptive precision floating-point arithmetic and fast robust geometric predicates*, Discrete Comput. Geom. 18,
  1997: looked at for the idea of an error bound from the permanent. The bound and the exact stages here are our own (SPEC 4.5).
- C. Haase, A. Paffenholz, L. C. Piechnik, F. Santos, *Existence of unimodular triangulations - positive results*, arXiv
  1405.1687, section 2.1, Lemma 2.1 with its proof (there called strong pulling): pulling refinements and their weights. What it says for
  lattice polytopes and what we use of it: SPEC 4.1.
- M. Kerber, R. Tichy, M. Weitzer, *Constrained triangulations, volumes of polytopes, and unit equations*, arXiv 1609.05017,
  section 2, "Pulling triangulations": the recursive definition, used in `check/brute.py`.
- G. L. Steele Jr., D. Lea, C. H. Flood, *Fast splittable pseudorandom number generators*, OOPSLA 2014, section 3, figure 16
  (`GOLDEN_GAMMA`, `mix64variant13`): the three constants and the shifts 30, 27, 31 of the SplitMix64 generator in `insertion_order`
  (`src/delaunay.rs`) and in `examples/bench.rs`. The paper credits the mixing function to D. Stafford. No result depends on them.
- G. Marsaglia, *Xorshift RNGs*, J. Statistical Software 8(14), 2003, section 3, list of triples for 64 bits: (13, 7, 17), used in the
  random tests in `src/cloud.rs`, `src/ring.rs`, `tests/shapes.rs` and `tests/memory.rs`.
- MathWorks documentation of `criticalAlpha` (R2026b), page read: `'all-points'` is the smallest radius that encloses all points,
  `'one-region'` the smallest that does so with only one region.
- MathWorks documentation (R2026b) of `alphaShape`, `alphaSpectrum`, `boundaryFacets`, `alphaTriangulation`: order and meaning of the two
  thresholds ("maximum area or volume" to fill or suppress; equality is not mentioned), alpha = Inf is the hull and 0 is empty, regions are
  numbered from the largest to the smallest. Read as reports of the pages, not word by word. How equal regions are numbered is our choice.

**Known, not read in full** (only title or abstract seen; nothing rests on them): Edelsbrunner, Kirkpatrick, Seidel 1983;
Devillers, Teillaud, *Perturbations for Delaunay and weighted Delaunay 3D triangulations*, 2011.

**Our own**: the termination of the walk (SPEC 4.4), the rule for ghosts of coplanar points (4.3), the attachment proof in degenerate
position (5), the fixed-width integers, ranking and rounding, and the questions about other points (8).

**Code**: written for this pack. Dependency: `sagebrush-bigint` from the frozen base. No other code was read or adapted. The masks in `spread2`
and `spread3` are our own: they mark the places of the bits after each step.

**Fixed numbers in the tests**: `tests/fixed.txt` is written by `check/fixed.py` with the brute force of `check/brute.py` (exact fractions,
roots to 400 bits). No published values are used.

**Programs run as references**: SciPy 1.18.1 (`scipy.spatial.Delaunay`, `ConvexHull`), called through its public functions in `check/`.
