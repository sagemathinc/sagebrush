# spf.hyp2f1: the Gauss hypergeometric function 2F1(a, b; c; z)

## The user calls
| call | here |
|---|---|
| SciPy `scipy.special.hyp2f1(a, b, c, z)`, real a, b, c, real or complex z | `scipy_real`, `scipy_complex`, or with the status `scipy_real_status`, `scipy_complex_status` |
| MATLAB `hypergeom([a b], c, z)` for doubles (real parameters) | `matlab`, or with the status `matlab_status` |
| R: nothing in base R (packages only) | `real` or `complex`, with the value below the cut (`Side::Below`) or above |

The general functions are `real(a, b, c, x)` and `complex(a, b, c, re, im)`, and with `Options` `real_with` and `complex_with`. They return the value, an absolute error bound per part and a `Status`. With `NotMet` their value can be the midpoint of an enclosure without one right digit: read `err`.

### The wrappers
`scipy_real`, `scipy_complex` and `matlab` return bare numbers, so they never pass on a value whose accuracy was not met: it is NaN. The `_status` functions return the same numbers with the status and bounds, so that a front end can warn; the bounds then still belong to the midpoint that was dropped.
| status | `scipy_real` | `scipy_complex` | `matlab` |
|---|---|---|---|
| `Ok` | the value | the value | the value |
| `OkModulus` | (does not occur) | the value | the value |
| `NotMet` | NaN | NaN, NaN | NaN, NaN |
| `Overflow` | +-infinity | the parts, those too large as +-infinity | the same |
| `Pole` | +infinity | +infinity, 0 | +-infinity with the limit's sign (+ for c a pole), 0 |
| `OnCut` | +infinity | (does not occur) | (does not occur) |
| `Undefined` | NaN | NaN, NaN | NaN, NaN |

## Definition
F(a, b; c; z) = sum_n (a)_n (b)_n / ((c)_n n!) z^n for |z| < 1, continued analytically to the plane cut along [1, infinity) (DLMF 15.2.1, 15.2(i)). a, b, c are the exact values of the doubles given; so is z.

- **On the cut** (z real, > 1): `Side::SignOfZero` (the default): imaginary part +0 is F(x+i0), -0 is F(x-i0), as SciPy does. `Above` and `Below` fix it. `matlab` uses Below, the side that MathWorks' documentation of `hypergeom` shows; mpmath takes the same side. Checked by `matlab_on_the_cut` in tests/values.rs. If F is a rational function (the series ends, or c-a or c-b is a nonpositive integer and c-a-b an integer), there is no cut and `real` gives its value, or its limit for z = +infinity: `real(1, 2, 2, +infinity)` = 0.
- **Signs of zeros.** For z real and below 1, or F rational, the imaginary part is +0, whatever the sign of Im z. A part that underflows to 0 keeps the sign of the enclosure's midpoint, which means nothing when `err` is not below the value.
- **c = -m a nonpositive integer**: the series if it ends at n <= m, that is a or b in {0, -1, ..., -m} (DLMF 15.2.5); else `Pole`. For a = c = -m two limits compete: the series up to z^m (DLMF 15.2.5, SciPy; the default), or (1-z)^-b (MATLAB: equal parameters cancel "even if they are zero or negative integers"; `cancel_equal`, set by `matlab`).

## Results
| status | value | bound |
|---|---|---|
| `Ok` | each part within 0.51 ulp (2^-1074 being the ulp of subnormals and 0) | finite; for subnormals and 0 up to 2^-1073, rounded up |
| `OkModulus` | complex: each part's error <= 2^-60 of the modulus, plus half an ulp of the part for rounding, but a part much smaller than the other isn't known to 0.51 ulp of itself | finite |
| `NotMet` | the accuracy was not met within the limits: the best enclosure's midpoint, or NaN | true; infinite with NaN |
| `Overflow` | +-infinity: the exact value is finite, too large for a double | infinite |
| `Pole` | c as above: +infinity. z = 1 and c-a-b <= 0, or z = +-infinity with F unbounded: infinity with the real limit's sign | infinite |
| `OnCut` | `real` only, z > 1 and F complex: NaN | infinite |
| `Undefined` | a NaN argument, or an infinite one without a limit: NaN | infinite |

