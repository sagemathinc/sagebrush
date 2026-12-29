# Sources

## The singular value decomposition and the QR factorization
They are the pack linear-svd-dense's (engine/algo-linear-svd-dense, whose PROVENANCE.md names the source of each function, LAPACK's files mostly): used as a crate. RESULTS and reviews of this pack were
made with a copy of its files, whose arithmetic was the same.

## Double-double arithmetic, only in `check/`
`check/src/dd.rs` is a shared file, taken unchanged (MIT OR Apache-2.0, its licence line is in the file). Its own statement:

> `dd.rs` (sha256 5e4d09cb24f2b1413cad7e137ac49283cdad7803c09d1256157fece5e9a38b18) is written from the papers: error-free transformations
> from Ogita, Rump, Oishi, "Accurate sum and dot product", 2005, doi
> 10.1137/030601818 (Algorithms 1.1, 3.1, 3.2, 3.3, 3.5); addition,
> multiplication and division from Joldes, Muller, Popescu, "Tight and
> rigorous error bounds for basic building blocks of double-word arithmetic",
> 2017, doi 10.1145/3121432 (Algorithms 4, 6, 7, 10, 15, 18), with bounds as
> proved there and in Muller, Rideau, "Formalization of double-word arithmetic,
> and comments on [that paper]", 2022, doi 10.1145/3484514;
> square root from Lefevre, Louvet, Muller, Picot, Rideau, "Accurate
> calculation of Euclidean norms using double-word arithmetic", 2023, doi
> 10.1145/3568672 (Algorithm 8).
> Added by us, with derivations: scaling near the ends of the range, the
> division and square root without a fused multiply-add, and an integer square
> root for builds without `std`. No library source was read. Joldes, Muller and
> Popescu note that the QD library also has the algorithms numbered 4, 6 and 10
> in their paper.

We didn't open these papers for this pack. Rounds 1 and 2 had double-double numbers of their own here, written from memory; this file said that they were "written from the formulas" of Dekker and Knuth, which was false: neither had been opened. They are gone. `src/` has no double-double arithmetic.

