# Sage deviations

The places where Sagebrush's Sage preparser and Sage mode knowingly differ from Sage (the reference is the Sage 10.10
oracle), each by a ruling, with the reason and the test that pins both texts.  Anything else that differs from Sage
is a bug.

## A number right after a keyword

`x if y else.5` and `return.5` are valid Python: the number `.5` after a keyword. Sage 10.10's preparser reads the keyword
as a name and writes `else.gen(5)` and `return.gen(5)`, a syntax error when the line runs. A keyword has no generators, so
Sagebrush reads the number: `print(0 if 1 == 2 else.5)` prints `0.500000000000000`. Pinned by `KEYWORDS` in
`test/sagepre-statements.test.ts`.

A name may also end in a combining mark: with `R̂ = QQ['x']`, `R̂.0` is the generator `x`. Sage 10.10 writes
`R̂RealNumber('.0')`, a call of an unknown name. Pinned by `GENERATORS` in the same file.

## A literal after a comment inside an f-string field is preparsed

In an f-string's replacement field, Sage's preparser stops preparsing at a `#` comment and leaves the rest of the
field, on the next lines, as written.  A Sage literal there, such as `2r`, then reaches Python unchanged, and Python
rejects it: `2r` is a syntax error when the line runs.  Sagebrush preparses the rest of the field too, so the cell
runs.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `f'''{1.5 # := comment\n + 2r}'''` | `f'''{RealNumber('1.5') # := comment\n + 2r}'''` | `f'''{RealNumber('1.5') # := comment\n + 2}'''` |

The same holds for `f'''{1 # := comment` and `+ 2r}'''` on two lines (`3`), for a field with a bare carriage return
after such a comment, and for a named escape inside a nested f-string, `f'{f"\N{CJK UNIFIED IDEOGRAPH-4E00}"}'`
(U+4E00). Sage 10.10 raises `SyntaxError` for all three; CPython 3.14 gives Sagebrush's value for the same text without
the `r` suffixes.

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

## Polynomials over GF(p) beside matrices over polynomials with rational coefficients

`c*M`, `M*c`, `M/c`, `c*v` and `v*c`, for `c` in GF(p)[x] or GF(p)[x,y] (or their fractions) and `M` or `v` over QQ,
or over QQ[x,y] (or its fractions), are a `TypeError` in Sagebrush. Sage 10.10 answers over GF(p) and reduces the rational coefficients
modulo p. There is no homomorphism from QQ to GF(p): 1/p has no image. Sage says so itself for the same two rings,
since `matrix([[c]]) + M`, `matrix([[c]])*M` and `c + p` for an entry `p` of `M` are a `TypeError` there too.

Rational *constants* beside fractions over GF(p) do answer, as in Sage: `matrix(QQ, [[1/2]]) + matrix([[1/w]])` for
`w` in GF(5)[x] is `[(3*x + 1)/x]`, and a denominator that is 0 modulo p is a `ZeroDivisionError`.

Pinned by `test/sage-deviations.test.ts`.

## The kernel of an injective matrix over QQ[x, y]

For `x, y = QQ['x,y'].gens()`, `matrix([[x, 1], [y, 1]]).right_kernel_matrix()` is the matrix with no rows and two
columns in Sagebrush, and `right_kernel()` has rank 0. Sage 10.10 raises an `ArithmeticError` ("not principal"). The
determinant `x - y` isn't 0 and QQ[x, y] has no zero divisors, so only the zero vector is in the kernel. When the
kernel isn't 0, Sagebrush raises a `NotImplementedError`.

Pinned by `test/sage-deviations.test.ts`.

## The parent of an empty sum

`parent(sum([]))` is `Integer Ring` in Sagebrush and `<class 'int'>` in Sage 10.10. Python's `sum` starts at its own
`0`. In Sage that is a Python `int`, a type apart from `Integer`. Sagebrush has one type for both, and its integers are
the elements of ZZ. The value is 0 in both, and it behaves as Sage's: `sum([]) == 0`, `sum([]) in ZZ`,
and `sum([])/2` is the rational number 0.

Pinned by `test/sage-deviations.test.ts`.

## Membership in a ring depends on the value alone

