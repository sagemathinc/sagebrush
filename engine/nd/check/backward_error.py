"""Exact binary64 residuals for the small dense LAPACK kernels."""

from fractions import Fraction as Q
from math import isfinite


U = Q(1, 2**53)
TINY = Q(1, 2**1074)


def gamma(k):
    return k * U / (1 - k * U)


def rational(rows):
    assert all(isfinite(x) for row in rows for x in row), "non-finite output"
    return [[Q(x) for x in row] for row in rows]


def matmul(a, b):
    return [[sum(x * y for x, y in zip(row, col)) for col in zip(*b)] for row in a]


def magnitude(a):
    return [[abs(x) for x in row] for row in a]


def norm1(a):
    return max(sum(map(abs, col)) for col in zip(*a))


def inverse(a):
    """Gauss–Jordan over Q, independent of the floating-point LU and Cholesky."""
    n = len(a)
    aug = [row + [Q(i == j) for j in range(n)] for i, row in enumerate(a)]
    for k in range(n):
        pivot = next((i for i in range(k, n) if aug[i][k]), None)
        if pivot is None:
            return None
        aug[k], aug[pivot] = aug[pivot], aug[k]
        aug[k] = [x / aug[k][k] for x in aug[k]]
        for i in range(n):
            if i != k and (multiple := aug[i][k]):
                aug[i] = [x - multiple * y for x, y in zip(aug[i], aug[k])]
    return [row[n:] for row in aug]


def unpack_lu(a, packed, pivots):
    m, n = len(a), len(a[0])
    k = min(m, n)
    assert len(pivots) == k
    for i, p in enumerate(pivots):
        assert i <= p < m, f"invalid pivot {p} at step {i}"
        a[i], a[p] = a[p], a[i]
    left = [[packed[i][j] if i > j else Q(i == j) for j in range(k)] for i in range(m)]
    right = [[packed[i][j] if i <= j else Q(0) for j in range(n)] for i in range(k)]
    return left, right


def unpack_cholesky(packed):
    n = len(packed)
    right = rational([[packed[i][j] if i <= j else 0 for j in range(n)] for i in range(n)])
    assert all(right[i][i] > 0 for i in range(n)), "non-positive Cholesky diagonal"
    return list(zip(*right)), right


def check_factor(a, left, right):
    """Check |A - W V| <= gamma(3k) |W| |V| plus gradual underflow."""
    k = len(right)
    product = matmul(left, right)
    growth = matmul(magnitude(left), magnitude(right))
    error = magnitude([[aij - fij for aij, fij in zip(ar, fr)] for ar, fr in zip(a, product)])
    for i, row in enumerate(error):
        for j, e in enumerate(row):
            # A rounded quotient contributes absolute error in units of its divisor.
            p = min(i, j, k - 1)
            underflow = TINY * (4 * k + abs(left[i][p]) + abs(right[p][j]))
            assert e <= gamma(3 * k) * growth[i][j] + underflow, (
                f"factor residual exceeds rounding bound at ({i}, {j})"
            )
    return growth, error


def check_qr(a, packed, tau, q, b, qtb):
    """Check A = Q R, Q'Q = I, the formed Q and Q'B against the exact product of the stored reflectors.

    P = H_1 ... H_k is formed over Q from the vectors below the diagonal and tau, so nothing of the kernel's own
    arithmetic is trusted. Each column's error is bounded relative to that column (Higham, 2nd ed., theorem 19.4 and
    lemma 19.3), with gamma(16 (m + 2) k) in place of the unspecified gamma-tilde(mk). Norms are compared squared.
    """
    m, n, k = len(a), len(a[0]), len(tau)
    g = gamma(16 * (m + 2) * k)
    floor = (64 * (m + n) * TINY) ** 2
    p = [[Q(i == j) for j in range(m)] for i in range(m)]
    for j in reversed(range(k)):
        v = [Q(0)] * j + [Q(1)] + [packed[i][j] for i in range(j + 1, m)]
        w = [tau[j] * sum(v[i] * p[i][c] for i in range(j, m)) for c in range(m)]
        for i in range(j, m):
            p[i] = [x - v[i] * y for x, y in zip(p[i], w)]
    pt = list(zip(*p))

    def off(x, y):
        return [sum((xi - yi) ** 2 for xi, yi in zip(xc, yc)) for xc, yc in zip(zip(*x), zip(*y))]

    eye = [[Q(i == j) for j in range(m)] for i in range(m)]
    assert sum(off(matmul(pt, p), eye)) <= g**2 * m, "reflectors not orthogonal"
    r = [[packed[i][j] if i <= j else Q(0) for j in range(n)] for i in range(m)]
    for name, got, want, size in [
        ("QR residual", matmul(p, r), a, a),
        ("formed Q", q, p, eye),
        ("Q'B", qtb, matmul(pt, b), b),
    ]:
        for j, (e, col) in enumerate(zip(off(got, want), zip(*size))):
            assert e <= 2 * g**2 * sum(x * x for x in col) + 2 * floor, f"{name} exceeds rounding bound in column {j}"


