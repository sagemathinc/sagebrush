# spf.combinatorial-float: comb, perm, multifactorials, Stirling, Bernoulli and Euler numbers

Exact integers, and doubles that are the exact value rounded once.

## User calls served
| call | here | notes |
|---|---|---|
| SciPy `binom(n, k)` | `binom` | real n, k |
| SciPy `comb(N, k)`, `repetition=True` | `comb`, `comb_repetition` | |
| SciPy `comb(..., exact=True)`, with repetition | `comb_exact`, `comb_repetition_exact` | any integers; a non-integer is the caller's ValueError |
| SciPy `perm(N, k)`, `exact=True` | `perm`, `perm_exact` | |
| SciPy `factorial(n)`, `exact=True`, `extend="complex"` | `factorial`, `factorial_exact`, `factorial_extended` | the last for real n only |
| SciPy `factorial2`, `factorialk`, the same options | `factorial2`, `factorialk`, `*_exact`, `*_extended` | the extension for real n and k >= 2^-20 |
| SciPy `stirling2(N, K)`, `exact=True` | `stirling2`, `stirling2_exact` | |
| SciPy `bernoulli(n)`, `euler(n)` | `bernoulli`, `euler` | the arrays 0..n |
| MATLAB `nchoosek(n, k)`, `factorial(n)` | `matlab::nchoosek`, `matlab::factorial` | scalars of class double; `nchoosek(v, k)` for a vector and the integer classes are the caller's (clamp the exact integer) |
| R `choose(n, k)`, `factorial(x)` | `r::choose`, `r::factorial` | value and warning; NA is the caller's |

Arrays, broadcasting and argument types are the caller's. Integer arguments of the double functions are given as doubles, so an integer above 2^53 that is not a double is rounded before it gets here; the `*_exact` functions take any integer. The same bits come out on every machine: integer arithmetic, and one division of doubles as a first guess.

What the engine has: `sagebrush_bigint::exact` has the exact Bernoulli numbers as fractions (not repeated here); `mp` and `ball` have real Gamma functions at any precision. The pack `k.comb-count` has exact counting functions with its own metering; its `binomial` extends to negative n, SciPy's does not.

## Definitions
- binom(n, k) = Gamma(n+1)/(Gamma(k+1) Gamma(n-k+1)); comb = binom for 0 <= k <= N and 0 elsewhere; comb with repetition = Gamma(N+k)/(Gamma(k+1) Gamma(N)), and 1 for k = 0, N >= 0.
- perm(N, k) = Gamma(N+1)/Gamma(N-k+1) for 0 <= k <= N and 0 elsewhere.
- factorialk(n, k) = n (n-k) (n-2k) ... over the positive factors; 1 for n = 0, 0 for n < 0. The extension is k^((n-1)/k) Gamma(n/k+1)/Gamma(1/k+1), which differs from it by a constant factor for n not 1 mod k (SciPy documents this).
- stirling2(n, k): partitions of n things into k blocks; S(0,0) = 1; 0 for n < 0, k < 0 or k > n.
- bernoulli: B_1 = -1/2. euler: E_n with sech x = sum E_n x^n/n!, so E_2 = -1.
- R's choose: n(n-1)...(n-k+1)/k!, real n, k rounded to an integer (halves to even), 0 for k < 0.

