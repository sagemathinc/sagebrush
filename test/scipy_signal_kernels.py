"""The native sample loops against the same loops written with NumPy scalars, bit for bit."""
import random
import numpy as np
from scipy import signal as s

rng = random.Random(23)


def data(n, dtype):
    if np.dtype(dtype).kind in "iu":
        return np.array([rng.randrange(0, 120) for _ in range(n)], dtype)
    x = np.array([rng.uniform(-3, 3) for _ in range(n)])
    if np.dtype(dtype).kind == "c":
        x = x + 1j * np.array([rng.uniform(-3, 3) for _ in range(n)])
    return x.astype(dtype)


def convolve(a, v):
    # each sum in double (Python numbers) in order of the longer operand, rounded once
    a, v = sorted((a.tolist(), v.tolist()), key=len, reverse=True)
    out = [0] * (len(a) + len(v) - 1)
    for i in range(len(a)):
        for j in range(len(v)):
            out[i + j] += a[i] * v[j]
    return out


def lfilter(b, a, x, z):
    b, a = b / a[0], a / a[0]
    y, z = x.copy(), z.copy()
    for j, u in enumerate(x):
        y[j] = v = b[0] * u + z[0]
        for k in range(len(z)):
            z[k] = (z[k + 1] if k + 1 < len(z) else 0) + b[k + 1] * u - a[k + 1] * v
    return y, z


def sosfilt(sos, x, z):
    x, z = x.copy(), z.copy()
    for j, (b0, b1, b2, _, a1, a2) in enumerate(sos):
        z0, z1 = z[j]
        for k in range(len(x)):
            u = x[k]
            x[k] = v = b0 * u + z0
            z0 = b1 * u - a1 * v + z1
            z1 = b2 * u - a2 * v
        z[j] = [z0, z1]
    return x, z


def same(name, got, want):
    want = np.asarray(want, got.dtype)
    if got.shape != want.shape or got.tobytes() != want.tobytes():
        print("differs:", name)


for dtype in "fdFD":
    for n in (1, 2, 5, 33, 64):
        for order in (1, 2, 3, 4, 7):
            b, a, x, z = data(order + 1, dtype), data(order + 1, dtype) / 9, data(n, dtype), data(order, dtype)
            a[0] = 1.5
            y, zf = s.lfilter(b, a, x, zi=z)
            want = lfilter(b, a, x, z)
            same(("lfilter", dtype, n, order), y, want[0])
            same(("lfilter state", dtype, n, order), zf, want[1])
            y2 = s.lfilter(b, a, np.stack([x * 2, x], axis=1), axis=0, zi=np.stack([z, z], axis=1))[0]
            same(("lfilter axis", dtype, n, order), np.ascontiguousarray(y2[:, 1]), want[0])
        sos = data(18, dtype).reshape(3, 6) / 9
        sos[:, 3] = 1
        z = data(6, dtype).reshape(3, 2)
        y, zf = s.sosfilt(sos, data(n, dtype) if n < 0 else (x := data(n, dtype)), zi=z)
        want = sosfilt(sos, x, z)
        same(("sosfilt", dtype, n), y, want[0])
        same(("sosfilt state", dtype, n), zf, want[1])
for dtype in ("f", "d", "F", "D", "i1", "u1", "i4", "i8", "u8"):
    for n, m in ((1, 1), (7, 7), (9, 2), (4, 11), (40, 3), (41, 6), (43, 9)):
        a, v = data(n, dtype), data(m, dtype)
        want = convolve(a, v)
        if dtype in ("i1", "u1"):
            want = np.array(want, np.int64).astype(dtype)
        same(("convolve", dtype, n, m), np.convolve(a, v), want)
        same(("strided", dtype, n, m), np.convolve(np.repeat(a, 2)[::2], v[::-1][::-1]), want)
for dtype in ("f", "d", "i4"):
    for n, k in ((5, 3), (30, 5), (30, 7), (64, 21)):
        x = data(n, dtype)
        padded = np.pad(x, k // 2)
        same(("medfilt", dtype, n, k), s.medfilt(x, k), [sorted(padded[i:i + k].tolist())[k // 2] for i in range(n)])
for dtype in "fdFD":
    for taps, up, down in ((1, 1, 1), (5, 2, 3), (8, 3, 1), (6, 1, 4), (3, 7, 2)):
        h, x = data(taps, dtype), data(11, dtype)
        stuffed = np.zeros(10 * up + 1, dtype)
        stuffed[::up] = x
        want = []
        for i in range(0, 10 * up + taps, down):
            total = h.dtype.type(0)
            for j in range(11):
                if 0 <= i - j * up < taps:
                    total += h[i - j * up] * x[j]
            want.append(total)
        same(("upfirdn", dtype, taps, up, down), s.upfirdn(h, x, up, down), want)
print("done")
