# spf.mathieu: Mathieu functions of integer order, real parameter, real argument

The kernels are in `engine/algos-mathieu/src/mathieu.rs`, the Python side in `lib/_packs/mathieu_mathieu.py`, the names in `lib/scipy/special.py`.

## The calls it serves
| SciPy `scipy.special` | here |
|---|---|
| `mathieu_a(m, q)`, `mathieu_b(m, q)` | `characteristic_a(n, q)`, `characteristic_b(n, q)` |
| `mathieu_cem(m, q, x)`, `mathieu_sem(m, q, x)`, x in degrees, derivative by radians | `Mathieu::new(parity, n, q)`, then `.angular_degrees(x)`, or `.angular(z)` in radians |
| `mathieu_modcem1/2`, `mathieu_modsem1/2 (m, q, x)` | `RadialMathieu::new(parity, n, q)`, then `.at(x)`: both kinds and their derivatives |
| `mathieu_even_coef(m, q)`, `mathieu_odd_coef(m, q)` | `Mathieu::coefficients(count)` |

The module `scipy` has SciPy's names, argument order and units. Arrays and broadcasting are the caller's; the structs solve one (order, q) once for many arguments.
The entry's dependency spf.bessel-int isn't called: the sums need whole sequences of integer orders in more than double precision and far outside the range of doubles. `src/bessel.rs` makes them.

## Definitions
- w'' + (a - 2q cos 2z) w = 0 (DLMF 28.2.1); modified: w'' - (a - 2q cosh 2z) w = 0 (28.20.1).
- a_n(q), n >= 0, and b_n(q), n >= 1: the eigenvalues whose solutions are even, odd, of period pi (n even) or antiperiod pi (n odd), a_n(0) = b_n(0) = n^2 (28.2(v)).
- ce_n, se_n: int_0^2pi w^2 dz = pi, ce_n(0, q) > 0, se_n'(0, q) > 0 (28.2(vi)). So ce_0(z, 0) = 1/sqrt 2.
- A, B: ce_2m = sum A_2k cos 2kz, ce_2m+1 = sum A_2k+1 cos (2k+1)z, se_2m+1 = sum B_2k+1 sin (2k+1)z, se_2m+2 = sum B_2k+2 sin (2k+2)z (28.4.1-4). `coefficients` returns them from the lowest frequency on.
- q > 0, h = sqrt q: first kind Mc^(1)_n or Ms^(1)_n, second kind Mc^(2)_n or Ms^(2)_n (28.20.15-16). Wronskian w1 w2' - w1' w2 = 2/pi (28.20.21).
- q < 0, h = sqrt(-q): Ie_n or Io_n, and Ke_n or Ko_n (28.20.17-20): real, growing and falling. Wronskian -1. SciPy has no function for them (its radial calls give NaN at q < 0, and so do those of the module `scipy`).
- z < 0: the first kind is even or odd; the second is continued through z = 0.

## Range and errors (values of `Error`; never a panic)
| | |
|---|---|
| order | 0 (odd functions: 1) to `MAX_ORDER` = 2^26, else `Order` |
| \|q\| | at most `MAX_Q` = 2^49, else `Parameter`; radial functions also \|q\| >= `MIN_RADIAL_Q` = 1e-250 |
| z | angular: every finite double, reduced exactly; radial: sqrt\|q\| e^\|z\| <= 1e13; else `Argument` |
| coefficients | at most `MAX_COEFFICIENTS` = 2^25, else `Count` (asked before anything is allocated) |
| NaN | `Nan` |
| the caller's check says stop | `Cancelled` (the functions `.._with_cancel`; asked between the passes, the Taylor steps and the divisor rows, and in every loop over rows or orders each 2^15th time, in the sums of products each 2^12th; the functions without that name don't ask) |
| an internal check fails | `NoConvergence`: the iteration, more than 42 bits lost in a sum, or the Wronskian off by a relative 2^-60. Not known to happen in the final version (RESULTS.md, "The whole domain") |

**Why these bounds.** With n <= 2^26 and |q| <= 2^49 the rows end near the frequency sqrt(n^2 + 4|q|) <= 2^26.3, so each squared frequency is below 2^53 and exact. The bracket of the bisection, 1e-9 (n^2 + |q|) wide, holds one eigenvalue of its class: they are 4n apart for small |q|, 8 sqrt|q| for low orders, and nearest at a = 2|q|, there still about 2e-8 (n^2 + |q|) at the largest |q| (4.5e-8 computed at n = 30,000,000, q = 5.6e14); an iterate that leaves the bracket by more than its width is an error. (Earlier bounds, 10,000 and 1e8, were only how far it had been tried.) Memory and time grow with n + sqrt|q|: in the wasm module a_n at order 4,000,000 takes 2.5 s, at 2^26 50 s and 2 GB.