## Claims
1. **Integer arguments:** `binom`, `comb`, `comb_repetition`, `perm`, `factorial`, `factorialk`, `factorial2`, `stirling2`, `matlab::*` and `r::choose` give the exact value rounded to the nearest double, ties to even, infinity where it rounds beyond the largest double. No exception: proved below. (For `binom` this means n >= 0, for `comb_repetition` N >= 1 and k >= 0.)
2. **`bernoulli`, `euler`:** every entry correctly rounded, from exact integers. Infinite with the right sign from B_260 and E_188 on.
3. **Real arguments** (`binom`, `comb`, `comb_repetition`, `perm`, `factorial`, `factorial_extended`, `factorialk_extended`, `r::*`): within 1/2 + 2^-40 ulp of the exact value for the doubles given, for every finite argument with k >= 2^-20 where it is an order; next to integers, poles, zeros and for huge or subnormal arguments alike. "ulp" is the last place of the exact value, 2^-1074 among the subnormals. Except in `factorialk_extended`, no sum in the method cancels. There, terms of size (1/k) log(1/k) cancel, which costs digits as k gets small (Multifactorial extension, below). **Not proved to the last constant:** the truncation errors are bounded below, the accumulated rounding is estimated. Measured relative error of the 128-bit value before the rounding: for `factorialk_extended` the largest found in reviews, not a bound, is 2^-100.2, which is 1/2 + 2^-47 ulp, for n near -3.591 and k next to 2^-20 (2^-100.4 at n = -3.5912087105755135, k = 9.536743164062508e-07); near n = 1 the largest found is 2^-101.8, at n = 1.0209333952096176, k = 9.53674316406514e-07; for the other functions within 2^-109, or 1/2 + 2^-56 ulp.
4. **Exact functions:** the exact integer, of any size that memory holds.
5. No argument panics (an interruption unwinds, as everywhere in the engine), and the work of the double functions is bounded.

## Numbers
X = m 2^e with a 128-bit integer m, top bit set, and a 64-bit e: no overflow or underflow on the way. A product or a sum is cut off, with a relative error below 2^-127; a sum that fits 128 bits is exact if the exponents differ by at most 128. 1/x: two steps r + r(1 - xr) from a double's quotient (error 2^-52, then 2^-104, then the rounding, below 2^-124). This is an integer mantissa rounded once at the end, not a double-double.

### Integer arguments
Each value is a product or a sum of positive terms:
- C(n, j), j = min(k, n-k) < 1024, else infinite (C(n,j) >= (n/j)^j >= 2^j; the same bound with floor(log2) stops all long loops). n <= 1100: from a table of factorials; error at most 3 x 1100 roundings. Otherwise the product of n-i over j!: at most 3 x 1024.
- Falling products and multifactorials: m factors have a product >= m!, so at most 171 are multiplied. (Each factor n - ik is exact: when the exponents of n and k differ too much for that, the product overflows before any cancellation.)
- S(n, k), d = n-k: infinite if d floor(log2 k) >= 1024, as S(n, k) >= k^d. See Stirling numbers. At most 2^12 roundings.

So the value x is within 2^-110 |x| of the integer (2^12 x 2^-127 < 2^-114). Below 2^108 that is less than 1/2: x is replaced by the nearest integer, which is exact, and rounded. Above, if the rounding is the same for all numbers within 2^-110, it is the answer. Otherwise the integer itself is computed with big integers and rounded. That last case is real: n(n-1)/2 with n = (2^27-1) 2^e lies below a tie by a relative 2^-(e+27) (`ties_decided_by_the_exact_integer`).

### Real arguments
Every argument is split as i + f, i an integer and |f| <= 1/2, exactly; sums of the split parts keep f relatively accurate. So the distance to a pole or zero is never lost, and the parity of i, which gives signs, is exact up to 1e308.

With A = n+1, B = k+1, C = n-k+1 (or A = N+k, B = k+1, C = N), always A = B+C-1, and 1/Gamma(x) = sin(pi x) Gamma(1-x)/pi (DLMF 5.5.3) for the arguments below 1/2, the value is

| | |
|---|---|
| B, C >= 1/2 | 1/(A Beta(B, C)) |
| B < 1/2 <= C, A > 0 | sin(pi B)/pi Beta(A+1, 1-B) C/A |
| B < 1/2 <= C, A < 0 | sin(pi B)/sin(pi A) / ((1-B) Beta(1-A, C)) |
| C < 1/2 <= B | the same with B and C exchanged |
| B, C < 1/2 | sin(pi B) sin(pi C)/(pi sin(pi A)) Beta(1-B, 1-C) |

