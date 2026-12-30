# Provenance

Code and text are original, written by an AI agent on Dec 30, 2026.

## What the author remembered beforehand (written before the program)
Names and documented behaviour only: PARI's bernfrac/bernreal/bernvec, Sage's `bernoulli(n, algorithm=...)` options,
FLINT/Arb's function names, the names of functions of Harvey's bernmm. No code, order of steps, precision formula or
constant of any of them. None of their source was opened while writing.

## Read
- NIST DLMF 24.5.3 (the recurrence, used in the tests), 24.10.1 (von Staudt and Clausen), 24.10.3 (Kummer's
  congruence, used in the tests), 25.2.11 (Euler product), 25.6.2 (zeta(2n) and B_2n).
- D. Harvey, "A multimodular algorithm for computing Bernoulli numbers", arXiv:0807.1347v2, section 1 (equation (1),
  the zeta-function algorithm described in words; its references are not read).
- R. P. Brent, D. Harvey, "Fast computation of Bernoulli, tangent and secant numbers", arXiv:1108.0286v3, section 2,
  equation (5).
- L. Milla, "A detailed proof of the Chudnovsky formula...", arXiv:1809.00533v6, introduction: the formula.

## Not read
Fillebrown 1992; Chowla and Hartung 1972; Haible and Papanikolaou 1997; Ireland and Rosen; the Chudnovskys' paper.

## Derived here ("own choice, because")
- Two-sided integer enclosures with directed rounding, and redoing the computation with more bits when the result is
  ambiguous: so that no precision estimate can make an answer wrong.
- The Euler product's tail bound 1 + 2(M+1)^(1-n) (proved in src/lib.rs) and the choice of M from it.
- The term ratio of the Chudnovsky series, its bound 2^-41 (checked in integers by a test) and the binary splitting
  merge T = T1 Q2 + P1 T2 (checked against the series written with factorials).
- Divisors of n and primality of d + 1 by trial division: plainly right, and cheap next to the rest.
- The final check against von Staudt and Clausen modulo each p | D (from DLMF 24.10.1: D B_n = -D/p mod p).
- The guard bits (64 + 2 bits(n), doubled on each retry) and the 48 bits for the powers p^n: estimates only.

## Engine crates used
sagebrush-bigint, sagebrush-primes (primes_in, for the Euler product). In the tests only:
sagebrush-bigint's exact::bernoulli (Brent and Harvey's tangent numbers) as an independent method.
