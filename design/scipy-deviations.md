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

## A residual function that returns one buffer from every call

`root` and `least_squares` in SciPy 1.18.1 keep the array that the residual function returns, not a copy. A function that fills one buffer and returns it then overwrites the values SciPy kept. The differences between two evaluations are zero, and SciPy reports convergence at the starting point. Sagebrush copies each result.

With `buf = np.zeros(1)` and `def f(x): buf[0] = x[0] - 2; return buf`:

| Call | SciPy 1.18.1 | Sagebrush |
|---|---|---|
| `least_squares(f, [1.], jac='3-point')` | `x = [1.]`, `jac = [[0.]]`, success | `x` within $10^{-6}$ of $2$, success |
| `least_squares(f, [1.], jac='3-point', method='lm')` | the same | the same |

Proof. The residual is $x - 2$, so its only zero is $x = 2$, its derivative is $1$ everywhere, and $x = 1$ is neither a solution nor a stationary point of $\frac12(x-2)^2$. The results here equal those for `lambda x: f(x).copy()`, in value and in the number of evaluations; SciPy agrees with them for that function.

Pinned by `test/scipy-optimize.test.ts` ("a residual function that reuses its buffer converges").

Ruling: under the general rule of December 21, 2026: the reference reports success at a point that isn't a solution.
