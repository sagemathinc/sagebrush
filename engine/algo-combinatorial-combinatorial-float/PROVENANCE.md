# Provenance

No code was copied or adapted.

## Read
- DLMF, dlmf.nist.gov: 4.19.1, 4.19.3, 4.19.5, 4.38.5 (series), 5.5.1, 5.5.3, 5.11.1, 5.11(ii), 5.12.1 (Gamma and Beta), 24.5.3, 24.5.4, 24.10.1 (Bernoulli and Euler numbers), 26.8.5, 26.8.6, 26.8.22 (Stirling numbers; section 26.8 was opened for this pack, the other formulas are cited by number and are checked by the tests).
- SciPy 1.18.1, `scipy/special/_basic.py` (BSD), the functions comb, perm, factorial, factorial2, factorialk, stirling2, bernoulli, euler: **read, not adapted**. Taken from it: which arguments are accepted or refused, the values at special arguments, and the definition of the extensions. No loop or formula of the calculation comes from it.
- MathWorks' pages of nchoosek and factorial (domain, classes, stated accuracy).
- The entry's reference, Graham, Knuth, Patashnik, Concrete Mathematics, was not available to me. What is used of it (Stirling numbers through second-order Eulerian numbers) is proved in SPEC.md.
- R. P. Brent, D. Harvey, Fast computation of Bernoulli, tangent and secant numbers, arXiv:1108.0286: looked for, the text was not readable; nothing is taken from it.

## Each loop and algorithm
"Own derivation" means worked out for this pack; the place is given.
- `src/x.rs`: own derivation, in the comments. There are no double-doubles and no error-free transformations of doubles in src/ or check/: the one division of doubles, in `recip`, is a first guess. 128 x 128-bit product by four halves (the school method); add, normalise, round: the definitions. 1/x: Newton's iteration for 1/x.
- `src/elem.rs`: `ln`: x = 2^e c, table of log(1+i/64), series of atanh (DLMF 4.38.5). `exp`: table of 2^(i/64), Taylor. `sin_pi`: Taylor (4.19.1). `horner`: Horner's rule. `stirling`: 5.11.1. `climb` and the products in `beta` and `rising`: 5.5.1 repeated. The forms of log Beta and log Gamma(c+k)/Gamma(c) without cancellation: own derivation (SPEC.md, Real arguments).
- `src/real.rs`: `Q`, `gammas`: own derivation from 5.5.3 and 5.12.1 (SPEC.md, table). `falling_over_factorial`: the definition. `multifactorial`: the definition with 5.5.3; the exact remainder: own derivation.
- `src/ints.rs`: `choose`, `descending`: the definitions; the stopping bounds, `finish` (round, or decide by the exact integer): own derivation (SPEC.md, Integer arguments). `few_blocks`: 26.8.22. `many_blocks`: SPEC.md, Stirling numbers. `ratio_to_f64`, `big_to_f64`: own derivation, in the comments.
- `src/exact.rs`: `product`: pairs of neighbours. `by_primes`: Kummer's theorem on carries, own derivation of the loop; the sieve is Eratosthenes' on odd numbers. `cancel_factorial` (primes of j! taken out of the factors) and `split` (the sum by halving): own derivation (SPEC.md, Exact functions). `stirling2_unbounded`: as in ints.rs, with `split`.
- `src/seq.rs`: derivatives of tan and sec, own derivation (SPEC.md).
- `check/`: `stirling2_exact`: 26.8.5 and Newton's identities; power sums by telescoping (k+1)^(i+1) - 1. `bernoulli`, `euler`: 24.5.3, 24.5.4. Gamma: the engine's `sagebrush-ball`.
- `tests/fixed.rs`: the numbers were computed with mpmath (90 digits, the quotients of Gammas in SPEC.md), Python's integers (S(n, k) by the alternating sum and by Newton's identities) and sympy's bernoulli and euler.
- `tests/verified.rs`: the generator of test points: own, in the comment.

## Constants
All of `src/tables.rs` is written by `tools/gen_tables.py` with mpmath at 600 bits.

## Programs asked as black boxes (Dec 23, 2026)
- SciPy 1.18.1: special values, errors, times. One probe called the private ufunc behind stirling2 with an infinity, which aborted the process with a C++ exception; the public function cannot be called that way. No source was shown.
- SciPy 1.18.1 again on Dec 26: factorialk with extend="complex" for k from 0.001 to 0.9.
- R 4.3.3 (`Rscript`): choose, factorial (values, warnings; `tools/r_probe.R` for the threshold of the warning). No function was printed.
- mpmath 1.3.0 and Python's integers: reference values in `tools/accuracy.py`.
- MATLAB was not run. Octave was not run (not installed on this machine).
