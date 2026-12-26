# Sources of apx.pade-fh

Papers read (author copies or arXiv):
1. P. Gonnet, S. Guettel, L. N. Trefethen, *Robust Pade approximation via SVD*, SIAM Review 55 (2013) 101-117. Sections 2-4 and 6, Algorithms 1 and 2, Theorems 2.1 and 3.1, and the listing of Fig. 1 (`padeapprox`, printed in the
   paper): the algorithm of `src/pade.rs`, including the column reweighting by |b| + sqrt(eps). The listing was read, and the reweighting (an idea of section 4, with the listing's constant) is taken from it: `algorithm2` counts as adapted from it (below). No other source of `padeapprox` or Chebfun was opened.
   The measure and the steps of SPEC.md 1.1 ("lower type", "other variables") are ours. Section 5-7: test cases.
2. B. Beckermann, A. C. Matos, *Algebraic properties of robust Pade approximants*, arXiv:1310.2438. Theorem 1.2, Lemma 3.2, Example 2.3: what can and can't be claimed. Section 1, before (1.3): f should be scaled first.
3. M. S. Floater, K. Hormann, *Barycentric rational interpolation with no poles and high rates of approximation*, Numer. Math. 107 (2007) 315-331. (4)-(9), Theorem 1 with its proof, (18), the uniform weights, Table 1.
4. K. Hormann, S. Schaefer, *Pyramid algorithms for barycentric rational interpolation*, author's copy. Section 3, (4): the O(N d) weights.
5. J.-P. Berrut, L. N. Trefethen, *Barycentric Lagrange interpolation*, SIAM Review 46 (2004) 501-517. Section 9.3: derivative at a node.
Not obtained (the sites answered with a browser check, which was not bypassed): Schneider and Werner, Math. Comp. 47 (1986), and Fuda et al. (2022) on the stability of the first form. The derivative formula (SPEC.md 3.4), the denominator of 3.5
and the far form 3.6 are derived in SPEC.md, from the proof of Theorem 1 in 3.; Nakatsukasa, Sete, Trefethen (AAA) and Driscoll et al. (the entry's other references) concern another method and were not used.

## Every loop
"SPEC" means: derived in SPEC.md at that place, from the definitions; no other text or program was used for it. Papers by the numbers above.
| file: function | what | from |
|---|---|---|
| `src/pade.rs`: `algorithm2` | steps 3 to 8 of Algorithm 2 | **adapted from the listing of `padeapprox`** printed in paper 1, Fig. 1 (see below); SPEC 1.1 |
| `adjoint` | the Toeplitz matrix C | paper 1, (2.3)-(2.5) |
| `ends`, the loops in `algorithm2` that form a and drop entries | cancelled and dropped coefficients | paper 1, Algorithm 2, steps 5 to 8, and its listing |
| `scaled`: "lower type" | the same algorithm at a smaller type | SPEC 1.1 |
| `robust`, `View::measure`, `judge`, `worst`, `weighted`, `lift` | the measure, the variables tried | SPEC 1.1; the residual f q - p is paper 1, (2.2) |
| `hull`, `hull_slope`, `auto_scale` | upper convex hull by a scan from left to right, dropping corners that lie below | SPEC 1.1, `Scale` |
| `noise_poles` | residue p/q' and the coefficients of 1/(z - p) | SPEC 1.1 |
| `roots` | Newton's step on q/prod(z - z_j) | SPEC 1.1 (known as Ehrlich-Aberth; the name is general knowledge, no source of it was opened) |
| `eval`, `horner`, `power` | Horner's rule in z or 1/z; powers by squaring | SPEC 1.1, Output |
| `table` | every type by itself | paper 1, section 3 |
| `src/svd.rs`: `jacobi`, `rotate` | one-sided Jacobi | SPEC 2, "Rotation" |
| `orthogonal_to`, `reflect` | Householder reflections | SPEC 2, "Null vector" |
| `src/plain.rs`: `lu`, `solve`, the condition number | elimination with row exchanges | SPEC 2, "LU, solves, rcond" |
| `plain` | the linear system and the conventions | **adapted from scipy/interpolate/_pade.py** (below) |
| `src/fh.rs`: `build` | checks, sorting; dropping rows and repeats | SPEC 3.1; the two options **adapted from scipy/interpolate/_bary_rational.py** (below) |
| `weights` | pyramid; the same with sizes for complex nodes | paper 4, section 3, (4); the sizes: SPEC 3.2 |
| `at`, `values`, `quotient`, `bounded` | the barycentric formula and its bounds | paper 3, (18) with the formula before it; SPEC 3.3 |
| `nearest`, `spacing`, `at_infinity` | the nearest nodes by binary search (`partition_point` of std) or by a scan; the limit | SPEC 3.3, 3.4 |
| `taylor`, `divide`, `nth` | derivatives, the estimate of their rounding errors | SPEC 3.4; the case k = 1 at a node is paper 5, (9.4)-(9.5) |
| `denominator` | D as a sum of terms of one sign | SPEC 3.5, from the proof of Theorem 1 in paper 3 |
| `differences`, `far` | divided differences by their recurrence; the far form | SPEC 3.6, from (4), (5) of paper 3; the recurrence and Newton's form are derived there |
| `sum`, `product`, `size`, `dot` | plain sums, every eighth term in one accumulator | the definition of a sum; the order is ours |
| `src/scalar.rs`: `div` | complex quotient, divided through by the larger part | derived in its comment |
| `ldexp`, `exponent_of` | bits of binary64 | IEEE 754's format |
| `check/`, `tools/exact.py` | exact rational arithmetic from the definitions: Euclid's algorithm for the approximant, (4) of paper 3 for the interpolant | the definitions in SPEC 1 and 3 |

**Double-double and error-free arithmetic: there is none** in `src/`, `check/` or `tools/`: no two-sum, two-product, splitting or fused multiply-add used to recover an error. (`Wide` in `src/fh.rs` is one double and an integer exponent; `tools/exact.py` uses rationals.) So nothing of the kind was
written from memory, and no file or manual of the QD library was opened for this pack. The pack doesn't need the shared double-double file.
The names of the standard methods (Jacobi, Householder, LU, Horner, Newton) are common knowledge; the author has of course met them before, in textbooks and programs that can't be listed. What the code follows is the derivation in SPEC.md.

**`algorithm2` in `src/pade.rs`: adapted from the `padeapprox` listing (Fig. 1) printed in Gonnet, Guettel and Trefethen, SIAM Review 55 (2013) 101-117.** It follows that listing's steps in their order: the rank from the singular values above tol ||c||, both degrees lowered by the deficiency, the null vector, the second factorisation with the columns
weighted by |b| + sqrt(eps), the cancelling of leading and the dropping of trailing entries. The program belongs to Chebfun, whose licence (BSD-3-Clause) is LICENSE-CHEBFUN.txt. Ours: the language, the SVD and the QR, the largest b_j is never dropped, m never goes below 0, complex data by the same code,
what is reported, cancellation. The program itself was not opened, only the printed listing.
The same holds for the test reference `algorithm2` in `tools/known.py`: its first version followed the listing; the present one was written from SPEC.md 1.1 by the same author, so it too counts as adapted from it.

Permissive source code (BSD-3-Clause), SciPy 1.18.1; no line is copied:
 - `plain` in `src/plain.rs`: adapted from scipy/interpolate/_pade.py, SciPy 1.18.1: the meaning of m and n, the default n, the checks, and the linear system. Ours: the elimination restricted to the trailing block, the LU and triangular solves, the condition number. Licence: LICENSE-SCIPY.txt.
 - `build` in `src/fh.rs`, for the options `NonFinite::DropRow` and `Repeated::KeepFirst` (`FhOptions::scipy`): adapted from scipy/interpolate/_bary_rational.py, SciPy 1.18.1: first drop the rows with a non-finite value, then keep the first of equal nodes, sorted. That file has a notice of its own,
   Chebfun's: LICENSE-CHEBFUN.txt, and SciPy's.
 - The rest of `src/fh.rs` (weights, values, derivatives, bounds): scipy/interpolate/_bary_rational.py was read, not adapted; taken from it: what it returns at infinity, for NaN, and for complex nodes (|x_k - x_j|), all of which SPEC.md 3.7 departs from. Weights and formulas are those of papers 3 and 4.
The texts of both licences are copied from the installed package (its LICENSE.txt, and the head of `_bary_rational.py`).
Black boxes: SciPy 1.18.1, NumPy 2.5.1 (`tools/*.py`), mpmath (Taylor coefficients in `tools/known.py`; arithmetic with 60 digits, linear systems and singular values in `tools/fixed.py`, whose formulas are those of SPEC.md 1 to 3).
MERGE.md compares with SciPy's docstrings and the public documentation pages of MATLAB's `svd`, Symbolic Math Toolbox `pade` and Control System Toolbox `pade`; nothing is copied from them.
No tables of constants. The only numerical parameters are thresholds stated in SPEC.md.
