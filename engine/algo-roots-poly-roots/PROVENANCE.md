# Provenance

Nothing here was taken from the source of a GPL program. No code was copied, but
`src/dense.rs` follows LAPACK routines step by step, and the companion matrix is NumPy's: see "Code read or adapted".

## Papers (the parts read are named)

| source | used for |
|---|---|
| J. L. Aurentz, T. Mach, R. Vandebril, D. S. Watkins, *Fast and backward stable computation of roots of polynomials*, SIAM J. Matrix Anal. Appl. 36 (2015) 942-973; read as KU Leuven report TW 654 (2014), §3-§7 | `core_chase.rs`: factored form (4.4), entries of R (§4.1), single and double shift chases (§5), turnover and fusion (§6.2) |
| J. L. Aurentz, T. Mach, L. Robol, R. Vandebril, D. S. Watkins, *..., Part II*, SIAM J. Matrix Anal. Appl. 39 (2018) 1245-1269; arXiv:1611.02435v3, §3-§5 | the turnover that conserves s1 s2, (5.3); the cheap renormalization (§5.1); the experiment of figures 5.1-5.4 (`tools/backward.py`) |
| A. Edelman, H. Murakami, *Polynomial roots from companion matrix eigenvalues*, Math. Comp. 64 (1995) 763-776; author's copy at math.mit.edu, §1-§3 | what backward error to report; that eigenvalue error need not be small coefficient by coefficient |
| B. T. Smith, *Error bounds for zeros of a polynomial based upon Gerschgorin's theorems*, J. ACM 17 (1970) 661-674. **The paper itself was not obtained**; its theorem is quoted as Theorem 2.5 of arXiv:1110.3463, which was read | T1. SPEC.md §2 proves it from Gershgorin's theorem, so nothing rests on the citation |
| D. A. Bini, L. Robol, *Solving secular and polynomial equations: a multiprecision algorithm*, J. Comput. Appl. Math. (2014), §6, Theorem 13, §6.1 | Ehrlich-Aberth iteration; starting points from the Newton polygon; moving a cluster to the root of p^(m-1) and re-solving. The paper only: its program MPSolve (GPL) was neither read nor run |
| (own) successive polygon edges are turned by the golden angle | `polygon_starts`; the papers turn them by 2 pi/n or so, which failed for (x+1)^n (SPEC.md §3) |
| D. A. Bini, *Numerical computation of polynomial zeros by means of Aberth's method*, Numer. Algorithms 13 (1996) 179-200: **abstract only**; and D. A. Bini, V. Noferini, M. Sharify, arXiv:1206.3632, §1 | origin of the polygon starts |
| M. Joldes, J.-M. Muller, V. Popescu, *Tight and rigorous error bounds for basic building blocks of double-word arithmetic*, ACM TOMS 44 (2017), read as HAL hal-01351529v3: Algorithms 1, 2, 4, 6, 8 and Theorems 2.2, 3.1, 4.2 | `dd.rs` (table below) and the bound 10(n+1)u^2 |
| J. Sorenson, J. Webster, *Strong pseudoprimes to twelve prime bases*, Math. Comp. 86 (2017); arXiv:1509.00864 | the primality test in `exact.rs` is deterministic below 318665857834031151167461 |

