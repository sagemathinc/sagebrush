# Sources
Read:
* K. L. Clarkson, P. W. Shor, *Applications of random sampling in computational geometry, II*, Discrete & Computational
  Geometry 4 (1989) 387-421; the author's copy at kenclarkson.org. Section 3.3 (randomized incremental construction,
  Theorem 3.9) and 4.2 (convex hulls, Theorem 4.7, and the linear-space variant that keeps one conflict per waiting
  object). From here: random insertion, one location per point, counting by "which object was last". They assume
  nondegenerate input; the bounds for degenerate input in SPEC.md are proved there directly.
* D. Halperin, *Computing Convex Hulls in 3D*, lecture slides after chapter 11 of M. de Berg et al.,
  *Computational Geometry: Algorithms and Applications*. Visible facets, horizon, coplanar facets, first four points.
* M. de Berg, O. Cheong, M. van Kreveld, M. Overmars, *Computational Geometry: Algorithms and Applications*, 3rd ed. 2008: section 1.1 of
  the introduction and the pseudocode of all chapters, both on the authors' page of the book (ics-websites.science.uu.nl/geobook).
  Section 1.1, algorithm CONVEXHULL and Theorem 1.1: sort lexicographically, two chains, delete the middle point unless the turn is
  strict (so collinear points go too): the method of `hull2.rs`; the notes of chapter 1 name Andrew for it. Pseudocode of chapter 11,
  CONVEXHULL for 3-space: four points, a random permutation, conflicts, horizon, new triangles, merging of coplanar ones.
* J. Souviron, *Convex hull: Incremental variations on the Akl-Toussaint heuristics*, arXiv 1304.2676 (2013), sections 1 and 2.1: Akl and
  Toussaint drop the points inside the quadrilateral of the extreme points of each coordinate; later variants add the extremes of x+y and
  x-y (an octagon in the plane). `discard` in `frame.rs` does that, in 3-space with the 26 directions {-1,0,1}^3.
* M. Smid, *Computing the convex hull of a planar point set*, lecture notes, 2003, section 1: definitions.
* G. Marsaglia, *Xorshift RNGs*, Journal of Statistical Software 8 (2003), issue 14: the 64-bit generator with shifts 13, 7, 17.
* J. O'Rourke, *Computational Geometry in C*, 2nd ed.: only the table of contents.

Named for the idea; the papers themselves were not read, only the descriptions of them named above:
* A. M. Andrew, *Another efficient algorithm for convex hulls in two dimensions*, Inf. Process. Lett. 9 (1979) 216-219: the
  monotone chain (`hull2.rs`). SPEC.md proves the version used.
* S. G. Akl, G. T. Toussaint, *A fast convex hull algorithm*, Inf. Process. Lett. 7 (1978) 219-222: dropping points inside a polygon of
  extreme points (`frame.rs`, `discard`). SPEC.md proves the version used.

The filter bounds are derived in SPEC.md. J. R. Shewchuk's paper on adaptive predicates was opened and nothing taken from it.

# Code
All of src/ and tests/ was written for this pack, and so were the programs that checked it (not kept here, but for tests/fixed.py). No source code of another program was read or adapted, so
there is no licence file. The only dependency is our engine crate `sagebrush-bigint`.

# Black boxes
* SciPy 1.18.1 `ConvexHull` (Qhull): volumes, vertex counts and times.
* Magma: `Polytope`, `Volume`, `Dimension`, `Faces` on integer points.
* Documentation read for MERGE.md, nothing copied: SciPy 1.18.1 `ConvexHull`, MATLAB `convhull` and `convhulln`, R `chull`.
* Sage is not installed on this machine and was not asked.
