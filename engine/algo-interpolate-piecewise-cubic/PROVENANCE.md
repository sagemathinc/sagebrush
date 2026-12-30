# Sources

Papers and books read for this pack:
- F. N. Fritsch, R. E. Carlson, *Monotone piecewise cubic interpolation*, SIAM J. Numer. Anal. 17 (1980) 238-246: section 3 (conditions (3), Lemmas 1 and 2, the monotonicity region). The square [0,3]^2 is proved
  directly in SPEC.md, not quoted.
- H. Akima, *A new method of interpolation and smooth curve fitting based on local procedures*, J. ACM 17 (1970) 589-602: section 2.1 (the slope, and the convention (m2+m3)/2 when it is undefined), 2.2 (the cubic), 2.3 (the two added points, (7)-(9)).
- C. Moler, *Numerical Computing with MATLAB*, chapter 3 (the author's PDF): 3.4 (the weighted harmonic mean), 3.5 (the spline's equations, not-a-knot), 3.6 (the end-slope rule of `pchiptx`).
- C. Ionita, *Makima piecewise cubic interpolation*, Cleve's Corner blog, MathWorks, 29 April 2019: makima's weights, its rule for 0/0.
- R. G. Keys, *Cubic convolution interpolation for digital image processing*, IEEE Trans. ASSP 29 (1981) 1153-1160: (15), (19), (20), (25).
- F. Aràndiga, A. Baeza, D. F. Yáñez, *Monotone cubic spline interpolation for functions with a strong gradient*, arXiv 2102.11564: (39), Brodlie's formula, attributed there to Fritsch and Butland.
- T. Ogita, S. M. Rump, S. Oishi, *Accurate sum and dot product*, SIAM J. Sci. Comput. 26 (2005): Algorithms 1.1 (FastTwoSum) and 3.1 (TwoSum), section 1 (the compensated sums of Kahan, Babuska, Neumaier).
- P. Langlois, N. Louvet, *Faithful polynomial evaluation with compensated Horner algorithm*, arXiv cs/0610122: Algorithm 1 and the text after it.
- D. Goldberg, *What every computer scientist should know about floating-point arithmetic*, ACM Computing Surveys 23 (1991), in Oracle's reprint (docs.oracle.com, 806-3568): "Cancellation", (4) and (5), and which of the two to use for each root of a quadratic.

**Not obtained:** F. N. Fritsch, J. Butland, *A method for constructing local monotone piecewise cubic interpolants*, SIAM J. Sci. Stat. Comput. 5 (1984) 300-304. Its formula is taken from Moler 3.4, arXiv 2102.11564 (39) and SLATEC, which agree.

Source code:
- SLATEC `DPCHIM`, `DPCHST` (F. N. Fritsch, LLNL; netlib; the SLATEC Guide, netlib.org/slatec/guide, section 4, says "The Library is in the public domain"; LICENSE-SLATEC.txt).
  `pchip_end`, `brodlie` and `same` in `src/slopes.rs` are **adapted from DPCHIM and DPCHST, SLATEC 4.1**: the end rule has its three steps in the same order (three-point formula, sign test, limit of 3 secants when the signs differ),
  the interior slope its weighted harmonic mean with the slopes divided by each other, `same` is DPCHST's test. Ours are written over a number type, with other weights in front of the same formula and NaN tests. The formulas are also in Moler 3.4 and 3.6.
- SciPy 1.18.1 `interpolate/_cubic.py` (BSD-3-Clause): read, not adapted. Taken from it: what its classes accept and refuse, and the number 1e-9 of its cutoff, which SPEC.md discusses. Our Akima rule follows Akima's paper; the spline's rows are Moler's (3.5), the
  elimination is derived in SPEC.md, proof 6 (SciPy calls a banded solver).

Arithmetic with pairs of doubles, `src/dd.rs`, a file shared by several packs, copied unchanged:

`dd.rs` (sha256 5e4d09cb24f2b1413cad7e137ac49283cdad7803c09d1256157fece5e9a38b18) is written from the papers: error-free transformations from Ogita, Rump, Oishi, "Accurate sum and dot product", 2005, doi 10.1137/030601818 (Algorithms 1.1, 3.1, 3.2, 3.3, 3.5); addition, multiplication and division from Joldes, Muller, Popescu,
"Tight and rigorous error bounds for basic building blocks of double-word arithmetic", 2017, doi 10.1145/3121432 (Algorithms 4, 6, 7, 10, 15, 18), with bounds as proved there and in Muller, Rideau, "Formalization of double-word arithmetic, and comments on [that paper]", 2022, doi 10.1145/3484514;
square root from Lefevre, Louvet, Muller, Picot, Rideau, "Accurate calculation of Euclidean norms using double-word arithmetic", 2023, doi 10.1145/3568672 (Algorithm 8).
Added by us, with derivations: scaling near the ends of the range, the division and square root without a fused multiply-add, and an integer square root for builds without `std`. No library source was read. Joldes, Muller and Popescu note that the QD library also has the algorithms numbered 4, 6 and 10 in their paper.

Earlier versions of this pack had their own sum, product and quotient of pairs (`Dd`), written from memory before any paper on it was read; that it was remembered from the QD library couldn't be excluded. It has been removed. `dd.rs` was not made from it.

Documentation: MathWorks' public pages for `interp1`, `pchip`, `makima`, `griddedInterpolant` (R2026b); the MATLAB Answers threads 1905746 and 2037906 for the errors on non-finite and repeated sample points.
The numeric examples in `tests/edge.rs` are our own data, their values by exact fractions from SPEC.md's definitions; none is from those pages.
The numbers in `tests/numbers/mod.rs` are computed by `check/fixed_numbers.py` in exact rational arithmetic from the definitions in SPEC.md.

Black boxes: SciPy 1.18.1 and NumPy 2.5.1 (`tools/compare_scipy.py`). No MATLAB was available.

The four-point forms, the end polynomials, the exact remainder by a period and the numbers with a separate exponent are derived in SPEC.md and written here. The form of d_3 for four points was suggested by a review, the extension of a spline from the longer of its two end
pieces by a review of itp.gridded-nd.

Constants: 1e-9 (`AKIMA_TIE`) is a choice, the size of SciPy's cutoff applied locally; 4 and 2^40 (spline ratios), 2^-200 and 2^200 (where the separate exponent starts), 2^-96 (what counts as cancelled in an end polynomial) and 58 points (how deep the spline's end is solved again) are choices too, with reasons in SPEC.md. There are no tables.

## Loops and formulas, one by one
"Written here" means: derived in SPEC.md or in the line itself, with no program or listing as a model. There is no cyclic solver (no periodic spline), no divided-difference table and no polynomial interpolation loop in this pack.

