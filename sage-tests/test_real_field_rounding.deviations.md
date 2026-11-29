# test_real_field_rounding: recorded deviations from Sage 10.10

test_real_field_rounding.out is SageMath 10.10's output (the project's oracle, /scratch/sage-oracle); every line is Sage's, verbatim. No statement was dropped.

## RR's and CC's transcendental functions: faithfully rounded, not correctly rounded

Ruling (Nov 29 2026, B77 option C): RR (53 bits, to nearest) and CC hold doubles, and their transcendental functions (exp, log, the trigonometric and hyperbolic functions and their inverses, gamma, log_gamma, and the complex powers built from them) return the double from the platform's math library. That double is faithfully rounded, within one unit in the last place, but not always correctly rounded as Sage's MPFR is. RR's and CC's + - * / and sqrt are IEEE double operations, which round as MPFR's 53-bit RNDN does, so they agree with Sage exactly; CC's products and quotients use Sage's own operation sequence (complex_mpfr). RealField(p) and ComplexField(p) for any other precision or rounding mode are MPFR-exact, as this file checks.

Pinned rows, our value against Sage 10.10's (exact rationals of the 53-bit results):

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `RR(QQ(1)/2^53).exp().exact_rational()` | 4503599627370497/4503599627370496 | 1 |
| `RR('0.5').gamma().exact_rational()` | 7982422502469483/4503599627370496 | 3991211251234741/2251799813685248 |
| `RR(1).sin().exact_rational()` | 3789648413623927/4503599627370496 | 3789648413623927/4503599627370496 (agrees) |
| `CC(1.5, -0.25)^CC(0.75, 2)` | 1.43938897985268 + 1.24842095861819*I | 1.43938897985268 + 1.24842095861819*I (agrees here) |

A non-integer power of a CC number is exp(w log z), as Sage computes it, so a last-place difference in log z is scaled by |w log z|: such powers can differ from Sage's in their last few digits.

Correctly rounded binary64 functions (CORE-MATH, after a license check) are on the engine backlog; when they land, these rows become equalities.
