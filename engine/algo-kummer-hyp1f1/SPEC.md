# spf.hyp1f1: the confluent hypergeometric functions M, U and 0F1

## The calls it serves
| user call | here |
|---|---|
| SciPy `hyp1f1(a, b, x)`, x real or complex | `hyp1f1`, `hyp1f1_c` |
| SciPy `hyperu(a, b, x)`, x real | `hyperu` |
| SciPy `hyp0f1(v, z)`, z real or complex | `hyp0f1`, `hyp0f1_c` |
| MATLAB `hypergeom(a, b, z)`, a and b scalars | `hyp1f1`, `hyp1f1_c` |
| MATLAB `hypergeom([], b, z)` | `hyp0f1`, `hyp0f1_c` |
| MATLAB `kummerU(a, b, z)`, z real or complex | `hyperu`, `hyperu_c` |
| R: nothing in base R; packages (`gsl`, `fAsianOptions`) offer the same functions | the same |

One call is one point; broadcasting over arrays is the front end's. Parameters a, b (and v) are real doubles.

The engine had none of these functions (the catalogue entry's `existing` is null); this pack adds them on top of its ball arithmetic.

## Definitions
- `M(a, b, z) = sum_k (a)_k / (b)_k z^k / k!` (DLMF 13.2.2), entire in z.
- `U(a, b, z)`: Kummer's equation's solution with `U ~ z^-a` as z -> oo, |ph z| < 3 pi/2 (13.2.6), principal branch.
- `0F1(b; z) = sum_k z^k / ((b)_k k!)`.

## Result
`Eval { value, err, status, mant, exp, mant_err, method, bits, steps }` for real functions; for complex ones `EvalC { re, im, err, status, mant, exp, mant_err, method, bits, steps }`, where `err`, `mant` and `mant_err` are pairs (real part, imaginary part) and both parts share `exp`.
- `value`: the double. `|value - f| <= err`: a bound computed with the value, not an estimate (see "What is proved"). An infinite value always has `err` = inf, for each part of a complex result: f itself is finite there, except at a pole and at z = +-inf. `mant` and `mant_err` tell how large it is.
- `mant 2^exp`: the same value without overflow or underflow, `|mant 2^exp - f| <= mant_err 2^exp` (complex: for each part). This is the scaled form: `e^-x M`, `log|M|`, `sign` follow from it. It has full accuracy with status `Ok`. When the double overflows or underflows, work stops as soon as that is certain, and `mant_err` says how much of `mant` is known (it can be infinite: then `mant` is, too); with `Options.scaled` it goes on to the accuracy of `Ok` (not past exponents of 10^9, and not past the budget: where that ends first, the status is usually still `Overflow` or `Underflow` and `mant_err` says what was reached, but it can be `Inaccurate` or `Failed` although the default run, which stops earlier, is certain of the overflow or underflow: RESULTS.md, "A second reference"). The reverse happens too, rarely: `hyperu_c(133.5, -155.94618504363626, -1248.1579183728052, 0)` is `Failed` by default and `Underflow` with `scaled` ("Not done"). A caller who gets a refusal should also ask with the other setting of `scaled`.
- `status`:
  - `Ok`: `mant_err` is below 0.51 ulp of `mant`; for complex results the two bounds together, `|mant_err|`, are below 1.1 x 2^-53 `|mant|` (so each is; one part alone may be small against |f| and then has fewer correct digits of its own, but never a bound larger than this). `err` is `mant_err` scaled and rounded up to a double, so for |f| below about 1e-291 it can be up to 1e-323 larger than that.
    A part of a complex result can be far smaller than the bound, for example Im f when Im z is subnormal. It is then returned as 0, or as a small number, with that bound: `Ok` promises the accuracy of the whole, not of each part alone.
  - `Overflow`: |f| is above the largest double, and the sign of the infinity is certain. `Underflow`: |f| is below 2^-1022; the value is subnormal or 0 and `err` is absolute. For complex results it is `Overflow` when one part is above the largest double, and `Underflow` when both parts are below 2^-1022 (|f| can then be up to sqrt(2) times that). With `Overflow` an infinite part is certain: that part of f has this sign and is at least (1 - 10^-12) 2^1024 in absolute value. The other part can be so small against |f| that its bound, a double times 2^exp, is above the largest double: nothing is then known of it as a double, and it is NaN with `err` = inf (`hyp1f1_c(1.12, 1.18e-285, 887.3, -4.4e-283)` is inf + NaN i); its `mant` and `mant_err` still hold.
  - `Pole`: b = 0, -1, -2, ... (M: value +inf; 0F1: NaN), or z = 0 for U where U is infinite.
  - `Domain`: NaN, an infinite parameter, or `hyperu` at x < 0 where U is not real: value NaN.
  - `Inaccurate`: the accuracy was not reached within the budget. The best value and its (large) bound are returned.
  - `Failed`: no value within the budget: NaN, err = inf.
  - `Stopped`: `Options.stop` returned true: NaN, err = inf.
- `limited`: only with `Inaccurate` and `Failed`: larger `max_steps` and `max_bits` may give the value. False: no method here reaches it with any (a series of 2^53 terms and more counts as out of reach, since the indices are doubles).

**A caller must look at `status`**: `Inaccurate` and `Failed` are the refusals. No other status is ever given to a value that missed the bound. A front end that returns the value alone must return NaN for both of them, not the best value.

`Options { max_steps: 200000, max_bits: 12000, scaled: false, stop: None }` bound the work, as the caller likes; `*_with` takes them. The pack has no limits of its own but those of its arithmetic: log Gamma's 4096 bits (used to 4000, so the methods that need Gamma end there), the balls' 2^24 bits (used to a quarter), and 2^53 terms. `max_steps` counts for one attempt; at p bits an attempt has at most 1200 max_steps / p, the expansions a tenth of max_steps (at least 20000), a quadrature 12.5 max_steps / p nodes, and all attempts of a call in balls together 3000 max_steps bit-steps (one term at p bits counts p + 1600, twice that for complex z, a node 216p, 2160p for complex z, a step of the recurrence a quarter of its bits), which is a few seconds by default. Quadrature may use half of what is left when a connection formula can still be tried after it. A caller without a limit asks again with 4 times the steps and twice the bits while the result is `limited`.

## Methods and bounds
Every method is written once over an arithmetic of enclosures (`src/num.rs`): first a double-double with a running error bound (100 bits), then, if fewer than 60 bits of the result are certain, `sagebrush-ball` at 128 bits and more until 60 are. Rounding errors are therefore always inside the bound. What follows bounds the truncations. Notation: a, b real; Re z >= 0 and Im z >= 0 are reached by Kummer's transformation (13.2.39) `M(a, b, z) = e^z M(b-a, b, -z)` and conjugation.

- **T1, power series** (M, 0F1; `taylor`). For b + k > 0 every later term ratio is at most `rho = (1 + |a-b|/(b+k)) |z| / (k+1)`, because `|a+j| / (b+j) <= 1 + |a-b|/(b+j)`, and that decreases in j. The sum stops when the last term is below 2^-p of the largest and rho < 1; the rest is at most `|t_k| rho/(1-rho)`. If rho >= 1 (or b + k <= 0) still holds at the last term the budget allows, the series is refused before it starts. For 0F1 rho is `|z|/((b+k)(k+1))`. When b is very negative and the terms are already negligible, the terms up to b + k > 1 are bounded, not summed (logarithms of the ratios, each rounded up by 1e-5), with the exact distance of b to the integers at the one or two factors where it matters.
- **T2, the expansion for large z** of `z^a U(a, b, z)`, `S(a, c; z) = sum_s (a)_s (c)_s / s! (-1/z)^s`, c = a - b + 1 (13.7.3).
  - *Re z >= 0: the remainder after n terms is at most the absolute value of term n, for every n with a + n > 0 and c + n >= 0.* Proof. For a > 0, `U = z^-a / Gamma(a) int_0^oo e^-t t^(a-1) (1 + t/z)^(-c) dt` (13.4.4 with t/z for t, the ray turned back to the axis, which is allowed for Re z >= 0, z not 0). Taylor's formula with integral remainder: `(1+w)^(-c) = sum_(s<n) (c)_s/s! (-w)^s + (c)_n/n! (-w)^n n int_0^1 (1-u)^(n-1) (1+uw)^(-c-n) du`. With w = t/z, Re w >= 0, so |1 + uw| >= 1, and -c-n <= 0 makes the last integral at most 1/n in absolute value. Integrate against `e^-t t^(a-1)/Gamma(a)`: the remainder is at most `|(c)_n/n! z^-n| Gamma(a+n)/Gamma(a)`, which is |term n|. For a <= 0 with a + n > 0 the identity continues analytically in a (at fixed c), and `Gamma(a+n)/|Gamma(a)| = |(a)_n|`. QED
  - *Re z < 0*: DLMF 13.7.4 - 13.7.9 (Olver 1965) with the constant for the region of figure 13.7.1 in which z lies; no bound, so no value from this method, inside the figure's shaded region. chi(n) is replaced by the larger `sqrt(pi (n+1)/2)` (Gamma(x+1/2)/Gamma(x) <= sqrt x at x = (n+1)/2).
  - *Where the sum stops.* Any n that satisfies the conditions above may be the last, whatever the terms do: the first proof uses only Re z >= 0, a + n > 0 and c + n >= 0, and 13.7.4 - 13.7.9 hold for every n >= 0, with conditions on z and |b - 2a| alone. Neither compares terms, so the choice of n decides how good the bound is, not whether it holds. The code goes on to n = max(-a, -c, 0) + 1 at least, and then stops at the first term that is below 2^-p, or that is no smaller than the one before it once n^2 >= |a c| (the size of a complex term is taken as |Re| + |Im|, so for complex z it may also stop where the terms still fall, by less than a factor sqrt 2). Before that, terms that rise at first (|a c| > |z|) may fall later. After it they do not: the ratio of term n+1 to term n is `(n+a)(n+c) / ((n+1) |z|)`, and the derivative of (n+a)(n+c)/(n+1) in n is `1 - (a-1)(c-1)/(n+1)^2`, which is not negative there, because `(n+1)^2 >= |a c| + 2n + 1 >= a c - a - c + 1 = (a-1)(c-1)`.
  - A sum whose terms pass 2^(p/2) is given up at p bits, and tried again with twice as many, up to 4000: this lack is cured by bits. Too many terms before the conditions hold, or no steps left, are not, and end the method. In balls the expansion (T2 to T4) is also ended when a higher precision raised its accuracy by less than 8 bits, but only once it has more than 8 bits: beside a pole of a Gamma function its result is an enclosure of 0 until the precision covers the distance to the pole. And it is ended when it has at most 8 bits while a series or a quadrature has more ("Not done", tiny b).
  - If a or c is 0, -1, -2, ... the sum is finite and exact ("Finite").
- **T3, M for large z**: 13.2.41 with the lower signs for Im z >= 0 (-z = e^(-i pi) z), both U's by T2. For real z > 0 M is real, so it is the real part of the right-hand side: `e^(i pi a)` becomes cos(pi a), and the bounds of T2 on the cut hold for the parts.
- **T4, 0F1 for large z**: `0F1(b; z) = e^(-zeta/2) M(b-1/2, 2b-1, zeta)`, zeta = 4 sqrt z (from 10.16.5 or 13.6.9), put in T3; with `Gamma(2b-1)/Gamma(b-1/2) = 2^(2b-2) Gamma(b)/sqrt(pi)`, which has no pole at b = 1/2. For z < 0 the two terms are conjugate and T2's first case applies to both.
- **T5, U from two power series** (13.2.42), b not an integer. Near an integer the two parts cancel; the enclosures see it and the precision grows.
- **T9, U for b an integer** (13.2.9; 13.2.40 first if b < 1). With b = n + 1, n >= 0, and a not one of 0, -1, -2, ...:
  `U(a, n+1, z) = (-1)^(n+1) / (n! Gamma(a-n)) sum_k (a)_k / ((n+1)_k k!) z^k (ln z + psi(a+k) - psi(1+k) - psi(n+k+1)) + 1/Gamma(a) sum_(k=1..n) (k-1)! (1-a+k)_(n-k) / (n-k)! z^-k`.
  - The finite sum is exact but for rounding. It is computed as `(n-1)! z^-n / Gamma(a)` times the first n terms of the series of M(a-n, 1-n, z).
  - The bracket L_k is computed once, at k = 0, and then by `L_(k+1) = L_k + 1/(a+k) - 1/(k+1) - 1/(n+1+k)` (5.5.2). *Its tail:* let t_k be the terms of the series of M, r < 1 the bound of their later ratios (T1), and a + k >= 1. Each later step changes L by at most 2 in absolute value, since its three terms are at most 1, 1 and 1, with signs +, -, -. So `|L_(k+j)| <= |L_k| + 2j`, and the rest is at most `sum_(j>=1) |t_k| r^j (|L_k| + 2j) = |t_k| (|L_k| r/(1-r) + 2r/(1-r)^2)`.
  - psi is taken from 5.5.2 up to an argument of 24 and then from 5.11.2, whose error for positive arguments is below the first term left out (from the integral 5.9.15); in balls from the engine's digamma.
  - 1/Gamma(a-n) is `(a-1)(a-2)...(a-n) / Gamma(a)` for n <= 2000, so a beside an integer loses nothing.
  - Cancellation between the two parts, and in the series, is seen by the enclosures as in T5. Used for |b| < 10^6.
- **T6, U by quadrature**, x > 0. `Gamma(a) U(a, b, x) = int_R f(s) ds`, `f(s) = e^(-x e^s + a s) (1 + e^s)^c`, c = b-a-1 (13.4.4, t = e^s). The trapezoidal rule with step h is off by at most `2N / (e^(2 pi theta/h) - 1)` if `int |f(s + i y)| ds <= N` for |y| < theta (Trefethen and Weideman 2014, theorem 5.1). With t = r e^(iy): `|e^(-xt)| = e^(-x r cos y)`, `(1+r) cos(y/2) <= |1+t| <= 1+r`. Substituting r = r'/cos y, `1 + r'/cos y <= (1+r')/cos y`: *N = K int f*, `K = cos(theta)^-(a + max(c,0)) cos(theta/2)^-max(-c,0)`. So the error is relative, with a known constant, for all parameters: theta is chosen to maximise h, and h shrinks only like 1/sqrt(a + |c|), as the peak does. The tails: f has one maximum (its logarithm's derivative has the sign of a quadratic in t with one positive root); beyond a node the derivative is bounded on that side by the formulas in the code, so the terms left out are below a geometric series.
  U(a) for a below 1 (or below 4 and more, for speed) comes from U at a + m and a + m + 1 by the recurrence 13.3.7. The two coefficients are polynomials in a, b, x and are computed in long balls (up to 2m bits more), because enclosures of the values themselves would widen by up to 1.28 bits a step. If a < 1 and b < 1, 13.2.40 is used first.
- **T7, U for complex z**, by the same rule on the ray ph t = -chi, chi = (2/3) ph z (0 for ph z <= pi/4), up to and on the cut ph z = pi. N is `cos((chi+theta)/2)^-max(-c,0)` times the real integral at |z| cos(ph z - chi + theta), which T6 encloses. The bound is absolute; cancellation then shows in the final test.
- **T8, M by quadrature**, real x, b > a > 0 (13.4.1 with t = 1/(1+e^-s)), where the series would be long. With r = e^s: `Re(t(s+iy)) - t(s) = t(1-t)(1 - cos y)(r-1)(1+r)/|1 + r e^(iy)|^2`, at most `tan(theta/2)^2 / 2` in absolute value, so `K = e^(|x| tan(theta/2)^2/2) cos(theta/2)^-b`.

The order in which methods are tried is a heuristic (`m_methods`, `u_methods`, `f_methods`). It affects time only: a value is accepted by its bound.

**Exact zeros.** If a (or b-a; for U, a or a-b+1) is -m, m <= max(100, max_steps / 2000), and 128 bits do not give the accuracy, the finite sum is computed exactly in integers and 0 is returned when it is 0: M(-2, 3, 2) = 0. Other zeros at a double are not decided: `Inaccurate` with |f| <= err (none was met).

## What is proved, and what is not
Proved, given the named theorems and the engine's ball arithmetic: `|value - f| <= err`, in every status that gives a finite err. This rests on
- the error bounds of double-double operations (Joldes, Muller and Popescu 2017: algorithms 4, 6, 7, 10 and 17 with 2u^2, 3u^2 + 13u^3, 1.5u^2 + 4u^3, 7u^2 and 15u^2 + 56u^3; `src/pair.rs`), counted as 64u^2, plus 1e-285 for the underflow of a product's error;
- double arithmetic that rounds to nearest, and logarithms of magnitudes in doubles rounded outwards by margins (1e-3 bit and more against errors near 1e-13);
- figure 13.7.1 of the DLMF, read from the picture.
Not proved: that a value is always found within the budget. RESULTS.md has the counts.
Not claimed: monotonicity, or symmetric rounding (values are within 0.51 ulp, not correctly rounded).

## Special values and limits
- M: a = 0 or x = 0 gives 1. b = -n: `Pole`, except a = -m with m <= n, where the finite sum is used (the limit a -> -m at fixed b; SciPy does so for real x and a < 0, but returns inf + 0i for complex z).
- M(a, b, +inf) = sign(Gamma(a) Gamma(b)) inf, or the sign of the leading term for a = -m; M(a, b, -inf) = 0 for a > 0 or b - a = 0, -1, ..., else sign(Gamma(b) Gamma(b-a)) inf.
- U(a, b, 0) is the limit from the right: finite for b < 1, or a = -m; else `Pole` with value sign(Gamma(a)) inf. U(a, b, +inf) = 0, 1, inf for a > 0, = 0, < 0.
- `hyperu` at x < 0 is real, and given, when a is an integer and a or a-b+1 is 0, -1, ...; else `Domain`: use `hyperu_c`.
- `hyperu_c` on the cut: Im z = +0 is ph z = pi (the DLMF's principal value, MATLAB's), Im z = -0 is ph z = -pi. M and 0F1 have no cut; an imaginary part of +-0 gives the real function, with +0 as the result's imaginary part, also for -0.
- Finite but enormous x > 0: M for x > 10^18 with (|a|+1)(|a-b|+1) < x/10, |a|, |b| < 10^14 and a not 0, -1, ..., and 0F1 for z > 10^36 with |b| < 10^8, are `Overflow` at once, with `mant` infinite: there the leading term e^x x^(a-b) Gamma(b)/Gamma(a), or e^(2 sqrt z) times a power, decides size and sign.
- The quadrature for U is not used when its parameters (after 13.2.40) add up to more than 10^16.
- `hyperu_c` with |z| < 10^-305 or > 10^300 has no quadrature; the connection formulas (T5, T9) serve small |z| and the expansion (T2) large |z|.
- M(a, b, z) for Re z < -10^18, b - a = -n (n = 0, 1, ...), |a|, |b| < 10^14 and b not 0, -1, ...: `Underflow` at once, value 0, with `mant` = 0, `exp` = -10^18 and `mant_err` = 1. Proof: M = e^z M(-n, b, -z). Term k of the finite sum is `(-n)_k (-z)^k / ((b)_k k!)`; `|(-n)_k / k!| <= 2^n`, and of the factors of (b)_k one is at least 2^-1074 in absolute value (b is a double, not an integer below 1) and the others at least 1/2. So the sum is below `(n+1) 2^(2n+1074) max(1, |z|)^n`, which with n < 2 x 10^14 and |z| < 2^1025 is below 2^(3 x 10^17), and |e^z| < 2^(-1.44 x 10^18).
- 0F1(b; +inf) = sign(Gamma(b)) inf; 0F1(b; -inf) = 0 for b > 1/2, else `Domain`.
- Complex z with an infinite part: `Domain`, with one exception: for M and 0F1, z = +-inf with an imaginary part of +0 or -0 gives the real function's limit.

## Differences a user can see
Against SciPy 1.18.1 (each run there; the left value is SciPy's):
| call | SciPy | here | why |
|---|---|---|---|
| `hyp1f1(-1, 2, inf)` | inf | -inf | M = 1 - x/2 |
| `hyp1f1(-2, 3, 2)` | 5.55e-17 | 0 | 1 - 4/3 + 1/3 |
| `hyp1f1(0, -2, 1)` | inf | 1 | the sum stops at its first term; for real x SciPy does this for a = -1, -2 but not for 0 |
| `hyp1f1(-1, -1, 1+1j)`, `(-1, -2, 1+0j)`, `(-2, -3, 0.5+0.5j)` | inf+0j | 2+1i, 1.5, the polynomial | a = -m, b = -n, m <= n: the same finite sum for complex z |
| `hyp1f1(1, -0.5, 800)` | inf | -inf, `Overflow` | Gamma(-0.5) < 0 |
| `hyp1f1(1, 3, inf)`, `hyp1f1(1, 1, inf)` | does not return; nan | inf | the limits; at x = +-inf SciPy often gives nan, and for some parameters does not return |
| `hyp1f1(1, inf, 1)` | 1 | NaN, `Domain` | infinite parameters are refused |
| `hyperu(-1, 2, 0)` | inf | -2 | U = x - 2 |
| `hyperu(0, 2, 0)` | inf | 1 | U(0, b, z) = 1 |
| `hyperu(-0.5, 1, 0)` | inf | -inf | -log x / Gamma(a) |
| `hyperu(1, 1, inf)` | nan | 0 | the limit |
| `hyperu(-2, 3, -1)` | nan | 21 | the polynomial |
| `hyperu(100, 2.5, 50)` | nan | the value | |
| `hyperu(1.5, 300, 2)` | nan | inf, `Overflow` | U is above the largest double; `mant 2^exp` has it |
| `hyp0f1(1, 1e6)` | 0 | inf, `Overflow` | I_0(2000) |
| `hyp0f1(1, inf)`, `(1, -inf)` | nan | inf, 0 | the limits |
| `hyp0f1(inf, 1)` | 1 | NaN, `Domain` | infinite parameters are refused |
A front end that must copy SciPy at a pole has it in `status` (`Pole`: M inf, 0F1 nan, as SciPy; `hyp0f1_c` there is nan + nan i, SciPy's nan + 0i).

MATLAB was not run (none on the VM). From its documentation: `hypergeom` and `kummerU` take complex z and also complex a, b, which are not served here. Its results for numeric input are doubles, as here.

R: no function in base R; nothing to compare.

## Tested ranges
The bounds have no limit on the parameters but those named above. Random points were compared with references in these ranges (regions and counts in RESULTS.md); outside them only the proof speaks.
| function | a | b | argument |
|---|---|---|---|
| `hyp1f1` | +-10^5 (x to 30), +-2000 (x to 2000), +-1000 (x to 10^6) | +-10^5 (x to 3000), +-1000 (x to 10^6); 10^-323 to 10^-10 with abs(a) <= 60 | +-10^6 with abs(a), abs(b) <= 20; to -10^300 with abs(a), abs(b) <= 50 |
| `hyp0f1` | | +-10^5 (x to 10^6), +-3000 (x to 10^10) | +-10^12 with abs(b) <= 20; to -10^300 with abs(b) <= 50 |
| `hyperu` | +-10^5; 10^6 to 10^15 against the integral | +-10^5 | 5 x 10^-324 to 10^6 |
| `hyp1f1_c` | +-2000 (z to 500), +-1000 (z to 3 x 10^5) | as a; 10^-323 to 10^-10 with abs(a) <= 60 | abs(z) from 10^-3 to 3 x 10^5; to 10^200 with abs(a), abs(b) <= 20 |
| `hyp0f1_c` | | +-3000 | abs(z) from 10^-3 to 10^10 |
| `hyperu_c` | +-2000 (z to 500), +-300 (z to 3 x 10^5) | as a | abs(z) from 10^-320 to 3 x 10^5; to 10^290 with abs(a), abs(b) <= 20 |
In every function also parameters at, and 1 ulp to 10^-3 beside, integers and half-integers on both sides; tiny, subnormal, signed-zero, infinite and NaN arguments (tests/values.rs).

## Cost
Median times are microseconds in double-double; the worst cases take seconds, then end `Inaccurate` or `Failed` (RESULTS.md). A step is about 0.05 to 1 us in double-double, 1 to 100 us in balls. Loops: at most `max_steps` steps per attempt (and fewer at high precision), at most 7 methods per precision, and precisions that grow by at least a quarter up to `max_bits`, so at most about 25 precisions by default; and the bit-steps of all attempts are bounded together (above). The loops over terms, nodes, recurrences, factors and exact sums ask `Options.stop`: every 1024 steps in double-double, every 16 up to 1000 bits, at each step beyond, and at every attempt's first. The longest time between two questions, measured at parameters to 4 x 10^4 and up to 24000 bits, was 5 ms. A single ball operation does not ask, nor do the choice of the quadrature's step and its bisection, and the shift of Gamma's argument. A factor e^z of a finished sum is computed to 256 bits at most: more would not show in the value, and takes a second at 24000 bits.

## Not done
- Complex a, b. `hypergeom` with other numbers of parameters (2F1 is spf.hyp2f1; 2F0(a, c;; z) = (-1/z)^a U(a, a-c+1, -1/z)). Regularized M/Gamma(b). Derivatives (13.3.15 and 13.3.22 give them from the same functions).
- Uniform expansions for large a or b. Such points use long series or quadrature, are slow, and beyond the budget end `Inaccurate` or `Failed`, nearly always `limited`: with 4 or 16 times the steps, 10 of 12 such points of `hyp1f1` with parameters to 4 x 10^4 had their value within 7 s. Where refusals were met, by default options (random points, the parameters uniform in +-A, the argument log-uniform; "none" is a count, not a proof; all counts in RESULTS.md):
  - `hyp1f1`: none for |a|, |b| <= 1000 at any x, but for tiny b, below. To 10^4: up to a sixth for |x| between 10^3 and 10^6, none elsewhere, and 1 in 480 points a decade at most if only b is large (a within 50). To 10^5: an eighth from |x| = 100 on, half from 10^4, nearly all between 10^6 and 10^18, half beyond.
  - *Tiny b, in `hyp1f1` and `hyp1f1_c`*: a = 1, 2, 3, ..., |b| below about 10^-20 and Re z < 0 with |z| between about 10^4 and 10^6: up to a tenth, for example `hyp1f1(3, 2.4209771090001882e-166, -54010.17728981279)`. 1/Gamma(b - a) is about b there, so the expansion needs as many more bits as b is small; a power series of 10^5 terms reaches some bits first, the expansion is then left out, and the budget ends before the series is done.
  - `hyp0f1`: none for |b| <= 1000 at any x (nor for |b| to 3000 with |x| between 10^6 and 10^10). To 10^4: up to a tenth for |x| between 10^7 and 10^11. To 10^5: from |x| = 10^7 on, a quarter to nine tenths.
  - `hyperu`: none for |a|, |b| <= 1000 at any x. To 10^4: up to a sixth for x between 100 and 10^4 when both are large, none elsewhere. To 10^5: from x = 10 on, up to half when a is large; with b alone large few below x = 10^200.
  - `hyp1f1_c`: none for |a|, |b| <= 300 and |z| < 10^18, but for tiny b. To 1000: a few in a thousand for |z| between 10^3 and 2 x 10^5. To 10^4: a third to a half for |z| between 10^3 and 10^5, a few from 100 and up to 10^6. To 10^5: from |z| = 10 on, soon nearly all. For |z| > 10^18, a quarter to a half of all points whatever a and b: the phase of e^z, or its exponent, is out of reach.
  - `hyp0f1_c`: none for |b| <= 1000 and |z| < 10^36. Above about |b| = 2400 a few, to 10^4 up to a third, for |z| between 10^6 and 10^11. To 10^5: from |z| = 10^6 on, soon nearly all. About half of the points with |z| in 10^36 ... 10^37, nearly all above 10^38 (three quarters where half of them are near the real axis), and all of those tried above 10^42, for the same reason.
  - `hyperu_c`: none for |a|, |b| <= 100, but for a few in 1000 of the points where a = -m, m above about 70, b is an integer and |z| is 30 to 90: `hyperu_c(-99, 87, 45.78952026133468, 24.41280451264867)` is `Inaccurate` (the quadrature is tried again at each precision and uses up the budget, while the finite sum of 99 terms only needs more bits). To 300: the same up to |z| = 150, and up to a twentieth for |z| between 640 and 4000. To 1000: up to a ninth for |z| between 640 and 8000, none beyond. To 10^4: up to a quarter for |z| between 10^3 and 10^5, a few from 100 on. To 10^5: from |z| = 10 on, up to half. With a, b to 300 all 17 points that a sweep of 12,000 refused (with `scaled`; one of them by default options) lay near the negative real axis, |Im z| < |z|/6. There, for |z| that is not large against |a| and |b|, the expansion has no bound (the shaded region) or does not reach the accuracy, and the connection formulas cancel thousands of bits. An integer b is refused about as often as another.
  - Parameters between 10^5 and 10^6 in absolute value (uniform, |z| log-uniform from 1 to 10^12, any phase): refused of 100 points: `hyp1f1` 82, `hyp1f1_c` 87, `hyp0f1` 49, `hyp0f1_c` 55, `hyperu` 33, `hyperu_c` 53.
  - *A certain underflow found and not used*, in `hyperu_c` by default options, a above about 100 near the cut, 1 to 2 in 1000 points or fewer: the example `hyperu_c(133.5, ...)` above. The run in balls stops because the underflow is certain, but the result is then taken from the double-double run, when neither has a right bit and that one's count of bits is larger by a rounding. It is `Failed`, not wrong. A repair for a later version: where `drive` returns from its loop over precisions, give the double-double result no value and -inf bits.
- Array entry points, and reuse of work between neighbouring points.
- check/ has no check for complex U. The pack's tests compare it with reference values and with the identity 13.3.10.
