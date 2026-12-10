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