(Each follows from Beta(u, v) = Gamma(u)Gamma(v)/Gamma(u+v), DLMF 5.12.1, and 1-A = (1-B)+(1-C).) Products and quotients only.

**Beta(u, v), u, v >= 1/2.** Both are raised to U = u+m, V = v+n >= 20 by the recurrence; W = U+V. From Stirling's series (DLMF 5.11.1), since W - 1/2 = (U-1/2) + (V-1/2) + 1/2,

log Beta(U,V) = -(U-1/2) log(W/U) - (V-1/2) log(W/V) - log(W)/2 + log(2 pi)/2 + s(U) + s(V) - s(W).

The large terms are all negative, so nothing cancels: the absolute error is about 2^-126 times the logarithm of the result, however large U and V are. (The usual difference of three log Gammas loses all digits from n = 1e16 on.) log(W/U) = log(1 + V/U) by a series in V/(2U+V) when small. s has 20 terms, and what is left out is below the first omitted, |B_42|/(42 41 20^41) < 2^-126 (DLMF 5.11(ii), real z).

**Gamma(c+k)/Gamma(c):** k (log A - 1) + (C-1/2) log(A/C) + s(A) - s(C), with A = C+k; the terms are at most about k, and k log k is below 1500 for a finite result.

**Multifactorial extension:** the exponent ((n-1)/k) log k + log Gamma(n/k+1) - log Gamma(1/k+1), with the remainder r of n by k exact (`%` of doubles is), so that n/k = j + r/k keeps its distance to a pole. Here terms of size (1/k) log(1/k) cancel: for k = 2^-20 that costs 25 of the 127 bits, and the limit MIN_ORDER is there for that reason.

**log, exp, sin(pi f):** reduction with tables of 65 and 64 entries and the series of atanh, exp and sin.

An integer k <= 40 with real n uses the product n(n-1)...(n-k+1)/k!, at most 160 roundings.

### Stirling numbers
k <= 2d: S(k+d, k) by d passes of S(n,k) = k S(n-1,k) + S(n-1,k-1) (DLMF 26.8.22) over a row of k numbers.
k > 2d: S(x, x-d) = sum over 0 <= j < d of E(d, j) C(x+d-1-j, 2d), with E(1,0) = 1 and E(d,j) = (j+1) E(d-1,j) + (2d-1-j) E(d-1,j-1) (the second-order Eulerian numbers of Concrete Mathematics, ch. 6). *Proof* by induction on d. Write S_d(x) = S(x, x-d). The recurrence says S_d(x+1) - S_d(x) = (x+1-d) S_(d-1)(x). The difference of C(x+d-1-j, 2d) is C(x+d-1-j, 2d-1). With y = x+d-2-j, the terms with E(d-1, j) on the left are (j+1) C(y+1, 2d-1) + (2d-2-j) C(y, 2d-1) = (2d-1) C(y, 2d-1) + (j+1) C(y, 2d-2) = (y-2d+2+j+1) C(y, 2d-2) = (x+1-d) C(x+(d-1)-1-j, 2(d-1)), as wanted. At x = d both sides are 0. All terms are positive, and the cost does not depend on k.

### Bernoulli and Euler numbers
(tan)' = 1 + tan^2 and (sec)' = sec tan, so the n-th derivatives are P_n(tan) and sec Q_n(tan) with P_0 = u, P_(n+1) = (1+u^2) P_n', Q_0 = 1, Q_(n+1) = (1+u^2) Q_n' + u Q_n, all coefficients integers >= 0. By DLMF 4.19.3 and 4.19.5, |B_2m| = 2m P_(2m-1)(0)/(4^m (4^m - 1)) and |E_2m| = Q_2m(0). They are computed once, up to 2m = 260, and each is rounded once.

