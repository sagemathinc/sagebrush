"""32-bit integer matrix products wrap as C's: a sum past 2**53 is not rounded first"""
import numpy as np

rng = np.random.RandomState(0)
for dt in ("i4", "u4"):
    a = np.array([[1234567891, 2034567893], [2100000001, 1999999999]]).astype(dt)
    for f in (lambda: a @ a, lambda: a.dot(a), lambda: a[0] @ a[1], lambda: a @ a[0], lambda: a[0] @ a, lambda: np.inner(a, a),
              lambda: np.vdot(a, a), lambda: np.tensordot(a, a), lambda: np.tensordot(a, a, 1), lambda: np.linalg.matrix_power(a, 5),
              lambda: np.linalg.multi_dot([a, a, a]), lambda: a @ a.astype("i2"), lambda: a.T[::-1] @ a[:, ::-1]):
        r = f()
        print(r.dtype, r.tolist())
    big = rng.randint(0, 2**31 - 1, (3, 40, 50)).astype(dt)
    r = big @ big.transpose(0, 2, 1)
    print(r.dtype, r.shape, r[:, :2, :3].tolist(), (np.asfortranarray(big[0]) @ big[1].T == big[0] @ big[1].T).all())
    small = rng.randint(0, 1000, (70, 70)).astype(dt)
    print((small @ small)[0, :4].tolist(), (small[:, 0] @ small[:, 1]).tolist())