In Sage 10.10 `x in R` converts `x` and compares, so the answer can depend on how a number was written, and the
conversion's own error can come through. Sagebrush answers by the value.

With `K = QuadraticField(5, 'a')` and `t, u = var('t,u')`:

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `1.23456789 in QQ`, `1.23456789 in K` | False, False | True, True |
| `(1.23456789 + 0) in QQ` | True | True |
| `I*I in K['x']` | False | True |
| `SR(-1) in K['x']` | True | True |
| `u in K['t']` | NotImplementedError | False |

- A decimal literal and the same real number computed are equal, and both are a rational number at their precision.
- `I*I` is $-1$, and `K['x']` has $-1$.
- `u` is not a polynomial in `t`. `K['t'](u)` is an error in both, a TypeError in Sagebrush as it is for `QQ['t'](u)`.

## Equal terms of a polynomial over an inexact field are added

A dictionary for `RR['x,y']` can name one monomial twice, `(1,)` and `(1, 0)`. Sage 10.10 keeps the two terms apart:
it evaluates the polynomial to the sum, but its zero test and its equality see two terms. Sagebrush adds them.

With `P = RR['x,y']` and `x = P.gen(0)`:

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `P({(1, 0): 1, (1,): -1}).is_zero()` | False | True |
| `P({(1,): 1, (1, 0): 2}) == 3*x` | False | True |
| `P({(1,): 1, (1, 0): 2})(1, 1)` | 3.00000000000000 | 3.00000000000000 |

$x - x$ is $0$ and $x + 2x$ is $3x$, and the values of both polynomials say so in Sage too.

Ruling for both sections: the standing rule of December 2026 that Sagebrush gives the provably right answer where
Sage's is wrong or weaker. Pinned by `test/sage-deviations.test.ts`.

`sage-tests/test_ring_membership_grid.sage` asks for 391 elements and 50 rings, 19,550 pairs. 19,146 of them are
recorded from Sage and are the same here. The others are listed in the file, and are of three kinds:

- **Sagebrush has the element and Sage doesn't** (249 pairs). Most are constants of a series ring or a fraction field in
  a ring that has the same constant: `QQ[['x']](1) in ZZ[['x']]`, `SR(1) in LaurentSeriesRing(QQ, 'x')`,
  `QQ['x,y'].fraction_field().gen(0) in QQ['x']`. The decimal literal is of this kind too.
- **Sage has the element and Sagebrush doesn't** (83 pairs). These are gaps: residues in rings of characteristic 0
  (`GF(5)['x'].fraction_field()(1) in ZZ['x']`), the zeros of complex numbers and series in a space of matrices, and
  `RIF(1) in QQ['x,y']`.
- **Sage raises an error** (72 pairs).

Polynomial rings over polynomial rings, over their fields of fractions and over SR follow the same rule:
`QQ['s'].gen() in ZZ['s']['t']` is True, as `QQ['s'].gen() in ZZ['s']` is, where Sage says False. The answers that both
give are recorded in `sage-tests/test_tower_membership_and_factorizations.sage`.

## Trigonometric identities Sage does not prove

`is_zero()` and `bool(f == g)` are `True` when the difference is proved to be identically zero or `simplify_full()`
gives 0, and `False` otherwise, which includes "not known". Sage's `False` in the rows below has the second meaning: the difference is
zero, and Sage 10.10 does not find that out. Sagebrush proves it, by an exact normal form (each sine and cosine written
with exponentials, `engine/sym/src/zero.rs`), never from sampled values, so it answers `True`. Numbers are used only for certified enclosures: that a constant is not
0, that a function has a value there, or that a denominator is not the zero function, by its value at one point.

