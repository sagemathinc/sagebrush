# Roots and radicals of polynomials with real or complex coefficients: where Sagebrush differs from Sage 10.10

| Input | Sage 10.10 | Sagebrush | Reason |
|---|---|---|---|
| `((x + 1)^2*(x + 3)).radical()` over `RR`, `RDF`, `CC` | `x^3 + 5.00000000000000*x^2 + 7.00000000000000*x + 3.00000000000000` | `x^2 + 4.00000000000000*x + 3.00000000000000` | The coefficients are read as the numbers stored, and the radical of that polynomial is rounded; Sage's gcd in floating point misses the square |
| `((x - 3)^2).nth_root(2)` over `RR` | `ValueError` | `-x + 3.00000000000000` | Its square is the polynomial |
| `CC['x,y'](-8).nth_root(5/2)` | `0.874032048897642 + 2.68999404785583*I` | `ValueError` | Sage takes the square root of the modulus and 2/5 of the argument: neither the square root nor the 2.5th root |
| `((x + 1)^2).radical()` over `ZZ['t']`, `QQ['s,t']` | `TypeError` | `x + 1` | |
| `((x + 1/s)^2).nth_root(2)` over `Frac(RR['s'])` | a square root | refused in words | The coefficients are `1/s` and `s/s^2`: fractions over rounded numbers aren't reduced, and the square isn't recognized |
| `radical(x^2)` over `RR['t']` with a coefficient that has `t` | `x + t` for `(x + t)^2` | refused in words | |
| `radical(x + y/s)`, `radical(s*x^2)` over `Frac(RR['s,t'])['x,y']` and `radical(x + s*y)` over `Frac(RR['s,t']['u,v'])['x,y']`, and the like over `RDF`, `CC` | `NotImplementedError` | refused in words, and an answer where all coefficients are numbers: `x + 0.500000000000000*y` for `(2*x + y)^2` | The coefficients are read as the numbers stored, and the radical is monic. Common factors of fractions with rounded coefficients aren't recognized |
| `radical((u - t*v)^2)` over `Frac(GF(5)['t'])` | `-u + t*v` | `u - t*v` (printed `u + (-t)*v`) | A radical is fixed up to a unit. In several variables over fractions ours has no denominators, and in characteristic `p` the leading coefficient of its leading coefficient is 1; a constant's is 1. In one variable over `GF(p)['t']` it has the primes of `factor(f)` and, for a degree below `p`, the constant of `f`. |
| `((x + 0.1*y)^2*(x + s*y)).is_squarefree()` over `Frac(RR['s'])`, `RR['x,y']`, `RR['s']['x,y']`, and the like over `RDF`, `CC` | `AttributeError` | `False` | In several variables a square is one for the numbers as they are stored; or with those that are simple fractions up to rounding as these fractions (1/3, 0.1); or where the polynomial is a power up to rounding, `(x + sqrt(2.0)*y)^2`. So `(x + y)*(x + (1 + 2^-40)*y)` has one over `RR`: its coefficients are those of `(x + (1 + 2^-41)*y)^2`, rounded. A rounded square beside another factor, with numbers that aren't simple fractions, isn't seen: `((x + sqrt(2.0)*y)^2*(x - 1)).is_squarefree()` is `True` |
| `RR('inf')*x`, `x + RR('inf')*y`, `is_squarefree()` | `AttributeError` | `ValueError` | |

Pinned by `sage-tests/test_poly_radical_inexact.sage` and `sage-tests/test_mpoly_squarefree_rounded.sage`.
