# Where test_symbolic_followup_own.sage differs from Sage 10.10 on purpose

| Input | Sage 10.10 | Sagebrush | Why |
|---|---|---|---|
| `solve(abs(x-a)/sqrt(x-a) == 0, x)`, `solve(abs(x-a)/(x-a) == 0, x)`, `solve(abs(x)/sqrt(x) == 0, x, explicit_solutions=True)` | `x == a`, `x == a`, `x == 0` | `[]` | The left side has no value there |
| `sum(1/k^(1 - abs(x)^2), k, 1, oo)`, `sum(1/k^(-abs(x)^2), k, 1, oo)`, `sum(1/k^(1 - x*conjugate(x)), k, 1, oo)` | the sum, unevaluated | `ValueError`: it diverges | The exponent is real and at most 1 for every complex $x$ |
| `real(10^17*gamma(1+I) - 49801566811835604).n(150)` | `0.27136911174621980919529629677...` | `0.27136911174621980919529629675876500928926430` | 17 digits cancel; the value is 0.271369111746219809195296296758765009289264295... |
| `bool(real(gamma(1+I)) > 0)`, `bool(real(x+gamma(1+I)).subs(x=1) > 1)` and the like | `False` | `True` | The part is 0.498... |
| `ceil(imag(gamma(1+I)))` | the call | `0` | The part is -0.154... |
| `numerical_integral(x*real(gamma(1+I)), 0, 1)` | `TypeError` | `0.249...` | It is half the part |
| `real(gamma(1+I)*zeta(3))`, `imag(I*zeta(3))`, `real(gamma(1+I)^2)` | with `imag_part(zeta(3))`, and by the parts of the factors | `real_part(gamma(I + 1))*zeta(3)`, `zeta(3)`, `real_part(gamma(I + 1)^2)` | The same numbers; `zeta(3)` is real |
| `int(100*real(gamma(1+I)))`, `int(floor(100*real(gamma(1+I))))` | `ValueError` | `49`, `49` | They are these numbers |
| `(cos(1) - cos(1 + 10^-30)).n(100)`, `(zeta(3) - zeta(3 + 10^-50)).n(60)`, `(gamma(1/3) - gamma(1/3 + 10^-300)).n(100)` | `1.577...e-30`, `0`, `0` | `8.4147...e-31`, `1.98126...e-51`, `8.3905...e-300` | The terms cancel. The digits shown are those of the values worked out with 700 digits |
| `(gamma(1/3 + I) + I*zeta(3) - gamma(1/3 + I + 10^-60)).n(120)` | without a real part | with `-8.6013...e-61` | The same |
| `sin(10^30*zeta(3)).n(100)` | `0.7646...` | `0.40825614157075728677316589227` | The argument needs 100 bits more. `cos(1)^2 + sin(1)^2 - 1` is 0 in both |
| `(sqrt(x)*y).subs({1/2: y})` | `x*y^2` | `x^y*y` | The exponent 1/2 becomes `y`, as in `sqrt(x).subs({1/2: y})`, which is `x^y` in both |
| `sgn(real(exp(I*10^20*Ei(2))))` | `sgn(cos(...real_part(Ei(2)))*e^(...))` | `sgn(real_part(e^(100000000000000000000*I*Ei(2))))` | Undecided in both, printed in another form |
