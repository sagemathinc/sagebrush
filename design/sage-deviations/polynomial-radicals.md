# Roots and radicals of polynomials with real or complex coefficients: where Sagebrush differs from Sage 10.10

| Input | Sage 10.10 | Sagebrush | Reason |
|---|---|---|---|
| `((x + 1)^2*(x + 3)).radical()` over `RR`, `RDF`, `CC` | `x^3 + 5.00000000000000*x^2 + 7.00000000000000*x + 3.00000000000000` | `x^2 + 4.00000000000000*x + 3.00000000000000` | The coefficients are read as the numbers stored, and the radical of that polynomial is rounded; Sage's gcd in floating point misses the square |
| `((x - 3)^2).nth_root(2)` over `RR` | `ValueError` | `-x + 3.00000000000000` | Its square is the polynomial |
| `CC['x,y'](-8).nth_root(5/2)` | `0.874032048897642 + 2.68999404785583*I` | `ValueError` | Sage takes the square root of the modulus and 2/5 of the argument: neither the square root nor the 2.5th root |
| `((x + 1)^2).radical()` over `ZZ['t']`, `QQ['s,t']` | `TypeError` | `x + 1` | |
| `((x + 1/s)^2).nth_root(2)` over `Frac(RR['s'])` | a square root | refused in words | The coefficients are `1/s` and `s/s^2`: fractions over rounded numbers aren't reduced, and the square isn't recognized |
| `radical(x^2)` over `RR['t']` with a coefficient that has `t` | `x + t` for `(x + t)^2` | refused in words | |

Pinned by `sage-tests/test_poly_radical_inexact.sage`.