| `f` in `f.is_zero()` and `bool(f == 0)` | Sage 10.10 | Sagebrush | where the identity holds | why |
|---|---|---|---|---|
| `sin(x) - 2*sin(x/2)*cos(x/2)` | `False` | `True` | all complex x | double angle of x/2 |
| `cos(x) - 1 + 2*sin(x/2)^2` | `False` | `True` | all complex x | double angle of x/2 |
| `sin(x) - 3*sin(x/3) + 4*sin(x/3)^3` | `False` | `True` | all complex x | triple angle of x/3 |
| `cos(x/2)*sin(x/3) - (sin(5*x/6) - sin(x/6))/2` | `False` | `True` | all complex x | product to sum: cos(u)sin(v) = (sin(u+v) - sin(u-v))/2 with u = x/2, v = x/3 |
| `tan(x/2) - sin(x)/(1 + cos(x))` | `False` | `True` | x not an odd multiple of pi (there both sides have a pole) | sin(x) = 2sin(x/2)cos(x/2) and 1 + cos(x) = 2cos(x/2)^2 |
| `sin(2*x+y) - 2*sin(x)*cos(x)*cos(y) - cos(2*x)*sin(y)` | `False` | `True` | all complex x, y | addition formula, then the double angle of x |
| `sin(2*(x+y)) - 2*sin(x+y)*cos(x+y)` | `False` | `True` | all complex x, y | double angle of x + y |
| `cos(a*x+b)^2 - (1 + cos(2*a*x+2*b))/2` | `False` | `True` | all complex a, b, x | cos(u)^2 = (1 + cos(2u))/2 with u = a*x + b |
| `sin(2) - 2*sin(1)*cos(1)` | `False` | `True` | a constant | double angle of 1 |
| `cos(4) - 2*cos(2)^2 + 1` | `False` | `True` | a constant | double angle of 2 |
| `cosh(x) + sinh(x) - exp(x)` | `False` | `True` | all complex x | cosh(x) = (e^x + e^-x)/2 and sinh(x) = (e^x - e^-x)/2 |
| `cot(x+pi/4) - (cot(x)-1)/(cot(x)+1)` | `False` | `True` | where both sides are finite | cot(u+v) = (cot(u)cot(v) - 1)/(cot(u) + cot(v)) with cot(pi/4) = 1 |

An identity is one of functions, on the common domain of its parts, as for `x/x == 1`. The work of a proof is bounded by
a count of operations, not by time; past it the answer is `False`, as Sage's. `f._zero_status()` tells the two meanings
of `False` apart: `False` is proved not identically zero, `None` is not known.

In the other direction, Sage 10.10 answers `True` for these, which are not zero:

| `f` in `f.is_zero()` and `bool(f == 0)` | Sage 10.10 | Sagebrush | why |
|---|---|---|---|
| `(sin(2*x) - 2*sin(x)*cos(x))/(sin(x)^2 + cos(x)^2 - 1)` | `True` | `False` | 0/0 for every x: defined nowhere |
| `1e20*sin(x)^2 + 1e20*cos(x)^2 - 1e20 + tan(x)*cot(x)` | `True` | `False` | it is 1; a rounded sum absorbs the 1, so a zero made of doubles is confirmed with the decimals they were written as |

Ruling: December 22, 2026 (which identities Sage misses is not imitated). Pinned by `test/sage-zero-test.test.ts`.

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

## Negative powers modulo a polynomial over AA, QQbar and relative number fields

`pow(f, -n, m)` is the inverse of $f^n$ modulo $m$. Over AA, QQbar and a
relative number field, Sage 10.10 ignores the modulus when the exponent is negative and gives the fraction $1/f^n$. Sagebrush gives the inverse, and a ZeroDivisionError where $f$
and $m$ have a common factor, since then no inverse exists.

| Input, with `t = AA['t'].gen()` | Sage 10.10 | Sagebrush |
|---|---|---|
| `pow(t, -1, t^2 + 1)` | `1/t` | `-t` |
| `pow(t, -2, t^2 + 1)` | `1/t^2` | `-1` |
| `pow(t, -1, t)` | `1/t` | ZeroDivisionError |
| `pow(t - 1, -1, t^2 - 1)` | `1/(t - 1)` | ZeroDivisionError |
| `pow(t, -1, AA['t'](1))` | `1/t` | `0` |

The proof is a multiplication: $t \cdot (-t) = 1 - (t^2 + 1)$, so $-t$ is the inverse of $t$ modulo $t^2 + 1$. Modulo a
nonzero constant every polynomial is 0, and $0 \cdot 0 = 0 = 1$ there, so the inverse is 0. A
zero base raises ZeroDivisionError in both, whatever the modulus. Pinned by
`test/sage-deviations.test.ts`.

