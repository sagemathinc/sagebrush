# Sources
- P. B. Stark, R. L. Parker, Bounded-Variable Least-Squares: an Algorithm and Applications, Computational Statistics 10 (1995) 129-141; the preprint at
  https://www.stat.berkeley.edu/pub/users/stark/Preprints/bvls.pdf was read. Section 2: the steps, the step length (8-10), dependent columns, cycling. (Its wrong-sign test is replaced by the test that the objective falls.)
- R. Bro, S. de Jong, A fast non-negativity-constrained least squares algorithm, J. Chemometrics 11 (1997) 393-401, read at https://three-mode.leidenuniv.nl/pdf/b/brodejong1997jc.pdf: algorithm NNLS (steps A1-B6) and its
  change to cross-products.
- C. L. Lawson, R. J. Hanson, Solving Least Squares Problems, Chapter 23, is the origin of the method. **The book was not available to the author**; NNLS and its finiteness argument were taken from the two papers above and from
- M. Dessole, M. Dell'Orto, F. Marcuzzi, The Lawson-Hanson algorithm with deviation maximization: finite convergence and sparse recovery, arXiv 2108.05345: Theorem 1 (KKT), section 2.1 (Algorithm 1), proof of Theorem 3.
- J. W. Daniel, W. B. Gragg, L. Kaufman, G. W. Stewart, Reorthogonalization and stable algorithms for updating the Gram-Schmidt QR factorization, Math. Comp. 30 (1976) 772-795, read at
  http://www.stat.uchicago.edu/~lekheng/courses/31060w14/DGKS.pdf: section 2 (repeat Gram-Schmidt until the norm ratio exceeds 1/sqrt 2), section 3 (deleting a column).
- J. Demmel, Y. Hida, X. S. Li, E. J. Riedy, Extra-precise iterative refinement for overdetermined least squares problems, LAPACK Working Note 188 (May 2007), read at https://www.netlib.org/lapack/lawnspdf/lawn188.pdf:
  Algorithm 1 and equations (2), (3) (the augmented system in r and x) and (8) (its solution from the QR factors). Used in `Run::settle` and `Core::refine`; with the normal equations the same system is solved by elimination of dw. The paper
  credits the method to A. Bjoerck (BIT 7, 1967). Own: no scaling factor alpha, the stopping rule (rows agree, gradients below 2^-90 of their terms, or no progress), the last steps for w alone, and small entries of w set to 0.

Double-word arithmetic, `src/dw.rs`: written anew on 2026-12-23, with the papers open, by an author who had not seen this pack; the earlier steps in src/num.rs were deleted, not edited. The lead added `add_prod` (two calls of the functions below) and the tests; the author of round 2 added `add_prod_low`, of round 3 `minus` and a test.

| Function | Paper | Algorithm | Bound |
|---|---|---|---|
| `two_sum` | [ORO] | 3.1 TwoSum | exact (Theorem 3.4) |
| `fast_two_sum` | [ORO] (1.1); order of operations as [JMP] | 1.1 FastTwoSum; 1 Fast2Sum | exact under its condition |
| `split` | [ORO] | 3.2 Split | exact |
| `two_prod` | [ORO] | 3.3 TwoProduct | exact but for underflow (Theorem 3.4) |
| `Dw::add_f` | [JMP] section 2 | 4 DWPlusFP | 2u^2 (Theorem 2.2) |
| `Dw::add` | [JMP] section 3 | 6 AccurateDWPlusDW | 3u^2/(1-4u) (Theorem 3.1) |
| `Dw::add_prod` | `two_prod`, then Algorithm 6 | - | as `add` |
| `Dw::minus` | Algorithm 6 on x and -y, high word | - | as `add`, then u for the rounding |
| `Dw::add_prod_low` | own: derivation 2 below | - | 3u^2 abs(ab), then as `add` |

