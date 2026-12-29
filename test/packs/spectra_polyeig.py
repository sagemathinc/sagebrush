# Eigenvalues of matrix polynomials (engine/algo-spectra-polyeig) and MATLAB's polyeig.  The numbers of the first part are
# those of SciPy 1.18.1 (scipy.linalg.eig on a companion pencil, each part of a problem scaled where it needs that) and of the
# definition of the condition number, computed with NumPy 2.5.1's svd.
import numpy as np
from _packs import spectra_polyeig as pack


def number(v):
    v = complex(v)
    if abs(v) == np.inf:
        return "inf"
    re, im = (0.0 if abs(x) < 1e-11 * abs(v) else x for x in (v.real, v.imag))
    return f"{re:.8g}" + (f"{im:+.8g}j" if im else "")


def show(name, *a):
    r = pack.solve(a, True)
    print(name, " ".join(number(v) for v in r.z))
    print("   condition", " ".join(f"{s:.6g}" for s in r.condition))
    return r


rng = np.random.RandomState(5)
draw = lambda n, d: [rng.randint(-9, 10, (n, n)) / 4 for _ in range(d + 1)]
# the quadratic problem on polyeig's page of MATLAB's documentation
K = np.array([[-7, 2, 4, 0], [2, -4, 2, 0], [4, 2, -9, 3], [0, 0, 3, -3]])
C = np.array([[0.4, 0, -0.3, 0], [0, 0, 0, 0], [-0.3, 0, 0.5, -0.2], [0, 0, -0.2, 0.2]])
M = np.diag([3, 1, 3, 1])
show("quadratic", K, C, M)
show("roots", [[24]], [[-50]], [[35]], [[-10]], [[1]])
show("linear", *draw(4, 1))
show("cubic", *draw(3, 3))
A = [x + 1j * y for x, y in zip(draw(3, 2), draw(3, 2))]
show("complex", *A)
# A2 singular, and A0: a simple infinite eigenvalue, and 0
B = draw(3, 2)
B[2][:, 1] = 0
B[0][2] = 0
show("ends", *B)
# coefficients far apart in size: SciPy loses these without scaling
show("far apart", *(a * 2.0 ** (45 * i) for i, a in enumerate(draw(2, 3))))
# eigenvalues of sizes 1e-9, 1 and 1e9: strong damping
D = np.diag([1.0, 2.0])
show("damped", D, 1e9 * np.eye(2), np.eye(2))

# ---- what only the pack promises
r = pack.solve([K, C, M], True)
P = lambda a, r: max(np.linalg.norm(sum(z ** i * c for i, c in enumerate(a)) @ x) for z, x in zip(r.z, r.x.T) if abs(z) < np.inf)
print("residual", P([K, C, M], r) < 1e-13, np.allclose(np.linalg.norm(r.x, axis=0), 1, atol=1e-14), r.x.shape, r.error < 1e-14, tuple(r)[4:])
q = pack.solve(draw(4, 2))
i = [k for k in range(8) if q.z[k].imag]
print("pairs", len(i), all(q.z[k] == q.z[k + 1].conjugate() and (q.x[:, k] == q.x[:, k + 1].conj()).all() for k in i[::2]), q.condition)
same = lambda b: all((x == y).all() for x, y in zip(pack.solve(b, True)[:3], r[:3]))
wide = np.zeros((8, 12))
wide[::2, ::3] = K
only = C.copy()
only.flags.writeable = False
print("inputs", same([K.tolist(), C.tolist(), M.tolist()]), same([K.astype(np.float32), only, M.astype(np.int8)]), same([wide[::2, ::3], np.asfortranarray(C), M + 0j]))
print("empty", [x.shape for x in pack.solve([np.zeros((0, 0))] * 3, True)[:3]])
print("singular", pack.solve([[[1, 2], [2, 4]], [[1, 0], [2, 0]]]).singular)
print("blind", pack.solve([np.eye(2), [[0, 1], [0, 0]], np.zeros((2, 2)), np.zeros((2, 2))]).blind)
for a in ([[[0.0]], [[0.0]]], [[[np.nan]], [[1.0]]], [[[1.0]], [[1j * np.inf]]], [[[1e-300]], [[1e300]], [[1e-300]]]):
    try:
        print(pack.solve(a))
    except ValueError as e:
        print("ValueError", e)

