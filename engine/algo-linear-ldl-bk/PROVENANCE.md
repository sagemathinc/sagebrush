# Sources

**Read**
- N. J. Higham, *Stability of the diagonal pivoting method with partial pivoting*, SIAM J. Matrix Anal. Appl. 18 (1997) 52-65,
  doi:10.1137/S0895479895290371, author's PDF at nhigham.com. Algorithm 1 (the Bunch-Kaufman rule), the 3 x 3 example of unbounded L, section 4 (theorems 4.1 and 4.2, the bound of |L||D||L^T|).
- N. J. Higham, *Notes on Accuracy and Stability of Algorithms in Numerical Linear Algebra* (1999), section 3.1, PDF at nhigham.com: algorithm 3.4 (bounded
  Bunch-Kaufman, that is rook pivoting), its three properties, the derivation of alpha, theorems 3.2 and 3.3, the constant 36 n rho.
- LAPACK 3.5.0 (modified BSD licence, LICENSE-LAPACK.txt), from the archive at netlib.org, per function in the table below: `dsytf2.f`, `dsytf2_rook.f` (tests, ties, order of interchanges, the 2x2 pivot's
  scaled inverse), `dlasyf.f` (the left-looking panel), `dsytrs.f`, `dsyconv.f`, `dlacn2.f` (the estimator); and for complex matrices `zhetf2.f`,
  `zlahef.f`, `zhetrf.f` (|re| + |im| as the size of an entry, the format of `ipiv`), `zsytf2_rook.f`, `zhetf2_rook.f` (the same for rook, where this pack takes the modulus). Structure and formulas were followed; the code was written in Rust with
  one internal case (lower, forward) in the place of LAPACK's many.
- SciPy 1.18.1 (BSD): `scipy/linalg/_decomp_ldl.py`, read, not adapted; and the docstring of `scipy.linalg.solve`. Taken from it: which LAPACK routine is called for which arguments, that `lower` picks both the triangle and the order, that an imaginary
  diagonal is ignored with a warning, the check for NaN and infinity, and what `lu`, `d`, `perm` mean. Its steps (decoding `ipiv`, rebuilding the triangular factor) have no counterpart here: `front::scipy_ldl` permutes the rows of the factor that `ldl` has complete.
- MathWorks documentation pages `ldl` and `mldivide` (R2026b): behaviour and the numbers of the examples, which are in tests/front_ends.rs.
- The manual pages `BunchKaufman-class` and `BunchKaufman-methods` of R's Matrix package (documentation, not source): the identity A = P1' U DU U' P1, `uplo = "U"` as the default for a
  plain matrix, the slots `x` and `perm` in the format of xSYTRF.
- `engine/nd/src/gemm.rs`, the frozen engine's matrix product, for its interface.

**Per function**
| function | source |
|---|---|
| `factor::Work::pick`, `off_max` | adapted from dsytf2.f, dsytf2_rook.f, zhetf2.f, zsytf2_rook.f and zhetf2_rook.f, LAPACK 3.5.0: the order of the tests, ties, |re| + |im|. Own: comparing quotients and scaled sizes, errors for NaN and infinity, `Reject` |
| `factor::sym_swap`, `Work::interchange` | adapted from dsytf2.f and dlasyf.f, LAPACK 3.5.0 |
| `factor::Work::form`, `Work::trailing`, `factor::factor` | adapted from dlasyf.f, zlahef.f, dsytrf.f and dsytf2.f, LAPACK 3.5.0: the left-looking panel, L and W = L D, the 2x2 pivot's scaled inverse. Own: `lower_update` by halves, `on_grid`, scaling of tiny pivots |
| `solve::solve_core` | adapted from dsytrs.f, LAPACK 3.5.0 (order of the sweeps, the scaled 2x2 solve) |
| `solve::inverse_norm1`, `Ldl::rcond` | adapted from dlacn2.f and dsycon.f, LAPACK 3.5.0. Own: the third start, the scaling |
| `Ldl::lapack` | adapted from dsyconv.f, LAPACK 3.5.0 (which interchanges the packed format leaves out), and the description of `ipiv` in dsytrf.f, zhetrf.f and dsytf2_rook.f |
| `scalar::divc`, `smith` | derived here: SPEC.md, "Small formulas", 1. The formula is known as Smith's (R. L. Smith, *Algorithm 116: Complex division*, Comm. ACM 5 (1962) 435, not opened). The scaling by powers of 2 is ours |
| `scalar::modulus` | derived here: "Small formulas", 2. LAPACK's `dlapy2.f` has the same formula for the second case; it was opened (3.5.0) only on 2026-12-23, to compare |
| `solve::inverse_norm1`, the numbers of the third start | xorshift with shifts 13, 7, 17: G. Marsaglia, *Xorshift RNGs*, J. Stat. Softw. 8 (2003), no. 14, section 3: the function `xor64` (p. 4), and the triple in the table of 64-bit ones (p. 3) |
| `scalar`: `scan`, `argmax`, `all_finite`, `sub_cols`; `solve::dot`; `factor::norm1` | derived here, from the definitions of a maximum, y - M c, an inner product and the 1-norm; all but the last are cut into 8 or 4 parts for vector instructions |
| `scalar`: `Size`, `exponent`, `pow2`, `ldexp` | derived here: "Small formulas", 3 |
| `Scalar::left`, `Scalar::update` | derived here: the identity at the head of src/scalar.rs; the product itself is the engine's (`engine/nd`) |
| `factor::load`, `on_grid`, `ldl` | derived here: SPEC.md, "Scaling" and "D at A's size" |
| `Ldl::solve`, `inverse`, `det` | derived here: SPEC.md, "Solve"; the inverse is the solve with the identity; the determinant is the product over D's blocks |
| `cert` | derived here: SPEC.md, "The certificate" |
| `front::backward_error` | the definition: the largest over the columns of \|b - A x\| / (\|A\| \|x\| + \|b\|) in maximum norms (SPEC.md, "Solve") |
| the rest of `front` | permutations and copies, no numerical loop |