- [ORO] T. Ogita, S. M. Rump, S. Oishi, Accurate sum and dot product, SIAM J. Sci. Comput. 26 (2005) 1955-1988.
- [JMP] M. Joldes, J.-M. Muller, V. Popescu, Tight and rigorous error bounds for basic building blocks of double-word arithmetic, ACM Trans. Math. Softw. 44(2), 2017. (It notes that the QD library has Algorithms 4 and 6 too; that library's source was not opened.)

## Derivations
Own, for the steps that are not in the papers. u = 2^-53; every addition of double words is Algorithm 6 (relative error at most 3.01 u^2 of its result) or Algorithm 4 (2 u^2). Underflow is allowed for separately (1e-320 per product, 1e-290 in the bound).
1. *Sums* (`slack`, `blocks`, `depth`). If each term t_i passes at most k additions, a partial sum is at most sum abs(t_i) (1 + tiny), and the errors add up to at most 3.01 k u^2 sum abs(t_i). `slack(k)` = 4 (k + 8) u^2 = (k + 8) 2^-104 leaves
   0.99 k + 32 units of u^2 for the rest. In `blocks` a term passes at most 128 additions in its block, one that closes the block, and one per level of the pairwise sum of blocks: `depth(len)` is above that, and is below 210 for any length.
   So the relative error of a sum over the rows doesn't grow with m beyond that.
2. `add_prod_low`: s + (a + c) b with abs(c) <= u abs(a). a b = h + l exactly (TwoProduct), abs(l) <= u abs(h). Left out or rounded: fl(c b) errs by u^2 abs(ab), and l + fl(c b), of size at most 2u abs(ab)(1 + u), errs by 2 u^2 abs(ab): 3 u^2 abs(ab) in all, covered by the 32 units above.
3. *Low words in `Scaled::col_dot_dd`*: sum v (y + y') with abs(y') <= u abs(y). The products v y are exact and added by Algorithm 6. The products v y' of a block of at most 128 are summed in doubles: each is at most u abs(v y), rounded once itself and at most 128 times
   in the sum, so the error is at most 129 u u sum abs(v y), i.e. 129 u^2. With 1: 3.01 k + 129 <= 4 (k + 8) for 129 <= k <= 3200, and k = depth(m) lies there for m >= 128; for shorter blocks 129 is len + 1 and k = depth(len) > len + 1.
4. *`Point::minus`*: (1/2) sum (r - s)(r + s) for double words. d = r - s and e = r + s have relative error 3.01 u^2 each. (d + d')(e + e') = de (exact) + de' + d'e (each at most u abs(de), computed and added in doubles: error at most 4 u^2 abs(de)) + d'e' (left out, at most u^2 abs(de)).
   So each term errs by at most 11.1 u^2 abs(de), and the sum as in 1. The errors of r and s themselves, slack(n) t_i each, are larger; `Point::rounding` measures those.
5. *The value w'b - w'w/2* in `certify`, w = h + l: the terms h b, l b, -h h/2, -l h are exact products added by Algorithm 6, four additions per row, hence slack(4 depth(m)); -l l/2 is left out, at most u^2 h^2/2, below the spare units of 1. The proof that it bounds the optimum is in SPEC.md.

## check/
**A checker only: it never ships, and it was not compared with any text.** `Exact` (sums and products of doubles as one long integer of 6464 bits in units of 2^-3222) and `Wide` (a double with a separate exponent) were written by the pack author from the definition of
binary integer arithmetic, without a source, in round 3; they replace the expansion sums of rounds 1 and 2, which were written from memory. Nothing is shared with src/, neither code nor the method. The enumeration of active sets uses fraction-free
(Bareiss) elimination, written from its standard definition. The exact minimiser of any data (round 4) uses whole numbers of any length (schoolbook sums and products), the Laplace expansion of a determinant over sets of columns, and Cramer's rule, from their definitions. `check/exact.py` (rational arithmetic, `fractions`) enumerates active sets by the KKT conditions; also own, no source.

The duality bound is the entry's; its proof is in SPEC.md. Own choices, without a source:
- the start at the point nearest 0, the scaled gradient rule, the computed decrease test, the second part in double-double, the corrections with double-double gradients, the copy of the factor for a change that is undone;
- the certificate with w. Since round 4 its second test is relative to the terms of each column (rounds 2 and 3 measured with radii 2 max(abs(x_j), norm(b)/norm(a_j)), which the round 3 reviews showed to miss optima). That a small relative wrong sign is removed by relative changes of the entries
  is the usual componentwise backward error argument; the construction and the proof in SPEC.md are the author's. Constants 4 eps, 2^-48, 2^-80, 2^-90, 2^-95, 2^-20: chosen, and tested by the mutants;
- setting x_j to 0 in rows that may be empty (round 5), judged by the certificate, which has no floor of its own any more;
- working with (I - Q1 Q1')^2 r in the first part. It is one more use of the repeated Gram-Schmidt step of Daniel et al., applied to r;
- the `uncertainty` estimate with its factors 64 and 16, and the two bounds of its own rounding, eps norm(e) and eps abs(R^-T) abs(A')abs(e) (the usual ones for Q'e and A'e), the radii of the lower bound (factor 8, 2^-40, 2^-900), the dependence thresholds (1/2) sqrt(k+1) eps, 64 sqrt(k) eps and 0.01 (uniqueness) and 10 n eps (normal equations).

## Fixed numbers of tests/fixed.rs
Computed by `check/fixed.py` from the definitions in SPEC.md (own, standard library, rational arithmetic; square roots to 60 digits). Two are published: the examples in the documentation of `scipy.optimize.nnls`, SciPy 1.18.1. A few are worked out by hand, and the test says so.

## Documentation read for MERGE.md
SciPy 1.18.1 (`optimize.nnls`, `optimize.lsq_linear`) and scikit-learn 1.9.1 (`linear_model.LinearRegression`): the docstrings. MATLAB R2026b: the pages of `lsqnonneg` and `lsqlin` on mathworks.com. R packages nnls and bvls: their reference pages at search.r-project.org. Nothing was copied; no program source was opened.

# Black boxes (run only, source not opened)
scipy 1.18.1 `optimize.nnls`, `optimize.lsq_linear(method='bvls')`; R packages nnls and bvls from CRAN.
R runs with `options(warn = -1)` and prints of an error only `conditionMessage(e)` (check/compare.py; since 2026-12-23). Before that the script had no such line; the output of the runs by the author of rounds 2 and 3 was searched and contains no R warning and no R error, so no R code was shown. (The runs of round 1 were by another helper and can't be searched here.)
