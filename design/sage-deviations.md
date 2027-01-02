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

## The dimension of a principal ideal in a local term order

In a local term order (`neglex`, `negdeglex`, `negdegrevlex`) the ring is the localization of the polynomial ring at
the origin, where a polynomial $f$ with $f(0) \ne 0$ is a unit. The ideal it generates is then the whole ring, whose
quotient is the zero ring, of dimension $-1$. Sage 10.10 gives the dimension of the hypersurface $f = 0$ instead when
the ideal has one generator, and $-1$ for the same ideal written with a second, zero generator.

| Input, in `PolynomialRing(QQ, 'x,y', order='neglex')` | Sage 10.10 | Sagebrush |
|---|---|---|
| `R.ideal((x - 1)*(y - 1)).dimension()` | `1` | `-1` |
| `R.ideal((x - 1)*(y - 1), 0).dimension()` | `-1` | `-1` |
| `R.ideal(R(1)).dimension()` | `-1` | `-1` |

`variety()` checks the dimension first, so it follows: `R.ideal((x - 1)*(y - 1)).variety()` is `[]` here, the variety
of the whole ring, and `ValueError` (dimension 1) in Sage 10.10, which gives `[]` for the two generators.

Pinned by the doctest of `MPolynomialIdeal.dimension` in `lib/_sage_mpoly.py`.

## The reduced standard basis of a zero-dimensional ideal in a local term order

When the quotient by an ideal is finite-dimensional at the origin, the ideal has exactly one minimal standard basis
that is monic and has no term, besides the leading ones, divisible by a leading monomial. `groebner_basis()` gives that
one, and `reduce()` the remainder with no such term. Sage 10.10 mostly gives the same, but in the order `neglex` it
sometimes leaves such a term, so that equal ideals have different bases.

| Input, in `PolynomialRing(QQ, 'x,y', order='neglex')` | Sage 10.10 | Sagebrush |
|---|---|---|
| `R.ideal(y^3 + x^2, x*y - y^3).groebner_basis()` | `[y^3 - x*y, x*y + x^2, x^3]` | `[y^3 + x^2, x*y + x^2, x^3]` |
| `R.ideal(y^3 + x^2, x*y + x^2, x^3).groebner_basis()` | `[y^3 + x^2, x*y + x^2, x^3]` | `[y^3 + x^2, x*y + x^2, x^3]` |

Pinned by the doctest of `MPolynomialIdeal.groebner_basis` in `lib/_sage_mpoly.py`.

## Elimination in a local term order

In a local term order `I.elimination_ideal(v)` is the set of polynomials without `v` in the ideal that `I` generates in
the localization at the origin. A factor that does not vanish at the origin is a unit there, and a component that
misses the origin does not count. Sage 10.10 follows this for `(x - 1)*y`, but for other generators it eliminates in
the polynomial ring and leaves the unit factor in, or gives a smaller ideal.

| Input, in `PolynomialRing(QQ, 'x,y,z', order='neglex')` | Sage 10.10 | Sagebrush |
|---|---|---|
| `R.ideal((x - 1)*y).elimination_ideal(x).gens()` | `[y]` | `[y]` |
| `R.ideal((x - 1)*(y - z)).elimination_ideal(x).gens()` | `[0]` | `[z - y]` |
| `R.ideal(x*y - z, (z - 1)*(x^2 + y^2), x*y + x + y).elimination_ideal(y).gens()` | `[x^2, z + x*z + x^2]` | `[x^2, z]` |

In the second row `x - 1` is a unit, so `y - z` is in the ideal. In the third, `z*(1 + x)` is in the ideal Sage gives,
since `x^2` is, and `1 + x` is a unit. Sagebrush refuses an ideal for which it does not find the components through the
origin.

Pinned by the doctest of `MPolynomialIdeal.elimination_ideal` in `lib/_sage_mpoly.py`.

## Strings are read as Python 3.14 reads them

Sagebrush's preparser finds the strings of a source as CPython's tokenizer does (PEP 701 and PEP 750). Sage 10.10 does
the same for f-strings that reuse the quotes around them, but differs in the places below, where it changes the text of a
string, leaves Sage syntax in code or misses the end of a line. Each row below is Sage 10.10's own output.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `t"{d["1.5"]}"` | `t"{d["1.gen(5)"]}"` | `t"{d["1.5"]}"` |
| `0r if"{1.5}"else 1r` | `0 if"{RealNumber('1.5')}"else 1` | `0 if"{1.5}"else 1` |
| `f"{x:{x:{1.5r}}}"` | `f"{x:{x:{1.5r}}}"`, a `SyntaxError` | `f"{x:{x:{1.5}}}"` |
| `f"{x:{1.5}{{1.5}}}"` | `f"{x:{RealNumber('1.5')}{{RealNumber('1.5')}}}"` | `f"{x:{RealNumber('1.5')}{{1.5}}}"` |
| `f(t)=t`, a carriage return, `print(f(2))` | one definition with the `print` inside it, a `SyntaxError` | two lines: `2` |

Sage does not know the prefix `t`, so the text and the fields of a t-string change places when a field reuses the
quotes. In Sagebrush a t-string's fields are plain Python, as Sage 10.10 leaves them where it doesn't lose its place:
`t"{1.5}"` holds a Python float and `t"{2^3}"` an exclusive or; `t"{1.5r}"` is a `SyntaxError` in both. The `f` that ends the word `if` is no prefix, so the string
after it is plain text. A field may be nested two format specs deep, and is code there too. After a field of a format spec has ended, `{{` in that spec is
text, as in CPython. A carriage return alone ends a line, as it does for CPython.

Pinned by `test/sage-deviations.test.ts`; `test/sagepre-strings.test.ts` compares random nested f-strings with CPython.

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
A conjugate is taken of the value at that precision, so a function with a
53-bit evaluator only, erf, is refused past 53 bits inside one as outside.
For example, `N(erf(1) + I)` and `N(arccosh(2) + erf(1))` retain the
original double evaluation. The same rule applies to zeta, Ei, Lambert W,
complex gamma and complex arcsine. The [special function tests](../sage-tests/test_special.sage)
exercise the original symbolic calls.

### arctanh and arccosh off the real domain

Sage has two branches of arctanh on its cuts, and so does Sagebrush. The `n()` of an exact constant, `arctanh(2).n()`,
has imaginary part sign(x)π/2, and `arccosh(-2).n()` is −arccosh(2) + iπ. An element of a complex field, a float in a
symbolic expression and the infinities have the principal logarithms' values: (log(1 + x) − log(1 − x))/2, of imaginary
part −sign(x)π/2, and arccosh(−x) + iπ. The differences below are where Sage gives NaN or drops a component.

| Input | Sage 10.10 | Sagebrush | Why |
| --- | --- | --- | --- |
| `arctanh(pi).n()` | `NaN` | `0.329765314956699 + 1.57079632679490*I` | Its tanh is π, and it is the branch of Sage's own `arctanh(3).n()` |
| `arccosh(-pi).n()` | `NaN` | `-1.81152627246085 + 3.14159265358979*I` | Its cosh is −π, and it is the branch of Sage's own `arccosh(-3).n()` |
| `arccosh(sqrt(2)/2).n()` | `NaN` | `0.785398163397448*I` | cosh(iπ/4) = cos(π/4) = √2/2 |
| `arccosh(RR(-2))` | `NaN` | `1.31695789692482 + 3.14159265358979*I` | Sage's own `arccosh(CC(-2))` and `arccosh(RDF(-2))` |
| `arctanh(CDF(1, oo))` | `1.1780972450961724*I` | `1.5707963267948966*I` | The limit is iπ/2; Sage has 3iπ/8, and `NaN + 1.5707963267948966*I` for `CDF(oo, 1)`. The same for a Python `complex` |
| `arccosh(CDF(oo, 1))` | `+infinity + NaN*I` | `+infinity` | The imaginary part tends to 0, and to π for `CDF(-oo, 1)`. The same for a Python `complex` |
| `arctanh(SR(1e200))` | `-1.57079632679490*I` | `1.00000000000000e-200 - 1.57079632679490*I` | The real part is atanh(1/x), about 1/x; Sage's own `arctanh(CC(1e200))` has it |
| `arctanh(ComplexField(100)(2^-300, 3)).real()` | `1.4693679385278593849609206715e-39` | `4.9090934652977265530957719550e-92` | For small x the real part is x/(1 + y²) = 2^-300/10 |
| `arctanh(SR(ComplexField(100)(2^40)))` | `9.0949470177292823791503906250e-13 - 1.5707963267948966192313216916*I` | `9.0949470177292823791503931327e-13 - 1.5707963267948966192313216916*I` | atanh(2^-40) = 2^-40 + 2^-120/3 + ...; Sage's real part is 2^-40 |

### Infinities in symbolic expressions

An infinity times a constant keeps its direction, as in Sage: `I*SR(oo)` is `(I)*Infinity`. Sage writes the direction of
a real constant as c/|c| (`SR(oo)*(pi - 3)` is `((pi - 3)/abs(pi - 3))*Infinity`); Sagebrush gives the number it is,
`+Infinity`. An expression without a value is a `RuntimeError` in Sage's symbolic ring (`SR(oo) - SR(oo)`) and a
`SignError` in its infinity ring (`oo - oo`). `oo` is one object for the two here, so both raise `SignError`, which is
also a `RuntimeError`.

## `function('sin')` is not sin

`function(name)` makes a function of its own whatever the name, and Sage prints `function('sin')(0)` as `sin(0)`,
unevaluated. But Sage hands comparisons, `integrate` and `simplify` to Maxima by name, where it is the sine again.
In Sagebrush it stays undefined there too.

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `bool(function('sin')(x) == sin(x))` | `True` | `False` |
| `integrate(function('sin')(x), x)` | `-cos(x)` | `integrate(sin(x), x)` |
| `function('sin')(pi/2).simplify_full()` | `1` | `sin(1/2*pi)` |
| `bool(function('H', nargs=1)(x) == function('H')(x))` | `True` | `False` |
| `function('exp', nargs=1)(pi).n()` | `23.1406926327793` | `ValueError` |

