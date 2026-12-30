# Provenance

## Papers and notes (read for this pack)
- G. T. Toussaint, *Solving geometric problems with the rotating calipers*, Proc. IEEE MELECON 1983, section 4, "The vector sum of two
  convex polygons", theorems 4.1 to 4.5. https://web.cs.swarthmore.edu/~adanner/cs97/s08/pdf/calipers.pdf. Used in `sum::merge`.
- D. M. Mount, *CMSC 754 Computational Geometry*, lecture notes, spring 2020.
  https://www.cs.umd.edu/class/spring2020/cmsc754/Lects/cmsc754-spring2020-lects.pdf
  - Lecture 2 (orientation, Graham's scan on sorted points): `hull::planar`.
  - Lecture 6 (halfplane intersection, lower and upper envelopes): `erode::envelope` and the sweep in `erode::erode`.
  - Lecture 34 (configuration obstacles are P + (-R); extreme points of a sum): `sum`, `obstacle*`, SPEC.md P1.
- E. Fogel, D. Halperin, C. Weibel, *On the exact maximum complexity of Minkowski sums of convex polyhedra*. Read in the shorter
  version on the first author's page, https://cs.tau.ac.il/~efif/publications/mink_comp_EWCG.pdf, not the SoCG 2007 text. Section 2
  (Gaussian maps, the three kinds of facets, theorem 3 with the bound 4mn - 9m - 9n + 26): `sum::sum3`, the test `facet_bound`.
- C. B. Barber, D. P. Dobkin, H. Huhdanpaa, *The Quickhull algorithm for convex hulls*, preprint of January 9, 1995 (submitted to ACM TOMS),
  http://www.cs.princeton.edu/~dpd/Papers/BarberDobkinHuhdanpaa.pdf. Section 2 (theorem 1, outside sets, partitioning): `hull::Quick`.
  The treatment of degenerate input is ours, SPEC.md P5. Qhull's source was not read.
- Z. R. Gabidullina, *The Minkowski difference for convex polyhedra and some its applications*, arXiv:1903.03590, theorem 3.4 (a half-space
  set and the hull of points): only its inequalities are compared with SPEC.md P6 (the paper defines A - B as
  {a - b}, not as the erosion). The proof there is ours.
- J. O'Rourke, *Computational Geometry in C*, 2nd ed.: only the table of contents was seen (sections 8.4.2 to 8.4.4 named in the entry). Not used.

The floating-point filter (`kernel::Big`) and the 192-bit sign of `kernel::Small::ndot` are ours, with their bounds derived beside the code.

## Code
- No code was copied or adapted, so there is no licence file. Dependency: the engine crate `engine/bigint`
  (`sagebrush-bigint`, MIT OR Apache-2.0).
- `examples/bench.rs` and the tests generate their data with the step s -> 5^27 s + 1 mod 2^64. The numbers are our choice (an odd
  increment, and a multiplier that is 1 mod 4); nothing is claimed about their quality, and no result depends on them.

- `tests/fixed.txt` is computed by `check/fixed.py` with Python fractions; no number in it comes from a paper, a black box or this crate.

## Black boxes
- Magma (`Polytope`, `+`, `Vertices`, `NumberOfFacets`): asked for sums of small random integer polytopes, `check/reference.py magma`.
  Only its answers and times were used.
- SciPy 1.18.1, `scipy.spatial.ConvexHull` and `HalfspaceIntersection` (Qhull), `scipy.optimize.linprog`: run, not read. Their documentation was
  read for MERGE.md, as were summaries of the pages of MATLAB's `convhull` and R's `grDevices::chull`.
- A web search for the page of `chull` also returned a summary that mentioned comments in R's file `chull.c` (the order of its output). The file was not
  opened, no line of it was shown, and nothing from it is used: the library was finished before and is unchanged.
- Sage is not on this machine; the entry's comparison with Sage was not made.
