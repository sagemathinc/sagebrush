"""Independent identities for sparse operations and Krylov iterations."""
import numpy as np
import scipy

sp = scipy.sparse
la = sp.linalg
norm = np.linalg.norm


def same(actual, expected):
    assert actual.shape == expected.shape
    assert actual.dtype == expected.dtype, (actual.dtype, expected.dtype)
    assert np.array_equal(actual, expected), (actual, expected)


def formats():
    d = np.array([[0., 2, 0], [3., 0, -1]])
    r, c = np.nonzero(d)
    x = np.arange(3.)
    y = np.array([4., 2.])
    right = np.arange(6.).reshape(3, 2)
    left = np.arange(8.).reshape(4, 2)
    for cls in (sp.csr_array, sp.csc_array, sp.coo_array, sp.csr_matrix, sp.csc_matrix, sp.coo_matrix):
        a = cls(d)
        assert sp.issparse(a) and not sp.issparse(d)
        assert a.nnz == len(r) and a.shape == d.shape and a.dtype == d.dtype
        same(cls((d[r, c], (r, c)), shape=d.shape).todense(), d)
        if a.format != "coo":
            same(cls((a.data, a.indices, a.indptr), shape=d.shape).toarray(), d)
        for b in (a.tocsr(), a.tocsc(), a.tocoo(), a.T.T):
            same(b.toarray(), d)
            same(b.transpose().toarray(), d.T)
            same(b @ x, d @ x)
            same(y @ b, y @ d)
            same(b.dot(right), d.dot(right))
            same(left @ b, left @ d)
        same((a + a.tocoo()).toarray(), d + d)
        same(a + d, d + d)
        same((2j * a).toarray(), 2j * d)
        same((a * 3).toarray(), d * 3)
        same((a + (-1 * a)).toarray(), np.zeros_like(d))
        same(cls((2, 0)).toarray(), np.zeros((2, 0)))
    m = sp.csr_matrix(d).todense()
    same(m * m.T, d @ d.T)
    same(m[:, 1], d[:, 1:2])
    same(m.A, d)
    for dtype in (np.bool_, np.int8, np.float32, np.complex64):
        a = d.astype(dtype)
        v = np.ones(3, dtype=dtype)
        same(sp.csc_array(a) @ v, a @ v)
    # Raw compressed input can have empty rows, stored zeros, repeats
    # and unsorted indices. A copy must preserve those stored entries.
    raw = sp.csr_array(([2, 3, 0, 1], [1, 1, 1, 0], [0, 2, 2, 4]), shape=(3, 2))
    assert raw.tocsr(copy=True).nnz == 4
    expected = np.array([[0, 5], [0, 0], [1, 0]])
    same(raw.tocsc().toarray(), expected)
    same(raw.T.toarray(), expected.T)
    for f in (lambda: sp.csr_array(([2], [0], [1, 1]), shape=(1, 1)),
              lambda: sp.coo_matrix(([1], ([-1], [1])), shape=(2, 2)),
              lambda: sp.eye(3) @ np.ones(4)):
        try:
            f()
        except ValueError:
            pass
        else:
            raise AssertionError("invalid sparse input accepted")
    dupe = sp.coo_array(([2, -2, 5, 0], ([0, 0, 1, 2], [1, 1, 0, 2])), shape=(4, 3))
    assert dupe.nnz == 4 and dupe.tocsr().nnz == 3
    same(dupe.tocsc().toarray(), dupe.toarray())
    same(dupe @ np.arange(3), dupe.toarray() @ np.arange(3))
    same(sp.identity(4, format="csc").toarray(), np.eye(4))
    same(sp.eye(3, 5, 1).toarray(), np.eye(3, 5, 1))
    t = sp.diags([-1, 2, -1], [-1, 0, 1], (5, 5))
    same(t.toarray(), 2 * np.eye(5) - np.eye(5, k=1) - np.eye(5, k=-1))
    for seed in ({"random_state": 42}, {"rng": 7}):
        r = sp.random(8, 5, density=0.25, **seed)
        assert r.nnz == 10
        same(r.toarray(), sp.random(8, 5, density=0.25, format="csr", **seed).toarray())
    same(sp.random(8, 5, 0.25, "coo", None, 42).toarray(),
         sp.random(8, 5, 0.25, random_state=42).toarray())
    generator = np.random.default_rng(7)
    pos = generator.choice(40, size=10, replace=False)
    expected = np.zeros((8, 5))
    expected[pos % 8, pos // 8] = generator.uniform(size=10)
    same(sp.random(8, 5, 0.25, rng=7).toarray(), expected)
    for f in (lambda: la.spsolve(t, x), lambda: sp.dok_array, lambda: raw.resize((2, 2))):
        try:
            f()
        except NotImplementedError as exc:
            assert "scipy.sparse" in str(exc)
        else:
            raise AssertionError("unsupported sparse operation")


def solve(method, d, truth, **kw):
    b = d @ truth
    A = sp.csr_array(d)
    rtol, atol = kw.get("rtol", 1e-10), kw.get("atol", 0.)
    kw["rtol"] = rtol
    x, info = method(A, b, **kw)
    error = norm(b - d @ x)
    assert info == 0 and error <= max(rtol * norm(b), atol), (method.__name__, info, error)
    assert x.shape == truth.shape
    return x


def decreasing(values):
    assert len(values) > 1
    for a, b in zip(values, values[1:]):
        assert b <= a + 1e-13, values


def square():
    d = np.array([[5., -1, 0], [-1, 4, 1], [0, 1, 3.]])
    truth = np.array([3., -1., 2.])
    x0 = np.ones(3)
    history = []
    solve(la.cg, d, truth, x0=x0, callback=history.append)
    errors = [truth - x for x in [x0] + history]
    decreasing([e @ (d @ e) for e in errors])
    diagonal = np.diag([2., 4., 8.])
    history = []
    solve(la.cg, diagonal, truth, M=sp.diags([0.5, 0.25, 0.125]), callback=history.append)
    assert len(history) == 1
    history = []
    solve(la.cg, d, truth, x0=truth, callback=history.append)
    assert not history
    ind = d.copy()
    ind[1, 1] = -4.
    history = []
    solve(la.minres, ind, truth, callback=history.append, check=True)
    decreasing([norm(ind @ truth - ind @ x) for x in history])
    pre = sp.diags([0.2, 0.25, 1. / 3.])
    solve(la.minres, ind, truth, M=pre, x0=x0)
    x, info = la.minres(ind, (ind - np.eye(3)) @ truth, shift=1.)
    assert info == 0 and norm(x - truth) < 1e-9
    z = d.astype(complex)
    z[0, 1], z[1, 0] = 1j, -1j
    solve(la.cg, z, truth + 1j, M=pre)
    nonsym = np.array([[6., 2., -1.], [1., 4., 1.], [0., -1., 5.]])
    # On the first BiCGSTAB step the intermediate residual is
    # orthogonal to b and the final one minimizes ||s - omega A s||.
    b = nonsym @ truth
    first = b * ((b @ b) / (b @ (nonsym @ b)))
    s = b - nonsym @ first
    t = nonsym @ s
    x, info = la.bicgstab(nonsym, b, maxiter=1)
    assert info > 0 and norm(x - first - s * ((s @ t) / (t @ t))) < 1e-12
    for method in (la.gmres, la.bicgstab):
        solve(method, nonsym, truth, x0=x0)
        solve(method, nonsym + 1j * np.eye(3), truth + 1j, M=pre)
    for method in (la.cg, la.minres, la.gmres, la.bicgstab):
        kw = {"restart": 1} if method == la.gmres else {}
        x, info = method(d, d @ truth, maxiter=1, **kw)
        assert info > 0 and norm(d @ (truth - x)) > 1e-5 * norm(d @ truth)
        x, info = method(d, np.zeros(3), x0=truth)
        assert info == 0 and norm(x) == 0
    x, info = la.bicgstab(np.zeros_like(d), truth)
    assert info < 0
    history = []
    solve(la.gmres, nonsym, truth, restart=2, callback=history.append, callback_type="x", M=pre)
    assert len(history) > 1 and history[-1].shape == truth.shape
    history = []
    x, info = la.gmres(nonsym, truth, restart=2, callback=history.append, callback_type="legacy", maxiter=1)
    assert len(history) == 1 and history[0] > 0 and info == 1
    for method in (la.cg, la.gmres, la.bicgstab):
        x = solve(method, d, truth * 1e-10, rtol=0., atol=1e-7)
        assert norm(x) == 0
    # Left preconditioning can hide the second component.
    x, info = la.gmres(np.eye(2), np.ones(2), M=sp.diags([1., 1e-8]), rtol=1e-6)
    assert info == 0 and norm(np.ones(2) - x) <= 1e-6 * norm(np.ones(2))


def rectangular():
    d = np.array([[2., 1.], [0., 3.], [-1., 2.], [1., -1.]])
    for a in (d, d + 1j * d[::-1]):
        truth = np.array([1., -2.])
        op = la.LinearOperator(a.shape, lambda v: a @ v, lambda v: a.conj().T @ v)
        assert la.aslinearoperator(op) is op
        same(op @ np.eye(2), a)
        same(op.H @ a, a.conj().T @ a)
        same(op.matvec(truth[:, None]), (a @ truth)[:, None])
        same(la.aslinearoperator(sp.csc_matrix(a)).H @ a, a.conj().T @ a)
        for method in (la.lsqr, la.lsmr):
            qr = method == la.lsqr
            b = a @ truth
            out = method(op, b, atol=1e-12, btol=1e-12)
            assert len(out) == (10 if qr else 8)
            assert out[1] == 1 and norm(b - a @ out[0]) <= 1e-12 * norm(b)
            b = np.arange(1., 5.)
            out = method(sp.csc_matrix(a), b, atol=1e-10, btol=1e-10)
            x = out[0]
            ref = np.linalg.lstsq(a, b, rcond=None)[0]
            assert out[1] == 2 and norm(x - ref) < 1e-9, (method.__name__, out[1], x, ref)
            r = b - a @ x
            assert abs(norm(r) - out[3]) < 1e-10
            assert abs(norm(a.conj().T @ r) - out[7 if qr else 4]) < 1e-10
            assert abs(norm(x) - out[8 if qr else 7]) < 1e-10
            out = method(a, b, **({"iter_lim": 1} if qr else {"maxiter": 1}))
            assert out[1] == 7 and out[2] == 1
            assert method(a, np.zeros(4))[1] == 0
            damp = 0.3
            x0 = np.ones(2)
            out = method(a, b, damp=damp, x0=x0)
            aug = np.vstack((a, damp * np.eye(2)))
            rhs = np.concatenate((b, damp * x0))
            ref = np.linalg.lstsq(aug, rhs, rcond=None)[0]
            assert norm(out[0] - ref) < 1e-9
    wide = d.T
    b = np.array([1., -1.])
    for method in (la.lsqr, la.lsmr):
        ref = np.linalg.lstsq(wide, b, rcond=None)[0]
        assert norm(method(wide, b)[0] - ref) < 1e-9
    var = la.lsqr(d, np.arange(4.), calc_var=True)[-1]
    assert norm(var - np.diag(np.linalg.inv(d.T @ d))) < 1e-10


class Scale(la.LinearOperator):
    def __init__(self):
        super().__init__(np.float64, (3, 3))

    def _matvec(self, x):
        return 2 * x


operator = Scale()
same(operator @ np.eye(3), 2 * np.eye(3))
formats()
square()
rectangular()

def raises(f, exception, message):
    try:
        f()
    except exception as exc:
        assert str(exc) == message, (str(exc), message)
    else:
        raise AssertionError(message)


def solver_edges():
    I, Z, b = np.eye(2), np.zeros((2, 2)), np.array([1., 2.])
    # x = (5, 19)/17. Its float32 rounding meets 1e-8 in double,
    # but single-precision SpMV rounds the second component below 7.
    a = np.array([[3, 1], [1, 6]], dtype=np.float32)
    rhs = np.array([2, 7], dtype=np.float32)
    bad = np.array([np.nan, 1.])
    for f in (la.cg, la.bicgstab, la.gmres):
        x, info = f(sp.csr_array(a), rhs, rtol=1.e-8)
        assert info == 0 and x.dtype == np.float32
        assert norm(rhs.astype(float) - a.astype(float) @ x.astype(float)) < 1.e-8 * norm(rhs)
        for atol in (None, -1):
            raises(lambda: f(I, b, atol=atol), ValueError,
                   f"'scipy.sparse.linalg.{f.__name__}' called with invalid `atol`={atol}; "
                   "if set, `atol` must be a real, non-negative number.")
        assert f(I, b, rtol=-1, atol=0.01)[1] == 0
    for f in (la.cg, la.bicgstab, la.gmres, la.minres):
        raises(lambda: f(np.ones((2, 3)), b), ValueError, "expected square matrix, but got shape=((2, 3),)")
        raises(lambda: f(I, np.ones(3)), ValueError, "shapes of A (2, 2) and b (3,) are incompatible")
        raises(lambda: f(I, b, x0=np.ones(3)), ValueError, "shapes of A (2, 2) and x0 (3,) are incompatible")
        raises(lambda: f(I, b, x0="bad"), ValueError, "unknown initial guess")
        for k in (-2, 0):
            if f == la.gmres:
                raises(lambda: f(I, b, maxiter=k), ValueError, "maxiter must be positive")
            else:
                x, info = f(I, b, maxiter=k)
                assert info == (0 if f == la.minres else k) and not x.any()
        x, info = f(I, bad, maxiter=3)
        assert info == 3 and np.all(np.isnan(x)), (f.__name__, x, info)
        for m in (False, True):
            x, info = f(I if m else Z, b, M=Z if m else None, maxiter=3)
            assert info == (-11 if f == la.bicgstab else 0 if f == la.minres else 3)
            if f == la.cg or (f == la.gmres and m):
                assert np.all(np.isnan(x))
            else:
                assert not x.any()
    assert la.minres(I, b, rtol=-1.)[1] == 0
    for f in (la.cg, la.bicgstab):
        assert f(I, b, rtol=-1., maxiter=2)[1] == 2
    x, info = la.cg(I, b, maxiter=1)
    assert info == 1 and np.array_equal(x, b)
    assert la.cg(I, b, maxiter=2)[1] == 0
    assert la.bicgstab(I, b, maxiter=1)[1] == 0
    # With this tolerance only the second half-step meets the target.
    d = np.diag([1., 2.])
    x, info = la.bicgstab(d, b, maxiter=1, rtol=.2)
    assert info == 1 and norm(d @ x - b) < .2 * norm(b)
    assert la.bicgstab(d, b, maxiter=2, rtol=.2)[1] == 0
    assert la.bicgstab(I, b * 1.e-18)[1] == -10
    assert la.bicgstab(I, b * 1.e-14)[1] == 0
    assert la.bicgstab(d * 1.e34, b, maxiter=2)[1] == -11
    raises(lambda: la.gmres(I, b, restart=0), ValueError, "restart must be positive")
    unit = np.array([1., 0.])
    x, info = la.gmres(I, unit, rtol=0, atol=0)
    assert info == 0 and np.array_equal(x, unit)
    ill = np.diag([1., 1.e-12])
    x, info = la.minres(ill, b, rtol=1.e-10, maxiter=5)
    assert info > 0 or norm(ill @ x - b) <= 1.e-10 * norm(b)
    for f in (la.lsqr, la.lsmr):
        qr = f == la.lsqr
        assert f(a, rhs)[0].dtype == np.float64
        if not qr:
            assert f(a, rhs, x0=np.zeros_like(rhs))[0].dtype == np.float32
        out = f(I, b, x0=unit)
        assert abs(out[8 if qr else 7] - norm(b - unit if qr else b)) < 1.e-12
        out = f(I, b, x0=unit, **({"iter_lim": -1} if qr else {"maxiter": -1}))
        assert out[1:3] == (0, 0) and out[8 if qr else 7] == 0
        same(out[0], unit)
        out = f(I, np.zeros(2), x0=b)
        assert out[1:3] == ((1, 0) if qr else (0, 0)) and norm(out[0]) == 0
        if qr:
            assert abs(out[8] - norm(b)) < 1.e-12
        else:
            assert abs(out[3] - norm(b)) < 1.e-12 and out[7] == 0
        assert f(Z, b)[1:3] == (0, 0)
        raises(lambda: f(I, np.ones(3)), ValueError,
               "Dimension mismatch: `x` must have a shape ending in `(2,)`, or shape `(2, 1)`. Given shape: (3,)")
        out = f(I, bad)
        assert out[1] == 7 and np.all(np.isnan(out[0]))


def storage_edges():
    # Exhaust every 2x2 pattern over {-1, 0, 1} in both directions.
    for k in range(81):
        d = np.array([k // (3 ** i) % 3 - 1 for i in range(4)]).reshape(2, 2)
        for a, expected in ((sp.csr_array(d).tocsc(), d.T), (sp.csc_array(d).tocsr(), d)):
            i, j = np.nonzero(expected)
            assert a.nnz == len(i)
            same(a.data, expected[i, j])
            same(a.indices, j.astype(np.int32))
            same(a.indptr, np.array([0, (i == 0).sum(), len(i)], dtype=np.int32))
    for cls in (sp.csr_array, sp.csc_array, sp.csr_matrix, sp.csc_matrix):
        raw = cls(([2, 0, -2, 4], [1, 0, 1, 1], [0, 3, 4]), shape=(2, 2))
        a = raw.tocsc() if raw.format == "csr" else raw.tocsr()
        assert a.nnz == 4 and a.data.tolist() == [0, 2, -2, 4]
        assert a.indices.tolist() == [0, 0, 0, 1] and a.indptr.tolist() == [0, 1, 4]
        same(a.toarray(), raw.toarray())
    big = sp.coo_array(([2], ([0], [2**31])), shape=(1, 2**31 + 1))
    assert big.col.dtype == big.tocsr().indices.dtype == np.int64
    d = np.array([[0., 2.], [3., 1.]])
    for cls in (sp.csr_array, sp.csc_array, sp.coo_array, sp.csr_matrix, sp.csc_matrix, sp.coo_matrix):
        matrix = cls in (sp.csr_matrix, sp.csc_matrix, sp.coo_matrix)
        a = cls(d)
        cast = cls([[0., .1]], dtype=int)
        assert cast.nnz == 1 and cast.data[0] == 0
        if a.format == "coo":
            assert a.row.dtype == a.col.dtype == np.int32
        for method in ("conj", "conjugate"):
            t = cls([[True, False]])
            copy = getattr(t, method)()
            view = getattr(t, method)(copy=False)
            assert copy.dtype == view.dtype == np.bool_
            view.data[0] = False
            assert copy.data[0] and not t.data[0]
        y = cls([[1., 2.]]) @ np.ones(2)
        assert y.shape == ((1,) if matrix else ()) and float(np.asarray(y).sum()) == 3
        name = {"csr": "Compressed Sparse Row", "csc": "Compressed Sparse Column", "coo": "COOrdinate"}[a.format]
        kind = "matrix" if matrix else "array"
        header = f"<{name} sparse {kind} of dtype 'float64'\n\twith 3 stored elements and shape (2, 2)>"
        rows = ["  (0, 1)\t2.0", "  (1, 0)\t3.0"]
        if a.format == "csc":
            rows.reverse()
        assert repr(a) == header
        assert str(a) == header + "\n  Coords\tValues\n" + "\n".join(rows) + "\n  (1, 1)\t1.0"
        same((-a).toarray(), -d)
        same((a / 2).toarray(), d / 2)
        same((cls(d.astype(np.float32)) / 2).toarray(), d / 2)
        same((a - a.T).toarray(), d - d.T)
        same(a - d.T, d - d.T)
        same(d.T - a, d.T - d)
        assert a.toarray().flags.f_contiguous == (a.format == "csc")
        out = np.empty_like(d)
        assert a.toarray(out=out) is out
        same(out, d)
        same(a.astype(np.float32).toarray(), d.astype(np.float32))
        c = a.copy()
        c.data[0] = 11
        same(a.toarray(), d)
        assert a.sum() == d.sum() and a.getnnz() == 3
        for axis in (0, 1):
            same(a.sum(axis), d.sum(axis=axis, keepdims=matrix))
            same(a.getnnz(axis), (d != 0).sum(axis=axis))
        same((a @ a.T).toarray(), d @ d.T)
        same(a.multiply(a.T).toarray(), d * d.T)
        same(a.multiply(d.T).toarray(), d * d.T)
        assert a[0, 0] == 0 and a[-1, 0] == 3
        same(a[0, :].toarray(), d[:1] if matrix else d[0])
        same(a[:, 1].toarray(), d[:, 1:] if matrix else d[:, 1])
        if matrix:
            m = a.todense()
            assert repr(m) == "matrix([[0., 2.],\n        [3., 1.]])" and str(m) == str(d)
            same((m == d).A, d == d)
            same((m != d).A, d != d)


def constructors():
    for a in (sp.eye(3), sp.identity(3), sp.diags([1., 1., 1.])):
        assert isinstance(a, sp.dia_matrix) and a.offsets.tolist() == [0]
        same(a.data, np.ones((1, 3)))
        same(a.toarray(), np.eye(3))
    a = sp.dia_array(([[0., 2., 3.], [4., 5., 0.]], [1, -1]), shape=(3, 3))
    assert repr(a) == "<DIAgonal sparse array of dtype 'float64'\n\twith 4 stored elements (2 diagonals) and shape (3, 3)>"
    d = np.array([[0., 2., 0.], [4., 0., 3.], [0., 5., 0.]])
    same(a.T.toarray(), d.T)
    same(sp.eye(3, k=1).T.data, np.ones((1, 3)))
    assert sp.dia_array(([[2]], [0]), shape=(3, 3)).nnz == 1
    same(a.tocsc().toarray(), d)
    same(a @ d, d @ d)
    same(sp.csr_array(d).todia().toarray(), d)
    c = sp.diags([[2., 3.], [4., 5.]], [1, -1], format="coo")
    assert c.row.tolist() == [0, 1, 1, 2] and c.col.tolist() == [1, 2, 0, 1]
    assert c.data.tolist() == [2., 3., 4., 5.]
    for args, msg in [(([1], [0], [0]), "index pointer size 1 should be 2"),
                      (([1], [0], [1, 1]), "index pointer should start with 0"),
                      (([1], [], [0, 1]), "indices and data should have the same size"),
                      (([1], [0], [0, 2]), "Last value of index pointer should be less than the size of index and data arrays"),
                      (([1], [1], [0, 1]), "indices must be < 1"),
                      (([1], [-1], [0, 1]), "indices must be >= 0")]:
        raises(lambda: sp.csr_array(args, shape=(1, 1)), ValueError, msg)
    raises(lambda: sp.coo_array(([1], [0], [0, 1])), TypeError, "invalid input format")
    raises(lambda: sp.coo_matrix(([1], ([0], [2])), shape=(1, 2)), ValueError,
           "axis 1 index 2 exceeds matrix dimension 2")
    raises(lambda: sp.csr_array(([1], ([-1], [0])), shape=(1, 2)), ValueError, "negative axis 0 index: -1")
    raises(lambda: sp.coo_array(d, shape=(3, 4)), ValueError, "inconsistent shapes: (3, 4) != (3, 3)")
    same(sp.csr_array(d, shape=(3, 4)).toarray(), np.column_stack((d, np.zeros(3))))
    raises(lambda: sp.csr_array(d, shape=(4, 3)), ValueError, "index pointer size 4 should be 5")
    raises(lambda: sp.csr_array(([1], [0], [0, 1, 0]), shape=(2, 1)), ValueError,
           "indptr must be a non-decreasing sequence")
    raises(lambda: sp.coo_array(([1], ([0],)), shape=(1, 2)), ValueError,
           "mismatching number of index arrays for shape; got 1, expected 2")
    a = sp.csr_array(d)
    raises(lambda: a.toarray(order="C", out=d), ValueError, "order cannot be specified if out is not None")
    raises(lambda: a.toarray(out=np.zeros(3)), ValueError, "out array must be same dtype and shape as sparse array")
    raises(lambda: a.toarray(out=np.zeros((3, 6))[:, ::2]), ValueError, "Output array must be C or F contiguous")
    raises(lambda: a @ np.ones(2), ValueError, "matmul: dimension mismatch with signature (n,k=3),(k=2,1?)->(n,1?)")
    raises(lambda: a @ np.eye(2), ValueError, "matmul: dimension mismatch with signature (n,k=3),(k=2,m)->(n,m)")
    L = la.aslinearoperator(a)
    same((L + L) @ d, (d + d) @ d)
    same((L * 3) @ d, (3 * d) @ d)
    same((2j * L).H @ d, (-2j * d.T) @ d)
    raises(lambda: 2 @ L, ValueError, "Scalar operands are not allowed, use '*' instead")
    raises(lambda: L @ np.ones(2), ValueError, "Dimension mismatch: array input `x` must have shape `(3,)` "
           "or a shape ending in `(3, K)` for some integer `K`. Given shape: (2,)")
    raises(lambda: L.matvec(np.ones(2)), ValueError, "Dimension mismatch: `x` must have a shape ending in "
           "`(3,)`, or shape `(3, 1)`. Given shape: (2,)")
    raises(lambda: L.matmat(np.eye(2)), ValueError, "Dimension mismatch: (3, 3), (2, 2)")
    raises(lambda: L + la.aslinearoperator(np.eye(2)), ValueError,
           "cannot add <3x3 MatrixLinearOperator with dtype=float64> and "
           "<2x2 MatrixLinearOperator with dtype=float64>: shape mismatch")


def ordered_products():
    for dt in (np.float32, np.float64, np.complex64, np.complex128, np.int8, np.int16, np.int32,
               np.int64, np.uint8, np.uint16, np.uint32, np.uint64):
        for cls in (sp.csr_array, sp.csc_array):
            if np.dtype(dt).kind in "fc":
                data = [1.e20, 1., -1.e20, 2., .25, 3.]
                if np.dtype(dt).kind == "c":
                    data[-1] += 2j
            else:
                data = [127, 2, 1, 3, 4, 5]
            a = cls((np.array(data, dtype=dt), [0, 0, 0, 1, 1, 0], [0, 4, 6]), shape=(2, 2))
            block = np.array([[1, 3, 2], [4, 7, 5]], dtype=dt)
            for x in (block[:, 0], block[:, ::-1]):
                y = np.zeros_like(x)
                for i in range(2):
                    for k in range(int(a.indptr[i]), int(a.indptr[i+1])):
                        j = int(a.indices[k])
                        r, c = (i, j) if a.format == "csr" else (j, i)
                        y[r] += a.data[k] * x[c]
                actual = a @ x
                assert actual.dtype == y.dtype and actual.tobytes() == y.tobytes(), (dt, actual, y)


solver_edges()
storage_edges()
constructors()
ordered_products()
print("all sparse checks passed")