The row of `H` is the same thing: the two functions differ (`function('H', nargs=1) == function('H')` is `False` in Sage
too, and the difference of the two terms isn't 0), but Maxima gets one name.

Pinned by `test/sage-deviations.test.ts`.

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
| `ModularSymbols(1).boundary_space().rank()` (weight 2, sign 0 or 1), and the columns of `boundary_map().matrix()` | `0` | `1` | Gamma0(1) has one cusp, and in weight 2 its boundary symbol is fixed by the star involution. The modular symbols are zero, but the boundary space is not. |
| `ModularSymbols(10).cuspidal_submodule().q_expansion_basis(8)` | TypeError | `[]` | S_2(Gamma0(10)) = 0, so its basis is empty. Sage 10.10 already returns `[]` at signs 1 and -1. |
| `ModularSymbols(10).cuspidal_submodule().dual_hecke_matrix(2)` | TypeError | the 0 x 0 matrix | The dual of the zero module is zero. |
| `ModularSymbols(70, 2, 1).new_submodule().dual_hecke_matrix(6)`, also levels 45 (sign 0) and 30 | RuntimeError | the matrix | The subspace is the whole part of the space at its Hecke eigenvalues, so its complement, and with it the dual, exists. `check_duals` in `engine/py/test_modular_forms.py` checks the pairing. |
| `ModularSymbols(11).cuspidal_submodule().dual_hecke_matrix(5/2)` | the matrix of T_2 | TypeError | There is no T_(5/2). |
| `d(x) + d(x)`, `d = ModularSymbols(11).boundary_map()`, `x` a symbol | NotImplementedError | `(2, -2)` | Boundary symbols form a vector space. They always print as coordinates here; Sage prints multiples by cusps. |
| `A.star_involution()(a) + B.star_involution()(b)`, `a` and `b` symbols in different subspaces `A` and `B` | TypeError | their sum, in the ambient space | The sum is defined there. Sage adds a symbol of a subspace to one of the ambient space the same way. |

Ruling: December 22, 2026 ("Be better than sage if you can be"). Pinned by `sage-tests/test_modsym_certified`, `test_modsym_structure` and `test_modsym_characters`, with their `.deviations.md` files.

## More zeros than Sage finds, substitution, modular powers and sigma(n, -k)

An expression with a floating-point number is tested with the exact rational that number is, and logarithms of products
of rationals and their real powers are expanded over the logarithms of pairwise coprime integers, taken as independent
variables. An identity in the variables holds at the logarithms, so each True is proved. `solve` with
`explicit_solutions=True` leaves out what stays unsolved; where Sagebrush solves more than Sage, those solutions stay,
and so does the condition a solution holds under. In relations a number is compared by its exact value: 0.1 is not 1/10 there. A power and its reciprocal are one
expression here however they are written, so a rule for `x^(1 - y)` also applies to `x^(y - 1)`. `sigma(n, -k)` is exact;
one whose fraction would take more than 1/256 of the memory figure (16 MB of 4 GB) is refused before it is formed.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `(sin(x^0.5) - sin(sqrt(x))).is_zero()` | False | True |
| `(log(10)^3 - (log(2) + log(5))^3).is_zero()` | False | True |
| `solve(sin(x) == cos(x), x, explicit_solutions=True)` | `[]` | `[x == pi*z1 + 1/4*pi]` |
| `sigma(6, -1)` | AttributeError | 2 |
| `bool(log(6) <= log(2) + log(3))` | False | True |
| `(x + y).subs({x: 1}, x=1)`, one value given twice | ValueError | `y + 1` |
| `solve([x*y == 1, y == z], x, y, explicit_solutions=True)` | `[[x == (1/z), y == z]]` | the same with `z != 0` |
| `(x == 0.1) == (x == 1/10)` | True | False |
| `(x^(y - 1)).subs({x^(1 - y): 5})` | `x^(y - 1)` | 1/5 |
| `SR(oo)^(1 - sqrt(2))` | ValueError | 0 |
| `euler_phi(7/2)` | PariError | TypeError |
| `sigma(6, -10^12)` | AttributeError | MemoryError, before any work |

Pinned by the doctests of `is_zero`, `subs`, `solve` and `_side_key` in `lib/_sage_expr.py`, by the Rust
test `powers_of_infinities` in `engine/sym/src/expr.rs` and by the doctests of `sigma` and
`euler_phi` in `lib/sage_all.py`.

## The parent of an empty sum

`parent(sum([]))` is `Integer Ring` in Sagebrush and `<class 'int'>` in Sage 10.10. Python's `sum` starts at its own
`0`. In Sage that is a Python `int`, a type apart from `Integer`. Sagebrush has one type for both, and its integers are
the elements of ZZ. The value is 0 in both, and it behaves as Sage's: `sum([]) == 0`, `sum([]) in ZZ`,
and `sum([])/2` is the rational number 0.

Pinned by `test/sage-deviations.test.ts`.

## Python ints and Integers under CPython

In the browser and in the JavaScript command line an integer has one type. The Python package has two, as Sage, and what is
an `Integer` in Sage 10.10 is one for the user, so that `K.degree()/2` is a rational number and no float. What differs:

| Values | Sage 10.10 | Python package |
| --- | --- | --- |
| `AA(0).sign()` | `Integer` (`int` for other numbers) | `int` |
| The rank and nullity of a graph's adjacency matrix | `Integer` (`int` for `matrix(ZZ, 2, 2, 1)`) | `int` |
| The rank of a Cartan type written with an `int` once and with an `Integer` later | that of the first one of the session | that of the number given, `int` or `Integer` |
| `True + n`, `pow(3, 2, n)` with an `Integer` n, and under Python before 3.14 `pow(3, n, 7)` | `Integer` | `int`: Python asks the `int` first, and it answers |
| `sqrt(4)` of a Python `int` | the symbolic 2 | `Integer` |

`~n` is 1/n for an `Integer` in both, and Python's -n - 1 for an `int`. In the browser and in the JavaScript command line there is
one type, and `~7` is -8. The norm, trace and list of a number field element and the norm of an ideal are `Rational` in Sage and in
the Python package; in the browser they are an `Integer` if the value is integral, with the same quotients, but there
`is_prime(P.norm())` is True for a prime ideal P of prime norm, where Sage and the package say, with a warning, that no rational number is prime.

NumPy takes a `Rational` as a float64, or as an int64 if it is whole, as in Sage. A rational number that is not whole and past the
doubles, as 10^400/3, stays an exact object in an array; Sage has `inf`. Beside an `Integer` from 2^63 to 2^64 - 1, which is a
uint64 to NumPy here and an object in Sage, it makes a float64 array. Beside texts, `np.array([1/2, 'a'])` holds the text `'1/2'`,
cut off after 32 characters, which is NumPy's length for a number; Sage raises `ValueError`. A list with `dtype=object` keeps its numbers.

A symbolic number that is whole, such as the degree or an exponent of a symbolic expression, is an index, a count and a size, as in Sage.
Here it is one too in `identity_matrix(SR(2))`, `zero_matrix(SR(2))`, `inverse_mod(SR(3), 7)`, `pow(int(2), SR(3), 7)`
and `int(1) << SR(3)`, where Sage raises an error. A symbolic decimal, `SR(2.0)`, is no index here; Sage takes it as 2.
In the Python package `lcm(2.5, SR(4))` is 10.0 and `gcd(2.5, SR(4))` is 1, both symbolic, in either order, as in Sage; in the browser and in
the JavaScript command line both are refused. These are the four lines in which `sage-tests/test_ff_lcm_pairs.sage` differs under CPython.

`deepcopy(F)` of a factorization is equal to F. Sage 10.10 loses the unit: `deepcopy(factor(-12))` is 2^2 * 3 there, with value 12.

Pinned by `engine/py/test_integers.py`, `sage-tests/test_integer_types.sage` and `sage-tests/test_symbolic_index.sage`.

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

The p-new dimension: `S_k(N)` is the direct sum of the spans of `f(tz)`, with `f` a newform of level `M` dividing `N` and `t`
dividing `N/M` (Atkin and Lehner). The forms from level `N/p` span the part with `M` dividing `N/p`. So the p-new dimension is the sum of
`dim S_k^new(M) * d(N/M)` over the `M` with `N/M` prime to `p`, where `d` counts divisors.

Pinned by `check_deviations` and `check_indices` in `engine/py/test_modular_forms.py`.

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

## Polynomials over two rings

Operations with polynomials over different rings follow Sage's coercion, its errors included.  In the cases below
Sage 10.10's answer is wrong, and Sagebrush keeps the right one.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `(s*x + 1) // (3*z + 1)`, `s = sqrt(2)`, `x` in `QQ(s)[x]`, `z` the variable of `ZZ[x]` | `(-1/17*s + 6/17)*x + 3/17*s - 1/17` | `1/3*s` |
| `y == Y`, `y` in `QQ[y,x]`, `Y` in `RR[x,y]` | `False` (and `y == X` is `True`) | `True` (and `y == X` is `False`) |
| `(2*y + 1) + (3*Y + 1)`, the same rings | `2.0*x + 3.0*y + 2.0` | `5.0*y + 2.0` |
| `1/2/w`, `w` in `ZZ[t]/(t^2 - 1)` | `ValueError: could not complete rational reconstruction` | `1/2*w` |
| `w + 1/2`, `w` in `ZZ[t]/(t^2 + 1)` | the same `ValueError` | `w + 1/2` |
| `vector([w])*A`, `A*vector([w])`, `vector(QQ, [1])*matrix([[w]])`, `matrix([[w]])*vector(QQ, [1])`, `A = matrix(QQ, [[1]])`, `w` in `ZZ[t]/(t^2)` | the same `ValueError` | `(w)` over `QQ[t]/(t^2)`, the ring of `w + 1/2` |
| `A*E`, `E.transpose()*A`, `E = matrix(w.parent(), 1, 0)`, the same `A` and `w` | the same `ValueError` (and `E + matrix(QQ, 1, 0)` is over `QQ[t]/(t^2)`) | the matrix without entries over `QQ[t]/(t^2)` |
| `g.subs(GF(7)(0))`, `g = u^2 + 3*u + 5` in `ZZ[u]` | `u^2 + 3*u + 5` | `5` in `GF(7)` |
| `(u^2 + 3*v + 1)^3` in `(Z/6)[u,v]` | `u^6 + 3*u^4*v + 3*u^4 + 3*u^2*v^20*u^2*v + ...` | the same without the terms `0*...` |
| `a*x < (a + 1)*x`, `(a + 1)*x < a*x` in `GF(9)[x,y]` or `QQ(sqrt(2))[x,y]` | `True`, `True` | `True`, `False` |
| `5*W + 3*w`, `W` in `ZZ[x]/(x^3 + 2)`, `w` in `GF(7)[x]/(x^3 + 2)` | `8*w` over `ZZ` (and `3*w + 5*W` is `w` over `GF(7)`) | `w` over `GF(7)`, in both orders |
| `5*W + 2*w - 7*w`, the same rings | `7*w` | `0` |
| `w + c*v`, `v` in `GF(49)[x]/(x^3 + 2)`, `c` the generator of `GF(49)` | `ValueError: c is not in the image of ...` | `(c + 1)*w` over `GF(49)` |
| `(x + 3)/Zmod(6)(5)`, `x` in `ZZ[x,y]` | `TypeError: self must be an integral domain` | `5*x + 3` over `Z/6` |
| `w == v` and `w + v`, `w` in `GF(7)[x]/(x^3 + 2)`, `v` in `ZZ[x]/(x^2 + 1)`, both named `w` | `True` and `0` (in a quotient by 1) | `False` and `TypeError` |
| `a + b` and `b + a`, `a` in `(Z/6)[x]/(x^3 + 2)`, `b` in `(Z/14)[x]/(x^3 + 2)` | `2*w` over `Z/6` and `2*w` over `Z/14` | `0` over `Z/2`, in both orders |
| `a == b` and `b == a`, `a` in `GF(7)[x]/((x + 1)*(x^2 + 2))`, `b` in `(Z/14)[x]/((x + 1)*(x^3 + 2))` | `False` and `True` | `True` and `True` |
| `s + 1/x`, `s*(1/x)`, `s = sqrt(2)`, `1/x` over `QQ`, in one variable or in several | `TypeError` (and `s/x` is `s/x`) | `(s*x + 1)/x`, `s/x` over `QQ(s)` |
| `x in I`, `1 in I`, `I = ideal(x/y)` in the fraction field of `QQ[x,y]` | `TypeError` | `True`, as `x/y in I` |
| `1/2 % x` in `QQ[x,y]`, `GF(7)(3) % u` in `GF(7)[x,y]`, `1.5 % x` | `TypeError` (and `3 % x` is `3`) | `1/2`, `3`, `1.50000000000000` |
| `t*c`, `S(3) + e`, `t` in `S = ZZ[s,t]`, `c = 1/5` and `e = 1` in the ring over `QQ` with no variables | `TypeError`, and `4` over `ZZ` (and `t*(1/5)` is `1/5*t`) | `1/5*t`, and `4` over `QQ` |
| `u + e`, `u == e`, `u = 1` in `GF(7)[x,y]` | `2`, `True` (and `u == QQ(1)` is `False`) | `TypeError`, `False` |
| `w/(W + 2)` and `W/(w + 2)`, `w` in `GF(7)[x]/(x^2 + 1)`, `W` in `ZZ[x]/(x^2 + 1)` | `TypeError` and `ArithmeticError` | `6*w + 3` over `GF(7)`, both |
| `W/(v + 2)`, `v` in `QQ[x]/(x^2 + 1)`; `x/(W + 1)`, `x` in `QQ[x,y]` | `ArithmeticError`; `RuntimeError` (a bug in the coercion model, it says) | `2/5*w + 1/5`; `1/2*w + 1/2` |
| `s*X/t`, `t/(s*X)`, `s = sqrt(2)`, `X` in `QQ(s)[x]`, `t = y` in `QQ[x][y]` | `TypeError` (and `s*X*t` is `s*x*y`) | `s*x/y`, `1/2*s/x*y` |
| `(x + z).lcm(s/X)`, `x + z` in `QQ[x,y,z]` | `AttributeError` | `s*x + s*z` |
| `(2*y).gcd(c)`, `(2*y).lcm(c)`, `c = Zmod(7)(2)`, `y` in `ZZ[x,y]` | `NotImplementedError`, `TypeError` (for `c = GF(7)(2)`: `1`, `-3*y`) | `1`, `4*y` |
| `t == y`, `t + y`, `t` as above, `y` in `QQ[y,x]` | `False`, `TypeError` (and `t == y` for `y` in `ZZ[y,x]` is `True`) | `True`, `2*y` |
| `x in Q`, `Q = QQ[x]/(x^2 + 1)`, `x` in `QQ[y,x]` | `False` (and `True` for `x` in `QQ[x,y]`; `Q(x)` is `w` for both) | `True` |
| `I*J`, `I = (2*x, 3*y)` in `ZZ[x,y]`, `J = (x, y)` in `QQ[x,y]` | an ideal of `ZZ[x,y]` (and `J*I` is one of `QQ[x,y]`) | an ideal of `QQ[x,y]`, in both orders |
| `I*L`, `L = (x + 1)` in `GF(7)[x,y]` | an ideal of `ZZ[x,y]` (and `L*I` is one of `GF(7)[x,y]`) | an ideal of `GF(7)[x,y]`, in both orders |

Proofs:
- **Division.**  Over a field the quotient `q` and remainder `r` of `f` by `g` are the unique polynomials with
  `f = q*g + r` and `deg r < deg g`.  `(s*x + 1) - (s/3)*(3*x + 1) = 1 - s/3` has degree 0, so `q = s/3`.  Sage's
  quotient has degree 1, so its product with `3*x + 1` has degree 2, and with its remainder `1 - s/3` it does not add
  up to `s*x + 1`.
- **Order of the variables.**  Sage maps `QQ[y,x]` to `RR[x,y]` by position, so `y` goes to `x`.  It maps `QQ[y,x]` to
  `QQ[x,y]` by name, and `QQ[x,y]` to `RR[x,y]` by name; the two maps together send `y` to `y`.  Coercions must
  commute, so the first is wrong.  The same holds for `RDF`, `CC`, `AA` and `QQbar`.
- **Quotients of `ZZ[t]`.**  The map `ZZ[t]/(f) -> QQ[t]/(f)` exists for every monic `f`; Sage uses it for
  `t^3 + 2`.  There `w*w = 1` for `f = t^2 - 1`, so `(1/2)/w = w/2`.
- **Substitution of zero.**  `g(GF(7)(0))` is `5` in Sage too; `subs` returns `g` for any value that is false.  Over the
  p-adics Sagebrush follows Sage here: `f.subs(0)` is `f`, unchanged, for `f` in `Qp(5)['x']`.
- **Powers modulo 6.**  The text of Sage's power has terms `0*u^2*v` without a sign before them and does not parse.
- **Order of coefficients.**  `f < g` and `g < f` cannot both hold.  Sage compares the leading coefficients in the
  generator `a` only; where these are equal, the next ones decide here.
- **Quotients of `ZZ[x]` and `GF(7)[x]`.**  Reduction modulo 7 is a ring map from `ZZ[x]/(x^3 + 2)` to
  `GF(7)[x]/(x^3 + 2)`.  There is none the other way: 7 is zero in the second ring and not in the first.  So a sum lies
  in the second, where `5 + 3 = 1` and `5 + 2 - 7 = 0`.  Sage gives that ring for the sum in the other order.
- **Quotients over `GF(7)` and `GF(49)`.**  `GF(7)` is contained in `GF(49)` and the modulus is the same, so `w` maps
  to `v`, and `v + c*v = (c + 1)*v`.
- **Quotients with coprime moduli.**  `x^3 + 2` and `x^2 + 1` generate the unit ideal of `GF(7)[x]`, so the only ring
  that both quotients map to with `x` going to `x` is the zero ring.  There all elements are equal, `1 == 0` too; for
  `ZZ[x]/(x^3 + 2)` and `ZZ[x]/(x^2 + 1)` Sage itself has `False` and `TypeError`.
- **Quotients over `Z/6` and `Z/14`.**  There is no ring map from `Z/14` to `Z/6` (14 is not a multiple of 6) or back;
  both map to `Z/2`, where the sum is `2*w = 0`.  Sage has `a == b`, but `a + b` and `b + a` with different parents.
- **Quotients with a common factor.**  Both rings map to `GF(7)[x]/(x + 1)`, and `a` and `b` go to `x`.  Equality is
  symmetric.
- **A number and a fraction.**  `QQ(x)` is contained in `QQ(s)(x)` and so is `s`; `s*(1/x)` is the quotient `s/x`,
  which Sage has.
- **Ideals of a field.**  An ideal with a nonzero element is the whole field, so `x` and `1` are in it.
- **Products of ideals of two rings.**  A product of ideals is generated by the products of their generators, and
  these lie in the ring where the two rings meet: `QQ[x,y]` for `ZZ[x,y]` and `QQ[x,y]`, `GF(7)[x,y]` for `ZZ[x,y]` and
  `GF(7)[x,y]`.  Multiplication is commutative there, so `I*J = J*I`.  Sage's product is in the ring of the left factor, though there is no ring map from `QQ` or `GF(7)` to `ZZ`:
  `x + 1` and `x + 8` are equal in `GF(7)[x,y]`, but `I*(x + 1)` and `I*(x + 8)` are different ideals of `ZZ[x,y]`.
- **The remainder of a number.**  `1/2 = 0*x + 1/2`, and no term of `1/2` is divisible by the leading term of `x`, so
  `1/2` is its remainder.  Sage has this for an integer; for other numbers it tries to convert `x` to the number's ring.
- **A ring with no variables.**  `QQ[]` is `QQ`, which is contained in `QQ[s,t]`, the ring of `t*(1/5)` in Sage too.
  There is no ring map from `QQ` to `GF(7)`.
- **Quotients divided by each other.**  In the ring where the two meet `w + 2` is a unit: `(w + 2)*(2 - w) = 4 - w^2
  = 5`.  Over `QQ` that gives `w/(w + 2) = w*(2 - w)/5 = (2*w + 1)/5`, and over `GF(7)`, where `1/5 = 3`, it is `6*w +
  3`.  In the same way `(w + 1)*(1 - w) = 2`, so `w/(w + 1) = (w + 1)/2`.
- **Division of nested polynomials.**  `QQ(s)[x][y]` contains both operands, and the quotient is in its field of
  fractions.  Sage finds this ring for the product.
- **`lcm` over `QQ(s)`.**  `x + z` and `s/X` are in the fraction field of `QQ(s)[x,y,z]`, where the lcm is the lcm of
  the numerators over the gcd of the denominators, `(x + z)*s/1`.
- **`Z/7`.**  This is the field `GF(7)`, where Sage has these answers; `4 = -3` there.
- **Names, not places.**  Sage maps `QQ[x][y]` to `ZZ[y,x]` and `QQ[x,y]` to `Q` by name; under the same rule `y` is `y`
  and `x` goes to `w` for `QQ[y,x]`.
- **Division by a unit.**  `5*5 = 25 = 1` modulo 6, so `1/5 = 5` and `5*(x + 3) = 5*x + 15 = 5*x + 3`.  Sage's
  `(x + 3)*(1/Zmod(6)(5))` gives the same.

Basis: the project's rule to keep an answer that is proved right where Sage's is wrong.  Pinned by
`test/sage-polynomial-deviations.test.ts`.

## The default Cayley graph of a subgroup

For `T = SymmetricGroup(4)` and `H = T.subgroup([T((3,4)), T((1,2))])`, Sage 10.10's `H.cayley_graph()` stops with an
internal `AttributeError` (no attribute `cartan_type`), although `PermutationGroup([(3,4),(1,2)]).cayley_graph()`
works. Sagebrush gives the graph on the subgroup's own generators, the same graph as for that group. With
`generators=` both give the same answer.

Ruling: December 22, 2026 (an accidental internal error is not a convention). Pinned by `test/group-algebra.test.ts`.

## The edges of a graph, cuts and spanning trees

`G.edges()` follows the graph, as Sage's does: after `G.add_edge(0, 1)` a list of edges that was taken before has the new
edge, and `(1, 0)` is in `G.edges(labels=False)` if `(0, 1)` is. It differs from Sage 10.10 where programs would lose
something: it still equals the list of the same edges and has a list's methods (once it is changed itself it follows
the graph no more), and `in` agrees with what the list has (Sage: the edge `(0, 1)` is "in" `D.edges(vertices=[1])`,
whose list doesn't have it).

A loop over the edges of a graph that changes on the way meets each pair of ends that it began with as the graph has it
when its turn comes: not at all once deleted, with its present label, and as many times as there are parallel edges.
A loop over a sorted list keeps its order and what was in it. Both are as in Sage, whose loop also meets edges between
other vertices that are added during it, so that one that adds edges need not end. Of parallel edges with labels in
whose midst the loop is, ours goes on with those that are still there (Sage: `KeyError`), and after `G.relabel()` with the
edges whose ends still exist (Sage ends the loop). Where a label is a list
and is changed itself, a sorted `G.edges(sort=True)` that was taken before keeps its order until the graph changes.
`G.subgraph([0, 7], edges=[])` has no vertex 7 if the graph has none (Sage: it has one).

`min_spanning_tree` takes the lightest of parallel edges (Sage: the one that was added first, so its tree isn't
minimal). `edge_connectivity` counts no loops (Sage gives 2 for the path 0, 1, 2 with loops at 0 and 2, where one edge
is enough). A vertex named `None` is a vertex like another (Sage: a path that has one gets the diameter `+Infinity`).
The rows are in `sage-tests/test_graph_live_edges_own.sage`,
`sage-tests/test_graph_live_edges_more_own.sage` and `sage-tests/test_graph_live_edges_loops_own.sage`.

An edge of weight NaN is as if it weren't there, whatever the order of parallel edges and the algorithm. `periphery` and
`center` with `algorithm='DHV'` compare rational weights as they are (Sage: their sums as doubles, which tell equal
distances apart). If an undirected edge of negative weight can be reached there are no shortest walks, and distances by
weight are a `ValueError` (Sage: in a graph that isn't connected, numbers that aren't distances). `wiener_index` and
`average_distance` of a graph that isn't connected are `+Infinity`, also with negative weights (Sage: that or a
`ValueError`, depending on the edges). A loop changes neither a perfect matching nor the connectivity (Sage: it does with
`algorithm='LP'` and in `vertex_connectivity`).

`plot(color_by_label=True)` gives the colours of the rainbow to the labels in their order, and draws the edges in the
order of `edges()`; Sage has another order for both, which its manual doesn't give. The rows are in
`sage-tests/test_graph_weights_searches_own.sage`.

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

## Real and imaginary parts of constants

`real_part()` and `imag_part()` of a constant are written out where there is a closed form that serves as well as a double: it is known to be real, `float()` is right to 2e-15, `RIF()` encloses it, and comparisons with the doubles beside it are decided. Otherwise it stays `real_part(...)` or `imag_part(...)`, as in Sage, and its sign, its order among other numbers and its value to any number of digits are known all the same.

| Input | Sage 10.10 | Sagebrush | Why |
|---|---|---|---|
| `arctan(1+I).real_part()` | `real_part(arctan(I + 1))` | `-1/2*arctan(2) + 1/2*pi` | The same number, written out |
| `arcsin(1/3).real_part()` | `real_part(arcsin(1/3))` | `arcsin(1/3)` | A real number is its own real part |
| `sqrt(1-sqrt(2)).real_part()` | `sqrt(abs(-sqrt(2) + 1))*cos(1/2*arctan2(0, -sqrt(2) + 1))`, whose `float()` is `3.94...e-17` | `0` | The square root of a negative number is imaginary |
| `float((10^16*arctanh(1/10^16)).real_part())` | `1.1102230246251563` | `1.0` | The value is $1 + 3.3 \cdot 10^{-33}$ |
| `float(log(1+1/10^20).real_part())`, `float(sin(pi+1/10^20).real_part())` | `0.0`, `1.2246467991473532e-16` | `1e-20`, `-1e-20` | $\log(1+t) = t + O(t^2)$ and $\sin(\pi+t) = -t + O(t^3)$ |
| `arcsin(1/3).is_real()`, `arccosh(2).is_real()` | `False` | `True` | $\lvert 1/3 \rvert \le 1$ and $2 \ge 1$; Sage gives `True` for `real_part(...)` of them |
| `bool(cos(1/10^50) < 1)` | `False` | `True` | $\cos t < 1$ for $0 < t < 2\pi$ |

