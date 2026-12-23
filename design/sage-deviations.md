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

## `solver='GLPK'` never overspends a budget

GLPK accepts an integer variable that is within `10^-5` of an integer in its relaxation, and doesn't check the
constraints again after rounding.  So its answer can break a constraint, and which one it breaks depends on the path
of its simplex method.  Sagebrush accepts a rounded solution only if every constraint holds up to the roundoff of
floats, and otherwise searches on, so the value is the true optimum.

| Input (binary `x`, `y`; maximize `3*x + y`) | Sage 10.10 | Sagebrush |
|---|---|---|
| `20.0001*x + 15*y <= 35` | `4.0`, spending 35.0001 | `3.0`, spending 20.0001 |
| `1000.005*x + 500*y <= 1000` | `3.0`, spending 1000.005 | `1.0`, spending 500 |
| `0.01000009*x + 0.005*y <= 0.01` | `3.0`, spending 0.01000009 | `1.0`, spending 0.005 |
| `1000.01*x + 750*y <= 1000`, with `p.set_max(y, 0)` | `3.0`, spending 1000.01 | `0.0`, spending 0 |
| `x + z <= 1 - 1/10^5` with a real `z >= 0`; maximize `x` | `1.0` | `0.0` |

The first row's budget has four possible selections, which cost 0, 15, 20.0001 and 35.0001, so 3 is the best within 35.
The other rows are checked in the same way.

Ruling: December 22, 2026 (where the reference is provably wrong, Sagebrush keeps the right answer).  Pinned by
`test/sage-deviations.test.ts`.

## Symbolic equalities of logarithms

Sagebrush proves zero for constant linear forms in principal logarithms
using Baker's theorem. Sage 10.10 sometimes returns `False` for both
`x.is_zero()` and `bool(x == 0)` on these zeros. The symbolic equation
itself stays an equation. The tests pin the following differences.

* For positive algebraic `a,b`, `log(a*b)-log(a)-log(b)` vanishes. This
  includes `a=2,b=3`, larger coprime factors, and multiplication by
  algebraic coefficients, whether distributed or factored. The quadratic
  examples use the inverse pair `(1+sqrt(5))/2,(sqrt(5)-1)/2` and the
  square `(1+sqrt(2))^2=3+2*sqrt(2)`. For the positive cube root `u` of
  2, `(1+u)*(1-u+u^2)=3`.
* For positive `a`, `log(a^n)=n*log(a)` for integral `n`, including
  `a=2,n=1024`. Sage 10.10 raised a floating-point overflow (TypeError)
  for the zero test at `n=4096` and for the nonzero
  `log(2^1024+1)-log(2^1024)`. The latter is positive by monotonicity.
* At `z=-1+I/10^310`, the argument is strictly between pi/2 and pi.
  Hence `log(z^2)-2*log(z)+2*I*pi` is zero. Conjugating the input
  reverses the correction. Exactly on the negative axis the principal
  argument is +pi.

A seeded differential check (seed 1215) used 100 forms each over the
rationals and quadratic and cubic fields. The dependent inputs used
`a=p/q,b=r` with distinct primes or `a=p+u,b=q+u` with distinct positive
integers and `u` a positive square or cube root of a prime. The product
was expanded before taking its log. All 150 differences were instances
of the first identity with a nonzero algebraic coefficient. Both systems
returned `False` on the other 150 inputs, including independent sums
and perturbations by a nonzero multiple of a positive real logarithm.

The implementation uses the algebraic constants representable in the
symbolic ring. It does not add a way to embed arbitrary QQbar objects
in that ring. The reduced form depends on the power basis chosen for
the coefficients. Its zero criterion is independent of this choice.
Expressions outside the recognized syntax or beyond the available
number-field memory budget retain the prior symbolic behavior.

Only a proved zero replaces the ordinary result of either simplifier.
For the positive product `6 = 2*3`, both give the same deviation.

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `(log(6)-log(2)-log(3)).simplify()` | `log(6) - log(3) - log(2)` | `0` |
| `(log(6)-log(2)-log(3)).simplify_full()` | `log(6) - log(3) - log(2)` | `0` |

### Ruling of December 15, 2026

“Prove, diverge, document.” A Baker certificate may change a Sage
`False` to `True`. A Sage `True` must stay `True`. Outside the fragment
or beyond the memory guard's budget, keep the existing symbolic answer.

Both answer columns apply to `e.is_zero()` and `bool(e == 0)` for the
input `e`. The first 156 rows are all differences in the 324 inputs
from seed 1215, including 24 edge cases. The last two rows show
unchanged answers without a certificate.

