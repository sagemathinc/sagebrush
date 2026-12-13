# test_realfield_once: recorded deviations from Sage 10.10

test_realfield_once.out is SageMath 10.10's output (the project's oracle), verbatim; no statement was dropped.

## RR's transcendental functions are faithfully rounded, not correctly rounded

Ruling (Nov 29 2026, B77, option C). RR (53 bits, rounding to nearest) holds doubles, and its transcendental functions return the platform math library's double: exp, log, the trigonometric and hyperbolic functions and their inverses, gamma and log_gamma. That double is within one unit in the last place, but not always the correctly rounded one that Sage's MPFR gives. RR's + - * / and sqrt are IEEE operations, correctly rounded, and agree with Sage. RealField(p) at any other precision or rounding mode is correctly rounded, which test_realfield_once.sage checks.

Pinned rows: our value against Sage 10.10's, as exact rationals of the 53-bit results.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `RR(QQ(1)/2^53).exp().exact_rational()` | 4503599627370497/4503599627370496 | 1 |
| `RR('0.5').gamma().exact_rational()` | 7982422502469483/4503599627370496 | 3991211251234741/2251799813685248 |
| `RR(1).sin().exact_rational()` | 3789648413623927/4503599627370496 | 3789648413623927/4503599627370496 (agrees) |

Correctly rounded binary64 functions (CORE-MATH, after a license check) are on the engine backlog. When they land, these rows become equalities.
