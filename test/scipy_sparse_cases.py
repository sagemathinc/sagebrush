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
    for f in (lambda: la.spsolve(t, x), lambda: sp.dok_array, lambda: raw.sum()):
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
print("all sparse checks passed")