For q > 0 the radial functions use at most 4 N + 128 orders of Bessel functions for N rows of the matrix (`Radial::sum`; the search for the divisor row stays below 2 N + 16), so that a caller can say beforehand how much memory a call takes. The most seen in 366,000 arguments was 2.6 N, with |q| to 3e9.

A value above the doubles is an infinity with the right sign, one below is 0 or subnormal. Zeros by symmetry of the angular functions (se_n(0), ce_n'(0), and at pi/2 in degrees) are exactly +0; those of the radial functions at z = 0 and zero coefficients at q = 0 are exact too, but can be -0. In radians no double is pi/2, so ce_1(FRAC_PI_2, q) is not 0.

### Differences from SciPy 1.18.1
- SciPy returns the characteristic value of another order, without a warning, at many points with |q| above about 100 (`tools/compare.py`; counts in RESULTS.md). For instance `mathieu_a(4, 7175.51697829248)` is -13507.2; a_4 is -12836.6. Here LAPACK's eigenvalues of the truncated matrix agree at every point compared.
- SciPy's functions of the first kind lose all digits where they are small (order above h, small z).
- `mathieu_modcem1(0, 1, 30)` is 0 in SciPy; here z = 30 is refused (NaN): the true amplitude is about 2e-7.
- At q = 0 the radial functions are refused (NaN); `mathieu_modcem1(1, 0, 0.5)` in SciPy is (0, 0).
- The coefficients: as many as needed until the rest is below 2^-125 of the largest; SciPy's arrays have another length, which grows with the order (`mathieu_even_coef(m, 1)`: 19, 20, 20, 21, 21, 22, 22, 23 for m = 0 to 7).

## Accuracy
**Claimed: |error| <= 0.51 eps |w| + 2^-60 S** for every value w of an angular or radial function or its derivative that is a normal double, with eps = 2^-52 and S = |w| + |w'|/k the local size of the function (k S for w'), k^2 = |a - 2q cos 2z| + 1 or |a - 2q cosh 2z| + 1. The target was 4 eps. The sums are done in double-double with at least 60 bits left and are rounded once; the second term counts only where w is smaller than about 2^-14 S and digits were lost as well.
- **Characteristic values and coefficients** have no such S. For them the claim is 0.51 eps |a| + 2^-100 (n^2 + 2|q|) and 0.51 eps |c| + 2^-100. The second term counts only next to their own zeros as functions of q: a_12(536.9414579841002) = -2.9532542828384568e-15 comes out as -2.9532542828384553e-15, 2.3 eps off, and 12.9 eps is the most seen at 224 such places (RESULTS.md).
- **Next to a zero** of a function or derivative only the absolute bound holds, not 4 eps relative. Of the doubles next to zeros of ce_n, se_n and their derivatives (orders to 60, |q| from 0.1 to 1e4) about one in ten gives a value more than 4 eps off, of those next to zeros of the radial functions one in 25 (RESULTS.md, regions "zeros" and "r-zeros"); for instance se_57(0.07920706122505643, -1372.5029981167525) = -1.4286745616788910756e-17 comes out as -1.428674561679124e-17, 734 eps off, with an absolute error of 2.3e-30.
- **Weak spot:** the second kind next to z = 0 (seen up to |z| = 3.3e-10) for q > 0 large and orders below about sqrt q. There Mc^(2)(0) and Ms^(2)'(0) (the joining factors f_e, f_o of 28.22.9-10) are exponentially small beside the other value of the pair, and they are right on the scale S only: Ms^(2)'_24 at q = 961.4460685551302, z = 2.463987678364658e-14 has an error of 85 eps, and at z = 0 they have no right digit where they are below about 2^-100 S (Mc^(2)_1(0) at h = 20 is -3.25e-32 and comes out as -3.66e-32; at h = 40 it is -1.18e-66 and comes out as -2.63e-32). It begins at moderate q: Mc^(2)_4(0) at q = 313.7805494026626 is 7.1e4 eps off, and Ms^(2)'_15(0) at q = 2174.4795555030946 has no right digit. There is no warning in the result.
- **Angular functions at subnormal z** (|z| below about 1e-305 radians or 1e-303 degrees): the reduced angle has an absolute error of up to two units of 2^-1074, so se_n(z) = z se_n'(0) is off by that times the slope, within the bound above, but by many eps of the value: se_1500(1e-310, 1e4) = 1.496651833611131e-307 comes out as 1.496651833611205e-307, 223 eps off, and se_2(5e-324, -20) = 3.2e-323 as 6.4e-323. The radial functions aren't reduced and don't have this.

