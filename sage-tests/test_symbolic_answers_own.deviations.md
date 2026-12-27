# Where test_symbolic_answers_own.sage differs from Sage 10.10 on purpose

| Input | Sage 10.10 | Sagebrush | Why |
|---|---|---|---|
| `assume(x == 2); sum(k^x, k, 1, oo)`, `assume(x < 1); sum(1/k^x, k, 1, oo)` | the sum, unevaluated | `ValueError: Sum is divergent.` | The sum of $1/k^s$ diverges for every real $s \le 1$; `zeta(s)` has a value there that isn't the sum's |
| `assume(x > 1); sum(1/k^x, k, 1, oo)` | the sum, unevaluated | `zeta(x)` | The definition of $\zeta$ |
| `((x+y)^2).coefficient(x)`, `((x+1)^2).coefficient(x)`, `((x+1)*(x+2)).coefficient(x)` | `0`, `0`, `1` | `2*y`, `2`, `3` | The coefficients of the polynomials, as `coefficients(x)` gives them in both systems |
| `(log(1/4)/log(2)).is_integer()` | `False` | `True` | It is $-2$ |
| `fast_callable(arctanh(x), vars=[x], domain=CC)(2)` | `0.549306144334055 + 1.57079632679490*I` | `0.549306144334055 - 1.57079632679490*I` | On the cut both signs are limits. `arctanh(CC(2))` has the minus sign in both systems; Sagebrush's compiled function gives the same number, Sage's another. The same for `arcsin` and `arccos` at 2, `arctan` and `arcsinh` at `-2*I` |
| `bool(x^2 >= 0)`, `bool(exp(x) > 0)` | `True` | `False` | `x` may be complex: $x^2 = -1$ at $x = i$. With `assume(x, 'real')` both are `True` |
| `assume(x, 'rational'); solve(x == pi + e, x)` | `[]` | `[x == pi + e]` | Nobody knows whether $\pi + e$ is rational |
