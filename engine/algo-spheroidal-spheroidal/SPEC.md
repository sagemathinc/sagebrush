# spf.spheroidal: prolate and oblate spheroidal wave functions

Integer 0 <= m <= n, real c and x: characteristic values, angular functions of the first kind, radial functions of the first and second kind, first derivatives.

**In Sagebrush**: the kernel `spheroidal` of the area `orthogonal` (`engine/algos-spheroidal/src/spheroidal.rs`), called by `lib/_packs/spheroidal_spheroidal.py` for the 16 functions `pro_*` and `obl_*` of `scipy.special`. Arrays, broadcasting and the tuple `(value, derivative)` are made there.
**Left out**: complex c, non-integer m or n, angular functions of the second kind, other normalisations, the expansion coefficients as output.
The two packs named as dependencies are not used: only sums over all degrees are needed, and they are formed here with enclosures.

## Calls
| Function | Result |
|---|---|
| `pro_cv(m, n, c)`, `obl_cv` | characteristic value |
| `pro_cv_seq(m, n, c)`, `obl_cv_seq` | the values for n' = m, ..., n |
| `pro_ang1(m, n, c, x)`, `obl_ang1` | S_mn and dS_mn/dx, \|x\| <= 1 |
| `pro_rad1`, `pro_rad2` | R^(1), R^(2) and their derivatives, x >= 1 |
| `obl_rad1`, `obl_rad2` | the same for x >= 0 (the functions of argument ix) |
| the same with `_cv` (`pro_ang1_cv(m, n, c, cv, x)`, ...) | the same, after checking that `cv` is the characteristic value |
| `Spheroidal::new(kind, m, n, c)`, then `characteristic_value()`, `angular(x)`, `radial1(x)`, `radial2(x)` | the same values; keeps what doesn't depend on x, so it is the one to use for many x. Only a NaN c is treated differently (below). It starts each x at the level of precision that would have done for the one before. Only a value within 2^-150 (relative) of the middle between two doubles could therefore come out as the other neighbour, which was never seen |
| `.value(what, x, stop)`, `.accepts(cv, stop)` | the same with the caller's question whether to stop (`Cancelled`; the mode can be used again) |
| `.set_levels(k)` | only the first k levels of precision: `NoConvergence` if a value needs more |
| `need(what, oblate, n, c, x, levels)` | an upper bound of the memory for one value; `src/memory.rs` has its derivation |

## Definitions
G = c^2 (prolate) or -c^2 (oblate). A&S is Abramowitz and Stegun, chapter 21, which follows Flammer. The oblate functions are the prolate ones at (-ic, ix).