This is measured, not proved; RESULTS.md has the table, the regions and the largest errors. The reference reaches orders of 1500 (angular), 400 (radial) and |q| of 1e7 (angular), 1e5 (radial); beyond that there is only the check of the Wronskian and of the lost digits, and this comparison with Newton's method on the pivots and the Fourier sum in 200 bits (LAPACK's eigenvalue decides the order): 337 pairs with orders to 6e7 and |q| to 1e11, characteristic values within 0.50 eps, 5 points of ce or se for each within the bound; 18 pairs with orders between 1,600 and 32,000 by the series of single Bessel functions, both radial kinds within the bound.

### Proved (short arguments below, or in the papers named in `src/dd.rs`)
- The truncation of the matrix; the residual identity behind the iteration; the connection of q and -q; the continuation to z < 0; the errors of the double-double operations; the bounds of the loops.
### Not proved
- The bound above. That the bracketing in doubles always isolates the right eigenvalue (the check program counts the zeros of the function, which decides it, at every pair it is given). That a divisor row with less than 42 bits lost exists for every (n, q, z): where it does not, the result is an error and not a number.

## Method
**1. Eigenvalue (`src/eigen.rs`).** Four symmetric tridiagonal matrices (28.4.5-8), t = |q|: diagonal w_k^2 with w_k = 2k, 2k+1, 2k+1, 2k+2, the first entry +t for ce_odd and -t for se_odd, off-diagonal t, the first one sqrt 2 t for ce_even.
- *Rows.* If w_k^2 > a + 2t for k >= K0, then |c_k| <= |c_(k-1)| t/(w_k^2 - a - t) there. Proof: in the cut matrix c_K = 0; going down, |c_(k+1)| <= |c_k| and t c_(k-1) = (a - w_k^2) c_k - t c_(k+1) give t |c_(k-1)| >= (w_k^2 - a - t) |c_k|, and the factor is above t. In ce_even the row k = 1 reads (a - 4) c_1 = t (2 c_0 + c_2), so its bound has the factor 2 (sqrt 2 for the entries of the symmetric matrix). Rows are added until the product of the bounds without that factor is below 2^-125, and then two more. These make up for it: the factor counts only if K0 = 1, that is a + 2t < 4, so t < 5 (a_0 + 2t grows with t and is 4.2 at t = 5), and each further row k >= 2 has a bound of at most t/(16 - a - t) < t/(12 + t) < 0.3.
- *Bracket.* 28.2.1 gives d lambda/dt = the mean of 2 cos 2z, weighted by w^2, so |lambda - n^2| <= 2t; for large t the upper end is the oscillator's value -2t + 2(2j+1) sqrt t (j = n, or n - 1 for the odd functions) and a little more, if the count confirms it. In it bisection to 1e-9 (n^2 + t), by the number of negative pivots (Demmel, Dhillon, Ren, Algorithm 1; PROVENANCE.md).
- *Iteration in double-double.* With the pivots u_k from the top and v_k from the bottom of T - l, g_r = u_r + v_r - (T - l)_rr and y_r = 1, y_(k-1) = -t y_k/u_(k-1) for k <= r, y_(k+1) = -t y_k/v_(k+1) for k >= r, all rows of (T - l) y but row r vanish, and that one is g_r. (This is Theorem 2 with Corollary 5 of Parlett and Dhillon 1997.) So the Rayleigh quotient of y is l + g_r/|y|^2, the next l. r is the row of the least |g|. It ends when the step is below 2^-98 of the entries.
- *Coefficients:* y at the last l, each a product of quotients of pivots, with an exponent of its own (they go down to 2^-10^6 and below), normalised by 28.4.9-12. The cut changes c_k by a relative (c_last/c_k)^2, so only rows with |c_k| >= 2^60 |c_last| are used as divisors or returned; for more, the matrix is enlarged.
- a_0 for |q| < 1e-20 is -q^2/2, the next term being smaller by 7q^2/64 (28.6.1).

