# numpy.linalg.svd and scipy.linalg.svd of complex and of large matrices, which the kernel of engine/algo-linear-svd-dense
# decomposes, against NumPy 2.5.1 and SciPy 1.18.1, whose output is linear_svd_dense.expected.  (The part at the end runs in
# Sagebrush alone; its lines are the same by definition.)
import numpy as np
from scipy import linalg

rng = np.random.default_rng(5)
adjoint = lambda x: np.conj(np.swapaxes(x, -1, -2))


def good(a, u, s, vh):
    """u and vh unitary and u s vh = a, to a small multiple of the rounding"""
    a = np.asarray(a)
    k, eps = s.shape[-1], 1e-5 if s.dtype == np.float32 else 1e-13
    top = float(s.max()) if s.size else 1.0
    off = [abs(x - np.eye(x.shape[-1])).max() for x in (adjoint(u) @ u, vh @ adjoint(vh)) if x.size]
    if a.size:
        off.append(abs((u[..., :k] * (s / top)[..., None, :]) @ vh[..., :k, :] - a / top).max())
    return bool(max(off, default=0) < eps * max(a.shape))


def show(tag, a, f=np.linalg.svd, **options):
    u, s, vh = f(a, **options)
    # (what should be 0 isn't the same number everywhere, nor are its vectors the same)
    kept = s > 1e-13 * s.max() if s.size else s > 0
    signs = np.sign(u.real[..., 0, :s.shape[-1]])[kept][:4].tolist() if s.size else []
    print(tag, u.dtype, s.dtype, vh.dtype, u.shape, s.shape, vh.shape, good(a, u, s, vh), ["%.5g" % x for x in np.where(kept, s, 0).ravel()[:4]], signs)


def said(tag, f):
    try:
        print(tag, f())
    except Exception as e:
        print(tag, type(e).__name__, e)


def cplx(*shape):
    return rng.normal(size=shape) + 1j * rng.normal(size=shape)


# complex ones of every shape and kind
for m, n in ((1, 1), (1, 4), (4, 1), (2, 2), (5, 3), (3, 5), (7, 3), (30, 30), (45, 20)):
    a = cplx(m, n)
    show(f"complex {m} x {n}", a)
    show(" thin", a, full_matrices=False)
    print(" values", ["%.5g" % x for x in np.linalg.svdvals(a)[:3]], "%.5g" % np.linalg.cond(a), "%.5g" % np.linalg.cond(a, -2), abs(a @ np.linalg.pinv(a) @ a - a).max() < 1e-12)
a = cplx(4, 3)
show("complex64", a.astype(np.complex64))
show("Fortran order", np.asfortranarray(a))
show("strided", np.repeat(np.repeat(a, 2, 0), 3, 1)[::-2, ::3])
show("list", [[1j, 2], [3, 4]])
show("stack", cplx(2, 3, 4, 2))
show("huge", a * 1e300)
show("small", a * 1e-300)
show("graded", a * 10.0 ** -np.arange(0, 24, 8))
show("rank one", np.outer(a[:, 0], a[0]))
for shape in ((3, 0), (0, 2), (0, 2, 3), (2, 0, 3)):
    show(f"empty {shape}", np.zeros(shape, complex))
    show(" thin", np.zeros(shape, complex), full_matrices=False)
a = cplx(4, 4)
a.flags.writeable = False
u, s, vh = np.linalg.svd(a, hermitian=True)
low = np.tril(a, -1)
print("hermitian", good(low + adjoint(low) + np.diag(a.diagonal().real), u, s, vh), ["%.5g" % x for x in s])
said("one dimension", lambda: np.linalg.svd(np.array([1j, 2])))
said("not square", lambda: np.linalg.svd(cplx(2, 3), hermitian=True))
said("NaN", lambda: np.linalg.svd(np.array([[np.nan, 1j], [1, 2]])))
said("infinity, values", lambda: np.linalg.svdvals(np.array([[np.inf, 1j], [1, 2]])))

