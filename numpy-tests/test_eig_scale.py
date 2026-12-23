# The eigenvalue functions on matrices with very small and very large entries: the answers scale with the matrix
import numpy as np

S = np.array([[2, 0, .5], [0, 3, 1], [.5, 1, 4]])
G = np.array([[1., 2, 0], [-3, 1, 4], [.5, 0, 2]])
rng = np.random.default_rng(5)
X = rng.normal(size=(30, 30))


def digits(x):
    return [f"{t:.9f}" for t in np.asarray(x).tolist()]


def order(w):
    return w[np.lexsort((np.round(w.imag, 6), np.round(w.real, 6)))]


for e in (-300, -160, 160, 300):
    s = float(f"1e{e}")
    for uplo in "LU":
        w, v = np.linalg.eigh(S * s, UPLO=uplo)
        print(e, uplo, digits(w / s), np.allclose(S @ v, v * (w / s), atol=1e-12), np.allclose(v.T @ v, np.eye(3), atol=1e-12))
    print(digits(np.linalg.eigvalsh(S * s) / s), np.allclose(np.linalg.eigvalsh((X + X.T) * s) / s, np.linalg.eigvalsh(X + X.T)))
    w, v = np.linalg.eig(G * s)
    w = w / s
    print([(f"{z.real:.9f}", f"{z.imag:.9f}") for z in order(w).tolist()], np.allclose(G @ v, v * w, atol=1e-12))
    print(np.allclose(order(np.linalg.eigvals(X * s) / s), order(np.linalg.eigvals(X))))
    w, v = np.linalg.eig(np.triu(X) * s)
    print(np.allclose(w / s, np.diag(X)), np.isfinite(v).all(), np.allclose(np.linalg.norm(v, axis=0), 1))
    print(np.linalg.eigvalsh(np.stack([S, S * s, S]))[[0, 2]].round(9).tolist())

print(np.linalg.eigvalsh([[5e-324, 0], [0, 1e-323]]).tolist(), np.linalg.eigvalsh(np.zeros((2, 2))).tolist())
print(np.isnan(np.linalg.eigvalsh([[1, np.nan], [np.nan, 2]])).all(), digits(np.linalg.eigvals([[0, 1e300], [-1e300, 0]]).imag / 1e300))
