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

## Numerical approximations are correctly rounded

On December 13, 2026, the ruling for `N()`, `n()` and `numerical_approx()` was to
print only correctly rounded results or raise. Rounding the operands first can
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
