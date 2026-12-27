# log of doubles, correctly rounded, in doubles: how and why it is right

How `lib/_sage_log53.py` computes, and why its results are right. "Sage" is what Sage 10.10 printed; it is never a reason. [P] = proved here, [S] = cited.
Sources: [T] Tang, ACM TOMS 16 (1990), 378-400 (reduction by a table of reciprocals, log in two parts). [Z] Ziv, ACM TOMS 17 (1991),
410-423 (rounding test). [D] Dekker, Numer. Math. 18 (1971), 224-242, and [H] Muller et al., Handbook of Floating-Point Arithmetic,
2nd ed. 2018, ch. 4 (2Sum, Fast2Sum, Veltkamp's splitting, the exact product). DLMF 4.6.1 (series of log), 4.24.3 (series of atan),
4.24.15 (sum of two atan), 3.11(ii) (Chebyshev series). Not looked into: any libm, CRlibm, CORE-MATH, MPFR, Sage. The papers and the
book were cited from memory; the DLMF numbers were looked up. What has no source is proven here.

u = 2^-53. RN is rounding to nearest, ties to even. "Exact" means: the result of the operation is a double, so nothing is rounded.
All bounds below are worked out in rational arithmetic, row by row, from the constants in the module.

## 1. Rounding test [Z]
v is the true value, T and low are doubles, |T + low - v| <= err. RN is monotone. If E >= err + (the rounding of low +- E), then
RN(T + RN(low - E)) <= RN(v) <= RN(T + RN(low + E)). If both ends are the same double, it is RN(v). Else sage_log answers.
A result that is itself a double (log2 of 2^k, log10 of 10^k) passes: only middles of two doubles can't be decided, and log x (x not 1),
log2 x and log10 x are never a middle: they are integers or irrational. The sign of E doesn't matter, so E = _E * T needs no abs.

## 2. Reduction, all steps exact [T]
x = m 2^k by frexp, 1/2 <= m < 1 (subnormal x too). j = int(256 m + 1/2), 128 <= j <= 256, so |m - j/256| <= 2^-9; if 256 m + 1/2 is
rounded (above 256 only) j is still right. The row j has a = j/256, c = C/256 near 1/a with at most 9 bits, and d = a c - 1.
- m - a: a multiple of 2^-53, at most 2^-9: 44 bits, exact. (m - a) c: 44 + 9 bits, exact.
- r = (m - a) c + d = m c - 1. If 2^t is the last bit of c, r is a multiple of 2^(t-53). C is chosen as the one with the least max |r|
  for which max |r| <= 2^t. So r is exact. For all rows |r| <= 3/512.
- log x = k log 2 - log c + log(1 + r). L1 and t1 (first parts of log 2 and -log c) are multiples of 2^-42, so A = k L1 + t1 is exact for
  |k| <= 2200 (below 2^11: 53 bits). The second parts are multiples of 2^-96, off by at most 2^-97.
- c = 1 at j = 256 and c = 2 at j = 128 with t1 = -L1, t2 = -L2. So next to x = 1 (k = 0, m < 1; k = 1, m >= 1/2) A = 0 and the second
  parts cancel to 0: nothing is lost, and r = x - 1 up to |r| = 2^-8.

## 3. log(1 + r)
= r - r^2/2 + r^3 P(r), P(r) = 1/3 - r/4 + r^2/5 - r^3/6 + r^4/7 - r^5/8 + r^6/9 - ... . r^6/9 is replaced by its Chebyshev reduction on
|r| <= R = 3/512: r^6 = (3/2) R^2 r^4 - (9/16) R^4 r^2 + R^6/32 + (at most R^6/32).
The coefficients are then rounded to doubles; the bounds include the difference to P of these very coefficients (grid and slope).

## 4. The sum (`_series`), and its errors
h = r rounded to a multiple of 2^-33: adding 1.5 2^19 gives a number in [2^19, 2^20), where doubles have that spacing. h has 26 bits, so
q = h^2/2 is exact. r^2/2 = q + (r - h)(r + h)/2, |r - h| <= 2^-34.
S = A + r, T = S - q, with their errors by Fast2Sum [D, H]: allowed since A = 0 or |A| >= |r|, and |S| >= q. T + low then is the value but for:
1. table: |k| 2^-97 + 2^-97, and 2u(|k L2| + |t2|) for the sum of the second parts;
2. P against its series: |r|^3 times the bound of 3;
3. evaluation of r r r P: |r|^3 (4u P + 3u (what is inside P) + ...);
4. (r - h)(r + h)/2: 3u 2^-34 |r|;
5. the sums that make low, and low +- E at the end: 5u (|e1| + |e2| + |r - h||r| + |r^3 P| + |k L2| + |t2|), e1, e2 <= u |S|.
Next to 1 each of them has a factor |r|, and |log(1+r)| >= |r|(1 - |r|). Elsewhere the error is compared with the least |log x| of the row, for
k = -2200, -2 ... 2, 2200; between them the quotient is monotone in |k|, both terms being linear in it.
**Largest error relative to T: 2^-66.51. Used: _E = 2^-66.**

## 5. log_base
1/log b = h + l, off by 2^-106 or so. (T + low)(h + l) = T h (exact in two parts [D]) + (low h + T l) + low l (left out).
**Largest relative error 2^-66.11; used: _E.** Any other base: None.

## 6. clog, real part
x >= y > 0 are |a|, |b| in order; m = x 2^-k, n = y 2^-k by frexp and ldexp, exact if n >= 2^-400; smaller n goes the slow way.
m1, n1: rounded to multiples of 2^-26 (as in 4), so m1^2 + n1^2 is exact (a multiple of 2^-52, at most 2).
l = (m - m1)(m + m1) + (n - n1)(n + n1). s + l' = m^2 + n^2 after Fast2Sum, |l'| <= u s.
- 6.1 |x^2 + y^2 - 1| >= 2^-8: log(s + l') + 2k log 2 = _log(s) + l'/s - (l'/s)^2/2 ... Relative error 2^-66.35 (4 and one more sum), used _E;
  and absolutely, from l, l'/s: 2^-76.14, used _E_NORM = 2^-75.
- 6.2 else: x^2 and y^2 with their exact errors, and three 2Sum: x^2 + y^2 - 1 = w + (w1 + e1 + f1) with only these three added with
  rounding, |e1 + f1| <= 2^-104. log = _series(0, w) + v/(1 + w). Relative _E as before; absolutely 2^-154.7, used _E_ONE = 2^-150.
  So points on the unit circle, where log|z| is about 2^-54, are answered here as well.
Half of it, exactly. |z| = 1 can't be with x, y > 0: a sum of two squares of dyadic numbers, not 0, is never 1 (mod 4).

## 7. clog, imaginary part
t = n/m <= 1, j = int(128 t + 0.4375), a = j/128. atan t = atan a + atan z, z = (n - a m)/(m + a n) (4.24.15), |z| <= (9/16)/128.
- j > 0: u = n - a m1 is exact (0.4375 in place of 1/2 gives |n - a m| < n also for j = 1, so no bit is needed above those of n);
  v = -a (m - m1) exact; d = m1 + a n1 exact (a multiple of 2^-33, at most 2); e the rest of m + a n. z is rounded to a multiple of 2^-26:
  z d is exact (19 + 34 bits), u - z d too; l = ((u - z d) + (v - z e))/(d + e) is the rest of the quotient, |l| < 2^-26.
- j = 0: z = RN(n/m) and l from the exact remainder.
- atan(z + l) = z + l + t^3(-1/3 + t^2/5 - t^4/7 + t^6/9), t = RN(z + l); left out: |t|^11/11.
The first quotient needn't be right: an error of some units goes into l. pi/2 - , pi/2 + , pi - this: the first parts are multiples of 2^-50 below 4.
**Largest relative error 2^-66.53; used: _E.**

## 8. What goes the slow way
- a failed test: 1 in 5700 for log and log_base of any x, 1 in 2700 for clog, 1 in 4900 for clog on the unit circle;
- log(1 + r) for tiny r that has few bits below its first ones: r - r^2/2 is then often almost a middle. 9 in 1000 for r = +-2^-1 ... 2^-49;
- clog: smaller part below 2^-400 times the larger, both parts 0, infinities, NaN. A part that is not 0 but below 2^-1022 gives None.
