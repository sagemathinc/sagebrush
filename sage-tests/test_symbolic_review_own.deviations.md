# Where test_symbolic_review_own.sage differs from Sage 10.10 on purpose

| Input | Sage 10.10 | Sagebrush | Why |
|---|---|---|---|
| `assume(x, 'imaginary')` or `assume(x, 'complex')`; `bool(x^2 >= 0)`, `bool(exp(x) > 0)`, `bool(cosh(x) > 0)`, `bool(1/x^2 > 0)`, `bool(1/(1 + x^2) <= 1)`, `bool(1 + x^2 > 0)` | `True` | `False` | None of them holds at $x = 2i$. `abs(x*y) >= 0` holds for all numbers and is `True` |
| `assume(y > 0)`; `bool(cos(x) <= 1)`, `bool(cosh(x) >= 1)`, `bool(1/x^2 > 0)`, `bool(1/(1 + x^2) <= 1)` | `True` | `False` | Nothing is assumed of `x`, which may be $2i$. With `assume(x, 'real')` they are `True` |
| `assume(x, 'real')`; `bool(abs(cos(x)) <= 1)`, `bool(tanh(x) < 1)` | `False` | `True` | They hold for every real $x$ |
| `sum(x^k, k, 0, oo)`, also with `assume(x > 0)`, `assume(y > 0)` or `assume(x^2 == 4)` for the ratio $x/5$ | `ValueError` (it asks whether `abs(x) - 1` is positive) | `-1/(x - 1)` and the like | The formula, right where the ratio is below 1 in size; see `design/sage-deviations.md` |
| `assume(abs(x) < 1); sum((x/sqrt(2))^k, k, 0, oo)`, and the like | `-sqrt(2)/(x - sqrt(2))` | `-2/(sqrt(2)*x - 2)` | The same number, written in another way |
| `assume(x^2 == 4); sum((x/3 + 1)^k, k, 0, oo)` | `ValueError` | the sum, unevaluated | The ratio is $5/3$ or $1/3$: it converges for one value only |
| `assume(abs(x) == 1); sum(x^k/k^2, k, 1, oo)`, `sum(x^k/k, k, 1, oo)` and the like | `x*hypergeometric((1, 1, 1), (2, 2), x)`, `-log(-x + 1)` | the sum, unevaluated | A ratio that tends to 1 in size decides nothing: the first converges, the second does except at $x = 1$ |
| `sum((log(4)/log(2)/2)^k, k, 0, oo)`, `sum((sin(1)^2 + cos(1)^2)^k, k, 0, oo)` | `+Infinity` | `ValueError: Sum is divergent.` | Every term is 1. Both say that there is no sum |
| `sum((sin(1 + I)/sin(1 - I))^k, k, 0, oo)` | a number | `ValueError: Sum is divergent.` | The ratio is $w/\bar w$, of size 1: the terms don't tend to 0 |
| `assume(x, 'real'); sum(1/k^(1 - x^2), k, 1, oo)` | the sum, unevaluated | `ValueError: Sum is divergent.` | $1 - x^2 \le 1$. For an imaginary, a complex or an unassumed `x` it is `zeta(-x^2 + 1)` |
| `solve(abs(x)/sqrt(x) == 0, x)`, `solve(abs(x)/x == 0, x)`, `solve(abs(x)*log(x) == 0, x)` and the like | with `x == 0` | without it | The left side has no value at 0: `(abs(x)/x).subs(x=0)` is a `ValueError` in both |
| `assume(x, 'integer'); solve(cosh(x) == 2, x, explicit_solutions=True)` | `TypeError` | `[]` | arccosh(2) is irrational |
| `(x^2*x^y).subs({x: z, z^(y + 2): 5})` | `z^2*z^y` | `5` | `x^2*x^y` is the one power `x^(y + 2)` here |
| `((2*I*x + 2*I)/(4*x + 4)).numerator_denominator()` | `(1/2*I, 1)` | `(I, 2)` | The same fraction, without a fraction in the numerator; the others in these rows differ by a sign or in how the factors are written |
| `real(x + 10^17*gamma(1 + I)).subs(x=-49801566811835604).n(150)` | `0.27136911174621980919529629677...` | `0.27136911174621980919529629675876500928926430` | The value is 0.271369111746219809195296296758765009289264295...: 17 digits cancel, and all that are shown are right here |
| `gamma(-5 + I/10^20).n(100)` | real part `-0.5757...` | `-0.01421764723693167...` | Near the pole the real part is $-\psi(6)/120$ |
