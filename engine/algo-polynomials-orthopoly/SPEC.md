# spf.orthopoly: classical orthogonal polynomials, evaluation and objects

## The calls it serves
| Call | Here |
|---|---|
| SciPy `eval_legendre, eval_chebyt/u/c/s, eval_laguerre(n, x)`, `eval_sh_legendre/chebyt/chebyu(n, x)` | `eval(&Family, n, x)`; `n` any double |
| SciPy `eval_jacobi(n, a, b, x)`, `eval_sh_jacobi(n, p, q, x)`, `eval_gegenbauer(n, a, x)`, `eval_genlaguerre(n, a, x)` | the same, parameters in `Family` |
| SciPy `eval_hermite, eval_hermitenorm(n, x)` | the same; `n` an integer >= 0 |
| the same with complex `x` (the `dD->D` loops) | `eval_complex(&Family, n, (re, im))`, `n` an integer |
| SciPy `legendre(n, monic)`, `jacobi(...)`, ... (`orthopoly1d`) | `Poly::new(family, n, monic)`: `eval`, `coeffs`, `leading`, `norm`, `normcoef`, `weight`; `Family::limits`; `derivative(k)` |
| MATLAB `legendreP, chebyshevT, chebyshevU, jacobiP, gegenbauerC, hermiteH, laguerreL(n, x)`, `laguerreL(n, a, x)`, numeric arguments | `eval` (MATLAB documents integers `n >= 0`, and any real `n` for `laguerreL`) |
| R | base R has none of these |

An array call builds one `Evaluator::of_degree(&family, n)` for each different `(n, parameters)` and calls its `eval` per point: the recurrence's
coefficients and the gamma functions are then computed once, which saves most of the time of a call. `Evaluator::new(&family, n, k)` is the k-th derivative.
Broadcasting, float32 loops (compute in double, round once) and dtypes are the shell's.
What the engine had: `eval_legendre, eval_chebyt, eval_jacobi, eval_laguerre, eval_hermite` for whole degrees in Python (lib/scipy/special.py), up to a work limit. Short calls, for which
loading the module would take longer, and calls without the module are exact in Python's integers and rounded once: one value and many give the same double.

## Definitions (DLMF 18.3, 18.5, 18.7, 15.9, 13.6)
`C(r, n) = Gamma(r+1)/(Gamma(n+1) Gamma(r-n+1))`, `F` = 2F1, `z = (1-x)/2`.

| Family | Definition, for every real degree n | For |
|---|---|---|
| `Jacobi{a,b}` | `C(n+a, n) F(-n, n+a+b+1; a+1; z)` | |
| `Legendre` | `Jacobi{0,0}` | |
| `Gegenbauer{l}` | `Gamma(n+2l)/(Gamma(n+1)Gamma(2l)) F(-n, n+2l; l+1/2; z)` | |
| `ChebyshevT`, `ChebyshevU` | `cos(n t)`, `sin((n+1)t)/sin t`, `x = cos t` (`cosh`, `sinh` for `x > 1`) | |
| `ChebyshevC`, `ChebyshevS` | `2 T_n(x/2)`, `U_n(x/2)` | |
| `Laguerre`, `GenLaguerre{a}` | `C(n+a, n) 1F1(-n; a+1; x)` | |
| `Hermite`, `HermiteNorm` | `H_n` (weight `exp(-x^2)`), `He_n` (weight `exp(-x^2/2)`) | n integer >= 0 |
| `ShLegendre, ShChebyshevT, ShChebyshevU` | the family at `2x-1` | |
| `ShJacobi{p,q}` | `Jacobi{p-q, q-1}` at `2x-1`, divided by `C(2n+p-1, n)` | |

- For an integer `n >= 0` each is a polynomial in `x` and in its parameters, and is evaluated as that polynomial for all real parameters,
  so also where the formula above has a pole over a pole (`a = -1`, `l = -1/2`, ...).
- Any other degree, where the formula has a pole over a pole: the limit, first in the parameter `a` or `l` (Jacobi and Laguerre at `a = -M`, Gegenbauer at `l = 1/2 - M`,
  `M = 1, 2, ...`), then in the degree. So with `z = (1-x)/2`
  `P_n^(-M,b) = (-1)^M (n+b-M+1)_M/M! z^M F(M-n, n+b+1; M+1; z)`, `L_n^(-M) = (-1)^M x^M/M! 1F1(M-n; M+1; x)` and
  `C_n^(1/2-M) = (-1)^M sqrt(pi) 4^M/(Gamma(1/2-M) M!) z^M F(M-n, n+1-M; M+1; z)`. `sh_jacobi` with `2n+p = 0, -1, ...`: the limit in the degree.
