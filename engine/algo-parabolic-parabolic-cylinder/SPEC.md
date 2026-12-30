# spf.parabolic-cylinder: U, V, D, W and their derivatives

## The calls it serves
| user call | here |
|---|---|
| SciPy `pbdv(v, x)`, `pbvv(v, x)`, `pbwa(a, x)` | `pcfd`, `pcfvv`, `pcfw` |
| SciPy `pbdv_seq(v, x)`, `pbvv_seq(v, x)` | `pcfd_seq`, `pcfvv_seq` |
| SciPy `pbdn_seq(n, z)`, n >= 0, z complex | `pcfd_int_c` |
| U(a, x), V(a, x) themselves (mpmath `pcfu`, `pcfv`) | `pcfu`, `pcfv` |

One call is one point (or one sequence); broadcasting is the front end's. Each call gives the function and its derivative in x. Our own code had none of these functions (searched: engine/ and lib/ of sagebrush-src).

## Definitions
Numbers in brackets are equations of the DLMF, chapter 12 unless another one is named.
- `U(a, x)`, `V(a, x)`: solutions of `y'' = (x^2/4 + a) y` with the values (12.2.6 - 12.2.9) at x = 0.
- `D_v(x) = U(-v - 1/2, x)` (12.2.5); `V_v(x) = V(-v - 1/2, x)`, which is what SciPy's `pbvv` computes (compared).
- `W(a, x)`: the solution of `y'' = (a - x^2/4) y` with the values (12.14.1, 12.14.2) at 0.

a, v and x are real doubles. The number -v - 1/2 is kept exactly, not rounded: D_v(-30) for v = 1e-17 is about -4.35e79, and for v = 0 it is e^-225.

