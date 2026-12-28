# Provenance

## Read
- G. H. Golub, J. H. Welsch, *Calculation of Gauss quadrature rules*, Math. Comp. 23 (1969) 221-230 (the PDF of a Stanford course page): sections 1 to 3 (recurrence, matrix, weights (2.3) to (2.6), the QR steps (3.3)). Section 4 (from moments) was seen, not used. The ALGOL procedure is in a microfiche supplement that we didn't open.
- G. H. Golub, *Some modified matrix eigenvalue problems*, SIAM Review 15 (1973) 318-334 (the PDF of a Chicago course page): section 7 (Radau and Lobatto matrices, (7.4) to (7.11)).
- W. Gautschi, *Orthogonal polynomials, quadrature, and approximation: computational methods and software (in Matlab)*, lecture notes, Purdue (Madrid.pdf; published in Lecture Notes in Math. 1883): section 1.1, Table 1 (the weights and the normalisation of Meixner-Pollaczek), sections 11.1 to 11.3 (matrices of the three rules, closed forms (11.11), (11.16)). (11.16) has an erratum: SPEC.md, 7. The Matlab routines named there were not opened.
- W. Gautschi, *Gauss-Radau formulae for Jacobi and Laguerre weight functions*, Math. Comput. Simulation 54 (2000) 403-412: sections 1 and 2 ((1.5), (2.4)). Sections 3 and 4 were seen, not used.
- NIST DLMF (dlmf.nist.gov): 18.9 (recurrences of Jacobi, Laguerre, Hermite), 18.19.8, 18.19.9 and 18.22.8 (Meixner-Pollaczek), 5.11.1 and 5.11(ii) (Stirling's series and its remainder). Read through a tool that summarises pages.
- I. S. Dhillon, B. N. Parlett, C. Voemel, *The design and implementation of the MRRR algorithm*, ACM TOMS 32 (2006) 533-560: section 2 ((7) to (16), twisted factorization, residual and Rayleigh correction) and the description of LAR1V in section 7. No LAPACK source was opened.
- A. Gil, J. Segura, N. M. Temme, *Fast and accurate computation of classical Gaussian quadratures*, arXiv:2509.16716: the abstract and section 1 only; nothing taken from it.

## Not read
The entry's third reference, W. Gautschi, *Orthogonal Polynomials: Computation and Approximation* (Oxford 2004): not available to us. In its place: the lecture notes above, DLMF, and exact arithmetic (tools/formulas.py).
No source code of LAPACK, SciPy, NumPy, statmod, chebfun or any other quadrature package was opened. Nothing here is adapted from source code except `dd.rs` (below).

## dd.rs
Copied unchanged from the double-double file that several packs share (sha256 5e4d09cb24f2b1413cad7e137ac49283cdad7803c09d1256157fece5e9a38b18). Its statement:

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

We didn't read these papers ourselves. `lanes.rs` has the same Algorithms 6 and 10 and the same split product once more, for 8 numbers at a time, written after dd.rs. dd.rs is MIT OR Apache-2.0 like this pack.

## Where each part comes from
| part | origin |
|---|---|
| weights.rs | DLMF and Gautschi (above), rewritten in the distances of the parameters from the ends of their ranges so that all terms are positive; every formula checked by tools/formulas.py |
| ql.rs | Golub and Welsch, (3.3) and the choice of the shift on their p. 226 |
| fact.rs: the recurrence in factors | ours, from $J-c=LL^T$; the last entries from Golub and Gautschi |
| fact.rs, twist.rs: the correction | Rayleigh quotient, as in Dhillon, Parlett and Voemel; the stopping rule and the bracket are ours |
| twist.rs: joining two solutions | their twisted factorization, written with products of solutions instead of pivots (ours) |
| twist.rs: bisection | counts of the negative pivots of $J-x$ (Sylvester's law of inertia); the brackets shared by all nodes are ours |
| lib.rs: `prescribe`, `ratio` | Golub 1973 and Gautschi, written with ratios and solved for the case without cancellation (ours); the error bound is ours |
| wide.rs | schoolbook addition and multiplication on 64-bit words, Newton's iteration for 1/y; written from the definitions, no source read |
| elem.rs | series from their definitions; Stirling's from DLMF; constants printed by tools/constants.py (Machin's formula, exact integers) |
| check/ | the definitions, with 256-bit numbers on the engine's integers (base/engine/bigint) |
| tests: random numbers | the standard library's hash of a counter |
| tests/data/mod.rs | printed by tools/fixed.py: mpmath with 60 to 220 digits, from the moments of the measures; Chebyshev's algorithm and the last entries from the definitions, eigenvalues and eigenvectors by mpmath |

## Black boxes
mpmath 1.4.1 (tools/reference.py, tools/data.py; 1.3.0 for tools/fixed.py), SciPy 1.18.1 (`roots_*`, `linalg.eigh_tridiagonal`) and NumPy 2.5.4 (`leggauss`), run on the VM with warnings printed without source lines and exceptions caught or as one line. No traceback of these systems showed a source line. R's statmod isn't installed on the VM and was neither asked nor opened.
