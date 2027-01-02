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

## scipy.signal: convolving booleans by FFT

`convolve` and `correlate` of boolean arrays with `method='fft'` return whether any product is True, as `method='direct'`
does. SciPy 1.18.1 casts the transform's rounding error to bool, and is True at places where every product is False.

Proof. The number of True products at a place is an integer, reckoned in integers in the test.

Pinned by `test/scipy-signal.test.ts`.

Ruling: under the general rule of December 21, 2026.

## scipy.signal: lags, bands and grouped poles

| Input | SciPy 1.18.1 | Sagebrush |
|---|---|---|
| `correlation_lags(3, 2, mode='same')` | `[0, 1, 2]` | `[-1, 0, 1]` |
| `envelope(z, (-3, 0), residual=None)`, `z = exp(-2j*pi*2*arange(8)/8)` | all `0.0` | all `1.0` |
| `envelope(x, (0, 5), residual='all')[1]`, `x = cos(2*pi*6*arange(16)/16)` | all `0.0` | `x` |
| `invres([1, 1], [1, 1.0005], [], rtype='max')[1]` | `[1.0, -2.0, 1.0]` | `[1.0, -2.001, 1.00100025]` |

- `correlation_lags` with mode `same` returns the lags of the values that `correlate` returns. SciPy's are one too large
  where the first length is odd and the second even. Proof: `correlate([a, b, c], [d, e], mode='same')` is
  `[a*e, a*d + b*e, b*d + c*e]`, and the lag of `a*e` is $0 - 1$.
- `envelope` with a band that ends at 0 takes no frequency at all in SciPy. The signal `z` has the frequency $-2$ only, inside
  the band, and the size 1.
- `envelope` with a band that begins at 0 and `residual='all'` loses in SciPy what lies above the band. The signal `x` has
  the frequency 6 only, outside the band, and so it is its own residual.
- `invres` and `invresz` take poles within `tol` as one: the mean, the least or the greatest of them, as `rtype` says. SciPy keeps the first pole
  whatever `rtype` is. Proof: the greatest of the two poles is $1.0005$, and $(s - 1.0005)^2 = s^2 - 2.001s + 1.00100025$.
- `invres` and `invresz` refuse `r` and `p` of different lengths with a `ValueError`. SciPy leaves out
  residues without a pole, and takes 0 for a pole's missing residue, without a word.

Pinned by `test/scipy-signal-more.test.ts`.

Ruling: under the general rule of December 21, 2026.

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
| $10^5$, $10^6$, $10^8$ | Sagebrush | `0.2764` | `0.75826`, `0.75850` | 14 |

A tolerance is `rtol * exp(-L t) + atol`.

Proof. One step of the Bogacki-Shampine pair on $y' = \lambda y$, with $z = h\lambda$, has the error estimate $-z^3(1+z)/48$ times $y$. It is $0$ at $z = -1$, whatever the error is. The rule for the first step limits it to $100 h_0$ with $h_0 = 0.01\,\lVert y\rVert/\lVert y'\rVert$, which is $h = 1/L$ exactly, so $z = -1$. There the pair gives $1 - 1 + \frac12 - \frac16 = \frac13$, not $e^{-1}$.

Sagebrush looks for this case in the slopes $k_1, \dots, k_4$ that the first step has already computed, when the user gave no `first_step`. On $y' = \lambda(y - c)$, with $d = k_2 - k_1$:

$$k_3 - k_1 = \left(\tfrac32 + \tfrac34 z\right) d, \qquad k_4 - k_1 = \left(2 + z + \tfrac13 z^2\right) d, \qquad y - c = \frac{2h}{z^2}\, d.$$

The first relation gives $z$, and the second must confirm it, both to within one tolerance. Then the error of the step is known, not estimated: $\left(e^z - 1 - z - \frac{z^2}{2} - \frac{z^3}{6}\right)(y - c)$. If it is above the tolerance and $-2 < z < 0$, where the pair's estimate is too small, the step is repeated with a smaller $h$ by the usual rule. The relations also hold for a system in which one component decays fast and the others hardly change.

Any other first step continues with SciPy's numbers, bit for bit. If the smaller step would be below the smallest one allowed (10 spacings of the floating-point numbers at $t$, or `MinStep` in `ode23`), the smallest is tried. If the pair refuses that one too, or the step was already the smallest, SciPy's step is taken after all: this check never ends a run.