`Overflow` and the infinite `Pole` values are decided from the exact parameters or from an enclosure.
Infinite arguments: c = +infinity with finite a, b, z off the cut: 1. `real` with z = +infinity: `OnCut`, unless F is rational. z = -infinity (real), or infinite in any direction: 0 if F tends to 0 there.

## Differences from SciPy 1.18.1 (each seen by running it), MATLAB and mpmath
1. SciPy returns wrong values without a sign of it in part of the domain (RESULTS.md has the counts). Here the value is right or the status says no, and the wrappers give NaN.
2. F(a, b; c; 1) = -infinity where the real limit is that (a = 1, b = -0.5, c = 0.2); SciPy gives +infinity (`scipy_real` too), mpmath -infinity.
3. z = -infinity: the limit (0 for a = 1, b = 2, c = 3); SciPy NaN.
4. NaN wins over a = 0: SciPy's real function gives F(0, NaN; 1; .5) = 1, its complex one NaN.
5. F(0, 1; 0; 0.5): 1. SciPy's real function gives 2 (there a = c = 0 cancel, leaving (1-z)^-b), its complex one 1. For F(-1, 2; -1; 0.5) both give 2, as here.
6. c = 0, z = 0: 1 (MATLAB's page: "pFq(a;b;0) = 1"; SciPy real 1, complex NaN).
7. c = -infinity and infinite a or b: NaN; SciPy has inf or NaN by the function called.
8. MATLAB isn't on our machine: only its documentation was compared. The page calls F "undefined" for the c above without saying what a double call returns; here it is `Pole`, +infinity. Complex parameters, which `hypergeom` accepts, are not done.

## Method
One text of the algorithm, `src/kernel.rs`, over a number type that carries an error bound:
- `Dd` (src/dd.rs): double-double with a bound. The sum, product and quotient are those of a shared module copied unchanged (src/shared/dd.rs, `Dw`; sources in PROVENANCE.md). Our own: the bounds, and exp, log, sin, cos, angle, Gamma and psi, each with its truncation bound;
- `Ball` (engine/ball): any precision.

Up to three ways are tried in `Dd` (the cheapest first), then `Ball` from 128 bits up, by the number of bits found missing, until the enclosure has 60 good bits in every part. Cancellation and near-degenerate parameters are thus not special cases: they cost bits, and the bits are supplied. The enclosure's midpoint is rounded to nearest.

**Exact parameters.** c-a, c-b, c-a-b, b-a, ... are kept as exact sums of doubles (Shewchuk's expansions). Whether one is an integer is decided exactly. The logarithmic formulas are used for exact integers only.

**Ways**, x = 1-z:
| way | formula | converges like |
|---|---|---|
| Direct | the series | \|z\| |
| Pfaff (a or b outside) | 15.8.1 | \|z/(z-1)\| |
| Euler | 15.8.1, when c-a or c-b is a nonpositive integer | ends |
| AtOne | 15.8.4; for integer c-a-b 15.8.10, after Euler if it is negative | \|1-z\| |
| AtInf | Pfaff, then AtOne: 1-w = 1/(1-z) | 1/\|1-z\| |
| StepOut | F, F' at 0.6 z/\|z\|, one Taylor step to z | 0.6, then below 0.75 |
| StepIn | F, F' by AtInf at \|1-z0\| = 1.7 on the ray from 1 through z, one Taylor step to z | 0.59, then \|z-z0\|/min(\|z0\|, 1.7) |

At z = 1: Gauss' formula 15.4.20.

**Region and largest error.** The claim is the same everywhere: 0.51 ulp per part when `Ok`. The usual way:
| region | way |
|---|---|
| \|z\| < 0.7, Re z >= 0 | Direct |
| Re z < 0, \|z/(z-1)\| < 0.75 | Direct or Pfaff |
| \|1-z\| < 0.6 | AtOne |
| \|1-z\| > 1.65 | AtInf |
| the rest, a ring around 1 with e^(+-i pi/3) and z = 2 | StepOut, StepIn |
| z = 1 | Gauss |

**Buehring.** The entry names his expansion about 1/2 for the ring. It needs its own limits for integer b-a. The Taylor step used instead has no degenerate case, no gamma function on the side of 0, and a tail bound that can be proved (below).

### Underflow in double-double
The published bounds assume no underflow, and a bound computed in doubles can itself underflow to 0. (The first version added a term only for nonzero midpoints. So (0 +- 1e-300)/1e30 became "exactly 0", and a wrong value `Ok`.) Write x = (h, l, e) for "the number is within e of h + l", m = 2^-1074, L = 1e-270 (2^-897), E = 1e-300, U = 32u^2, u = 2^-53; a computed bound is (e' + |h|U)(1 + 1e-14), rounded, with e' as below. "Exactly 0" means h = 0 and e = 0 (h = 0 implies l = 0, as h is h + l rounded).

*What the module promises, and where.* Relative errors below 3u^2 + 13u^3 (sum), 7u^2 (product), 9.8u^2 (quotient), all below U, if the operands have h = RN(h + l) and nothing under- or overflows. Below about 2^-969 it can miss them without a sign of it; the pack relies on them only from L on, and adds E below.
- h = RN(h + l) holds for doubles, table entries and the module's sums and products, whose last step makes it so. It could fail where scaling by a power of 2 takes bits off l: in a quotient below 2^-968, in *half* and in *exp*. Those pairs go through the module's `from_sum`, which is exact. (In a quotient above L, bits lost from l are far too small to bring it to half an ulp of h.)
- Where the high part of a product or quotient is not finite, the module returns the plain product or quotient of the high parts. Next to the largest double that can be finite, with an error of u: a step of its own overflowed, the result did not. So from 2^1021 on a product or quotient gets an infinite bound here, and `Ball` takes over. A sum whose steps overflow is above 2^1021; the module repeats it with halved operands, where the low parts lose at most m/2 each.

*Rounding of bounds.* A sum of doubles that is subnormal is exact, and every other rounding is relative, at most u, and covered by 1 + 1e-14 when the result is normal. A product or quotient of bounds loses at most m/2 more, each.

*Product* p = xy. The error is at most |x||e_y| + |y||e_x| + e_x e_y, plus the operation's 7u^2|xy|, plus what underflows.
- An operand is exactly 0: p = 0 exactly, h = 0 and e = 0 computed. Right.
- Else, |h| < L: the low part of the exact product, the two cross products and the three products of bounds lose at most 10m together, and |h|U at most m; E = 1e-300 > 11m is added. (Where the module finds h = 0 it returns the plain product, also within these 10m.)
- Else |h| >= L. The product of the high parts is exact: its low part is a multiple of ulp(x_h)ulp(y_h) >= 2^-106 |h| > m. The two cross products and three products of bounds lose at most 5m/2 < 1e-322, and the bound has 25u^2|h| >= 3e-302 to spare.

*Quotient* q = x/y, d <= |y| the computed lower bound, d > 0. The module computes r near 1/y, then x r. The error is at most (e_x + |q|e_y)/d plus 9.8u^2|q|, plus underflow:
- In r: the module has scaled y so that 2^-1000 <= |y_h| <= 2^900. If it scaled y down, y's low part lost at most m/2, below 2^-1463 of y. The remainder 1 - y_h r_h is exact; y_l r_h, subtracted from it, loses at most m/2, a relative 2^-1075 of r. The correction (that difference times r_h) loses at most m/2 in each of the four partial products of the split product and in the cross product: 5m/2 against |r| > 2^-902, which is 2^-170.7 of r. Together below 2^-169 of r.
- In x r: at most 3m. If y was scaled down (|y_h| > 2^900), taking q back loses at most m/2 in each part. If y was scaled up (|y_h| < 2^-1000), the 3m grow to 3m 2^512, but |q| > 2^-74: below 2^-480 of q.
- So the quotient itself loses at most 2^-169|q| + 5m.

With the bounds' own losses:
- x exactly 0: q = 0 exactly.
- Else, |h| < L or |x_h| < L: E covers the 5m, and the bounds' products and quotient lose at most m + m/d; E + E/d is added. (Where the module finds h = 0 it returns the plain quotient, within the same 5m.)
- Else |q|U has 22u^2|q| >= 2.7e-301 to spare for the 2^-169|q| + 5m, and for the at most m + m/d of the bounds. (If d > 1 that is at most 2m. If d <= 1: d is a rounded difference from |y_h|, so d > 2^-55 |y_h|, and the loss is at most 2m/d < 1e-306/|y_h|, against at least 1e-301/|y_h| to spare.)

*Sum.* Doubles add without underflow error. If 13u^2 |x+y| < m the operation is exact, since its error is a multiple of m; else |h|U, however rounded, exceeds 3u^2 + 13u^3 of it.

*Half.* The halves of h, l and e lose at most m/2 each, and that of h nothing when |h| >= L. The bound is S(1 + 1e-14), S = e/2, plus m unless e = l = 0, plus E if |h| < L.
- e/2 < 2^-1022 (or 0): e/2 + m is exact, and m covers what l and e lost; E covers h's loss and its own rounding. The factor, rounded, doesn't make a double smaller.
- e/2 >= 2^-1022: halving e is exact, but adding m may change nothing. (The second version stopped there, so its bound could be short by m/2 where l lost a bit.) S is at least e/2, and the factor adds at least 0.9e-14 2^-1022 > 40m, more than h and l lose.

*Widening* by t f: the product through `Bound::times`, which adds m. *Remainders* of the logarithm and the angle: u^4 + m, u^5 + m; of the asymptotic series, m at every product. *exp*: the last scaling by 2^k adds 1e-320 > 3m; beside a scaled bound e >= 2^-1022 that may round away, but e comes from a product, whose factor 1 + 1e-14 left more than 0.9e-14 e > 40m to spare. The other functions are made of these operations and add constants. *Moduli* of complex numbers: + m, and the ratio r(n) below + m. Exactly 0 stays exactly 0, so a real z keeps an exactly real value.

`src/dd.rs` tests these against `Ball` with operands from 1e-322 to 1e150 and midpoints 0 with a bound, and `src/kernel.rs` tests r(n). Each of these terms, taken out, makes a test fail (RESULTS.md), except three: the m added to the fourth power (logarithm), to the fifth (angle) and in the remainder of the asymptotic series. No test can notice those, because they are never needed:
- Logarithm: d is a product near 1, less 1, so its bound is at least 0.98U, and the fourth power of |d| + e_d is above 1e-122.
- Angle: v = |d| + e_d is 0 only where d is exactly 0. Else, when v^5 loses bits to underflow, v < 1e-61. The remainder is at most v^5/5 < 1e-244 v, and the last sum's bound has more than 1e-31 v to spare: 25u^2|h| or 0.9e-14 e_d, whichever is larger.
- Asymptotic series: the first term t_0's bound has more than 15u^2|t_0| to spare, t_0 = 1/12, and what underflow takes from the remainder is far less.

### The tail
Let t_n be the terms of the series and r(n) = |z| max(1, |a+n|/(n+1)) max(1, |b+n|/(c+n)), for c+n > 0. Then |t_(m+1)/t_m| <= r(n) for all m >= n. Proof: while a+m < 0, |a+m| <= |a+n|. Once a+m >= 0, (a+m)/(m+1) = 1 + (a-1)/(m+1) lies between its value at n (or is below 1 if a+n < 0, for then a < 1) and 1. For the other factor: if b+n >= 0, (b+m)/(c+m) = 1 + (b-c)/(c+m) lies between its value at n and 1; if b+n < 0 then b < c, and |b+m| <= |b+n| or 0 <= b+m < c+m. So the tail after t_n is at most |t_n| r/(1-r). a and b may be exchanged; the smaller bound is used. In 15.8.10 the bracket at n+i is at most |bracket at n| + D i, D the sum of the moduli of its four increments at n, when a+m+n, b+m+n > 0; hence the bound |t_n| (|bracket| r/(1-r) + D r/(1-r)^2).

### The Taylor step
With u = z-z0, P0 = z0(1-z0), P1 = 1-2z0, Q0 = c-(a+b+1)z0, the coefficients y_n of F at z0 satisfy
P0 (n+2)(n+1) y_(n+2) = -(n+1)(n P1 + Q0) y_(n+1) + (n+a)(n+b) y_n.
The limit recurrence has the characteristic roots r = -1/z0 and s = 1/(1-z0), and |P0| |s-r| = 1. Let M_n = max(|y_(n+1) - s y_n|, |y_(n+1) - r y_n|). Then |y_n| <= 2 M_n/|s-r|, |y_(n+1)| <= (|r|+|s|) M_n/|s-r|, and subtracting the limit recurrence from the true one gives M_(n+1) <= g_n M_n,
g_n = max(|r|,|s|) + (|2P1-Q0| (|r|+|s|) + 2(|a+b-3| + |ab-2|/(n+1))) / (n+2), decreasing in n.
So once h = g_n |u| < 1, the terms from n+2 on sum to at most 2|P0| M_n |u|^n h^2/(1-h). The same norm carries the rounding errors: enclosing each y_n by itself would let the bounds grow by more than the terms fall.

## Limits
None of ours on how much a call may compute. `real`, `complex` and the wrappers work in passes: `Options::pass(k)` allows 200000 terms per series, 32768 bits and about 0.3 to 1.5 s of work, each times 8^k, and a pass that one of these ended (`one_pass` says so) is followed by the next. The cheap ways are thus tried first, whatever a dear one would need, and the passes together cost little more than the last. `real_with` and `complex_with` do one pass with the caller's `Options`; there reaching a limit gives `NotMet` (or `OkModulus`).

What is left are the bounds of the arithmetic. Beyond them the answer is `NotMet`, without a search that could not end:
- 2^53 terms: the index of a term is a double. A series whose tail bound (or Taylor step's) is not below 1 at that index is not begun.
- 2^24 bits: the largest precision of engine/ball.
- 2800 bits for the ways with the gamma function (`AtOne`, `AtInf`, `StepIn`, Gauss): engine/ball has it to 4096, less what is added on the way. For z near 1 or large, parameters of some thousands can need more.
- parameters beyond 1e300 in modulus: their exact sums could overflow.

Logarithms, exponentials and angles get at most 4096 bits (`FACTOR_BITS`). They are factors of a value, or stand beside gamma functions; two parts of a value that doubles can hold are at most 2^2100 apart, so more bits there would change nothing. Every enclosure stays true whatever the precision. (Where Pfaff's power is a term of a longer sum, in `StepOut` with Re z0 < 0.3, the direct series takes its place from there on.)

Stop: `one_pass` asks its `stop` every 64 terms, before every gamma function, at every step of an exact sum, and above 4096 bits within every term; it returns `Cancelled`. The engine's own check is called at the same places. No allocation grows with an argument beyond the bits of the pass.

Cost: about n = 53 log 2/log(1/ratio) terms, and more for large parameters: roughly max(|a|, |b|, |c|) more terms, and bits for the cancellation.

## Claimed
- With `Ok`, |part - exact| <= 0.51 ulp; with every status, |value - exact| <= err. This rests on the proofs above, on the published bounds for double-double and on the engine's `Ball`; the code is tested, not formally verified.
- No panic and no unbounded loop on any argument.
- The same bits on every machine with IEEE doubles: only +, -, *, /, sqrt on doubles, and integers, and `f64::powi` for powers of 2 in range (Rust leaves `powi`'s precision open; repeated multiplication, its usual form, is exact there). Seen: x86-64 and wasm32 give the same values, bounds and statuses at the 2196 points of tests/reference.txt. Other machines were not tried. The Cargo feature `std` must stay off, as it is by default: with it, and on a target with a fused multiply-add, the shared module's product uses that, and last bits of a bound can differ (the bounds stay true).

## NOT claimed, not done
- Correct rounding (0.51, not 0.50).
- Parameters in the thousands and up are done when the bounds above allow it, in seconds to hours. Within one pass of the default `Options`, `NotMet` is frequent from about 1e5 on, and in the ring around 1 (complex z, or 1.65 > |1-z| > 0.6 on the cut) `NotMet` occurs from a parameter of about 92 on; smaller ones may exist. The lowest seen: a = 91.11017089498576, b = 92.07691316315086, c = -91.66484046007066, z = 0.5658803934421015 + 0.8715379075134642i. It is most frequent, of the families tried, for a, b > 0 > c of about equal size and ph(z-1) from 1.6 to 2.7: 1 of 2500 points with parameters up to 100, 72 of 2500 up to 125, 129 of 2500 up to 140 (RESULTS.md). No recurrences in the parameters, no uniform asymptotic expansions.
- An exact zero is recognised as exact (`err` 0) at z = 1, at half-integer phases on the cut, and in polynomials of degree <= 300. At another exact zero more and more bits are used until the bound is below 2^-1085: then the value is 0 (or -0), `err` 5e-324, `Ok`. If the limits end that first, it is `NotMet` (`OkModulus` for one part) with a tiny value and a tiny bound.
- Complex a, b, c; derivatives; the regularized function; arrays.
- Speed: every value is computed to 60 bits with a bound; SciPy, which has no bound, is much faster (RESULTS.md).
