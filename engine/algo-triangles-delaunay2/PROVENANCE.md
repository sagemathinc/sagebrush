# Sources

## Papers and books (read for this pack, unless the entry says otherwise)
- L. Guibas, J. Stolfi, *Primitives for the manipulation of general subdivisions and the computation of Voronoi
  diagrams*, ACM Transactions on Graphics 4(2) (1985) 74-123; copy at
  https://people.eecs.berkeley.edu/~jrs/meshpapers/GuibasStolfi.pdf. Section 8 (in-circle test), section 9 with figure 23 and Lemmas 9.2 to 9.5:
  the merge in `src/insert.rs` (`leaf`, `merge`, `connect`, `delete`) follows the published pseudocode; variable names too.
  Different here: the storage (reverse edge = index xor 1, no face links) and the alternating cuts (next two entries).
- J. R. Shewchuk, *Triangle: Engineering a 2D Quality Mesh Generator and Delaunay Triangulator*, in: Applied Computational Geometry: Towards
  Geometric Engineering, Lecture Notes in Computer Science 1148 (1996) 203-222, https://people.eecs.berkeley.edu/~jrs/papers/triangle.pdf.
  Section 2: divide and conquer with alternating horizontal and vertical cuts, and medians found alternately by x and by y after a first sort that
  removes duplicates. `Builder::solve` in `src/insert.rs` and the first steps of `delaunay` do this. Only the paper was read; the program Triangle was not opened.
- R. A. Dwyer, *A Faster Divide-and-Conquer Algorithm for Constructing Delaunay Triangulations*, Algorithmica 2 (1987) 137-151,
  https://doi.org/10.1007/BF01840356. The origin of these cuts according to Shewchuk's section 2. Cited through that paper; we had no copy of it.
- M. Skrodzki, *The k-d tree data structure and a proof for neighborhood computation in expected logarithmic time* (2019),
  https://arxiv.org/abs/1903.04936. Section 1 (tree of median cuts) and section 2 (search that skips parts farther than the best point so far):
  `guess` in `src/query.rs`. It presents J. H. Friedman, J. L. Bentley, R. A. Finkel, *An Algorithm for Finding Best Matches in Logarithmic
  Expected Time*, ACM Transactions on Mathematical Software 3(3) (1977) 209-226, which we could not read (only a scan was found).
  Different here: the axes alternate, up to 3 sites in a leaf, and the search stops after 32 leaves, so its answer is only a guess.
- J. R. Shewchuk, *Lecture Notes on Delaunay Mesh Generation* (2012), https://people.eecs.berkeley.edu/~jrs/meshpapers/delnotes.pdf.
  Sections 2.2 to 2.4 and 2.7: definitions, Delaunay subdivision, lifting map, Theorem 3 (Delaunay lemma), Theorem 10. Used in SPEC.md and in the reasoning of `check/check.py`.
- O. Devillers, S. Pion, M. Teillaud, *Walking in a triangulation*, Int. J. Foundations of Computer Science 13 (2002)
  181-199; report version at https://inria.hal.science/inria-00102194. The section "Visibility and stochastic walks" (section 5 of the report version): visibility walk, remembering the last edge: `locate_from`. The
  paper cites the proof that the walk ends in a Delaunay triangulation; the short proof in SPEC.md, with ties, was written for this pack.
- J. R. Shewchuk, *Adaptive Precision Floating-Point Arithmetic and Fast Robust Geometric Predicates*, Discrete &
  Computational Geometry 18 (1997) 305-363, https://people.eecs.berkeley.edu/~jrs/papers/robustr.pdf. Section on the orientation and in-circle tests:
  the determinants and the idea of a floating-point filter whose bound is a constant times the sum of absolute values. The constants here are derived in SPEC.md, section 4; his
  program `predicates.c` was not opened, and his expansion arithmetic is not used.

## Our own
Integer arithmetic (`src/exact.rs`), the sparse exact sums, the error bounds, the rounded quotient, the extraction of cells and fans, the tie flood, the regions, the search around the hull for `locate_within`,
the selection and sort with a cancel check (partitions around a pivot from a sample: Hoare's quickselect), the checks.
The two random generators in the tests are splitmix64 and a 64-bit linear congruential generator; they only make test data.

The expected values in `tests/fixed/data.rs` are computed by `check/fixed_numbers.py` from the definitions, in exact integers.

## Black boxes
- The documentation of `scipy.spatial.Delaunay`, SciPy 1.18.1: the points, triangles, neighbours and queries of its example are a test in `tests/fixed.rs`.
- SciPy 1.18.1 (`scipy.spatial.Delaunay`, `find_simplex`, `cKDTree`), called only, for comparison and timing. No source read.
- SciPy 1.18.1's documentation and answers for `tol` of `find_simplex`: the rule of `locate_within` (barycentric coordinates in [-tol, 1 + tol], the
  bounding box widened by `tol`). Its walk can miss such a triangle, `bruteforce=True` doesn't; ours finds one wherever there is one.
- MATLAB's documentation, for the conventions named in MERGE.md only: the reference pages of `convexHull`, `voronoiDiagram`, `pointLocation` and
  `neighbors` (https://www.mathworks.com/help/matlab/ref/delaunaytriangulation.html and its links), read through search results on 2026-12-26. MATLAB was not run.
- Python 3 integers, `math.ulp` and the correctly rounded integer division, used by the check.

No permissively licensed source was read or adapted, so there is no `LICENSE-*.txt`. No constants tables.
No engine crate is used: std only.
