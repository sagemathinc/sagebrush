# Provenance

## Read
- I. Bogaert, *Iteration-free computation of Gauss-Legendre quadrature nodes and weights*, SIAM J. Sci. Comput. 36 (2014) A1008-A1026 (its PDF): sections 1 to 5 and 7, Appendices A and B; section 6 and Appendix C were seen, not used. His program was not opened.
- N. Hale, A. Townsend, *Fast and accurate computation of Gauss-Legendre and Gauss-Jacobi quadrature nodes and weights*, SIAM J. Sci. Comput. 35 (2013) A652-A674 (chebfun.org's PDF): sections 2, 3.1, 3.2.1 and the start of 3.2.2. No chebfun code was opened.
- F. Johansson, M. Mezzarobba, *Fast and rigorous arbitrary-precision computation of Gauss-Legendre quadrature nodes and weights*, arXiv:1802.03948v2: sections 1, 2, the start and end of 3, and 4.1 to 4.3.
- NIST DLMF (dlmf.nist.gov), read through a tool that summarises pages: 10.18(ii), 10.18.17 with its remark on the remainder; 10.9.30 (Nicholson's integral); 10.21(ii), 10.21.10, 10.21.19 (McMahon); 4.22.4 (partial fractions of $1/\sin^2$, used in tools/prove.py); Tables 3.5.1 to 3.5.3 (nodes and weights for n = 5, 10, 20, the published values in tests/fixed.rs).
- Of the neighbouring pack nu.quad-golub-welsch: SPEC.md, PROVENANCE.md, Cargo.toml and tools/mutants.py (its list of deliberate errors quotes single lines of its src/). Its src/ was not opened and the pack was not run. No code is taken from it; our tools/mutants.py was first modelled on its script and then written anew.

## Not read, not asked
Arb, FLINT, Sage (named in the entry for reference values): not asked. The programs published with the papers above: not opened. SciPy's and NumPy's sources: not opened. Nothing here is adapted from source code except `dd.rs`, our own shared file under this pack's licence, so no third party's licence text belongs in the pack.

## Where each part comes from
| part | origin |
|---|---|
| the expansion of the angle | Bogaert's (2.24); derived by us from the differential equations (SPEC.md, (1)), by exact series in tools/series.py, not from his tables |
| the weight formula (2) | ours, from the same change of variable; DLMF 10.21.10 has the relation between $J_1(j)^2$ and $dj/db$ |
| zeros of $J_0$ for k > 40 | McMahon's series, derived by us in the same way (tools/series.py), equal to Bogaert's (4.1) and DLMF 10.21.19 as far as they go |
| tables.rs | printed by tools/derive.py: Chebyshev cut of the exact series; zeros from the power series of $J_0$ with 160 digits |
| error bounds | ours (SPEC.md 5, tools/prove.py), with the two DLMF statements named there |
| sin, cos | their Taylor series; the constants from tools/derive.py |
| Newton's method, recurrence | Hale and Townsend 3.1, (3.8); Johansson and Mezzarobba (1) |
| check/ | Johansson and Mezzarobba (1), (17) to (20), (27), (28); Hale and Townsend (3.4); the series for $\Gamma(n+1)/\Gamma(n+\frac32)$ from $f(n)f(n-\frac12)=1/(n+\frac12)$, by hand |
| tools/reference.py | the same formulas of these papers, 260 bits and more |

## dd.rs
Copied unchanged from the area's shared file leads/math3/dd (sha256 5e4d09cb24f2b1413cad7e137ac49283cdad7803c09d1256157fece5e9a38b18), MIT OR Apache-2.0 like this pack. Its statement:

> `dd.rs` is written from the papers: error-free transformations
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

We didn't read these papers ourselves. ("us" in the quotation is the authors of dd.rs.) The check has its own few lines of the same kind of arithmetic.

## Black boxes
- SciPy 1.18.1 `roots_legendre` and NumPy 2.5.4 `leggauss`: nodes, weights and time for ten n from 5 to 3000 (tools/compare.py), under `ulimit -v 8000000`.
- mpmath 1.4.1 `besseljzero`, `besselj`: compared with our 40 zeros (tools/derive.py; again with 1.3.0 on 2026-12-26, when mpmath also served as arithmetic in place of gmpy2). mpmath and gmpy2 2.3.2 as arithmetic in tools/.

Warnings were printed without source lines, exceptions as one line. No source line of these systems was shown.