| Input | Sage 10.10 | Sagebrush | why |
| --- | --- | --- | --- |
| `sqrt(3)*log(35/11)-sqrt(3)*log(7/11)-sqrt(3)*log(5)` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `(2-I)*(log(6/5)-log(2/5)-log(3))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `sqrt(3)*log(221/2)-sqrt(3)*log(17/2)-sqrt(3)*log(13)` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `3/7*(log(22/3)-log(2/3)-log(11))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `3/7*log(221/3)-3/7*log(13/3)-3/7*log(17)` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `3/7*(log(34/13)-log(17/13)-log(2))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `sqrt(3)*log(91/3)-sqrt(3)*log(7/3)-sqrt(3)*log(13)` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `sqrt(2)*(log(26/3)-log(13/3)-log(2))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `3/7*log(247/3)-3/7*log(13/3)-3/7*log(19)` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `sqrt(3)*(log(34/3)-log(2/3)-log(17))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `sqrt(3)*log(65/19)-sqrt(3)*log(5/19)-sqrt(3)*log(13)` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `I*(log(6/13)-log(2/13)-log(3))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `(1+sqrt(5))*log(57/13)-(1+sqrt(5))*log(3/13)-(1+sqrt(5))*log(19)` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `sqrt(3)*(log(143/5)-log(11/5)-log(13))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `(1+sqrt(5))*log(10/3)-(1+sqrt(5))*log(2/3)-(1+sqrt(5))*log(5)` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `(2-I)*(log(133/3)-log(19/3)-log(7))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `sqrt(3)*log(15/2)-sqrt(3)*log(5/2)-sqrt(3)*log(3)` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `(1+sqrt(5))*(log(15/17)-log(3/17)-log(5))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `I*log(57/5)-I*log(19/5)-I*log(3)` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `sqrt(2)*(log(51/11)-log(3/11)-log(17))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `(1+sqrt(5))*log(51/5)-(1+sqrt(5))*log(3/5)-(1+sqrt(5))*log(17)` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `I*(log(77/3)-log(7/3)-log(11))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `sqrt(3)*log(65/3)-sqrt(3)*log(13/3)-sqrt(3)*log(5)` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `(1+sqrt(5))*(log(51/13)-log(3/13)-log(17))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `sqrt(2)*log(247/2)-sqrt(2)*log(13/2)-sqrt(2)*log(19)` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `I*(log(221/11)-log(13/11)-log(17))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `(1+sqrt(5))*log(21/5)-(1+sqrt(5))*log(3/5)-(1+sqrt(5))*log(7)` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `(2-I)*(log(10/17)-log(5/17)-log(2))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `(2-I)*log(21/17)-(2-I)*log(7/17)-(2-I)*log(3)` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `sqrt(2)*(log(14/5)-log(2/5)-log(7))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `sqrt(3)*log(133/3)-sqrt(3)*log(19/3)-sqrt(3)*log(7)` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `3/7*(log(187/2)-log(11/2)-log(17))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `3/7*log(77/3)-3/7*log(11/3)-3/7*log(7)` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `I*(log(15/17)-log(3/17)-log(5))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `3/7*log(247/5)-3/7*log(13/5)-3/7*log(19)` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `I*(log(6/5)-log(3/5)-log(2))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `(1+sqrt(5))*log(95/2)-(1+sqrt(5))*log(5/2)-(1+sqrt(5))*log(19)` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `sqrt(2)*(log(21/13)-log(7/13)-log(3))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `sqrt(2)*log(85/2)-sqrt(2)*log(17/2)-sqrt(2)*log(5)` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `sqrt(3)*(log(34/19)-log(2/19)-log(17))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `(2-I)*log(55/13)-(2-I)*log(11/13)-(2-I)*log(5)` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `sqrt(2)*(log(22/13)-log(11/13)-log(2))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `sqrt(2)*log(6/11)-sqrt(2)*log(3/11)-sqrt(2)*log(2)` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `3/7*(log(6/11)-log(2/11)-log(3))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `I*log(133/11)-I*log(7/11)-I*log(19)` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `(1+sqrt(5))*(log(51/2)-log(3/2)-log(17))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `3/7*log(21/19)-3/7*log(7/19)-3/7*log(3)` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `sqrt(3)*(log(247/2)-log(19/2)-log(13))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `sqrt(2)*log(91/17)-sqrt(2)*log(7/17)-sqrt(2)*log(13)` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `(1+sqrt(5))*(log(119/11)-log(7/11)-log(17))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `sqrt(2)*log((42+13*3^(1/2)+(3^(1/2))^2))-sqrt(2)*log((7+3^(1/2)))-sqrt(2)*log((6+3^(1/2)))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `sqrt(2)*(log((18+11*2^(1/2)+(2^(1/2))^2))-log((9+2^(1/2)))-log((2+2^(1/2))))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `sqrt(3)*log((42+13*5^(1/2)+(5^(1/2))^2))-sqrt(3)*log((7+5^(1/2)))-sqrt(3)*log((6+5^(1/2)))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `(2-I)*(log((40+14*2^(1/2)+(2^(1/2))^2))-log((10+2^(1/2)))-log((4+2^(1/2))))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `(2-I)*log((50+15*7^(1/2)+(7^(1/2))^2))-(2-I)*log((10+7^(1/2)))-(2-I)*log((5+7^(1/2)))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `sqrt(2)*(log((24+11*5^(1/2)+(5^(1/2))^2))-log((8+5^(1/2)))-log((3+5^(1/2))))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `I*log((35+12*3^(1/2)+(3^(1/2))^2))-I*log((5+3^(1/2)))-I*log((7+3^(1/2)))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `(1+sqrt(5))*(log((110+21*3^(1/2)+(3^(1/2))^2))-log((10+3^(1/2)))-log((11+3^(1/2))))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `(1+sqrt(5))*log((99+20*5^(1/2)+(5^(1/2))^2))-(1+sqrt(5))*log((9+5^(1/2)))-(1+sqrt(5))*log((11+5^(1/2)))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `sqrt(2)*(log((24+10*2^(1/2)+(2^(1/2))^2))-log((6+2^(1/2)))-log((4+2^(1/2))))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `(1+sqrt(5))*log((110+21*5^(1/2)+(5^(1/2))^2))-(1+sqrt(5))*log((10+5^(1/2)))-(1+sqrt(5))*log((11+5^(1/2)))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `(2-I)*(log((40+13*5^(1/2)+(5^(1/2))^2))-log((5+5^(1/2)))-log((8+5^(1/2))))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `sqrt(3)*log((18+9*2^(1/2)+(2^(1/2))^2))-sqrt(3)*log((6+2^(1/2)))-sqrt(3)*log((3+2^(1/2)))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `sqrt(2)*(log((54+15*3^(1/2)+(3^(1/2))^2))-log((9+3^(1/2)))-log((6+3^(1/2))))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `I*log((28+11*2^(1/2)+(2^(1/2))^2))-I*log((4+2^(1/2)))-I*log((7+2^(1/2)))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `(2-I)*(log((20+9*5^(1/2)+(5^(1/2))^2))-log((5+5^(1/2)))-log((4+5^(1/2))))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `I*log((18+11*3^(1/2)+(3^(1/2))^2))-I*log((9+3^(1/2)))-I*log((2+3^(1/2)))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `I*(log((16+10*7^(1/2)+(7^(1/2))^2))-log((2+7^(1/2)))-log((8+7^(1/2))))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `sqrt(2)*log((56+15*3^(1/2)+(3^(1/2))^2))-sqrt(2)*log((8+3^(1/2)))-sqrt(2)*log((7+3^(1/2)))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `sqrt(3)*(log((32+12*7^(1/2)+(7^(1/2))^2))-log((4+7^(1/2)))-log((8+7^(1/2))))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `(1+sqrt(5))*log((35+12*7^(1/2)+(7^(1/2))^2))-(1+sqrt(5))*log((5+7^(1/2)))-(1+sqrt(5))*log((7+7^(1/2)))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `I*(log((33+14*2^(1/2)+(2^(1/2))^2))-log((11+2^(1/2)))-log((3+2^(1/2))))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `3/7*log((88+19*5^(1/2)+(5^(1/2))^2))-3/7*log((11+5^(1/2)))-3/7*log((8+5^(1/2)))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `(1+sqrt(5))*(log((21+10*3^(1/2)+(3^(1/2))^2))-log((7+3^(1/2)))-log((3+3^(1/2))))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `(1+sqrt(5))*log((90+19*2^(1/2)+(2^(1/2))^2))-(1+sqrt(5))*log((10+2^(1/2)))-(1+sqrt(5))*log((9+2^(1/2)))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `(1+sqrt(5))*(log((14+9*5^(1/2)+(5^(1/2))^2))-log((2+5^(1/2)))-log((7+5^(1/2))))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `(1+sqrt(5))*log((16+10*3^(1/2)+(3^(1/2))^2))-(1+sqrt(5))*log((8+3^(1/2)))-(1+sqrt(5))*log((2+3^(1/2)))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `(1+sqrt(5))*(log((18+9*7^(1/2)+(7^(1/2))^2))-log((3+7^(1/2)))-log((6+7^(1/2))))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `3/7*log((15+8*7^(1/2)+(7^(1/2))^2))-3/7*log((3+7^(1/2)))-3/7*log((5+7^(1/2)))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `(1+sqrt(5))*(log((12+7*3^(1/2)+(3^(1/2))^2))-log((3+3^(1/2)))-log((4+3^(1/2))))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `(1+sqrt(5))*log((63+16*5^(1/2)+(5^(1/2))^2))-(1+sqrt(5))*log((9+5^(1/2)))-(1+sqrt(5))*log((7+5^(1/2)))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `(1+sqrt(5))*(log((88+19*2^(1/2)+(2^(1/2))^2))-log((8+2^(1/2)))-log((11+2^(1/2))))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `I*log((12+7*3^(1/2)+(3^(1/2))^2))-I*log((4+3^(1/2)))-I*log((3+3^(1/2)))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `sqrt(2)*(log((54+15*2^(1/2)+(2^(1/2))^2))-log((6+2^(1/2)))-log((9+2^(1/2))))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `I*log((56+15*5^(1/2)+(5^(1/2))^2))-I*log((8+5^(1/2)))-I*log((7+5^(1/2)))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `I*(log((16+10*3^(1/2)+(3^(1/2))^2))-log((8+3^(1/2)))-log((2+3^(1/2))))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `sqrt(2)*log((99+20*3^(1/2)+(3^(1/2))^2))-sqrt(2)*log((11+3^(1/2)))-sqrt(2)*log((9+3^(1/2)))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `sqrt(3)*(log((24+10*3^(1/2)+(3^(1/2))^2))-log((4+3^(1/2)))-log((6+3^(1/2))))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `3/7*log((50+15*2^(1/2)+(2^(1/2))^2))-3/7*log((10+2^(1/2)))-3/7*log((5+2^(1/2)))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `sqrt(3)*(log((60+16*3^(1/2)+(3^(1/2))^2))-log((6+3^(1/2)))-log((10+3^(1/2))))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `3/7*log((12+7*3^(1/2)+(3^(1/2))^2))-3/7*log((3+3^(1/2)))-3/7*log((4+3^(1/2)))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `3/7*(log((27+12*2^(1/2)+(2^(1/2))^2))-log((9+2^(1/2)))-log((3+2^(1/2))))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `(1+sqrt(5))*log((28+11*3^(1/2)+(3^(1/2))^2))-(1+sqrt(5))*log((7+3^(1/2)))-(1+sqrt(5))*log((4+3^(1/2)))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `3/7*(log((30+11*3^(1/2)+(3^(1/2))^2))-log((6+3^(1/2)))-log((5+3^(1/2))))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `(2-I)*log((63+16*5^(1/2)+(5^(1/2))^2))-(2-I)*log((7+5^(1/2)))-(2-I)*log((9+5^(1/2)))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `I*(log((66+17*7^(1/2)+(7^(1/2))^2))-log((11+7^(1/2)))-log((6+7^(1/2))))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `(1+sqrt(5))*log((45+14*5^(1/2)+(5^(1/2))^2))-(1+sqrt(5))*log((5+5^(1/2)))-(1+sqrt(5))*log((9+5^(1/2)))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `I*(log((35+12*2^(1/2)+(2^(1/2))^2))-log((7+2^(1/2)))-log((5+2^(1/2))))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `(2-I)*log((21+10*3^(1/2)+(3^(1/2))^2))-(2-I)*log((7+3^(1/2)))-(2-I)*log((3+3^(1/2)))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `I*(log((42+13*3^(1/2)+(3^(1/2))^2))-log((7+3^(1/2)))-log((6+3^(1/2))))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `(1+sqrt(5))*log((56+15*3^(1/3)+(3^(1/3))^2))-(1+sqrt(5))*log((8+3^(1/3)))-(1+sqrt(5))*log((7+3^(1/3)))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `sqrt(2)*(log((24+11*5^(1/3)+(5^(1/3))^2))-log((3+5^(1/3)))-log((8+5^(1/3))))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `(2-I)*log((20+9*3^(1/3)+(3^(1/3))^2))-(2-I)*log((4+3^(1/3)))-(2-I)*log((5+3^(1/3)))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `I*(log((40+14*3^(1/3)+(3^(1/3))^2))-log((4+3^(1/3)))-log((10+3^(1/3))))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `sqrt(3)*log((20+12*2^(1/3)+(2^(1/3))^2))-sqrt(3)*log((2+2^(1/3)))-sqrt(3)*log((10+2^(1/3)))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `(2-I)*(log((60+16*3^(1/3)+(3^(1/3))^2))-log((10+3^(1/3)))-log((6+3^(1/3))))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `I*log((54+15*2^(1/3)+(2^(1/3))^2))-I*log((9+2^(1/3)))-I*log((6+2^(1/3)))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `sqrt(2)*(log((24+10*2^(1/3)+(2^(1/3))^2))-log((4+2^(1/3)))-log((6+2^(1/3))))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `sqrt(2)*log((45+14*3^(1/3)+(3^(1/3))^2))-sqrt(2)*log((9+3^(1/3)))-sqrt(2)*log((5+3^(1/3)))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `sqrt(2)*(log((22+13*7^(1/3)+(7^(1/3))^2))-log((11+7^(1/3)))-log((2+7^(1/3))))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `sqrt(2)*log((40+14*3^(1/3)+(3^(1/3))^2))-sqrt(2)*log((4+3^(1/3)))-sqrt(2)*log((10+3^(1/3)))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `(1+sqrt(5))*(log((32+12*5^(1/3)+(5^(1/3))^2))-log((4+5^(1/3)))-log((8+5^(1/3))))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `(2-I)*log((33+14*5^(1/3)+(5^(1/3))^2))-(2-I)*log((11+5^(1/3)))-(2-I)*log((3+5^(1/3)))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `sqrt(2)*(log((54+15*3^(1/3)+(3^(1/3))^2))-log((9+3^(1/3)))-log((6+3^(1/3))))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `(2-I)*log((14+9*3^(1/3)+(3^(1/3))^2))-(2-I)*log((7+3^(1/3)))-(2-I)*log((2+3^(1/3)))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `sqrt(3)*(log((66+17*2^(1/3)+(2^(1/3))^2))-log((11+2^(1/3)))-log((6+2^(1/3))))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `(1+sqrt(5))*log((14+9*5^(1/3)+(5^(1/3))^2))-(1+sqrt(5))*log((7+5^(1/3)))-(1+sqrt(5))*log((2+5^(1/3)))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `3/7*(log((56+15*5^(1/3)+(5^(1/3))^2))-log((8+5^(1/3)))-log((7+5^(1/3))))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `sqrt(2)*log((30+13*2^(1/3)+(2^(1/3))^2))-sqrt(2)*log((3+2^(1/3)))-sqrt(2)*log((10+2^(1/3)))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `sqrt(2)*(log((40+13*3^(1/3)+(3^(1/3))^2))-log((8+3^(1/3)))-log((5+3^(1/3))))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `(1+sqrt(5))*log((12+8*7^(1/3)+(7^(1/3))^2))-(1+sqrt(5))*log((2+7^(1/3)))-(1+sqrt(5))*log((6+7^(1/3)))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `sqrt(2)*(log((77+18*5^(1/3)+(5^(1/3))^2))-log((7+5^(1/3)))-log((11+5^(1/3))))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `sqrt(2)*log((45+14*5^(1/3)+(5^(1/3))^2))-sqrt(2)*log((5+5^(1/3)))-sqrt(2)*log((9+5^(1/3)))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `(1+sqrt(5))*(log((55+16*7^(1/3)+(7^(1/3))^2))-log((5+7^(1/3)))-log((11+7^(1/3))))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `I*log((36+13*3^(1/3)+(3^(1/3))^2))-I*log((9+3^(1/3)))-I*log((4+3^(1/3)))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `sqrt(2)*(log((10+7*7^(1/3)+(7^(1/3))^2))-log((5+7^(1/3)))-log((2+7^(1/3))))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `sqrt(3)*log((18+11*5^(1/3)+(5^(1/3))^2))-sqrt(3)*log((2+5^(1/3)))-sqrt(3)*log((9+5^(1/3)))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `sqrt(3)*(log((27+12*5^(1/3)+(5^(1/3))^2))-log((9+5^(1/3)))-log((3+5^(1/3))))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `sqrt(2)*log((18+9*5^(1/3)+(5^(1/3))^2))-sqrt(2)*log((3+5^(1/3)))-sqrt(2)*log((6+5^(1/3)))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `(1+sqrt(5))*(log((56+15*2^(1/3)+(2^(1/3))^2))-log((7+2^(1/3)))-log((8+2^(1/3))))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `I*log((55+16*7^(1/3)+(7^(1/3))^2))-I*log((11+7^(1/3)))-I*log((5+7^(1/3)))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `sqrt(2)*(log((60+16*7^(1/3)+(7^(1/3))^2))-log((10+7^(1/3)))-log((6+7^(1/3))))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `3/7*log((22+13*2^(1/3)+(2^(1/3))^2))-3/7*log((11+2^(1/3)))-3/7*log((2+2^(1/3)))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `sqrt(3)*(log((18+9*2^(1/3)+(2^(1/3))^2))-log((3+2^(1/3)))-log((6+2^(1/3))))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `sqrt(3)*log((33+14*7^(1/3)+(7^(1/3))^2))-sqrt(3)*log((11+7^(1/3)))-sqrt(3)*log((3+7^(1/3)))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `(1+sqrt(5))*(log((24+10*3^(1/3)+(3^(1/3))^2))-log((6+3^(1/3)))-log((4+3^(1/3))))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `(2-I)*log((48+14*5^(1/3)+(5^(1/3))^2))-(2-I)*log((6+5^(1/3)))-(2-I)*log((8+5^(1/3)))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `(1+sqrt(5))*(log((14+9*7^(1/3)+(7^(1/3))^2))-log((2+7^(1/3)))-log((7+7^(1/3))))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `sqrt(2)*log((54+15*5^(1/3)+(5^(1/3))^2))-sqrt(2)*log((6+5^(1/3)))-sqrt(2)*log((9+5^(1/3)))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `3/7*(log((77+18*2^(1/3)+(2^(1/3))^2))-log((11+2^(1/3)))-log((7+2^(1/3))))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `(1+sqrt(5))*log((77+18*2^(1/3)+(2^(1/3))^2))-(1+sqrt(5))*log((7+2^(1/3)))-(1+sqrt(5))*log((11+2^(1/3)))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `(1+sqrt(5))*(log((20+9*7^(1/3)+(7^(1/3))^2))-log((5+7^(1/3)))-log((4+7^(1/3))))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `(2-I)*log((32+12*2^(1/3)+(2^(1/3))^2))-(2-I)*log((4+2^(1/3)))-(2-I)*log((8+2^(1/3)))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `(1+sqrt(5))*(log((30+11*5^(1/3)+(5^(1/3))^2))-log((6+5^(1/3)))-log((5+5^(1/3))))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `3/7*log((99+20*7^(1/3)+(7^(1/3))^2))-3/7*log((9+7^(1/3)))-3/7*log((11+7^(1/3)))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `(1+sqrt(5))*(log((60+16*5^(1/3)+(5^(1/3))^2))-log((10+5^(1/3)))-log((6+5^(1/3))))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `(2-I)*log((40+14*2^(1/3)+(2^(1/3))^2))-(2-I)*log((10+2^(1/3)))-(2-I)*log((4+2^(1/3)))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `(2-I)*(log((30+13*5^(1/3)+(5^(1/3))^2))-log((3+5^(1/3)))-log((10+5^(1/3))))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `sqrt(3)*log((48+14*2^(1/3)+(2^(1/3))^2))-sqrt(3)*log((8+2^(1/3)))-sqrt(3)*log((6+2^(1/3)))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `3/7*(log((56+15*5^(1/3)+(5^(1/3))^2))-log((7+5^(1/3)))-log((8+5^(1/3))))` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `log(6)-log(2)-log(3)` | False | True | `log(a*b) = log(a)+log(b)` for positive `a,b` |
| `log((1+sqrt(5))/2)+log((sqrt(5)-1)/2)` | False | True | Positive reciprocals have opposite logs |
| `log(3+2*sqrt(2))-2*log(1+sqrt(2))` | False | True | The first argument is the square of the second, both positive |
| `log(2^1024)-1024*log(2)` | False | True | Positive integral power of 2 |
| `log((-1+I/10^310)^2)-2*log(-1+I/10^310)+2*I*pi` | False | True | Squaring crosses the cut above, subtracting `2*I*pi` |
| `log((-1-I/10^310)^2)-2*log(-1-I/10^310)-2*I*pi` | False | True | Squaring crosses the cut below, adding `2*I*pi` |
| `log(2)*log(3)` | False | False | Nonlinear product of logs |
| `log(1+sqrt(2))-10^100*log(1+sqrt(3))` | False | False | Power exceeds the memory budget |

