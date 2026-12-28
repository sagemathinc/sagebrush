# Sources

## Papers (opened)
- Y. Nakatsukasa, O. Sete, L. N. Trefethen, "The AAA algorithm for rational approximation", SIAM J. Sci. Comput. 40 (2018) A1494-A1522, arXiv:1612.00337. Section 2 (equations 2.1 to 2.5, theorem 2.1), section 3 (the step, the Loewner matrix 3.6, the pencil 3.11), section 4 (the program printed there, the errors and poles of tan), section 5 (clean-up), 6.2 and 6.7 (examples). The printed programs (figures 4.1 and 5.1) were read.
- S.-I. Filip, Y. Nakatsukasa, L. N. Trefethen, B. Beckermann, "Rational minimax approximation via adaptive barycentric representations", arXiv:1705.10132, section 2.1: degrees and vanishing moments.
- D. A. Bini, V. Noferini, "Solving polynomial eigenvalue problems by means of the Ehrlich-Aberth method", arXiv:1207.6292: the Ehrlich-Aberth step. Opened after src/roots.rs was written, to compare.
- J. Demmel, K. Veselic, "Jacobi's method is more accurate than QR", LAPACK Working Note 15, https://www.netlib.org/lapack/lawnspdf/lawn15.pdf: algorithm 3.1 (two-sided rotations), 4.1 (one-sided rotations with the product accumulated), 5.2 (inverse iteration).
- Z. Drmac, K. Veselic, "New fast and accurate Jacobi SVD algorithm: I", LAPACK Working Note 169, https://www.netlib.org/lapack/lawnspdf/lawn169.pdf, section 1: Hestenes' method, A V = U S with V the product of the rotations, and the angle of a rotation.
- "Templates for the solution of algebraic eigenvalue problems", section on inverse iteration, https://www.netlib.org/utk/people/JackDongarra/etemplates/node96.html.
- NIST Digital Library of Mathematical Functions, https://dlmf.nist.gov/5.11, equation 5.11.1 (Stirling's series, in tests/).
- G. Steele, S. Vigna, "Computationally easy, spectrally good multipliers for congruential pseudorandom number generators", arXiv:2001.05304, table of good multipliers for m = 2^64 (the 64 bit multiplier of `Rng`, in tests/).
- T. Ogita, S. M. Rump, S. Oishi, "Accurate sum and dot product", 2005, doi 10.1137/030601818, https://www.tuhh.de/ti3/paper/rump/OgRuOi05.pdf: algorithms 1.1 (Dekker), 3.1 (Knuth), 3.2 (Dekker), 3.3 (Veltkamp), for src/double.rs. Opened in round 5 after that file was written, to compare; the four are the same.
- The five before that one were opened in round 3, after the code was written, to compare; the formulas agree.
- For dd.rs in check/: see below.

Cited for credit, **not opened**: J.-P. Berrut, L. N. Trefethen, "Barycentric Lagrange interpolation", SIAM Review 46 (2004), section 9.2 (named by the entry); C. B. Moler, G. W. Stewart, "An algorithm for generalized matrix eigenvalue problems", SIAM J. Numer. Anal. 10 (1973) (QZ); L. W. Ehrlich, Comm. ACM 10 (1967), and O. Aberth, Math. Comp. 27 (1973) (simultaneous Newton steps); B. T. Smith, "Error bounds for zeros of a polynomial based upon Gerschgorin's theorems", J. ACM 17 (1970) (the discs; derived in SPEC.md); P. P. M. de Rijk (1989) (one-sided Jacobi, known here through the pack la.svd-dense).

