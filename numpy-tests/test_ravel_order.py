import numpy as np
a = np.arange(24).reshape(2, 3, 4)
f = np.asfortranarray(a)
cases = [a, f, a.transpose(2, 0, 1), a[:, ::-1, :], a[::-1, :, ::2], f[:, 1:, :], np.asfortranarray([[1., 5.], [3., 9.]]),
         a[:, :1, :], np.arange(6).reshape(1, 6), np.arange(6).reshape(6, 1).T, a.swapaxes(0, 2)[::-1]]
for x in cases:
    print([x.ravel(o).tolist() for o in ("C", "F", "A", "K")], np.ravel(x, "K").tolist() == x.ravel("K").tolist(),
          x.flatten("K").tolist() == x.ravel("K").tolist())
for bad in ("X", 1, "cc", np.array(["F"]), 1.5):
    try:
        a.ravel(bad)
    except Exception as e:
        print(type(e).__name__, e)
print(a.ravel(None).tolist()[:3], a.ravel("k").tolist()[:3], a.ravel(b"F").tolist()[:3], np.ravel(a, b"F").tolist()[:3], a.flatten(b"F").tolist()[:3])
B = np.broadcast_to
cases2 = [B(np.arange(3), (2, 3)), B(np.arange(3)[:, None], (3, 2)), B(np.arange(4), (2, 3, 4)), B(np.arange(6).reshape(2, 1, 3), (2, 4, 3)),
         B(f[:, :, :1], (2, 3, 5)), B(f[:, :1, :], (2, 4, 4)).transpose(2, 0, 1), B(np.arange(3)[::-1], (2, 3)),
         B(f[:1], (3, 3, 4)),
         f[:, ::-1], a.transpose(1, 2, 0)[:, :, ::-1],
         np.ones((1, 3, 1, 2))[:, ::-1], np.zeros((4, 0, 3)).T]
for x in cases2:
    print(x.strides, [x.ravel(o).tolist() for o in ("C", "F", "A", "K")], np.ravel(x, "K").tolist() == x.flatten("K").tolist())
import numpy as np
a = np.arange(6).reshape(2, 3)
class S(str):
    def upper(self): return "F"
    def __str__(self): return "F"
class B(bytes):
    def decode(self, *x, **k): return "F"
class Custom: pass
x = np.broadcast_to(np.arange(4).reshape(1, 2, 2), (2, 2, 2)).transpose(2, 0, 1)
print(np.ravel(x, "K").tolist(), x.ravel("K").tolist(), x.flatten("K").tolist())
print(a.ravel(S("C")).tolist(), a.ravel(B(b"C")).tolist(), np.ravel(a, S("f")).tolist(), a.flatten(B(b"F")).tolist())
for o in [b"X", "\ud800", "\xe9", "CC", "", b"", Custom(), np.str_("F"), bytearray(b"F"), memoryview(b"F"), 1.5, np.array(["F"]), [1]]:
    try:
        print(a.ravel(o).tolist())
    except Exception as e:
        print(type(e).__name__, e)
a = np.empty((2048, 512), dtype=object)
a[0, 0] = "first"
b = a.flatten("F")
print(b.shape, b[0], b[1])  # (owndata/base of object copies: the Codex backlog item, not checked here)
rng = np.random.default_rng(5)
bad = 0
for t in range(600):
    nd = int(rng.integers(2, 5))
    shape = [int(rng.integers(1, 4)) for _ in range(nd)]
    base = np.arange(int(np.prod(shape))).reshape(shape)
    if rng.random() < 0.5:
        base = base.transpose(list(rng.permutation(nd)))
    bshape = list(base.shape)
    for i in range(nd):
        if bshape[i] == 1 and rng.random() < 0.7:
            bshape[i] = int(rng.integers(2, 4))
    y = np.broadcast_to(base, bshape)
    if rng.random() < 0.6:
        y = y.transpose(list(rng.permutation(nd)))
    sl = tuple(slice(None, None, -1) if rng.random() < 0.25 else slice(None, None, 2) if rng.random() < 0.2 else slice(None) for _ in range(nd))
    y = y[sl]
    print(t, np.ravel(y, "K").tolist(), y.flatten("K").tolist() == y.ravel("K").tolist())

# Copies have their own K order. Check the actual storage and the values
# read in both logical and memory order, including tied broadcast strides.
def layout(x):
    return x.strides, x.ravel().tolist(), x.ravel(order="K").tolist()


for dt in (np.float32, float, np.complex64, complex):
    a = np.arange(12.).astype(dt).reshape(3, 4)
    if np.iscomplexobj(a):
        a.imag[:] = a.real + 1
    for x in (a.T, a.T[::-1], a[::-1, ::-2], a[0, ::-1], a[:1].T,
              np.broadcast_to(a[0], (3, 4)), np.broadcast_to(a[0], (2, 3, 4))):
        print("default", x.dtype, x.shape, layout(x.astype(dt)), layout(np.copy(x)))
        for order in ("C", "F", "A", "K"):
            print(order, layout(x.astype(dt, order=order)), layout(np.copy(x, order=order)),
                  layout(x.copy(order=order)))