Pinned by `test/sage-deviations.test.ts` and `sage-tests/test_exact_parts.sage`.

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


## Roots that Sage rounds below its own precision

For a root far below 1 that is exactly representable in the target field, Sage 10.10's `roots(RR)` and `roots(CC)` return 0.0: an accuracy loss, more than Sage's own working precision away from the true root. Sagebrush returns the correctly rounded root.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `x = QQ['x'].gen(); (x - QQ(1)/2**125).roots(RR)` | `[(0.000000000000000, 1)]` | `[(2.35098870164458e-38, 1)]` |
| the same with `CC` | `[(0.000000000000000, 1)]` | `[(2.35098870164458e-38, 1)]` |

The proof: $2^{-125}$ is exactly representable in `RR` (53-bit), and it is the polynomial's only root.

Ruling: December 21, 2026 (project ruling), as a general rule: where Sage's numeric answer is wrong by more than its own working precision, Sagebrush returns the correct value and records the case here as an intentional divergence, with the exact value as proof, not as a mismatch. Found by the algorithm-atlas audit of area 3. Pinned by the example in `lib/_sage_poly.py` (`Polynomial.roots`).

## Inverses modulo a polynomial with rational coefficients

`f.inverse_mod(m)` over GF(q)[x], q not a prime, converts a modulus over QQ into the ring first. (Over a prime field Sage refuses a modulus with a denominator, and so does Sagebrush.) For a modulus with a denominator, Sage 10.10 returns 0 even when `f` has a nonzero inverse, or none.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `f = x^3 + 2*x + 1` over GF(49), `f.inverse_mod(q/3 + 1)` with `q = QQ['x'].gen()` | `0` | `5` |
| the same over GF(8) | `0` | `ArithmeticError: element is non-invertible` |

**Proof.** Over GF(49), 1/3 = 5, so the modulus is 5*x + 1, whose root is x = 4. Since f(4) = 64 + 8 + 1 = 3 in GF(7), the inverse is 1/3 = 5, and 5*f - 1 is divisible by the modulus. Zero can't be an inverse modulo a polynomial of positive degree. Over GF(8), 1/3 = 1, so the modulus is x + 1, and f(1) = 1 + 0 + 1 = 0: f is divisible by it and has no inverse. The first case is pinned by a doctest of `inverse_mod`.

## A series at a series over a ring that maps to its coefficients

`f(x)` with `f` over `GF(7)` and `x` over `ZZ` (or the other way around) is the value over `GF(7)` with both taken there first. Sage 10.10 looks at `x` before it is reduced, and so it refuses some values and gives others to a lower precision than is known. With `r`, `s` the generators of `ZZ[['t']]` and `GF(7)[['t']]`:

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `(1 + s + O(s^3))(7 + r)` | `ValueError` | `1 + t + O(t^3)` |
| `(s^-1)(7 + r)` | `ValueError: constant term 7 is not a unit` | `t^-1` |
| `(1 + s + O(s^3))(7*r + r^2)` | `1 + t^2 + O(t^3)` | `1 + t^2 + O(t^6)` |
| `(1 + 7*r + r^2 + O(r^3))(s)` | `1 + t^2 + O(t^4)` | `1 + t^2 + O(t^3)` |
| `(1 + s + O(s^3))(7*r)` | `1 + O(t^3)` | `1` |
| `(1 + s^-1)(3)` | `TypeError` | `6` |
| `(1 + s^-1 + O(s^3))(y)`, `y` the generator of `ZZ['t']` | `TypeError` | `t^-1 + 1 + O(t^3)` |
| `(1 + s^-1)(7*r)`, `(1 + s^-1)(7)` | `TypeError` | `ZeroDivisionError` |
| `(v^-1/2)(7*r)`, `v` the generator of `LaurentSeriesRing(QQ, 't')` | `TypeError` | `1/14*t^-1` |

The proof: reduction is a continuous ring map $\varphi:\mathbb{Z}[[t]]\to\mathbb{F}_7[[t]]$, and an operation between the two rings takes place in $\mathbb{F}_7[[t]]$ (in Sage as well: `(1 + s)(7 + r)` is `1 + t` there). So $f(x)=f(\varphi(x))$, with $\varphi(7+t)=t$ and $\varphi(7t+t^2)=t^2$, and $f=1+s+O(s^3)$ at $t^2$ is $1+t^2+O(t^6)$. In the last row Sage's answer is wrong: $1+7r+r^2+r^3$ is one of the series that $1+7r+r^2+O(r^3)$ stands for, and its value is $1+t^2+t^3$, which `1 + t^2 + O(t^4)` excludes.

The new rows are the same rule: $\varphi(7t)=0$ and $\varphi(7)=0$, where a series without negative powers has its constant term as its value and one with a pole has none; $3$ is a unit of $\mathbb{F}_7$ with inverse $5$; and $7t$ has the inverse $\tfrac17t^{-1}$ in $\mathbb{Q}((t))$, the ring where the two meet.

Where the common ring has nilpotents, a Laurent series $x^v u(x)$ with $v>0$ is the product of $\varphi(x)^v$ and $u(\varphi(x))$, whose precision can be higher still, as $\varphi(x)^v$ may start later than $v$ times $\varphi(x)$ does.

Pinned by the examples in `lib/_sage_series.py` (`Series.__call__`) and by `sage-tests/test_series_common_parent2` and `test_series_common_parent3`.

## Exponents and residues that Sage fails on by accident

An exponent equal to an integer or a rational number has one meaning whatever its type, and Sagebrush keeps the power
where Sage 10.10 raises an error for the type alone. A conversion is exact, or it is refused.

| Input | Sage 10.10 | Sagebrush | Why Sagebrush's is right |
|---|---|---|---|
| `matrix(QQ, [[1, 2], [3, 4]])^SR(2)` | `ImportError` or `SystemError` | `[[7, 10], [15, 22]]` | It is the product of the matrix with itself. |
| `AA(2)^AA(2)` | `TypeError` | `4` | It is `AA(2)*AA(2)`. |
| `(1 + t)^Fraction(1, 2)` in `QQ[[t]]` | `AttributeError` | `1 + 1/2*t - 1/8*t^2 + ...` | Its square is `1 + t`, and it equals `(1 + t)^(1/2)`, which Sage gives. |
| `Zp(5)(2)^QQ(3)` | `NotImplementedError` | `3 + 5 + O(5^20)` | It is `Zp(5)(2)^3`, which Sage gives. |
| `GF(49, 'a')('1/2')` | `0` | `4` | `2*4 = 1` in GF(7), and Sage's `GF(49, 'a')(1/2)` is `4`. |
| `ZZ['x']([1, 2])/Mod(5, 6)` | `TypeError` | `4*x + 5` over Z/6Z | `5*5 = 1` in Z/6Z, and Sage's `ZZ['x']([1, 2])*Mod(5, 6)^-1` is `4*x + 5`. |
| `QQ(Decimal('1.5'))` | `TypeError` | `3/2` | `15/10 = 3/2` exactly. `ZZ(Decimal('1.5'))` is refused, as in Sage. |
| `xgcd(Mod(3, 17), 20)` | `AttributeError` | `(1, 6, 0)` in Z/17Z | `6*3 + 0*20 = 18 = 1`. |
| `lcm([Mod(3, 10), Mod(4, 10), Mod(7, 10)])` | `AttributeError` | `84` | Sage's `lcm` of two elements of Z/nZ is that of the integers from 0 to n - 1 that represent them, an integer: `lcm(Mod(3, 10), Mod(4, 10))` is `12`. A list's is that of all its representatives, in any order. |
| `lcm(4r, GF(7)(3))` | `12` | `1` | Sagebrush doesn't tell a Python `int` from an `Integer`, and Sage's `lcm(4, GF(7)(3))` is `1`. |
| `valuation(Mod(6, 12), Mod(2, 4))` | `TypeError` | `1` | `6 = 2*3`. Sage gives `1` for `Mod(2, 6)` and `Mod(2, 24)`. |
| `valuation(Mod(6, 12), 6)`, and with `Mod(6, 18)` in place of 6 | `+Infinity` | `1` | `I = {0, 6}`, the ideal of `Z/12Z` that 6 generates, contains 6, and `I^2 = {0}` does not. Sage gives `1` for the same question at `Mod(2, 4)` and `Mod(2, 6)`. |
| `valuation(Mod(3, 9), Mod(3, 6))` | no answer: it doesn't return | `1` | The same: 3 is in `(3)`, and `(3)^2 = (0)` in `Z/9Z`. |
| `valuation(Mod(4, 8), Mod(2, 8))` | `TypeError` | `2` | `4 = 2^2` is in `(2)^2` and not in `(2)^3 = (0)`. Sage gives `2` for `valuation(Mod(4, 8), 2)`. |
| `gcd(x + 1, Mod(2, 6))`, `x` in `ZZ['x']` | `1` | `NotImplementedError` | `3*x + 1` divides both over Z/6Z, `(3*x + 1)*2 = 2` and `(3*x + 1)*(4*x + 1) = x + 1`, and it is no unit: modulo 2 it is `x + 1`. |
| `factor(Mod(4, 7))` after `GF(7)` or `Zmod(7).is_field()` | `4` (a `TypeError` in a new session) | `TypeError` | The answer doesn't depend on what the session did before. `factor(GF(7)(4))` is `4` in both. `is_squarefree(Mod(4, 7))`, a `TypeError` in a new session of Sage, is `True` always: 4 is a unit. |
| `is_square(-s^2*t^2)`, `s` and `t` in `GF(5)['s,t']` (also over `GF(13)`, `GF(17)`) | `False` | `True` | It is `(2*s*t)^2`. Sage gives `True` for `-s^2` and `-s^4`. |
| `is_square(-(x + 1)^4)`, `x` in `RR['x']` | `True`, with the root `0` | `TypeError` | Rounding would decide. Over an inexact ring only a constant is decided. |
| `is_square(SR(oo))` | `True` | `NotImplementedError` | Sagebrush has one `oo`, which is `SR(oo)` too, and Sage refuses `is_square(oo)`. |

Pinned by `test/sage-exponents-residues.test.ts`.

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

For a nonsquare, `sqrt(all=True)` raises Sage's `NotImplementedError` (roots in extensions) where Sage does: modulo a
prime power $p^e \ge 10^4$ ($e = 1$ included), modulo a prime $p > 100$ with $p \equiv 3 \pmod 4$, and modulo every
$n \ge 46341$. This agrees with Sage 10.10 on all 2,790 prime-power rows compared and on all 797 composite rows outside
$10^4 \le n < 46341$. For composite $n$ in that range Sage raises for some rows and returns `[]` for others;
Sagebrush returns `[]`. `sqrt(all=True)` refuses to list more than $2^{22}$ roots. `is_square()` agrees with Sage.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `Mod(3295473920, 2^32).sqrt()` | `1826622064` | `52426128` |
| `Mod(63, 2*3^9).sqrt()` | `13647` | `525` |
| `Mod(18, 7^4*9).sqrt()` | `6498` | `705` |

The guarantee is $r^2 \equiv a \pmod n$, and the tests check it. Ruling: December 22, 2026 (match Sage's choice where
its rule is determinable from its outputs, else record it here). Pinned by `test/sqrt-mod-pe.test.ts`.

## The nth root modulo n

`Mod(a, n).nth_root(k, all=True)` lists the same roots as Sage 10.10, in the same order, on all 53,178 rows compared: every
residue modulo each $n \le 129$, and residues modulo prime powers and composites up to 2401, $|k| \le 147$.
When $a$ has several roots, `nth_root(k)` gives one of them, and Sage's own choice is not fixed: `Mod(1, 7).nth_root(3)` is `4`
in the first call of a session and `2` in later ones, and `Mod(1, 7^30).nth_root(3)` gave two different roots in two runs.
Sagebrush always gives the same one, which differed from Sage's in 16 of those rows.

The guarantee is $r^k \equiv a \pmod n$. Pinned by `sage-tests/test_zmod_nth_root_large`.

## Exact answers where Sage 10.10 gives none, or one that is not right

Sagebrush gives the answer that can be proved, and Sage 10.10 gives an error, an unfinished result or a wrong value:

| Input | Sage 10.10 | Sagebrush | Why ours is right |
|---|---|---|---|
| `f = AA['t'].gen()^2 - 2; g = f.change_ring(QQbar); f == g, g in {f}, len({f, g})` | `(True, False, 2)` | `(True, True, 1)` | Equal objects must have equal hashes, so a set holds one of them |
| `t = AA['t'].gen(); pow(t, -2, t^2 + 1)` | `1/t^2` | `-1` | $t^2 \equiv -1$ modulo $t^2+1$, so $t^{-2} \equiv -1$; Sage's value isn't reduced |
| `AA(1/10) < 0.1, AA(1/10) == 0.1` | `(False, True)` | `(True, False)` | The double 0.1 is a little more than 1/10. Sage rounds 1/10 first; here order, `==` and `hash` all use the exact values, so sorting is consistent |
| `AA(2) < oo, AA(2).sqrt() < pi` | `(True, 1.414213562373095? < pi)` | `(True, sqrt(2) < pi)` | The same relation, true in both; a square root is written as a root |
| `QQbar(0)^RR(1.5)` | `NaN + NaN*I` | `0.000000000000000` | $0^{3/2} = 0$; Sage gives 0 too for `AA(0)^RR(1.5)` |
| `(SR(1+I) + QQbar(3)).parent()` | `Symbolic Ring` | `Algebraic Field` | The same number, 4 + I, exact; `I` is in the Symbolic Ring here, and `I + QQbar(3)` is in the Algebraic Field in both |
| `AA(2)^I, QQbar(2)^(1+I)` | `TypeError` | `(2^I, 2^(I + 1))` | `I` is in the Symbolic Ring here, where these powers have a value: Sage gives the same ones for `AA(2)^SR(I)` and `2^I` |
| `(RR['t'].gen()/AA(1/49))[1] == 49, (RealField(5)['t'].gen()/AA(1/11))[1]` | `(False, 10.)` | `(True, 11.)` | The quotient is exact and rounded once; Sage rounds the divisor, inverts and rounds again, and $t/(1/49)$ is $49t$ |
| `bool((-1)^(1/3) < QQbar(2))` | `True` | `False` | A nonreal constant that isn't such a sum has no order here, as `sqrt(-2)` and `sqrt(2) + sqrt(3)*I` in both |
| `EllipticCurve('960d1').rank_bounds()` | `(0, 2)` | `(0, 0)` | The rank is 0 in both; ours is the tighter true bound |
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

With `w = SR.var('w')`, `QQ[sqrt(-2)]['w'](I*sqrt(2)*w)` is `a*w` in Sagebrush and a `TypeError` in Sage 10.10, which does
convert `sqrt(-2)*w`, the same expression here (pinned by `sage-tests/test_polyconv_deviations.sage`).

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
| `codes.BCHCode(F, 8, 2, primitive_root=a) == codes.BCHCode(F, 8, 3, primitive_root=a)` over `F.<a> = GF(9)` | `True` | `False` | Their dimensions are 7 and 6, in Sage too. BCH codes are equal here if Sage's condition holds (the same length, offset, jump size and primitive root) and their base fields and defining sets are the same |
| `R.vector_form_of_matrix(matrix(F, 1, 0)).base_ring()` for a rank metric code `R` over `F = GF(4, 'a')` | `Integer Ring` | `Finite Field in a of size 2^2` | The vector is in $F^0$, over $F$, as it is over $F$ for every matrix with columns |
| `(RR(-2)^RR(0.5)).imag().sign_mantissa_exponent()` | `(1, 6369051672525772, -52)` | `(1, 6369051672525773, -52)` | $\sqrt 2 \cdot 2^{52} = 6369051672525772.5\ldots$, so the second is nearer; Sage's own `RR(2).sqrt()` has it |
| `assume(a == 0); integral(exp(a*x), x)` | `e^(a*x)/a` | `x` | Under the assumption the integrand is 1, and Sage's answer divides by 0 (`cos(a*x)` too) |
| `assume(a == b); integral(1/((x - a)*(x - b)), x)` | `log(-a + x)/(a - b) - log(-b + x)/(a - b)` | `1/(b - x)` | The integrand is $1/(x-b)^2$ there, and Sage's answer divides by 0 |
| `f(x) = x^2; f.integral(x, a=0, b=1)` | `TypeError` | `1/3` | Sage takes both bounds by keyword for `(x^2).integral(x, a=0, b=1)`, and by position for `f` |
| `integral(1/x, x, 0, 1, 'sympy', True)` | `+Infinity` | `integrate(1/x, x, 0, 1)` | SymPy's answer for a divergent integral. Sagebrush has one integrator under every algorithm name, and leaves the held integral here |
| `N(integral(1/sqrt(sin(x)), x, 0, 1))` | `2.0348052978696725` | `2.0348053192075...` | $\int_0^1 dx/\sqrt{\sin x} = 2.03480531920757\ldots$; one adaptive rule loses digits at a singular end |
| `N(integral(1/(1 + (x - 1000)^4)/(1 + log(x)), x, 1, oo))` | `2.2344166484561563e-09` | `0.28091937172...` | The peak at 1000 has area $\pi/\sqrt 2/(1 + \log 1000) \approx 0.281$; one adaptive rule passes over it |
| `N(integrate(exp(-x^2)*log(x), x, 4, oo))` | `1.9333882383505243e-08` | `1.93338823005500...e-08` | The integral is $1.933388230055007\ldots \cdot 10^{-8}$; one adaptive rule on the half line stops after 8 digits |
| `integrate(exp(-x^2)*log(x), x, 9, 11).n()`; from 4 to 5 | `-4.44089209850063e-16`; `1.93316631591500e-8` | `8.07801862686910e-37`; `1.93316636034285e-8` | The integrals are $8.07801862686909\ldots \cdot 10^{-37}$ and $1.93316636034284596\ldots \cdot 10^{-8}$; the two values of the antiderivative cancel |
| `integrate(sin(sin(x)), x, 0, 2).n(100)`; `RealField(100)` of the integral | `1.247056058244003`; `1.2470560582440028962736278118` | `1.2470560582440029248838921341`, both | The integral is $1.24705605824400292488389213407\ldots$. Sagebrush computes the digits asked for by the double exponential rule, twice, and gives them only if the two runs agree |
| `integrate(abs(x - 1/3), x, 0, 1, hold=True).n(100)` | `0.2777777884071923` | `NotImplementedError` | The integral is $5/18 = 0.2777\ldots$, and 100 bits were asked for. The rule doesn't bring them for an integrand with a kink inside, and says so |