| where | what | source |
|---|---|---|
| `slopes.rs` `column`, Pchip; `brodlie`, `same` | interior slopes | SLATEC 4.1 DPCHIM and DPCHST, adapted (LICENSE-SLATEC.txt); the formula also in arXiv 2102.11564 (39) |
| `pchip_end` | end slopes | SLATEC 4.1 DPCHIM, the three-point formula with its two tests, adapted |
| `column`, Akima; `weighted` | the window of four slopes, the weights | Akima 1970, 2.1 (slope), 2.3 (7)-(9) (added points); makima's weights and 0/0: Ionita 2019. The tie rule: SPEC.md, proof 3. From the heavier side: written here |
| `column`, Convolution | central differences, end slopes | Keys 1981, (15), (19), (20), (25), written as slopes |
| `column`, Spline with 3 points | the parabola's slopes | Derived here. p' is a straight line, so its mean over a piece is the mean of its ends: d_0 + d_1 = 2 m_0, d_1 + d_2 = 2 m_1; and its slope is the same in both pieces: (d_1 - d_0)/h_0 = (d_2 - d_1)/h_1. Put d_0 = 2 m_0 - d_1 and d_2 = 2 m_1 - d_1 into the third: (d_1 - m_0)/h_0 = (m_1 - d_1)/h_1. With a = h_0/(h_0+h_1), b = h_1/(h_0+h_1): d_1 = b m_0 + a m_1, d_0 = m_0 + a (m_0 - m_1), d_2 = m_1 + b (m_1 - m_0) |
| `cubic` | spline slopes for 4 points | Newton's form, SPEC.md, proof 8 |
| `eliminate`, `spline` | tridiagonal system with not-a-knot ends | the rows: Moler 3.5. The elimination: Gauss without exchanges on them, carried in r_i = 1 - superdiagonal/pivot, and the end rows in forms that don't cancel: SPEC.md, proof 6. The substitution forward and back is what every such elimination has; no routine was copied (Moler's `splinetx`, printed in 3.6, calls a solver from his chapter 2, which was not read) |
| `end_cubic`, `tail` | end polynomials in double-double | written here: SPEC.md, "Beyond the ends" |
| `equally_spaced`, `find`, `columns` | equal steps, choice of the arithmetic | written here: SPEC.md, "Interface", "Range" |
| `dd.rs` `Dw`, `two_sum`, `fast_two_sum` | sums, products and quotients of pairs | the paragraph on `dd.rs` above |
| `num.rs` `over` | a quotient close to a double | derived below the table, "Secants" |
| `num.rs` `split`, `ldexp`, `Wide` | numbers m 2^e with a separate exponent | Derived here from the binary64 format (IEEE 754): bits 52 to 62 hold e + 1023, and 0 there means zero or subnormal. `split` first multiplies a subnormal by 2^60, which is exact, and then by 2^-e, exact too. `ldexp` rounds once: if the result is subnormal, m 2^-1022 is still normal and exact, and only the last product rounds. `Wide` holds (m, e), 1 <= \|m\| < 2: products and quotients add and subtract exponents; a sum brings the smaller term to the larger one's exponent, and drops it if they differ by more than 300, where it is below 2^-299 of the sum's larger term and a pair has about 106 bits |
| `pp.rs` `with_slopes` | a cubic from values and slopes | Akima 1970, 2.2 (Moler 3.3 has the same cubic) |
| `horner`, `horner_err`, `wide` | values, a bound of their error | Horner's rule: Langlois, Louvet, *Faithful polynomial evaluation with compensated Horner algorithm*, arXiv cs/0610122, Algorithm 1. The error bound is derived below the table; standard reference: Higham, *Accuracy and Stability of Numerical Algorithms*, chapter 5 (not opened). `wide` is the same rule with a separate exponent and the derivative's factors |
| `derived`, `coefs`, `from_coefs`, `Lost`, `antiderivative` | coefficients times powers of two and integers | the power rule; the lost digits: SPEC.md, "Bad data" |
| `Sum` | compensated sum | Neumaier's, as described in Ogita, Rump, Oishi, section 1: their Algorithm 1.1 (`dd.rs`, `fast_two_sum`) with the larger number first, the errors added up apart |
| `part`, `part_wide` | the integral of a polynomial from a to a + len | Derived here. Dividing p(s) = c_0 s^d + .. + c_d by (s - a): b_0 = c_0, b_i = c_i + a b_{i-1} gives the quotient's coefficients b_0 .. b_{d-1} and the remainder b_d = p(a). Doing the same to the quotient, again and again, leaves the remainders t_0 .. t_d, the coefficients of p in powers of s - a (Horner's scheme). So the integral is the sum of t_k len^(k+1)/(k+1), summed by Horner's rule. No difference of two values of an antiderivative is formed, so nothing cancels for a short len |
| `Total`, `inside`, `periods`, `phase`, `place`, `wrap` | integrals over pieces and periods, remainders | written here: SPEC.md, "Integrals", "Periodic", with TwoSum |
| `roots.rs` `critical` | the quadratic's roots | Goldberg 1991, (4) and (5) |
| `bisect` | the double next to a sign change | Derived here. The bits of a double, read as an integer, grow with a positive number and fall with a negative one; turning the negative ones round (`key`) gives integers in the order of the doubles, neighbours differing by 1. The interval of keys always has the sign sa at its lower end and not at its upper end, and is halved until the keys are neighbours, at most 64 times; of the two doubles the one with the smaller \|p\| is returned |
| `strictly`, `beyond`, `roots`, `faint` | monotone parts, windows outside, one root at a knot | written here: SPEC.md, "Method", roots |
| `turned` | a piece in powers of the distance from its other end | as `part`: the remainders of repeated division |
| `lib.rs` `locate` | the piece of a query | Derived here. The wanted index is always in lo .. lo+size-1. With half = size/2 (rounded down): if x[lo+half] <= q it is at least lo+half, so lo moves there; otherwise it is below lo+half. Either way the size-half places from the new lo contain it, since size-half >= half. It ends at size 1, after ceil(log2(n-1)) steps. The hint and its successor are tried first, so queries in order cost O(1). The name is also that of a routine in Numerical Recipes; the code isn't taken from it |
| `interp.rs` `upper`, `step_at`, `line` | half-way test, steps, straight line | TwoSum with SPEC.md, proof 7; the line's equation |

