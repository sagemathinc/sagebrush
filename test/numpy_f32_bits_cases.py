# float32 copied element by element keeps its bits, as NumPy's: a signaling NaN (positive and negative, with a
# payload) stays signaling through strided, transposed, broadcast, fancy and boolean assignment, the copies of
# non-contiguous arrays, fancy and boolean indexing, take, repeat and where
import numpy as np
b = np.frombuffer(bytes.fromhex("0100807f" "0100c07f" "020080ff" "0000803f"), dtype=np.float32)
m = np.stack([b, b])
def hx(x):
    print(np.ascontiguousarray(x).tobytes().hex())
a = np.zeros((2, 8), np.float32); a[:, ::2] = m; hx(a)
a = np.zeros((4, 2), np.float32); a.T[...] = m; hx(a)
a = np.zeros(8, np.float32); a[::2] = b; hx(a)
a = np.zeros(4, np.float32); a[::-1] = b; hx(a)
a = np.zeros((2, 4), np.float32); a[...] = b; hx(a)
a = np.zeros(4, np.float32); a[[3, 2, 1, 0]] = b; hx(a)
a = np.zeros(4, np.float32); a[np.array([True, False, True, True])] = b[:3]; hx(a)
a = np.zeros((2, 2, 8), np.float32); a[:, :, ::2] = np.stack([m, m]); hx(a)
a = np.zeros(4, np.float32); a[1:] = a[:3] + 0; a[:] = b; a[1:] = a[:3]; hx(a)
hx(b[::-1].copy()); hx(m.T.copy()); hx(np.ascontiguousarray(np.stack([m, m]).transpose(2, 0, 1)))
hx(b[[3, 0, 1, 2]]); hx(m[:, [1, 0]]); hx(b[np.array([True, True, True, False])]); hx(m[m == m]); hx(m.T[np.ones((4, 2), bool)])
hx(np.take(b, [0, 2])); hx(np.repeat(b, 2)); hx(np.tile(b, 2)); hx(np.roll(b, 1)); hx(np.flip(b))
hx(np.where(np.array([True, False, True, False]), b, b[::-1])); hx(b[::2].astype(np.float32)); hx(np.swapaxes(m, 0, 1).copy())