### Exact functions
Products are balanced trees. With j = min(k, n-k):
- C(n, k) for n <= 2^27 and j >= max(64, n/256): from its prime factors; the exponent of p is the number of carries when k and n-k are added in base p (Kummer).
- Other C(n, k): the j factors n-i, out of which each prime p <= j is divided as often as it occurs in j!. The factors that p divides are i = n mod p, p + n mod p, ...; the quotient is an integer, so there are enough. What is left is multiplied. No large number is divided, and the work goes with the size of the result.
- S(n, k), k <= 2d: the recurrence. k > 2d: with N = n+d-1, p_i = N-i, q_i = N-2d-i, the ratio C(N-j, 2d)/C(N, 2d) is q_0...q_(j-1)/(p_0...p_(j-1)), and p_0, ..., p_(d-1) are factors of (2d)! C(N, 2d). So S(n, k) = T p_d p_(d+1) ... p_(2d-1)/(2d)! with the integer T = sum over j < d of E(d,j) q_0...q_(j-1) p_j...p_(d-1), found by halving: T = T1 P2 + Q1 T2 for two halves with products P, Q of the p_i and q_i.

## Limits and cost
- Double functions: at most 171 products (perm, multifactorials), 1023 (comb), about 400 operations (real arguments). stirling2: k d or d^2 steps, at most 37230 (k = 255, d = 146); exact fallbacks below 2^1024 only.
- Exact: no limit but memory. `TooLarge` only where the list of factors (for S(n, k), n-k) would have more than MAX_FACTORS = isize::MAX/32 entries, which has no index. The time goes with the size of the result (for S(n, k) with k d or d^2 steps, each about 0.5 microseconds and the work on a number of that size): 850000! or S(3520, 1445) take some seconds.
- Up to 2^24 bits, or 2^31 word operations for S(n, k), a call took at most 3.82 s in a search over all shapes on a loaded machine. Beyond that it takes as long as it takes, until it is stopped.
- A stop: polled between products, every 1024 or 4096 factors, every 65536 numbers sieved, and at each pass over a Stirling row; the engine polls inside its large products too. Measured at 27 moments of three calls near the limit, the call ended at most 8 ms after the request.
- `bernoulli(n)`, `euler(n)`: any n. The table takes a few milliseconds, once.

## Special values
SciPy 1.18.1's were observed. NaN means NaN there and here unless listed under Differences.

| | value |
|---|---|
| binom, n = -1, -2, ..., -inf, or a NaN argument | NaN, for every k, also k = 0 |
| binom, k = -1, -2, ... and other n | +0 |
| binom, n-k = -1, -2, ..., n not an integer | +0 |
| binom(n, -inf) | 0 |
| binom(inf, k) | 1 for k = 0, 0 for k < 0, inf for finite k > 0, NaN for k = inf |
| binom(n, inf) | 0 for n > -1, NaN for n < -1 (no limit) |
| comb, perm with a NaN argument | 0, as SciPy (its condition 0 <= k <= N is false) |
| comb(inf, inf), perm(inf, inf) | NaN |
| comb_repetition, N + k = 0, -1, ... (integer), except k = 0 <= N | NaN |
| comb_repetition(N, inf) | inf for N > 1, 1 for N = 1, 0 for N < 1 |
| comb_repetition(N, -inf), (-inf, k) | NaN |
| factorial(n), n < 0 | 0; NaN for NaN |
| factorial_extended at -1, -2, ..., -inf; the other extensions where n/k = -1, -2, ... | NaN |
| factorialk_extended(n, inf) | 1 for finite n, NaN otherwise |
| factorialk with a non-integer (or infinite) n or k | `Error::NotInteger`; NaN for n = NaN (SciPy: `None` gives nan, a float is refused) |
| factorialk, k < 1 | `Error::Order` |