## Permissively licensed source
- **LAPACK 3.2** (modified BSD; LICENSE-LAPACK.txt has the licence of 3.2 and that of 3.12.1), https://netlib.org/lapack/complex16/zhgeqz.f, zgghrd.f, zlartg.f: opened before src/qz.rs was written. https://www.netlib.org/lapack/double/dgeqr2.f and dlarfg.f (3.2): opened in round 3 to compare with `triangle`.
- **The pack la.svd-dense** (its files are "(MIT OR Apache-2.0) AND BSD-3-Clause"), src/jacobi.rs: opened before src/smallest.rs was written. Its own provenance: "`jacobi.rs`: `jacobi`, the sweeps, adapted from dgesvj.f, LAPACK 3.12.1", Drmac and Veselic 2008, de Rijk 1989.
- **SciPy 1.18.1** (BSD), scipy/interpolate/_bary_rational.py, whose head carries the licence of the Chebfun developers (BSD): read, not adapted. Taken from it: what `scipy_samples` and `scipy_options` have to do, and the knowledge that a single weight vector can be too sparse ("aim for non-sparse weight vector"); our answer to that is another one. Its docstring gave the clean-up rule with the distance; ours was fixed after reading it.
- Chebfun: no file was opened; only the paper's figures.

## Where each loop comes from
| loop | origin |
|---|---|
| fit.rs, `aaa`: choice of the point, stop, history | the paper, section 3 and figure 4.1. Ours: errors over all samples through `Rational`, the limit, the choice of two weight vectors, NaN as infinitely wrong |
| fit.rs, clean-up | the paper, section 5, with the criterion and the way back described in SPEC.md |
| fit.rs, `Data::weights` | equation 3.6 |
| smallest.rs, `triangle` | Householder's reflections I - t v v^H: what dgeqr2.f and dlarfg.f (LAPACK 3.2) do, compared with them in round 3. The same sign (R's diagonal entry has the opposite phase of x_0) and the same v up to a factor; not taken: v with first entry 1, their rescaling loop. The scaling here is explained in the comment |
| smallest.rs, `sweeps`, `turn`, `cosine` | **adapted from la.svd-dense/src/jacobi.rs, itself adapted from dgesvj.f, LAPACK 3.12.1**: row by row with de Rijk's pivoting, the tangent of the rotation, the tolerance max(4, sqrt n) U. Ours: the stop after a sweep whose largest cosine is below 4 n U, columns set to 0 at 1e-60 |
| smallest.rs, `from_left` | Drmac and Veselic's use of R^H, after the same file; ordering the columns once instead of pivoting is ours |
| smallest.rs, `from_right`, `sharpen`, `mix` | rotations accumulated: Hestenes' method, Working Note 169, section 1, and Working Note 15, algorithm 4.1; one step of inverse iteration: "Templates" and Working Note 15, algorithm 5.2, there with a shift, here with shift 0 and two triangular systems; `mix` with its factors derived in SPEC.md. The least length in `sweeps` (round 3): SPEC.md, "The weights" |
| qz.rs, `eigenvalues`: triangular B, Hessenberg A | **adapted from zgghrd.f, LAPACK 3.2**: the order of the rotations |
| qz.rs, `eigenvalues`: the iteration | **adapted from zhgeqz.f, LAPACK 3.2**: the tests for small entries, the shift from the last 2 x 2 block, the exceptional shift every tenth time, the sweep. Not taken: the treatment of zeros on B's diagonal (moved to rounding level here), the search for two small subdiagonals, Schur vectors. The smaller root of the quadratic is written with the larger one, ours |
| qz.rs, `rotation` | what zlartg.f defines (c real); the formula is written here, without its scaling |
| qz.rs, `sqrt` | derived in SPEC.md, "Poles and zeros", 2 |
| roots.rs, `pencil` | equation 3.11 of the paper; the deflation by two reflections is derived in SPEC.md |
| roots.rs, `polish` | Ehrlich and Aberth's step, as in Bini and Noferini (compared after writing: the same formula). In the barycentric form and with offsets: derived in SPEC.md |
| roots.rs, `discs`, `pairs`, moments, residues | derived in SPEC.md |
| double.rs (round 5) | `two_sum`, `quick`, `split`, `two_prod`: algorithms 3.1, 1.1, 3.2, 3.3 of Ogita, Rump, Oishi. Sums, products, the long division and the complex quotient a conj(b) / |b|^2 on top of them: written here. Not taken from check/src/dd.rs |
| roots.rs, `exact`, `without_moments`, `FineSum`, `small_roots` (round 5) | written here; derived in SPEC.md, "Poles and zeros", 3. That a root lies within n |P / P'| is two lines there |
| roots.rs, `level`, `settle`, `beside_nodes` (round 2) | written here, the reasons in SPEC.md, "Poles and zeros", points 0 and 3; no source. The step in `polish` is the same quotient as before, multiplied by g so that it can't leave the range |
| rational.rs, `parts`, `bounded` | the barycentric form times delta, and its error bound: derived in SPEC.md |
| scalar.rs, `Wide` (round 2) | numbers with their exponent apart: written here, the plain rules for products, quotients and sums |
| scalar.rs, the rest | sums, scaling by powers of 2 through the bits of a number, complex quotient a conj(b) / |b|^2 of scaled numbers: written here, plain |
| check/src/lib.rs, `eigenvalues` | Jacobi's two-sided rotations: Working Note 15, algorithm 3.1 (tangent of the smaller angle), compared in round 3; for a Hermitian matrix the phase of the entry is taken out first. The rest of check/ is written from the definitions in SPEC.md, in round 2 too: the radius is its formula computed again in double-double, the numbers with exponents apart (`wide`, `times`, `over`, `total`) are its own, and the estimate `stray` and the union of discs (`group`, `reach`) are explained in its comments; `left_out` (round 5) uses the same bound n |P / P'| for single roots; `solve` (round 4) finds all roots in double-double by Ehrlich and Aberth's step (Bini and Noferini) in the form derived in SPEC.md, and proves them by the discs derived there |
| tests/, tools/, examples/ | written here. `gamma` in tests/paper.rs: the first terms of Stirling's series, DLMF 5.11.1. `Rng`: a multiplicative congruential generator with an odd increment; the multiplier 0xd1342543de82ef95 is in Steele and Vigna's table for m = 2^64; nothing depends on its quality. tests/fixed_data/ is the output of tools/fixed.py, which was written from SPEC.md, not from src/ |