## Modular forms: iterators, Miller bases of cusp forms, eta relations

Three answers of Sage 10.10 are wrong or missing, and Sagebrush gives the provable one (December 22, 2026).

| Input | Sage 10.10 | Sagebrush | Check |
| --- | --- | --- | --- |
| `CuspForms(11,2).0.coefficients(iter([1,2,3]))` | `[]` | `[1, -2, -1]` | The value for the list `[1,2,3]`, in both systems |
| `victor_miller_basis(0, 4, cusp_only=True)` | `[1 + O(q^4)]` | `[]` | A nonzero constant is not a cusp form |
| `victor_miller_basis(24, 2, cusp_only=True)` | `[0, q + O(q^2), O(q^2)]` | `[q + O(q^2), O(q^2)]` | `dim S_24(1) = 2`; both rows are those at precision 5, truncated |
| `eta_poly_relations([h, h], 2)`, `h = EtaProduct(4, {2:-24, 4:24})` | `TypeError` | `[x1 - x2]` | Both functions are `h` |
| `eta_poly_relations([u, v], 3)`, `u = EtaProduct(8, {2:24, 4:-24})`, `v = EtaProduct(8, {1:8, 4:-8})` | `TypeError` | `[x2^2 - x1 + 16*x2]` | `v^2 - u + 16*v` has at most 8 poles and vanishes past `q^300` |