## Where SciPy, MATLAB and R disagree
| | SciPy 1.18.1 | MATLAB (documentation) | R 4.3.3 (observed) |
|---|---|---|---|
| negative integer n | binom NaN, comb 0 | not allowed: `Error::Domain` | (-1)^k C(k-n-1, k) |
| k > n >= 0, integers | 0 | the page allows integers >= 0 and does not say; `Error::Domain`, which the caller can turn into its choice | 0 |
| non-integer k | the real function | not allowed: `Error::NotInteger` | rounded to even, with a warning if it is more than 1e-7 off |
| k < 0 | 0 at integers | not allowed | 0 |
| NaN | binom NaN, comb and perm 0 | not allowed | NaN |
| factorial of a negative number | 0 | not allowed | Gamma(x+1); NaN with a warning at -1, -2, ... |
| factorial of a non-integer | Gamma(x+1) | not allowed | Gamma(x+1) |
| result above 2^53 | - | nchoosek warns that it may be inexact | - |

`matlab::nchoosek` returns whether to warn. MathWorks does not give the threshold; flintmax is used. The value is correctly rounded either way.

## Differences a user could see
From SciPy (all are the exact value or limit where SciPy has another):
- Accuracy (RESULTS.md). SciPy's stirling2 for n > 50 is Temme's approximation with 5 to 10 right digits, as documented: stirling2(60, 59) = 1770.0005, here 1770. factorial2(7) is 105.00000000000001, here 105. comb(1000, 500) has 12 right digits.
- binom(n, inf) for n > -1 is 0, SciPy NaN (binom ~ c k^(-n-1)). binom(inf, k) for finite k > 0 is inf; SciPy has NaN for non-integer k and for integers from k = 20 on. binom(0, k) for tiny k (seen from 5e-324 to 1e-200) is 1, SciPy NaN. binom(5, 1e308) and the like are 0, SciPy NaN; so is binom(inf, k) for -1 < k < 0, such as -0.5.
- Overflow: binom(1e308, 1e306), comb(1e306, 1e100), binom(-2.5, 1e308) are inf, SciPy NaN. comb(inf, k) is inf for finite k > 0; SciPy has NaN for non-integer k and for integers from k = 20 on, as for binom.
- comb_repetition for infinite k: the limit, SciPy NaN. comb(inf, 20, repetition=True), and k = 0.5 or 1000 there, are inf, SciPy NaN; likewise comb(1e306, 1e100, repetition=True). SciPy rounds N+k-1 first, so comb(3, 2^60, repetition=True) and comb(0, 1e308, repetition=True) are 1; here 6.6e35 and 0. For the same reason comb(1e-300, 2, repetition=True) is 0 there and 5e-301 here, and comb(-3, 1e-300, repetition=True) is NaN there and 0 here.
- perm(inf, k) for k > 0 is inf; SciPy has NaN for k = 3, 5 and others. perm(1e308, 5) and perm(1e306, 30) are inf, SciPy NaN.
- Zeros of binom from a pole of Gamma(k+1) or Gamma(n-k+1) are +0; SciPy has -0 at some, such as (-2.5, -1). An underflow keeps the sign of the exact value.
- **factorial2(0, extend="complex") and factorialk(0, k, extend="complex"), k not 1:** SciPy contradicts itself. For a Python or NumPy scalar 0 it gives 1.0; for an array, also one without dimensions, the formula: 0.79788456 for k = 2 and 0.77645821 for k = 3. `factorialk_extended(0, k)` and `factorial2_extended(0)` are the formula (0.7978845608028654, 0.7764582113784204). **The caller must return 1.0 itself where n is a scalar 0,** to agree with SciPy; for arrays nothing is to be done.
- factorial_extended and factorialk_extended at large negative n: a signed zero, SciPy sometimes NaN.
- **factorialk(n, k, extend="complex") on arrays, decimal n < 0 and k:** NaN in SciPy where n/k, rounded to a double, is a negative integer. Here the value is the one for the doubles given, which is finite unless n is exactly a multiple of k. So factorialk(-0.9, 0.3) is NaN in SciPy and -5.979166536562048e17 here: the doubles -0.9 and 0.3 are not in the ratio -3. On the grid n = -0.1, -0.2, ..., -5.9 with k = 0.1 to 0.9 in tenths, 1.1, 1.2, 1.5, 2, 2.5, 3 this is 72 of 885 calls, and n/k rounds to an integer in all 72.
- factorialk with extend="complex" and small k: inf where the value overflows; SciPy has NaN at most such points, for example (1000, 0.5), and inf at others, such as (1000, 0.9). At times SciPy has NaN or inf also where the value is finite: NaN at (2, 0.01), which is 8.45e16, and at (1, 0.001) on arrays, which is 1; inf at (60, 0.3), which is 1.2515e271.
- For k < 0 or complex, SciPy's factorialk has complex results: not here. For 0 < k < 2^-20: `Error::Order`.
- The exact functions have no limit but memory, as SciPy's.