In one more case both answers are right: over `GF(9, 'a')` with modulus $x^2 + 1$, `multiplicative_generator()` is
`2*a + 2` in Sage and `a + 1` in Sagebrush. Each has order 8, and a generator isn't unique.

Ruling: December 22, 2026 (where the reference is provably wrong, Sagebrush keeps the right answer). Pinned by
`test/sage-deviations.test.ts`.

## Orders that contradict themselves

An order says at most one of $a < b$, $a = b$ and $a > b$. Sage 10.10 says $a < b$ and $b < a$ of a complex
number with a NaN part and another number, so a sorted list depends on how it was given:

- **A complex number with a NaN part.** Sagebrush gives `False` for all four when that part is reached, as both give for a
  real NaN. (Sage calls `CC(0, RR('NaN')) <= CC(0)` and its reverse `True`.)

Elements of a number field without a real embedding, and polynomials with such coefficients, follow Sage: two that differ
by more than a rational number are each greater than the other. A coefficient that differs by a rational number decides by
that number, as for the elements, where Sage calls the two polynomials each greater than the other as well.

Here `n` is `CC(RR('NaN'))`.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `n < 0, 0 < n` | `(True, True)` | `(False, False)` |

Ruling: December 22, 2026 (where the reference is provably wrong, Sagebrush keeps the right answer). Pinned by
`test/sage-deviations.test.ts`.

## Symbolic ranges whose length has to be simplified

`srange` and `[a..b]` count their steps first: (stop - start)/step, rounded up. With a symbolic end Sage 10.10 takes the float
of that quotient as it stands, and stops if a variable is still in it. Sagebrush simplifies the quotient first, as a rational
function, so a range of three steps isn't refused for the way its ends are written. A length that does depend on a variable is
a `TypeError` in both.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `len(srange(x*(x + 1), 4*x^2 + 4*x, x^2 + x))` | `TypeError` | `3` |
| `srange(0, x)` | `TypeError` | `TypeError` |

Pinned by `test/sage-deviations.test.ts`.

## Divergent sums of powers, and relations nobody has decided

`sum(1/k^x, k, 1, oo)` is `zeta(x)` with `assume(x > 1)`, and `ValueError: Sum is divergent.` with `assume(x < 1)`, where
Sage 10.10 leaves both sums as they are: the sum of $1/k^s$ diverges for every real $s \le 1$. With
`assume(x, 'rational')`, `solve(x == pi + e, x)` is `[x == pi + e]` (Sage: `[]`): nobody knows whether $\pi + e$ is
rational. `(log(1/4)/log(2)).is_integer()` is `True` (Sage: `False`), since it is $-2$. The rows are in
`sage-tests/test_symbolic_answers_own.sage`.

## Functions of inverse functions

`sin(arccos(x))` is `sqrt(-x^2 + 1)` and `cos(arctan(x))` is `1/sqrt(x^2 + 1)`, as in Sage 10.10. Of `arccot(x)`,
`arcsec(x)` and `arccsc(x)` Sage's forms have the wrong sign for a negative `x`: it gives `tan(arcsec(-2))` as `sqrt(3)`,
where arcsec(-2) is $2\pi/3$ and the tangent is $-\sqrt3$. Sagebrush writes `x*sqrt(-1/x^2 + 1)`, right for every `x`,
and Sage's `sqrt(x^2 - 1)` with `assume(x > 0)`. `sin(arccot(x))` and `cos(arccot(x))` stay as they are, because
`1/(x*sqrt(1/x^2 + 1))` has no value at 0, where they are 1 and 0. Sage's `csch(arcsinh(x))`, `1/sqrt(x^2 - 1)`, is wrong everywhere: it is
`1/x`. On the cuts of `arccosh` and `arctanh`, where the number that `arccosh(-2).n()` gives isn't the principal value,
`sinh(arccosh(-2))` stays as it is. The rows are in `sage-tests/test_symbolic_identities_own.sage`.

## Equations and sums without a value

`solve(abs(x - a)/sqrt(x - a) == 0, x)` is `[]`: at `x == a`, which Sage gives, the left side is 0/0. The sum of
`1/k^(1 - abs(x)^2)` over all positive integers `k` is a `ValueError`, since it diverges for every complex `x`; Sage
gives it back. The rows are in `sage-tests/test_symbolic_followup_own.sage`.

## Gamma and zeta beside a pole

`gamma(-1 + 1/10^20).n(100)` is `-1.0000000000000000000042278434e20` ($-1/h - (1 - \gamma)$ for $h = 10^{-20}$). Sage
10.10 rounds the argument to the precision asked for, which loses its distance to the pole: `-1.00000000002226...e20`,
and `NaN` at 53 bits. An exact argument is evaluated here with the bits that this distance takes.

Sums, products, integer powers and parts of `gamma` and `zeta` of exact arguments, and exp, sin, cos, arctan and log of
such real numbers, are evaluated at more than 53 bits with an error bound, in more and more bits until the bound proves the
digits asked for. `(10^250*(zeta(3) - zeta(3 + 10^-250))).n(100)` is `0.19812624288563685333068182150` (Sage: 0). Where no
precision settles it, as for `gamma(1/3)*gamma(2/3) - 2*pi/sqrt(3)`, which is 0, the answer is a `NotImplementedError`
(Sage: `-3.155...e-30`). If only one part of a complex number stays undecided, it is shown as it came out. The other
functions without an enclosure (erf) have no such bound.

## Limits of a power whose base can be negative

With `assume(abs(a) < 1)`, `limit(a^x, x=oo)` is 0. At `-oo` there is no limit for a negative `a` or for 0: a `ValueError`, as
in Sage. With `assume(a > -1, a < 0)` Sage gives the unsigned `Infinity` at `-oo`; Sagebrush refuses that too.

## Geometric series with a variable in the ratio: the formula, for a ratio below 1 in size

`sum(x^k, k, 0, oo)` is `-1/(x - 1)`. **This is the sum only where `abs(x) < 1`**; elsewhere the series has none. Sage
10.10 asks whether `abs(x) - 1` is positive (a `ValueError`) unless the assumptions tell. Sagebrush gives the formula
without a question, with no assumption as with one that doesn't decide it (`assume(x > 0)`, `assume(x < 1)`): the
condition is the reader's, and `assume(abs(x) < 1)` states it. It is not given where the assumptions show that there is
no sum: `assume(x > 1)`, `assume(abs(x) >= 1)`, `assume(x, 'real')` for `sum(exp(I*k*x), k, 0, oo)`, whose ratio has
size 1, or `assume(x^2 == 4)` for the ratio `x + 1` are `ValueError: Sum is divergent.` Where it depends on the value
that is taken, `assume(x^2 == 4)` for the ratio `x/3 + 1`, the sum stays as it is. The rows are in
`sage-tests/test_symbolic_review_own.sage`.

## Ranges: no number before the end is lost, and list and iterator agree

A range has the numbers start + k step before its end, and the end itself if a step comes within the tolerance (1/100000 step) of
it. The count is exact, also where the end is as far past a number as the tolerance is wide. `[a,b..c]` and the iterator
`(a,b..c)` give the same numbers.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `srange(0, 1.00001)` | `[0.000000000000000]` | `[0.000000000000000, 1.00000000000000]` |
| `srange(0, 1.1, endpoint_tolerance=0.1)` | `[0.000000000000000]` | `[0.000000000000000, 1.00000000000000]` |
| `list(ellipsis_iter(1, Ellipsis, 5, 9))` | `[1, 2, 3, 4, 5]` | `[1, 2, 3, 4, 5, 9]` |
| `list(ellipsis_iter(1, 2, 3))` | `[1, 2]` | `[1, 2, 3]` |
| `list(ellipsis_iter(2, Ellipsis, 2, Ellipsis, 4))` | `[2, 2, 3, 4]` | `[2, 3, 4]` |
| `ellipsis_range(1, 2, oo)` | `[A positive finite number, A positive finite number, +Infinity]` | `[1, 2, +Infinity]` |
| `ellipsis_range(1.0, Ellipsis, 3, 'x')` | `[1.00000000000000, 2.00000000000000, 3, 'x']` | `[1.00000000000000, 2.00000000000000, 3.00000000000000, 'x']` |
| `ellipsis_range(QQbar(1/2), Ellipsis, 3)` | `ValueError` | `[1/2, 3/2, 5/2]` |
| `ellipsis_range(1, Ellipsis, None)` | `[0, 1]` | `TypeError` |
| `[0*v, v..2*v]` for `v = vector(GF(3), [1, 0])` | `[(0, 0), (1, 0)]` | `[(0, 0), (1, 0), (2, 0)]` |

Pinned by `test/sage-deviations.test.ts`; the last row by `sage-tests/test_range_tolerances`.

## The denominator of a symbolic matrix is least

`matrix(SR, rows).denominator()` in Sage depends on how each entry is written, and on the order in which one run
stores its terms. The result can contain a factor that no entry needs. Sagebrush reduces each entry to a fraction
over a polynomial ring and takes the least common multiple. It prints Sage's form when that form has the least
value, up to a constant factor, and the factored form otherwise.

| Entry | Sage 10.10 | Sagebrush |
|---|---|---|
| `exp(x)/(exp(-x) + 1)` | `(e^(-x) + 1)^2/(e^x + 1)` | `e^(-x) + 1` |
| `3/(x*y + x)/(x + 1) + (2 - y)/3 - 3*(2*x + 2)` | `3*(x*y + x)^2*(x + 1)/(x*(y + 1))` | `3*(x*y + x)*(x + 1)` |
| `1/(x*(x + 1) - x^2 - x)` (a division by zero) | `0` | `ZeroDivisionError` |
| `1/((x+I)*(x-I)), 1/(x^2+1)` | `ValueError` | `x^2 + 1` |

Functions, roots and powers with a symbolic exponent count as variables of their own, so `e^x` and `e^(2*x)` are
independent, as in Sage. Several entries with roots are combined by Sage's rule, which gives `sqrt(x)` for
`[1/sqrt(x), 1/x]`.

Ruling: December 22, 2026 (the value comes first, the printed form second). Pinned by the doctest of
`Matrix.denominator` in `lib/_sage_matrix.py`, and the values by `sage-tests/test_sr_denominator_sums.sage`, which
compares random nested entries with fractions over `QQ[x,y]`.

## Modular forms: equal forms and forms of other levels

