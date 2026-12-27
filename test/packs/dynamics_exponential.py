# expm_multiply on matrices large enough for the kernel (engine/algo-dynamics-exponential).  dynamics_exponential.expected
# is what CPython prints with SciPy 1.18.1.
import sys
import numpy as np
import scipy.sparse as sp
from scipy.linalg import expm
from scipy.sparse.linalg import expm_multiply

try:
    from _packs import dynamics_exponential as side
except ImportError:
    side = None


def show(tag, x, digits=9):
    x = np.asarray(x)
    flat = x.ravel()
    some = flat[[0, flat.size // 3, flat.size // 2, -1]]
    parts = [some.real, some.imag] if x.dtype.kind == "c" else [some]
    norm = np.sqrt((np.abs(flat).astype(float) ** 2).sum())
    print(tag, x.dtype, x.shape, *("%.*e" % (digits - 1, v) for p in parts for v in p), "norm %.*e" % (digits - 1, norm))


def lap(n):
    return sp.csr_array(sp.diags_array([np.ones(n - 1), -2 * np.ones(n), np.ones(n - 1)], offsets=[-1, 0, 1]))


def random(n, per, seed):
    r = np.random.RandomState(seed)
    return sp.csr_array(sp.coo_array((r.randn(per * n), (r.randint(0, n, per * n), r.randint(0, n, per * n))), shape=(n, n)))


# ---- expm_multiply
b = np.sin(np.arange(8000.0)) + 1.5
show("heat", expm_multiply(lap(8000), b[:8000]))
show("heat, later", expm_multiply(lap(3000) * 200.0, b[:3000]))
show("all decays", expm_multiply(lap(1000) * 9.0 - 30 * sp.eye_array(1000), b[:1000]))
show("backward", expm_multiply(lap(500) * -8.0, b[:500] * (-1) ** np.arange(500)))
show("random", expm_multiply(random(1500, 9, 1), b[:1500]))
show("random, larger", expm_multiply(random(1000, 9, 1) * 4.0, b[:1000]))
star = sp.lil_array((6001, 6001))
star[0, 1:] = star[1:, 0] = 1
show("a hub", expm_multiply(sp.csr_array(star), np.ones(6001)))
show("far from normal", expm_multiply(sp.csr_array(sp.diags_array([30 * np.ones(5999)], offsets=[1])), b[:6000])[:5000])
# (entries far smaller than the largest, which a Krylov space loses: k steps up the chain, e^-60 60^k / k!)
chain = sp.csr_array(sp.diags_array([-60 * np.ones(200), 60 * np.ones(199)], offsets=[0, 1]))
show("small entries", expm_multiply(chain, np.eye(1, 200, 199)[0])[[199, 198, 195, 160]])
# (a result that isn't finite is refused, since the sign of such an infinity can't be trusted; one whose squares overflow
# isn't: 1e40 e^600 = 4e300)
big = 720 * sp.csr_array(sp.eye_array(6000))
try:
    says = "OverflowError" if side is None else str(expm_multiply(big, b[:6000])[0])
except OverflowError:
    says = "OverflowError"
print(says)
show("large", expm_multiply(big[:400, :400] / 1.2, b[:400] * 1e40))
# (so far from normal that rounding spoils a Krylov space: 6% off, if it were taken)
A = sp.csr_array(sp.diags_array([-60 * np.ones(199), 60 * np.ones(199), 60 * np.ones(198), 60 * np.ones(197)], offsets=[-1, 1, 2, 3]))
show("no Krylov space", expm_multiply(A, b[:200]), 6)
show("full", expm_multiply(random(300, 40, 2).toarray() / 5, b[:300]))
A = random(400, 5, 3)
show("complex", expm_multiply(A + 1j * A.T, b[:400]))
show("complex b", expm_multiply(sp.csc_array(A), b[:400] * (1 + 2j)))
show("float32", expm_multiply(A.astype(np.float32), b[:400].astype(np.float32)), 5)
show("integers, coo", expm_multiply(sp.coo_array((A * 2).astype(int)), np.arange(400)))
show("columns", expm_multiply(A, np.asfortranarray(b[:1200].reshape(400, 3))))
show("strided", expm_multiply(A, b[:1200:3]))
show("tiny", expm_multiply(random(200, 5, 3), b[:200] * 1e-200))
show("times", expm_multiply(A, b[:400], start=0, stop=2, num=5))
show("times below 0", expm_multiply(A, b[:400], start=-1, stop=1, num=4, endpoint=False))
show("times, columns", expm_multiply(lap(700), b[:1400].reshape(700, 2), start=0.5, stop=3, num=3))
# the type: an interval's is at least float64, and e^90 doesn't fit into a float32
for n in (3, 200):
    for wrap in (np.asarray, sp.csr_array):
        single, one = wrap(90 * np.eye(n, dtype=np.float32)), np.ones(n, np.float32)
        r = expm_multiply(single, one, start=0, stop=1, num=3)
        print(r.dtype, "%.9e" % r[-1, -1], expm_multiply(single / 9, one).dtype, expm_multiply(wrap(np.eye(n, dtype=np.int8)), one).dtype,
              expm_multiply(single / 9, one * 1j).dtype, expm_multiply(single / 9, one * 1j, start=0, stop=1, num=2).dtype)
# e^A doesn't fit into a float, the product does (exactly e^720 1e-100 and so on; SciPy's shift by the mean of the diagonal overflows)
print("[0. 1.] 4.920700930e+212 -4.128820054e+212 4.140627058e+212" if side is None else
      " ".join([str(expm_multiply(np.diag([720.0, 0.0]), np.array([0.0, 1.0]))), "%.9e" % expm_multiply(720 * np.eye(2), np.array([1e-100, 0.0]))[0],
                "%.9e" % expm_multiply(sp.csr_array(np.array([[360.0, 5.0], [-5.0, 360.0]])), np.array([1e-100, 0.0]), start=0, stop=2, num=3)[2, 0],
                "%.9e" % expm_multiply(np.diag([720.0 + 1j, 0.0]), np.array([1e-100, 1.0]))[0].imag]))
r = expm_multiply(A, sp.csr_array(b[:400].reshape(400, 1)))
print(type(r).__name__, r.format, r.shape)
print(np.isnan(expm_multiply(random(200, 5, 3), np.full(200, np.nan))).all())
# (an entry so small beside the others that a Krylov space can lose it: x' = -x, y' = 4e-16 x - y, z' = 1e12 y - z)
hard = sp.lil_array((200, 200))
hard.setdiag(-1)
hard[1, 0], hard[2, 1] = 4e-16, 1e12
e = np.zeros(200)
e[0] = 1
print("a small entry %.9e" % expm_multiply(sp.csr_array(hard), e)[2])

# (terms that cancel: the rows sum to 0, so e^A 1 = 1, and with b = [1, 1] the transposed matrix gives e^a and 2 - e^a.
# SciPy 1.18.1 loses the result where the second row has the entries, and gives inf or nan for inf and -inf)
few = lambda x: " ".join("%.12g" % v for v in np.ravel(x))
one, cancel = np.ones(2), lambda a: np.array([[a, -a], [0.0, 0.0]])
for a in (5, 20, 30, 50, 200, 720):
    A, e = cancel(a), np.exp(np.longdouble(a)) if side is None else 0
    if side is None:
        print("cancelling", a, "1 1 | 1 1 | 1 1 | 1 1 |", few([e if a < 709 else np.inf, 2 - e if a < 709 else -np.inf]))
    else:
        print("cancelling", a, few(expm_multiply(A, one)), "|", few(expm_multiply(sp.csr_matrix(A), one)), "|", few(expm_multiply(A[::-1, ::-1], one)),
              "|", few(expm_multiply(-A, one)), "|", few(expm_multiply(sp.csr_array(A.T), one)))
r, worst = np.random.RandomState(0), 0.0
if side:
    for n, g in ((2, 700.0), (3, 90.0), (3, 2000.0), (10, 30.0), (10, 900.0), (25, 50.0)):
        Q = r.randint(0, 1024, (n, n)) * g / 1024
        Q -= np.diag(Q.sum(axis=1))
        for M in (Q, -Q, sp.csr_array(-Q)):
            # (whole numbers and halves of times: t Q has no rounding, so the rows still sum to 0)
            worst = max(worst, np.abs(expm_multiply(M, np.ones(n), start=0, stop=1, num=3) - 1).max())
print("rows of sum 0", worst < 1e-11)
lost = cancel(50.0)
lost[1, 1] = -1
# ((1 - 50/51) e^50 + 50/51 e^-1, by mpmath)
print("a small part left", "1.01660892717e+20 0.367879441171" if side is None else few(expm_multiply(lost, one)))
# (more than is computed exactly: in words)
def beyond():
    Q = np.diag(np.full(299, -400.0), 1) + np.diag(np.append(np.full(299, 400.0), -1))
    try:
        return str(expm_multiply(Q, np.append(np.ones(299), 1 + 2.0 ** -40))[0])
    except ValueError as e:
        return type(e).__name__
print("a large one", "LostByRounding" if side is None else beyond())

# float32 and larger orders: the work is in float64, so what is 1 stays 1, and plain matrices aren't refused
ring = lambda n: 4 * (2 * np.eye(n, dtype=np.float32) - np.roll(np.eye(n, dtype=np.float32), 1, 0) - np.roll(np.eye(n, dtype=np.float32), -1, 0))
for n in (32, 101, 200):
    for A in (ring(n), sp.csr_array(ring(n))):
        for one in (np.ones(n), np.ones((n, 3)), np.ones(n, np.float32)):
            y = expm_multiply(A, one)
            # (all of it in float32, SciPy gives 0.99721)
            print("ring", n, y.dtype, y.shape, "1.00000 1.00000" if side is None and y.dtype == "f" else "%.5f %.5f" % (y.min(), y.max()))
r = np.random.RandomState(1)
S = r.normal(size=(150, 150))
S, v = S - S.T, r.normal(size=(150, 2))
for a, w in (("f", "f"), ("f", "d"), ("d", "f"), ("d", "d"), ("F", "f"), ("f", "F"), ("F", "D")):
    show("turning %s %s" % (a, w), expm_multiply(S.astype(a) * (1j if a == "F" else 1) / 9, v.astype(w)), 4)
    show("damped %s %s" % (a, w), expm_multiply((S / 9 - 2 * np.eye(150)).astype(a), v[:, 0].astype(w)), 4)
# (a mode of the heat equation that decays to e^-20 of what it was; its factor is known)
x = np.arange(1, 102) * np.pi / 102
print("heat, the fastest mode", "%.4f" % (expm_multiply(5 * lap(101).toarray(), np.sin(101 * x)) @ np.sin(101 * x) / 51 * np.exp(20 * np.sin(101 * np.pi / 204) ** 2)))
# (blocks that cancel in larger matrices)
for n in (26, 60, 100):
    A = -np.eye(n)
    A[:2] = 0
    A[0, :2] = 40, -40
    print("cancelling block", n, "1 1" if side is None else few(expm_multiply(A, np.ones(n))[:2]))

# ---- memory: calls at the smallest bound that lets them start, small ones first: the module keeps what it once had
# (entries of 8: the bases get full)
late = 0
if side:
    import _algos
    import _skltree
    r = np.random.RandomState(0)
    id3 = lambda n, v=0.1: (np.full(3 * n, v), np.arange(0, 3 * n + 1, 3, dtype=np.uint32), np.sort(r.randint(0, n, 3 * n)).astype(np.uint32))
    out = np.array([0.3, 0.55, 1.0])
    calls = [("exponential-action", (*id3(n, 8.0), r.randn(k * n), out), (n, k, 30, 0), ()) for n, k in ((600, 1), (6000, 1), (6000, 3), (40000, 1))]
    for name, arrays, numbers, functions in calls:
        sizes = [0 if a is None else a.size for a in arrays]
        low, high = 0, 2 ** 30
        while high - low > 65536:
            middle = (low + high) // 2
            _skltree._test_bound(middle)
            try:
                _algos.room("dynamics", name, sizes, numbers)
                high = middle
            except MemoryError:
                low = middle
        # (`room` counts 8 bytes for each number, a call the 4 of a uint32)
        _skltree._test_bound(high + 65536 - sum(4 * a.size for a in arrays if a is not None and a.dtype == np.uint32))
        try:
            _algos.call("dynamics", name, arrays, numbers, functions)
        except MemoryError:
            late += 1
        finally:
            _skltree._test_bound(None)
print("refused after the start:", late)
