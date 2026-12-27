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
| `real(10^17*gamma(1+I) - 49801566811835607).n(150)` | `-2.72863088825378019080470370322...` | `-2.7286308882537801908047037032412349907107357` | 17 digits cancel, as above |
| `(10^250*(zeta(3) - zeta(3 + 10^-250))).n(120)`, `.n(100)` | `0`, `0` | `0.19812624288563685333068182150328580`, and 29 digits of it | Sage has these digits too when it works with 1500 bits |
| `gamma(zeta(3) - zeta(3 + 10^-30)).n(100)`, `gamma(-1 + 10^-400).n(100)`, `zeta(1 + 10^-400).n(100)` | `+infinity`, `NaN`, `TypeError` | `5.0472869491459726395120526837e30`, `-1e400`, `1e400` | Sage has these values too when it works with 300 and 1800 bits |
| `real(gamma(-1 + I*10^-25)).n()`, `int()` of it, `CC(gamma(-1 + I*10^-25))` | `6.262...e19`, `ValueError`, `6.262...e19 + 3.92...e14*I` | `-0.422784335098467`, `0`, `-0.422784335098467 + 1.00000000000000e25*I` | The real part is $\gamma - 1$ up to $10^{-50}$ |
| `(gamma(1/3)*gamma(2/3) - 2*pi/sqrt(3)).n(100)` | `-3.155...e-30` | `NotImplementedError` | It is 0, which no number of digits proves |
| `RIF(zeta(3))`, `RIF(real(gamma(1+I)))` | `1.202056903159594?`, `TypeError` | `1.202056903159595?`, `0.4980156681183561?` | Another interval about the same number; the part is real |
| `assume(a > -1, a < 0)`; `limit(a^x, x=-oo)`, with `+ 3`, with a minus sign; `assume(a > 0, a < 1)`; `limit((-a)^x, x=-oo)`; `assume(abs(a) > 1)`; `limit(a^x, x=oo)` | `Infinity` | `ValueError` | The power has no limit; its size grows |
| `assume(abs(a) > 1, a > 0)`; `limit(a^x, x=oo)` and the like | `ValueError` | `+Infinity`, `0`, `0` | `a` is more than 1 |
| `assume(a, 'real', abs(a) > 1)` or `assume(abs(a) > 1, a < 0)`; `limit(a^(-x), x=oo)`, `limit(a^x, x=-oo)` | `ValueError` | `0` | The size of the power goes to 0, whatever the sign of `a`. With `abs(a) > 1` alone it is `0` in both |
| `(sin(f, hold=True) + g)(2, 3)` for `f(x) = 0`, `g(y) = y^2`, and with `log(f, hold=True)` for `f(x) = 1` | `9` | `sin(0) + 9`, `log(1) + 9` | Sage ignores `hold=True` for a callable expression. The arguments are `(x, y)` in both, and `unhold()` keeps them |
| `erf(f)`, `arctan2(f, h)`, `polylog(2, f)`, `erf(f, hold=True)`, for callable expressions `f` and `h` | `TypeError` | a callable expression | As for `sin(f)`; also where the value is 0 |
| `zeta(1 + 1/10^25).n(60)`, `zeta(1 - 1/10^25).n(80)` | `TypeError` | `1.0000000000000000e25`, `-1.0000000000000000000000e25` | $\zeta(1+t)$ is $1/t+\gamma$ up to a multiple of $t$ |
| `solve(x*(exp(x) - 2)*sqrt(x - 1) == 0, x)` | `[x == 0, x == 1, x == log(2)]` | the equation | These aren't all solutions. `explicit_solutions=True` gives the three |
| `solve((x + 3)*(cos(x) - 1)*(exp(I*x) - 1) == 0, x)`, `solve(x*(exp(x) - 2)*(cos(x) - x) == 0, x, explicit_solutions=True)` | one solution of each factor | also `x == 2*pi*z` and `x == 2*I*pi*z + log(2)` for the integers `z` | All solutions of the factors that can be solved |
