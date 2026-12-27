# `//` of polynomials in several variables over a field of fractions: where Sagebrush differs from Sage 10.10

Over `F = Frac(QQ['s'])` or `Frac(GF(5)['s'])`, with `x, y` the variables of `F['x,y']` and `s` that of `F`:

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `(x/s)//(s*x + 1)`, `x//(s*x + 1)` | `0` | `1/(s^2)`, `1/s` |
| `x^2//(s*x + 1)` | `0` | `1/s*x - 1/(s^2)` |
| `x//(x + y)` | `0` | `1` |
| `(x/s) % (s*x + 1)`, `(x/s).quo_rem(s*x + 1)` | `NotImplementedError` | `-1/(s^2)`, `(1/(s^2), -1/(s^2))` |
| `(x^2 + 3*x*y)//(s*x + y)` | `3*x` | `1/s*x + (3*s - 1)/(s^2)*y` |
| `x % s` | `x` | `0`: s is a unit of the field |

Sagebrush divides by the leading term, so `f == (f//g)*g + f % g` and no term of the remainder is a multiple of the leading term of `g`.
In one variable, over `F['x']`, Sage has the same quotients: `(x/s)//(s*x + 1)` is `1/s^2`. Its `x//(x + 1)` in several variables is `1` too.

Pinned by `sage-tests/test_mpoly_floor_division.sage`.
