# Provenance
## Sources
- DLMF (dlmf.nist.gov), opened on Dec 24, 2026: 14.2, 14.7, 14.9, 14.10, 14.21, 14.30. Cited by number and checked by the tests, not opened: 14.3.10, 18.5.7.
- Abramowitz, Stegun, Handbook of Mathematical Functions, p. 887, formula 25.4.29 (Gauss's nodes and weights), opened on Dec 24, 2026 as a scan (personal.math.ubc.ca/~cbm/aands/page_887.htm). For tests only.
- Holmes, Featherstone, J. Geodesy 76 (2002), named by the entry: not opened, nothing taken from it. The idea of leaving (sin theta)^m out of the recurrence follows here from writing it for the derivatives D^m P_n.
- `dd.rs` (sha256 5e4d09cb24f2b1413cad7e137ac49283cdad7803c09d1256157fece5e9a38b18, copied unchanged from the sprint's shared file) is written from the papers: error-free transformations
  from Ogita, Rump, Oishi, "Accurate sum and dot product", 2005, doi 10.1137/030601818 (Algorithms 1.1, 3.1, 3.2, 3.3, 3.5); addition, multiplication and division from Joldes, Muller, Popescu,
  "Tight and rigorous error bounds for basic building blocks of double-word arithmetic", 2017, doi 10.1145/3121432 (Algorithms 4, 6, 7, 10, 15, 18), with bounds as proved there and in
  Muller, Rideau, "Formalization of double-word arithmetic, and comments on [that paper]", 2022, doi 10.1145/3484514; square root from Lefevre, Louvet, Muller, Picot, Rideau, "Accurate calculation of
  Euclidean norms using double-word arithmetic", 2023, doi 10.1145/3568672 (Algorithm 8). Added by its author, with derivations: scaling near the ends of the range, the division and square root
  without a fused multiply-add, and an integer square root for builds without `std`. No library source was read. Joldes, Muller and Popescu note that the QD library also has the algorithms numbered 4, 6 and 10 in their paper.

## Every loop
| Where | From |
|---|---|
| `Down` (src/rec.rs) | DLMF 14.10.1 with P_n^k = (-1)^k r^k D^k P_n (14.7.8), multiplied through; own rearrangement, SPEC.md Method |
| `Column` | DLMF 14.10.3 divided by r^m; near x = 1 on differences G_n: own derivation, SPEC.md Method (the idea of carrying the difference of neighbours where a recurrence has almost a double root is common knowledge; no text was used) |
| `degrees`, both directions | DLMF 14.10.3 at m = 0; for x >= 1/2 on differences: own derivation, SPEC.md; the backward start and its error: own derivation, SPEC.md (Q_N P_n/(P_N Q_n) falls as e^(-2(N-n) arcosh x)) |
| `Up` | DLMF 14.10.1 for z_k = w^k D^k Q_n; starts 14.10.5 and own derivation (m > n); g_k for x > 1, k > n: own derivation, SPEC.md |
| `p_in_x`, `p_in_angle`, `p_at_one`, `q_in_x`, `q_at_one`, `at_infinity`, `q_huge` | differentiating r^m D^m f; DLMF 14.2.2; leading terms: own, SPEC.md |
| `product`, `powi`, products of (n+k)!/(n-k)! in `legendre` and `columns` | definitions; binary powering |
| `atanh_series`, `ln`, `q0` | the Taylor series of atanh; ln m = 2 atanh((m-1)/(m+1)): own, SPEC.md |
| `vec_sum` | Ogita, Rump, Oishi 2005, Algorithm 4.3 (VecSum) |
| `reduce`, `reduce_big`, `kernel` | subtraction of k pi/2 and Taylor's series: own, SPEC.md; big arguments with the engine's ball crate |
| `Ext` (src/ext.rs) and its rounding | own |
| check/legcheck.py | the binomial expansion of DLMF 14.7.13; 14.7.2, 14.7.4, 14.7.7; Leibniz's rule; Machin's formula; integers and fractions only, no double-double |
| tests/identities.rs `gauss` | Newton's method on P_n; weights 2/((1-x^2) P_n'^2): Abramowitz and Stegun 25.4.29; checked by `gauss_is_exact` (integrals of x^(2k), k < n) |
| tests/round2.rs, round3.rs, arrays.txt, unrounded.txt | the reviews' cases; tools/make_arrays.py, make_unrounded.py |
| tests/fixed.rs, fixed.txt | own; the numbers by tools/make_fixed.py with mpmath (sum of powers, DLMF 14.7.2, 14.7.7, numerical differentiation), nothing taken from src/ |
| tests/stops.rs | own; counts how often `stop` is asked |
| `angle`, `in_angle` (src/lib.rs) | parity P_n^m(-x) = (-1)^(n-m) P_n^m(x), from the definition 14.7.8, and the chain rule: own, SPEC.md |
| tools/unrounded.py, nearpi.py, scipy_grid.py, make_arrays.py | own; the endpoint values in scipy_grid.py from the power series of (1-x^2)^(m/2) D^m P_n at 1 with D^k P_n(1) = (n+k)!/(2^k k! (n-k)!) |
| tools/reference.py | the finite sum about x = 1; 14.10.1, 14.10.3 for Q; 14.2.2 |
| tools/climb.py | hill climbing with random steps; own |
| tools/cosine.py | Lagrange's theorem on best approximations (continued fractions); own code |

## Constants
src/tables.rs (pi/2, ln 2, 1/(2 pi), 1/k!) is written by tools/constants.py from integers. `PI_LIMBS` in src/elem.rs is floor(2^1534 pi), from mpmath, checked against the ball crate's pi by a test. The other numbers are powers of two and limits chosen here; 0.93, 1.31 and 2.4 are derived in SPEC.md.

## Software
- Engine crates by path: ball, bigint.
- SciPy 1.18.1, NumPy, mpmath 1.3.0: only run, and their docstrings read; no source read. gmpy2 (MPFR) and Python's integers as calculators in tools/; no source read.
- MATLAB: MathWorks' page on `legendre` (R2026b), through a page summariser, for the arguments and normalizations; the test values are our own. MATLAB itself was not available. R was not run.
