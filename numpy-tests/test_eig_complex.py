# np.linalg.eig of complex matrices (#3883): eigenvalues and right eigenvectors as NumPy's (LAPACK's zgeev: unit
# 2-norm columns, each with its largest entry real), stacks, complex64, empty and refused input.
# (Values are rounded: they are not computed by LAPACK here.)
import numpy as np


def r(a, n=8):
    # (rounded, -0.0 made 0.0)
    a = np.asarray(a)
    return repr(np.round(a.real, n) + 0 + 1j * (np.round(a.imag, n) + 0))


def show(a):
    try:
        w, v = np.linalg.eig(a)
    except Exception as e:
        print("  %s: %s" % (type(e).__name__, e))
        return
    print(" ", w.dtype, v.dtype, w.shape, v.shape)
    print(" ", r(w))
    print(" ", r(v))
    a = np.asarray(a)
    if a.size:
        # (A v = v diag(w))
        print("  residual small:", bool(np.max(np.abs(a @ v - v * w[..., None, :])) < 1e-6 * max(1.0, np.max(np.abs(a)))))


rng = np.random.default_rng(3883)
cases = [
    np.array([[1j, 0], [0, 2j]]),
    np.array([[1 + 2j, 3 - 1j, 0.5], [2j, -1, 4 + 1j], [1, 1j, 2 - 3j]]),
    np.array([[1j, 1], [0, 1j]]),
    np.array([[2 + 0j, 1], [1, 2]]),
    np.array([[1 + 1j, 2], [3, 4]], dtype=np.complex64),
    # (upper triangular, and one whose balancing isolates eigenvalues and scales)
    np.array([[1j, 2, 3], [0, 2, 1 - 1j], [0, 0, -1j]]),
    np.array([[1 + 1j, 0, 0, 0], [5, 2j, 1e4, 0], [3, 1e-4, 3, 0], [1, 2, 3, 4 - 1j]]),
    # (a matrix scaled out of range, and a stack)
    np.array([[1 + 2j, 3], [4j, 5]]) * 1e290,
    rng.standard_normal((6, 6)) + 1j * rng.standard_normal((6, 6)),
    rng.standard_normal((2, 3, 3)) + 1j * rng.standard_normal((2, 3, 3)),
    # (defective and nearly so: back-substitution through tiny diagonal differences, scaled so it doesn't overflow)
    np.array([[0, 1, 0], [0, 0, 1], [0, 0, 0]], dtype=np.complex64),
    np.array([[0, 1j, 0], [0, 1e-200, 1], [0, 0, 2e-200]]),
    np.array([[0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1], [0, 0, 0, 0]], dtype=complex),
    # (x scaled only where it would overflow: tiny entries kept; and a scaled Jordan block)
    np.array([[1e-250, 1, 0, 0], [0, 2e-250, 0, 1e-250], [0, 0, 3e-250, 1], [0, 0, 0, 0]], dtype=complex),
    1e130 * np.eye(2, k=1, dtype=complex),
    np.zeros((0, 0), dtype=complex),
    np.zeros((2, 0, 0), dtype=complex),
    np.array([1j, 2j]),
    np.array([[1j, 2, 3], [4, 5, 6]]),
    np.array([[1j, np.nan], [0, 1]]),
]
for a in cases:
    print(np.asarray(a).shape, np.asarray(a).dtype)
    show(a)
print(r(np.linalg.eigvals(cases[1])))


class Logged:
    # (an array-like whose conversions are counted: NumPy's eig converts its input once)
    def __init__(self, a):
        self.a, self.calls = a, 0

    def __array__(self, dtype=None, copy=None):
        self.calls += 1
        return self.a


for a in (np.array([[2.0, 1.0], [1.0, 2.0]]), np.array([[2j, 1], [1, 2]])):
    x = Logged(a)
    print(r(np.linalg.eig(x)[0]), x.calls)


# (the zero eigenvalue's vector of a matrix with tiny entries: its second row's equation, (2 v1 + v3) / h = 0)
h = 1e-250
w, v = np.linalg.eig(np.array([[h, 1, 0, 0], [0, 2 * h, 0, h], [0, 0, 3 * h, 1], [0, 0, 0, 0]], dtype=complex))
print(r(v[:, 3] / np.array([1, h, 1, h])), r((2 * v[1, 3] + v[3, 3]) / h))
# (an empty stack of large matrices: nothing to compute, no working memory needed)
w, v = np.linalg.eig(np.empty((0, 20_000_000, 20_000_000), dtype=complex))
print(w.shape, v.shape, w.dtype, v.dtype)