## Equality of algebraic and inexact numbers

Over AA and QQbar, a constant polynomial equals an element of RR, RDF, CC, CDF, `RealField(p)` or
`ComplexField(p)` when the two are the same number: the inexact one stands for its exact binary value.
Sage 10.10 does this for most numbers (`AA['t'](1/3) == RR(1/3)` is False in both), but it rounds some algebraic
numbers first, and then calls unequal numbers equal.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `AA['t'](2^21 + 1) == RealField(20)(2^21 + 1)` | True | False |
| `AA['t'](1/2^1100) == RDF(1/2^1100)` | True | False |
| `AA['t'](10^400) == RDF(10^400)` | True | False |

The right-hand sides are $2^{21}$, $0$ and infinity. The first number has 22 significant bits and `RealField(20)`
keeps 20 of them, and $2^{-1100} \ne 0$. Pinned by `test/sage-deviations.test.ts`, and the cases where both agree by
`sage-tests/test_algebraic_conversions.sage`.

## Named constants read from strings

`SR('golden_ratio')` and `SR('log2')` are constants, as in Sage, and Sagebrush writes them by their exact values.
It refuses the constants that it can't compute yet, where it used to make a free variable of the name.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `SR('golden_ratio')` | `golden_ratio` | `1/2*sqrt(5) + 1/2` |
| `SR('log2')` | `log2` | `log(2)` |
| `SR('catalan')`, and `khinchin`, `glaisher`, `twinprime`, `mertens` | the constant | NotImplementedError |

The values are equal: the golden ratio is $(1 + \sqrt5)/2$. The numbers and equalities are pinned by
`sage-tests/test_algebraic_conversions.sage`, and the texts by
`test/sage-deviations.test.ts`. A name the user declared, as `var('catalan')`, stays that variable.

## Integers from exact constants

`Integer(x)` and `ZZ(x)` of a symbolic constant give an integer only when the constant is proved equal to it, and a
TypeError otherwise, never a truncation. Sagebrush also proves equalities that Sage 10.10 refuses to look for, and it
takes a number of another Python library (`fractions.Fraction`, `mpmath.mpf`, `sympy.Integer`)
when it equals an integer.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `Integer((sqrt(2) + 1)^2 - 2*sqrt(2))` | TypeError | `3` |
| `Integer(log(12)/log(2) - log(3)/log(2))` | TypeError | `2` |
| `Integer(Fraction(4, 2))` | TypeError | `2` |
| `Integer(pi)` | TypeError | TypeError |

The first row is exact: $(\sqrt2 + 1)^2 - 2\sqrt2 = 2 + 2\sqrt2 + 1 - 2\sqrt2 = 3$. An irrational constant is compared with an integer up to 16384 bits; a
larger one is a TypeError unless it simplifies to an integer. Pinned by
`test/sage-deviations.test.ts`, and the TypeErrors by `sage-tests/test_algebraic_conversions.sage`.

## `factor` of NaN and of an infinity

A nonzero element of a field has no prime factors: its factorization is itself, as the unit. Sage 10.10 answers so for
every element of RR, RDF and CC that isn't 0, and so returns NaN and the infinities as units. A unit u has an inverse,
u * u^-1 = 1. For NaN and for an infinity that product is NaN (in Sage too), so neither is a unit, and neither has a
factorization. Sagebrush raises the error Sage has for 0, and has itself for `CDF(NaN)`.

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `factor(RR('NaN'))`, `factor(RDF('NaN'))`, `factor(float('nan'))` | `NaN` | `ArithmeticError: factorization of NaN is not defined` |
| `factor(RR(oo))`, `factor(RDF(oo))`, `factor(float('inf'))` | `+infinity` | `ArithmeticError: factorization of +infinity is not defined` |
| `factor(RR(-oo))` | `-infinity` | `ArithmeticError: factorization of -infinity is not defined` |
| `factor(CC(RR('NaN')))` | `NaN` | `ArithmeticError: factorization of NaN is not defined` |
| `is_squarefree(RR('NaN'))`, `is_squarefree(RR(oo))`, `is_squarefree(CC(1, RR('NaN')))` | `True` | `False`, as in Sage for `CDF('NaN')` and 0 |

