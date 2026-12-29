import sys
from functools import reduce

import numpy as np

sys.tracebacklimit = 0
A = np.array([[2.0, 1], [1, 3]])
B = np.arange(6).reshape(2, 3)
print(repr(A @ B), repr(np.dot(A, A)), repr(A.dot(np.array([1, 1]))), repr(np.matmul(np.ones((2, 2, 3)), np.ones((3, 2))).shape))
print(repr(np.array([1, 2, 3]) @ np.array([4, 5, 6])), repr(np.inner([1, 2], [3, 4])), repr(np.outer(np.arange(3), np.arange(2))))
print(repr(np.cross([1, 0, 0], [0, 1, 0])), repr(np.trace(A)), repr(np.kron(np.eye(2), np.ones((2, 2)))), repr(np.tensordot(np.ones((2, 3)), np.ones((3, 4)), axes=1).shape))
print(repr(np.einsum("ij,jk->ik", A, B)), repr(np.einsum("i,i", np.arange(3), np.arange(3))), repr(np.einsum("ij->j", B)), repr(np.vdot([1, 2], [3, 4])))


# multi_dot (#21956): only the final product writes out. With three or more
# factors, vector endpoints are still rows/columns when dot checks out.
def check_out(arrays, out):
    try:
        r = np.linalg.multi_dot(arrays, out=out)
        print(r is out, r.shape, r.dtype, r.tolist(), out.tolist())
        if r.ndim == 1:
            r[0] = -7
            print(out.tolist())
    except Exception as e:
        print(type(e).__name__, str(e), out.tolist())


I = np.eye(3)
v = np.arange(1., 4.)
for n in (2, 3, 5):
    check_out([I] * n, np.zeros((3, 3)))
    check_out([I] * n, np.zeros((3, 1)))
    check_out([I] * n, np.zeros((3, 3), dtype=np.float32))
check_out([I, v], np.zeros(3))
check_out([v, v], np.zeros(()))
check_out([v, I, I], np.zeros((1, 3)))
check_out([I, I, I, v], np.zeros((3, 1)))
check_out([v, I, v], np.zeros((1, 1)))
check_out([I, I, v], np.zeros(3))
check_out([I, I], np.zeros((3, 3)).T)
check_out([I, v, I], np.zeros(3))
check_out([I], np.zeros((3, 3)))
check_out([np.empty(0), np.empty((0, 3)), v], np.zeros((1, 1)))
check_out([B.T, B, I], I)

# Equal costs associate to the right. Multiplying the two int8s first would overflow.
x = np.array([[100]], dtype=np.int8)
y = np.array([[2]], dtype=np.int8)
for n in (3, 4):
    check_out([x, y] + [np.ones((1, 1))] * (n - 2), np.zeros((1, 1)))


# Count actual dot products and compare with an independent top-down minimum.
def minimum(dims, memo):
    if len(dims) == 2:
        return 0
    if dims not in memo:
        memo[dims] = min(minimum(dims[:k + 1], memo) + minimum(dims[k:], memo)
                         + dims[0] * dims[k] * dims[-1] for k in range(1, len(dims) - 1))
    return memo[dims]


def check_order(dims, vectors=False):
    arrays = [np.random.rand(m, n) for m, n in zip(dims, dims[1:])]
    if vectors:
        if dims[0] == 1:
            arrays[0] = arrays[0].ravel()
        if dims[-1] == 1:
            arrays[-1] = arrays[-1].ravel()
    # NumPy binds dot in its linalg module, Sagebrush looks it up on numpy.
    module = np if hasattr(np, "_np") else np.linalg._linalg
    dot = module.dot
    counts = []

    def counted(a, b, **kw):
        counts.append(a.shape[0] * a.shape[1] * b.shape[1])
        return dot(a, b, **kw)

    module.dot = counted
    try:
        result = np.linalg.multi_dot(arrays)
    finally:
        module.dot = dot
    expected = reduce(np.matmul, arrays)
    print(dims, np.allclose(result, expected, rtol=1e-12, atol=0), sum(counts), sum(counts) == minimum(dims, {}))


np.random.seed(21956)
for dims in [(3, 5, 2), (7, 2, 8, 3), (2, 8, 3, 9), (5, 2, 7, 3, 6),
             (4, 3, 6, 5, 2, 8), (3, 8, 2, 7, 4, 6, 5)]:
    check_order(dims)
check_order((17, 3, 17, 1), True)
check_order((1, 9, 3, 7, 2, 1), True)
