# Quotients of polynomials over number fields, varieties over real fields, strings read as polynomials: where Sagebrush differs from Sage 10.10

| Input | Sage 10.10 | Sagebrush | Reason |
|---|---|---|---|
| `ZZ['x'].gen()//QQ['x'](2)` | `0` | `1/2*x` | In `QQ['x']`, where the two meet, 2 divides x |
| `y//Frac(T)(y)`, y the generator of `T = QQ['x']['y']` | `0` | `1` | y = 1*y + 0 |
| `x//QQ['x'].gen()`, x the generator of `QuadraticField(2, 'a')['x']` | `1/2*a*x` | `1` | x = 1*x; Sage's own `quo_rem` gives `(1, 0)` |
| `ideal(x^2 + y^2 - 1, x - y).variety()` over `RR` | a point with x = `0.707100000000000` | x = `0.707106781186548` | The points are computed exactly, then rounded; they come in the order of `variety(RR)` over `QQ` |
| `QQ['s']['x,y'].gen() + QQ['s,x'].gen()` | `2*x`, s read as x | `x + s` | A variable is the one of its name |
| `QQ['x,y']('07*x')`, `GF(7)['x,y']('2^-1*x')` | `TypeError` | `7*x`, `-3*x` | The string has one value in the ring |

Pinned by `sage-tests/test_variety_inexact.sage` and the docstrings of `lib/_sage_mpoly.py`.