## Range
- |a|, |v| <= 10^15 (more precisely |-v - 1/2| rounded). Beyond, and for NaN: `Domain`.
- U, V, D, V_v: every x, infinite ones too ("Far out"). W: |x| <= 10^150 and +-inf (W = 0, W' = NaN with `Domain`: it has no limit); other x: `Domain`.
- Sequences: every order up to 10^15 that memory holds. `pcfd_int_c`: every n, |x|, |y| <= 2^31 (`None` beyond): there |z^2/4| stays below 2^60, within the exponents of the arithmetic.

## Result
`Pair { f, d, bits, steps }`, f and d of type `Eval { value, err, status, mant, exp, mant_err }`.
- `value`: the double; `|value - f| <= err`, a bound computed with the value, not an estimate. An infinite value has `err` = inf.
- `mant 2^exp`: the same without overflow or underflow, `|mant 2^exp - f| <= mant_err 2^exp`. 1/2 <= |mant| <= 1, or 0. With `Options.scaled` it is as accurate as an `Ok` value also when the double overflows or underflows, and if that accuracy was not reached the status is `Inaccurate`, not `Overflow` or `Underflow` (`value` and `err` hold all the same). Without `scaled`, work stops as soon as the overflow or underflow is certain, and `mant` can be anything within `mant_err`. The one exception is "Far out" (|x| > 10^9): there `mant` is 0 or infinite, with `scaled`, too.
- `status`: `Ok`: `mant_err` is below 0.51 ulp of `mant`, also beside zeros of the function (so the entry's allowance "absolute near zeros" is not used). `Overflow`: |f| is above the largest double, the sign is certain. `Underflow`: |f| < 2^-1022, the value is subnormal or 0 and `err` is absolute. `Domain`, `Failed`: NaN. `Inaccurate`: the best value, whose bound is larger than asked.

**A caller must look at `status`**: a front end that returns the value alone must return NaN for `Inaccurate` and `Failed`. With the default options no run listed in RESULTS.md met either; that they cannot occur is not proved. (In the first round of reviews, before a fault in the steps was mended, about 1 call in 100 beside a turning point with |a| > 10^12 did.)

`Options { max_steps, max_bits, scaled }` bound the work: terms of the Taylor steps of one attempt (at most 10^8; an expansion counts as 100), bits (128 to 4000).

## The expansion
Write the equation as `y'' = e P y` with `P = k x^2/4 + c > 0`, e, k = +-1. The four cases:
| | P | e | k |
|---|---|---|---|
| U, V where they grow or decay | x^2/4 + a | 1 | 1 |
| U, V between the turning points, a < 0 | -a - x^2/4 | -1 | -1 |
| W where it oscillates | x^2/4 - a | -1 | 1 |
| W between the turning points, a > 0 | a - x^2/4 | 1 | -1 |

For any p > 0 with two derivatives, `p^(-1/2) exp(+- int p)` (e = 1) or `p^(-1/2) cos, sin(int p)` (e = -1) solve `y'' = Q y` with `Q = e p^2 + (3/4)(p'/p)^2 - p''/(2p)` exactly (differentiate). We take p with Q nearly e P: with `b = x/(2 sqrt P)`, `t = b^2`, `w = P^-2`,

`p = sqrt(P) S`, `S = sum_(j=0..N) (e k w)^j A_j(k t)`, A_0 = 1,

where A_j are the polynomials of degree j for which `Q p^2` and `e P p^2` agree in all powers w^0, ..., w^N. For e = k = 1: d/dx (P^s f(b)) = P^(s-1/2) (s b f + (1 - b^2) f'/2), since P' = b sqrt P and b' = (1 - b^2)/(2 sqrt P); so p' and p'' are sums of the same kind, with polynomials C_j and F_j, and the coefficient of w^m in `p^4 + (3/4) p'^2 - p p''/2 = P p^2`, divided by P^2, is a linear equation for A_m: A_1 = (2 - 5t)/32, A_2 = (-76 + 884 t - 1105 t^2)/2048. The other signs follow by x -> ix and P -> -P. `scripts/gen_tables.py` computes them exactly.

This is the exponential form of the uniform expansions for large |a| (12.10) and for large x (12.9) at once: it is good where P is large, whatever a is, 0 included.

**Integrals of p.** With E_j(b) = 2 int_0^b A_j(s^2) (1 - s^2)^(2j-2) ds the terms j >= 1 have the primitives E_j(b) / c^(2j-1).
- k = 1: `int_x^oo` of term j is `R_j(b) / (P (1 + b))^(2j-1)`, with the polynomial R_j = (E_j(1) - E_j(b)) / (1 - b)^(2j-1), because c = P (1 - b^2). (The integrand of E_j has the factor (1 - s)^(2j-2), so the division is exact; the script asserts it.) This form has no trouble at a = 0. The term j = 0: `x sqrt(P)/2 + c log(x/2 + sqrt P)`, which is x^2/4 + c/2 + c log x + o(1) at infinity.
- k = -1: from 0, `x sqrt(P)/2 + c asin(x / (2 sqrt c)) + sum_j e^j E_j-(b) / c^(2j-1)`, E_j- with A_j(-s^2) (-1)^j and 1 + s^2.

**The bound.** Let y solve `y'' = e P y`, y0 solve `y'' = Q y` with the same data at s (or the same behaviour at infinity), and `V = |int |e P - Q| / p|` over the interval between.
- e = 1, y0 = p^(-1/2) h0 with |h0| <= M e^(xi), xi the integral of p counted from s in the direction in which it grows (or, for the solution that decays to infinity, M e^-xi). Then `|y - y0| <= p^(-1/2) e^(+-xi) M (e^(V/2) - 1)` and `|y' - y0'| <= p^(1/2) e^(+-xi) 2 M (e^(V/2) - 1) + |p'/(2p)| |y - y0|`.
- e = -1, |h0| <= M: `|y - y0| <= p^(-1/2) M (e^V - 1)` and `|y' - y0'| <= p^(1/2) M (e^V - 1) + |p'/(2p)| |y - y0|`.

Proof. Variation of constants: y(x) = y0(x) + int K(x, z) (e P - Q)(z) y(z) dz, K = (p(x) p(z))^(-1/2) sinh or sin(int_z^x p). For e = 1, |sinh u| <= e^|u|/2, so h = p^(1/2) e^(-+xi) y satisfies |h - h0'| <= int |eP - Q|/(2p) |h| with |h0'| <= M; by Gronwall |h| <= M e^(V(z)/2), and integrating once more gives the first bound. For y' the kernel is p(x)^(1/2) p(z)^(-1/2) cosh minus p'/(2p) K, and cosh u <= e^|u| gives the factor 2. For e = -1, |sin|, |cos| <= 1 does the same without the 1/2. From infinity the integrals converge because P - Q/e = O(P^(1-2(N+1))). QED. (For the two solutions w_1, w_2 this is the theorem in 2.7(iii), 2.7.23 - 2.7.25, with f = p^2.)

**V is bounded, not integrated numerically.** `e P - Q = P^2 sum_(m=N+1..4N) (e k w)^m B_m(k t) e / p^2`, B_m the polynomials of degree <= m left over in the equation above. So `V <= Smin^-3 sum_m max|B_m| int P^(1/2 - 2m) dx`. The script computes for each B_m (and A_j, for Smin = 1 - sum max|A_j| w^j, which must be at least 1/2) three constants, exactly and then rounded up:
- K1 >= |B_m| on 0 <= t <= 1: the largest Bernstein coefficient, after raising the degree by 24;
- K2 with |B_m| <= K2 t^m for t >= 1: from the expansion at t = 1, K2 = max |d_i| / binomial(m, i);
- K3 with sum |c_i| t^i <= K3 (1 + t)^m for t >= 0, in the same way (this is |B_m(-t)|, too).

And the integrals:
- k = 1 over [x, oo): dP = b sqrt(P) dx and b >= min(b(x), 1), so it is at most `P^(1-2m) / ((2m-1) min(b, 1))`; for c > 0 it is also at most `2 c^(1-2m) int_0^1 (1 - b^2)^(2m-2) db <= c^(1-2m) sqrt(pi/(2m-2))`, from 1 - b^2 <= e^(-b^2).
- k = -1 over [0, x]: `2 c^(1-2m) int_0^b (1+s^2)^n ds`, n = 2m-2, c = P (1 + b^2). And int_0^b (1+s^2)^n ds <= (1+b^2)^n min(b, (1+b^2)/((n+1) b)): the first is plain; the second holds for n b^2 <= 1 because it is then the larger one, and beyond that point its derivative 2 (1+b^2)^n - (1+b^2)^(n+1)/((n+1) b^2) is at least (1+b^2)^n.
P is smallest and t farthest from 1 (k = 1) or largest (k = -1) at the end point used. N is the first of 3, 5, 8, 12, 16 for which V is below the tolerance: 2^-75 in double-double, 2^(-3p/4) (not below 2^-900) at p bits.

## Steps
Elsewhere the solution is carried by Taylor steps. At s, with u_n = c_n h^n: `n (n-1) u_n = q(s) h^2 u_(n-2) + q'(s) h^3 u_(n-3) + (q''/2) h^4 u_(n-4)`. After the last term used, the later ones are at most rho times the largest of the four before each, rho = (|q(s)| h^2 + |q'(s) h^3| + h^4/4) / (n(n-1)) < 1/4. So with M the sum of the last four sizes the rest is at most 4 M rho/(1-rho), and the rest of sum n u_n at most that times n + 4/(1-rho). A step has |h| (|q(s)| + |q'(s) h| + h^2/4)^(1/2) <= L, L = 8 in double-double and 8 + (p - 100)/25, at most 100, at p bits; steps never cross 0. The end of a step is rounded to 24 bits, which makes the arithmetic in balls cheaper, but only if that leaves the step within 1.05 L: for large |x| numbers of 24 bits are farther apart than the steps near a turning point.

**The error the data had** is not sent through the series, where it would widen like e^8 a step. The series is run on the midpoints. An error (r0, r1) of the data adds at most |u| r0 + |v| r1, u and v the solutions with data (1, 0) and (0, 1). |u|, |u'|, |v|, |v'| are bounded by cosh z, k sinh z, sinh(z)/k, cosh z with k^2 = max |q| at the two ends and z = k |h|; and more closely by their own series in plain doubles plus `n^3 2^-52 e^S`, S = the step's size as above. (Each of the n terms comes from the ones before by at most 8 roundings, so it is off by at most 8 n 2^-53 times the term T_j of the series with all signs positive; sum j T_j <= n e^S; the rounding of the sums is smaller; the terms left out are far below.)

## Initial values
- U, V at 0: (12.2.6) - (12.2.9); in V one Gamma function is turned by 5.5.3, V(a, 0) = 2^(a/2+1/4) sin(pi (a/2+1/4)) / Gamma(3/4-a/2), V'(a, 0) = 2^(a/2+3/4) sin(pi (a/2+3/4)) / Gamma(1/4-a/2). Poles and integers are found exactly, so a value that is 0 is exactly 0.
- U from infinity: `U = e^(a/2) (2p)^(-1/2) exp(-phase)`, by (12.9.1).
- W at 0: with t = |a|/2 and 5.5.3, |sin(pi (1/4 + it))|^2 = cosh(2 pi t)/2: `2 log W(a, 0) = 2 Re log Gamma(1/4 + it) + log(1 + e^(-4 pi t))/2 + pi t - log pi - (5/2) log 2`, and W'(a, 0) = -1/(2 W(a, 0)).
- W from infinity: (12.14.17), (12.14.18): `W(a, x) = k^(1/2) p^(-1/2) cos(theta)`, `W(a, -x) = k^(-1/2) p^(-1/2) sin(theta)`, theta = phase + a/2 + pi/4 + phi_2/2, with k from (12.14.5), without cancellation for a > 0, and phi_2 = Im log Gamma(1/2 + ia).
- log Gamma of a complex number: the recurrence, then 5.11.1, whose rest is at most sec(ph z/2)^(2n) <= 2^n times the first term left out for Re z > 0 (5.11(ii)). Im log Gamma is followed by continuity: the argument of the product is moved by the multiple of 2 pi that brings it next to the sum of the arguments in doubles.

**Tiny x.** If g = 2 (|a| + x^2/4) x^2 is below the tolerance: `y = y0 + x y0'`, up to g (|y0| + |x y0'|), and `y' = y0' + y0 (a x +- x^3/12)`, up to g (|y0'| + (|a| + x^2/4) |x y0|).

## Routes
A solution is only carried in a direction in which it does not decay against the others. (This is a choice of accuracy, not of correctness: the bounds see a loss.) With R the point from which the outer expansion serves and L the one up to which the inner one does:
- U, x >= 0: the expansion from infinity if x >= R; if at most e^8 of growth lies between 0 and x, from 0; else from R by steps to the left.
- V, x >= 0, and U(a, -x), V(a, -x) from 0: expansion to L (a < 0), steps to R, expansion to x.
- U(a, -x) and V(a, -x) beyond the turning point also by (12.2.15) and (12.2.16): the direct way loses bits when the growing part has a small factor (a near a half-integer or an integer).
- W(a, x): from infinity if |x| >= R; W(a, -x) otherwise from 0; W(a, x) from 0 or, through more than e^8 of decay, from R to the left.
First in double-double (100 bits); if a value has fewer than 60 certain bits, with `sagebrush-ball` at 128 bits and more.

**Zeros.** Beside a zero more bits are taken until 60 are right. If 128 are not enough and the call is D_2(+-1), f is exactly 0. That is the only such zero for integer n <= 2000: D_n(x) = e^(-x^2/4) He_n(x), and He_n and x He_n - 2n He_(n-1) have integer coefficients and leading coefficient 1, so a rational zero is an integer. It is inside the turning points, |x| <= 2 sqrt(n + 1/2) < 90: beyond them D_n and D_n'' have the same sign and D_n decays to infinity, so neither D_n nor D_n' has a zero there. `scripts/zeros.py` evaluates both polynomials exactly for all n <= 2000 at the integers 1 to 100 (the sign of x does not matter): He_2(1) = 0 is the only zero. Zeros at 0 are found from the initial values. No other double is claimed not to be a zero; at one the result would be `Inaccurate`, with |f| <= err. None was met.

**Far out.** For U and V at 10^9 < |x| <= inf and |a| <= 10^15 only size and sign are given: `Underflow` with value 0 and |f| <= 2^(-10^17), or `Overflow`. Proof: let x > 10^9. The expansion from infinity gives log U(a, x) <= a/2 - 0.249 x^2 + |a| log(1.01 x) < -2.2 x 10^17, with U > 0 and U' < 0 beyond the turning point (at most 6.4 x 10^7). From (12.2.10), (V/U)' = sqrt(2/pi)/U^2, so V(x) = V(x0) U(x)/U(x0) + sqrt(2/pi) U(x) int_(x0)^x U^-2. Take x0 = 1.3 x 10^8. The first part is at most |V(a, x0)|, and that is below e^(3 x 10^16), because |V'| + kV, k^2 = x^2/4 + |a| + 1, grows at most by the factor k(x0) e^(int k) from its value at 0. The second is at least sqrt(2/pi) U(x) / U(x-1)^2 > e^(2.1 x 10^17), as U(x) / U(x-1) > e^(-x). So V > e^(2 x 10^17); V > 2 V(x-1) and V'' > 0 give the same for V'. In (12.2.15) and (12.2.16) 1/Gamma(1/2 + a) and sin(pi a), where not 0, are at least e^(-3.6 x 10^16), and |cos(pi a)/Gamma(1/2 - a)| is below e^(3.6 x 10^16); so the sign of f is that of the growing part, and f is tiny when its factor is 0.

## Sequences
`pcfd_seq(v, x)`: the orders v - trunc(v), then one further from 0 each time, up to v: |trunc v| + 1 pairs (each order exactly, not rounded). From one pair (f, f') the relations (12.8.2), (12.8.3), (12.8.6), (12.8.7) give the next one, in double-double with bounds; when fewer than 60 bits are left, a new pair is computed directly. The direction (from the first order or from the last) is the one in which the function does not decay against the other solution of the recurrence, for the sign of x.
`pcfd_seq_into`, `pcfvv_seq_into` and `pcfd_int_c_into` hand over one pair at a time instead of a vector, and ask a `stop` of the caller's: before every direct value and at least at every 256th order, in `pcfd_int_c_into` at every order. The first two take the number of orders, so that also v + 1 beside a v below 1 is exact.

The bits that `pcfd_int_c` needs are doubled from 128 until all orders have 60. The recurrence loses at most log2 (He_n(i |z|) / |He_n(z)|) bits, with all signs positive; from the generating function that is about 1.45 |z| sqrt n, and never more than about 2.9 n. It is tried up to 60,000 bits or 16 n, whichever is more.

`pcfd_int_c(n, x, y)`: D_0(z) ... D_n(z) and derivatives for z = x + iy, by He_(k+1) = z He_k - k He_(k-1) in balls. Here `Ok` means that, before the two parts are rounded to doubles, their errors are below 2^-59 |f|; the rounding adds at most half a unit in the last place of each part. A part much smaller than the other can so have fewer correct digits of its own; `err`, one bound for each part, counts everything.

## What is proved, and what is not
Proved, given the DLMF's formulas named above, the engine's ball arithmetic and the bounds of double-double operations in `src/num.rs` (from pack spf.hyp1f1): |value - f| <= err for every result with a finite err. That includes rounding: every operation carries its bound. The proof takes double arithmetic to round to nearest.
Not proved: that a value is always found within the budget; correct rounding; monotonicity.

## Differences a user can see
Against SciPy 1.18.1 (each run there; table made by `scripts/differences.py`):
| call | SciPy: f, f' | here: f, f' |
|---|---|---|
| `pbdv(2, 1)` | 0, 1.557601566 | 0, 1.557601566 |
| `pbdv(40.5, -12)` | -8.449391638e+37, 9.884047941e+37 | 4.935418472e+23, 2.75030838e+24 |
| `pbdv(25.5, -8)` | 1.939630666e+13, -4.53136004e+13 | 3.201694131e+12, 9.487465007e+12 |
| `pbdv(-40.5, 7)` | 7.883330014e-45, -5.711653107e-44 | 7.883330014e-45, -5.711653107e-44 |
| `pbdv(1e-17, -30)` | 1.921947728e-98, 2.882921592e-97 | -4.352221649e+79, 6.513792649e+80 |
| `pbdv(3.3, inf)` | nan, nan | 0, 0 |
| `pbvv(0.5, 5)` | 40.34416511, 87.05041936 | 40.34416511, 87.05041936 |
| `pbvv(0.5, -12)` | -0.005134853701, 0.02884863875 | -9.074417428e-16, -5.406969893e-15 |
| `pbvv(-3.5, -12)` | 318.5784668, -1977.157868 | 3.887917004e-20, 2.442829328e-19 |
| `pbvv(60.2, 9)` | 3.781963639e-42, -9.852883643e-42 | 7.318360913e-43, -1.568704186e-41 |
| `pbwa(1, 4)` | -0.1082381298, -0.025550837 | -0.1082381298, -0.025550837 |
| `pbwa(6, 2)` | nan, nan | 0.004107778873, -0.008934954468 |
| `pbwa(1, 30)` | nan, nan | -0.01564723498, -0.5178014299 |

In the rows not named here both agree to the digits shown. SciPy's `pbdv` and `pbvv` lose all digits, sign included, for x well below 0; its `pbwa` gave NaN for |a| > 5 or |x| > 5 in our runs. For negative v its `pbdv_seq` and `pbvv_seq` returned 2 orders only, the last with derivative 0; here they have |trunc v| + 1 orders. Its `pbdn_seq(0, z)` returns 2 orders, here 1. A front end can add or cut these.

Output of the same script for sequences:
```
pbdv_seq(3.3, 2.1): SciPy gives 4 orders, the last (0.6061575181, 3.332513934); its pbdv(3.3, 2.1) is (0.6061575181, 3.332513934)
pbdv_seq(-3.3, 2.1): SciPy gives 2 orders, the last (1.016795789, 0); its pbdv(-3.3, 2.1) is (0.01142368529, -0.02335124013)
pbvv_seq(-3.3, 2.1): SciPy gives 2 orders, the last (0.1536318942, 0); its pbvv(-3.3, 2.1) is (17.65958751, 33.74666604)
pbdn_seq(0, (1+1j)): D_0 is e^(-i/2) = 0.8776-0.4794j; SciPy gives 0.6065, e^(-|z|^2/4), and so wrong values for every z off the real axis; 2 orders, the last (0.6065306597+0.6065306597j, 0.6065306597-0.6065306597j)
```

## Cost
Times are in RESULTS.md. A call costs a few expansions and Taylor steps. The number of terms is bounded in x and hardly grows with |a|, but it depends on the precision:
- |a| <= 10^6 and |x| up to about 3 x 10^4: 100 bits serve but for a few points beside zeros; at most 1932 terms in our runs (`scripts/cost.py`), microseconds.
- **U and V from |x| of about 3 x 10^4 on**: the phase, about x^2/4, is so large that double-double loses its last digits, and wherever the solution is not the decaying one most calls need 128 bits: up to about 4 times the terms (at most 4228 in all runs, |x| to 10^9), and milliseconds instead of microseconds. W needs balls there too, but no steps (at most 200 terms, about 1 ms).
- **From |a| of about 10^9 on** most calls need more than 100 bits for the same reason: at most 5079 terms (`scripts/refused.py`, 14,000 calls to 10^15), milliseconds.

Stopping: `sagebrush_interrupt::check` is called before every step and expansion, for every order of a sequence (and the caller's `stop` where the last section says), and for every 4096 entries when a sequence's memory is filled. So a stop waits for one of these at most, and then for the memory to be given back (a sequence of 10^6 orders: a few milliseconds). Memory is constant, for sequences 1 pair an order.

A sequence costs about 1 us an order where one direct value serves many orders. Where the function oscillates or falls and the bounds grow, a new direct value is needed every few orders (up to 19 us an order in `examples/seqtime.rs`). For |x| > 10^4 every order is computed directly, at the price of a single call. Where that call needs balls it is **milliseconds an order**, also for small orders: 170 us an order for `pcfvv_seq(100000.3, 20000)`, but 3.7 ms for `pcfvv_seq(200.3, 1e8)`, 4.1 ms for `pcfd_seq(200.3, -2e7)`, 5.4 ms for `pcfvv_seq(13.5, -63890114.7)` (2 to 3 times that on a busier machine). The longest sequence, 10^6 orders, would take hours there; it can be stopped at any time.

## Not done
- Complex a or x (but `pcfd_int_c`); `pbdn_seq` with negative n; array entry points.
- Orders beyond 10^15. Derivatives in a.
- Correct rounding: values are within 0.51 ulp.
