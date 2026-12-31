# Sources

## Papers, read
- J.-P. Berrut, L. N. Trefethen, "Barycentric Lagrange interpolation", SIAM Review 46 (2004) 501-517: sections 2 to 5, 7, 9.3. Both forms, updating, closed forms (5.1), (5.3), (5.4), exponents, points equal to nodes, the differentiation matrix (9.4), the diagonal (9.5). **Misprint**: (9.5) as printed sums l_j'(x_i) over i, a column of the matrix. From sum_j l_j' = 0, which the text gives as the reason, it is the row: l_j'(x_j) = -sum_{i != j} l_i'(x_j). Nodes 0, 1, 2: the row of 0 gives -3/2, right; the column gives 0.
- N. J. Higham, "The numerical stability of barycentric Lagrange interpolation", IMA J. Numer. Anal. 24 (2004) 547-556: all. Theorems 3.2 and 4.1, corollary 4.2, the experiment of section 5 (our test `higham`).
- B. Sadiq, D. Viswanath, "Barycentric Hermite interpolation", arXiv:1105.3466v2: sections 1 and 2, and section 3 up to the updating for one more derivative at an old node. The weights as Taylor coefficients (lemma 1) and the update for a new node (3.1), which is the step our set-up repeats in place of their algorithm 1 (power sums). **Misprint**: in (1.4) and the line before it, the powers (z - z_k)^(n_k - r - s) belong in denominators, as in (1.3).
- T. Ogita, S. M. Rump, S. Oishi, "Accurate sum and dot product", SIAM J. Sci. Comput. 26 (2005), author's copy: section 4 from (4.5) to proposition 4.10. Algorithm 4.4 (Sum2) with proposition 4.5, and the estimate after algorithm 4.6 with the computed result in place of the exact sum.
- For dd.rs see below.

Named by the entry, **not obtained**: C. Schneider, W. Werner, "Hermite interpolation: The barycentric approach", Computing 46 (1991) 35-51 (no open copy found). Its method is described by Sadiq and Viswanath, section 1; it isn't used here.

Downloaded by the first author of this pack, not used here: E. Cirillo's thesis (Lugano 2019) and Sadiq and Viswanath's paper on finite differences; only their first pages, and lines of the thesis found by a word search, were seen.

## Where each part comes from
| part | origin |
|---|---|
| nodes.rs, products in the order of the nodes | Berrut and Trefethen, section 3, with products collected and inverted once |
| nodes.rs, lagrange.rs, both forms | the same, (3.3) and (4.2); the bounds are derived in SPEC.md, section 4, after the pattern of Higham's theorems |
| num.rs, `Sum` | Ogita, Rump and Oishi, algorithm 4.4 and its bound, see above |
| num.rs, complex quotient z conj(w) / abs(w)^2, `ldexp`, `exponent` | written here |
| closed.rs, sin | Taylor's series, written here; pi: tools/pi.py (Machin's formula) |
| closed.rs, differences of nodes | cos s - cos t as a product of two sines, written here |
| taylor.rs, hermite.rs | derived in SPEC.md, sections 2 and 7; Taylor shift derived here: dividing t(z) by z - d (Horner's rule) leaves t(d), and dividing the quotient again leaves the next coefficient |
| meter.rs | written for this pack |
| check/ | Newton's form, Berrut and Trefethen's (2.3) and (2.4), with p^(k) / k! in place of the quotient where all nodes are equal (its limit), over the engine's ball arithmetic (`base/engine/ball`) |
| tests/common `Rng` | s <- 5^27 s + 1 mod 2^64, chosen here; nothing depends on its quality |

`src/dd.rs` is the shared file, unchanged (sha256 5e4d09cb24f2b1413cad7e137ac49283cdad7803c09d1256157fece5e9a38b18): it is written from the papers: error-free transformations from Ogita, Rump, Oishi, "Accurate sum and dot product", 2005, doi 10.1137/030601818 (Algorithms 1.1, 3.1, 3.2, 3.3, 3.5); addition, multiplication and division from Joldes, Muller, Popescu, "Tight and rigorous error bounds for basic building blocks of double-word arithmetic", 2017, doi 10.1145/3121432 (Algorithms 4, 6, 7, 10, 15, 18), with bounds as proved there and in Muller, Rideau, "Formalization of double-word arithmetic, and comments on [that paper]", 2022, doi 10.1145/3484514; square root from Lefevre, Louvet, Muller, Picot, Rideau, "Accurate calculation of Euclidean norms using double-word arithmetic", 2023, doi 10.1145/3568672 (Algorithm 8). Added by its authors, with derivations: scaling near the ends of the range, the division and square root without a fused multiply-add, and an integer square root for builds without `std`. No library source was read. Joldes, Muller and Popescu note that the QD library also has the algorithms numbered 4, 6 and 10 in their paper.

## Black boxes
SciPy 1.18.1: `BarycentricInterpolator` and `KroghInterpolator` were called (tools/compare.py); their source was not opened. mpmath 1.4.1 for the arithmetic of the truth in that comparison.

The numbers in tests/fixed/data.rs come from `tools/fixed.py`, written here: definitions and the formulas of SPEC.md with 80 digits of mpmath 1.3.0. One test in tests/fixed.rs repeats the example (nodes 0, 0, 0, data 1, 2, 3) in SciPy 1.18.1's documentation (BSD-3-Clause) of `KroghInterpolator.derivatives`. MERGE.md compares with SciPy by its documentation and by calling it.

## The Python side
`lib/_packs/chebyshev_barycentric.py` follows SciPy 1.18.1's `scipy/interpolate/_polyint.py` (BSD 3-Clause), which was read for it: arguments, checks, messages, shapes, the formula for weights that the caller gives, and Newton's form with divided differences. The error bound of that form is derived there. `save` and `restore`, and the tests in tests/saved.rs, were written when the pack was brought in.