- **Characteristic value** lambda_mn (A&S 21.6.2, 21.6.4): the numbers for which ((1-x^2) S')' + (lambda - G x^2 - m^2/(1-x^2)) S = 0 has a solution bounded on [-1, 1], in rising order for n = m, m+1, ... DLMF 30.2.1 has lambda - G in place of our lambda.
- **Angular function** S_mn: that solution with Flammer's scaling (A&S 21.7.13, 21.7.14): for n-m even S(0) = P_n^m(0) = (-1)^((n-m)/2) (n+m-1)!!/(n-m)!!, for n-m odd S'(0) = P_n^m'(0) = (-1)^((n-m-1)/2) (n+m)!!/(n-m-1)!!. No factor (-1)^m (A&S 21.7.2). S(-x) = (-1)^(n-m) S(x).
- **Radial functions** (A&S 21.6.1, 21.6.3, 21.9.1): the solutions of ((x^2-s) R')' - (lambda - c^2 x^2 + s m^2/(x^2-s)) R = 0, s = 1 (prolate) or -1 (oblate), with
  R1 ~ cos(cx - (n+1) pi/2)/(cx), R2 ~ sin(cx - (n+1) pi/2)/(cx) for x -> infinity (A&S 21.9.4, 21.9.5). Hence R1 R2' - R1' R2 = 1/(c (x^2-s)) (DLMF 30.11.7).

## Input, limits, errors
- `Modes`: not 0 <= m <= n. `TooLarge`: n or |c| above 2^28 (also infinite c): the products of two degrees must fit into 63 bits; memory ends long before. `Domain`: |x| > 1 (angular); x < 1 (prolate radial), x < 0 (oblate radial); c < 0 for a radial function. For c < 0 the characteristic value and the angular function are those of |c|, as they depend on c^2.
- Order of the checks: `Modes`; `TooLarge`; then a NaN in c, x or cv gives NaN, also when another of them is outside its range; then `NotCharacteristic`; then `Domain`. One exception: `Spheroidal::new` has no value to return, so there a NaN c is `Domain`.
- Ends: S at x = +-1 is the limit (0 for m > 0); S' there is the one-sided limit: finite for m = 0 and m = 2, infinite for m = 1, 0 for m > 2. Prolate at x = 1: R1 and R1' by the same rule with R1'(1) = +infinity for m = 1 (every c >= 0); R2 = -infinity, R2' = +infinity. x = infinity: 0, 0.
- c = 0: S_mn = P_n^m, lambda = n(n+1); the radial functions get their limits for c -> 0+: R1 = 1 (n = 0) or 0, R1' = 0 except for the prolate function with m = 1 at x = 1, where R1'(1) is +infinity for every c > 0 and so is its limit, R2 = -infinity, R2' = +infinity (for both kinds NaN at x = infinity, where the order of the limits matters).
- `_cv`: `NotCharacteristic` if |cv - lambda| > 10^-6 (1 + n(n+1) + c^2), computed in doubles with the rounded lambda. An accepted cv is not used further: the value is that of the exact lambda.
- Overflow gives an infinity with the sign of the value, underflow a subnormal number or a zero (with the sign of the value for the radial functions, +0 for the angular ones). In Flammer's scaling S grows like e^c for the oblate function, so infinities are common for c > 700.
- Every long loop asks `stop`, at the latest after 128 rows of three words or as much work with longer numbers. In one piece are only the engine's own sin, cos, pi and ln 2 (above 3072 bits; about 70 ms at 24576 bits in wasm). No list has a limit of its own.
- `NoConvergence`: more levels of precision needed than `set_levels` allows (all, if it isn't called). An exact zero is found too: its interval gets smaller than the smallest double.

## Accuracy
**Claim**: every double returned is the one nearest to the exact value for the exact doubles c and x, or, when the exact value lies within 2^-150 (relative) of the middle between two doubles, one of these two. So the error is at most (1/2 + 2^-97) ulp, next to zeros too.

**What the claim rests on.** Every step works on intervals (midpoint and radius, rounded outwards), every cut-off sum gets a proved bound for the rest, and a result is returned only when the whole interval rounds to one double (or its relative radius is below 2^-150); else the precision goes up. After the rounding only signs are changed; the factor 2 in the slopes at x = +-1 for m = 2 is part of the interval, because twice a rounded subnormal number need not be the nearest double. The proofs are below. They assume that the interval arithmetic of `src/num.rs` and of the engine's `ball` crate is right; both are tested, not formally verified. Some bounds for the rest are computed in doubles with an allowance of 10^-9, far above the rounding errors of the few operations.
**Not proved**: that some level of precision always suffices (it would go on until `stop` or the end of memory, not give a wrong number), and the running time.

## Method and proofs
l = m + r is the degree, r runs over the numbers >= 0 with the parity of n-m, k = 0, 1, ... numbers them. L(l) = l(l+1).

**Coefficients.** S = sum d_r P^m_(m+r) (A&S 21.7.1). We use e_r = d_r (2m+r)!/r!. The recurrence A&S 21.7.3 becomes a_k e_(k+1) + (b_k - lambda) e_k + g_k e_(k-1) = 0 with
a = (r+1)(r+2) G/((2l+3)(2l+5)), g = (2m+r)(2m+r-1) G/((2l-3)(2l-1)), b = L(l) + G (2 L(l) - 2m^2 - 1)/((2l-1)(2l+3)). By a diagonal scaling this is a symmetric tridiagonal operator A with off-diagonal squares B_k = a_k g_(k+1).
1. *Sizes.* B_k <= 0.09 G^2: with t = 2l+3, B_k^(1/2)/|G| <= (t^2-1)/(4 t (t^2-4)^(1/2)), which falls with t and is 0.29814... at t = 3, the smallest t (m > 0 only makes the numerator smaller). The factor of G in b lies in (0, 0.6].
2. *Tail.* If L(l) >= mu + 1.6 |G| + 1 then b_k - mu >= |G| + 1 from there on, and the pivots q_k = b_k - mu - B_k/q_(k+1) of any finite section lie in [b_k - mu - 0.1 |G|, b_k - mu], since q_(k+1) >= 0.9 |G| gives B_k/q_(k+1) <= 0.1 |G|. So do their limits, the ratios of the minimal solution (Pincherle).
3. *Pivots.* For a number mu let p_k (k < s) be the pivots from the top, q_k (k > s) those from infinity, and w = b_s - mu - B_(s-1)/p_(s-1) - B_s/q_(s+1). The vector v that solves all rows but row s, scaled to v_s = 1, is square summable and (A - mu) v = w times the unit vector of s. As |v| >= 1, A has an eigenvalue within |w| of mu. We find mu by Newton's method, dw/dmu = -|v|^2, from a bisection in doubles, and put M = [mu - |w|, mu + |w|].
4. *Which eigenvalue.* The pivots are computed again with the interval M in place of mu. If each p_k and q_k keeps one sign on M, let N be the number of negative ones. Striking row and column s from A leaves an operator with exactly N eigenvalues below every point of M (Sylvester's law of inertia) and none in M. By interlacing, at most one eigenvalue of A lies in M, and exactly N lie below it. The code requires N = (n-m-(parity))/2; so M holds lambda_mn. It also gives enclosures of all ratios e_(k+1)/e_k = -g_(k+1)/q_(k+1) (k >= s) and e_(k-1)/e_k = -a_(k-1)/p_(k-1) (k <= s).
5. *Decay.* Beyond the last k used, |e_(k+1)/e_k| <= rho(l) = (l+m+2)(l+m+1) |G|/((2l+1)(2l+3) q(l+2)) with q(l) = L(l) - mu - 0.7 |G|, by 2. Each factor falls with l, so the rest of sum e_k is at most |e_K| rho/(1-rho).

**Angular function.** P^m_l (l-m)!/(l+m)! = const (1-x^2)^(m/2) u_l, where u_l is the Gegenbauer polynomial of index m + 1/2 divided by its value at 1. (l+m+1) u_(l+1) = (2l+1) x u_l - (l-m) u_(l-1) (DLMF 14.10.3), and the same differentiated.
|u_l| <= 1, |u_l'| <= u_l'(1) = (l-m)(l+m+1)/(2(m+1)), |u_l''| <= u_l''(1) = u_l'(1) (l-m-1)(l+m+2)/(2(m+2)) on [-1, 1] (DLMF 18.14.4 with 18.9.19) give the rest of the sums; for the sum that is odd in x also |x| times the bound of the next derivative. The scale is fixed at x = 0, where u_l and u_l' have closed ratios. For x -> 1: S = (1-x^2)^(m/2) phi with phi(1) > 0, since S has n-m zeros in (-1, 1), symmetric and simple (DLMF 30.4), and the sign at 0 is (-1)^((n-m)/2) or that of the slope.

**Radial functions, series.** A&S 21.9.1: R = (sum e)^-1 ((x^2-s)/x^2)^(m/2) sum (-1)^(k-k_n) e_k f_l(cx), f = j or y. The derivative uses f_l' = (l/z) f_l - f_(l+1) (DLMF 10.51.2); the parts -m/x of the first factor and l/x of the second are joined to (l-m)/x, so that nothing cancels for small x.
- j_l: upwards from j_0, j_1 while l <= z; for l > z by the ratios j_l/j_(l-1) = z/(2l+1 - z j_(l+1)/j_l), which lie in [0, 1]: positive because the zeros of J_nu are above nu (DLMF 10.21.3), at most 1 by the continued fraction with 2l+1 >= 2z. Rest: |j_l| <= 1 for all l (DLMF 10.54.2), and j_l falls for l > z.
- y_l upwards. Rest: with Y_l = max(|y_l|, |y_(l-1)|), Y_(l+2) <= (1 + (2l+3)/z)^2 Y_l always, and Y_(l+2) <= (2l+1)(2l+3)/z^2 Y_l for l >= z+2, where neighbours have the same sign. With 5. the terms two degrees apart have a ratio of at most (l+m+1)(l+m+2)/((2l+1)(2l+3)) (c/q^(1/2) + (2/x) max(1, L(l+2)/q)^(1/2))^2, q = q(l+2), and for l >= z+2 of at most max(1, (l+m+1)(l+m+2)/L(l+2)) max(1, L(l+2)/q)/x^2; both bounds fall with l. The derivative adds a factor 1 + 6/(3l+1). So the series converges like x^(-2k), for the oblate function too if x > 1.
- Oblate, x = 0: only the first term is left, j_l(cx)/x^l -> c^l/(2l+1)!!.

R1 comes from this series for all x. R2 does for x >= 1.5 (prolate with n > 30: x >= 1.1). Else:

**R2, prolate, near 1.** t = (x-1)/2, w = t(1+t), Lg = ln(t/(1+t)). U = w^(-m/2) H, H = t^m + ..., is the regular solution, V = w^(-m/2) g + a U Lg the other one. Inserting gives, with E_k(v) = ((k-m)(k-m+1) - lambda + c^2) v_k + 4c^2 (v_(k-1) + v_(k-2)):
(k+1)(k+1-m) h_(k+1) = -E_k(h), (k+1)(k+1-m) g_(k+1) = -E_k(g) - a (2(k+1) h_(k+1) - m (u_k + 2 u_(k-1))), u_k = h_(k+1) - u_(k-1); a from k+1 = m (a = 1, g_0 = 0 for m = 0; else g_0 = 1, g_m = 0). w (U V' - U' V) = -m, or 1 for m = 0 (derivatives in t).
R2 = al U + be V with al, be from the value and the slope of R2 at x = 1.75 by its series. Rest: with th = 3/2, if |v_j| <= E th^j for three neighbours and kappa = (1 + |lambda-c^2|/D)/th + (4c^2/D)(th^-2 + th^-3) < 1, D = (k+1)(k+1-m), then the bound goes on for all later j (kappa falls with k); the terms with a add a fixed amount that is divided by 1-kappa.

**R2, oblate, x < 1.5.** f = (1+x^2)^(-m/2) R2 satisfies (1+x^2) f'' + 2(m+1) x f' + (m(m+1) - lambda + c^2 x^2) f = 0. Taylor's series about a = 0.8, matched at x = 1.6; radius A^(1/2), A = 1+a^2:
A (k+1)(k+2) f_(k+2) = -[2a (k+1)(k+m+1) f_(k+1) + ((k+m)(k+m+1) - lambda + c^2 a^2) f_k + 2a c^2 f_(k-1) + c^2 f_(k-2)].
Rest and rounding errors in the norm N_k = |f_(k+1) - rho f_k|, rho = (-a+i)/A, a root of A z^2 + 2a z + 1. Written as A f_(k+2) + 2a f_(k+1) + f_k = -eps_k, the recurrence gives N_(k+1) <= A^(-1/2) N_k + |eps_k|/A, and |f_(k+1)| <= A^(1/2) N_k.
eps_k has the weights 2a|m-1|/(k+2), |(k+m)(k+m+1) - lambda + c^2 a^2 - (k+1)(k+2)|/((k+1)(k+2)), 2a c^2/((k+1)(k+2)), c^2/((k+1)(k+2)), whose bounds fall with k, so N_j <= E th^j goes on once A^(-1/2) (1 + w_0 + w_1/th + w_2/th^2 + w_3/th^3) <= th. The recurrence runs on midpoints; each step's rounding error enters N as a new term. Plain intervals would grow like 1.41^k instead of 0.78^k.

**R2 at x = 1 and c -> 0.** R1 ((x^2-1)/x^2)^(-m/2) is not 0 at x = 1 (else the regular solution would vanish) and positive for small c, so positive for all c. Then w (U V' - U' V) and the Wronskian give the signs of the infinities.

**Elementary functions.** sin, cos: reduction by a multiple of pi/2, Taylor (|z| > 2^40: the engine's). ln: 2 atanh. Square root: Newton, then |s - a^(1/2)| <= |s^2-a|/s. pi and ln 2 to 3200 bits from tools/constants.py.

**Precision.** Words of 64 bits on the stack: 3, 6, 12, 24, 48 (`Fix`), then the engine's balls with 6144, 12288, 24576, ... bits, twice as many at each level. A level that isn't enough says how many bits it lost, and levels of words that can't be enough are skipped.

## Cost
A new mode costs about (n + c + bits)/2 rows; a value then a multiple of that. Cancellation, and so the precision, grows with c and with n: times from about 0.02 ms to about 10 s for n, c <= 1000 (the worst is the oblate R2 for large c and small x).

## Differences from SciPy 1.18.1 (seen by running it)
| Where | SciPy | Here |
|---|---|---|
| c = 1000 or c = NaN | the process ends with a segmentation fault (`pro_cv(0, 0, 1000)`, `pro_cv(3, 4, nan)`) | the value; NaN |
| n - m > 198 | NaN | the value |
| c < 0 | characteristic values and angular functions of c = 0; radial: numbers that are neither, or -1e300 | those of \|c\|; radial: `Domain` |
| `obl_rad2` | often wrong without a sign of it: (0, 0, 1, 1.0) gives -2.6e-321, (1, 2, 1, 1.5) slope -74.6 | -0.23438727291047043; slope 1.1609113517265734. Of 10000 values with n <= 40, c <= 30, 46 % were off by more than 10^-3 |
| `pro_rad2` | often few digits: (1, 2, 1, 1.5) gives -1.835 | -2.0296280032100835 (the Wronskian confirms it) |
| x = +-1 (angular), x = 1 (prolate radial) | NaN | the limits above |
| c = 0, second kind | -1e300, 0 | -infinity, +infinity |
| infinite x, radial | NaN | 0, 0 |
| `_cv` with a number that is not the characteristic value | a number | `NotCharacteristic` |
| m > n in `cv_seq` | an empty array | `Modes` |
| all arguments float32 | does not return (`pro_cv(float32(0), float32(1), float32(1))`) | the value, rounded to float32 by the caller |