Iterators: the same holds for `Newform.coefficients`.
Miller bases: below the dimension, and in weight 0, Sage keeps the row of the constant.
Eta relations: Sage fails for these pairs of eta quotients, among others. A polynomial in two eta quotients that vanishes at
infinity to an order above the degree of its pole divisor is 0, which proves each relation.

Pinned by `sage-tests/test_modforms_corrected.sage` and `engine/py/test_modular_forms.py`.

## The generator of a newform's eigenvalue field

When `a_2` generates the field of a newform, it is the generator, as in Sage. Otherwise the generator of Sage 10.10 changes
from run to run: fresh processes gave `2 - 2*a_3`, `2 + 2*a_3`, `2 + a_3` and `2 - a_3` at level 34 and weight 4. Sagebrush
always makes the same choice. It takes the first that generates the field of: the eigenvalues `a_p` for the first six primes `p`
not dividing the level; the integer combination of Hecke operators that splits off the orbit, which always generates.
Exact linear algebra proves the degree. So the defining polynomial and the printed coefficients can differ from Sage's,
by an isomorphism of the field.

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `Newforms(98, names='a')[1].coefficients(5)` | varies; `[1, 1, -1/2*a1 + 1/2, 1, a1 - 1]` in one run | `[1, 1, a1, 1, -2*a1]` |