**The bound in `horner_err`.** u = 2^-53, p(s) = a_0 s^n + .. + a_n, P = |a_0| |s|^n + .. + |a_n|, no over- or underflow.
1. The code computes r_0 = a_0 (exactly) and r_i = (r_{i-1} s (1+d_i) + a_i)(1+e_i), with |d_i|, |e_i| <= u, for i = 1..n.
2. So a_0 picks up 2n factors, and a_i with i >= 1 picks up 2(n-i)+1, which is less than 2n. A product of k <= 2n such factors is 1 + theta_k with |theta_k| <= gamma_k = k u/(1 - k u), and gamma_k grows with k.
3. Hence |r_n - p(s)| <= gamma_{2n} P.
4. The last coefficient may itself be the rounded result of one subtraction (`level` in `roots.rs`: a_n - v). That adds at most u |a_n| <= u P. Together: (gamma_{2n} + u) P.
5. The code returns (2(n+1) + 2) x 2u x P', which is (4n+8) u P'. P' is P computed by the same rule from |a_i| and |s|. All its terms are >= 0, so P' >= (1-u)^(2n) P >= (1 - 2n u) P. The last product rounds once more; the factor (4n+8) u is exact.
6. So the returned number is at least (4n+8) u (1 - (2n+1) u) P. The degree is at most 16, so this is more than (4n+7) u P, while (gamma_{2n} + u) P is less than (2n+2) u P. The bound holds, with a factor of about 2 to spare: the constant is a round one, not the smallest.

With underflow each product can add up to 2^-1075, which the bound doesn't contain.

**Secants.** `Num::over` for pairs, in `num.rs`, is a step of our own on top of `dd.rs`. Let n/o be wanted, o = h + l with |l| <= u |h|, and q the leading double of the quotient that `dd.rs` gives. Then n/o = q + (n - o q)/o exactly, and this is what is computed, with the product, the difference, the quotient and the last sum by `dd.rs`.
1. h q is a pair without error; l q is rounded, by at most u |l q|, and so is its sum with the low part of h q, by about as much. If l = 0 the product is exact.
2. n - o q is at most about 2u |n|, so the relative errors of the difference (3 u^2), of the quotient (9.8 u^2) and of the last sum count on something 2^-52 times smaller than n/o.
3. So the result is off by about u |n/o - q|, plus about 2u |l/h| |n/o|. If n/o is a double and l = 0, or the rounding in 1. doesn't occur, it is exact. In every case it stays within a few u^2 |n/o|, the size of the plain quotient's bound.

If q is infinite it is returned as it is.

These are estimates to first order in u. Checked by `secants_of_nice_data` in `tests/`, and `long_ends` in `check/`.

**Checked for text from books and libraries that aren't free** (Numerical Recipes, FITPACK, IMSL, NAG), in round 4: every loop above was read again for that. None of these books or libraries was opened for this pack. The arithmetic with pairs was written from memory, and has been replaced (above, `dd.rs`). One other line had no source here and had the form, and the variable name, in which Numerical Recipes prints it: the two roots of a quadratic in `critical`
(q = -(b + sign(b) sqrt(..)), then q/a and e/q). It was written from memory, so it was written again from Goldberg's (4) and (5); the results are the same doubles.