**The checker, tests and tools**
| loop | source |
|---|---|
| check/ `measure`, `residual`, `indefinite`, `d_inertia` | derived here: the definitions in SPEC.md, "The checker", and the sign of a 2x2 determinant |
| check/ `eigenvalues` | the cyclic Jacobi method; the rotation is derived in SPEC.md, "Small formulas", 4. Usual reference: H. Rutishauser, *The Jacobi method for real symmetric matrices*, Numer. Math. 9 (1966) 1-10, not opened |
| check/ `exact` | fraction-free elimination, derived in "Small formulas", 5. Usual reference: E. H. Bareiss, *Sylvester's identity and multistep integer-preserving Gaussian elimination*, Math. Comp. 22 (1968) 565-578, not opened (the download was refused) |
| tools/fixed.py (makes tests/data/fixed.txt) | written from SPEC.md alone: the two pivoting rules under "Pivoting", in exact fractions; Gauss-Jordan elimination for the inverse and determinant; the packed format from the description of `ipiv` in dsytrf.f, zhetrf.f and dsytf2_rook.f; the formula of "The certificate" |
| tests/fixed.rs `distance_matrix` | the closed forms of the inverse and determinant of \|i - j\| are ours; tools/fixed.py checks them in fractions for n = 3 to 12 |
| tools/gen_cases.py `congruence`, `det` | Gaussian elimination in exact fractions, derived in "Small formulas", 5; eigenvalues by mpmath |
| tests/common `Rng` | xorshift64*, shifts 12, 25, 27, multiplier 2685821657736338717 (0x2545F4914F6CDD1D): S. Vigna, *An experimental exploration of Marsaglia's xorshift generators, scrambled*, ACM Trans. Math. Software 42 (2016), no. 4, read as arXiv:1402.6246v5, Fig. 10 |
| examples/run.rs `time`, check/tests/refuses.rs | xorshift 13, 7, 17: Marsaglia, as above; the seed 88172645463325252 in examples/run.rs is that of his `xor64` |
| src/factor.rs, unit test `rejected_rook_pivots` | linear congruential generator mod 2^64, 6364136223846793005 and 1442695040888963407, known as Knuth's for MMIX (*The Art of Computer Programming*, vol. 2, 3rd ed., not opened; the constants were compared with arXiv:1911.03609, which cites that book) |
| the other loops of tests/ and tools/ | products, norms and powers of 2 by their definitions |

**How the small loops were written.** The rows above were completed on 2026-12-23. When the Jacobi rotations, the fraction-free elimination, the complex division, the modulus and the three generators were written, no text was open: the methods and the generators'
constants were general knowledge, and this file did not say so. Marsaglia's and Vigna's papers were opened afterwards and agree with the code. The derivations 1, 2, 4 and 5 in SPEC.md were also written down afterwards, and the code was compared with them. To the author's knowledge no loop repeats the code of a book or library,
apart from the LAPACK files named above and the generators, whose few lines are those their papers print; the record of the work shows no source code opened but what "Read" and this table name.

**Cited through the works above; the papers themselves were not at hand** (the AMS site refused the download, SIAM's is closed)
- J. R. Bunch, L. Kaufman, *Some stable methods for calculating inertia and solving symmetric linear systems*, Math. Comp. 31 (1977) 163-179, doi:10.1090/S0025-5718-1977-0428694-0.
- C. Ashcraft, R. G. Grimes, J. G. Lewis, *Accurate symmetric indefinite linear equation solvers*, SIAM J. Matrix Anal. Appl. 20 (1998) 513-561, doi:10.1137/S0895479896296921.
- N. J. Higham, *Accuracy and Stability of Numerical Algorithms*, 2nd ed., SIAM 2002, section 11.1 (named in the queue entry; its content is in the two texts above).
- The norm estimator: W. W. Hager, SIAM J. Sci. Stat. Comput. 5 (1984) 311-316; N. J. Higham, ACM Trans. Math. Software 14 (1988) 381-396; both named in LAPACK's `dlacn2.f`.

**Proved here** (SPEC.md): the slack of the rook test in a panel and the bound 2.79 over the whole range, the bound 15.6 n rho, the certificate. It uses Weyl's and Sylvester's theorems and the
standard model of floating point summation (Higham's book, chapters 2 to 4, in textbook form).

**Black boxes asked**: SciPy 1.18.1 with NumPy 2.5.1 and their OpenBLAS (tools/compare.py, tools/bench.py, the edge cases in `scipy_edges`), R's Matrix 1.6-5
(one call of `BunchKaufman`, in `r_matrix`; its source was not read), mpmath 1.4.1 (tools/gen_cases.py).

**Constants**: alpha is (1 + sqrt 17)/8, checked in a test. 48, 64 and 112 (block sizes) were measured here. tests/data/exact.txt is made by tools/gen_cases.py, tests/data/fixed.txt by tools/fixed.py.
Search terms and code from GPL or LGPL projects (Octave, GSL, R): not consulted.
