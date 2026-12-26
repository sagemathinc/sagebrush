# Provenance

## Papers and handbooks
- M. Al Azah, S. N. Chandler-Wilde, *Computation of the complex error function using modified trapezoidal rules*, SIAM J. Numer. Anal. 59 (2021), 2346-2367, read as arXiv:2010.05659v3 (text): the rule (10)-(15), symmetries (4), Proposition 2.1 (the contour argument), the lower bound (32) for |w|. Its Theorem 1.1 is not used: the bounds in SPEC.md are derived from Proposition 2.1 for a fixed h and for each part. The MATLAB code in its supplement was not looked at.
- NIST Digital Library of Mathematical Functions: 7.2 (definitions), 7.5 (relations), 7.6.1-7.6.6 (power series; Dawson's from 7.6.2 with 7.5.1), 7.12.1 (the asymptotic series), 7.19 (Voigt), 5.6.4 (Gautschi's inequality), 4.2.19, 4.19.1-2 (exp, sin, cos). The equation numbers of chapters 5 and 7 were checked on the pages.
- The entry also names Gautschi 1970 (continued fraction) and Weideman 1994. Neither method is used and neither was read; for large |z| the asymptotic series with the remainder derived in SPEC.md replaces the continued fraction.

## Code taken from elsewhere
`src/dd.rs` (sha256 5e4d09cb24f2b1413cad7e137ac49283cdad7803c09d1256157fece5e9a38b18) is written from the papers: error-free transformations
from Ogita, Rump, Oishi, "Accurate sum and dot product", 2005, doi 10.1137/030601818 (Algorithms 1.1, 3.1, 3.2, 3.3, 3.5); addition,
multiplication and division from Joldes, Muller, Popescu, "Tight and rigorous error bounds for basic building blocks of double-word arithmetic",
2017, doi 10.1145/3121432 (Algorithms 4, 6, 7, 10, 15, 18), with bounds as proved there and in Muller, Rideau, "Formalization of double-word arithmetic,
and comments on [that paper]", 2022, doi 10.1145/3484514; square root from Lefevre, Louvet, Muller, Picot, Rideau, "Accurate
calculation of Euclidean norms using double-word arithmetic", 2023, doi 10.1145/3568672 (Algorithm 8).
Added by us, with derivations: scaling near the ends of the range, the division and square root without a fused multiply-add, and an integer square
root for builds without `std`. No library source was read. Joldes, Muller and Popescu note that the QD library also has the algorithms numbered 4, 6 and 10
in their paper. The file is the sprint's shared one, copied unchanged.

No other code comes from another pack, library or program. The Faddeeva package (used inside SciPy) was not opened, nor any other source of SciPy, Cephes or mpmath.

## Origin of each loop
| where | from |
|---|---|
| db.rs `Db`, `S` | midpoint and radius arithmetic: abs(xy - ab) <= abs(a) s + abs(b) r + rs and the like, own derivation; roundings by the theorems above |
| db.rs `exp`, `one_minus_exp_neg` | reduction by k log 2 and 2^-4, Taylor series (DLMF 4.2.19) by Horner's rule, four squarings; own choice of lengths, remainders in the comments |
| db.rs `cos_sin`, `reduced` | reduction by k pi/2, Taylor series (DLMF 4.19.1-2) |
| db.rs `cos_sin_large` | pi/2 split into three doubles, exact products and an exact first difference (Sterbenz' lemma), the multiple corrected once from the remainder; own derivation, SPEC.md (Reduction by pi/2) |
| fast.rs `nodes`, `low` | the paper's (12)-(15), split into parts as derived in SPEC.md, "The rule" |
| fast.rs `Asym`, `deriv_far`, `heat` | DLMF 7.12.1 and its termwise derivative; split into parts and remainder: own derivation, SPEC.md |
| fast.rs `fresnel` | DLMF 7.6.4, 7.6.6 (series); 7.5.8-7.5.9 (through erf) |
| slow.rs `upper_point` | the same rule and series; e^(-t^2) at equidistant t by two recurrences, from (k+1)^2 - k^2 = 2k + 1 |
| slow.rs `w`, `eval` | the definitions |
| check/ | power series DLMF 7.6.1-7.6.4, 7.6.6 in fixed point; integer square root by Newton's iteration; pi by Gauss's arctangent formula 48 atan(1/18) + 32 atan(1/57) - 20 atan(1/239), verified exactly here: (18+i)^12 (57+i)^8 (239-i)^5 has equal positive real and imaginary parts (and the sum of the angles is near pi/4) |
| tests/values.rs `Rng` | xorshift64*, S. Vigna, *An experimental exploration of Marsaglia's xorshift generators, scrambled*, ACM TOMS 42 (2016); only spreads test points |

check/ shares no code with src/ and uses only the engine's integers. src/ uses `sagebrush-ball` (and through it the same integers).

## Constants
All of src/tables.rs is written by scripts/gen_tables.py (mpmath 1.3.0 at 400 bits). The fixed numbers of tests/fixed/table.rs are written by scripts/gen_fixed.py. The remainder constants in fast.rs and slow.rs are those of SPEC.md: 7.39 > e^2, 4.36 > sqrt(19), 8.46e14 > (1/2)_18, 7918.1 > (1/2)_8, 1.763 > (64/63)^36.

## Programs run as black boxes
mpmath 1.3.0 (arithmetic, exp, cos, sin; the reference values are series summed in scripts/ref.py, not mpmath's erfc), and mpmath's erfc as a second calculation in scripts/gen_fixed.py, SciPy 1.18.1 (values, special values, times). MATLAB: public documentation only; not run.