## Papers and books for this pack's own code (`angles.rs`, `polar.rs`, `inverse.rs`, `more.rs`)
Opened and read in the parts named (rounds 1 and 2):
- A. Bjorck, G. H. Golub, "Numerical methods for computing angles between linear subspaces", Math. Comp. 27 (1973) 579-594, read as Stanford report CS-TR-71-225 (1971; web.archive.org's copy of i.stanford.edu): theorem 1 (cosines), equations 11 to 13 (sines from (I - P) Q),
  section 4 (the perturbation bound, equation 22, and the remark on scaling columns).
- N. J. Higham, "Computing the polar decomposition - with applications", SIAM J. Sci. Stat. Comput. 7 (1986) 1160-1174 (MIMS EPrint 2007.9): the iteration 3.1, its error 3.8, algorithm Polar with its scaling, the test of section 4 (4.1a to c); section 2 for the nearest unitary matrix (a test).
- Y. Nakatsukasa, N. J. Higham, "Backward stability of iterations for computing the polar decomposition", SIAM J. Matrix Anal. Appl. 33 (2012) 460-479 (MIMS EPrint 2011.103): section 6.1.
- P. Zhu, A. V. Knyazev, "Angles between subspaces and their tangents", arXiv:1209.0523: section 2, definitions.

Cited for credit, **not opened**:
- A. V. Knyazev, M. E. Argentati, "Principal angles between subspaces in an A-based scalar product: algorithms and perturbation estimates", SIAM J. Sci. Comput. 23 (2002) 2008-2040 (not freely available): sine and cosine together, as SciPy's documentation reports it. Their program subspacea.m was not opened.
- N. J. Higham, "Accuracy and Stability of Numerical Algorithms", 2nd ed., 2002: theorem 19.4 (QR), as nu.la-cod-lstsq's SPEC.md quotes it; sections 9.3, 13.2 and 14.3 (LU, inverses).
- G. H. Golub, C. F. Van Loan, "Matrix Computations", 4th ed., sections 2.5.3 and 6.4.3: the distance |P_X - P_Y|. P.-A. Wedin's theorem on singular subspaces. H. Weyl's inequality; the Courant-Fischer theorem. The bound sqrt 2 |E|_F for P (H. Araki, S. Yamagami, 1981).
- Y. Nakatsukasa, Z. Bai, F. Gygi (2010) and R. Byers, H. Xu (2008): named by the handed-over specification nu.la-polar; QDWH and their scaling are not used.

The handed-over specification (nu.la-polar) gave the definition of U and P for all shapes and test cases: the exact ones, Hilbert's matrix of order 12, condition number 1e16, the nearest-matrix property, a flipped column that `check/` must refuse.

## Where each loop comes from
The code of rounds 1 and 2 had another author than round 3. "From memory" means: written from general knowledge of the method with no text open that is on record; which book, paper or program that goes back to can't be said. "Compared" means: read side by side with the text named, **after** the code was written.

| loop | origin |
|---|---|
| `angles.rs`, `between` | Bjorck and Golub's theorem 1 and equation 13. The use of atan2 for all angles, and SPEC.md's two proofs, are ours |
| `angles.rs`, `basis`, `Qr` | Bjorck and Golub, section 4: Householder's QR factorization; the reflectors are la.svd-dense's `geqrf` and `apply_q`. When to take it, the count and `margin`: ours. The tolerance max(m, n) eps s_1 is that of `scipy.linalg.orth` (its source was read) |
| `angles.rs`, `norm` and the distances | definitions (SPEC.md); scaled by the largest number |
| `polar.rs`, `newton` | Higham's algorithm Polar, his 3.1 and 3.8, with |re| + |im| for moduli; on R of A = Q R for a matrix that isn't square. The limits, the hand-over to the SVD and `rcond`: ours |
| `polar.rs`, `accepted` | his conditions 4.1a to c; the test of A - U P for m != n is ours |
| `polar.rs`, `polar` (from the SVD), `hermitian`, `norms` | definitions; blocks of 16 for the memory's sake |
| `inverse.rs`, `inverse`: P A = L U, U^-1, X L = U^-1, the columns' exchanges | **adapted from dgetrf.f, dgetf2.f, dtrtri.f and dgetri.f, LAPACK 3.12.1** (from memory, compared afterwards, Dec 24, 2026; https://github.com/Reference-LAPACK/lapack, tag v3.12.1, directory SRC). The same: the order of all four stages, the blocks and their updates, the last block column first in X L = U^-1, the exchanges backwards; the panel is dgetf2's, scaling by the reciprocal of the pivot. Ours: the pivot is the largest by the larger of |re| and |im|, the diagonal block of U is inverted apart, by back substitution, and multiplied in (dtrtri: a triangular product and a triangular solve), no work in place, None for a pivot of 0 or a number that isn't finite |
| `inverse.rs`, `positive` | **adapted from dpotrf.f and dpotf2.f, LAPACK 3.12.1**, lower triangle (the same way and day). The same: a block column gets the update by all columns before it, then its own factorization, and a pivot that isn't positive ends it. Ours: one product for the diagonal block and the part under it, within the block column after column with single updates (dpotf2: a matrix-vector product), only the verdict is returned |
| `inverse.rs`, `off_unitary`, `adjoint` | definitions |
| `check/`, `basis` | Gram and Schmidt's process, modified, done twice: from memory of the textbook method, no text compared |
| `check/`, `values` | one-sided Jacobi rotations on columns until none turns: from memory of the textbook method, no text compared; the formula derived: x' = c x - s y and y' = s x + c y are orthogonal if t = s / c solves t^2 + 2 z t - 1 = 0, z = (|y|^2 - |x|^2) / (2 x.y), and the smaller root is sign(z) / (|z| + sqrt(1 + z^2)) |
| `check/`, `definite` | Cholesky's factorization row by row, from the equations P = L L^T of the real form; from memory, no text compared |
| `check/`, `angles`, `verify_polar`, the rest | the definitions, in sums of products; the real form [Re -Im; Im Re] is common knowledge |
| `tests/common`, `Rng::next` | SplitMix64 (G. L. Steele, D. Lea, C. H. Flood, OOPSLA 2014, 453-472, not opened), from memory; compared on Dec 24, 2026 with S. Vigna's splitmix64.c (https://prng.di.unimi.it/, public domain): the same steps and constants |
| `tests/common`, `gauss` | Box and Muller's formula (Ann. Math. Stat. 29 (1958) 610-611, not opened) with the cosine, from memory |
| `tests/common`, `ortho`; `tools/*.py`, `gso` | Gram and Schmidt again, two or three times; from memory |
| the other loops of `tests/`, `examples/` and `tools/` | sums, products, scaling, counting: plain, written here |

No source that isn't free (Numerical Recipes, GSL, Octave, R, the QD library ...) was opened for round 3, and none is on record for rounds 1 and 2 but the manual page named below.

## Front ends
- SciPy 1.18.1 (BSD), Python source and docstrings of `subspace_angles` (`scipy/linalg/_decomp_svd.py`) and `polar` (`_decomp_polar.py`): **read, not adapted**. Taken: the conventions (order, count, U = W V^H), the errors, three of the documentation's examples as
  tests, and the cause of deviation 1. `tools/bench.py`'s `polar_gesdd` writes `polar`'s formula on LAPACK's and BLAS's routines, for timing only.
- SciPy as a black box: `tools/compare.py`, `tools/counts.py`, `tools/stretched.py`. Four singular matrices, the long and the stretched examples in `tests/` are from the reviews of rounds 1 and 2; so is the idea of the changes to `basis` and to Newton's limit in round 2.
- MATLAB: https://www.mathworks.com/help/matlab/ref/subspace.html (R2026b), through a tool that summarizes and quotes a page.
- R: the manual page https://stat.ethz.ch/R-manual/R-devel/library/stats/html/cancor.html.
- **To note:** the manual page MASS/html/Null.html was opened in round 1. Its Examples section prints the function's own source (MASS is GPL). It was not used: null spaces are not served, and nothing here follows it.

## Numbers
`tests/mp_cases.txt` is written by `tools/gen_mp.py` with mpmath 1.4.1, `tests/fixed_cases.txt` by `tools/gen_fixed.py` with mpmath 1.3.0 and 60 digits (eigenvalues of A^H A, projectors, and Higham's iteration by SPEC.md's rules for the count of steps; none of our code). Chosen here: the block size 48 of `inverse.rs`; Newton's limits 1e12 (condition), 1e-2 and 1e-8 (steps; 1e-2 is Higham's), 30 steps; the factor 4 above which R's singular values decide; 20 (max(m, n) + 4) eps in the tests.
