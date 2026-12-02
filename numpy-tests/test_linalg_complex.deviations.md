# test_linalg_complex: known divergences from NumPy 2.5.1, NOT in the test

test_linalg_complex.py pins complex `numpy.linalg` results that agree with NumPy 2.5.1 to its tolerance
(2e-14 for complex128, 2e-6 for complex64). The cases below differ from NumPy by more than a strict
comparison allows, so they are left out of the pin and recorded here. None of them is a wrong value: each
result has a backward error at NumPy's own level, so the two differ only in rounding and summation order.

## How they were measured

A seeded grid of 1152 complex inputs (orders 1 to 8, complex64 and complex128) covered `solve`, `inv`,
`det`, `slogdet`, `matrix_power`, `eig`, `eigh`, `cholesky`, `qr` and `svd`. The matrices were Gaussian,
diagonally dominant, with columns scaled down to 1e-8, graded, nearly singular (cond2 up to 1e11),
scaled to 1e±150 (1e±30 in complex64), non-normal, with an eigenvalue cluster of width 1e-6, Hermitian
positive definite (cond2 up to 1e10), Hermitian, and Hermitian with an eigenvalue gap of 1e-9. Each
result was compared with NumPy 2.5.1's in two ways:

- **strict:** max |NumPy - Sagebrush| / (one ulp at the output's scale × cond2(A)), with eigenvalues
  matched and eigenvector phases aligned. Over 4 is a miss.
- **backward error,** in units u (2^-53 for complex128, 2^-24 for complex64), for Sagebrush and for
  NumPy on the same input:
  - `solve`: ||b - Ax|| / (||A|| ||x|| + ||b||).
  - `inv`: ||AX - I|| / (||A|| ||X||).
  - `cholesky`, `qr`, `svd` and `eigh`: the reconstruction error relative to ||A||, and ||Q^H Q - I||.
  - `eig`: max over j of ||A v_j - λ_j v_j|| / (||A|| ||v_j||), after the balancing that zgeev applies.
  - Against values computed to 50 digits (mpmath): `det` and `slogdet` as relative error /
    (||A||_F ||A^-1||_F); eigenvalues as |λ - λ_exact| / (||A|| κ(λ)); `eigh` eigenvalues and singular
    values relative to ||A||.

Every function's largest backward error over the whole grid, divided by the order n, was:

| function | measure | Sagebrush | NumPy |
| --- | --- | --- | --- |
| solve | backward error / n | 1.20 u | 1.20 u |
| inv | backward error / n | 2.06 u | 2.06 u |
| cholesky | reconstruction / n | 1.75 u | 1.75 u |
| qr | reconstruction / n, orthogonality / n | 2.60 u, 6.00 u | 2.12 u, 6.00 u |
| svd | reconstruction / n, orthogonality / n | 3.09 u, 3.58 u | 11.13 u, 4.78 u |
| eig | balanced residual / n | 3.41 u | 7.75 u |
| eigh | reconstruction / n, orthogonality / n | 2.25 u, 2.68 u | 4.23 u, 3.02 u |

## The strict misses (complex128)

| function | inputs | rows | strict ratio | Sagebrush | NumPy |
| --- | --- | --- | --- | --- | --- |
| det | 2 x 2, entries near 1e-150 | 1 | 82.1 | relative error 0.93 u | 344 u (Sagebrush is the closer one) |
| eig | diagonally dominant, n = 3 to 8, cond2 2.5 to 4.1 | 5 | 4.05 to 10.3 | residual ≤ 12.5 u, eigenvalue error ≤ 6.6 κ(λ)·u·‖A‖ | ≤ 23.2 u, ≤ 15.2 |
| eig | eigenvalue cluster of width 1e-6, n = 2 to 8 | 7 | 9.3e5 to 4.4e7 (eigenvectors of a cluster, which cond2(A) = 1 doesn't measure) | residual ≤ 23.9 u, eigenvalue error ≤ 9.4 κ(λ)·u·‖A‖ | ≤ 28.0 u, ≤ 20.2 |
| eigh | eigenvalue gap of 1e-9, n = 2 to 8 | 7 | 3.0e7 to 8.0e8 (vectors of the close pair, determined only up to a rotation in their plane) | reconstruction ≤ 17.9 u, orthogonality ≤ 21.5 u, eigenvalues ≤ 3.8 u·‖A‖ | ≤ 14.8 u, ≤ 18.1 u, ≤ 6.2 u·‖A‖ |
| svd | eigenvalue cluster of width 1e-6, n = 6 to 8 | 3 | 6.4 to 7.8 (singular values) | singular values ≤ 5.7 u·‖A‖ | ≤ 9.9 u·‖A‖ |

An earlier grid of about 3,900 rows found 12 strict misses of the same kinds: one `det` (6 x 6, ratio 4.74,
relative difference from NumPy 11.7 u, under 4 by the determinant's own condition number), ten `eig` (largest
vector ratio 20.9; an eigenvalue at 4.8955212177755..., 22 u from NumPy's) and one `eigh` (an eigenvector
component 28.6 u from NumPy's, within its spectral-gap bound).

## Not complex linear algebra

Two complex64 `matrix_power` rows with entries near 1e30 overflow inside the matrix product: NumPy gives
all-NaN entries and Sagebrush a mix of ±inf and NaN. Positive powers give the same output on master
before this change, so this is complex64 matmul's overflow, not the inverse.
