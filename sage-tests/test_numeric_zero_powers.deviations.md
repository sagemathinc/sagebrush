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
| `psi(1.46163214496836)` | `-2.24107670135099e-15` | `-2.24107666959065e-15` |
| `bool(abs((-1)^(1/3+I)) == e^(-pi))` | `False` | `True` |
| `N(0^(1+pi*I))`, `N(0^pi)` | `0` (an Integer) | `0.000000000000000` (in RR) |
| `QQbar(0)^(-1/2)` | `0` | `ZeroDivisionError` |
| `0^(1+I) + 1` | `0 + 1` | `1` |
| `bool(0^(-pi) != 0)` | `True` | `TypeError` |
| `bool(abs((-1)^I)^I == -1)` | `False` | `True` |
| `bool(abs(I^(1+I))^(2*I) != -1)` | `True` | `False` |
| `N(abs(abs(I^I)^(1/2+I)))` | `-0.455938127765996*I` | `0.455938127765996` |

- **Continuations.** arccosh(1/2) = I pi/3, whose square is -pi^2/9; arccos(2) = I log(2+sqrt(3)); the principal log Gamma at -1/2 is log(2 sqrt(pi)) - I pi (its limit from the upper half plane). mpmath at 30 digits gives the three values.
- **(-1)^(-pi)** is e^(-I pi^2) = cos(pi^2) - I sin(pi^2), with sin(pi^2) = -0.43. Sage rewrites it as (-1)^pi, the conjugate, which is not equal to it. The same holds for `(-1)^(-sqrt(2))`.
- **(-1)^(1+I)** is -e^(-pi), which is real, and (-1)^(I/3) is e^(-pi/3), which is positive.
- **abs((-1)^(1/3+I))** is |e^(I pi/3)| e^(-pi) = e^(-pi).
- **N(0^(1+pi*I))** is an approximation, so it is an element of RR. The value is the same.
- **psi beside its zero.** At 200 bits both print -2.00472118948256965250..., and so does mpmath at 150 digits. For the double 1.46163214496836 mpmath gives -2.24107666959064633e-15.
- **QQbar(0)^(-1/2)** has no value: its square would be 1/0.
- **0^(1+I) + 1.** Sage evaluates the power to 0 but leaves the sum unsimplified. The value is the same.
- **0^(-pi) != 0.** The power is undefined, and Sage too raises TypeError for `0^(-pi) == 0`, `0^(-pi) != 1` and `0 != 0^(-pi)`.
- **abs((-1)^I)^I** is (e^(-pi))^I = e^(-I pi) = -1, and abs(I^(1+I))^(2 I) is (e^(-pi/2))^(2 I) = -1, for which Sage says True to both `== -1` and `!= -1`.
- **abs(abs(I^I)^(1/2+I))** is an absolute value: e^(-pi/4), real and positive.
- **U // (X^2/2 + 1)**, U the generator of Q(sqrt(2))[X] and X over QQ, is 0: the degree is smaller. Sage gives 1/2*U, as it first converts the divisor into the field, by its value at sqrt(2).
- **U // V** for the generators of Q(sqrt(2))[X] and Q(sqrt(8))[X] is 1; Sage raises TypeError, though it adds, multiplies and divides them.