What changes elsewhere: none of the RK23 values recorded in `scipy-tests/` and `test/scipy_rk_native_cases.expected`. On 10,800 random problems of nine kinds, with SciPy's own RK23, the check refuses 269 first steps, and every one of them was off by more than the tolerance, up to 345 times. Of the 10,531 it keeps, 290 were off by more than the tolerance too, as in SciPy: they are nonlinear problems or larger systems, up to 136 times on the logistic equation.

`RK45` and `DOP853` are as in SciPy: RK45's estimate on $y' = \lambda y$ is $-z^5(5z^2 - 39z + 97)/120000$, with no real zero but $0$, and DOP853 combines two estimates. A `first_step` given by the user is not questioned. Later steps are SciPy's too; the errors of about 14 tolerances in the table come from them.

Pinned by `test/scipy-deviations.test.ts` ("RK23's first step on a fast decay"). MATLAB's `ode23` in Sagebrush uses the same pair and the same check (`design/matlab.md`).

Ruling: December 23, 2026 (project ruling, #23445), under the general rule of December 21, 2026.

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

## Two edge cases of `scipy.spatial.distance`

| Input | SciPy 1.18.1 | Sagebrush |
|---|---|---|
| `pdist([[1e-320], [1]], 'jensenshannon')` | `[nan]` | `[0.]` |
| `is_valid_dm(np.array([[False]]), tol=1)` | `False` | `True` |

Proof. Both rows normalize to the distribution $(1)$, and the distance of equal distributions is $0$. `jensenshannon([1e-320], [1])` is `0.0` in SciPy too; its pairwise kernel multiplies by the reciprocal of the sum, which overflows. The matrix $(0)$ is symmetric with a zero diagonal, and SciPy's `is_valid_dm` says so with `tol=0`. With a tolerance it subtracts booleans, which NumPy refuses, and it reports the refusal as an invalid matrix.

Pinned by `test/scipy-deviations.test.ts`.

Ruling: under the general rule of December 21, 2026.

## `scipy.stats`: bounds between two points, a NaN bound, complex arguments

| Input | SciPy 1.18.1 | Sagebrush |
|---|---|---|
| `binom(2, .5).expect(lb=.5, ub=1.5)` | `0.8488263631567753` | `0.5` |
| `binom(2, .5).expect(lb=1, ub=1.5)` | `1.0` | `0.5` |
| `gaussian_kde([[0, 1, 0], [0, 0, 1]]).integrate_box([-inf, -inf], [0, nan])` | `0.0` | `nan` |
| `uniform.cdf(np.array([.5+1j]))` | `[0.5+1.j]` | `NotImplementedError` |

Proof. `expect` sums $k\,p(k)$ over the points of the support between the bounds. Between $\frac12$ and $\frac32$, and between $1$ and $\frac32$, the only one is $k = 1$, with $1 \cdot \frac12$. SciPy starts its steps at the bound itself, so it evaluates the binomial formula at $\frac12$, and it runs one step past an upper bound that is not a point. The mass of a box with an unknown bound is unknown, and SciPy's result for one and three dimensions is `nan`. A distribution function has real arguments. SciPy orders complex numbers by their real part and puts them in the formula for the real line; no function of a complex argument was promised, and a real result would hide the imaginary part.

Pinned by `test/scipy-deviations.test.ts`.

Ruling: under the general rule of December 21, 2026. Complex arguments are refused in words.

## sparse.linalg.norm: a negative order along an axis

The norm of order $p$ is $(\sum |x_i|^p)^{1/p}$; for a negative $p$ it is 0 as soon as one $x_i$ is 0. SciPy 1.18.1 adds up only the
elements that a sparse matrix stores, so that its zeros count or not by whether they are stored. Sagebrush gives the norm of the vector,
as `numpy.linalg.norm` of the dense array does in both.

| Input | SciPy 1.18.1 | Sagebrush |
|---|---|---|
| `sparse.linalg.norm(csr_array([[3, 4], [0, 2]]), -1, axis=0)` | `[3., 1.33333333]` | `[0., 1.33333333]` |

Pinned by `test/scipy-deviations.test.ts`.

Ruling: under the general rule of December 21, 2026.

## Results where SciPy stops for the dtype or the shape alone

| Input | SciPy 1.18.1 | Sagebrush |
|---|---|---|
| `csgraph.laplacian(np.uint8([[0, 1], [1, 0]]), normed=True)` | `UFuncTypeError` | `[[1., -1.], [-1., 1.]]`, as for `int8` and doubles |
| `special.log_softmax([True])` | `TypeError` | `[0.]`, as for `[1]` |
| `sparse.linalg.norm(csr_array(np.zeros((0, 3))), np.inf)` | `ValueError` | `0.0`, as `numpy.linalg.norm` of the dense array |
| `sparse.linalg.norm(csr_array([[True, False], [False, True]]), 2)` | `ValueError` | `1.0`, as for `[[1, 0], [0, 1]]` |
| `optimize.ridder(lambda x: x - 3, 1, 9, maxiter=0, disp=False)` | `0.0`, outside the bracket | `1.0`, the bracket's end |

The first four have a value, which SciPy itself gives for the same numbers in another dtype or form. In the last no step was taken and both report that nothing converged; SciPy returns a variable it has not set.

Pinned by `test/scipy-deviations.test.ts`.

Ruling: under the general rule of December 21, 2026.

## A sparse vector's norm of order −1, and a masked erosion with several iterations

| Input | SciPy 1.18.1 | Sagebrush |
|---|---|---|
| `sparse.linalg.norm(coo_array([3., 0., 1.]), -1)` | `0.75` | `0.0`, as `numpy.linalg.norm` of the dense vector |
| `binary_erosion(np.ones((1, 5), bool), iterations=2, mask=[[1, 0, 1, 1, 1]], output=np.zeros((1, 5)))` | `[[0, 0, 0, 0, 0]]` | `[[0, 1, 0, 0, 0]]` |

Proof. The norm of order $-1$ is $\left(\sum_i |x_i|^{-1}\right)^{-1}$, whose limit is $0$ when an entry is $0$; SciPy sums over the stored entries only, so its result depends on how the vector is stored. The erosion's manual says that masked elements are left unchanged at each iteration. SciPy leaves the masked one unchanged for a boolean output, and for a float output with `iterations=1`; the dtype of the output doesn't change which points are eroded.

Pinned by `test/scipy-deviations.test.ts`.

Ruling: under the general rule of December 21, 2026.

## A border value the image's type cannot hold, and infinite heights

| Input (`scipy.ndimage`) | SciPy 1.18.1 on x86-64 | Sagebrush |
|---|---|---|
| `maximum_filter(np.uint8([5, 7]), footprint=[1, 1, 0], mode='constant', cval=-1)` | `[255, 7]` | `[5, 7]` |
| `grey_dilation(np.uint8([10, 20, 30]), structure=[0, 0, 1], mode='constant', cval=-1)` | `[0, 30, 255]` | `[20, 30, 30]` |
| `grey_erosion(np.int32([10, 20, 30]), structure=[0, 0, -inf])` | `[-2147483628, -2147483618, -2147483618]` | `[10, 10, 20]` |

Proof. The border's value is $-1$, less than every pixel, so it is never a maximum. SciPy converts $-1$ to an unsigned byte, which C leaves undefined, and its result depends on the processor. SciPy's own separable filter keeps the value: `maximum_filter(np.uint8([5, 7]), size=2, mode='constant', cval=-1)` is `[5, 7]`. A point with height $-\infty$ contributes $f - (-\infty) = \infty$ to a minimum, that is, nothing; SciPy gives that for `uint8` and floating point images. A value the type can hold is converted as in SciPy (2.5 is 2 in an integer or boolean image).

Pinned by `test/scipy-deviations.test.ts`.

Ruling: under the general rule of December 21, 2026.

## Distances at the ends of the floating point range

| Input (`scipy.spatial.distance`) | SciPy 1.18.1 | Sagebrush |
|---|---|---|
| `pdist([[5e-324, 1], [0, 1]], 'jensenshannon')` | `[inf]` | `[1.3085492146388467e-162]` |
| `jensenshannon([5e-324, 1], [0, 1])` | `inf` | `1.3085492146388467e-162` |
| `pdist([[0.], [1e200], [2e200]], 'mahalanobis')` | `[0., 0., 0.]` | `[1., 2., 1.]` |
| `pdist([[0., 1], [1e200, 3], [2e200, -1]], 'mahalanobis')` | `[1., 1., 2.]` | `[2., 2., 2.]` |

Proof. With $a = 2^{-1074}$ and $m = a/2$ the only term is $a\log(a/m) = a\log 2$, so the distance is $\sqrt{a\log(2)/2} = 1.30854921463884\ldots\cdot 10^{-162}$; in SciPy $m$ is rounded to 0. The square root of the divergence is at most $\sqrt{\log 2}$, never infinite. The Mahalanobis distance does not change when a column is multiplied by a constant, and `pdist([[0.], [1.], [2.]], 'mahalanobis')` is `[1., 2., 1.]` in SciPy too; at $10^{200}$ its covariance overflows. Of $n$ points in general position in $n - 1$ dimensions every two have distance $\sqrt{2(n-1)}$, here 2.

Pinned by `test/scipy-deviations.test.ts`.

Ruling: under the general rule of December 21, 2026.

## `sqrtm` of a diagonal matrix with $-\infty$

| Input (`scipy.linalg`) | SciPy 1.18.1 | Sagebrush |
|---|---|---|
| `sqrtm(np.diag([4., 0., -np.inf]))` | `nan+nanj` at `[0, 2]` | `np.diag([2, 0, inf*1j])`, `[0, 2]` being 0 |
| `sqrtm(np.diag([4., 1., -np.inf]))` | `nan+nanj` at `[0, 2]` | `np.diag([2, 1, inf*1j])` |

Proof. The square root of a diagonal matrix is the diagonal matrix of the entries' roots. SciPy gives exactly that for `np.diag([4., 0., np.inf])`, `np.diag([4., -np.inf])` and `np.diag([-np.inf, 4., 9.])`; the NaN comes from its recurrence for the entries above the diagonal, where a zero is multiplied by the infinite root. The same holds for each matrix of a stack.

Pinned by `test/scipy-deviations.test.ts`.

Ruling: under the general rule of December 21, 2026.


## `make_interp_spline` with a NaN in `x`

With `check_finite=False` and a NaN in `x` (away from its first value), SciPy 1.18.1 builds its collocation matrix from an
interval outside the knots: it reads and writes outside the matrix (Valgrind: "Invalid write of size 8" in
`fitpack::_coloc_matrix`). The answer is then NaN coefficients or `LinAlgError`, and the process may end with SIGABRT or
SIGSEGV there or at a later call.

| Input | SciPy 1.18.1 | Sagebrush |
|---|---|---|
| `make_interp_spline([0, 1, 2, nan, 4, 5, 6], y, check_finite=False).c` | undefined: NaN, or the process ends | seven NaN |

Pinned by `test/scipy-interpolate.test.ts`; `scipy-tests/test_splines.py` doesn't compare it.

Ruling: under the general rule of December 21, 2026.

## `sproot` at the knots, and `bisplrep` on a lattice of integers

`sproot` (so `UnivariateSpline.roots` too) in SciPy 1.18.1 can lose a zero at or next to a knot, or give one zero twice. Sagebrush decides by the signs of the spline at the knots and at the extrema between them.

| Call | SciPy 1.18.1 | Sagebrush |
|---|---|---|
| `sproot(splrep([0, 1, 2, 3], [1, 2, -1, 0]))` | `[1.6513878188659972]` | `[1.6513878188659978, 3.0]` |
| `sproot(([0, 0, 0, 0, 1, 2.5, 3, 4, 4, 4, 4], range(7), 3))` | `[]` | `[0.0]` |

Proof. The first spline is the cubic $\frac43x^3 - 6x^2 + \frac{17}3x + 1 = \frac13(x - 3)(4x^2 - 6x - 1)$, with the zeros $\frac{6 + \sqrt{52}}8$ and $3$ in $[0, 3]$. The value of the second at its first knot is its first coefficient, $0$.

`bisplrep` can stop with a surface that isn't the one of least squares when many points share a coordinate. For 60 points with integer coordinates in $[0, 39]$ and `s=20`, SciPy 1.18.1 returned `ier = 5` with `fp = 1526.04`, where the sum of squares left by its own surface is `174.70`. Sagebrush returns `ier = -2` and `fp = 0.34476`, which is the sum left by its surface, and less than `s`.

Pinned by `test/packs/interpolate_scipy_splines.py`, in its rows after "ours". The other differences of these functions: `engine/algo-interpolate-scipy-splines/SPEC.md`, section 10.

Ruling: under the general rule of December 21, 2026.

## `RBFInterpolator` with a kernel that is flat

With the kernels `gaussian`, `multiquadric`, `inverse_multiquadric` and `inverse_quadratic` and a small `epsilon`, the rows of the system hardly differ. SciPy 1.18.1 returns what its solver leaves; that can miss the data it was given. Sagebrush raises a `LinAlgError` where rounding may change the interpolant at the data points by more than $10^{-6}$ of the largest value, and says what helps: a larger `epsilon`, some `smoothing`, `neighbors` or another kernel.

With `x = np.linspace(0, 1, 10)[:, None]` and `d = np.sin(7*x[:, 0])`:

| Call | SciPy 1.18.1 | Sagebrush |
|---|---|---|
| `f = RBFInterpolator(x, d, kernel="gaussian", epsilon=0.3)` | `abs(f(x) - d).max()` is `0.077` | `LinAlgError` |

Proof. An interpolant without smoothing equals `d` at `x`, by its definition. The refusal is from a bound, so it also comes for some data where SciPy's result is good.

Pinned by `test/packs/scattered_rbf.py`.

## `RegularGridInterpolator` with `cubic` and `quintic` meets its data

With its default `solver`, SciPy 1.18.1's `method="cubic"` and `method="quintic"` give an interpolant that misses the data it was given, from about the fifth digit on, without a warning. Sagebrush meets the data to rounding.

With `x = np.arange(6.)`, `y = np.arange(5.)`, `V = np.outer(x**2, y)` for `cubic`, and `np.arange(8.)`, `np.arange(7.)` for `quintic`:

| Call | SciPy 1.18.1 | Sagebrush | $x^2y$ |
|---|---|---|---|
| `RegularGridInterpolator((x, y), V, method="cubic")([4, 3])`, a grid point | `47.99997319397886` | `48.0` | $48$ |
| the same at `[2.5, 1.5]` | `9.374978807593878` | `9.375` | $9.375$ |
| `RegularGridInterpolator((x, y), V, method="quintic")([4, 3])`, a grid point | `47.999810874572404` | `48.00000000000001` | $48$ |
| the same at `[2.5, 1.5]` | `9.375648356722778` | `9.375` | $9.375$ |

Proof. At a grid point an interpolant equals the value given there, by its definition. Between them: along one axis, a polynomial of degree at most 3 (5 for `quintic`) is itself a not-a-knot spline through its values, and there is only one. The interpolant on the grid is that spline along each axis in turn, so it is $x^2y$ everywhere. On 60 random grids of at most 7 by 6 points, Sagebrush's `cubic` equals `CubicSpline` along one axis and then the other to all 9 digits compared; SciPy's differs from that by up to $1.5\cdot10^{-4}$, relative to the value or to 1 if that is larger.

SciPy gives these values to 14 digits too with `solver=scipy.sparse.linalg.spsolve`.

Pinned by `test/packs/interpolate_gridded_nd.py`, in its rows "cubic grid points" and "quintic grid points"; the test has SciPy use a direct solver.

Ruling: under the general rule of December 21, 2026.

## Fresnel integrals

`fresnel` of a real argument, `fresnel` of a complex one, `modfresnelp` and `modfresnelm` give the right value where SciPy 1.18.1 does not:

| Input | SciPy 1.18.1 | Sagebrush | why |
|---|---|---|---|
| `modfresnelp(-0.5)[0].imag` | `0.12977303944295548` | `0.6681380929262976` | wrong for every x < 0 there, and so is `modfresnelm`'s |
| `fresnel(1.3334270183966663+1.0362951416682376j)` | 1e5 units in the last place off | each part right to 0.51 units | |
| `fresnel(0.5+1e10j)` | `(-inf-infj, -inf+infj)` | `(inf+infj, inf-infj)` | the signs follow the phase, whose cosine and sine are known exactly |
| `fresnel(1e155)`, `modfresnelp(1e200)` | `nan` | `0.5`; about 1e-201 | x*x overflows |
| `fresnel(x)` for a real x of 1e6 | 3e5 units off | 1 unit | the phase is taken from x*x rounded |
| `modfresnelp(inf)`, `fresnel(inf+0j)` | `nan` | 0; 0.5 | the limits |
| `fresnel_zeros(332)`, the last | `nan` | the zero | |

The proof is mpmath's `erf` and `fresnels` at 60 digits or more, and quadrature (`engine/algo-airy-fresnel/SPEC.md`, "Differences"). Pinned by `test/packs/airy_fresnel.py`.