- A negative integer degree -n is a case of this. `P_-n = P_(n-1)`, `T_-n = T_n`, `U_-n = -U_(n-2)`. The other families, by their parameter:
  - `a = -1, -2, ...` (Jacobi, Laguerre), `l = -1/2, -3/2, ...`: the formulas just given, usually not 0;
  - an integer `0 <= a < n`: `L_-n^a(x) = (-1)^a e^x L_(n-1-a)^a(-x)`, `P_-n^(a,b)(x) = (-1)^a ((1+x)/2)^-b P_(n-1-a)^(a,-b)(x)`;
    `2l = 1, 2, ..., n`: `C_-n^l = (-1)^(2l-1) C_(n-2l)^l`;
  - all other `a` and `l`: 0. The shifted Jacobi functions, whose constant differs: 0, finite or `Undefined`, by the count of the poles.
- At `x = -1` the degree and the parameters are fixed first and `x` goes to -1 from the right: `jacobi(0.7, 0.2)` of degree -3 is 0 there,
  though at degree -2.999999999 it is infinite.
- The k-th derivative, integer degree, by DLMF 18.9.15-18.9.27 (a constant times a polynomial of degree n-k).

## Outputs and errors
`eval` returns `Ok(value)`; overflow gives the infinity of the right sign, underflow the rounded subnormal or 0. Errors, which a ufunc turns into NaN:
- `Degree`: a negative or non-integer degree for Hermite, and for every family at complex `x` (there also a degree above 2^53).
- `Undefined`: the function has a pole in its parameters there, also as a limit (`Gamma(n+a+1)` infinite, `C(2n+p-1, n) = 0`).
- `ComplexValue`: at `x < -1`, where the function is complex: a non-integer degree, or a negative one that leaves a power that isn't whole or a logarithm.
- `NotCovered(why)`: outside the bounds below, or stopped (`stopped()` tells which). Never a guess.
- NaN in any argument, or an infinite degree or parameter: `Ok(NaN)`; only a negative or non-integer degree at complex `x`, and the degree -infinity of Hermite, are `Degree` whatever the rest is. A shell that has no status returns NaN for every error. At `x = +-inf` every function gives its limit, 0 or a constant or an infinity, or
  `ComplexValue` at -inf where it is complex for `x < -1`; `NotCovered("a limit at infinity")` where the leading constants vanish or a logarithm decides.
- `Poly` needs the parameters of an orthogonal family (`a, b > -1`, `l > -1/2`, `q > 0`, `p-q > -1`), else `Parameter`. `weight` is NaN outside the interval.
  `leading` is the coefficient of `x^n` in the usual normalisation, also for a monic `Poly` (whose own is 1).

## Method and accuracy
Integer degree, any family:
1. The three-term recurrence (DLMF 18.9.1-2) in double-double arithmetic (106 bits) with a power-of-two scale, so nothing overflows on the way.
   Chebyshev: doubling formulas, `log2 n` steps. The result is accepted if an error estimate `16 (n+2)^2 2^-104 E`, `E` the largest
   sum of the absolute terms met in the recurrence, is below `2^-62 |value|`. A second term counts what isn't rounding: products below the range
   of doubles, and a real argument below `2^-900`, taken as 0. The constant factor (gamma functions, or products) comes from ball arithmetic with at least 110 correct bits. For complex `x` an imaginary part `y` below `2^-400` is carried scaled, as `y p'(x)`.
2. Otherwise (next to a zero, parameters outside the orthogonal range, extreme arguments) the recurrence, or for Jacobi the nested form of
   `sum C(n,i) (n+a+b+1)_i (a+i+1)_(n-i) (-z)^i / n!`, in ball arithmetic. These are division-free up to one final division, so they
   hold for all parameters. The precision is doubled until both ends of the ball round to the same double, or the ball's relative radius is below `2^-120`.

Real degree: the hypergeometric series for `|z| <= 1/2`, then Taylor steps of the hypergeometric equation towards `z = 1` (own derivation, src/hyp.rs `inside`), each halving the
distance (so an integer `b` is no special case); for `x > 2` Pfaff's transformation first. For `n > 6`, `a >= -1/2`, `b <= 4`: only the degrees `r` and `r+1`,
`r = n - floor(n)`, that way, and then the recurrence in the degree. First in double-double arithmetic with an error bound carried along; if that
isn't below `2^-62 |value|`, in ball arithmetic with proved bounds for every truncated tail (src/hyp.rs) and the stopping rule above.
Chebyshev's second way is `cos(n acos x)` and its relatives in ball arithmetic. Laguerre: the 1F1 series, after Kummer's transformation for `x < 0`.

