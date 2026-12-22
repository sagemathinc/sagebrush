# test_numeric_zero_powers: recorded deviations from Sage 10.10

Every line of test_numeric_zero_powers.out is Sage 10.10's output. The file leaves out these inputs, where Sagebrush gives another answer:

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `N(arccosh(1/2)^2)` | `NaN + NaN*I` | `-1.09662271123215` |
| `N(arccos(2)+I*zeta(3))` | `NaN + 1.20205690315959*I` | `2.51901480008441*I` |
| `N(arccos(2)+log_gamma(-1/2))` | `NaN - 3.14159265358979*I` | `1.26551212348465 - 1.82463475666498*I` |
| `N((-1)^(-pi))` | `-0.902685361933071 - 0.430301217000092*I` | `-0.902685361933071 + 0.430301217000092*I` |
| `bool((-1)^(-pi) == (-1)^pi)` | `True` | `False` |
| `N((-1)^(1+I))` | `-0.0432139182637723 + 5.29217866803440e-18*I` | `-0.0432139182637723` |
| `bool((-1)^(I/3) < 0)` | `True` | `False` |
| `psi(1.46163214496836234126)` | `-2.0047222977234132416e-21` | `-2.0047211894825696525e-21` |
| `QQbar(0)^(-1/2)` | `0` | `ZeroDivisionError` |
| `0^(1+I) + 1` | `0 + 1` | `1` |

- **Continuations.** arccosh(1/2) = I pi/3, whose square is -pi^2/9; arccos(2) = I log(2+sqrt(3)); the principal log Gamma at -1/2 is log(2 sqrt(pi)) - I pi (its limit from the upper half plane). mpmath at 30 digits gives the three values.
- **(-1)^(-pi)** is e^(-I pi^2) = cos(pi^2) - I sin(pi^2), with sin(pi^2) = -0.43. Sage rewrites it as (-1)^pi, the conjugate, which is not equal to it. The same holds for `(-1)^(-sqrt(2))`.
- **(-1)^(1+I)** is -e^(-pi), which is real, and (-1)^(I/3) is e^(-pi/3), which is positive.
- **psi beside its zero.** At 200 bits both print -2.00472118948256965250..., and so does mpmath at 150 digits.
- **QQbar(0)^(-1/2)** has no value: its square would be 1/0.
- **0^(1+I) + 1.** Sage evaluates the power to 0 but leaves the sum unsimplified. The value is the same.
