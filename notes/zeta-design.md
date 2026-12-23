# Real zeta

`scipy.special.zeta` for real input runs in one kernel,
`src/runtime/zeta.ts`: scalars, 0-d arrays, arrays, float32 and the
private `_real` helpers. Broadcast and cast come first (weak scalars
included). The kernel computes in double and rounds float32 on store.
Complex Riemann arguments keep the older scalar code.

## Riemann, one argument

Chebyshev interpolation of the regular part of the Laurent expansion
(DLMF 25.2.4) near the pole and of the scaled Dirichlet series (25.2.1)
farther out. With mpmath at 65 digits each row is
`mp.chebyfit(f, [left, right], n)`, every coefficient rounded once. The
last column is the estimated absolute error of the interpolation.

| f(t) | left | right | n | estimate |
| --- | ---: | ---: | ---: | ---: |
| ζ(1+t) − 1/t, with f(0) = Euler's constant | −2 | 1 | 17 | 1.4e−20 |
| ζ(8+t) − 1/(7+t) − 1 | −6 | 6 | 24 | 8.6e−19 |
| (ζ(34+t) − 1) 2^(34+t) − 1 | −20 | 20 | 30 | 2.2e−15 |
| Γ(2+t) / (π (2π)^(1+t)) | 0 | 1 | 25 | 2.6e−25 |

The third error is multiplied by at most 2^−14. Above 54 the value rounds
to 1. For |s| < 1e−9 the linear expansion at 0 is enough (25.6.11).

For s = −a < −1 use the functional equation (25.4.2). s/2 is reduced to
[−1/2, 1/2] before the sine, so the zeros and the signs beside them are
kept. The gamma factor comes from the fourth row by recurrence for a < 8,
and above that from

    sqrt(2a/π) (a/(2πe))^a exp(1/(12a) − 1/(360a³) + …)

with nine Stirling terms (5.11.1). The low part of a/(2πe) goes into the
exponent, and the power is applied as two halves after the sine. Beyond
a = 272 even the smallest nonzero sine there cannot keep the product
finite.

## Hurwitz, q > 0

With v = q + n, Euler–Maclaurin (25.11.5) gives

    Σ_{k<n} (q+k)^−s + v^(1−s)/(s−1) + v^−s/2 + Σ_{j≤16} B_2j/(2j)! (s)_(2j−1) v^(−s−2j+1).

The remainder is at most the next term. Relative to v^−s, which is itself
no more than the sum, that is

    |B_34|/34! · (s)_33 / v^33  ≤  2.01 (2π)^−34 ((s+16)/v)^33,

by the inequality of the means for (s)_33 = s(s+1)…(s+32). For
v ≥ 8 + s/2 the quotient (s+16)/v is at most 2, so the bound is
1.26e−17 < 2^−56. It holds for every s > 1; this is why there is no
separate method for large s. The head stops early when the integral bound
on all that follows is below 1e−17 of the sum. For large s that happens
after some twenty terms at most, since (1+1/q)^−s falls by e^−1.8 or so
per step when q < 8 + s/2.

Above s = 1100 only q^−s is kept. It is nonzero only for q < e^(745.2/1100)
< 2, and then the second term is below 1.5^−1100 of the first.

Rounding: powers return an unevaluated sum of two doubles (error about
0.02 ulp), and the head and the tail are added with compensation. The low parts reach 2^−8
of the terms, so in the sum below, which can have 10^6 of them, their
running total is folded into the head at every step. q + k can round at a
change of binade. The lost part is restored through the derivative of
the summand and of the tail. If the sum is below 2^−1000 it is computed
again scaled by 2^128 and rounded once, because each subnormal term would
otherwise round by itself.

## Hurwitz, q < 0 and integer x

Let n = ceil(−q), f = q + n and g = 1 − f, both in (0, 1). Then

    ζ(x, q) = Σ_{j<n} [(f+j)^−x + (−1)^x (g+j)^−x] + ζ(x, f+n).

g = 1 − n − q is exact. f is exact for q < −1, and so are f + j and g + j.
For −1 < q < 0 the part of f lost in rounding is carried along. For even x
everything is positive. For odd x the two halves can cancel completely (at
f = 1/2), which is how the sum taken in order lost every digit. Each
bracket is instead

    ± m^−x (1 − exp(−x log1p(|g−f|/m))),   m = min(f, g) + j,

by log1p and expm1 when x|g−f| < m/4, and otherwise as the difference of
two powers before their last rounding. All brackets have the sign of
g − f, so they add up without cancellation.

One subtraction is left for odd x and f > 1/2: negative brackets against
the positive ζ(x, f+n). The function really changes sign there, and near
such a zero a few ulps of the two parts are many ulps of the result. The
condition number |q ∂ζ/∂q / ζ| = |q x ζ(x+1, q) / ζ(x, q)| covers it: the
first bracket is at most m^−x, and |q| ≥ m makes the numerator at least
x m^−x.

m^−x can overflow while the bracket is finite (x ≥ 1024, f near 1/2), so
above 2^1000 the bracket is formed from (2m)^−x and scaled by 2^x. An
infinite result has the bracket's sign.

The number of terms at negative bases is bounded at 10^6 per value and per
call before anything is computed. The refusal and its text come from
`_admit`, as for the other functions with variable work.

## Conventions

At nan, infinities, poles and outside the domain the values are SciPy
1.18.1's, including inf for (1, nan) and for (nan, q) with q = 0, a
negative integer or −inf. Finite arguments get the true value where
SciPy overflows internally, e.g. ζ(1e308, 1.5) = 0 (SciPy: nan).

## Checking

`zeta/reference.py` evaluates both functions to 60 digits and writes the
expected rows of `test/scipy_zeta_fast.py`; that file's header has the
command.