| Way | Largest error claimed | Status |
|---|---|---|
| any value found in ball arithmetic; `coeffs`, `norm`, `normcoef`, `leading`, `weight` | 0.5 ulp + 2^-60 ulp | proved, given the ball crate and the formulas |
| double-double, accepted | 0.51 ulp | the error estimates are NOT proved: they rest on how recurrences amplify errors. Measured: the true error was at most 0.047 of the estimate |
| integer 20000 < n <= 2^23, real `x`, where the estimate isn't met (next to a zero; from about n = 5 10^5 on, anywhere) | absolute error `2^-60 E`; next to a zero thousands of ulps | as the previous line |
| real and imaginary parts, complex `x` | as above, for each part by itself | |

Tested: integer degrees to 1500 at 10,000 points a family and to 10^6 at a few; other degrees -30 to 400, and to 2000 at a few; parameters mostly -10 to 100, some of
size 10^-323 to 10^300; |x| from 0 to 10^300, and next to -1, 0, 1 and zeros. What lies outside has the same methods and no measurement .

So nothing is lost next to a zero: the error is relative to the value itself (but for the third line of the table). Results use only `+ - * /`, `sqrt` of doubles and integers, so
they are the same on every machine.

## Cost and limits
There is no limit on the work: a call runs until it has its value or is stopped. Usual calls take microseconds (whole degrees) to some milliseconds (other degrees).
- Whole degree: `n` steps in double-double arithmetic, Chebyshev `log2 n`. Where ball arithmetic must decide, `n` steps of numbers of up to about `n` bits: seconds at n = 20000. From 2^23
  on, not Chebyshev, real `x` has that way alone too (hours).
- Any other degree: the number of terms grows with the degree, the parameters and `|x|`, and so does the precision. Measured on one core: Legendre 2500.5 in milliseconds, `jacobi(0.25, 0.5)` of
  degree 20000.5 in 13 s. There is no asymptotic series, so Laguerre functions at large `|x|` take about `|x|` terms.
- `coeffs`: about `n^2` operations on numbers of `n` bits.

Bounds of the arithmetic, beyond which the answer is `NotCovered`:
- degrees above 2^53 in size (neighbouring doubles are more than 1 apart); a degree that isn't whole is always below;
- precision: ball arithmetic doubles it up to `precision_max(n) = max(2^21, 8(n+128))` bits for polynomials and `real_precision_max(n, a, b)`, 2^16 to 2^24 bits, for other degrees. A value that
  is still undecided there is an exact zero that the formulas don't show, or a pole next to the parameters;
- a series of more than 2^53 terms, or more than 2^31 Taylor steps towards -1;
- `weight`, `norm`, `normcoef`: exponents beyond the ball crate's exponential (2^39; powers 2^29).

Derivatives: any order; of an order above the degree: 0, also where the polynomial itself is `Undefined`.

Stop: `with_stop(ask, f)` runs `f` and gives `None` if `ask` said yes. Every loop asks at least about every 10 ms (`src/poll.rs`), and leaves in an orderly way, without unwinding, as wasm needs.
`sagebrush_interrupt::check()` is asked there too. Measured in the wasm module: KeyboardInterrupt within 25 ms in eight long calls of all kinds.

## The kernels (engine/algos-polynomials/src/orthopoly.rs)
- `orthopoly`: values for broadcast columns. Points are taken 65536 at a time, sorted by degree and parameters, so that equal ones share an `Evaluator`.
- `orthopoly-data`: the coefficients and `normcoef`.
- Memory: `need` counts at most 20 numbers of the largest precision and 16 of them inside pi, exp, log or a quotient; three tables of recurrence coefficients (48 bytes a step, up to
  65536 steps); and 2 MB of constants. Checked by random calls under a set bound: none was refused after it had started.
- SciPy's own conventions that the pack doesn't have are the kernel's: degree 0 (and Legendre's -1, and `x = 1`) with a NaN, 0 for whole negative degrees of Laguerre and Gegenbauer given as
  integers, and the sign of zero of an odd polynomial at -0.

