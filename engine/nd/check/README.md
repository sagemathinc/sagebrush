# Exact residual checks for the dense kernels

From the repository root, with the engine's Rust toolchain on PATH:

```sh
python3 -m pytest -v engine/nd/check
```

The runner builds a native adapter and the default `sagebrush-nd` library with
`rustc`. It runs the scalar and selected native kernels on the same seeded
inputs. The mutation tests rebuild temporary copies of the kernel source.
They require the clean result to pass and the changed result to fail the
corresponding rational inequality.

The checker converts the binary64 inputs and outputs to `Fraction` before
any residual or norm arithmetic. It covers orders 1 through 8 and rectangular
LU. It checks the pivot sequence as a sequence of row interchanges and uses
only the stored upper triangle for Cholesky. The componentwise bounds use
Higham, *Accuracy and Stability of Numerical Algorithms*, 2nd ed., chapters
8–10, with `gamma(k) = k*u/(1-k*u)` and `u = 2^-53`. The small-kernel
envelope allows for separate multiply/add operations, reciprocal scaling and
gradual underflow. The solve bound composes the two triangular backward errors
with the measured factorization error. This keeps cancellation and pivot
growth in the error model.

For QR, the reflectors stored below the diagonal and in tau are multiplied out
exactly. The product P is checked for orthogonality, and A = PR, the formed Q
and Q'B are checked against it, each column relative to its own norm (Higham,
theorem 19.4), so a column near 1e-300 beside one near 1e300 is held to its own
scale. The orders go to 9, with one 34 x 33 matrix across the block boundary.

For reciprocal condition, exact Gauss–Jordan elimination supplies the inverse
of the original matrix in factor row order. The estimator interval uses its
1-norm and the guaranteed coordinate and alternating probes of Higham's
Algorithm 674, allowing for rounding in the inverse actions. The interval
allows valid inexact estimates. At a reported LU zero pivot, the checker
verifies the singular factorization and the dispatcher's zero condition
estimate. Non-finite solves are compared only on explicit reference pins.

To regenerate `lapack.json` with CPython 3.14.10, NumPy 2.5.1, and SciPy 1.18.1:

```sh
OPENBLAS_NUM_THREADS=1 python3 engine/nd/check/gen_pins.py > engine/nd/check/lapack.json
```

The regular checker uses the committed rows and needs neither NumPy nor SciPy.
