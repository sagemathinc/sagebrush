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
print(show(lambda: np.dot([[np.inf], [1.0]], [0.0])), show(lambda: np.dot([np.inf, 1 + 1j], [1 - 1j, 1])), show(lambda: np.dot([1 + 1e-300j, 1], 1 + 1e-300j)),
      show(lambda: np.inner([1 + 1e-300j, 1], 1 + 1e-300j)), show(lambda: np.dot([complex(np.inf, 1), 1], np.array(2.0))))


def reports(f):
    out = []
    for k in ("over", "under", "invalid"):
        with np.errstate(all="ignore"):
            with np.errstate(**{k: "raise"}):
                try:
                    f()
                except FloatingPointError as e:
                    out.append(str(e))
    return out


# (the sums in the kernels' order: 1e308 + 1e308 meets -1e308 -1e308 in one order, and overflows in the other)
for x in (np.ones(8)[::2], np.ones(4), np.ones(8)[::-2]):
    for v in ([1e308, 1e308, -1e308, -1e308], [1e308, -1e308, 1e308, -1e308], [1e308, 1e308, 1e308, -1e308]):
        for y in (x, x.astype(complex), np.array([x, x])):
            print(reports(lambda: np.dot(y, v)), reports(lambda: np.matmul(y, v)))
SPECIAL = {"d": [1e308, -1e308, 1.7e308, 1e200, 1e-200, 1e-308, 5e-324, 1e-160, 1e160, 0.0, -0.0, 1.0, -1.0, 3.0, np.inf, -np.inf, np.nan],
           "f": [3e38, -3e38, 1e38, 1e30, 1e-30, 1e-38, 1e-45, 1e-20, 1e20, 0.0, -0.0, 1.0, -1.0, 3.0, np.inf, -np.inf, np.nan]}


def special(shape, dt):
    v = np.array(SPECIAL["d" if dt in (np.float64, np.complex128) else "f"])
    lo, hi = [(0, 17), (0, 14), (0, 4), (4, 14), (9, 14), (11, 16)][rng.integers(0, 6)]
    x = np.zeros(shape, np.result_type(dt, np.complex64))
    for part in (x.real, x.imag) if np.dtype(dt).kind == "c" else (x.real,):
        part[...] = np.where(rng.random(shape) < 0.5, 1.0, v[rng.integers(lo, hi, shape)])
    return (x if np.dtype(dt).kind == "c" else x.real).astype(dt)


np.seterr(all="ignore")
for t in range(700):
    dt = DT[t % 4]
    n, s, q = int(rng.choice([1, 2, 3, 4, 5, 8, 17, 34])), int(rng.choice([1, 1, 2, -1])), int(rng.choice([1, 1, 2, -1]))
    a, b, z, A = special(2 * n, dt)[::s][:n], special(2 * n, dt)[::q][:n], special((), dt), special((int(rng.integers(1, 5)), int(rng.integers(1, 5))), dt)
    print(t, dt.__name__, n, s, q, reports(lambda: np.dot(a, b)), reports(lambda: np.inner(b, a)), reports(lambda: np.dot(a, z)), reports(lambda: np.dot(A, z)),
          reports(lambda: np.dot(a[:, None], b[:1])))

# ---- matmul's dtype= and casting= (and einsum's) keep the strides of an operand of that dtype; one cast is a copy
b = np.array([1e16, 1.0, -1e16] + [0.0] * 13)
for a in (np.ones(16)[::-1], np.ones(32)[::2], np.ones(16, np.float32)[::-1], np.ones(16, int)[::-1], np.ones((2, 16))[:, ::-1]):
    for dt in (np.float64, np.complex128, np.complex64):
        for c in ("no", "safe", "same_kind", "unsafe"):
            print(dt.__name__, c, show(lambda: np.matmul(a, b, dtype=dt, casting=c)))
    if a.ndim == 1:
        print(show(lambda: np.matmul(a, b)), show(lambda: np.einsum("i,i", a, b, casting="safe", optimize=True)), show(lambda: np.einsum("i,i", a, b, dtype=complex, casting="unsafe", optimize=True)))

# ---- vdot of lone elements: the second one's stride chooses the loop
forms = [lambda x: x, lambda x: x[::-1], lambda x: np.broadcast_to(x[0], (1,)), lambda x: np.repeat(x, 2)[::2]]
for f in forms:
    for g in forms:
        for v in (np.array([np.inf]), np.array([np.inf + 0j])):
            print(np.vdot(f(v), g(np.array([1 + 1j]))), np.vdot(f(np.array([1 + 1j])), g(v)))

# ---- a scaled array is an array of its own, C-contiguous; a lone product rounds each operation; a reversed operand
for r in (np.dot([1j, 2j], 2.0), np.inner([1j, 2j], 2.0), np.dot(np.ones((2, 3)).T, 2.0), np.dot(np.ones((2, 3), complex).T, 2.0), np.dot(np.ones((3, 1), complex), 2.0)):
    print(r.flags.owndata, r.base is None, r.strides)
for dt in DT:
    u = np.array([1.1 + 1.1j]).astype(dt) if np.dtype(dt).kind == "c" else np.array([1.1], dt)
    for x, y in ((u, u[0]), (u[0], u), (u[0], u[0]), (u.reshape(1, 1), u[0]), (np.asarray(u[0]), np.asarray(u[0])), (-u, 0.0)):
        print(dt.__name__, show(lambda: np.dot(x, y)), show(lambda: np.inner(x, y)))
    x = rnd(40, dt)
    print(show(lambda: np.dot(x[::-1], x[3])), show(lambda: np.dot(x[::-2], x[3])))