`engine/py/test_modular_forms.py` compares what does not depend on the generator: minimal polynomials, traces, norms and
the traces of products of coefficients.

## Dimensions of p-new spaces of cusp forms

`Gamma0(N).dimension_new_cusp_forms(k, p)` in Sage 10.10 computes `dim S_k(N) - 2 dim S_k^new(N/p)`. That misses the old
forms of level `N/p`, and the overlap of the two lifts when `p^2 | N`. Sagebrush gives the dimension of the p-new subspace:
the sum over `M | N` with `p` not dividing `N/M` of `sigma_0(N/M) dim S_k^new(M)` (Atkin and Lehner's decomposition).

| Input | Sage 10.10 | Sagebrush | Check |
| --- | --- | --- | --- |
| `Gamma0(44).dimension_new_cusp_forms(2, 2)` | `4` | `1` | `CuspForms(44).new_subspace(2)` has dimension 1 in Sage 10.10; `dim S_2(44) = 4`, and level 11 lifts to 3 dimensions |
| `Gamma0(66).dimension_new_cusp_forms(2, 2)` | `7` | `3` | `dim S_2(66) = 9`; levels 11 and 33 lift to 4 and 2 dimensions |
| `Gamma0(44).dimension_new_cusp_forms(2, 3)` | `1` | `ValueError` | 3 does not divide the level |

Pinned by `engine/py/test_modular_forms.py`.

## Modular symbols: boundary rank and zero cuspidal spaces

The owner's rule is to be better than Sage where the right value can be proved. These two differences follow it. Each test row prints its own check (`sage-tests/test_modsym_certified.deviations.md`).

| Input | Sage 10.10 | Sagebrush | Proof |
|---|---|---|---|
| `ModularSymbols(33).boundary_space().rank()` in a fresh space | `0` | `4` | Weight 2, sign 0: one boundary symbol per cusp, and Gamma0(33) has 4 cusps. Sage 10.10 counts only the cusps that an earlier cuspidal computation found, and also reports 4 after one. |
| `ModularSymbols(1).boundary_space().rank()` (weight 2, sign 0 or 1) | `0` | `1` | Gamma0(1) has one cusp, and in weight 2 its boundary symbol is fixed by the star involution. The modular symbols are zero, but the boundary space is not. |
| `ModularSymbols(10).cuspidal_submodule().q_expansion_basis(8)` | TypeError | `[]` | S_2(Gamma0(10)) = 0, so its basis is empty. Sage 10.10 already returns `[]` at signs 1 and -1. |
| `ModularSymbols(10).cuspidal_submodule().dual_hecke_matrix(2)` | TypeError | the 0 x 0 matrix | The dual of the zero module is zero. |
| `ModularSymbols(70, 2, 1).new_submodule().dual_hecke_matrix(6)`, also levels 45 (sign 0) and 30 | RuntimeError | the matrix | The subspace is the whole part of the space at its Hecke eigenvalues, so its complement, and with it the dual, exists. `check_duals` in `engine/py/test_modular_forms.py` checks the pairing. |
| `ModularSymbols(11).cuspidal_submodule().dual_hecke_matrix(5/2)` | the matrix of T_2 | TypeError | There is no T_(5/2). |

Ruling: December 22, 2026 ("Be better than sage if you can be"). Pinned by `sage-tests/test_modsym_certified`, `test_modsym_structure` and `test_modsym_characters`, with their `.deviations.md` files.

## The help text and LaTeX of `latex_examples`

`sage.misc.latex.latex_examples` has four objects, `diagram()`, `graph()`, `pstricks()` and `knot()`. Each object's
text says which TeX package its LaTeX needs, and its `latex()` is an example for that package. In Sage both the text
and the LaTeX are Sage's own prose and TeX. Sagebrush's are written for Sagebrush and keep the same facts:
- the package each example needs (xy-pic, tkz-graph on pgf, pstricks, xy-pic's knot features);
- the `latex.add_to_preamble(...)` line that adds it;
- for pstricks, that the `latex` engine is needed rather than lualatex.

Each LaTeX body is a small example of our own for the same package. The printed text and the LaTeX therefore differ
from Sage's word for word. The Sage tutorial's `latex-058` (`foo`, after `foo = latex_examples.diagram()`) is scored
as a design divergence.

Ruling: December 19, 2026 (licensing). Black-box outputs of a GPL system go in tests; its prose and doc text never
go in product code verbatim. The facts both texts share are pinned against Sage 10.10 by
`sage-tests/test_latex_mathjax.sage`, and Sagebrush's own first line by the doctest of `LatexExamples` in
`lib/_sage_expr.py`.

## Modular forms: indices, new subspaces and membership

On December 22, 2026, the owner's rule was to be better than Sage where the right answer can be proved. These rows follow it.

| Input | Sage 10.10 | Sagebrush | Reason |
|---|---|---|---|
| `CuspForms(11).hecke_matrix(5/2)`, also `ModularSymbols(11, 2, -1)` | `[-2]` | TypeError | There is no T_(5/2). Sage truncates to T_2 here, and refuses `T(5/2)`. |
| `Newforms(11, names='a')[0].coefficients(7/3)`, also `[2.5]`, and `coefficient(5/2)` | `[-2]`, which is `[a_2]` | TypeError | There is no such coefficient. Sage refuses `f[5/2]`. |
| `Gamma0(44).dimension_new_cusp_forms(2, 2)` | `4` | `1` | See below. Sage's `CuspForms(44, 2).new_subspace(2)` has dimension 1. |
| `Gamma0(44).dimension_new_cusp_forms(4, 3)` | `3` | ValueError | 3 does not divide 44. |
| `CuspForms(66).new_subspace(66).dimension()` | `9` | ValueError | 66 is not prime. The space has dimension 9 and its new subspace dimension 3. |
| `CuspForms(1, 24).new_subspace().dimension()` | NotImplementedError | `2` | There is no lower level, so every form is new. |
| `CuspForms(66).new_subspace(2).new_subspace().dimension()` | NotImplementedError | `3` | A new form is 2-new. |
| `CuspForms(11).0 == Newforms(11)[0]` | False | True | The forms are equal. Sage has True with the sides exchanged. |
| `Newforms(11)[0] in ModularForms(11)` | False | True | Sage has it in `CuspForms(11)`, a subspace. |
| `CuspForms(23).q_expansion_basis()` after `q_expansion_basis(20)` | precision 20 | precision 6 | The default precision depends only on the space. Both give 6 in a fresh space. |
| `z == 0`, with `z = f - f`, `f = CuspForms(23).0` | False | True | 0 is the zero form. Sage has True for `0 == z`. |
| `CuspForms(2, 2)(CuspForms(44, 2).basis()[-1])` | `0` | ValueError | The form is `q^4 - 2*q^8 + ...`, not 0. Sage compares only up to the bound of the smaller space; here forms are compared up to the Sturm bound of the least common multiple of the levels, which proves equality. |
| `ModularForms(1, 4)(x)`, `x` the level 1 Eisenstein series plus `CuspForms(22, 4).basis()[-1]` | the Eisenstein series | ValueError | As above: `x` differs from it at `q^7`. |
| `QQ(0) + f` | TypeError | `f` | The same 0. Sage has `f` for `0 + f`. |
| `ModularSymbols(23/2)` | NotImplementedError | TypeError | As `Gamma0(23/2)` in Sage. |

The p-new dimension: `S_k(N)` is the direct sum of the spans of `f(tz)`, with `f` a newform of level `M` dividing `N` and `t`
dividing `N/M` (Atkin and Lehner). The forms from level `N/p` span the part with `M` dividing `N/p`. So the p-new dimension is the sum of
`dim S_k^new(M) * d(N/M)` over the `M` with `N/M` prime to `p`, where `d` counts divisors.

Pinned by `check_deviations` and `check_indices` in `engine/py/test_modular_forms.py`.

## Roots that Sage rounds below its own precision

For a root far below 1 that is exactly representable in the target field, Sage 10.10's `roots(RR)` and `roots(CC)` return 0.0: an accuracy loss, more than Sage's own working precision away from the true root. Sagebrush returns the correctly rounded root.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `x = QQ['x'].gen(); (x - QQ(1)/2**125).roots(RR)` | `[(0.000000000000000, 1)]` | `[(2.35098870164458e-38, 1)]` |
| the same with `CC` | `[(0.000000000000000, 1)]` | `[(2.35098870164458e-38, 1)]` |

The proof: $2^{-125}$ is exactly representable in `RR` (53-bit), and it is the polynomial's only root.

Ruling: December 21, 2026 (project ruling), as a general rule: where Sage's numeric answer is wrong by more than its own working precision, Sagebrush returns the correct value and records the case here as an intentional divergence, with the exact value as proof, not as a mismatch. Found by the algorithm-atlas audit of area 3. Pinned by the example in `lib/_sage_poly.py` (`Polynomial.roots`).

## Square roots modulo n

When `Mod(a, n)` has several square roots, `sqrt()` returns one of them, and Sage's choice is not documented.
Sagebrush follows it where Sage's outputs determine it:

- for $n < 12167$, the least root;
- for $n = p^e$ with $p$ odd, write $a = p^{2k} u$ with $u$ a unit. Take $y$, the root of $u$ modulo $p^{e-k}$ lifted
  from the least root modulo $p$, and $x = p^k y$. The answer is the lesser of $x$ and $p^e - x$.

This rule agrees with Sage 10.10 on all 4,543 odd-prime-power rows compared (random rows and every non-unit
square modulo several small prime powers). Modulo a power of 2 or a composite $n \ge 12167$, no rule fitting
Sage's outputs was found. There Sagebrush returns the least root and Sage often another one. When a composite $n$
gives more than $2^{12}$ combinations of roots modulo its prime powers, Sagebrush doesn't search them for the least:
it combines the least root modulo each prime power and returns the lesser of that and its negative.

For a nonsquare, `sqrt(all=True)` raises Sage's `NotImplementedError` (roots in extensions) modulo $p^e \ge 10^4$ with
$e > 1$, as Sage does. Modulo a prime or a composite Sage raises for some moduli and returns `[]` for others;
Sagebrush returns `[]`. `sqrt(all=True)` refuses to list more than $2^{22}$ roots. `is_square()` agrees with Sage.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `Mod(3295473920, 2^32).sqrt()` | `1826622064` | `52426128` |
| `Mod(63, 2*3^9).sqrt()` | `13647` | `525` |
| `Mod(18, 7^4*9).sqrt()` | `6498` | `705` |

The guarantee is $r^2 \equiv a \pmod n$, and the tests check it. Ruling: December 22, 2026 (match Sage's choice where
its rule is determinable from its outputs, else record it here). Pinned by `test/sqrt-mod-pe.test.ts`.