# large real ones: the signs too are NumPy's
show("260 x 4", rng.normal(size=(260, 4)))
show("4 x 260", rng.normal(size=(4, 260)))
show("float32", rng.normal(size=(255, 3)).astype(np.float32))
show("integers", rng.integers(-9, 9, (3, 250)))
print("values", ["%.8g" % x for x in np.linalg.svdvals(rng.normal(size=(320, 311)))[[0, 1, -1]]])
for driver in ("gesdd", "gesvd"):
    show(driver, rng.normal(size=(300, 120)), linalg.svd, lapack_driver=driver)
    show(driver + " complex", cplx(36, 40), linalg.svd, lapack_driver=driver, full_matrices=False)
b = rng.normal(size=(260, 5))
b[7, 2] = np.nan
said("large, NaN", lambda: np.linalg.svd(b))

# the kernel's memory: a call is refused before it starts or not at all.  In a new instance each time, with no more than
# the need it states; and which matrices it is asked for
# small singular values that divide and conquer loses (NumPy and SciPy give some 1e-17 with vectors): each to its own digits
for shape in ((400, 400), (120, 300), (300, 20), (520, 520)):
    A = np.eye(*shape)
    A[0, 0], A[0, 1] = 1e-20, 1
    out = [f(A, full)[1][-1] for f in (np.linalg.svd, linalg.svd) for full in (True, False)]
    u, s, vh = np.linalg.svd(A)
    k = min(shape)
    print("small", shape, ["%.12g" % x for x in out], "%.12g" % np.linalg.svdvals(A)[-1], bool(abs(u.T @ u - np.eye(shape[0])).max() < 1e-13),
          bool(abs(vh @ vh.T - np.eye(shape[1])).max() < 1e-13), bool(abs((u[:, :k] * s) @ vh[:k] - A).max() < 1e-13))
A = np.diag(10.0 ** -np.arange(60)) + 0j
A[0, 1] = 1j
print("small, complex", "%.12g" % (np.linalg.svd(A)[1][-1] / 1e-59))
low = np.tril(np.ones((330, 330)))
print("hermitian reads the lower triangle:", np.allclose(np.linalg.svd(low, hermitian=True)[1][:2], [330, 0], atol=1e-10), np.allclose(np.linalg.svd(low, compute_uv=False, hermitian=True)[:2], [330, 0], atol=1e-10))

try:
    import _algos, _skltree
except ImportError:
    late, asked = 0, [True, True, True, False, False]
else:
    from _packs import linear_svd_dense as side
    late = 0
    for count, m, n, c, vectors, qr in ((1, 1, 1, 0, 0, 0), (1, 200, 180, 0, 1, 0), (1, 299, 173, 1, 2, 0), (1, 226, 37, 1, 2, 0), (5, 72, 91, 0, 2, 0), (5, 45, 10, 0, 2, 0),
                                        (5, 53, 11, 1, 2, 1), (1, 1000, 50, 0, 2, 0), (1, 20000, 12, 0, 1, 0), (1, 12, 5000, 1, 1, 0), (2, 94, 51, 0, 0, 0), (1, 130, 129, 1, 1, 1)):
        x, numbers = np.ones((count, m, n * (1 + c))) + 1e-15 * rng.normal(size=(count, m, n * (1 + c))), (count, m, n, c, vectors, qr)
        # (an instance whose kernel refused its arguments is given up, and stays charged: so the bound is found after that)
        try:
            _algos.call("linear", "svd-dense", (x[0, 0, :1],), (2, 2, 2, 0, 0, 0))
        except SystemError:
            pass
        below, enough = 0, 2 ** 28
        while enough - below > 65536:
            middle = (below + enough) // 2
            _skltree._test_bound(middle)
            try:
                _algos.room("linear", "svd-dense", (x.size,), numbers)
                enough = middle
            except MemoryError:
                below = middle
        _skltree._test_bound(enough)
        try:
            _algos.call("linear", "svd-dense", (x,), numbers)
        except MemoryError as e:
            late += 1
        _skltree._test_bound(None)
    calls, real = [], side.decompose
    side.decompose = lambda *a: (calls.append(1), real(*a))[1]
    asked = []
    for f in (lambda: np.linalg.svd(np.ones((250, 2))), lambda: np.linalg.svdvals(np.ones((320, 320))), lambda: linalg.svd(np.ones((250, 200)), False),
              lambda: np.linalg.svd(np.ones((249, 2))), lambda: linalg.svd(np.ones((40, 40)))):
        calls.clear()
        f()
        asked.append(bool(calls))
    side.decompose = real
print("refused after the start:", late)
print("the kernel is asked:", asked)