def solve_error(left, right, growth, error):
    """Model |b - Ax| <= D |x| + f for two triangular substitutions.

    Each substitution has |rhs - T z| <= g |T| |z| + h_T, with
    g = gamma(3n). Compose the two inequalities and add |A - W V|.
    """
    n = len(left)
    g = gamma(3 * n)
    relative = 2 * g + g * g
    delta = [[e + relative * s for e, s in zip(er, gr)] for er, gr in zip(error, growth)]
    inner = [TINY * (4 * n + abs(right[i][i])) for i in range(n)]
    floor = [
        TINY * (4 * n + abs(row[i])) + (1 + g) * sum(abs(a) * h for a, h in zip(row, inner))
        for i, row in enumerate(left)
    ]
    return delta, floor


def check_solve(a, x, b, delta, floor):
    residual = matmul(a, x)
    allowed = matmul(delta, magnitude(x))
    for i, (ax, rhs, bounds) in enumerate(zip(residual, b, allowed)):
        for j, (axij, bij, bound) in enumerate(zip(ax, rhs, bounds)):
            assert abs(axij - bij) <= bound + floor[i], (
                f"solve residual exceeds backward-error bound at row {i}, RHS {j}"
            )


def check_rcond(a, inv, estimate, delta, floor):
    """Enclose the Higham/LAPACK estimate using the exact inverse of A.

    The 1-norm of the exact inverse bounds all unit-1-norm probes from above.
    For n > 1 the estimator tries a coordinate vector and the normalized
    alternating ramp. The smallest inverse column norm and the ramp result
    therefore give lower bounds without predicting which coordinate is tried.
    """
    n = len(a)
    assert isfinite(estimate) and estimate > 0, "rcond must be finite and positive"
    anorm, invnorm = norm1(a), norm1(inv)
    if n == 1:
        probe = invnorm
    else:
        ramp = [[(-1)**i * (1 + Q(i, n - 1)) * Q(2, 3 * n)] for i in range(n)]
        smallest_column = min(sum(map(abs, col)) for col in zip(*inv))
        probe = max(smallest_column, norm1(matmul(inv, ramp)))

    # If y is the computed inverse action, the solve bound gives
    # ||y - inv v||_1 <= q ||y||_1 + absolute. Undo the estimator's power-of-two
    # RHS scaling in the underflow term. The remaining slack covers probe
    # formation, norm summation, and the final reciprocal and divisions.
    abs_inv = magnitude(inv)
    q = norm1(matmul(abs_inv, delta))
    scale = min(Q(1), anorm / 4)
    absolute = norm1(matmul(abs_inv, [[f] for f in floor])) / scale
    rounding = gamma(8 * n)
    slack = absolute + rounding * invnorm
    rcond = Q(estimate)
    assert rcond * anorm * (invnorm + slack) >= (1 - q) * (1 - rounding), (
        "rcond below inverse-norm estimator bound"
    )
    assert rcond * anorm * (probe - slack) <= (1 + q) * (1 + rounding), (
        "rcond above inverse-norm estimator bound"
    )
