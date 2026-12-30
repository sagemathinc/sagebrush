# Sources

Papers and notes that were read (from the authors' or an institute's site):
- J. R. Shewchuk, B. C. Brown, *Fast Segment Insertion and Incremental Construction of Constrained Delaunay Triangulations*,
  SoCG 2013 version (the entry cites the journal version, Computational Geometry 48 (2015) 554-574, which was not read).
  Section 4 credits the Constrained Delaunay Lemma to Lee and Lin 1986. Sections 2-4 and Fig. 5: `random_insertion` in `src/cavity.rs`. Section 7: `locate` in `src/mesh.rs`. Sections 6, 7: the cost statements that SPEC.md quotes.
- J. R. Shewchuk, *Lecture Notes on Delaunay Mesh Generation*, UC Berkeley. Section 2.8: definitions and the Constrained Delaunay Lemma
  (Theorem 13). Section 3.9: `gift_wrap` in `src/cavity.rs`. Section 4.2: the fan from the lexicographically smallest vertex.
- L. Guibas, J. Stolfi, *Primitives for the Manipulation of General Subdivisions and the Computation of Voronoi Diagrams*, ACM
  Transactions on Graphics 4 (1985) 74-123, section 9 and Fig. 23: `src/dt.rs`.
- J. R. Shewchuk, *Adaptive Precision Floating-Point Arithmetic and Fast Robust Geometric Predicates*, Discrete & Computational Geometry 18 (1997)
  305-363, section 4 (ORIENT2D, INCIRCLE): the idea of a floating-point stage with an error bound before exact work. The bounds in `src/pred.rs` are
  our own and proved in SPEC.md section 4; the expansion arithmetic of the paper is not used.
- J. R. Shewchuk, *Triangle: Engineering a 2D Quality Mesh Generator and Delaunay Triangulator* (1996), first sections: ghost triangles, and the remark on alternating cuts (not used).
- R. P. Brent, P. Zimmermann, *Modern Computer Arithmetic*, version 0.5.9 (2010), from the second author's site. Section 1.6.1, Algorithm 1.18
  (BinaryGcd): `gcd_mag` in `src/big.rs`. Section 1.4.5 (exact division from the least significant end, "LSB"): `div_exact`; the book credits this to
  T. Jebelean, *An algorithm for exact division*, Journal of Symbolic Computation 15 (1993), which we did not read. We take one limb of the
  quotient at a time, not the book's Newton iteration on the whole quotient. Section 2.5, equation (2.3) with start value 1: the inverse of the lowest limb in `div_exact`.
- G. Marsaglia, *Xorshift RNGs*, Journal of Statistical Software 8 (2003), issue 14, section 3: the generator `xor64` with the shifts 13, 7, 17 and
  the start value 88172645463325252: `random` in `src/lib.rs`, used in `src/mesh.rs`, `src/cavity.rs`, the tests and `examples/polls.rs`.
  Other start values in the tests are arbitrary.

Cited through another text, not read: D.-T. Lee, A. K. Lin, *Generalized Delaunay Triangulations for Planar Graphs*, Discrete & Computational
Geometry 1 (1986) 201-217 (SPEC.md), through Shewchuk and Brown, who credit them with the lemma (the Lecture Notes, section 2.8, credit them with
formalizing the triangulation); Anglada (`src/cavity.rs`), through the Lecture Notes.

Not obtained: S. W. Sloan, Computers & Structures 47 (1993) 441-450. Nothing is taken from it.

Not from a paper, our own: joining constraints into runs (`src/lines.rs`), the search for the smallest crossing pair, the uniqueness proof in SPEC.md
section 5, the choice of copy of a repeated vertex in gift-wrapping (`opens_to`), the Lawson flips in place of Chew's algorithm, the threshold 24, the merge sort with polls (`sort_by`).

No source code of any other program was read or adapted. No tables of constants.

The numbers in `tests/fixed.txt` come from `check/fixed.py`, our own brute force. `tests/api.rs` also holds the example printed in the documentation of
`scipy.spatial.Delaunay`. MERGE.md states conventions from the documentation pages of SciPy (`scipy.spatial.Delaunay`) and MATLAB (`delaunayTriangulation`, `isInterior`,
`neighbors`, `polyshape/triangulation`); nothing is copied from them.

Black box: `scipy.spatial.Delaunay` (SciPy 1.18.1, Qhull) was run on unconstrained points, for comparison and timing. Nothing else was asked.
No reference for constrained triangulation is installed on this machine.
