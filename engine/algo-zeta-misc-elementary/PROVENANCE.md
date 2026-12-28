# Provenance

The only copied file is `src/dd.rs`, the shared module of this project (below). No other code was copied or followed. No source file of SciPy, Cephes, Boost, mpmath, Octave, R, GSL or any GPL or LGPL program was opened for this pack; two tracebacks showed a line or two of mpmath (see the end). SciPy is BSD and might have been read; it was not, only its public documentation and its values.

## src/dd.rs
Copied unchanged from the project's released module `leads/math3/dd/dd.rs`; licence MIT OR Apache-2.0, as this pack.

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

Used here: `two_sum` (O 3.1) in `log1p`, `logaddexp`, `logsumexp`, `boxcox1p`, `owens.rs`; `from_product` (O 3.3 or 3.5) in `sin_half`, `boxcox1p`, `root`, `direct`; `mul_f64` (J 7) in `times`; `from_sum` and `mul` (O 3.1, J 10) in `sin_turns`; `add_f64` and `div_f64` (J 4, J 15) in `root`. The steps written by hand in round 1 (`add_err`, `mul_err`, the old `times`, the remainder of 1/L) are gone. `check/` uses none of this.

## Sources
- T. Ogita, S. M. Rump, S. Oishi, Accurate sum and dot product, SIAM J. Sci. Comput. 26(6), 2005, the authors' copy (www.tuhh.de/ti3/paper/rump/OgRuOi05.pdf): Algorithm 4.1 (Sum2s), a compensated sum.
- M. Patefield, D. Tandy, Fast and accurate calculation of Owen's T-function, J. Stat. Softw. 5(5), 2000, doi 10.18637/jss.v005.i05, read in the journal's PDF, pages 1 to 6: equation (1) the definition, (2) the reduction (which it takes from D. B. Owen, Ann. Math. Statist. 27 (1956), not opened), T5 with (7) Gauss's rule for the even integrand, T6 the identity T(h, 1) = Phi(h)(1 - Phi(h))/2. Its program and its tables (pages 7 on) were not looked at.
- DLMF, dlmf.nist.gov: 3.5(v) with 3.5.15 (Gauss's rule) and 3.5.18 (its weights), 4.2.19, 4.6.1, 4.6.4, 4.19.1, 4.19.2, 4.21.2, 4.21.21, 7.6.1, 7.6.2, 18.2.12, 18.9.1, 18.9.17, 18.16.5.
- N. J. Higham, Accuracy and Stability of Numerical Algorithms, is the entry's reference; it was not available to me and nothing is taken from it.
- Documentation: SciPy 1.18 (diric), MATLAB R2026b (sind, tand, sinc, diric).

## Each loop and algorithm
"Own derivation" means worked out for this pack; the place in SPEC.md is given.

`src/elem.rs`
- `times`: a pair times a double, Algorithm 7 of Joldes, Muller, Popescu, by `dd.rs`.
- `exp_parts`: own derivation (SPEC.md, exp). The general idea, a table of 2^(j/64) and a short series, is common to many libraries; none was opened.
- `expm1`, `sin_small`, `cos_small`, `horner`: Taylor's series DLMF 4.2.19, 4.19.1, 4.19.2 with the plain factorials. Adding back what 1 - t^2/2 loses is the exact error of a subtraction; I know that fdlibm's cosine does so too, its file was not opened, and its coefficients are not used.
- `log1p`: own derivation (SPEC.md, log1p). The idea of correcting log(u) for the rounding of u = 1 + x is an old one.
- `log1p_ratio`: DLMF 4.6.1, three terms.
- log and pow are called from the engine's crate `sagebrush-glibm`, which has its own notice (ARM optimized-routines, MIT); nothing of it is copied here.

`src/turns.rs`: own derivation (SPEC.md, Reduction in turns): the product of an integer with a stretch of the bits of 1/(2 pi), by the schoolbook method. Reducing with a long 1/pi is the idea of M. Payne and R. Hanek (SIGNUM Newsletter 18, 1983, not opened).

`src/simple.rs`
- `log1pmx`: own derivation from DLMF 4.6.4 (SPEC.md); the loop is Horner's rule for 1/3 + z/5 + ...
- `logsumexp`: the definition, shifted by the largest term; the sum is Algorithm 4.1 (Sum2s) of Ogita, Rump, Oishi, with its last addition as an exact pair. The scaling by 2^200 and `above`, the last step of `logaddexp` and `logsumexp`: own derivation (SPEC.md, Next to a cancellation).
- `seconds`: own derivation: a fixed-point integer, schoolbook addition and subtraction.
- `pseudo_huber`, `cosm1`, `exprel`, `softplus`: algebra in SPEC.md.

`src/powers.rs`: own derivation (SPEC.md, Next to a cancellation). `src/angles.rs`: own derivation (SPEC.md, Degrees, sinc, diric).

`src/owens.rs`
- `direct`: the paper's (7) and T5 with 48 nodes, summed by Algorithm 4.1 of Ogita, Rump, Oishi; the cut and the exact h^2 own derivation (SPEC.md, Owen's T).
- `inner`: DLMF 7.6.2 with z = h/sqrt 2, as nested products.
- `upper`: the paper's T(h, 1) = Phi (1 - Phi)/2 solved for 1 - Phi, own derivation.
- `owens_t`: the paper's (2), rewritten with Q and P (own derivation).

