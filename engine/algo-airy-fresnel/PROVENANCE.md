# Provenance

## Papers and handbooks (what was opened)
- NIST Digital Library of Mathematical Functions, pages 7.2, 7.4, 7.5, 7.6, 7.7, 7.12, 7.13 (definitions, symmetry, relations to erf and w, power series, integrals, asymptotic series, zeros). Read through a text extraction that loses radicals and fractions; every formula used here was checked again numerically (tests, scripts/).
- SciPy's documentation pages of `modfresnelp` and `fresnel_zeros`: definitions and order of results.
- SPEC.md, RESULTS.md, PROVENANCE.md and src/ of the pack nu.sf-faddeeva: its interface, and its derivation of the remainder of the asymptotic series of w for Im z >= 0 and Im z >= -1/2 (there after Al Azah and Chandler-Wilde, SIAM J. Numer. Anal. 59 (2021)).
- **Not read:** W. J. Cody, Chebyshev approximations for the Fresnel integrals, Math. Comp. 22 (1968), which the entry names: no Chebyshev approximation is used. Krawczyk's test and Brouwer's theorem are used by name; the few lines of proof that are needed are in SPEC.md.
- No source code of any program was opened: not SciPy's (Cephes, Zhang and Jin's specfun), Boost, GSL, Arb, FLINT, mpmath or MATLAB.

## Origin of each loop
| where | from |
|---|---|
| sector.rs `quarters`, `hyper` | exact division with remainder; the series of sinh |
| sector.rs `sums` | DLMF 7.6.4, 7.6.6; tails: own derivation, SPEC.md |
| sector.rs `asymptotic` | DLMF 7.12.2 to 7.12.5 by Horner's rule; remainders: SPEC.md |
| sector.rs `parts`, lib.rs | DLMF 7.2.10, 7.2.11, 7.5.3, 7.5.4, 7.4.5, 7.4.6; f(-x) and g(-x): 7.4.8 |
| zeros.rs | DLMF 7.13.5 to 7.13.7 (leading terms), the equation (*) of SPEC.md: own derivation; Newton's iteration and Krawczyk's test |
| check/ | DLMF 7.5.9; the argument principle |
| tests, examples/times.rs: `Rng` | x -> a x + c modulo 2^64, a = 6364136223846793005, c = 1442695040888963407. a stands in the table "Parameters in common use" of Wikipedia's article "Linear congruential generator" (row MMIX; read on Dec 26, 2026; c is another one there). Full period because a - 1 is divisible by 4 and c is odd. It only spreads test points, no result depends on it |

No code was copied from another pack. src/ depends on `sf_faddeeva` (types, `fresnel`), check/ on its `ball::eval`; both use the engine's `sagebrush-ball`, `sagebrush-bigint`, and src/ `sagebrush-interrupt`. There are no tables. The constants of the bounds are in SPEC.md. tests/fixed.in is written by scripts/fixed.py, tests/signs.in by scripts/signs.py (mpmath's erf, DLMF 7.5.8), tests/quadrants.in by scripts/quadrants.py (asymptotic series DLMF 7.12.2 to 7.12.5 in mpmath).

## Programs run as black boxes
mpmath 1.4.1 (fresnelc, fresnels, erf, quad, findroot, arithmetic), SciPy 1.18.1 (fresnel, modfresnelp, modfresnelm, fresnel_zeros: values, special values, times), NumPy. MATLAB: not run; the documentation page of `fresnelc` (definition, special values, one numeric example, which is a test here).
