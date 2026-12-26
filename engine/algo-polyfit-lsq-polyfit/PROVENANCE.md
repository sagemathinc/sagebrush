# Sources

All code was written for this pack; two short pieces follow NumPy's (below). The files named here were read on 2026-12-22.

| used for | source |
|---|---|
| orthogonal polynomials on the nodes, evaluation through the same recurrence, two rounds of orthogonalisation making d = Q*f stable, Lanczos for real nodes, the two test problems and the half circle | P. D. Brubeck, Y. Nakatsukasa, L. N. Trefethen, *Vandermonde with Arnoldi*, SIAM Rev. 63 (2021); read as arXiv:1911.09988v1, sections 1-5 |
| recurrences of the classical bases | NIST DLMF, section 18.9(i), equation (18.9.1) and Table 18.9.1 |
| double-double arithmetic: two-sum, splitting, products, addition, multiplication, division, square root (src/dd.rs, a shared file, unchanged) | see "Double-double arithmetic" below |
| pivoting on the column with the greatest remaining norm (`qr` in src/dense.rs) | the idea is due to P. Businger, G. H. Golub, *Linear least squares solutions by Householder transformations*, Numer. Math. 7 (1965) 269-276. Named for credit: the paper was not read, and the code follows from the sentence describing the rule in SPEC.md |
| one-sided Jacobi | J. Demmel, K. Veselic, *Jacobi's method is more accurate than QR*, LAPACK Working Note 15, section 4 |
| relative errors on the left of a matrix move its singular values relatively | R.-C. Li, *Relative perturbation theory (I)*, LAPACK Working Note 84, abstract and introduction |
| refinement of least squares with residuals in twice the precision, scaling | J. Demmel, Y. Hida, X. S. Li, E. J. Riedy, *Extra-precise iterative refinement for overdetermined least squares problems*, LAPACK Working Note 188, sections 2.1-2.5 (our refinement is in an orthonormal basis, where the augmented system isn't needed) |
| Horner's rule in twice the working precision | P. Langlois, N. Louvet, *Faithful polynomial evaluation with compensated Horner algorithm*, arXiv:cs/0610122 (we use double-double Horner, which it compares with) |
| derived for this pack, from elementary facts: the correction of singular subspaces (`refine` in src/cut.rs; the derivation is in its comment and in SPEC.md), Householder QR with a positive diagonal, the long arithmetic of src/big.rs (schoolbook operations, Newton's iteration for reciprocals and roots), the first-order bound in `polyval_delta` | - |
| fraction-free elimination in check/ | E. H. Bareiss, *Multistep integer-preserving Gaussian elimination*, Argonne report ANL-7213 (1966), section I (the one-step formula, with exact division by the previous pivot) |
| long division in check/ | P. Brinch Hansen, *Multiple-length division revisited: a tour of the minefield*, Software: Practice and Experience 24 (1994): normalisation, trial digit and its correction (Knuth's algorithm D) |

## Double-double arithmetic

`dd.rs` (sha256 5e4d09cb24f2b1413cad7e137ac49283cdad7803c09d1256157fece5e9a38b18) is written from the papers: error-free transformations
from Ogita, Rump, Oishi, "Accurate sum and dot product", 2005, doi
10.1137/030601818 (Algorithms 1.1, 3.1, 3.2, 3.3, 3.5); addition,
multiplication and division from Joldes, Muller, Popescu, "Tight and
rigorous error bounds for basic building blocks of double-word arithmetic",
2017, doi 10.1145/3121432 (Algorithms 4, 6, 7, 10, 15, 18), with bounds as
proved there and in Muller, Rideau, "Formalization of double-word arithmetic,
and comments on [that paper]", 2022, doi 10.1145/3484514;
square root from Lefevre, Louvet, Muller, Picot, Rideau, "Accurate
calculation of Euclidean norms using double-word arithmetic", 2023, doi
10.1145/3568672 (Algorithm 8).
Added by us, with derivations: scaling near the ends of the range, the
division and square root without a fused multiply-add, and an integer square
root for builds without `std`. No library source was read. Joldes, Muller and
Popescu note that the QD library also has the algorithms numbered 4, 6 and 10
in their paper.

Earlier versions of this pack had their own helpers (`add`, `fast_add`, `mul`, `mul_f`, `div`, `sqrt` in src/num.rs). They were written from memory and have been removed. What src/num.rs has now:

- `Dd` holds the two parts, and its operations call dd.rs. One addition: `sqrt` of a negative number is 0, not NaN (it is asked for differences that are 0 up to rounding).
- `exact`, `add_v`, `mul_v`, `mul_f_v`: algorithm 3.3 of Ogita, Rump, Oishi and algorithms 6, 10 and 7 of Joldes, Muller, Popescu once more, made of the two-sum, fast two-sum and splitting of dd.rs. They leave out its branches (zero, overflow, factors from 2^995 on), so that the loops over the nodes can be vectorised. Only src/space.rs uses them, on numbers that are at most about 1 there. A test compares them with dd.rs bit for bit.
- `dotw` and `product`, the compensated sums, are built from the same exact transformations in the manner of the dot product in twice the working precision of Ogita, Rump, Oishi (section 5), for factors that have a low part each. **Their error**, for one lane with N terms (a + a')(b + b'), |a'| <= u |a|, |b'| <= u |b|, S = sum |a b|, u = 2^-53, to second order in u:
  a b = p + e exactly, and |e| <= u |a b|. The low part of the term is computed as e + (a b' + a' b). a' b' is dropped: u^2 |a b|. Rounding costs u^2 |a b| for each product, 2 u^2 |a b| for their sum and 3 u^2 |a b| for the last sum. Together that is 8 u^2 |a b| at most, and the computed low part is at most 3 u |a b|.
  The high parts are added by two-sum, without error: s + p = t + f, |f| <= u |t| <= u S. The low parts f + e are added in doubles, 2 N additions with partial sums of at most (N + 3) u S, so with an error of at most 2 N (N + 3) u^2 S.
  In all (2 N^2 + 6 N + 8) u^2 S. `product` has one term per column of the matrix (and the vector added to); `dotw` has 8 lanes of about m / 8 terms, whose totals are added in the same way (N = m / 8 + 8). The part with N^2 is the worst case, reached only if all partial sums are as large as S and all roundings go one way. With roundings of random sign it grows about like N, and nothing in SPEC.md relies on more than that the errors observed are small.

A. Bjorck, *Numerical Methods for Least Squares Problems* (1996), chapter 4, is named by the entry. It was **not** available to me and nothing is taken from it.

MATLAB: MathWorks' public pages for polyfit, polyval, polyconf, std, mldivide, lsqminnorm and "Programmatic fitting" only. They describe delta in words; the formula in SPEC.md is derived from the documented covariance.
The page says neither which minimiser `V\y` is for a rank-deficient V, nor what S holds then.

NumPy 2.5.1 (BSD-3-Clause, LICENSE-NUMPY.txt):

- `map_params` (src/numpy.rs) is adapted from `mapparms` in numpy/polynomial/polyutils.py, 2.5.1: the same formula with the same order of operations, so that offset and scale are the same doubles for real domains and windows. For complex ones the division is another (scaled, so that it can't overflow), and offset or scale differ from NumPy's in the last bit in most cases (539 of 600 tried), so the mapped nodes do too. Added here: refusal of domains that are not finite or have length 0.
- The default domain and window in `numpy_series_fit` (src/numpy.rs) are adapted from `getdomain` in the same file and the first lines of `ABCPolyBase.fit` in numpy/polynomial/_polybase.py, 2.5.1: the smallest interval (complex: rectangle), one wider on each side if it is a point.
- `polyfit` in numpy/lib/_polynomial_impl.py and `_fit` in polyutils.py: read, not adapted. Taken from them: what is returned and when (columns scaled to norm 1, default rcond = len(x) eps, when residuals are empty, when RankWarning is raised, the three meanings of `cov` and its divisor m - p, that a list of degrees is sorted).
  The computation here has nothing in common with theirs (they call LAPACK's gelsd).

The fixed numbers in tests/fixed/values.rs are computed by tools/fixed.py (written for this pack) with mpmath 1.3.0 as arithmetic, from the definitions in SPEC.md; NumPy 2.5.1 is only called there, as a black box, for comparison.

LAPACK: neither the source of gelsd nor its documentation was read. That rcond <= 0 or >= 1 acts as 2^-53 was found by black-box calls of `numpy.linalg.lstsq`; what happens for such rcond is all that was taken.

R (GPL): the documentation page of `poly`, and black-box output of `poly`, `predict` and `lm` (values in tests/fits.rs). No source was read, and no traceback of R was ever printed.

Constants: 134217729 = 2^27 + 1 (dd.rs) is the splitting constant of Ogita, Rump, Oishi; the multipliers in `nudge` (src/space.rs) are arbitrary odd numbers that only choose signs for an error estimate.
