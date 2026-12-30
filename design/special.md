# Special functions

lib/_special.py is the numerical core of Sagebrush's special functions.
MATLAB's functions (lib/_matlab_special.py) use it, and so will Sagebrush's
scipy.special and Sage. It is plain Python with numpy and math, in double
precision, with no MATLAB types:

- every function works elementwise on scalars or numpy arrays (broadcast),
  and returns a float or complex (an array for array input);
- `PoleError` (a `ValueError`) is raised at a pole; `NotCovered` (both a
  `ValueError` and a `NotImplementedError`, so that Sage mode can tell "not
  available yet" from "invalid") where the function has a value that
  Sagebrush does not compute; and `ValueError` where it has none. It never
  guesses. A NaN argument gives NaN; an infinite one gives the limit a
  docstring states, or a refusal. The MATLAB wrappers turn a pole into
  MATLAB's Inf, and anything else into an error;
- each docstring gives the method's source (a section of the NIST Digital
  Library of Mathematical Functions, DLMF, or a paper), the domain, and the
  largest error found against mpmath, including where the error grows.

## Functions

| Function | Method (DLMF) |
|---|---|
| `loggamma(z)` | principal branch, as in scipy.special.loggamma: Stirling 5.11.1, recurrence 5.5.1, reflection 5.5.3 with a log sin(πz) that is analytic in the upper half plane, the series 5.7.3 near the zeros at 1 and 2 |
| `gamma(z)` | the math library for real x, exp(loggamma) for complex z |
| `psi(z)`, `polygamma(n, z)` | 5.11.2 and 5.15.9 asymptotics, recurrences 5.5.2 and 5.15.5, reflections 5.5.4 and 5.15.6 (cot's derivatives as a polynomial in cot for real z, as a q-series for complex z), the series 5.7.4 about 1 |
| `zeta(s)`, `hurwitz_zeta(s, a)` | Euler-Maclaurin 25.2.9 / 25.11.5, functional equation 25.4.2, Bernoulli polynomials 25.11.14 (exact rationals) at the integers s <= 0 |
| `beta(a, b)`, `betaln(a, b)` | 5.12.1, with Stirling's series' large terms combined analytically for large arguments; for a large negative argument each Gamma of a negative argument reflected (5.5.3), so that B is a beta of positive arguments times sines, with the rounding errors of a + b, 1 - a, 1 - b and 1 - a - b carried exactly (TwoSum) into log B's derivatives and the sine's addition formula |
| `faddeeva(z)`, `erf`, `erfc`, `erfi`, `erfcx` | w(z) by the trapezoidal rule on 7.7.2 with the pole's residue added (Im z < 6), Laplace's continued fraction 7.9.3 beyond; 7.2.3, 7.4.3, the Taylor series 7.6.1; e^(-z^2) with its exponent y^2 - x^2 and phase -2xy exact (Dekker's product) |
| `erfinv(y)`, `erfcinv(q)` | Halley's iteration on erf, and Newton's on log erfc = log erfcx - x^2, which reaches the smallest subnormal q |
| `exp_integral_e1(z)`, `exp_integral_ei(x)` | the series 6.6.1 and 6.6.2, the continued fraction 6.9.1, the asymptotic series 6.12.1 and 6.12.2, a Taylor series about Ei's zero (6.13.1) |
| `lambert_w(z, k)` | every branch, with DLMF 4.13's branches and cuts (4.13.2, 4.13.3: the real values of W_-1 are W_-1(x + 0i), and W_1(x - 0i) gives them too); Halley's iteration from the series in (e z + 1)^(1/2) about the branch point (4.13.9_1, whose coefficients are computed by exact series reversion and summed directly near -1/e) or the asymptotic series (4.13.10, 4.13.11); on a cut the sign of a zero imaginary part picks the side (scipy.special.lambertw agrees except at W_-1(x - 0i) on (-1/e, 0), where it gives the real value); a part far smaller than the other, and branches from 10^14 on, come correctly rounded from the kernel engine/algo-special-lambertw where it is present, as do Sage mode's values of more than 53 bits |
| `polylog(s, z)`, `dilog(z)` | integer orders -20 <= s <= 100: the series 25.12.10, the expansion in log z (25.12.12, and its limit at integers, where two poles cancel into H_(n-1) - log(-log z)), the inversion 25.12.13 (with 25.11.14's Bernoulli polynomials at integers), and for s <= 0 the Eulerian polynomials (26.14.4, 26.14.6) |
| `ellipk(m)`, `ellipe(m)` | m <= 1: K by the AGM (19.8.5); E by the series 19.5.2 (m <= 1/2) and 19.12.2 (in 1 - m), and 19.7.2's imaginary-modulus transformation for m < 0, since 19.8.6's AGM sum cancels |
| `ellipj(u, m)` | finite real u, 0 <= m <= 1: the AGM with phases (22.20), after reducing u by the periods to [0, K/2] (Table 22.4.3's translations by K and 2K, so that cn keeps its relative accuracy next to its zeros; beyond 8K in exact integer fixed point, with K to some 130 bits more than log2(\|u\|/K)); the Maclaurin series 22.10.1-22.10.3 below 1e-3; the ascending Landen transformation (22.7) for m > 0.9 |
| `gammainc(a, x)`, `gammaincc(a, x)`, `gammainc_scaled(a, x, upper)` | the regularized P and Q, real a, x >= 0, in Gautschi's regions (ACM TOMS 5, 1979): the series 8.7.1 for P above a = x + 1/4, below it Q by Legendre's continued fraction 8.9.2 (a forward pass for the number of terms, a backward one for the value) for x > 1.5 and by 8.7.1's series for gamma, with 1 - x^a/Gamma(a+1) by expm1, for x <= 1.5; for a >= 12 near x (\|eta\| <= 0.6) Temme's uniform expansion 8.12.3-8.12.4, its coefficients' Taylor series in eta computed exactly by scripts/gen-gammainc-temme.py (c_k = (c_(k-1)' + gamma_k eta/(lambda - 1))/eta, gamma_k from 1/Gamma*); the prefactor x^a e^-x/Gamma(a+1) in Temme's form, through lambda - 1 - log lambda, for a >= 1; the scaled forms (MATLAB's 'scaledlower', 'scaledupper') of the smaller of P and Q within each method (the series' sum, a times the continued fraction, Temme's expansion with erfcx), so that they survive where P or Q underflows |
| `besselj(nu, x)` | real order and argument: the power series 10.2.2 for x^2 <= max(1, 2(nu+1)) and nu <= 170 (beyond it Miller's recurrence, or 0 where a Stirling bound puts J below the doubles), Hankel's expansion 10.17.3 for x >= max(25, nu^2), the recurrence 10.6.1 upward from Hankel's J_mu and J_(mu+1) for x >= 25 and nu <= 0.95 x (stable below the turning point), and otherwise Miller's backward recurrence (3.6(iii)) normalized by Neumann's expansion of (x/2)^mu (10.23(ii)); negative integer orders by 10.4.1, negative non-integer orders through Y (J_-a = cos(a pi) J_a - sin(a pi) Y_a, from 10.4.3 and 10.4.6), negative x by 10.11.1 (above the cut) |
| `bessely(nu, x)` | real order and argument: Hankel's expansion 10.17.4 for x >= max(25, nu^2), with its omitted-term check; otherwise Y_mu and Y_(mu+1) at a low order mu, by the elementary forms 10.16.1 (half-integer nu), Temme's series (J. Comput. Phys. 21, 1976; \|mu\| <= 1/2, x <= 2; Gamma_1 and Gamma_2 from the Taylor coefficients of 1/Gamma, 5.7.1, generated by scripts/gen-rgamma-coeffs.py), Steed's method (Barnett et al. 1974, Thompson and Barnett 1986: the continued fractions for J'/J and p + iq at the same order mu in [0, 1), normalized by the Wronskian 2/(pi x), Y' = p Y + q J; 2 < x < 25) or Hankel's expansion (x >= 25), then the recurrence 10.6.1 upward in double-double arithmetic with the exponent carried, so that nothing overflows on the way and Y beyond the doubles is -inf; at most 500000 steps, unless a bound (the order past x, \|Y\| growing, times the smallest coefficient still to multiply it) proves the value beyond the doubles first. Negative integer orders by 10.4.1, other negative orders by Y_-a = sin(a pi) J_a + cos(a pi) Y_a (10.4.5), refused where the two terms cancel (5e-15 of their sum of moduli above 1e-12 of max(\|Y\|, sqrt(2/(pi x))) beyond the turning point, of \|Y\| below it); negative x by 10.11.2 (above the cut) |
| `legendre_p(n, x)`, `assoc_legendre_p(n, m, x)`, `legendre_all(n, x, normalization)` | integer degree and order, real x in [-1, 1]: the degree recurrence 14.10.3 with exact coefficients from the diagonal (14.7.8), and next to +-1 (n^2 (1 - |x|)/2 <= 1, n > 1) the terminating hypergeometric series 14.3.1 with 14.9.3 and 14.7.17; the scale kept as an exact power of 2 and the factorial ratios as exact integers |

The phase conventions of the Legendre functions:
- `assoc_legendre_p` and `legendre_all(..., "unnorm")` are the Ferrers functions of DLMF 14.7.8, P_n^m(x) = (-1)^m (1 - x^2)^(m/2) d^m P_n/dx^m. They include the Condon-Shortley phase (-1)^m, as MATLAB's 'unnorm' does.
- `"sch"` (Schmidt seminormalized, (-1)^m sqrt(2 (n-m)!/(n+m)!) P_n^m for m > 0) and `"norm"` (fully normalized, (-1)^m sqrt((n + 1/2)(n-m)!/(n+m)!) P_n^m) multiply by (-1)^m again, so they have no phase, as MATLAB's do.

The trapezoidal rule for w(z) is derived in its comment: summing
π cot(π(t/h - d)) f(t) round the nodes gives the rule plus the residue at
t = z, and the nodes are placed so that Re z is midway between two.

## Accuracy and tests

test/special_mpmath_gen.py writes test/special-mpmath.json (1765 cases,
mpmath at 40 digits). test/special.test.ts checks every case in Sagebrush,
where math.erf, lgamma and gamma are fdlibm's and musl's rather than glibc's.
Its tolerances are a little above the largest errors measured there. Most
functions are within a few units in the last place. The larger errors
follow the functions' own condition numbers or the method's: for complex s,
zeta's and hurwitz_zeta's absolute error grows with |Im s| (about
8 |Im s| eps of max(1, |zeta|), from the rounding of the phases Im s log k),
the error functions' not at all (e^(-z^2) and e^(x^2) are taken with
exact exponents and scaled, so they are within 1e-15 for |z| up to 1e9),
E1's and Ei's with |x|, and the incomplete gamma
functions' with the size of their exponent (about 4e-15 max(1, |log
value|), the rounding of log x^a e^-x / Gamma(a+1)); beta's grows with
|betaln| likewise (7e-15 max(1, |betaln|) for negative arguments).
scripts/special-edge-sweep.py --oracle compares every function's values at
the ends of the doubles with mpmath's.
J_nu(x) is measured against its envelope sqrt(2/(pi x)) where it oscillates
(|x| > nu, an absolute accuracy next to its zeros) and relatively below: within
5e-15 for nu up to 3000. Miller's recurrence and the upward one run in
double-double arithmetic: in doubles their roundings accumulated over the
oscillating steps below the turning point, to 4.4e-14 at nu = 1213
(scipy.special.jv's errors there reach 4.5e-13). The series stops at nu = 170, where
Gamma(nu + 1) leaves the doubles and its prefactor would go through
logarithms (2.8e-13 at the old boundary).
matlab-tests/test_special.m checks the MATLAB functions against GNU Octave,
to 10 digits, on the examples from their documentation pages and more.

## Where Sagebrush differs from SciPy on purpose

Where SciPy's value is wrong and the mathematical one is defined, Sagebrush gives the latter (each such point is left out of scipy-tests and checked against mpmath in test/scipy-special.test.ts or test/scipy-stats.test.ts):

| call | SciPy 1.18.1 | Sagebrush (the exact value) |
|---|---|---|
| `lpmv(-1, 0, 0.0)`, `lpmv(-1, 0, 0.5)` (order below minus the degree) | nan, nan | 1, 1/sqrt(3): DLMF 14.3.1's Ferrers function, correctly rounded |
| `lpmv(-2, 0, 1.0)`, `lpmv(-2, 0, -1.0)` | nan, nan | 0, inf (its limits at the ends) |
| `stats.cauchy.pdf(1e155)` (where x^2 overflows) | 0 | 3.18e-311, the subnormal 1/(pi x^2) |
| `poch(-0.01, 172)` (a product past the largest double on its way to a finite value) | -inf | -1.1719062600725885e307 |
| `poch(-200, -150)`, `poch(-200, 171)` (an integer order: the exact product, correctly rounded) | nan, nan | 0 (6.4e-366 underflows), -inf (-8.9e343 overflows) |
| `jv(80.5, 0.01)`, `jv(80, 0.01)` (large orders at small x: AMOS and Cephes flush to 0 early) | 0, 0 | 9.094633182301687e-306, 1.1557728553336732e-303 |
| `jv(0.5, 22)` (half-integer orders) | 4e-15 relative off | within a few units in the last place |
| `stats.t.entropy(1.1e-308)` (1/df is still finite) | inf | 9.09e307 |
| `poch(1e4, 0.5)`, `poch(9000, -54.3)` (an order that is not an integer) | 1.9e-12, 3e-11 relative off | within a few units in the last place (mpmath) |
| `poch(1e-300, 200.5)`, `poch(-52260240925733.6, -8.39507275642334)` (Gamma overflows on the way; a + m only rounds to a pole) | inf, nan | 5.57e73, 6.14e-114 (mpmath's, of the binary64 arguments) |
| `poch(-3, 1e-20)` (1/Gamma(a) is 0), `poch(-1e13, m)` for infinite m (SciPy's test for a pole ends at 1e13, below it both give 0) | nan | 0 |
| `poch(-10000000000.5, inf)` (its sign is Gamma(a)'s, which SciPy loses from 1e10), `poch(1e-310, inf)` (subnormal a) | inf, nan | -inf, inf |
| `poch(a, nan)` for a = 0, -1, -2, ... | 0 | nan: the value depends on m, `poch(-3, 1)` is -3 |
| `zetac(x)` = zeta(x) - 1 from x = 127 up | 0 | about 2^-x: `zetac(130)` = 7.346839692639297e-40; below x = 1/2 it is zeta(x) less 1, right to 3 units in the last place of max(1, abs(zeta(x))) (SciPy's: 334, found over 3,000 arguments from -265 up), so near its zeros there (-18.0677, ...) not to its own last places |
| `rgamma(171.7)` (Gamma overflows first; 1/Gamma is a subnormal) | 0 | 3.77039886193425e-309, mpmath's 1/Gamma of the binary64 argument, rounded once; past the subnormals, e.g. `rgamma(180.0)`, both 0 |
| `y1(x)` for large x (Cephes's y1) | 1.2e-8 relative off at 3.8e8, -6.5e-151 for 7.9e-151 at 1e300 | within a few units in the last place of mpmath's |
| `betainc` and its inverses near the ends of the unit interval | up to 1.1e-12 off (`betainc(0.5, 0.5, 1 - 1e-9)`) | mpmath's values |
| `stats.f.logpdf(1, 2, 5e-324)` (a degree of freedom below 2^-1021, whose half rounds or is 0) | -inf | -745.1332191019412, mpmath's |
| `stats.f.logpdf(1.001, 1e15, 1e15)`, `stats.f.pdf(0.9999999999999999, 2e35, 2e35)` (near the mean, large degrees of freedom) | -124875092.0, 0 | -124875093.62500018, 1.3276251999365848e-117 (mpmath's, within 4e-15 relative of the log's size) |
| `logsumexp([1000, 1000, 999], b=[1, -1, 1], return_sign=True)` (the largest terms cancel, scipy#26340) | nan, nan | 999, 1: the log of the exact remaining sum |
| `logsumexp([5, 5, 5], b=[1e16, 1, -1e16], return_sign=True)` (a rounded sum of the weights) | 5.545177444479562, 1 | 5, 1 |
| `logsumexp([0, 0], b=[1e308, 1e308])` (the weights' sum overflows) | inf | 709.889355822726 |
| `logsumexp([1000, 2], b=[0, 0], return_sign=True)`, `logsumexp([-900], b=[-1])` | nan, nan and -inf | -inf, 0 and nan |
| `logsumexp(np.empty(0), return_sign=True)` (scipy#27140) | -inf, -1 | -inf, 0: the sign of an empty sum, 0 |
| `softmax(np.array([0, 1], dtype="uint64"))` (the shift wraps in an unsigned dtype, scipy#27139) | nan, 0 | 0.2689414213699951, 0.7310585786300049, as for the same float64 input |
| `log_softmax(np.array([-20000, 20000], dtype="int16"))` (the same in a signed dtype) | -inf, -inf | -40000, 0 |
| `softmax` and `log_softmax` of int8 or uint8 | float16 | float32, more precise: Sagebrush has no float16 |
| `comb(-1, 0, repetition=True)` (scipy#27145), `comb(0, -1, repetition=True)` | nan | 0, as SciPy's own `exact=True` |
| `hyp2f1(6.5, 7.5, -9.8, 0.1)`, `hyp2f1(1.05, 0.15, 2.2, 0.9999)` (cancelling series; c - a - b next to an integer) | 2.5277513394262727, inf | 2.527745006865793, 1.1550868138769306: mpmath's, as everywhere within a few conditioned ulps (src/runtime/hyp2f1.ts, notes/hyp2f1-design.md) |
| `hyp2f1(0.5, 0.5, 1, 0.5-0.8j)` (complex x near the unit circle) | 1.05226728-0.26306682j | 0.998745712-0.256278617j: mpmath's, as at every complex x within an ulp of each part (engine/algo-hypergeo-hyp2f1) |
| `hyp2f1(1, 1, 1, 1.5+0j)`, `hyp2f1(1, 2, 3, -inf+0j)`, `hyp2f1(-1, 2, 0, 0j)`: a rational function, a limit, an empty sum | nan | -2, 0, 1 |
| `hyp2f1(-2, -1, -2, 1)`, `hyp2f1(1, -5, -5, -1)`: a polynomial or a truncated series that is exactly 0 | nan, nan | 0, 0 |
| `hyp2f1(3, -3, 0.5, 1)`, `hyp2f1(3, -3, -1.5, 1)`: polynomials, b = -a | inf, nan | -1, -105 |
| `hyp2f1(-5, -inf, -2.75, x)`: Cephes's recurrence in the degree on infinite terms | an infinity | nan |
| `hyp2f1(3, -3, -1.5, +-inf)`: b = -a, of any degree from 3 on | nan or either infinity | the limit: -inf, +inf |

The rows for `logsumexp`, `softmax`, `log_softmax` and `comb` are checked in test/python-upstream-issues.test.ts.

`logsumexp` with weights keeps SciPy's arithmetic where the sum's condition number (the sum of the terms' sizes over the
size of their sum) is at most 1024, or 64 times the number of terms if that is more. Elsewhere it adds the weights of
equal exponents exactly, drops the groups that cancel and, if what is left is still ill-conditioned, evaluates it in
big-integer arithmetic with increasing precision. That ends, since exponentials of distinct numbers are linearly
independent (Lindemann-Weierstrass), so the sign is always the exact sum's.

`hyp2f1`'s other values at NaN, infinite and singular arguments are SciPy's, also where another choice would be
as good (a quadratic at x = inf has the sign of its first-order term; c = a = -n with |x| < 1 is (1-x)^-b, but
c = b = -n is the series cut at x^n).

`poch` of an integer order is the exact product of the double argument's factors, correctly rounded, where it
is at most 2^22 bits (`_POCH_EXACT_BITS`); past that Cephes's algorithm as SciPy's, its product kept scaled. Any other order never takes a
difference of two log Gammas: Stirling's series with its large terms combined, or the quotient of the Gamma functions
(`_special.poch_frac`). Its largest error found against mpmath, over 60,000 arguments
of every size and sign, is 2.3e-14 relative; most are within a few units in the last place.

## Not yet

- The incomplete beta functions, the unregularized and log-scale incomplete
  gamma functions, and the incomplete gamma functions of negative or
  complex arguments (NotCovered).
- Incomplete elliptic integrals, Carlson's integrals, complex arguments
  of the elliptic functions, and Legendre functions of non-integer degree
  or order or of the second kind.
- Bessel functions other than J (Y, I, K, the Hankel functions) and Airy
  functions; J of complex argument, of negative non-integer order (it needs
  Y), and orders and arguments that would need a backward recurrence longer
  than 500000 steps (NotCovered).
- polylog of non-integer order, and of orders below -20 or above 100.
- Complex beta, complex erfinv, hurwitz_zeta for complex a (the summation
  cancels catastrophically, and DLMF 25.11.5 is stated for real a) or
  non-integer Re s <= -1, polygamma for n > 100, |Im s| > 1e5 for zeta:
  NotCovered.
