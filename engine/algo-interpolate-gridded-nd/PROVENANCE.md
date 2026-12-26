# Sources

Papers read:
- C. de Boor, *Efficient computer manipulation of tensor products*, ACM Trans. Math. Software 5 (1979) 173-182 (the author's PDF, ftp.cs.wisc.edu/debooron/tensor.pdf): the Lemma and its Corollary (one 1-D routine per axis, applied in turn), "Tensor products of univariate interpolation schemes" (coefficients, then evaluation).
  This stands in for chapter 17 of his book *A Practical Guide to Splines*, which the entry names and which was **not obtained**.
- The 1-D rules, with their papers (Keys, Akima, Fritsch-Carlson, Moler, Ionita), are those of `../itp.piecewise-cubic` (its PROVENANCE.md); the B-splines those of `../sp.bspline`. Not read again here. The Hermite and convolution weights in `src/axis.rs` and `src/interpolant.rs` follow from formula (H) of the first pack's SPEC.md.

**Not obtained:** A. Weiser, S. E. Zarantonello, *A note on piecewise linear and multilinear table interpolation in many dimensions*, Math. Comp. 50 (1988): the publisher refused the download. Not needed: multilinear interpolation is the tensor product of the line.

SciPy 1.18.1 (BSD-3-Clause, `LICENSE-SCIPY.txt`), source code:
- `Interpolant::new` in `src/interpolant.rs`, the three lines that make Quintic's knots (x_0 six times, x_3..x_{n-4}, x_{n-1} six times): adapted from `interpolate/_bsplines.py`, `_not_a_knot`, SciPy 1.18.1. The rule itself is de Boor's; `quintic_row` in `check/check.py` has the same three terms.
- `tests/edge.rs`, `scipy_documented_examples`: data and printed results adapted from the docstrings of `interpolate/_rgi.py`, SciPy 1.18.1.
- `interpolate/_rgi.py`, code: read, not adapted. Taken from it: which method names there are, minimum numbers of points, which methods refuse NaN, the order of axes for 'pchip' (last first), a tie of 'nearest' goes down, what bounds_error and fill_value mean. `src/scipy.rs` maps these to this pack's methods;
  the evaluation (window search, weights, contraction) is organised differently.
- `interpolate/_ndbspline.py`, `make_ndbspl`: read, not adapted. Taken from it: the default solver and its absolute tolerance of 1e-6, for the comparison. It solves one sparse system for all axes together; `quintic` here solves axis by axis, after de Boor 1979.

Code of other packs is used by path, none is copied here. `../sp.bspline` has a loop ported from SciPy's `_deBoor_D` (its PROVENANCE.md, with the notice); `../itp.piecewise-cubic` says what it read in its own. Who ships this crate ships those too, with their licence files.

Documentation (MathWorks, R2026b, read through a page-reading tool that summarises, on 22 December 2026): `griddedInterpolant`, `interp2`, `interp3`, `interpn`, *Interpolating Gridded Data*; MATLAB Answers 233787 and 215335 for the warning that 'cubic' becomes 'spline'.
Sizes and values from those pages are in `tests/edge.rs` where the pages give any (most show plots only). SciPy's docstring examples are there too.

Black box: SciPy 1.18.1, NumPy 2.5.1 (`tools/compare_scipy.py`). No MATLAB was available.

A third review (23 December 2026) of the second version corrected SPEC.md: size limits, Quintic's norms and errors, digits lost far outside. The sample behind Quintic's table is the reviewer's, run by the reviewer; the errors far outside were measured again here, with the same result. Tests written from its examples and its surviving mutants: `sizes_at_the_limits`, `quintic_on_uneven_steps`, `far_outside_in_two_dimensions`, `derivatives_in_a_short_end_piece`,
`four_points_and_their_longest_step`, `grid_equals_points_near_overflow`, the end of `gridded_interpolant`.
`tests/values.txt` and the numbers marked (R) in `tests/values.rs` are from our own `check/make_values.py` and `check/check.py`, in rational arithmetic; no published table was used for them. The data are made up.

Two reviews of the first version (22 December 2026) found the faults listed in RESULTS.md. Tests were written from their examples: spline beyond a short end step, derivatives in extreme units, overflow beside the piece, 2^24 columns, geometric axes for Quintic. The three wrong answers of the short end step are among the broken outputs in `check/check.py`.

No Sage, R, Octave or other GPL program was run for this pack. Running a reviewer's script showed a few lines of SciPy's `_cubic.py` (BSD-3-Clause) in NumPy's overflow warnings: not used.

The rule for the spline beyond an end is that of `../itp.piecewise-cubic`, round 3 (SPEC.md, "Beyond the ends" and proof 6), written again in `src/beyond.rs` as weights of the data. That pack's source was read too, not only its SPEC.md: the elimination in `many` follows its `eliminate`, and its `tail` was read (`src/slopes.rs`); its `end_cubic` was not copied.
The dot product in `Beyond::at` is Algorithm 5.3 (Dot2) of the paper by Ogita, Rump and Oishi named next, read for it, with one term added: the low part of each weight times the value, in the sum of the rounding errors. The exact sum and product in it are `dd.rs`'s.

Arithmetic with pairs of doubles, `src/dd.rs`, a file shared by several packs, copied unchanged:

`dd.rs` (sha256 5e4d09cb24f2b1413cad7e137ac49283cdad7803c09d1256157fece5e9a38b18) is written from the papers: error-free transformations from Ogita, Rump, Oishi, "Accurate sum and dot product", 2005, doi 10.1137/030601818 (Algorithms 1.1, 3.1, 3.2, 3.3, 3.5); addition, multiplication and division from Joldes, Muller, Popescu, "Tight and rigorous error bounds for basic building blocks of double-word arithmetic", 2017, doi 10.1145/3121432 (Algorithms 4, 6, 7, 10, 15, 18), with bounds as proved there and in Muller, Rideau, "Formalization of double-word arithmetic, and comments on [that paper]", 2022, doi 10.1145/3484514; square root from Lefevre, Louvet, Muller, Picot, Rideau, "Accurate calculation of Euclidean norms using double-word arithmetic", 2023, doi 10.1145/3568672 (Algorithm 8). Added by us, with derivations: scaling near the ends of the range, the division and square root without a fused multiply-add, and an integer square root for builds without `std`. No library source was read. Joldes, Muller and Popescu note that the QD library also has the algorithms numbered 4, 6 and 10 in their paper.

Earlier versions of this pack had their own sum, product and quotient of pairs (`pair.rs`), written from memory before any paper on it was read, with the same steps as those `itp.piecewise-cubic` had then, whose source had been read; that they were remembered from the QD library couldn't be excluded. They have been removed. `dd.rs` was not made from them. `check/` has no arithmetic with pairs; it uses fractions.

That pack's `pchip_end`, `brodlie` and `same` are adapted from SLATEC (public domain); it is used by path and carries its own LICENSE-SLATEC.txt.

Derived here: the norm of the inverse from one alternating solution, with the theorem on total positivity from general knowledge (S. Karlin, *Total Positivity*, 1968; the book was **not obtained**).

Constants: 4 ulp and 2^-30 (equal steps) and 58 points, 2^-54, 2^-96 (beyond the ends) come with the first pack; 2^-56 is a choice; 2^-900 (smallest step), 2^+-400 (data), 2^-500 and 2^450 (when a grid goes axis by axis), 1e-6 and 2^33 (when Quintic refuses) are choices. No tables.