**2. ce_n, se_n (`src/angular.rs`).** z is reduced to a distance of at most pi/4 from a multiple of pi/2 (320 bits of 2/pi, Payne and Hanek's reduction). The Fourier sum by Clenshaw's recurrence (DLMF 3.11.15) in double-double. For a < 2t the function is exponentially small at 0 (of -q: at pi/2) and the sum cancels: there, from 0 to the turning point cos 2z = a/2t, Taylor steps from (1, 0) or (0, 1) in the growing, stable direction, scaled to the sum at the turning point, where the function is not small. The sum is taken wherever it keeps 2^-30 of its terms.
q < 0: w_n(z, -t) = (-1)^m v(pi/2 - z, t) with v of the other parity for odd n (28.2.34-37).

**3. Radial functions (`src/radial.rs`).** The products 28.24.2-13, u1 = h e^-z, u2 = h e^z:

    eps_s Mc_2m = (-1)^m sum_l (-1)^l (A_2l/A_2s) (J_(l-s)(u1) C_(l+s)(u2) + J_(l+s)(u1) C_(l-s)(u2)),   C = J or Y

and its seven relatives; eps_0 = 2. They hold for each row s, and how many digits cancel depends on s. s starts at the largest coefficient and moves out (first kind) or in (second kind), by offsets growing as 1.6^i, then as 1.12^i, until less than 30 bits of 105 are lost.
- *q < 0, z < 1:* the products of Ie, Io, Ke, Ko cancel for every s when |q| is large. Then the first kind goes by Taylor steps from 0 up to 1 and is scaled to the products there; the second goes from z = 1 down to 0, from sum c_k K_k(2h cosh z) (28.23 with 28.20.19-20). Both are the stable directions. The terms of that sum have both signs in general, but they cancel little: less than one bit was lost in 5,389 random cases (measured, not proved; RESULTS.md).
- *near 0* (|z| sqrt(|a| + 2t) < 0.01): one Taylor step from 0. There the vanishing value is exact, and the other value of the second kind comes from the Wronskian.
- *z < 0:* w1 is even or odd. For even w1 take alpha = w2(0)/w1(0); w2 - alpha w1 vanishes at 0 and solves an equation even in z, so it is odd: w2(-z) = 2 alpha w1(z) - w2(z). Odd w1: the same with derivatives, w2(-z) = w2(z) - 2 alpha w1(z).
- For z > 0.01/sqrt(|a| + 2t) every pair of values is checked by the Wronskian to 2^-60.

**4. Bessel sequences (`src/bessel.rs`).** Orders 0..N at one argument, double-double with exponents. J, I: backward recurrence (Miller's algorithm, DLMF 3.6(iii)), normalised by 1 = J_0 + 2 sum J_2k (10.12.4), e^x = I_0 + 2 sum I_k (10.35.5), started where the ratios have multiplied to 2^-116; forward from Hankel's expansions where x >= 40 and N <= x (J), N^2 <= 4x (I). Y, K forward, from
Y_0 = (2/pi)((ln(x/2) + gamma) J_0 - 2 sum (-1)^k J_2k/k) (10.23.16) and its derivative; K_0 likewise (10.44.5) for x < 2, K_1 from the Wronskian; for 2 <= x < 40 K_0 by a sum of positive terms (spf.bessel-int, SPEC.md, Derivation 2, at mu = 0); Hankel's expansions (10.17.1-4, 10.40.1-2) from 40 on, where they reach e^-80 = 2^-115.

**5. Elementary functions (`src/elem.rs`)**, all in double-double: exp by k ln 2 (three parts), r/256, 12 terms and eight steps e^2s - 1 = (e^s - 1)(e^s + 1); ln by one step d - d^2/2 from the double logarithm (d < 2^-40); sin, cos by 13 terms on |r| <= pi/4. The double logarithm is the platform's: another one changes the result by about 2^-100.

## Cost
Solving (n, q): O(N) operations a pass, N = O(n + sqrt|q| + log), about 30 bisection steps in doubles and 3 to 5 passes (30,000 random cases) in double-double. ce_n, se_n: O(N), or one Taylor step of at most 60 x 40 products. Radial: O(N) a divisor row with the two Bessel sequences; for q < 0 and large |q| once O(sqrt|q| + n) Taylor steps. The whole range stays within seconds: the slowest calls are those for q near -1e8 (RESULTS.md).
