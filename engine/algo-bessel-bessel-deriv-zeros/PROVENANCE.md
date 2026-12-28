# Provenance

**Formulas**: NIST Digital Library of Mathematical Functions (dlmf.nist.gov, release 2026-12-15), chapter 10, F. W. J. Olver and L. C. Maximon. Pages opened for this pack: 10.6 (recurrences, k-th derivatives 10.6.7), 10.9 (Nicholson's integral 10.9.30), 10.11 (continuation), 10.18 (modulus and phase: 10.18.3-8, 10.18.18), 10.21 (zeros: 10.21.1-3, 10.21.12-13, McMahon 10.21.19-20, large order 10.21.40), 10.27.3 (K of negative order, in a test), 10.29 (10.29.1-5), 10.43 (10.43.20), 10.47, 10.49, 10.51, 10.53 (spherical functions).
Opened to confirm the formulas used: 10.2.3, 10.27.2 (reflection), 10.4.6, 10.5.2, 10.28.2 (Wronskians), 10.7.3-4, 10.30.1-3 (limits at 0), 10.19.6-8 with 10.41.10 (Debye's expansions, for the starting values, and the transition region, for a test), 10.52.1.
Opened for round 2 (2026-12-25): 10.19.3 with the recurrence 10.41.9 for U_k (`src/debye.rs`); for check/ only: 10.20.3-5, 10.20.10-11 and 9.7.2 (Olver's expansion). 10.4.6 and 10.11.1-2 are used there too, for the limits of the Hankel functions.

**Our own derivations**, in SPEC.md: the two-sided bounds (A), (C) of the phase from Nicholson's integral, and from them the index of a zero; the quarter turns that hold the zeros of J', Y'; Bessel's equation differentiated by Leibniz's rule; Newton's method on the phase; the error factor of the recurrence for Y; the convexity bound for sums of K; the lower bound (D) for the derivatives of Y; the tail of a Riccati list.

**Named in the entry, not opened and not a source**: A. Gil, J. Segura, N. M. Temme, Numerical Methods for Special Functions (2007), 7.6; R. Piessens, Math. Comp. 42 (1984). Halley's method, which the entry suggests, was replaced by Newton's on the phase.

**Code**: `spf.bessel-int` is called through its public functions (path dependency); none of its files is copied. Its SPEC.md was read, and of its source src/lib.rs, for the interface and for how the reflected terms are added. No other source code was read or adapted. (An error message of mpmath, BSD licence, once showed two of its source lines; nothing was taken from them.)

**Constants**: 7.5 in the starting value: F(t) >= t^3/(3 nu^2) (1 - (3/5) t^2/nu^2) >= t^3/(7.5 nu^2) for t <= nu; 0.8 > sqrt(2/pi). In `src/debye.rs`: LN2_LOW, ln 2 minus its double (mpmath); 8192, see (D) in SPEC.md; the coefficients of U_k are computed at run time. The others are tolerances or limits explained where they stand. `tests/ref.txt` is written by `check/gen_ref.py`. The digits of `zeros_of_large_order` in tests/values.rs are printed in DLMF 10.21.40.

The numbers in `documented_cases` in tests/values.rs are printed by `check/gen_ref.py`.

**Documentation read for MERGE.md**: MathWorks, MATLAB reference pages `besselj` and `besselh`; R reference manual, page Bessel (package base).

**Run as black boxes**: SciPy 1.18.1 (special values, errors, times); mpmath (BSD), the reference of check/.