| Input | Sage 10.10 | Sagebrush | Why |
| --- | --- | --- | --- |
| `f == h`, with `f = CuspForms(11).0`, `h = Newforms(11)[0]` | `False` | `True` | Sage has `h == f`. They are the same form, and equality is symmetric. |
| `CuspForms(2, 2)(CuspForms(44, 2).basis()[-1])` | `0` | `ValueError` | The form is not 0. Sage compares only up to the Sturm bound of level 2. Forms of levels M and N are equal when they agree to the Sturm bound of the least common multiple, a level both have. |
| `CuspForms(1, 12)(CuspForms(11).0)` | the form of weight 12 | `ValueError` | Nonzero forms of different weights are not equal. |
| `CuspForms(11).sturm_bound(CuspForms(23))` | `NotImplementedError` | `49` | The Sturm bound of level 253, the least common multiple: a form of one space and one of the other that agree to it are equal. It was 5, the larger of the two spaces' own bounds, which does not show that. Different weights, and different characters, are refused. |
| `CuspForms(11).0 + ModularForms(11).eisenstein_subspace().gen(0)` | `TypeError` | the sum, in `ModularForms(11)` | Both forms are in that space. |
| `CuspForms(11).q_expansion_basis()[0].prec()`, after `q_expansion_basis(9)` | `9` | `6` | The default precision depends on the space only, not on earlier calls. |
| `f(1/(10^18 + 9))`, with `f = EllipticCurve('11a1').modular_symbol()` | `7/10` | `1/5` | {0, 1/q} is the image of {0, oo} under [1, 0; q, 1], so the value depends on q modulo 11 only, and f(1/10) = 1/5 in both systems. The same for f((2^59 + 1)/(2^59 - 1)) on 37a1: `0` in Sage, `-1` here and at the equal value f(2/41). |
| `CuspForms(11, 1).hecke_polynomial(4)`, `ModularForms(2, 1).hecke_polynomial(4)` | `ValueError` | `1` | Gamma0(N) has no forms of weight 1, and the characteristic polynomial of the 0 by 0 matrix is 1, as Sage gives it for `CuspForms(1, 1)`. |
| `Cusp(-5).galois_action(5, 12)`, `Cusp(0).galois_action(11, 12)`, `Cusp(30).galois_action(2, 27)`, `Cusp(2/7).galois_action(1, 1)` | `-5/-7`, `0/-1`, `30/149`, `0` | `-5/17`, `12/11`, `30/41`, `2/7` | The same classes. The image of u/v is the class of u/(v t'), t t' = 1 modulo N (Stevens, Arithmetic on Modular Curves, section 1.3); where u and v t' have a common factor any v t' + k N prime to u will do, and here it is the one with the least k. At level 1 all cusps are equivalent and every t is 1, so the cusp stays; Sage prints Infinity or 0 there. |
| `T == 1 + 5*L.gen()`, with `T = CuspForms(11, 2, base_ring=GF(5)).T(1)` and `L = LaurentSeriesRing(ZZ, 'q')`; the same for `L(1)` and `LaurentSeriesRing(GF(5), 'q')(1)`, and from the left | `False` | `True` | T is the constant 1 of GF(5), and Sage has `GF(5)(1) == 1 + 5*L.gen()` and `matrix([[GF(5)(1)]]) == 1 + 5*L.gen()` True, as well as `T == 1 + 5*ZZ[['q']].gen()`; over QQ, `T == L(1)` is True in both systems. One rule holds here: an operator equals x when x is a constant at every level of its ring and that ring's constants map to the operator's field. |
| `Cusp(x*i)`, x = 1.23456789, i = 1 from `range(2)` | `111246778/90109891` | `123456789/100000000` | Sage tells a Python int from an Integer, and has the second value for `Cusp(x*1)`. In the browser and in the JavaScript command line both are one type, and the value for an Integer is given; the native command line answers as Sage. |

Pinned by `engine/py/test_modular_forms.py`, and from `sturm_bound` on by the doctests of `sturm_bound`, `eisenstein_subspace`,
`q_expansion_basis`, `hecke_matrix`, `_as_constant` and `EllipticCurveModularSymbol` in `lib/_sage_modular.py` and of `galois_action` in `lib/_sage_modsym.py`.

## The order of factorizations of ideals

`F < G` for factorizations of ideals of a number field is the order of the ideals' Hermite forms, as in Sage 10.10. It
is a `NotImplementedError` when the two ideals have the same least positive integer and the field's integral basis in
Sage isn't known: in degree 3 and more, and in degree 2 unless the polynomial is `x^2 + c`, or `x^2 + x + c` or
`x^2 - x + c` with a generator of index 1. Sage answers there too. `==` always answers.

Pinned by `sage-tests/test_ideal_factorization_order.sage` (the fields with an answer) and a doctest of
`lib/_sage_nf_ideal.py` (the refusal).

## Real numbers of cyclotomic fields are ordered by their value

In one cyclotomic field Sage 10.10 answers `False` to every `<` and `True` to every `>` between different elements, so for
$v=\cos(\pi/4)$ and $u=v+\frac12$ in `CyclotomicField(8)` both `v > u` and `u > v` hold. Sagebrush compares real elements by
their value under the field's embedding, $\zeta_n=e^{2\pi i/n}$, and the others by real part, then imaginary part, as `QQbar`
does. Pinned by `sage-tests/test_nf_embeddings_order.sage`, whose deviations file lists the rows.

## Ideals of polynomials over a ring of polynomials

`A.<s> = QQ[]; B.<x,y> = A[]`: the coefficients are polynomials in `s`, and `s` is no unit. Sage 10.10 computes no Groebner
basis over `A`, and its membership test answers `False` where it cannot decide. Sagebrush decides membership and equality in
`QQ[x, y, s]`, the same ring.

| Input | Sage 10.10 | Sagebrush | Reason |
| --- | --- | --- | --- |
| `x in B.ideal(x, y)` | `False` | `True` | `x` is a generator. |
| `s*x*y in B.ideal(s*x)` | `False` | `True` | It is `y` times the generator. |
| `x in B.ideal(s*x)` | `False` | `False` | `1/s` is not in `A`. |
| `B.ideal(x) == B.ideal(2*x)` | `TypeError` | `True` | 2 is a unit. |
| `B.ideal(x) == B.ideal(s*x)` | `TypeError` | `False` | `s` is not. |

Pinned by `test/sage-deviations.test.ts`.

## Series whose coefficients are series

`S.<s> = QQ[[]]; R.<y> = PowerSeriesRing(S)`. A coefficient O(s^3) stands for every series in $s^3\mathbb{Q}[[s]]$, and an
answer is right when it holds for each of them.

| Input | Sage 10.10 | Sagebrush | Why Sage's answer is wrong |
|---|---|---|---|
| `f = R([1, O(s^3)], 4)` | `1 + O(y^4)` | `1 + O(s^3)*y + O(y^4)` | $1 + s^3 y$ is one of the series meant, and its coefficient of $y$ is not 0 |
| `f - f` | `O(y^4)` | `O(s^3)*y + O(y^4)` | Two series that `f` stands for can differ by $s^3 y$ |
| `R([O(s^3), 1], 4)^2` | `O(s^3)*y + y^2 + O(y^5)` | `O(s^6) + O(s^3)*y + y^2 + O(y^4)` | $(s^3 + y)^2$ has the constant term $s^6$; and $(s^3 + y + y^4)^2$ has the term $2s^3y^4$, which $(s^3 + y)^2$ lacks |
| `1/R([O(s^3), 1], 4)` | `y^-1 + O(y^2)` | `ZeroDivisionError` | $1/(s^3 + y) = s^{-3} - s^{-6}y + \cdots$ has no term $y^{-1}$; no expansion holds for both $s^3 + y$ and $y$ |
| `D([y, 1], 4)(s)`, `D = PowerSeriesRing(R, 'd')` | `s + O(s^4) + y` | `TypeError` | $y + d + y d^4$ is one of the series meant; at $d = s$ its coefficient of $y$ is $1 + s^4$, not 1. No series in $y$ writes an error $s^4$ in every coefficient |
| `(1/w + O(w^2))(s)`, `L.<w> = LaurentSeriesRing(S)` | `s^-1 + O(w^3)` | `s^-1 + O(s^2)` | $1/w + w^2$ is one of the series meant, and its value $s^{-1} + s^2$ has a term $s^2$, below any $w^3$ |
| `L([O(s^4), 1], 0, 1).sqrt()` | `O(w)` | `TypeError` | $s^4 + O(w)$ is one of the series meant; its roots start with $\pm s^2$, a term $w^0$ |

Ruling: December 22, 2026 (where the reference is provably wrong, Sagebrush keeps the right answer).

`R([s + O(s^3), 1]) == R([s, 1])` is `True` in Sagebrush and `False` in Sage 10.10. Both systems compare series to their
common precision, `s + O(s^3) == s` is `True` in both, and the two series agree in each coefficient by that comparison.

## A series beside an element of ZZ['x']['y'] that lies in its coefficients

With `F = Frac(QQ['x'])`, `S = PowerSeriesRing(F, 't')` and `x` the generator of `ZZ['x']` as an element of `ZZ['x']['y']`:

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `S(x) - x` | `TypeError` | `0` |
| `S(x) == x` | `False` | `True` |

Both operands are the variable $x$: `S(F.gen()) == ZZ['x'].gen()` is `True` in Sage too, and so is
`ZZ['x'].gen() == ZZ['x']['y'](ZZ['x'].gen())`. Sage has no common ring for the two, and `==` is then `False`.
Pinned by an example of `unmet` in `lib/_sage_series_coerce.py`.

## Series that Sage refuses and Sagebrush answers

With `R` as above, `T = PowerSeriesRing(ZZ[['s']], 'y')`, `Z.<m> = PowerSeriesRing(Zmod(8))` and
`U.<v> = PowerSeriesRing(ZZ['u'])`. Sage 10.10 gives no answer here, so none of its answers is contradicted; each of
Sagebrush's is proved below.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `(1 + 4*m).log(4)` | `ZeroDivisionError` | `4*m + O(m^4)` |
| `(2*m).exp(3)` | `ZeroDivisionError` | `1 + 2*m + 2*m^2 + O(m^3)` |
| `1/R([s, 1], 2)` | `ValueError` | `s^-1 + (-s^-2)*y + O(y^2)` |
| `s/R([s, 1], 2)` | `ValueError` | `1 + (-s^-1)*y + O(y^2)` |
| `(1/w)(R([s, 1], 2))` | `ValueError` | `s^-1 + (-s^-2)*y + O(y^2)` |
| `(1/w)(R([0, s]))` | `TypeError` | `(s^-1)*y^-1` |
| `R([s^2, 1], 2).sqrt()` | `ValueError` | `s + (1/2*s^-1)*y + O(y^2)` |
| `T([0, 1]).integral()` | `TypeError` | `1/2*y^2` |
| `T([0, c]).exp(3)`, `c = ZZ[['s']].0` | `TypeError` | `1 + s*y + 1/2*s^2*y^2 + O(y^3)` |
| `T([1, c]).log(3)` | `TypeError` | `s*y - 1/2*s^2*y^2 + O(y^3)` |
| `(1 + s + O(s^3))(T.0)` | `TypeError` | `1 + y + O(y^3)` |
| `(v + O(v^3)).exp()` | `TypeError` | `1 + v + 1/2*v^2 + O(v^3)` |

*Logarithm and exponential over $\mathbb{Z}/n$.* The series is lifted to $\mathbb{Z}$, with constant term 1 for log and 0
for exp; its log or exp is computed over $\mathbb{Q}$ and reduced modulo $n$, when every denominator is prime to $n$
(otherwise Sage's `ZeroDivisionError`). The result doesn't depend on the lift. Two lifts are $f$ and $f + ng$, $g$ over
$\mathbb{Z}$ with constant term 0, and

$$\log(f + ng) - \log f = \sum_{k \ge 1} \frac{(-1)^{k+1} n^k}{k} \left(\frac{g}{f}\right)^k, \qquad
\exp(f + ng) = \exp(f) \sum_{k \ge 0} \frac{n^k}{k!}\, g^k .$$

Here $g/f$ is over $\mathbb{Z}$, since $f$ has constant term 1. Let $p^a$, $a \ge 1$, be the power of the prime $p$ in $n$. By
Legendre's formula $v_p(k) \le v_p(k!) \le (k-1)/(p-1) \le k - 1$ for $k \ge 1$, so $v_p(n^k/k!) \ge ka - (k-1) \ge a$, and
likewise for $n^k/k$. Every term with $k \ge 1$ is therefore 0 modulo $n$, and so are its products with $\exp(f)$, whose
denominators are prime to $n$. For the first row, $4^k/k$ is divisible by 8 for $k \ge 2$, which leaves $4m$; for the second,
$\exp(2m) = 1 + 2m + 2m^2 + \cdots$ over $\mathbb{Q}$.

*Inverse and square root.* Over the Laurent series in $s$, a field, $(s + y)(s^{-1} - s^{-2}y) = 1 - s^{-2}y^2 = 1 + O(y^2)$;
times $s$, this is the next row, and it is the value of $1/w$ at $s + y$. Also $(s\,y)(s^{-1}y^{-1}) = 1$, and
$(s + \tfrac12 s^{-1}y)^2 = s^2 + y + O(y^2)$.

*Integral and exponential.* The values are over $\mathbb{Q}[[s]]$ and $\mathbb{Q}[u]$, which are the coefficient rings of
their parents. The derivative of $y^2/2$ is $y$, with constant term 0; and $e^x = 1 + x + x^2/2 + \cdots$ and
$\log(1 + x) = x - x^2/2 + \cdots$ at $x = v$ and $x = sy$, whose powers start at $v^k$ and $y^k$.

*Value at a series over $\mathbb{Z}[[s]]$.* The generator `T.0` is $y$ in $\mathbb{Q}[[s]][[y]]$ too, and there Sage's answer is
the same: `(1 + s + O(s^3))(y)` is `1 + y + O(y^3)`.

Both sections are pinned by `test/sage-deviations.test.ts`.

## Series over fraction fields beside other rings

`FQ = Frac(QQ['a'])`, `F5 = Frac(GF(5)['x'])`, and `P(A)`, `L(A)` are the generators of `A[['x']]` and `A(('x'))`, or of
`F5[['t']]` in the row that says so. The common ring is the smallest one that holds both operands *by the names of their
variables*, with fractions or Laurent series where an operand has them (`lib/_sage_common_ring.py`). If the names leave
several rings open, or none, the operation is refused with Sage's message and the reason after it.

Where Sage refuses (or says that the two aren't equal) and Sagebrush answers:

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `L(QQ) + a*P(FQ)`, `L(QQ) == P(FQ)` | `TypeError`, `False` | `(a + 1)*x`, `True` |
| `P(FQ) + w`, `w` the `x` of `QQ['a,x']` | `TypeError` | `2*x` |
| `L(FQ) + P(QQ['a,b'])` | `TypeError` | `2*x`, over `FQ['b']` |
| `L(QQ['a'])/(1 + x)`, `x` in `Frac(QQ['x'])` | `TypeError` | `x - x^2 + x^3 + O(x^4)` |
| `P(FQ) + 1/x`, `x` in `Frac(QQ['x'])` | `TypeError` | `x^-1 + x` |
| `a + i`, `i` in `QuadraticField(-1, 'i')` | `TypeError` | `a + i` |
| 1 in `ZZ['x']['y'][['t']]` `==` 1 in `Frac(ZZ['y,x'])` | `False` | `True` |
| `vector(ZZ[['q']], [q, 2]) == vector(SR[['q']], [q, 2])`, as `q == q` for the two series | `False` | `True`: their difference is 0 |

Where the answers differ, or Sagebrush refuses:

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `t/T`, `t` in `F5[['t']]`, `T` the `t` of `Frac(GF(5)['t'])` | `1/x*t` | `1` |
| 2 in `Zmod(6)['x'][['t']]` `==` 2 in `Zmod(4)` | `False` (but `True` for 0 in `Zmod(4)`) | `True` |
| `t` in `FQ(('t'))` plus `t` in `QQ['t']['a']` | `t + t`, two variables named `t` | `TypeError` |
| `x` in `Frac(QQ['x'])[['x']]` minus `x` in `QQ[['x']]` | `-x + x` | `TypeError` |
| `P(GF(5)['a'])/(1 + x)`, `x` in `Frac(QQ['x'])` | an answer (a `TypeError` for `L`) | `TypeError` for both |
| `P(QQ) + 1/(1 + y)`, `y` in `QQ['x,y']` | `(x*y + 1 + x)/(y + 1)` | `NotImplementedError` |

*Why the answers of the first table are right.* For a domain $A$ and a field $L$, an injective ring map $A \to L$ extends in
exactly one way to $\operatorname{Frac}(A) \to L$, by $n/d \mapsto i(n)/i(d)$. So $\mathbb{Q}(a)$ maps into every field that
contains $\mathbb{Q}$ and $a$, and $\mathbb{Q}(x)$ into $\mathbb{Q}((x))$, where a $1/d$ is a Laurent series. Both operands
therefore have one image each in the common ring, and the values are computed there. All 504 ordered pairs of 25 kinds of
rings were computed by Sage itself too, with both operands put into that ring first: sums, products and comparisons agree.

*The second table.* $T = t$, so $t/T = 1$. The common ring of $\mathbb{Z}/6$ and $\mathbb{Z}/4$ is $\mathbb{Z}/2$, and there
2 is 0 on both sides. A ring with two variables of one name can't tell which is meant, so there is none by the names. There is
no ring map $\mathbb{Q} \to \mathbb{F}_5$; Sage itself refuses that quotient for `L` and for `GF(5)[['x']]`. The last row
needs a ring with a series variable inside its coefficients, which Sagebrush doesn't have yet. The same holds for sparse
series beside such fractions.

The rows are pinned by `sage-tests/test_series_common_parent2.sage` and `test/series-foreign-poly.test.ts` where these
contain them.

## Radicals and logarithms under assumptions

`canonicalize_radical` takes the principal branch where the assumptions give the signs that every step needs, and
otherwise answers as without assumptions (a logarithm of something negative too). Sage uses an assumption in some of these
and not in others: with `assume(x < 0)` it has `sqrt(x^2)` right, `-x`, and `sqrt(x^2 - 2*x + 1)` wrong, `x - 1`.

| Input | Sage 10.10 | Sagebrush | Why |
|---|---|---|---|
| `assume(x < 0); log(x^2).canonicalize_radical()` | `2*log(x)` | `2*log(-x)` | At $x = -1$ the value is 0; Sage's is $2\pi i$ |
| `assume(x < 0); sqrt(x^2 - 2*x + 1).canonicalize_radical()` | `x - 1` | `-x + 1` | At $x = -1$ the value is 2; Sage's is $-2$ |
| `assume(x < 0); ((x^2)^(1/4)).canonicalize_radical()` | `sqrt(x)` | `sqrt(-x)` | At $x = -1$ the value is 1; Sage's is $i$ |
| `assume(x < 0); sqrt(-x^2).canonicalize_radical()` | `I*x` | `-I*x` | At $x = -1$ the value is $i$; Sage's is $-i$ |
| `sqrt(4 - 4*x).canonicalize_radical()` | `2*I*sqrt(x - 1)` | `2*sqrt(-x + 1)` | At $x = 0$ the value is 2; Sage's is $-2$. Its own `sqrt(1 - x)` is `sqrt(-x + 1)` |

An expression that nothing is assumed of counts as positive in both: `sqrt(x^2)` is `x`.

Pinned by `test/sage-deviations.test.ts`.

## Matrices over RealField(p) and ComplexField(p) are computed for the stored numbers, and rounded once

`det()`, `inverse()`, `solve_right()`, `eigenvalues()`, `eigenvectors_left()` and `eigenvectors_right()` give the exact
answer for the entries as stored, each number rounded once to the field. Sage 10.10 eliminates in the field's own
arithmetic, so its last digits differ, and for some singular matrices it returns rounding noise. `charpoly()`, `minpoly()`
and `adjugate()` are given in this way too, and over `RDF` and `CDF` as well.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `matrix(RR,4,4,[1/(i+j+1) for i in range(4) for j in range(4)]).det()` | `1.65343915337068e-7` | `1.65343915343937e-7` |
| `matrix(RR,2,2,[0.1,0.3,0.2,0.6]).inverse()` | entries of size $10^{16}$ | `ZeroDivisionError`: the stored rows are proportional |
| `matrix(RR,2,2,[NaN,1,1,1]).inverse()` | a matrix with NaN | `ValueError` |
| `matrix(RR,3,3,[1,2,3,4,5,6,7,8,9]).eigenvalues()[1]` | `2.40933816107889874e-20` | `0.000000000000000000` |
| `matrix(RealField(100),2,2,[3,1,0,3]).eigenvalues()` | in 64 bits, for every field | in the field's 100 bits |
| `matrix(RDF,[[1e-16,0],[0,1]]).charpoly().list()` | `[0.0, -1.0, 1.0]` | `[1e-16, -1.0, 1.0]` |
| `matrix(RR,[[1,2,3],[1e-17,5,6],[7,8,1e10]]).charpoly()[0]` | `0`, though the determinant is 4.99999999310000e10 | `-4.99999999310000e10` |
| `matrix(RDF,[[1e200,1],[1,1e200]]).charpoly()[0]` | `NaN` | `+infinity` |
| `matrix(RR,[[2,0,0],[0,2,0],[0,0,5]]).minpoly()` | `x^3 - 9.00000000000000*x^2 + ...` | `x^2 - 7.00000000000000*x + 10.0000000000000` |
| `matrix(RDF,[[0,t],[t,0]]).is_nilpotent()`, `t = RDF('1e-200')` | `True`: the constant $-10^{-400}$ rounds to 0 | `False` |
| `matrix(RDF,[[0,t],[t,0]]).fcp()` | `x^2` | `(x - 1e-200) * (x + 1e-200)` |
| `diagonal_matrix(RDF,[1,1,h,-h]).adjugate()[0,0]`, `h = 2^(-540)` | `0.0` | `-0.0`: the cofactor $-2^{-1080}$ rounds to 0 |
| `matrix(RR,2,0).solve_right(vector(RR,[1,0]))` | `()`, though the system says 1 = 0 | `ValueError`, as Sage over `QQ` |
| `matrix(RR,2,2,[1,2,2,4]).solve_right(vector(RR,[1,3]))` | `(1.00000000000000, 0.000000000000000)`, no solution | `ValueError`; with `check=False` as Sage |

`is_nilpotent()` is decided on the stored numbers, before any rounding. So is `fcp()` over `RDF` and `CDF` when a
coefficient of the characteristic polynomial falls below or above all doubles. With NaN or infinite entries `charpoly()`,
`minpoly()` and `adjugate()` are computed in the field's arithmetic.

These three are not exact when the powers of 2 in a matrix lie so far apart that neither exact sums of a moderate number
of separated terms nor integers over one power of 2 are within reach: a dense 9 x 9 matrix over `RealField(64)` with 81
unrelated exponents up to $2^{50}$, for example. Such an adjugate or minimal polynomial, and those coefficients of a
characteristic polynomial that error bounds don't settle, are computed in the field's arithmetic, so digits may be wrong
there. `fcp()` does the same when the exact coefficients are too far apart for its roots.

An eigenvector has 2-norm 1 and a positive first nonzero entry; the vectors come in the order of `eigenvalues()`. A
repeated eigenvalue is a `ValueError` for the eigenvectors. With `extend=False` real eigenvalues are kept, where Sage
gives none. `eigenvalues()` rounds to nearest in every rounding mode, as Sage; a real eigenmatrix is rounded in the matrix's
own field and mode.

One exception to "rounded once": whether a part of an eigenvector is 0, or a tie of the rounding, is decided exactly only
while the proof needs at most 8192 bits. That covers small matrices with entries of ordinary size, and parts down to
$2^{-1000}$ in a 2 x 2 matrix. Past it a part is rounded from an approximation with a relative error below $2^{-(4p+64)}$.

Ruling: December 25, 2026 (we round correctly; where Sage's last digit differs, that is a difference to list). All cases:
`sage-tests/test_matrix_eigen.deviations.md`; pinned by `test_matrix_real`, `test_matrix_eigen`,
`test_numeric_lu_solve` and `test_real_charpoly_dev` in `sage-tests/`.

## Eigenvalues over number fields: which are given

The order is Sage's. Two differences:

- `eigenvectors_right()` of a matrix over `QuadraticField(2,'a')` with eigenvalues $\pm\sqrt[4]{2}$ gives these two in
  Sagebrush. Sage also lists $\pm i\sqrt[4]{2}$, which are not eigenvalues; its own `eigenvalues()` has two.
- Over a relative number field Sagebrush refuses eigenvalues for which it can't factor the characteristic polynomial.

Pinned by `sage-tests/test_matrix_eigen.sage`.

## The order of the elements of an abelian permutation group in its group algebra

`PermutationGroup([...]).algebra(R).basis()` lists an abelian group with the group of the earlier generators varying
first, then each prime step of the next one. That is Sage 10.10's order for 370 of 400 random groups on up to 9
points, listed one after the other in one session. For the other 30 the elements are the same and their order differs.

Sage's own order isn't fixed: it depends on the groups listed before. The same 400 groups listed in reverse gave
another order for 107 of them. `sage-tests/test_group_algebra_order.sage` pins 12 groups. The elements, their number
and the arithmetic don't depend on the order.

## Finite fields: names, prefixes and the maps between them

`GF(q)` has the generator's name `z` + degree, and fields with a prefix (`GF(q)`, `GF(q, prefix='w')`,
`GF(q, 'a', prefix='z')`) map into each other: for $m \mid n$ the generator of $\mathbb{F}_{p^m}$ goes to
$g^{(p^n-1)/(p^m-1)}$. That is a ring map exactly when this power is a root of the smaller field's modulus, which holds
for Conway polynomials, and then all triangles of such maps commute.

| Input | Sage 10.10 | Sagebrush | Why |
|---|---|---|---|
| `K = GF(16, 'b', prefix='z', modulus=x^4+x^3+1)`; `K.has_coerce_map_from(GF(4))` | `True` | `False` | The next field up is no longer reached: `GF(256).has_coerce_map_from(K)` is a `ValueError` in Sage, `False` here. Only Conway moduli map, so the answer doesn't depend on the partner. |
| the same with `modulus=x^4+x^3+x^2+x+1` | `ValueError` | `False` | Whether there is a map is a question with an answer. |
| `GF(16, 'b')(u + 1)`, `u` in `GF(4, impl='pari_ffelt')` | `b + 1` | `TypeError` | Sage copies the coordinates: `u^2 + u + 1 = 0` and `b^2 + b + 1 != 0`. |
| `GF(4, 'a')(v)`, `v` in `GF(9, impl='pari_ffelt')` | `a` | `TypeError` | The characteristics differ. |
| `GF(4, 'a', check_irreducible=False) == GF(4, 'a')`, `proof=False` | `False` | `True` | The field is the same. |
| `GF(4, 'a', modulus=x^2+1, check_irreducible=False)` | a "field" | `ValueError` | $x^2+1 = (x+1)^2$ over $\mathbb{F}_2$, so the quotient isn't a field. |
| `GF(7, prefix='w') == GF(7)` | `False` | `True` | A prime field has no generator to name. |
| `GF(4, 'a', prefix=5)` | the field | `TypeError` | A prefix is text; without the name `a` Sage refuses it too. |
| `GF(64, 'c').has_coerce_map_from(GF(8, 'd'))` after `GF(64, 'c').subfield(3, 'd')` | `True` | `False`, as before the call | An answer doesn't depend on what was asked earlier; `subfield(3, 'd', map=True)` gives the map. |
| `GF(64).subfield(3, 'a') is GF(8, 'a')` | `False` | `True` | One field for one name and modulus. |

`sage-tests/test_ff_name_prefix.sage` pins what is as in Sage, among it all pairs of ten fields.

## The range of a symbolic sum

`sum(f, k, a, b)` and `symbolic_sum` add `f` at $k = a, a+1, \ldots$ up to $b$, and an empty range gives 0. Sage 10.10
does the same for almost every range. In the cases below it stops with an internal message of its computer algebra system or
asks for an assumption, and Sagebrush gives the value, or names the reason.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `sum(k^k, k, 0, 3)` | `RuntimeError` (`0^0`) | `33`: `0^0` is 1, as `SR(0)^0` is in Sage |
| `sum(2^k, k, -oo, 0)` | `ValueError`, asks for an assumption | `2` |
| `sum(1/k^2, k, -oo, -1)` | `ValueError`, asks for an assumption | `1/6*pi^2` |
| `sum(k, k, 1, (sqrt(2)+1)*(sqrt(2)-1))` | `RuntimeError`: the lower bound is greater than the upper | `1`: the upper end is 1 |
| `sum(1/k, k, -1, 1)` | `RuntimeError` | `ValueError: the summand has no value at k = 0, which lies in the range` |
| `sum(k, k, 1, I)` | `RuntimeError` | `ValueError: the distance between the ends of the sum must be real` |
| `sum(I, k, 1, oo)` | `RuntimeError` | `ValueError: Sum is divergent.` |
| `sum(n, k, 1, oo)` | `ValueError`, asks for an assumption | `ValueError: the sign of n must be known for a sum without end; use assume()` |
| `sum(2^k, k, -oo, I)` | `ValueError`, asks for an assumption | `2*2^I` |
| `sum(k - 10^17, k, 10^17 + 0.0, 10^17 + 5)`, ends from $2^{53}$ on | `0`: doubles this large miss points | `15.0`: counted exactly |
| `sum(0.1^k, k, 330, 340)` | `0`, or coefficients like `1e-323` | `ValueError`: too small for a float |
| `sum(1e-200*k^(-80), k, 100, 1201)` | `0`: every term underflows | the sum, unevaluated |
| `sum((-1)^k*k, k, 0.1, 2.1)` | an error: root of a negative float | the principal complex root |
| `assume(n > 0); sum(x, k, 0, -n)` | the formula `-(n - 1)*x` | `0`: the range is empty |

With a float as the start, or in the summand, the points and terms are doubles, added from first to last, as in Sage. The last
digits can differ for powers such as `2^k`, `gamma`, `factorial`, and from 10,001 terms on, where Sagebrush rounds once at the end.

A sum of a few fractions is left as they are added: `sum(1/k, k, n, n + 2)` is `1/(n + 2) + 1/(n + 1) + 1/n`, where Sage
puts them over one denominator. The values are equal. Pinned in `test/sage-sum-range.test.ts`.

## The order of the rows of a polyhedron

A polyhedron has two lists, `P.Vrepresentation()` and `P.Hrepresentation()`. The one that was typed keeps the order Sage 10.10
prints. The one that is computed is sorted, equations and lines first: Sage's order there depends on the steps of its library,
ours only on the polyhedron. So over `ZZ` and `QQ` the same polyhedron typed in different ways has the same computed list. The
rows are the same as Sage's, up to multiples of the equations or lines; `==` and `hash` don't depend on the order.

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `P.Hrepresentation(2)`, with `P = Polyhedron(vertices=[[0, 0], [1, 0], [0, 1]])` | `An inequality (-1, -1) x + 1 >= 0` | `An inequality (1, 0) x + 0 >= 0` |
| `Polyhedron(ieqs=[(0, 2, 0), (0, 0, 4), (6, -2, -2)]).vertices_list()` | `[[3, 0], [0, 3], [0, 0]]` | `[[0, 0], [0, 3], [3, 0]]` |
| `Polyhedron(eqns=[(1, 3, 1, 1, 1), (2, 1, 5, 1, 2)]).lines()` | directions `(3, 5, 0, -14)`, `(1, 0, -5, 2)` | `(0, 1, 3, -4)`, `(1, 0, -5, 2)`: the reduced echelon form |
| `polytopes.cube().vertices_list()` | begins `[1, -1, -1], [1, 1, -1]` | begins `[-1, -1, -1], [-1, -1, 1]`: sorted, as every `hypercube(n)` |
| `[f.ambient_V_indices() for f in polytopes.hypercube(3).faces(2)]` | begins `(0, 3, 4, 5), (0, 1, 5, 6)` | begins `(0, 1, 2, 3), (0, 1, 4, 5)`: the same six squares, other numbers |
| `V.is_incident(W)` for two vertices, rays or lines | the facet with the number of `W` contains `V`, or an `IndexError` | some facet contains both |

A program should pick a row by what it is, not by its number. In a few cases with several redundant rows (8 of 1,254 tried) the
typed side has another order than Sage's too.

Over `RDF` the coordinates are rounded, so the computed list of the same polyhedron typed in another way can differ in the last
digits, and with it the order. What lies on what is decided once, when the polyhedron is made, and doesn't depend on the size of
the body or on the unit of a coordinate. Points that miss a common facet by rounding to about ten digits still share it; a gap or
an overlap larger than the rounding of the numbers typed is real. If no tolerance gives the faces of a polyhedron, the numbers
typed count as exact.

The intersection of two bodies allows more, because coordinates are often computed in a few steps: bodies with a gap or an
overlap of up to about 1e-10 of the width of the thinner one touch, and meet in the common face. From 5e-10 of the width on, a
gap or an overlap is real, however small the bodies are. A flat body, such as a triangle in space, has no width across itself:
there the size of the other body counts, up to a few 1e-10 may touch, and from 1e-8 on a gap is real.

| Input, all with `base_ring=RDF` | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `Polyhedron(vertices=[(0, 0), (1e-8, 0), (0, 1e-8)]).f_vector()` | `(1, 1)` | `(1, 3, 3, 1)` |
| `Polyhedron(vertices=[(0, 0), (1e8, 0), (0, 1e8)]).f_vector()` | `ValueError` | `(1, 3, 3, 1)` |
| `Polyhedron(vertices=[(0, 0), (1, 0), (1, 1e-5)]).dim()` | `1` | `2` |
| `Polyhedron(ieqs=[(-1, 1), (0.9999999, -1)])` | a point | the empty polyhedron |
| `Polyhedron(vertices=[(x, y, z) for x in (-1, 1) for y in (-1, 1) for z in (-1, 1)][:-1] + [(1, 1, 1.00000002)]).n_inequalities()` | `6` | `7`: the corner is moved by more than rounding |
| `Polyhedron(vertices=[(0, 0), (1e-10, 0), (0, 1e-10)]).volume()` | `0.0` | `5.0000000000000005e-21` |
| `Polyhedron(ieqs=[(-1, 0, 0)]).Hrepresentation()` | `()` | `(An equation -1.0 == 0,)` |

A polyhedron made again from its own rounded inequalities is equal to the first, but can have more vertices that lie close
together.

Two limits of the tolerance. A small body with one vertex or bound a million times as far away can lose a facet that lies close
to another. `contains` allows a point about 1e-8 of the body's width: -0.0001 counts as in the interval from 0 to 10000, while
the intersection of the two is empty.

A float beside an exact polyhedron is allowed its rounding too: `Polyhedron(vertices=[(0, 0), (1/10, 0), (0, 3/10), (1/10,
3/10)]).contains((0.1, 0.1 + 0.2))` is True here and False in Sage 10.10, where only the double itself counts.

Pinned by `test/sage-polyhedra-order.test.ts`.

## Complex numbers: each part is rounded once

In `ComplexField(p)`, CC and CDF's powers, each part of a result is the exact value rounded once to the field's precision
(to nearest). The same holds for `log(z, b)` with `z` in CDF and a number `b` that isn't symbolic, and for `log` and
`log_gamma` of RR and `RealField(p)`, in the field's own rounding mode. Sage rounds
inside the computation too, so its last digits can be off, a part that should be 0 can be a small number, and where most
digits cancel few are left. A power whose exact value lies within $2^{-32}$ ulp of the middle of two numbers may be rounded to
either of them.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `CC(-4)^(3/2)` | `-1.46957615897682e-15 - 8.00000000000000*I` | `-8.00000000000000*I` |
| `CC(125).log(5) == 3`, `RR(243).log(3) == 5` | `False`, `False` | `True`, `True` |
| `log(CDF(125), 5)`, `log(CDF(1, 2), 10^400).real()` | `3.0000000000000004`, `NaN` | `3.0`, `0.0008737125054200236` |
| `CC(1+2^-52, 1)*CC(1-2^-53, 1)` | `2.00000000000000*I` | `1.11022302462516e-16 + 2.00000000000000*I` |
| `CC(3/5, 4/5).log()` | `0.927295218001612*I` | `2.22044604925031e-17 + 0.927295218001612*I` |
| `CC(1, 2)^(10^6)` | `3.63059437381274e349484 + 9.37134944458420e349484*I` | `3.63059437381554e349484 + 9.37134944459025e349484*I` |
| `CC(100000, -3).arccos()` | `0.0000299999999909722 + 12.2060726461838*I` | `0.0000299999999925000 + 12.2060726455952*I` |

At zeros, infinities and NaN the values follow Annex G of the C standard (ISO C99), where Sage often has `NaN + NaN*I` or
an error. A number divided by 0, and 0 to a negative power, is `+infinity + NaN*I`: its size is known and its direction
isn't. $0^0$ is 1 and $0^w$ is 0 for a $w$ whose real part is positive.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `1/CC(0)`, `CC(0)^-1`, `CDF(0)^RDF(-2)` | `NaN + NaN*I`, `NaN + NaN*I`, `0.0` | `+infinity + NaN*I` |
| `CC(0)^CC(0)`, `CC(0)^(1/2)` | `NaN + NaN*I` | `1.00000000000000`, `0.000000000000000` |
| `CC(1, 2)/CC(oo)`, `CC(oo).sech()` | `NaN + NaN*I` | `0.000000000000000` |
| `CC(oo)^2`, `CC(oo).exp()` | `+infinity + NaN*I` | `+infinity` |
| `CC(1, oo).sqrt()` | `+infinity + NaN*I` | `+infinity + +infinity*I` |
| `CC(1).arctanh()`, `CC(0, 1).arctan()` | `PariError` | `+infinity`, `+infinity*I` |

Integer powers of a zero in CDF are Sage's: `CDF(0)^-2` is `+infinity` and `CDF(0)^-1` is `NaN + NaN*I`.

On the cuts of the inverse functions, of `sqrt` and of `log` Sagebrush takes Sage's side: `CC(2).arcsin()` is
`1.57079632679490 - 1.31695789692482*I` for either sign of the zero imaginary part.

Sagebrush also gives a value where Sage's method raises an error: a negative or complex base (`CC(1, 2).log(-2)`, `RR(-8).log(-2)`),
`x.log_gamma()` of a negative real (the value of Sage's function `log_gamma(x)`), `CC(1, 2).nth_root(10^30)`. It refuses
`z.nth_root(0)` and `z.nth_root(5/2)` with an error, where Sage gives NaN and a number that is neither $z^{2/5}$ nor $z^{1/2}$.

Pinned by `sage-tests/test_complex_exact.sage`, `test_complexfield_ops.sage`, `test_cc_methods.sage`, `test_cc_wide.sage` and
`test_log_real_exact.sage`; each test's `.deviations.md` lists its lines that differ, with Sage's.

## The order of the elements of a number field without an embedding

In a number field of degree above 2 without an embedding, Sage 10.10 can answer `a > b` and `b > a` both with True, so
`sorted`, `max` and `min` depend on the order in which the elements are given. Sagebrush orders the elements by their
images under one embedding into the complex numbers, the one that sends the generator to its first root by real part
and then by imaginary part; elements are compared by real part and then by imaginary part. Rational numbers keep their
order. The order depends on the choice of the root, and products don't respect it.

| `r = NumberField(x^3 - 2, 'r').gen()` | Sage 10.10 | Sagebrush |
|---|---|---|
| `r < 1`, `r > 1`, `1 > r` | `False`, `True`, `True` | `True`, `False`, `True` |
| `sorted([r, 1, 0])` | `[0, r, 1]` | `[r, 0, 1]` |

Pinned by `sage-tests/test_nf_edges`, `test_nf_review2`, `test_nf_scalars`, `test_nf_coordinates` and `test_nf_order_ranges`, each with its
`.deviations.md`.

## An irrational algebraic number beside a rounded one

`AA(2).sqrt() == RR(2).sqrt()` is True in Sagebrush and False in Sage 10.10. An irrational algebraic number equals a number of a
fixed precision when that is its correct rounding; a rational number is compared with the exact value, so
`AA(1/10) == RDF('0.1')` is False (True in Sage). Pinned by `sage-tests/test_b104_p1` and `test_b104_exact`.

## gcd and resultant over inexact fields

The coefficients of a polynomial over `RR`, `CC`, `RDF`, `CDF`, `RealField(n)` or `ComplexField(n)` are rational numbers, or Gaussian rationals. `gcd`, `xgcd`, `lcm`, `resultant`, `discriminant`, `is_squarefree`,
`radical`, `squarefree_decomposition`, `valuation(p)`, `subresultants`, `pseudo_quo_rem` and `inverse_mod` are computed exactly with these numbers, and only the result is rounded. Sage rounds on the way.

| Input, `x = RR['x'].gen()` | Sage 10.10 | Sagebrush |
|---|---|---|
| `((x-1)^2*(x-2)).discriminant()`, `((x-1)^2*(x-2)).resultant(x-1)` | `2.81892564846231e-18`, `1.08420217248550e-19` | `0.000000000000000` twice |
| `f = 3*(x-1)^2*(x+2)^3; f.is_squarefree(), f.squarefree_decomposition()` | `True`, and `f` itself | `False`, `(3) * (x-1)^2 * (x+2)^3` |
| `((x-1)^2*(x-2)).gcd(x^3-x)` | `1.00000000000000` | `x - 1.00000000000000` |
| `((x-0.1)^2).is_squarefree()`; with `(x-1/2)^2` | `False` twice | `True`, for `0.1^2` is rounded in the product, which is then no square; `False` |
| `xgcd(f, g)[0]` with the roots 1/2, 1/4, 3, 7 of `f` and 1/2, 1/4, 5, 11 of `g` | `1.00000000000000` | `x^2 - 0.750000000000000*x + 0.125000000000000` |
| `matrix(RR, [[0]]).charpoly().is_gen()` | `False`, though it is `x` | `True` |
| a coefficient that is infinite or NaN | `NaN`, `0` or `-infinity` | `ValueError` |
| `f = AA['x']([-4, 0, 1]); p = matrix(RR, [[2, 1], [0, 3]]).charpoly(); gcd(f, p), gcd(p, f)` | `1.00000000000000`, `x - 2.00000000000000` | `x - 2.00000000000000` twice |
| `pow(p, -1, q)`, `pow(p, 2, 0*p)` | `1/p`, `p^2`: the modulus is ignored | the inverse of `p` modulo `q` or an error; `ZeroDivisionError` |
| `p // AA['x']([1, 1])` over RDF, CC and CDF; `matrix(RR, [[2]]).charpoly()/QQbar['x']([1, 1])` | `TypeError` | the quotient, as Sage has it for the other fields |
| `m = x + I` over `QuadraticField(-1, 'i')`, `RR['x']([3, 1]).inverse_mod(m)` | `0.100000000000000*x + 0.300000000000000`, which is no inverse | `0.300000000000000 + 0.100000000000000*I` |
| `g = 7*x - 1000000; ((g*x^4 + g)/(3*g)).partial_fraction_decomposition()` | the constant `-21212.3710811956`, and a part `-3.03e9/(x - 142857.14...)` | `(0.333333333333333*x^4 + 0.333333333333333, [])` |
| `pow(0*x, -1, x)`; `AA['x']([1, 1]).inverse_mod(x + 3)`; `inverse_mod(AA(1), x + 3)` | `+infinity`; errors | `ZeroDivisionError`; `-0.500000000000000`; `1` |

Pinned by `sage-tests/test_inexact_poly_gcd_dev.sage`, `test_inexact_poly_functions_dev.sage` and `test_inexact_poly_operands_dev.sage`; the answers that agree by `sage-tests/test_inexact_poly_gcd.sage`, `test_inexact_poly_functions.sage` and `test_inexact_poly_operands.sage`.

## Rounding, norms and roots of algebraic numbers

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `round(AA(1/200 + 10^-20), 2)` | `0.0`, though the number is above 0.005 | `0.01` |
| `round(AA(1/200), 2)`, halfway | `0.0` | `0.01`, as `round(0.005, 2)` |
| `(-8)^(1/3) in AA`, `AA((-8)^(1/3))` | `True`, `-2` | `False`, `-2`: `(-8)^(1/3)` is the principal root $1 + \sqrt{3}i$, in Sage too (`CC((-8)^(1/3))`) |
| `AA(2).sqrt()^SR(1/2)` | `sqrt(1.414213562373095?)` | `1.189207115002722?`: the same number of the Symbolic Ring, printed by its value |
| `CC(arctanh(AA(2).sqrt()))` | `0.881373587019543 - 1.57079632679490*I` | `0.881373587019543 + 1.57079632679490*I`, as for `arctanh(sqrt(2))` above |

`round(x, n)` of a number of AA is the decimal nearest to `x` itself; one exactly halfway goes where its double goes. Pinned by `sage-tests/test_qqbar_branches.sage` where the two agree.

## Integers beside NumPy that the text doesn't show

Sage's Integer meets a small NumPy type as an `int64` of its own: `np.uint8(250) + 10` is `260`. Python's int takes the
array's type. On the command line and in the browser both are one type, so the program's text decides (`src/sage-invert.ts`):
an Integer is a literal, arithmetic with one, a call such as `ZZ(1)`, or a name of the same source whose every value is one,
so `k = 2; u*k` and `s = 0; for v in u: s = s + v` are as in Sage. Elsewhere the integer takes the array's type, as
Python's does. With `u = np.array([0, 255], dtype='uint8')`:

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `f(2)` for `def f(k): return u*k`; a name from an earlier cell or line of a session, or a `global` one | `[0, 510]` | `[0, 254]` |
| `u*L[0]`, `[u*i for i in L]` for `L = [2, 3]`; `u*max(1, 2)`, `u + sum([1, 2])` | `int64` | `uint8`; `[u*i for i in [2, 3]]` as in Sage |
| `np.add(u, 1)`, `np.maximum(u, 300)` | `[1, 256]`, `[300, 300]` | `[1, 0]`, an `OverflowError`: the number is handed to a function |
| `f = np.array([1.5], dtype='float32')`: `f * 2^100` | an array of objects | the same number as a `float64` array |
| `f == 0.1`, `np.float32(16777216) < 16777217` | compared as `float64` | the number is rounded to `float32` first, as Python's |
| `u += 1` | an error: an `int64` doesn't go into `uint8` | `[1, 0]`, NumPy's for Python's int |
| `u + 2^54`, `5^np.array([30], dtype='int8')` | `[18014398509481984, 18014398509482239]`, `[8985370930000934825]` | an error: an `int64` array holds integers up to 2^53 |
| `5 & u`, `5 << u` | `TypeError` | the array, as for `u & 5` |
| `1.0 + np.float32(16777216)` | `1.6777216e+07` | `1.67772170000000e7`, the real field's sum |
| `np.array(vector([AA(1), AA(2)]), dtype=int)` | `TypeError` | `[1, 2]`: the entries are integers |

The CPython package tells an Integer from an int, so the first four rows and `u += 1` are there as in Sage. But an Integer
before a `float32`, `float16` or `complex64` number, `2 + np.float32(1)`, gives a `float64` or `complex128` there, where Sage
and the command line keep the smaller type. Pinned by `sage-tests/test_integers_numpy.sage`, `test_integer_names_numpy.sage`,
`test_integers_numpy_raw.sage` and `test/sage-integer-deviations.test.ts` where they agree with Sage.

## Bounds of variables in linear programs

A bound given to `set_min` or `set_max` is a real number or None, and is checked when it is set.

| Input, `x` a variable whose minimum is 7 | Sage 10.10 | Sagebrush |
|---|---|---|
| `p.set_min(x, False)` | the minimum stays 7, though `True` counts as 1 | `0` |
| `p.set_min(x, '3')`, `p.set_min(x, GF(7)(3))` | `3` | `TypeError`: a string or a residue is no real number |
| solver PPL: `p.set_min(x, sqrt(2))`, `p.set_min(x, I)` | stored, and an error from `solve` | `TypeError`: PPL needs rational bounds |
| solver GLPK: `p.set_min(x, oo)`, `p.set_min(x, float('nan'))`, `p.set_max(x, float('nan'))` | stored; `solve` then fails, gives `inf` or stops the process | `MIPSolverException`, as Sage has it with HiGHS |
| solver PPL: a bound that is infinite or NaN | stored; `ValueError` from `solve`, for `oo` `TypeError` | the same error, from `set_min` and `set_max` |
| solvers GLPK and HiGHS: a row with an infinite or NaN coefficient, `float('inf')*x <= 1` | GLPK leaves out the infinite one, HiGHS the NaN | `MIPSolverException` |
| solver GLPK: an integer `x` with a fractional bound, `p.set_max(x, 4/3)` | `MIPSolverException` from `solve` | the optimum, `1.0`, as Sage has it with HiGHS and PPL |
| solver GLPK: an integer `x`, `p.set_max(x, 3 - 1/10^20)` | `3.0`, above the bound | `2.0` |
| solver GLPK: an integer `x`, `p.set_max(x, 0.999999999)`, then also `x == 1` | `MIPSolverException` twice, for the fractional bound | `0.0`, then `MIPSolverException`: 1 is above the maximum. With HiGHS both programs have a solution, as in Sage: its tolerance for integers is 1e-8 (Sage `1.0` and `0.999999999`, here `1.0` twice) |
| HiGHS: a real `x` with `p.set_max(x, 99999999999999.75)`, and `y == x` with an integer `y`, or `p.set_min(x, 10^14)` | `99999999999999.0`; `MIPSolverException` | `100000000000000.0` twice, above the maximum by less than the tolerance for doubles below |
| HiGHS and GLPK: an integer `n` with a row of large doubles, `7*n <= 999999999999999.5`, `2*n <= 1999999999999999.0` | `142857142857142.0`, `999999999999999.0` | one more, `142857142857143.0`, `1000000000000000.0`: the tolerance for doubles below reaches the next integer |
| HiGHS and GLPK: an integer `n` with a row of decimals, `0.7*n == 2100000000` (HiGHS), `1e-9*n == 2` (GLPK) | `MIPSolverException`, by the last bits of the doubles | `3000000000.0`, `2000000000.0`, the solution of the decimals |
| GLPK: an integer `n`, `200000.01 + 0.0001*n <= 200000.02` | `100.0` | `99.0`; `100.0` for the same row with `max=200000.02` |
| HiGHS: an integer `n` with a row of large exact numbers, minimize `n` with `1/3*n >= 55249244110721/3`; `1/49*n == 205155502890/49` | `55249244110722.0`; `MIPSolverException` | `55249244110721.0`; `205155502890.0`: the optimum of the numbers as they are |
| HiGHS and GLPK: maximize `x` with the row `0.1*x <= 0.3`, or `1/10*x <= 3/10` | `2.9999999999999996`, the quotient of the doubles | `3.0`: the optimum is 3 |
| integer variables without bounds: PPL, minimize `v + w` with `2*v + 2*w >= 5`; GLPK, `2*v + 2*w == 5` | no answer within 8 seconds | `3`; `MIPSolverException`: no feasible solution. The search ends for every program, by the bounds in `_integer_forms` of `lib/_sage_milp.py` |
| solver GLPK: integers `x`, `y` with `20000000*x - 19999999*y == 1/2` and 19999900 <= `x` <= 20000010, minimize `x` | `x = 19999900`, `y = 19999901`, where the left side is -99 | `MIPSolverException`: no feasible solution, as with PPL. The left side is an integer |
| `q = copy(p); q.set_min(x, 1)` with a whole family `x` of `p` | changes the minimum in `p`, and not in `q` | changes it in `q`, and not in `p` |
| a row multiplied by a small or large double, `3*s*x + 2*s*y + 2*s*z <= 4*s` with binary variables and `s = 1e-8` or `1e12` | GLPK: all three are 1, or all are 0; HiGHS refuses most small rows | the optimum of `s = 1`; HiGHS refuses the same rows |
| `Graph([(0,1,3*w), (1,2,2*w), (0,2,2*w), (0,3,w)]).minimum_outdegree_orientation(by_weight=True)` with `w = 1e-70` | not optimal, or `MIPSolverException` | the least largest load, computed with the exact values of the doubles |

`set_real(x)` sets the lower bound to 0, in Sage as here, although Sage's manual doesn't say so.

A double in a program solved with HiGHS or GLPK stands for the simple number next to it (`0.1` is $1/10$, `RR(1/3)` is $1/3$), and for itself if there is none (`pi.n()`). A row or a bound
with a double in it has a tolerance of $2^{-48}$ of the size of its numbers. It is used where no point satisfies the rows exactly, in the whole program or in a branch of an integer program, and where
the rows that fix the answer repeat one another but for the last bits, as an equation and three times that equation do. Rows and bounds of integers and rationals have none. PPL solves the rational rows
that `constraints()` shows, without any tolerance, as in Sage.

The bounds of an integer variable (`set_min`, `set_max`) have no such tolerance: with `p.set_max(n, 99999999999999.75)` the largest `n` is 99999999999999. A row with one integer variable has it, see the table.

Pinned by `sage-tests/test_milp_kinds_dev.sage`, `test_milp_scales_dev.sage`, `test_milp_large_bounds_dev.sage` and two rows of `test_milp_backends.sage`; the answers that agree by `sage-tests/test_milp_kinds.sage`,
`test_milp_numbers.sage`, `test_milp_doubles.sage`, `test_milp_large_bounds.sage` and `test_milp_repeated.sage`.

## Finite fields: exponents in a string, and the map from Python's int

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `GF(9, 'a')['x']('4^0.5 == 2')` | `0`: the exponent is cut to 0 | `1`: `4^0.5` is 2 |
| `GF(9).coerce_map_from(int).is_injective()` | `AttributeError` | `False` |
| `GF(4)['x'](0)(matrix(GF(2), [[1]])).base_ring() == GF(4)` | `False`: a second field that also prints as `Finite Field in z2 of size 2^2` | `True`, as for every other polynomial of the ring |
| `GF(7, modulus='primitive').hom(GF(49, 'a'))`, and the same map from `coerce_map_from` | `3 \|--> 1`, `im_gens()` is `[1]`, though it takes 3 to 3 | `3 \|--> 3`, `im_gens()` is `[3]` |
| `G.hom(K) == G.hom([G.gen()], K)` for these two fields | `False` | `True`: GF(p) has one homomorphism into a field. Pinned by `sage-tests/test_ff_b6079_round3` |

## Sums of quotient ring elements and other elements

An element of a quotient of a polynomial ring in several variables meets a number or a polynomial over the common ring of
the coefficients, and a variable goes to the variable of the same name. With `q` in `ZZ[s,u]/(s^2 - 2)` and `i` an element of an order:

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `q + i` | `TypeError`, though the same `i` as an element of the number field is accepted | the sum over the number field |
| over RR, `a` of `RR[a,b]/(a^2)` plus `a` of `QQ[b,a]` | `abar + bbar`: the variables are matched by position | `2.00000000000000*abar` |
| `cbar + c/d` in `QQ[c,d]/(c^2 - d)` | an element of the quotient's field of fractions | `TypeError`: not available here |
| `cbar + e`, `e` of `QQ[c,d,e]` | a polynomial over the quotient ring | `TypeError`: not available here |
| `SR(2) + q`, `SR(-1)*q`, `SR(I) + q`, `sqrt(2)^2 + q` | `TypeError`: SR has no map to the quotient; `I^2 + q` works, as `I^2` is in `QQ(I)` | the sum: `I^2` and `SR(-1)` are the same expression |

Pinned by `sage-tests/test_milp_kinds_dev.sage`.

## Permutations of labelled points belong to a group only if it has them

For two permutation groups on the same labels in a different order, or on different labels, Sage 10.10 compares the
places of the points in the two domains, not the points. So the swap of `a` and `b` is "in" the group generated by the
swap of `a` and `c`, and a product of the two swaps, a 3-cycle, lies in a parent of order 2. Sagebrush compares the
permutations themselves. (`==` of two groups stays as in Sage, by places.)

With `P = PermutationGroup([[('a','c')]], domain=['a','b','c'])` and `Q = PermutationGroup([[('b','a')]],
domain=['b','c','a'])`, and the same for the automorphism groups of the paths `a-b-c` and `b-c-a`:

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `Q.gen() in P` | `True` | `False` |
| `P.is_subgroup(Q)` | `True` | `False` |
| `(P.gen()*Q.gen()).parent().order()` | `2` | `6` |
| `P.gen() == PermutationGroup([[(1,3)]]).gen()` | `KeyError: 1` | `False` |
| `P.algebra(QQ).gens()`, then `PermutationGroup([[('x','z')]], domain=['x','y','z']).algebra(QQ).gens()` | `(('a','c'),)` twice | `(('a','c'),)`, then `(('x','z'),)` |

Pinned by "a permutation of labelled points is in a group only if the group has that permutation" in
`test/groups.test.ts`.

## Lists, units and elements of number fields in arithmetic functions

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `lcm([1/2, 3/4])`, `lcm([1/2])` | `3`, `1`, though `lcm(1/2, 3/4)` is `3/2` | `3/2`, `1/2`: a list has the lcm of its elements |
| `pow(5, 3, -3)` | `2` | `-1`, Python's; `ZZ(5).powermod(3, -3)` is `2` in both |
| `euler_phi(K(6))` in a number field `K` | an error | `2`, as for the integer 6 |
| `factor(K(65))`, `divisors(K(6))`, `K` a number field | primes up to units of Sage's choice | the same prime ideals, sometimes other generators; the product is the number |
| `n = int(4); lcm(n, 2.5)` | `TypeError`; `1.00000000000000` for the integer 4 | `1.00000000000000`: a Python int in a variable can't be told from an integer |
| `prime_range(AA(13).sqrt())` | `ValueError` | `[2, 3]`, as for `sqrt(13)` |

Pinned by `sage-tests/test_arithmetic_functions_audit.sage` where the two agree.

## Real intervals

The relative diameter of an interval is $(hi - lo)/|(lo + hi)/2|$ rounded up once, so it is the smallest number of the real field
that is not below the exact value. Sage's answer is an upper bound too, but it can be some units in the last place larger.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `RIF(1/3).diameter()` | `1.66533453693774e-16` | `1.66533453693773e-16` |
| `RIF('[2 .. 1]')` | keeps the ends in this order; its diameter is -1 | `ValueError` |
| `x + RIF(1)` | `x + 1` | `NotImplementedError` |
| `RIF(1, oo) + 1`, `RIF(1, oo).sqrt()` | `[2.0000000000000000 .. +infinity]`, `[1.0000000000000000 .. +infinity]` | `NotImplementedError` |
| `CC(1) + RIF(1)` | `TypeError` | `2.00000000000000` |
| `RIF(None)`, `RIF(GF(7)(3))`, `RIF('1.5?')` | `0`, `3`, `2.?` | `TypeError` |
| `RIF(int(0), int(0)).upper()` | `-0.000000000000000` | `0.000000000000000` |
| `bool(RIF(1, 2) == SR(1))` | `TypeError` | `False`, as for `RIF(1, 2) == 1` |
| `bool(RIF(3, 4) != log(8)/log(2))`, `bool(RIF(1, 2) != SR(1))` | `True` | `False`: 3 and 1 are in the intervals |
| `RIF(log(8)/log(2)).endpoints()` | `(3.00000000000000, 3.00000000000000)` | `(2.99999999999999, 3.00000000000001)` |

An interval that is no point neither equals a symbolic constant it contains nor differs from it: `bool(RIF(3, 4) == pi)` and
`bool(RIF(3, 4) != pi)` are `False`, a `TypeError` in Sage.
`bool(RIF(1) == cos(1)^2 + sin(1)^2)` is `True` here if the equality is proved, and a `TypeError` in Sage.

## Norms and systems over RDF and CDF

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `matrix(CDF, [[1e200]]).norm('frob')`, the same over RDF | `+infinity`: the square is past the doubles | `1e+200` |
| `matrix(CDF, [[1e-200]]).norm('frob')`, the same over RDF | `0.0` | `1e-200` |
| `matrix(RDF, [[1, 1]]).solve_right(vector(RDF, [2]))` | `(0.9999999999999996, 0.9999999999999999)`, the shortest solution but for rounding | `(2.0, 0.0)`, which solves the system exactly |
| `matrix(RDF, [[1], [1]]).solve_right(vector(RDF, [1, 2]))` | `(1.4999999999999998)`, least squares | `ValueError`: no solutions |

A system with more than one solution has no answer that is the right one: Sagebrush gives one with the other unknowns 0, as over QQ.

## Intervals, relations and algebraic coefficients in the symbolic ring

| Input | Sage 10.10 | Sagebrush | Reason |
|---|---|---|---|
| `bool(sqrt(2) < RIF(1,2))`, also with `==`, `!=` | `TypeError` | `False` | The constant lies inside the interval, so none of the three is certain; the same as between two intervals |
| `bool(x < RIF(1,2))` | `False` | `TypeError` | Nothing is known of the variable |
| `bool(SR['y'](0) < 1/w^2)`, w the generator of `QQ['x']['y']` | `True` | `TypeError` | A symbolic variable may be I, and the quotient is negative then |
| `SR(I) == 1` | `I == 1` | `False` | `I` is one number, in the Symbolic Ring or not: `I == 1` is False in both. Beside a symbolic expression the relation stays, as in Sage: `SR(2) == I` prints `2 == I` |
| `pi*e in AA`, `pi*e in QQbar` | `False` | an error in words | that `pi*e` isn't algebraic is an open question; `I*pi in QQbar` is False in both |
| `(sqrt(2) < pi)*(-1)`, `2 - (sqrt(2) < pi)` | `-sqrt(2) < -pi`, `-sqrt(2) + 2 < -pi + 2` | `-sqrt(2) > -pi`, `-sqrt(2) + 2 > -pi + 2` | A negative factor turns the relation round |
| `(SR(AA(2).sqrt())*x)^2` | `2.000000000000000?*x^2` | `2*x^2` | The square is exactly 2 |
| `(x^SR(AA(2))*(x+1)).coefficient(x, 2)` | `x + 1` | `1` | The product is x^3 + x^2 |
| `CyclotomicField(5).gen() < 1` | `False` | `True` | By real part, then imaginary part, under the embedding, as `QQbar`; Sage answers False to every `<` there |

A constant whose value the certified logarithms give, such as `log(27)/log(3)`, equals `AA(3)` and has its hash, so both are one key
of a dictionary; in Sage they are equal with different hashes. Pinned by `sage-tests/test_element_order_*` and
`test/sage_logforms.sage`. For factorizations with matrices as factors: `(F^2).value()` is `F.value()^2` in Sagebrush also when the unit
doesn't commute with the factors; Sage 10.10 moves the unit to the front.

## A field with `=` shows what was typed

In a formatted string, `{x=}` prints the text of the expression, then its value. Sage rewrites its own syntax into
Python before Python reads it, so the text it prints is the rewritten one. Sagebrush reads Sage's syntax itself.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `A.<a,b> = ZZ[]; print(f"{A.0 in A=} {A.1=}")` | `A.gen(0) in A=True A.gen(1)=b` | `A.0 in A=True A.1=b` |
| `print(f"{1_000.5=}")` | `RealNumber('1_000.5')=1000.50000000000` | `1_000.5=1000.50000000000` |

Pinned by `test/sage-deviations.test.ts`.

## Every entry of a matrix or vector is in its ring, or it is refused

`matrix(R, rows)`, `vector(R, entries)`, `change_ring` and an assignment convert an entry in one way. What Sagebrush does
differently, by reasons, with the inputs, is in `sage-tests/test_matrix_entries.deviations.md`. Three points of principle:

| Input | Sage 10.10 | Sagebrush | Why Sagebrush's is right |
|---|---|---|---|
| `matrix(RR, [[AA(2).sqrt()]])` | `1.41421356237309` | `1.41421356237310` | It is the nearest number of `RR`. |
| `matrix(QQ[['t']], [[GF(7)(3)]])` | holds `3` | `TypeError` | There is no map from `GF(7)` to `QQ`; `QQ` itself takes the residue's lift, as in Sage. |
| `matrix([[q, 7], [0, 1]]).is_invertible()`, `q` = i in `ZZ['z'].quotient(z^2 + 1)` | `NotImplementedError` | `True` | The determinant i is a unit. |
| `matrix(RIF, [[1]])*pi`, `matrix(RIF, [[1]]) + matrix([[pi]])` | over `SR` | over `RIF` | An interval stays one, as in `RIF(1)*pi`; no digit is lost, since the interval holds the number. With a variable, `matrix(RIF, [[1]])*x`, the refusal of `RIF(1)*x`. |

Pinned by `sage-tests/test_matrix_entries.sage` and the examples in `lib/_sage_matrix_sr.py`.

## Matrices over Qp and Zp: what the precision decides

An entry that is 0 only to its precision, such as `O(5^6)`, may be 0 or not. `K` is `Qp(5, 6)`.

| Input | Sage 10.10 | Sagebrush | Why Sagebrush's is right |
|---|---|---|---|
| `matrix(QQ, 3, range(1, 10)).change_ring(K).rank()`, `pivots()`, `is_invertible()`, `right_kernel()` | `2`, `(0, 1)`, `False`, a line | `NotImplementedError` | The determinant is `O(5^6)`: the matrix may be invertible. |
| `matrix(K, [[1, K(0, 6)], [0, 1]]).inverse()[0, 1]` | `0` | `O(5^6)` | It isn't known to be 0. |
| `matrix(ZZ, [[1, 2], [3, 4]])/Zp(5)(5)` | `RuntimeError` | a matrix over `Qp` | `1/5` is in `Qp`. |

An inverse over `Zp` can have more digits in Sage than the entries determine: row `p Z 13` of
`sage-tests/test_matrix_entries_ops.sage`, whose deviations file has the reasons and all other differences between two rings.

## Matrices over two rings that are equal, and spaces with one span

`A == B` is True when some ring has both rings' elements and the entries agree there, and False when no ring does, as in Sage. Two
spaces are equal when they have the same span. Sage's answers for vectors over larger rings, and the pairs that Sagebrush refuses,
are in `sage-tests/test_matrix_entries_meet.deviations.md`.

| Input | Sage 10.10 | Sagebrush | Why Sagebrush's is right |
|---|---|---|---|
| `A = matrix(RIF, [[1, 2], [3, 4]]); A.row_space() == (2*A).row_space()` | `False` | `True` | Both are the whole plane: the determinant isn't 0. |
| `A = matrix(RIF, [[3, 1]]); A.row_space() == A.row_space()` | `False` | `True` | The two have the same basis, `(1, 0.3333333333333334?)`. |
| `matrix([[QQ[['t']].gen(), 1]]).row_space()` | the module of `(t, 1)` | `NotImplementedError` | Only spaces over a field are computed yet. |

Pinned by `sage-tests/test_matrix_entries_meet.sage` and `test_matrix_entries_constants.sage`.

## Matrices beside each other are over the ring where their two rings meet

`A.augment(B)` and `A.stack(B)` give a matrix over the ring where the two base rings meet, the ring of a sum of two
entries. That is the rule in Sage's reference manual for both methods. Sage 10.10 follows it in `stack` and `block_matrix`; its `augment`
keeps the ring of `A` when `A` is over ZZ or GF(2), and converts the entries of `B` into it: residues become integers,
1/3 becomes 1 in GF(2), 1/2 and `a` in GF(4) are refused. Over GF(4), GF(8), ... it refuses a `B` over ZZ or GF(2) and reduces a vector over QQ.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `matrix(ZZ, [[1]]).augment(matrix(QQ, [[1/2]]))` | `TypeError` | `[  1 1/2]` |
| `matrix(ZZ, [[3]]).augment(matrix(GF(2), [[1]])).base_ring()` | `Integer Ring` | `Finite Field of size 2` |
| `matrix(ZZ, 2, 1, [2, 3]).augment(vector(GF(5), [3, 2])).det()` | `-5` | `0` |
| `matrix(GF(2), [[1]]).augment(matrix(QQ, [[1/3]]))` | `[1 1]` | `TypeError` |
| `matrix(GF(2), [[1]]).augment(matrix(GF(5), [[3]]))` | `[1 1]` | `TypeError` |
| `matrix(GF(2), [[1]]).augment(matrix(F, [[a]]))`, `a` the generator of `F = GF(4)` | `ValueError` | `[1 a]` |
| `matrix(F, [[a]]).augment(matrix(ZZ, [[3]]))`, `a` the generator of `F = GF(4)` | `TypeError` | `[a 1]` |
| `matrix(F, [[a]]).augment(vector(QQ, [1/3]))`, `a` the generator of `F = GF(4)` | `[a 1]` | `TypeError` |
| `matrix(ZZ, [[2^53 + 3]]).stack(matrix(RDF, [[0]]))[0, 0]`, `a` the generator of `F = GF(4)` | `9007199254740994.0` | `9007199254740996.0` |
| `matrix(RR, [[1]]).augment(matrix(AA, [[AA(2).sqrt()]]))` | `[1.00000000000000 1.41421356237309]` | `[1.00000000000000 1.41421356237310]` |
| `matrix(AA, [[AA(2).sqrt()]]).augment(matrix(QuadraticField(-1, 'i'), [[1]])).base_ring()` | `TypeError` | `Algebraic Field` |
| `matrix(SR, 0, 1).stack(matrix(GF(5), 0, 1)).base_ring()` | `Symbolic Ring` | `TypeError` |
| `matrix(QQ, [[1/2]]).stack(matrix([[1/GF(5)['x'].gen()]]))[0, 0]` | `3` | `TypeError` |
| `matrix([[ZZ['z'].quotient(ZZ['z'].gen()^2 + 1, 'q').gen()]]).stack(matrix([[GF(5)['z'].quotient(GF(5)['z'].gen()^2 + 1, 'q').gen()]])).base_ring()` | `Univariate Quotient Polynomial Ring in q over Integer Ring with modulus z^2 + 1` | `Univariate Quotient Polynomial Ring in q over Finite Field of size 5 with modulus z^2 + 1` |
| `matrix([[1/ZZ['x'].gen()]]).stack(matrix([[QQ[['x']].gen()]])).list()` | `TypeError` | `[x^-1, x]` |

A sum of numbers from the two rings decides in the same way: QQ and GF(5) have no common ring, so there is no matrix of both.
An integer or an algebraic number goes to the nearest number of RR or RDF. For `matrix(SR, 0, 1)` and residues Sage refuses every matrix that has
entries, and Sagebrush the empty ones too.

All pairs that differ are in `sage-tests/test_matrix_joins.deviations.md`, `test_matrix_join_basic.deviations.md` and
`test_matrix_join_rings.deviations.md`. Pinned by "matrices side by side are over the ring where their two rings meet, as one below the other" in
`test/sage-deviations.test.ts`.

A matrix with functions `f(x) = a*x`, `k(t) = t^3` among its entries, typed in or joined, holds functions of the arguments that the sum of its entries
has. Sage does the same where one function has all the arguments of the others, and in every sum and vector; else its matrix has no arguments,
or those of one function, by the order of the entries.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `matrix([[f, k]])` | `[a*x t^3]` | `[(t, x) \|--> a*x (t, x) \|--> t^3]` |
| `matrix([[f, k, f]])` | `[x \|--> a*x x \|--> t^3 x \|--> a*x]` | `[(t, x) \|--> a*x (t, x) \|--> t^3 (t, x) \|--> a*x]` |
| `matrix([[f], [1]]).augment(matrix([[1], [k]])).det()(3, 5)` | `TypeError` | `135*a - 1` |

Pinned by "a matrix of functions has the arguments of all of them" in `test/sage-deviations.test.ts`.

## p-adic zeros keep their precision

`O(p^n)` is a number of which `n` digits are known. Sage 10.10 turns it into the exact 0 in three places; here the result keeps the
precision of what was put in. `B = Qp(3, 2)`, `x = B['x'].gen()`, `K.<t> = Qq(9, 2)`; `w` is a root of `y^2 - 3` over `Zp(3, 3)`.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `(x - x)(t)`, where `x - x` prints as `O(3^2)*x` | `0` | `O(3^2)` |
| `(x - x + 3)(t)` | `3 + O(3^3)` | `3 + O(3^2)` |
| `B(K(0, 1))`, `B(t - t)` | `0`, `0` | `O(3)`, `O(3^2)` |
| `(1 + w).add_bigoh(-1)` | `1 + w + O(w^6)` | `O(w^-1)` |
| `Zp(3, 4)(Zq(9, 4, names='u')(1, -1))` | `0` | `O(3^-1)` |

An element of an extension that lies in the ground field converts to it, and is a member of it, whatever its valuation: `B(K(3))` and
`W(3) in B`, `W = B.extension(y^2 - 3)`, are a `NotImplementedError` in Sage. As in Sage `W(3) in ZZ` and `w^2 in QQ` are False, though
`w^2 == 3`; members of ZZ and QQ are the elements of `W` that are 0 or have no positive valuation there.

`K(0, 1) == B['x'](3)` is True: `K(0, 1)` is `O(3)`, and 3 is 0 to that precision, as in `K(0, 1) == B(3)`, which is True in Sage too.
Sage says False of the polynomial, and True of `B['x'](0)`.

A power series over a ramified extension keeps the coefficients that are 0 to a precision in every operation, as one over `Qp` does. Sage
keeps them in a product with a number and drops the last ones in most others; over an unramified extension Sagebrush does the same.
`E = Qp(5, 4).extension(y^2 - 5, names='e')`, `P = PowerSeriesRing(E, 'z')`:

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `P([1, E(0, 1)])^2` by `*` | `1 + O(e^8)` | `1 + O(e^8) + O(e)*z + O(e^2)*z^2` |
| `P([1, E(0, 2)], 3) + P([1, 0, E(0, 1)], 3)` | `2 + O(e^8) + O(z^3)` | `2 + O(e^8) + O(e^2)*z + O(e)*z^2 + O(z^3)` |
| `P([1, E(0, 1)]).integral()` | `(1 + O(e^8))*z` | `(1 + O(e^8))*z + O(e)*z^2` |

Two series over different rings, and a series and a number, are equal when they have the same digits in their common ring, whichever
stands first. With `b = PowerSeriesRing(Qp(3, 2), 's').gen()` and `k = PowerSeriesRing(Qq(9, 2), 's').gen()`:

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `b == k`, `k == b` | `False`, `False` | `True`, `True` |
| `b + O(b^3) == k + O(k^3)`, and the same in Laurent series rings | `True` | `True` |
| `Zp(3, 2)(1, -1) == Zq(9, 2, names='u')(1, -1)`, both `O(3^-1)` | `ValueError` | `True` |

`k - b` is `0` in both, to the precision of its coefficients. As in Sage no series over an extension is a member of a power series
ring over `Zp`, `Qp`, `ZZ` or `QQ`, though it can be equal to one that is; in a Laurent series ring it is a member.

Of the exact power series over an extension only 0 is in `ZZ['x']`, `QQ['x']`, `Zp(3)['x']` and `Qp(3)['x']`, as in Sage. A truncated one is
there when its coefficients are, but over an unramified extension not in `ZZ['x']`. Over `Zq(9)`, where `f in QQ['x']` is an
`AttributeError` in Sage, the answer is the one over `Qq(9)`.

Pinned by `sage-tests/test_padic_b6084.sage`, `test_padic_b6084_round2.sage`, `test_padic_b6084_round3.sage` and
`test_padic_series_in_polynomial_rings.sage`.

## Functions of callable expressions keep the arguments

With `a = var('a'); f(x) = a*x; h(y) = y + a`, a function of `f` is a callable expression with the arguments of `f`, so that `sin(f)(3)`
is `sin(3*a)`. Sage 10.10 has this for `sin`, `exp`, `gamma` and its other older functions. It refuses `f` in the rest, or drops the
arguments. Sagebrush does the same for every function; the arguments of several callables are joined as in Sage's `f + h`.

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `erf(f)`, `sec(f)`, `sgn(f)`, `dilog(f)`, `erfc(f)` | `TypeError` | `x \|--> erf(a*x)`, … |
| `arctan2(f, h)`, `max_symbolic(f, h)`, `beta(f, 2)` | `TypeError` | `(x, y) \|--> arctan2(a*x, a + y)`, … |
| `floor(f)`, `ceil(f)`, `binomial(a, f)` | `floor(a*x)`, which has no arguments to call it with | `x \|--> floor(a*x)`, … |
| `sin(f).simplify_full()`, `.expand_log()`, `factor(sin(f))` | `sin(a*x)`, which has no arguments to call it with | `x \|--> sin(a*x)` |
| `matrix([[p, q]])` for `p(x) = x; q(y) = y` | over `SR`, so `(2, 3)` is a `ValueError`; in some longer sessions over the functions of `(x, y)` | always the functions of `(x, y)`, as for `vector([p, q])` |
| `J.diff(2)` of a vector `J(x, y) = …` | the Jacobian with each entry differentiated by its own first variable | `TypeError` (the second derivatives are no matrix); of functions of one variable the derivatives |
| `binomial(f, h)` | `x \|--> binomial(a*x, a + y)` | `(x, y) \|--> binomial(a*x, a + y)` |
| `f == QQ['x'].gen()` | `RuntimeError` | `x \|--> a*x == x` |

## Operations with infinite sets

| Input | Sage 10.10 | Sagebrush | Reason |
|---|---|---|---|
| `Set(ZZ) & Set([1]) == Set([1])` | `False` | `True` | The intersection has the one element 1. A formal set that is finite is compared by its elements; infinite ones as in Sage, by the way they are made |
| `W = Set([1, 2]); (Set(ZZ) & W) + W` | lists 1 and 2 twice, `cardinality()` 4 | `{1, 2}` | |
| `Set(Primes()) & Set([1, 2])`, also with `+`, `-` and `^^` | `TypeError` | the formal set | As in the other order |
| `Set([1/2, 4]).issubset(Set(ZZ))` | doesn't end | `False` | 1/2 is no integer |
| `list(Set(GF(2)^1))`, `Set(GF(2)^2).is_empty()` | `TypeError` | `[(0), (1)]`, `False` | |
| `list(Set(ZZ) & Set([17, 8, 3, 1/2, 3/2]))` | `[17, 3, 8]` | `[8, 17, 3]` | The same elements in another order, so indices and ranks differ too: the common elements are put into a new set, in the order that set has here |
| `0 in Set(Primes()) & Set(GF(2)^2)`, and the other operations with `Set(Primes())` on the left | `TypeError` | the formal set | As in the other order |

Pinned by `sage-tests/test_set_infinite_dev.sage`. The operations that agree are in `sage-tests/test_set_infinite.sage` and `test_set_formal.sage`.

## Real and other vectors in a module over QQ or ZZ

A vector over `RR`, `RDF` or `RealField(n)` is in a proper subspace of `QQ^n` if it is there exactly, or if the coordinates found from its entries, in its own field, give the vector again.
So `(1/3, 1)` is in the span of `(1, 3)` and `(0.1, 0.3)` isn't, as in Sage.

| Input | Sage 10.10 | Sagebrush | Reason |
|---|---|---|---|
| `vector(RR, [0.1, 0.3]) in (QQ^2).span_of_basis([[1,1],[0,1]])` | `False` | `True` | The space is all of `QQ^2`. At the last bits of a vector the two may differ in other proper subspaces too |
| `vector(SR, [0, 0]) in (QQ^2).subspace([])` | `False` | `True` | It is the zero vector |
| `vector(O, [1, 3]) in QQ^2`, `O` the ring of integers of `QuadraticField(-1)` | `False` | `True` | A vector over `O` has the field as its base ring here; over the field Sage says `True` too |
| `vector(RR['x'], [1, 3]) in (ZZ^2).span([[1,0],[0,1]])` | `False` | `True` | As over `RR` |

Pinned by `sage-tests/test_module_sums_dev.sage`; the answers that agree by `sage-tests/test_module_sums.sage`.