`check/src/dd.rs` is the shared file, unchanged (sha256 5e4d09cb24f2b1413cad7e137ac49283cdad7803c09d1256157fece5e9a38b18): it is written from the papers: error-free transformations from Ogita, Rump, Oishi, "Accurate sum and dot product", 2005, doi 10.1137/030601818 (Algorithms 1.1, 3.1, 3.2, 3.3, 3.5); addition, multiplication and division from Joldes, Muller, Popescu, "Tight and rigorous error bounds for basic building blocks of double-word arithmetic", 2017, doi 10.1145/3121432 (Algorithms 4, 6, 7, 10, 15, 18), with bounds as proved there and in Muller, Rideau, "Formalization of double-word arithmetic, and comments on [that paper]", 2022, doi 10.1145/3484514; square root from Lefevre, Louvet, Muller, Picot, Rideau, "Accurate calculation of Euclidean norms using double-word arithmetic", 2023, doi 10.1145/3568672 (Algorithm 8). Added by its authors, with derivations: scaling near the ends of the range, the division and square root without a fused multiply-add, and an integer square root for builds without `std`. No library source was read. Joldes, Muller and Popescu note that the QD library also has the algorithms numbered 4, 6 and 10 in their paper.

## Black boxes
SciPy 1.18.1 `AAA`, NumPy 2.5.1, mpmath (60 digits) in tools/, and for the values of two tests in tests/fixed.rs (roots of the polynomial d prod (x - z_j)).

Read for MERGE.md, documentation only: SciPy's page of `AAA`; a search result's summary of MathWorks' page of `rational` (RF Toolbox).

## Numbers
No tables. Chosen here: 2^-400 (`Spread`), 1e-60 (a column that is 0), 2 n U and 2 U (`mix`), 4 (m + 16) U (a root is accepted), the limits on sizes, the numbers of sweeps and steps; since round 2: 2^900 (`Range`, reason in SPEC.md), 1e-9 and 1e-3 (two values are one root, `settle`), eight rounds (`anchor`); since round 3: 1e-280 and 1e-290 (`sweeps`), since round 4 the factor 3 in `check_fit` (measured: RESULTS.md, "What check/ lets through"); its estimate `likely` is derived in its comment; since round 5: 4e-31 and 4e-32 (errors of a product and a sum with 31 digits, rounded up from 2^-102 and 2^-104), 1e5 and 7 moments (SPEC.md), 1e-9 and 1000 in check/'s `left_out`.