**`src/dd.rs`, function by function** (the original author's statement, round 3):

| our function | source |
|---|---|
| `fast_two_sum` | Joldes, Muller, Popescu (2017), Algorithm 1 (Fast2Sum) |
| `two_sum` | the same, Algorithm 2 (2Sum) |
| `Dd::add` | the same, Algorithm 6 (AccurateDWPlusDW) |
| `Dd::add_f` | the same, Algorithm 4 (DWPlusFP) |
| `Dd::mul_s`, `Dd::mul_f` | the same, Algorithm 8 (DWTimesFP2) |
| `two_prod` | calls `two_product` of the shared module `src/shared/dd.rs` (below): Ogita, Rump, Oishi (2005), Algorithm 3.3 with Split, Algorithm 3.2 (Algorithm 3.5 with an FMA build) |

Round 3's `split` and `two_prod`, which were written from memory (memory of the QD library could not be excluded for them), are deleted; `Sp` now only holds the factor.

**Shared double-word module** `src/shared/dd.rs`, copied unchanged (MIT OR Apache-2.0, its licence line is in the file); only its `two_product` is called. Its statement:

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

Its condition for an exact `two_product` (ab finite, e_a + e_b >= -970) and what the pack's error bound needs outside it: SPEC.md §2.

**QD (Hida, Li, Bailey) double-double library**: according to the original author, no QD file (dd_inline.h, dd_real.*, inline.h) and not its
manual was opened while dd.rs was written (the two functions written from memory are replaced, above). What the pack's own record shows: none of the pack's files, its two earlier commits, or
the review reports names a QD file. QD 2.3.22 is installed on the work VM as part of its Sage environment
(the headers under `include/qd/` and `share/doc/qd/qd.pdf` of that environment). Their access times (ext4, relatime) are those of the image, 2026-11-12, so
none of them was read on that VM after the image was made (relatime would have updated a time over a day old). Round 3 did not
open them either; only their metadata was looked at.

**Textbook methods and constants, and their origins** (written without a source open, except where a file is named; nothing from a non-free book or a library):

| where | method | origin |
|---|---|---|
| `C64::div` (types.rs) | Smith's complex division | R. L. Smith, *Algorithm 116: Complex division*, Comm. ACM 5 (1962) 435 |
| `C64::sqrt` (types.rs) | principal square root from sqrt((\|x\| + \|z\|)/2) and y/(2t) | P. Friedland, *Algorithm 312: Absolute value and square root of a complex number*, Comm. ACM 10 (1967) 665 |
| `components` (cert.rs) | union-find with path halving | R. E. Tarjan, J. van Leeuwen, *Worst-case analysis of set union algorithms*, J. ACM 31 (1984) 245-281 |
| `polygon_starts` (refine.rs) | upper convex hull of (k, log\|a_k\|) by one left-to-right scan with a stack | A. M. Andrew, *Another efficient algorithm for convex hulls in two dimensions*, Inform. Process. Lett. 9 (1979) 216-219 (the monotone-chain scan) |
| `is_prime` (exact.rs) | the strong probable-prime test, one loop of squarings per base | M. O. Rabin, *Probabilistic algorithm for testing primality*, J. Number Theory 12 (1980) 128-138; the definition of a strong pseudoprime as stated in Sorenson and Webster (above), §1, which the loop follows |
| unit tests in dd.rs and cert.rs | xorshift64 with the shifts (13, 7, 17) | G. Marsaglia, *Xorshift RNGs*, J. Stat. Softw. 8 (2003), issue 14 |
| `poly_from_roots` (front.rs) | numpy.poly's convention: highest power first, leading coefficient 1, a real result when the roots are closed under conjugation | `poly` in numpy/lib/_polynomial_impl.py, NumPy 2.5.1: read, not adapted (the convention only; the products are our double-word ones) |
| `polygon_starts` (refine.rs) | the angle offset 0.7 added to every starting point | own choice, no source: it keeps the points off the real axis and off the symmetric positions of x^m - c. Bini (1996), whose starting points these follow, was read as abstract only, so no constant is taken from it |
| `complex_roots` (core_chase.rs) | Wilkinson shift; every 10th iteration the exceptional shift a22 + 0.75 \|a21\| + 0.31 i \|a21\| | the iteration count and the factor 0.75 (DAT1) as in SRC/zlahqr.f, LAPACK 3.12.1 (read; our `hqr_complex` follows it); zlahqr's exceptional shift is real, the imaginary part 0.31 i is our own, to leave the real axis. zlahqr takes \|Re a21\| where we take the modulus; its subdiagonal is real there, so the two agree |
| `real_roots` (core_chase.rs) | double shift: every 10th iteration the exceptional shift with trace 2(0.75 s + a22) and determinant (0.75 s + a22)^2 + 0.4375 s^2; otherwise the eigenvalues of the corner (`eig2`, dlanv2), and of two real ones the one nearer a22, used twice | adapted from SRC/dlahqr.f, LAPACK 3.12.1 (DAT1 = 3/4, DAT2 = -0.4375, the choice of the nearer real shift) |
| tests/common/mod.rs | splitmix64 | G. L. Steele, D. Lea, C. H. Flood, *Fast splittable pseudorandom number generators*, OOPSLA 2014 |

T2, T3, the lemma in T3 and the modular test for multiple roots were worked out for this pack; the proofs are in SPEC.md.
The check uses Pellet's theorem as stated in arXiv:1206.3632, §1.

## Code read or adapted

**LAPACK 3.12.1** (Debian's `lapack_3.12.1.orig.tar.gz`; modified BSD, full text in `LICENSE-LAPACK.txt`). All in `src/dense.rs`:

| our function | source |
|---|---|
| `balance` | adapted from SRC/dgebal.f and SRC/zgebal.f, LAPACK 3.12.1 (the scaling loop) |
| `hqr_real` | adapted from SRC/dlahqr.f, LAPACK 3.12.1 |
| `hqr_complex` | adapted from SRC/zlahqr.f, LAPACK 3.12.1 |
| `eig2` | adapted from SRC/dlanv2.f, LAPACK 3.12.1 (eigenvalues only) |
| `larfg`, `zlarfg` | adapted from SRC/dlarfg.f and SRC/zlarfg.f, LAPACK 3.12.1 |
| `companion_eigenvalues` | the scaling of a matrix with entries above 2^459 adapted from SRC/dgeev.f, LAPACK 3.12.1 |

SRC/dhseqr.f: read, not adapted. Taken from it: up to order 75 it calls dlahqr (`DENSE_LIMIT`).

**NumPy 2.5.1** (BSD, full text in `LICENSE-NUMPY.txt`):

| our function | source |
|---|---|
| `companion_eigenvalues` (dense.rs) | the layout of the matrix (first row -p[1:]/p[0], ones below the diagonal) adapted from `roots` in numpy/lib/_polynomial_impl.py, NumPy 2.5.1 |
| `numpy_roots` (front.rs), and in lib.rs the stripping of zeros and the place of the roots 0 (last) | adapted from the same function, NumPy 2.5.1 |
| `numpy_polyroots` | `polyroots` and `polycompanion` in numpy/polynomial/polynomial.py: read, not adapted. Taken from it: the result is sorted. The roots are computed as for `numpy_roots`, not from `polycompanion`'s matrix |

A NumPy warning printed one more source line of `roots` (the division that forms the first row) while the tools ran.

Numerical constants: the thresholds of LAPACK's routines (0.95, 0.75, -0.4375, 10, 20, 30, 75) come from the files above;
the others are powers of 2 or tolerances explained where they stand. There are no tables. Test generators: see the table of textbook methods above (round 2 said splitmix64 for all of them; the unit tests use xorshift64).

## Documentation

MathWorks' page for `roots` (R2026b): its algorithm. The tests' polynomials are our own. R's page for `polyroot` (4.7.0).

## Black boxes asked

numpy.roots and polyroots 2.5.1 (values, order, edge cases, time); R 4.3.3 `polyroot` (order, zeros, NaN: `polyroot`
stops with an error on NaN and Inf, returns complex(0) for the zero polynomial, and gave increasing moduli for only 55 of
1000 random polynomials of degree 8). High-precision references: gmpy2 with an iteration written for `check/mp_check.py` (also for `tools/refs_r3.py`, the data of
`tests/regressions.rs`). The fixed numbers of `tests/values.rs` and of the unit tests `fixed_...`: mpmath in 80 digits, from the formulas of SPEC.md
(`tools/refs_fixed.py`); the order of the roots there from numpy.roots 2.5.1. PARI/GP 2.15.4 `polroots` (black box, values only) for four exact integer products where that iteration does not
converge, and as a cross-check of the degree-230 and degree-250 references (largest difference 3e-1569 relative, at 1500 digits).
