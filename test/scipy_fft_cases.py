"""CPython 3.14.10, SciPy 1.18.1, NumPy 2.5.1. See test/numpy-oracle.ts for CPU flags."""
import sys
sys.tracebacklimit = 0

import numpy as np
import scipy
from scipy import fft as f
from scipy.linalg import dft
from scipy.signal import detrend


def row(name, func, *args, **kwargs):
    try:
        result = func(*args, **kwargs)
        print(name, repr(result))
    except Exception as exc:
        print(name, type(exc).__name__, str(exc))


x = np.array([1, 3, -2, 4])
z = np.array([1 + 2j, 3 - 4j, 1j, 4])
a = np.arange(12).reshape(3, 4)
for norm in (None, "backward", "forward", "ortho"):
    for name in ("fft", "ifft", "rfft", "irfft", "hfft", "ihfft"):
        row((name, norm), getattr(f, name), x if name in ("rfft", "ihfft") else z, n=5, norm=norm)
    for name in ("dct", "idct", "dst", "idst"):
        for kind in range(1, 5):
            row((name, kind, norm), getattr(f, name), x, type=kind, norm=norm)

for name in ("fft2", "ifft2", "rfft2", "irfft2", "fftn", "ifftn", "rfftn", "irfftn"):
    row(name, getattr(f, name), a, s=(3, 4), axes=(1, 0), norm="forward", workers=2)
for name in ("dctn", "idctn", "dstn", "idstn"):
    row(name, getattr(f, name), a, s=(-1, 2), axes=(-1, 0), norm="ortho", orthogonalize=False)
for name in ("dct", "idct", "dst", "idst"):
    row(name, getattr(f, name), x, n=5, orthogonalize=True)
    row(name, getattr(f, name), z, n=3, type=3, norm="ortho")
for dtype in (np.float32, np.complex64):
    v = x.astype(dtype)
    for name in ("fft", "ifft", "irfft", "hfft", "dct", "idct", "dst", "idst"):
        row((name, v.dtype.name), getattr(f, name), v)
for name in ("rfft", "ihfft"):
    row(name, getattr(f, name), x.astype(np.float32), n=3)
row("axis", scipy.fft.fft, a, n=2, axis=0, overwrite_x=True, workers=-1, plan=None)
row("input", np.asarray, a)
row("scalar s", f.fftn, x, s=3)
row("scalar axes", f.dctn, a, axes=0)
row("empty axes", f.fftn, a, axes=())
row("irfft", f.irfft, [1], n=0)
row("irfftn", f.irfftn, [1])
row("fftfreq", f.fftfreq, 5, d=0.1)
row("rfftfreq", f.rfftfreq, 5, d=0.1)
row("shift", f.fftshift, a, axes=0)
row("unshift", f.ifftshift, a, axes=(0, 1))
for n in (0, 1, 7, 11, 13, 23, 113, 93059):
    for real in (False, True):
        print("fast", n, real, f.prev_fast_len(n, real), f.next_fast_len(n, real))
row("scaled matrix", dft, 2, scale="n")
row("mean", detrend, a, axis=0, type="constant")
row("piecewise", lambda: np.allclose(detrend([1, 2, 3, -1, 1, 3], bp=3), 0))
row("linear", lambda: np.allclose(detrend([1, 4, 1]), [-1, 2, -1]))
row("round", np.round, z / 3, 2)

for name in ("fft", "ifft", "rfft", "irfft", "dct", "dst"):
    row(name, getattr(f, name), x, norm="bad")
    row(name, getattr(f, name), x, n=-1)
for name in ("dct", "idct", "dst", "idst"):
    row(name, getattr(f, name), x, type=5)
row("empty", f.fft, [])
row("zero", f.fft, x, n=0)
row("single", f.irfft, [1])
row("zero shape", f.rfftn, a, s=(0, 3))
row("axes", f.fft2, x)
row("duplicate", f.dctn, a, axes=(-1, 1))
row("mismatch", f.fftn, a, s=(2,), axes=(0, 1))
row("shape", f.fftn, x, s=(2, 3))
row("shape", f.fftn, a, s=(None, 2))
row("empty axes", f.rfftn, x, axes=())
row("real", f.rfft, z)
row("real", f.ihfft, z)
row("plan", f.fft, x, plan=1)
row("workers", f.dct, x, workers=0)
row("negative", f.next_fast_len, -1)
row("fraction", f.prev_fast_len, 1.5)
row("device", f.fftfreq, 5, device="cpu")
row("empty batch", f.fft, np.empty((0, 3)))
row("empty batch", f.dct, np.empty((0, 3)))
row("empty matrix", dft, 0)
row("bad scale", dft, 4, scale="unknown")
row("breakpoint", detrend, x, bp=5)
row("complex ortho", f.dct, z, norm="ortho", orthogonalize=False)
row("odd transform", f.dst, x, type=4, n=7)
row("singleton", f.idst, [2], type=2)
row("singleton", f.dct, [2], type=4)
row("three axes", f.fftn, np.arange(24).reshape(2, 3, 4), axes=(1, 2, 0))
row("strides", f.fft, a[:, ::-1])
row("axes", f.fftn, x, axes=0.5)
row("axis", f.fft, x, axis=-2)
row("fast bound", f.next_fast_len, 2**62)

# Plot data used by the linked tutorial examples.
import matplotlib.pyplot as plt
from matplotlib.collections import LineCollection
fig, axes = plt.subplots(2, 3)
print("axes", axes.T.shape, axes.T[2, 0] is axes[0, 2])
lines = axes[0, 0].stem(x, linefmt="k-", markerfmt="k.", basefmt=" ")
for line in lines:
    line.set_alpha(0.1)
print("stems", len(lines), lines.markerline.get_marker(), len(lines.stemlines.get_segments()))
lc = axes[0, 1].add_collection(LineCollection([[(0, 0), (1, 1)], [(1, 1), (2, 0)]],
                                             array=[0.25, 0.75], cmap="twilight"))
fig.colorbar(lc)
print("colors", lc.get_array().tolist(), lc.get_cmap().name, [float(v) for v in lc.get_clim()])
plt.close(fig)