Ruling: December 22, 2026 (where Sage's answer is wrong and the right one can be proved, Sagebrush gives the right
one). Pinned by `test/sage-deviations.test.ts`. The products u * u^-1 are pinned against Sage 10.10 by
`sage-tests/test_factor_inexact.sage`.

## `euler_phi` of a complex number that isn't real

`euler_phi(n)` counts the integers from 1 to n that are prime to n, so it needs a real n. Sage 10.10 first compares n with
0 and 2, and its order on CC and CDF goes by the real part, then the imaginary part.
Below 2 it therefore gives a number, and above 2 it raises PARI's error. Sagebrush raises that error for every complex number that isn't real, and Sage's error for a real NaN
where a part is NaN or an infinity (for CDF its PARI error, `overflow in dbltor [NaN or Infinity]`). For real numbers of CC and CDF both agree.

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `euler_phi(CC(0, 1))` | `1` | `PariError: incorrect type in eulerphi (t_COMPLEX)` |
| `euler_phi(CC(-3, 5))` | `0` | `PariError: incorrect type in eulerphi (t_COMPLEX)` |
| `euler_phi(CC(RR('NaN')))` | `0` | `ValueError: cannot convert NaN or infinity to Pari float` |
| `euler_phi(CC(1, RR('NaN')))` | `1` | `ValueError: cannot convert NaN or infinity to Pari float` |
| `euler_phi(numpy.complex128(1 + 1j))` | `1` | `PariError: incorrect type in eulerphi (t_COMPLEX)` |
| `euler_phi(CC(2, 1))` | `PariError: incorrect type in eulerphi (t_COMPLEX)` | the same |

Ruling: December 22, 2026 (be better than Sage where the right answer is provable). Pinned by
`test/sage-deviations.test.ts`.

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

## Exact answers where Sage 10.10 gives none, or one that is not right

Sagebrush gives the answer that can be proved, and Sage 10.10 gives an error, an unfinished result or a wrong value:

