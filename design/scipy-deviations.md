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

## `solve_ivp` with `RK23`: the first step on a fast decay

SciPy 1.18.1's RK23 can accept a first step that is wrong by about 100 tolerances, with status 0. For $y' = -Ly$, $y(0) = 1$, `t_span = (0, 15/L)` and the default tolerances:

| $L$ | | First step $hL$ | Its value, and $e^{-hL}$ | Worst error of the run, in tolerances |
|---|---|---|---|---|
| $10^3$ | SciPy 1.18.1 and Sagebrush | `0.2155` | `0.80604`, `0.80614` | 14 |
| $10^5$, $10^6$, $10^8$ | SciPy 1.18.1 | `1.0000` | `0.33333`, `0.36788` | 98 |
| $10^5$, $10^6$, $10^8$ | Sagebrush | `0.3272` | `0.72050`, `0.72094` | 14 |

A tolerance is `rtol * exp(-L t) + atol`.

Proof. One step of the Bogacki-Shampine pair on $y' = \lambda y$, with $z = h\lambda$, has the error estimate $-z^3(1+z)/48$ times $y$. It is $0$ at $z = -1$, whatever the error is. The rule for the first step limits it to $100 h_0$ with $h_0 = 0.01\,\lVert y\rVert/\lVert y'\rVert$, which is $h = 1/L$ exactly, so $z = -1$. There the pair gives $1 - 1 + \frac12 - \frac16 = \frac13$, not $e^{-1}$.

Sagebrush asks a second estimate about the first step, when the user gave no `first_step`: $\frac{h}{36}(k_1 - 3k_2 + 2k_3)$, from the slopes the step has already computed. The weights cancel a constant and a linear slope, so it is of the same order. On $y' = \lambda y$ it is $z^3/48$, the pair's own estimate for small $z$ without the factor that vanishes. If it is above the tolerance, the step is repeated with a smaller $h$ by the usual rule. A step that both estimates accept continues with SciPy's numbers, bit for bit.

What changes elsewhere: none of the RK23 values recorded in `scipy-tests/` and `test/scipy_rk_native_cases.expected`. On 10,800 random problems of nine kinds, with SciPy's own RK23, the second estimate refuses 743 first steps (7%). Of these, 501 were off by more than the tolerance, up to 345 times. Of the 10,057 it keeps, 66 were, up to 2.4 times.

`RK45` and `DOP853` are as in SciPy: RK45's estimate on $y' = \lambda y$ is $-z^5(5z^2 - 39z + 97)/120000$, with no real zero but $0$, and DOP853 combines two estimates. A `first_step` given by the user is not questioned. Later steps are SciPy's too; the errors of about 14 tolerances in the table come from them.

Pinned by `test/scipy-deviations.test.ts` ("RK23's first step on a fast decay"). MATLAB's `ode23` in Sagebrush uses the same pair and the same second estimate (`design/matlab.md`).

Ruling: December 23, 2026 (project ruling, #23445), under the general rule of December 21, 2026.
