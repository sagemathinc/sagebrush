# test_algebraic_function_arguments: deviations from Sage 10.10

Every line of `test_algebraic_function_arguments.out` is Sage 10.10's output of the file. The rows below are not in it. Sage's
values were run on Sage 10.10; `test/algebraic-function-arguments.test.ts` pins Sagebrush's. `r` is `AA(3).sqrt()`, `s` is
`QQbar(2).sqrt()` and `w` is $\frac{\sqrt3}{2}i$ in `QQbar`.

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `arctanh(-w) == -arctanh(w)`, as a `bool` | `False` | `True` |
| `arccos(-w) == pi - arccos(w)`, as a `bool` | `False` | `True` |
| `arccosh(-r)` | `I*pi - arccosh(1.732050807568878?)` | `arccosh(-1.732050807568878?)` |
| `max_symbolic(1, s)` | `1.414213562373095?` in the algebraic field | the same number in the symbolic ring |
| `arctan2(s, 2)` | `arctan(0.7071067811865475?)` | `arctan2(1.414213562373095?, 2)` |
| `sgn(-r)` | `-1`, a Python `int` | `-1`, an `Integer` |

The first two are identities. For $|t|<1$, $\operatorname{arctanh}(it)=i\arctan t$, and $\arctan$ is odd. For every $z$ off the
branch cuts, $\arcsin$ is odd and $\arccos z=\frac\pi2-\arcsin z$, so $\arccos(-z)=\pi-\arccos z$.

The other four are the same values written or typed differently. `arccosh(-2)` also stays as it is in Sagebrush; its `n()` follows
Sage's branch, $i\pi-\operatorname{arccosh}2$ (`design/sage-deviations.md`).

## Known gaps

The order of some values is wrong, as it is for `sqrt(2)` (#25114): with `a = AA(2).sqrt()`, `gamma(a) < gamma(-a)` and `arccsc(a) > 0`
are `False` and Sage has `True`.

`.n()` of `arccot`, `arcsec` and `arccsc` of an irrational algebraic number is `NotImplementedError`, also for `SR` of that number;
Sage gives the value. The real part of `log(w - 1/2).n()` is exactly 0, which Sagebrush can't certify, so that is
`NotImplementedError` too; Sage prints `-1.11022302462516e-16 + 2.09439510239320*I`.