| Input | Sage 10.10 | Sagebrush | Why ours is right |
|---|---|---|---|
| `f = AA['t'].gen()^2 - 2; g = f.change_ring(QQbar); f == g, g in {f}, len({f, g})` | `(True, False, 2)` | `(True, True, 1)` | Equal objects must have equal hashes, so a set holds one of them |
| `t = AA['t'].gen(); pow(t, -2, t^2 + 1)` | `1/t^2` | `-1` | $t^2 \equiv -1$ modulo $t^2+1$, so $t^{-2} \equiv -1$; Sage's value isn't reduced |
| `EllipticCurve('960d1').rank_bounds()` | `(0, 2)` | `(0, 0)` | The rank is 0 in both; ours is the tighter true bound |
| `Partitions(1, min_length=2).first()` | `[-1]` | `StopIteration` | The set is empty in both (`cardinality()` is 0) |
| `Partitions(1, min_length=2).an_element()` | `[-2, 1]` | `EmptySetError` | The same set |
| `IntegerListsLex(3, min_part=1, length=2)([3/2, 3/2])` | `[3/2, 3/2]` | `TypeError` | The elements are lists of integers |
| `A = matrix(SR, 1, 1); A[:,:] = [['2asin(x)']]; A[0,0].subs(x=1)` | `2*asin(1)` | `pi` | $\arcsin 1 = \pi/2$ |
| `numerical_integral(math.sqrt, 0, 1)[0]` | `0.0`, after printed error messages | `0.66666666972...` | $\int_0^1 \sqrt{t}\,dt = 2/3$; Sage gives this too for `lambda t: math.sqrt(t)` |
| `p = MixedIntegerLinearProgram(solver='GLPK'); p.set_integer(p[0]); p.set_max(p[0], 1.5); p.set_objective(p[0]); p.solve()` | `MIPSolverException` (incorrect bounds) | `1.0` | The largest integer up to 1.5 is 1; Sage's default solver gives `1.0` |
| `Permutations(3, 4).unrank(0)` | `UnboundLocalError` | `ValueError` | The set is empty, so no rank exists |
| `SR('log(x)').subs(x=RDF(0))`, and the same with `RR(0)` | `NaN + NaN*I` | `-infinity` | The limit from the right, and Sage's own `log(RDF(0))` |
| `G = EllipticCurve(GF(2), [0,0,1,1,1]).abelian_group(); y = list(G)[0]; G(y.element()) == y` | `TypeError` | `True` | The group is trivial, and `y` is its own image |
| `arg(RealField(60, rnd='RNDU')(-1))` | `3.1415926535897932` | `3.1415926535897933` | Rounding up must not go below $\pi$; Sage's own `RealField(60, rnd='RNDU').pi()` ends in 3 |
| `matrix(2, 2, O(t^2)).list()`, `t` the generator of `QQ[['t']]` | `[0, 0, 0, 0]` | `[O(t^2), 0, 0, O(t^2)]` | `O(t^2)` is not an exact 0; Sage's own `identity_matrix(R, 2)*O(t^2)` keeps it |
| `sigma(12, 1/2)` | `TypeError` | `sqrt(6) + 3*sqrt(3) + sqrt(2) + 3` | The sum of $\sqrt{d}$ over the divisors 1, 2, 3, 4, 6, 12 |
| `CuspForms(1, 24).new_subspace().dimension()` | `NotImplementedError` | `2` | Level 1 has no lower level, so every cusp form is new, and $\dim S_{24} = 2$ |
| `GF(9, 'b')['x']({2: '1/2'})` | `0` | `2*x^2` | In characteristic 3, $1/2 = 2$; Sage's own `GF(9, 'b')(1)/2` is `2` |
| `N((1 + 1/10^40)^pi - 1)` | `0.000000000000000` | `3.14159265358979e-40` | $(1+e)^\pi - 1 = \pi e + O(e^2)$; Sage gives this too at 400 bits |
| `N(log_gamma(1 - cos(10^-12)))` and `N(psi(1 - cos(10^-12)))` | `NaN + NaN*I` and `NaN` | `55.9551894124170` and `-2.00000000000000e24` | Sage gives these values at 1200 bits |
| `QQ(7.450580596923828e-9)` | `134217728/18014398509481985` | `1/134217728` | The double is exactly $2^{-27}$; Sage's fraction only rounds to it |
| `QQ['x,y']({(2^32,0): 1})` | `OverflowError` | `x^4294967296` | That is the monomial asked for; $2^{32} = 4294967296$ |
| `GF(9, 'b')('1/2')` | `0` | `2` | $2 \cdot 2 = 1$ in characteristic 3 |
| `GF(2^17, 'e')([1, 2])` | `e^2 + 1` | `1` | $2 = 0$ in characteristic 2; Sage's own `GF(2^8, 'e')([1, 2])` is `1` |
| `GF(7)['x']({1: 2^63})` and `Zmod(8)['x']({1: 10^30})` | `OverflowError` | `x` and `0` | $2^{63} = 8^{21} \equiv 1 \pmod 7$, and $8$ divides $10^{30}$ |
| `GF(65536, 'a')(['1', SR(QQ(1)/3)])` | `TypeError` | `a + 1` | $1/3 = 1$ in characteristic 2 |
| `x = var('x'); assume(0 < x); x.is_real()` | `False` | `True` | Only a real number is greater than 0; Sage gives `True` for `assume(x > 0)` |

In one case both answers are right. The Jordan form of `[[u, 1], [0, -u]]` with $u^2 = 2$, over a relative extension of
$\mathbb{Q}(u)$, is diagonal; Sage lists the block of $-u$ first and Sagebrush that of $u$. The order of the blocks
isn't part of the definition.

Ruling: December 22, 2026 (where the reference is provably wrong, Sagebrush keeps the right answer). Pinned by
`test/sage-deviations.test.ts`.

## `sys.exit(3)` in a .sage file exits with status 3

The preparser makes the 3 a Sage `Integer`, which isn't a Python int, so Sage 10.10 treats it as a message: it prints
`3` and exits with status 1. Sagebrush exits with the status that was asked for, as `sys.exit(int(3))` does in both.

| Input, in a `.sage` file | Sage 10.10 | Sagebrush |
|---|---|---|
| `import sys; sys.exit(3)` | prints `3`, status 1 | prints nothing, status 3 |
| `raise SystemExit(99)` | prints `99`, status 1 | prints nothing, status 99 |

