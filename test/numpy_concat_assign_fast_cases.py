# np.concatenate's and slice assignment's same-dtype float paths (src/runtime/numpy.ts concat and assign), against
# CPython's NumPy line by line: C-ordered and strided pieces, empty ones, every axis, mixed and complex dtypes.
import numpy as np
a = np.arange(12.0).reshape(3, 4); b = np.arange(6.0).reshape(3, 2) + 0.5
e = np.zeros((3, 0)); f32 = np.ones((3, 2), dtype=np.float32); i64 = np.arange(6).reshape(3, 2)
print(np.hstack([a, b, e]).tolist())
print(np.vstack([a, a[1:]]).tolist())
print(np.concatenate([a.T, b.T], axis=0).tolist())
print(np.concatenate([a[:, ::2], b], axis=1).tolist())
print(np.hstack([a, f32]).dtype, np.hstack([a, f32]).tolist())
print(np.hstack([a, i64]).dtype, np.hstack([a, i64]).tolist())
print(np.hstack([f32, f32 / 3]).dtype, np.hstack([f32, f32 / 3]).tolist())
print(np.hstack([np.array([1.0, 2.0]), np.array([]), np.array([3.0])]).tolist())
c = np.arange(24.0).reshape(2, 3, 4)
print(np.concatenate([c, c[:, :, :1]], axis=2).tolist())
print(np.concatenate([c, c[:, :1]], axis=1).tolist())
print(np.concatenate([c[:, :, 1:3], c[:, :, :2]], axis=0).tolist())
z = np.hstack([np.array([1 + 2j]), np.array([3.0])]); print(z.dtype, z.tolist())
x = np.zeros(6); x[1:4] = np.array([1.5, 2.5, 3.5]); x[::5] = [9.0, 8.0]; print(x.tolist())
x[1:] = x[:-1]; print(x.tolist())
m = np.zeros((3, 4)); m[:, 1:3] = b; m[0] = 7.0; m[1:, ::3] = a[:2, :2].T; print(m.tolist())
m2 = np.zeros((2, 3), dtype=np.float32); m2[:] = np.arange(6.0).reshape(2, 3) / 3; print(m2.dtype, m2.tolist())
m3 = np.zeros((3, 3)); m3[:] = m3.T + np.arange(9.0).reshape(3, 3); print(m3.tolist())
m4 = np.arange(9.0).reshape(3, 3); m4[:] = m4.T; print(m4.tolist())
m5 = np.arange(16.0).reshape(4, 4); m5[1:, 1:] = m5[:-1, :-1]; print(m5.tolist())
# an empty result beside a huge dimension: nothing walked (a stall before)
e = np.empty((2**50, 0)); print(np.concatenate((e, e), axis=1).shape)
e2 = np.empty((2**50, 0)); e[:] = e2; print(e.shape)
# bools whose stored bytes are not 0 and 1: the result's are
bb = np.frombuffer(bytes([0, 2, 255, 1]), dtype=np.bool_); cb = np.concatenate((bb, bb)); print(cb.tolist(), np.sum(cb), cb.sum(), int(cb.astype(np.int64).sum()))
# tall and narrow: one-element blocks; and a C-ordered rank-3 along its last axis
print(np.concatenate((np.zeros((7, 1)), np.ones((7, 1))), axis=1).tolist())
print(np.concatenate([c, c[:, :, :1], c[:, :, 2:]], axis=2).tolist())
