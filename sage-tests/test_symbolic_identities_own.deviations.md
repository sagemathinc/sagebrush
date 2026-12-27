# Where test_symbolic_identities_own.sage differs from Sage 10.10 on purpose

| Input | Sage 10.10 | Sagebrush | Why |
|---|---|---|---|
| `tan(arcsec(x))`, `sin(arccot(x))`, `cos(arccsc(x))` and the others of `arccot(x)`, `arcsec(x)`, `arccsc(x)` | `sqrt(x^2 - 1)`, `1/sqrt(x^2 + 1)`, `sqrt(x^2 - 1)/x` | `x*sqrt(-1/x^2 + 1)`, `1/(x*sqrt(1/x^2 + 1))`, `sqrt(-1/x^2 + 1)` | Sage's have the wrong sign for $x < 0$. With `assume(x > 0)` ours are Sage's |
| `tan(arcsec(-2))`, `sin(arcsec(-2))`, `cos(arccsc(-2))`, `tan(arccsc(-2))` | `sqrt(3)`, `-1/2*sqrt(3)`, `-1/2*sqrt(3)`, `1/3*sqrt(3)` | `-sqrt(3)`, `1/2*sqrt(3)`, `1/2*sqrt(3)`, `-1/3*sqrt(3)` | arcsec(-2) is $2\pi/3$ and arccsc(-2) is $-\pi/6$ |
| `csch(arcsinh(x))`, `csch(arcsinh(2))` | `1/sqrt(x^2 - 1)`, `1/3*sqrt(3)` | `1/x`, `1/2` | csch is 1/sinh |
| `tanh(arctanh(1/2))`, `cosh(arccosh(-2))`, `coth(arctanh(x))`, `sin(arccos(-3/5))`, `cot(2*pi + 1)` and the like | the call, or one with logarithms in it | the value | The same number, simplified. `sqrt(-3)` is `I*sqrt(3)` here |
| `arctan2(1 - pi, 3 - pi)` | the call | `-pi + arctan((pi - 1)/(pi - 3))` | Both signs are proved |
| `heaviside(x).subs(x=sqrt(2) - 2)` | the call | `0` | The sign is proved |
| `assume(n, 'integer'); exp(2*pi*I*n + x)` | `cosh(-x) - sinh(-x)` | `e^x` | The same function |
| `assume(n, 'even')`, `assume(n, 'odd')`; `cos(pi*n)`, `sin(pi*n + x)`, `tan(pi*n + x)` | the call | `1` or `-1`, `sin(x)`, `tan(x)` | The parity is used |
| `assume(abs(x) < 2); bool(x^2 < 5)`; `assume(abs(x) <= 0); bool(x == 0)`; `assume(abs(x) - 1 < 0); bool(x < 1)`; `assume(abs(x) < 1, abs(y) < 1); bool(x*y < 1)`; `assume(abs(x) > 2, x > 0); bool(x > 2)` | `False` | `True` | Each follows from the assumptions |
| `assume(abs(x) < 1); limit(x^n, n=oo)`; `assume(a > -1, a < 1); limit(a^n, n=oo)` | `ValueError` (it asks for a sign) | `0` | $\lvert x^n\rvert = \lvert x\rvert^n$ tends to 0 |
| `gamma(-1 + 1/10^20).n(100)`, `gamma(-1 + 1/10^8).n()`, `zeta(1 + 1/10^6).n()` | `-1.0000000000222690712232604310e20`, `-9.99999999203084e7`, `1.00000057729800e6` | `-1.0000000000000000000042278434e20`, `-1.00000000422784e8`, `1.00000057721574e6` | Sage rounds the argument first, which loses its distance to the pole. $\Gamma(-1+h) = -1/h - (1-\gamma) + O(h)$ |
| `gamma(-1 + 1/10^20).n()` | `NaN` | `-1.00000000000000e20` | As above |
| `QQ((x^2 - 1)/(x - 1) - x)`, `QQ((x + 1)^2 - x^2 - 2*x)`, `QQ(log(1/8)/log(2))` | `TypeError` | `1`, `1`, `-3` | They are these numbers; Sage gives `QQ((5*x + 5)/(x + 1))` |
| `bool(limit(x, x=oo) == RR(oo))` | `False` | `True` | Sage gives `True` for `oo == RR(oo)` |
| `solve(x*(exp(x) - 1) == 0, x)`, `solve(x*(exp(x) - 1)*(x - 3) == 0, x)` | `x == 0`, and `x == 3` | also `x == 2*I*pi*z` for the integers $z$ | All solutions, as for `solve(exp(x) == 1, x)` |
| `solve(x*(exp(x) + x) == 0, x)` | `x == -e^x` for the second factor | `0 == x + e^x` | A factor that can't be solved is given as an equation, as elsewhere |
| `real(gamma(1/3 + I)).n(200)`, `RealField(100)(imag(gamma(1 + I)))` | the digits | `NotImplementedError` | The part is known here to 53 bits. Before, zeros and other digits that were not right followed |
