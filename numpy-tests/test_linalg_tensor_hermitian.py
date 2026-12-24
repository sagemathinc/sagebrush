"""tensorsolve's axes, tensorinv's ind, linalg.outer's vectors, and hermitian=True, which reads the lower triangle only."""
import numpy as np


def show(name, f):
    try:
        r = f()
    except Exception as e:
        print(name, type(e).__name__, str(e).split("requirement")[0])
        return
    if isinstance(r, tuple):
        r = tuple(r)
        print(name, [(x.shape, str(x.dtype)) for x in r])
        return
    r = np.asarray(r)
    print(name, r.shape, r.dtype, (np.round(np.asarray(r, dtype=float), 6) + 0.0).tolist())


a = np.array([[[[2., 1], [0, 1]], [[1, 3], [1, 0]]], [[[0, 1], [4, 1]], [[1, 0], [2, 5]]]])
b = np.array([[1., 2], [3, 4]])
for axes in (None, (0,), (1,), (2,), (0, 2), (2, 0), (1, 0), [1], (0, 0), (5,), (-1,)):
    show("tensorsolve %s" % (axes,), lambda: np.linalg.tensorsolve(a, b, axes=axes))
c = np.arange(24.).reshape(2, 3, 4) ** 2 % 7 + np.eye(24)[:, :1].reshape(2, 3, 4)
d = (np.arange(144.) ** 2 % 11 + 30 * np.eye(12).ravel()).reshape(3, 4, 12)
show("d", lambda: np.linalg.tensorsolve(d, np.ones((3, 4))))
show("d last first", lambda: np.linalg.tensorsolve(d.transpose(2, 0, 1), np.ones((3, 4)), axes=(0,)))
show("not square", lambda: np.linalg.tensorsolve(c, np.ones(2)))
show("integers", lambda: np.linalg.tensorsolve(np.eye(4, dtype=int).reshape(2, 2, 2, 2), np.array([[1, 2], [3, 4]]), axes=(1,)))
for ind in (2, 1, 0, -1):
    show("tensorinv %d" % ind, lambda: np.linalg.tensorinv(a, ind=ind))
show("tensorinv 12", lambda: np.linalg.tensorinv(d.reshape(12, 3, 4), ind=1).sum(axis=2))
for x, y in (([1, 2], [3, 4, 5]), ([[1, 2]], [3, 4]), ([1, 2], [[3], [4]]), (1, [2, 3])):
    show("outer", lambda: np.linalg.outer(x, y))

low = np.array([[2., 0, 0], [1, -3, 0], [4, 1, 1]])
full = np.tril(low) + np.tril(low, -1).T
for name, m in (("low", low), ("full", full), ("other", low + np.triu(np.full((3, 3), 9.), 1)), ("float32", low.astype("f4")),
                ("int", low.astype(int)), ("stack", np.array([low, 2 * low - np.eye(3)])), ("rank 1", np.tril(np.ones((3, 3)))),
                ("zero", np.zeros((2, 2))), ("not square", np.ones((2, 3))), ("one", np.array([[-2.]])), ("empty", np.zeros((0, 0)))):
    show(name + " values", lambda: np.linalg.svd(m, compute_uv=False, hermitian=True))
    show(name + " svd", lambda: np.linalg.svd(m, hermitian=True))
    if name not in ("not square", "empty"):
        u, s, vt = np.linalg.svd(m, hermitian=True)
        t = np.tril(m) + np.swapaxes(np.tril(m, -1), -1, -2)
        print(name, "u s vt", bool(np.allclose((u * s[..., None, :]) @ vt, t, atol=1e-5)),
              bool(np.allclose(np.swapaxes(u, -1, -2) @ u, np.eye(m.shape[-1]), atol=1e-5)))
    show(name + " pinv", lambda: np.linalg.pinv(m, hermitian=True))
    if name != "empty":
        show(name + " rank", lambda: np.linalg.matrix_rank(m, hermitian=True))
show("vector", lambda: np.linalg.svd(np.ones(3), hermitian=True))
ones, bad, above = np.ones((32, 32)), np.ones((3, 3)), np.array([[2., np.nan], [1, 3]])
bad[1, 1] = np.nan
show("rank 1 of 32", lambda: [np.linalg.matrix_rank(ones, hermitian=True), abs(np.linalg.pinv(ones, hermitian=True)).max()])
show("nan above the diagonal", lambda: np.linalg.pinv(above, hermitian=True))
show("one nan", lambda: np.linalg.pinv([[np.nan]], hermitian=True))
for name, a in (("nan", bad), ("complex, not square", np.ones((2, 3), "c8"))):
    for f in (np.linalg.svd, np.linalg.pinv, np.linalg.matrix_rank):
        try:
            print(name, f(a, hermitian=True))
        except np.linalg.LinAlgError:
            print(name, f.__name__, "LinAlgError")