Ruling: December 22, 2026 (Sagebrush may be better than Sage). Pinned by `test/sage-deviations.test.ts`.

## Fields of characteristic 2, codes, and predicates Sage doesn't decide

| Input | Sage 10.10 | Sagebrush | Why |
|---|---|---|---|
| `arctanh(RR(2))` | `NaN` | `0.549306144334055 + 1.57079632679490*I` | Its tanh is 2, and it is the branch of Sage's own `arctanh(2).n()` (`arctanh(CC(2))` is the conjugate there) |
| `GF(65536, 'a')(['2', '1'])` | `a^2` | `a` | The element is $2 + a$, and $2 = 0$; Sage's own `GF(4, 'a')([2, 1])` is `a` |
| `GF(131072, 'a')(['-3', '0'])` | `TypeError` | `1` | $-3 = 1$ in characteristic 2 |
| `u = var('u', domain='real'); log(1 + sqrt(u^6)).is_real()` | `False` | `True` | $1 + \lvert u \rvert^3 \ge 1$, so its logarithm is real |
| `is_prime(Fraction(7r, 2r))` | `TypeError` | `False` | $7/2$ isn't an integer, and a field has no primes |
| `codes.BCHCode(GF(2), 3, 2, offset=1) == codes.BCHCode(GF(2), 3, 2, offset=2)` | `False` | `True` | Both codes are $\{000, 111\}$ |
| `codes.BCHCode(F, 8, 2, primitive_root=a) == codes.BCHCode(F, 8, 3, primitive_root=a)` over `F.<a> = GF(9)` | `True` | `False` | Their dimensions are 7 and 6, in Sage too |
| `R.vector_form_of_matrix(matrix(F, 1, 0)).base_ring()` for a rank metric code `R` over `F = GF(4, 'a')` | `Integer Ring` | `Finite Field in a of size 2^2` | The vector is in $F^0$, over $F$, as it is over $F$ for every matrix with columns |
| `(RR(-2)^RR(0.5)).imag().sign_mantissa_exponent()` | `(1, 6369051672525772, -52)` | `(1, 6369051672525773, -52)` | $\sqrt 2 \cdot 2^{52} = 6369051672525772.5\ldots$, so the second is nearer; Sage's own `RR(2).sqrt()` has it |

In one more case both answers are right: over `GF(9, 'a')` with modulus $x^2 + 1$, `multiplicative_generator()` is
`2*a + 2` in Sage and `a + 1` in Sagebrush. Each has order 8, and a generator isn't unique.

Ruling: December 22, 2026 (where the reference is provably wrong, Sagebrush keeps the right answer). Pinned by
`test/sage-deviations.test.ts`.

## Modular forms: equal forms and forms of other levels

| Input | Sage 10.10 | Sagebrush | Why |
| --- | --- | --- | --- |
| `f == h`, with `f = CuspForms(11).0`, `h = Newforms(11)[0]` | `False` | `True` | Sage has `h == f`. They are the same form, and equality is symmetric. |
| `CuspForms(2, 2)(CuspForms(44, 2).basis()[-1])` | `0` | `ValueError` | The form is not 0. Sage compares only up to the Sturm bound of level 2. Forms of levels M and N are equal when they agree to the Sturm bound of the least common multiple, a level both have. |
| `CuspForms(1, 12)(CuspForms(11).0)` | the form of weight 12 | `ValueError` | Nonzero forms of different weights are not equal. |

Pinned by `engine/py/test_modular_forms.py`.

## The order of factorizations of ideals

`F < G` for factorizations of ideals of a number field is the order of the ideals' Hermite forms, as in Sage 10.10. It
is a `NotImplementedError` when the two ideals have the same least positive integer and the field's integral basis in
Sage isn't known: in degree 3 and more, and in degree 2 unless the polynomial is `x^2 + c`, or `x^2 + x + c` or
`x^2 - x + c` with a generator of index 1. Sage answers there too. `==` always answers.

Pinned by `sage-tests/test_ideal_factorization_order.sage` (the fields with an answer) and a doctest of
`lib/_sage_nf_ideal.py` (the refusal).
