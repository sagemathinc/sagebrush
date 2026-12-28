# The order in which dot, matmul, inner, vdot, tensordot and einsum add a product with a vector: OpenBLAS's dot, axpy
# and gemv kernels as NumPy 2.5.1 calls them, by strides and dtypes; values by repr
import numpy as np

rng = np.random.default_rng(20261228)
DT = [np.float64, np.float32, np.complex128, np.complex64]


def rnd(s, dt):
    x = rng.standard_normal(s) * 10. ** rng.integers(-3, 4, s)
    return (x + 1j * rng.standard_normal(s) if np.dtype(dt).kind == "c" else x).astype(dt)


def show(f):
    try:
        r = np.asarray(f())
    except Exception as e:
        return "%s: %s" % (type(e).__name__, e)
    return "%s %s %s" % (r.dtype, r.shape, r.ravel().tolist())


def vectors(label, a, b):
    print(label)
    for name, f in [("dot", np.dot), ("matmul", np.matmul), ("inner", np.inner), ("vdot", np.vdot),
                    ("tensordot", lambda a, b: np.tensordot(a, b, 1)), ("einsum", lambda a, b: np.einsum("i,i->", a, b, optimize=True))]:
        if name != "einsum" or len(a) != 1:  # (one term: multiply's, whose last digit is another matter)
            print("  ", name, show(lambda: f(a, b)))


# ---- two vectors: the kernels' block lengths and the lengths beside them; strides; operands of two dtypes
np.seterr(all="ignore")
for dt in DT:
    for n in (1, 2, 3, 4, 5, 7, 8, 9, 15, 16, 17, 31, 32, 33, 48, 67, 300):
        s, t = [(1, 1), (2, 1), (1, 3), (-1, 1), (-2, -1), (3, 2)][n % 6]
        vectors((dt.__name__, n), rnd(n, dt), rnd(n, dt))
        vectors((dt.__name__, n, s, t), rnd(3 * n, dt)[::s][:n], rnd(3 * n, dt)[::t][:n])
    for other in DT + [np.int64, np.bool_]:
        vectors((dt.__name__, other.__name__), rnd(60, dt)[::2], rnd(60, np.float64).astype(other)[::-2])
vectors("broadcast", np.broadcast_to(rnd(1, np.complex128), (21,)), rnd(21, np.complex128))
vectors("empty", np.zeros(0, complex), np.zeros(0))

# ---- infinities, NaN and signed zeros: which parts of a complex result they reach
for dt in DT:
    for n in (1, 2, 9, 17):
        for v in [np.inf, np.nan, -0.0] + ([complex(0, np.inf), complex(0, np.nan)] if np.dtype(dt).kind == "c" else []):
            a, b = np.full(n, 2.5, dt), (np.arange(n) - (1 + 2j if np.dtype(dt).kind == "c" else 1)).astype(dt)
            a[n // 2] = v
            vectors((dt.__name__, n, v), a, b)

# ---- a matrix and a vector: the matrix's layout, its strides, the vector's
for t in range(170):
    d1, d2 = DT[2 + t % 2], DT[int(rng.integers(4))] if t % 4 == 0 else DT[2 + t % 2]
    m, n = (int(v) for v in rng.integers(1, 20, 2))
    A, x = rnd((2 * m, 2 * n), d1), rnd(3 * n, d2)[::[1, 1, 2, -1][t % 4]][:n]
    A = [lambda: A[:m, :n].copy(), lambda: np.asfortranarray(A[:m, :n]), lambda: A[:m, :n], lambda: A[::2, ::2],
         lambda: A[::-1][:m, :n], lambda: np.asfortranarray(A)[:m, :n]][t % 6]()
    if t % 13 == 0:
        A = A.copy()
        A[m // 2, n // 2] = [np.inf, np.nan, -np.inf][t % 3]
    print(t, m, n, d1.__name__, d2.__name__)
    for f in (lambda: A @ x, lambda: x @ A.T, lambda: np.dot(A, x), lambda: np.dot(x, A.T), lambda: A @ x[:, None],
              lambda: np.einsum("ij,j->i", A, x, optimize=True), lambda: np.array([A, A[::-1]]) @ x):
        print("  ", show(f))
for dt, m, n in ((np.complex128, 3, 1030), (np.complex64, 3, 2054), (np.complex128, 1030, 3)):
    A = rnd((m, n), dt)
    print(m, n, show(lambda: A @ A[0]), show(lambda: A.T.copy().T @ A[0])) if n > m else print(m, n, show(lambda: (A @ A[0])[::50]))

# ---- one scales the other: a 0-d operand or a lone element; a zero scale gives zeros, whatever the other holds
for dt in DT + [np.int64]:
    v = np.array([np.inf, 1, -0.0, np.nan, 3]) if dt is not np.int64 else np.arange(5)
    v = v.astype(dt)
    for z in (0.0, -0.0, 2.0, -1.0, 1j, True, 2, np.float32(0), np.array(0, dt), np.array([2], dt), np.nan):
        print(dt.__name__, repr(z))
        for f in (lambda: np.dot(v, z), lambda: np.dot(z, v), lambda: np.dot(v[:1], z), lambda: np.dot(v[0], z), lambda: np.inner(v, z),
                  lambda: np.dot(v[:4].reshape(2, 2), z), lambda: np.dot(v[:4].reshape(2, 1, 2), z), lambda: np.dot(np.zeros((0, 3), dt), z)):
            print("  ", show(f))
for dt in (np.complex128, np.complex64):
    for m, n in ((3, 40), (40, 3), (6, 6), (1, 20), (20, 1), (17, 17), (33, 2)):
        A = rnd((m, 2 * n), dt)
        z = A[0, 1]
        for k, B in enumerate((A[:, :n].copy(), A[:, :n], A[:, ::2], np.asfortranarray(A[:, :n]), A[::-1, :n], A[:, ::2].T)):
            print(dt.__name__, m, n, k, show(lambda: np.dot(B, z)), show(lambda: np.dot(z, B)), show(lambda: np.dot(B[:, :1], z[None])))

# ---- what the products report: a zero scale does nothing, so nothing is invalid
np.seterr(all="raise")
w = np.array([np.inf, 1.0])
for f in (lambda: np.dot(w, 0.0), lambda: np.dot(w, [0.0]), lambda: np.inner(w, 0.0), lambda: np.dot(0j, w), lambda: w @ [0.0, 1.0],
          lambda: np.vdot(w, [0.0, 1.0]), lambda: np.dot(w, 2.0), lambda: np.dot(np.array([1e308]), 1e10), lambda: np.dot([1e308, 1.0], 1e10)):
    print(show(f))