From R (4.3.3): choose(-0.5, Inf) = 0 (R: NaN; for n >= 0 both have 0), choose(Inf, k) = Inf and choose(-Inf, k) = (-1)^k Inf from k = 30 on (R: NaN), choose(-1e308, 1e308) = Inf (R: NaN), choose(-2, 1e308) = 1e308 and choose(-0.5, 1e308) = 5.6e-155 (R: 1). R's extra warnings of an underflow in 'lgammacor' for arguments near 1e308 are not given.

R's near-integers (observed; the value here is always the one for the given n). The window is relative:
- n > 0, k >= 30: n within 1e-7 n of an integer is taken for that integer. choose(3000000.27, 30) is C(3000000, 30) in R, and choose(60.00000001, 30) is C(60, 30). (Not for 0 < n < 1, where the window is wider: choose(5e-8, 30) is 0 in R, -1.67e-9 here.)
- n > 0, k < 30: the same window (checked for n from 2 on), with m the integer next to n. For k <= m/2 R rounds the result to an integer: choose(1000.00005, 2) is 499500 in R, 499500.04997500125 here. For larger k, where they differ, R gives C(n, m-k) rounded: choose(26.000002, 14) is 9657712 in R, which is C(26.000002, 12) = 9657711.64 rounded, and 9657714.509913126 here; choose(40.00000388, 27) is 12033240953 in R and 12033274163.631283 here.
- n < 0, large k: the window is 1e-7 (k-n-1) around k-n-1, so it grows with k, and from k about 5e6 on every negative n of moderate size is taken for an integer. This is no matter of extreme arguments:

| call | here | R 4.3.3 |
|---|---|---|
| choose(-0.5, 1e7) | 0.000178412409385122 (about 1/sqrt(pi 1e7)) | 1 |
| choose(-1.5, 5e6) | 2523.1327112550935 | 1 |
| choose(-2.9942, 118920) | 6643175895.957303 | 7071161581 |

From MATLAB: none known. Its page promises 15 digits for large results.

## check/
Integer values: the one double that is the correct rounding is accepted, no other, by a rational comparison with a falling product over a factorial, Newton's identities with power sums (Stirling), and the linear recurrences DLMF 24.5.3, 24.5.4. Real values: an enclosure from the engine's ball arithmetic (log Gamma), raising arguments below 1 by the recurrence instead of reflecting; accepted within 1/2 + 2^-20 ulp. Undecided for poles and arguments below -2000. It refuses the neighbouring doubles, a changed sign, 0, NaN and infinities in its tests.

## Not done
- Complex arguments, and factorialk's extension for negative orders.
- MATLAB's nchoosek of a vector, its single and integer classes. (Rounding a double from here to single is off by at most 1/2 + 2^-29 ulp of single.)
- A fast path in plain doubles: real arguments cost microseconds.
- log versions (R's lchoose and lfactorial).
- A machine-checked bound for the rounding errors of claim 3.
