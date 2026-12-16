# Sage deviations

The places where Sagebrush's Sage preparser and Sage mode knowingly differ from Sage (the reference is the Sage 10.10
oracle), each by a ruling, with the reason and the test that pins both texts.  Anything else that differs from Sage
is a bug.

## A literal after a comment inside an f-string field is preparsed

In an f-string's replacement field, Sage's preparser stops preparsing at a `#` comment and leaves the rest of the
field, on the next lines, as written.  A Sage literal there, such as `2r`, then reaches Python unchanged, and Python
rejects it: `2r` is a syntax error when the line runs.  Sagebrush preparses the rest of the field too, so the cell
runs.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `f'''{1.5 # := comment\n + 2r}'''` | `f'''{RealNumber('1.5') # := comment\n + 2r}'''` | `f'''{RealNumber('1.5') # := comment\n + 2}'''` |

Ruling: December 15, 2026 (Sage's text is invalid Python, so Sagebrush keeps the result that runs).  Pinned by
`test/sage-deviations.test.ts`, and the Sagebrush text by `test/sagepre-statements.test.ts`.

## Certified numerical approximations

On December 13, 2026, the ruling for `N()`, `n()` and `numerical_approx()` was to
certify the rounding of expressions within the supported set or raise. Rounding the operands first can
change the last bit of a product. A large power can amplify the error, and
subtraction of nearly equal numbers can erase most of the significant digits.
Sagebrush refines an enclosure of the symbolic expression until it can certify
the rounding at the requested precision.

| Input | Sage 10.10 | correctly rounded (reference) | Sagebrush |
| --- | --- | --- | --- |
| `N(pi^-700)` | `9.88755959459496e-349` | `9.88755959459469e-349` | `9.88755959459469e-349` |
| `N(sqrt(10^800)*e)` | `2.71828182845904e400` | `2.71828182845905e400` | `2.71828182845905e400` |
| `n(10^-400*pi)` | `3.14159265358979e-400` | `3.14159265358979e-400` | `3.14159265358979e-400` |
| `n(10^-400*pi).exact_rational() * 2^1380` | `8289796871771114` | `8289796871771115` | `8289796871771115` |
| `N(exp(pi*sqrt(163)) - 640320^3 - 744, digits=30)` | `-5.96855898038484156131744384766e-13` | `-7.49927402801814311120646143663e-13` | `-7.49927402801814311120646143663e-13` |

The reference is Sage 10.10's `RealField(p)(x.n(1200))` for the symbolic
expression `x`, with `p = 53` by default and `p = 103` for `digits=30`.
Repeating at 2400 bits gave the same rounded values. The scaled row shows
the one-bit difference hidden by the printed digits of `n(10^-400*pi)`.

Complex intermediates can leave a small residual where an identity gives
an exact zero. The powers below use `exp(I*pi) = -1`, and the trigonometric
rows use `sin(1)^2 + cos(1)^2 = 1`. Sagebrush proves each vanishing component
exactly and rounds the other from its enclosure. The last four rows retain
a genuine `10^-40` component. The reference for those rows uses the same
two working precisions as above, with the conjugate product reduced to 3.

| Input | Sage 10.10 | correctly rounded (reference) | Sagebrush |
| --- | --- | --- | --- |
| `N(exp(I*pi/5)^5, 100)` | `-1.0000000000000000000000000000 + 3.9443045261050590270586428264e-31*I` | `-1.0000000000000000000000000000` | `-1.0000000000000000000000000000` |
| `N(exp(I*pi/5)^5, 10)` | `-1.0 - 0.00098*I` | `-1.0` | `-1.0` |
| `N(exp(I*pi/3)^3 + 1, 53)` | `2.22044604925031e-16 + 1.11022302462516e-16*I` | `0.000000000000000` | `0.000000000000000` |
| `N(1 + I*(sin(1)^2+cos(1)^2-1), 53)` | `1.00000000000000 + 5.55111512312578e-17*I` | `1.00000000000000` | `1.00000000000000` |
| `N(1 + I*(sin(1)^2+cos(1)^2-1), 100)` | `1.0000000000000000000000000000 - 3.9443045261050590270586428264e-31*I` | `1.0000000000000000000000000000` | `1.0000000000000000000000000000` |
| `N(1 + I*(sin(1)^2+cos(1)^2-1), 10)` | `1.0 + 0.00049*I` | `1.0` | `1.0` |
| `N(I + (sin(1)^2+cos(1)^2-1), 53)` | `5.55111512312578e-17 + 1.00000000000000*I` | `1.00000000000000*I` | `1.00000000000000*I` |
| `N(I + (sin(1)^2+cos(1)^2-1), 100)` | `-3.9443045261050590270586428264e-31 + 1.0000000000000000000000000000*I` | `1.0000000000000000000000000000*I` | `1.0000000000000000000000000000*I` |
| `N(I + (sin(1)^2+cos(1)^2-1), 10)` | `0.00049 + 1.0*I` | `1.0*I` | `1.0*I` |
| `(exp(I*pi/7)-exp(-I*pi/7)+1/10^40).n()` | `0.867767478235116*I` | `1.00000000000000e-40 + 0.867767478235116*I` | `1.00000000000000e-40 + 0.867767478235116*I` |
| `(exp(I*pi/7)+exp(-I*pi/7)-I/10^40).numerical_approx()` | `1.80193773580484` | `1.80193773580484 - 1.00000000000000e-40*I` | `1.80193773580484 - 1.00000000000000e-40*I` |
| `N((sqrt(2)+I)*(sqrt(2)-I)-3+I/10^40)` | `4.44089209850063e-16 + 1.00000000000000e-40*I` | `1.00000000000000e-40*I` | `1.00000000000000e-40*I` |
| `N((sqrt(2)+I)*(sqrt(2)-I)-3+1/10^40)` | `4.44089209850063e-16` | `1.00000000000000e-40` | `1.00000000000000e-40` |

The `RR(...)` forms in [test_exp_field](../sage-tests/test_exp_field.deviations.md)
and [test_rr_range](../sage-tests/test_rr_range.deviations.md) reproduce Sage
10.10's evaluation path. [test/sage-certified-n.test.ts](../test/sage-certified-n.test.ts)
pins the original symbolic inputs against the high-precision reference.

### Cuts and cancellation

For a strictly negative real input with an exactly zero imaginary part,
the argument is π. A rectangle crossing the cut needs more precision.
Conjugation reflects the result rectangle, so it also works when the
first rectangle meets the cut. The reference below uses the two working
precisions above. The inverse compositions are exact identities. The
real parts at ±√2 use ±log(1+√2). For x > 1, arccos(x) uses
i log(x+√(x²−1)), consistent with π/2−arcsin(x).

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `N(log(-1+10^-40))` | `3.14159265358979*I` | `-1.00000000000000e-40 + 3.14159265358979*I` |
| `N(sqrt(-pi)+10^-40)` | `1.08531496757392e-16 + 1.77245385090552*I` | `1.00000000000000e-40 + 1.77245385090552*I` |
| `N(cosh(10^-10)-1,80)` | `4.9994796222704992669228e-21` | `5.0000000000000000000042e-21` |
| `N(arcsin(10^-10)-10^-10)` | `0.000000000000000` | `1.66666666666667e-31` |
| `N(cos(10^-40)-1+I*arcsin(1/3))` | `0.339836909454122*I` | `-5.00000000000000e-81 + 0.339836909454122*I` |
| `N(conjugate(log(-1-I*(exp(10^-40)-1))))` | `-3.14159265358979*I` | `5.00000000000000e-81 + 3.14159265358979*I` |
| `N(sqrt(1+I/10^60)-1)` | `5.00000000000000e-61*I` | `1.25000000000000e-121 + 5.00000000000000e-61*I` |
| `N(sinh(10^-10)-10^-10)` | `0.000000000000000` | `1.66666666666667e-31` |
| `N(tanh(10^-10)-10^-10)` | `0.000000000000000` | `-3.33333333333333e-31` |
| `N(arccos(10^-10)-pi/2)` | `-1.00000008274037e-10` | `-1.00000000000000e-10` |
| `N(conjugate(sqrt(-pi))+10^-40)` | `1.08531496757392e-16 - 1.77245385090552*I` | `1.00000000000000e-40 - 1.77245385090552*I` |
| `N(1+I*(sqrt(1+I/10^60)-1))` | `1.00000000000000` | `1.00000000000000 + 1.25000000000000e-121*I` |
| `N(sin(1)^2+cos(1)^2-1+I/10^40)` | `1.11022302462516e-16 + 1.00000000000000e-40*I` | `1.00000000000000e-40*I` |
| `N(conjugate(log(-1+I*(exp(10^-40)-1))))` | `-3.14159265358979*I` | `5.00000000000000e-81 - 3.14159265358979*I` |
| `N(log(-1+10^-40)+I*(-pi+10^-100))` | `1.00000000000000e-100*I` | `-1.00000000000000e-40 + 1.00000000000000e-100*I` |
| `N(conjugate(log(-1+10^-40)))` | `-3.14159265358979*I` | `-1.00000000000000e-40 - 3.14159265358979*I` |
| `N(arcsin(1-10^-40)-pi/2)` | `0.000000000000000` | `-1.41421356237310e-20` |
| `N(arccos(1-10^-40))` | `0.000000000000000` | `1.41421356237310e-20` |
| `tanh(arctanh(2)).n()` | `2.00000000000000 + 1.83697019872103e-16*I` | `2.00000000000000` |
| `cosh(arccosh(-2)).n()` | `-2.00000000000000 - 2.12115047744981e-16*I` | `-2.00000000000000` |
| `arctanh(sqrt(2)).n(100)` | `NaN` | `0.88137358701954302523260932498 + 1.5707963267948966192313216916*I` |
| `arccosh(-sqrt(2)).n(100)` | `NaN` | `-0.88137358701954302523260932498 + 3.1415926535897932384626433833*I` |
| `arccos(-2).n()` | `NaN` | `3.14159265358979 - 1.31695789692482*I` |
| `arccos(1+10^-40).n()` | `0.000000000000000` | `1.41421356237310e-20*I` |
| `arccos(2).n()` | `NaN` | `1.31695789692482*I` |

### Which expressions receive certified digits

For finite constant symbolic expressions, the certified set covers arithmetic,
powers, square roots, exponentials, logarithms, absolute value, conjugation,
real and imaginary parts, sine, cosine, tangent and their hyperbolic and
reciprocal functions. It includes real-input arcsine and arccosine, complex
arctangent, arcsinh, arccosh and arctanh, and positive-real gamma, log gamma
and digamma. The constants π, e and Euler's constant have enclosures.
An undecided enclosure within this set still requires refinement. If the
rounding cannot be certified, the call raises.

On the imaginary axis, arctan(iy) has real part sign(y)π/2 for |y| > 1,
and arcsinh(iy) uses i arcsin(y). Off the real axis, arccosh(z) uses
log(z + √(z+1)√(z−1)). Exactly on the negative real ray below −1,
arccosh(x) uses −arccosh(−x) + iπ. For real |x| > 1, arctanh(x) has
imaginary part sign(x)π/2. A rectangle crossing a cut must refine before
choosing a side.

If a symbolic function anywhere in the expression lacks an enclosure,
`N()`, `n()` and `numerical_approx()` use the original evaluator for the
whole expression at the requested precision. Those digits are uncertified.
For example, `N(erf(1) + I)` and `N(arccosh(2) + erf(1))` retain the
original double evaluation. The same rule applies to zeta, Ei, Lambert W,
complex gamma and complex arcsine. The [special function tests](../sage-tests/test_special.sage)
exercise the original symbolic calls.
