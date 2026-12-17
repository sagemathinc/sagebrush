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
