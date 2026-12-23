# SciPy deviations

Places where Sagebrush's `scipy` deliberately returns something other than SciPy 1.18.1, the pinned reference. Each entry gives the inputs, both results, the proof, and the ruling.

## Log Gamma next to its zeros at 1 and 2

Near $x = 1$ and $x = 2$, where $\log\Gamma(x)$ crosses zero, SciPy 1.18.1's `gammaln` and `loggamma` lose relative accuracy. They are off by far more than double precision, and just below 2 they even get the sign wrong. Sagebrush returns the correctly rounded value.

| Input | SciPy 1.18.1 | Sagebrush | $\log\Gamma(x)$ to 50 digits, rounded once |
|---|---|---|---|
| `gammaln(0.99609375)` | `0.0022673224879090625` (about 130 ulp low) | `0.00226732248790912` | `0.00226732248790912` |
| `gammaln(2 - 2**-52)` | `1.1102230246251565e-16` (wrong sign) | `-9.387698065543117e-17` | `-9.387698065543117e-17` |

The proof is `mpmath.loggamma(x)` at `mp.dps = 50`, rounded once to double. Over 40,006 inputs in $[0.9, 1.1]$ and $[1.9, 2.1]$, Sagebrush's `gammaln` and real `loggamma` are within 1 ulp of it. `betaln` near $(1, 1)$ shares the same kernel, and $\mathrm{betaln}(x, 1) = -\log x$ is checked to 2 ulp.

Pinned by `test/scipy-special.test.ts` ("real log Gamma near both zeros within two ulps of mpmath"). `scipy-tests/test_special.py` compares within its ulp tolerance.

Ruling: December 21, 2026, as a general rule. Where the reference's numeric answer is wrong by more than its own working precision, Sagebrush returns the correct value. The case is recorded here as an intentional divergence, with the high-precision value as proof, not as a mismatch. Found by the algorithm-atlas audit of area 11.

## scipy.signal: extending a signal of one sample or none

`upfirdn`'s compiled loop, which `resample_poly` and `decimate` use too, extends a signal at its ends without checking
that it has the samples the mode needs. Where SciPy 1.18.1 divides by 0 the process ends (SIGFPE); where it reads
outside the signal the result is whatever is in memory. Sagebrush gives the only sample there is, as `numpy.pad` does
in its mode `reflect`, and refuses to extend an empty signal. (Mode `constant` works on an empty signal in both, and
`line` with one sample is NaN in both: its slope is 0/0.)

| Input | SciPy 1.18.1 | Sagebrush |
|---|---|---|
| `upfirdn([1, 2, 3], [2], mode='reflect')`, or `'antireflect'` | the process ends with SIGFPE | `[12., 12., 12.]` |
| `upfirdn([1, 2, 3], [2], mode='smooth')` | undefined | `[12., 12., 12.]` |
| `resample_poly([7.], 2, 3, padtype='reflect')` | the process ends with SIGFPE | as with `padtype='edge'` |
| `upfirdn([1, 2, 3], [], mode='wrap')`, or `'symmetric'`, `'antisymmetric'` | the process ends with SIGFPE | `ValueError` |
| `upfirdn([1, 2, 3], [], mode='edge')`, or `'smooth'`, `'reflect'`, `'antireflect'`, `'line'` | undefined | `ValueError` |
| `resample_poly([], 2, 3, padtype='wrap')` | the process ends with SIGFPE | `[]` |

Two more results that SciPy leaves undefined:

- `axis=True` in `upfirdn` when another axis has fewer than the n samples of the output: SciPy makes every axis n long
  (it sets the shape through a boolean index) and fills the rows past the input's from memory outside the input.
  Sagebrush raises `ValueError`. With n samples or more along the other axes the result is defined, and the same.
- `lfilter` with a recursive filter, `zi` and no samples along the axis: SciPy never writes the final state. Sagebrush
  returns `zi`, which no sample has changed.

Pinned by `test/scipy-deviations.test.ts`.
||||||| 434603d3a4
Ruling: December 21, 2026, as a general rule. Where the reference's numeric answer is wrong by more than its own working precision, Sagebrush returns the correct value. The case is recorded here as an intentional divergence, with the high-precision value as proof, not as a mismatch. Found by the algorithm-atlas audit of area 11.

## `BPoly.construct_fast` evaluates in the Bernstein basis

`BPoly(c, x)` and `BPoly.construct_fast(c, x)` are documented as the same object, the second without checks of its arguments. In SciPy 1.18.1 the object that `construct_fast` returns reads its coefficients as powers of $x - x_i$, although it is a `BPoly`. Its derivative, antiderivative and integrals follow the same wrong reading.

With `c = [[1., 2.], [3., 4.]]` and `x = [0., 1., 2.]`, both as arrays:

| Call | SciPy 1.18.1 | Sagebrush |
|---|---|---|
| `BPoly(c, x)(.5)` | `2.0` | `2.0` |
| `BPoly.construct_fast(c, x)(.5)` | `3.5` | `2.0` |
| `BPoly.construct_fast(c, x).derivative().c` | `[[1., 2.]]` | `[[2., 2.]]` |

Proof. On $[0, 1]$ the Bernstein polynomial of degree 1 with coefficients $1$ and $3$ is $1\cdot(1-x) + 3x = 1 + 2x$. Its value at $\frac12$ is $2$ and its derivative is $2$. SciPy's constructor agrees. $3.5 = 1\cdot\frac12 + 3$ is the value of the polynomial with the power coefficients $1$ and $3$.

Pinned by `test/scipy-interpolate.test.ts` ("BPoly.construct_fast is the Bernstein polynomial of its constructor").

Ruling: December 23, 2026 (project ruling), under the general rule of December 21, 2026: the reference contradicts its own constructor.