# a call that starts is never refused halfway, at the least bound of memory that lets it start
import _algos, _skltree
halfway = 0
for n, d, pairs, both, far in [(1, 2, 0, 0, 0), (22, 4, 0, 0, (19, 27, 53, 52, 18)), (28, 3, 0, 0, 200), (35, 3, 0, 1, 900), (15, 29, 0, 1, 0), (60, 2, 1, 1, 60), (90, 1, 0, 1, 0), (12, 8, 1, 0, 200), (40, 2, 0, 0, 900), (2, 40, 0, 1, 10)]:
    a = np.round(rng.standard_normal((d + 1, n, n)) * 3) * 2.0 ** np.round(far if type(far) is tuple else far * rng.rand(d + 1))[:, None, None]
    a[[0, d], :, n // 2:] = 0
    a = (a * (1 + 1j) if pairs else a) * 1.0
    low, high = 1 << 20, 1 << 30
    while high - low > 65536:
        _skltree._test_bound((low + high) // 2)
        try:
            _algos.room("spectra", "polyeig", (a.size * (1 + pairs),), (n, d, pairs, both))
            high = (low + high) // 2
        except MemoryError:
            low = (low + high) // 2
    _skltree._test_bound(high)
    try:
        pack.solve(list(a), bool(both))
    except MemoryError:
        halfway += 1
    except ValueError:
        pass
_skltree._test_bound(None)
print("refused after the start:", halfway)

# MATLAB's function (its arrays are stored by columns: transposed here)
import _matlab as m
polyeig = m._B["polyeig"].call


def matlab(outputs, *a):
    try:
        got = polyeig(outputs, list(a))
    except m.MatlabError as e:
        return print("error:", e)
    for v in got if outputs > 1 else [got]:
        v = np.atleast_2d(v)
        print("  ", m.class_(v), v.T.shape, *map(number, v.reshape(-1)))


S = np.array([[2.0, 1.0], [1.0, 3.0]])
matlab(3, S)                                    # eig's, with condition numbers
matlab(3, np.array([[1.0, 3.0], [2.0, 4.0]]), -np.eye(2))
matlab(3, np.array([[0.0, -1.0], [1.0, 0.0]]))  # complex eigenvalues of polyeig(A)
matlab(3, np.array([[1.0, 2.0], [0.0, 3.0]]).T)   # not symmetric: the left vectors aren't the right ones
H = rng.standard_normal((9, 9)) + 1j * rng.standard_normal((9, 9))
e = polyeig(1, [H + H.conj().T])                # Hermitian: real
print("Hermitian", m.class_(e), e.dtype, np.allclose(np.sort(e.reshape(-1)), np.linalg.eigvalsh(np.block([[(H + H.conj().T).real, -(H + H.conj().T).imag], [(H + H.conj().T).imag, (H + H.conj().T).real]]))[::2], atol=1e-12))
matlab(2, np.array([[6.0]], np.float32), -5.0, 1.0)
matlab(3, np.zeros((0, 0)), np.zeros((0, 0)))
matlab(1)
matlab(4, 1.0, 1.0)
matlab(1, S, 1.0)
matlab(1, np.zeros((3, 2)), np.zeros((3, 2)))
matlab(1, np.nan, 1.0)
matlab(1, 0.0, 0.0)
matlab(1, True, 1.0)
polyeig(1, [np.array([[1.0, 2.0], [2.0, 4.0]]), np.array([[1.0, 2.0], [0.0, 0.0]])])
print(m._lastwarn[1])