## Constants
All of `src/tables.rs` is written by `tools/gen_tables.py` with mpmath: 3000 bits, the nodes and weights with 400 bits by `gauss`, which `tools/accuracy.py` has too:
- The node number m = i + 1 is a zero cos(theta_m) of P_n. Newton's method starts at theta = (m - 1/4) pi/(n + 1/2), the lower bound for theta_m in DLMF 18.16.5 with alpha = 0. P_n comes from the recurrence 18.9.1, P_n' from 18.9.17: (1 - x^2) P_n' = n (P_(n-1) - x P_n). The number of steps is fixed, and the last step must be below 2^-350.
- The weight (own derivation): 3.5.18 is w = (integral over [-1, 1] of P_n(t)/(t - x)) / P_n'(x) at a node x. The formula of Christoffel and Darboux, 18.2.12, for degrees up to n - 1 with y = x, P_n(x) = 0, reads: sum over j < n of P_j(t) P_j(x)/h_j = k_(n-1)/(h_(n-1) k_n) P_n(t) P_(n-1)(x)/(t - x). Integrated over t, only j = 0 is left on the left side, and gives 1. With h_(n-1) = 2/(2n-1) and k_n/k_(n-1) = (2n-1)/n the integral of P_n(t)/(t - x) is 2/(n P_(n-1)(x)), so w = 2/(n P_(n-1)(x) P_n'(x)). 18.9.17 at a node is n P_(n-1)(x) = (1 - x^2) P_n'(x), so w = 2/((1 - x^2) P_n'(x)^2).

The script checks that the rule integrates every power up to the 94th to 300 bits. 1/k! and 1/(2k+1) are divisions in the code.

## check/
The definitions, in the engine's ball arithmetic `sagebrush-ball`. The series for Owen's T is an own derivation, stated at the top of `check/src/lib.rs`; the normal integral there is DLMF 7.6.1.

## Programs asked as black boxes (Dec 23, 2026)
- SciPy 1.18.1: special values (`tests/special.rs`), errors and times. No traceback or source line was shown.
- mpmath 1.3.0: reference values, compared with a second formula in `tools/accuracy.py`.
- No Octave, R or MATLAB was run.
- mpmath 1.3.0 also gives the fixed numbers of `tests/fixed/values.rs`: the definitions of SPEC.md with 1000 digits, `owens_t` by numerical integration (`tools/gen_fixed.py`).
- Two uncaught exceptions printed tracebacks: a division by zero inside mpmath in an early version of `tools/accuracy.py` (it showed a line or two of mpmath's division and of Python's multiprocessing) and mpmath's root finder in a probe for the point where `exprel` overflows. Nothing of these lines was used. mpmath is BSD-licensed.