## Differences from SciPy 1.18.1 (each seen by running it)
| Where | SciPy | Here, and why |
|---|---|---|
| next to a zero, or `n` large | loses all digits next to a zero; 30 ulp typical at n = 1000, thousands for Laguerre, Gegenbauer | full accuracy |
| `x < -1`, non-integer `n` | `inf` | `ComplexValue` (NaN): the function is complex there, never infinite |
| `eval_legendre(2.5, -1)` | `+inf` | `-inf`: `P_v(x)` behaves as `sin(v pi)/pi log((1+x)/2)`. The sign is right for all families |
| non-integer Jacobi, Gegenbauer degrees with `b > 0` at -1 | either sign | the sign of the limit from the right |
| `eval_gegenbauer(2.5, -0.5, x)` and other `l = -1/2, -3/2, ...` | NaN | the finite limit in `l` |
| polynomials at `x = +-inf` | NaN mostly | the limit |
| large `x`, overflow in intermediate terms | NaN or infinity, also where the value is finite | the value, or the infinity of its sign |
| `eval_gegenbauer(0, 0, x)` | 0 | 1: `C_0 = 1` for every parameter. `C_n^0 = 0` for n > 0, as SciPy |
| `eval_jacobi`, `eval_gegenbauer`, `eval_genlaguerre` with a parameter `<= -1` (`<= -1/2`) | NaN mostly, from 0/0 or a refusal | the polynomial, as MATLAB's examples need (`jacobiP(2, 0.5, -3, 6)`) |
| `eval_jacobi(-3, 0, 0, x)` | NaN, but `eval_legendre(-3, x)` = `P_2(x)` | `P_2(x)`: one convention, the limit in the degree |
| `eval_gegenbauer`, `eval_laguerre`, `eval_genlaguerre`, negative integer degree | 0; as a double (-3.0) 0 or NaN | that limit, as MATLAB documents for `laguerreL`. The kernel gives SciPy's 0 for integers, the limit for doubles |
| `eval_chebyt(-3.0, -1)`, `eval_chebyt(-4.0, -1.0000001)`, `eval_chebyu(-1.0, x)` for `x <= -1`: degrees as doubles | `inf`, 91797.6, NaN | -1, 1.0000016, 0: `T_-n = T_n`, `U_-1 = 0` |
| `eval_sh_jacobi(0, 0, 0.5, x)` | NaN | 1, the polynomial |
| `eval_sh_jacobi`, negative integer degree, and some others (-3.5, `p = q = 1`) | NaN | the limit in the degree: 0, finite, or `Undefined` (NaN) |
| a pole in the parameters, `eval_gegenbauer(0.5, -0.25, x)` | `-inf` | `Undefined` (NaN): the sign depends on the side |
| `eval_legendre(0, nan)`, `eval_jacobi(0, a, b, nan)` | 1 | NaN (the kernel gives SciPy's 1) |
| odd polynomials at `x = +-0` | `+0` or `-0`, by family | `+0` (the kernel puts SciPy's sign for whole degrees given as integers) |
| `jacobi(n, ...)`, ... `.coeffs` | from the computed roots: `hermite(20)` has 0.057 where the coefficient is 0, `legendre(50)` 10^7, `legendre(100)` NaN | each coefficient correctly rounded, zeros exact |
| `normcoef`, n = 0: `jacobi, gegenbauer, chebyu, sh_jacobi, sh_chebyt, sh_chebyu` | 1 whatever the weight | the square root of the integral, as SciPy itself has it for its other families |
| `normcoef` of `chebyc(0)`, monic too | twice the square root of the integral | the square root of the integral |
| `gegenbauer(n, alpha).normcoef`, `-1/2 < alpha < 0`, n >= 1 | negative (`alpha = -0.3`, n = 1: -1.2696) | positive (1.2696): a square root |
| `normcoef`, large n | infinity (`hermite(200)`) | finite: no gamma function overflows |
| `limits` of `sh_chebyt(0)`, `sh_chebyu(0)`, `sh_jacobi(0, ...)` | `(-1, 1)` | `(0, 1)` |

MATLAB: the printed examples of its seven pages are tests, and agree. Its pages don't say what a negative or non-integer degree gives except for
`laguerreL`; its error for `laguerreL(-5/2, -3/2, x)` is `Undefined` here.

## What the objects need from spf.gauss-rules
`orthopoly1d` also holds `weights`, rows `(x_k, w_k, w_k/w(x_k))`, and `roots`. For each family and `n` that pack must give the nodes `x_k` in increasing order and
the weights `w_k` for the weight function and interval of `Poly::weight` and `Poly::limits` (so not normalised to sum 1). `w_k / weight(x_k)` is then the third column.
SciPy builds its coefficients from the nodes; here they are computed directly, so evaluation, `coeffs`, `normcoef` and `monic` need nothing from it.
`np.poly1d` arithmetic, printing and the rule that arithmetic drops the evaluation function are the shell's.

## Not done
- Complex `x` with a non-integer or a negative degree (SciPy has both); real `x < -1` with a non-integer degree returns `ComplexValue`, not the complex number.
- Nodes and weights. `numpy.polynomial` classes (they exist). Symbolic arguments of the MATLAB functions.
- Speed for large integer degrees by asymptotic expansions.
