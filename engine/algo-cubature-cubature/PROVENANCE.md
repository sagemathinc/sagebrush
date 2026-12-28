# Provenance
No source of a GPL or LGPL program was opened. In particular the C library `cubature`, R packages, ROOT, DCUHRE and Cuba's code were not.

## Papers read
- T. Hahn, *Cuba - a library for multidimensional numerical integration*, arXiv:hep-ph/0404043. Section 5 (Cuhre): region with the largest error, bisection along the axis with the largest fourth difference. Section on tests: the six families of Genz.
- K. Green, H. Antil, *A Generic MATLAB Toolbox to Approximate PDEs Using Computational Geometry*, arXiv:2410.12026, Theorem 5.1: states Theorem 4 of Grundmann and Moeller (points and weights).
- G. Casale, *Accelerating Performance Inference over Closed Systems by Asymptotic Methods*, arXiv:2608.19682, Section 3.4, eq. (21): the same weights.
- T. Ogita, S. M. Rump, S. Oishi, *Accurate sum and dot product*, SIAM J. Sci. Comput. 26 (2005) 1955-1988 (authors' copy at tuhh.de). Algorithm 4.1 is the compensated sum of `Acc` in `src/num.rs`; Proposition 4.5 is its error bound, used in SPEC.md, "Rounding". The paper says there that Neumaier's algorithm is mathematically the same.
- R. W. Johnson, *AMGKQ: An Efficient Implementation of Adaptive Multivariate Gauss-Kronrod Quadrature for Simultaneous Integrands in Octave/MATLAB*, arXiv:1410.1064: read for background, nothing taken.

## Papers that could not be read (paywall or refused download)
These are the originals of the rules; we know them only through the sources above and below.
- A. C. Genz, A. A. Malik, *Remarks on algorithm 006: An adaptive algorithm for numerical integration over an N-dimensional rectangular region*, J. Comput. Appl. Math. 6 (1980) 295-302.
- A. Grundmann, H. M. Moeller, *Invariant integration formulas for the n-simplex by combinatorial methods*, SIAM J. Numer. Anal. 15 (1978) 282-290.
- J. Berntsen, T. O. Espelid, A. Genz, *An adaptive algorithm for the approximate calculation of multiple integrals*, ACM TOMS 17 (1991) 437-451. Nothing here follows it.

`check/prove_rules.py` proves the degrees of both rules again, so correctness does not rest on the secondary sources.

## Permissively licensed code: SciPy 1.18.1 (BSD-3-Clause, `LICENSE-SCIPY.txt`)
- `genz_malik` and the point layout in `src/boxes.rs`: generators and weights adapted from `scipy/integrate/_rules/_genz_malik.py`, 1.18.1. `check/prove_rules.py` derives the same weights from the moment equations.
- `Axis::Above` in `src/boxes.rs`: the map adapted from `_InfiniteLimitsTransform` in `scipy/integrate/_cubature.py`, 1.18.1. `Below` is its mirror image, `Whole` is a different map.
- `initial` in `src/boxes.rs` (option `points`): the behaviour of `_split_region_at_points` in the same file, own code.
- `scipy/integrate/_rules/_base.py`: read, not adapted.

## Own
The direction rule for Gauss-Kronrod products and simplices, the fourth-difference formula (chosen to cancel constants and squares), the guard, the scaling of components, the rounding bound, the integer barycentric coordinates, the cutting at `points`, `src/num.rs` (the determinant is the Laplace expansion along the last row, over all sets of columns). The Gauss-Kronrod tables are computed by `gen/gen_gk.py` from the defining orthogonality property. The closed forms of the test integrals in `check/common.py` are products or alternating sums of elementary antiderivatives.

`simplex_truth` in `check/common.py` uses: the integral of g^(n)(c.x) over the unit simplex is the divided difference g[0, c_1, .., c_n]. Proof by induction: integrate over x_n from 0 to r = 1 - x_1 - .. - x_(n-1). This gives (g^(n-1)(c_n r + c_1 x_1 + ..) - g^(n-1)(c_1 x_1 + ..)) / c_n, and the integrals of the two terms over the (n-1)-simplex are g[c_n, c_1, .., c_(n-1)] and g[0, c_1, .., c_(n-1)]. That is the recurrence of divided differences. (A web search gave its name, Hermite-Genocchi formula; no paper was read for it.) For `root` it uses Dirichlet's integral with exponents 0, .., 0, 1/2, which follows from the Beta integral in the same way.

The numbers in `tests/data/mod.rs` are not published values: `check/reference.py`, a second implementation of SPEC.md, computed them in 40 digits. It shares no code with `src/`; the Genz-Malik weights are solved from the moment equations, the Gauss-Kronrod rules computed from orthogonality.

## Seen by accident
A web search summary quoted a comment of HCubature.jl (MIT licence): a fourth difference "f3 - 2 f1 - 7 (f2 - 2 f1)". It is the same combination as ours. The file was not opened.

## Documentation read for MERGE.md
SciPy 1.18.1, docstring of `scipy.integrate.cubature`. MathWorks, reference pages `integral2` and `integral3` (tolerances, limits, methods), read through a web search. Nothing was copied.

## Black boxes
`scipy.integrate.cubature` 1.18.1 was run by `check/compare.py`.
