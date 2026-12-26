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

# Hermitian transforms: the last transformed axis carries the half spectrum.
for name in ("hfft2", "hfftn", "ihfft2", "ihfftn"):
    fn = getattr(f, name)
    row(name, fn, [[1, 2], [3, 4]])
    row((name, "axes"), fn, np.arange(6).reshape(2, 3), s=(3, 5), axes=(1, 0))
row("complex hfftn", f.hfftn, z.reshape(2, 2), s=(3, 4), norm="ortho")
row("complex ihfft2", f.ihfft2, z.reshape(2, 2))
for name in ("dct", "dst", "idct", "idst"):
    for v in (np.array([1e308, 0]), np.array([2e38, 0], dtype=np.float32)):
        row(("large IV", name, v.dtype.name), getattr(f, name), v, type=4, norm="ortho")

row("large odd IV", f.dct, [1e308, 0, 0], type=4, norm="ortho")
print("cropped layout", f.dct(a, n=2).strides, f.dst(a.astype(complex).T).strides)
print("sine layout", f.dst(a.astype(float).T, n=1, axis=0).strides)

bad = np.array([1., np.nan, 3.])
row("nonfinite", detrend, bad, overwrite_data=True)
print("unchanged", bad.tolist())
row("infinite", detrend, [1., np.inf, 3.])
# (no overflow; the last digits are rounding, which differs by the least-squares method)
row("large fit", lambda: bool(np.allclose(detrend([1e308] * 3) / 1e308, 0, atol=1e-14)))
for bp in (-1, [], [2.]):
    row(("breaks", bp), detrend, [1, 3, 5, 7], bp=bp)
row("empty fit", detrend, [])

v = np.arange(6).reshape(2, 3)
for y in (f.fft(v, axis=0), f.rfft(v.astype(float).T, axis=0), f.ifft(v.astype(complex).T)):
    print("layout", y.strides, y.ravel(order="K").real.tolist())
print("singleton layout", f.fft(v[:1], axis=0).strides)
with np.errstate(all="raise"):
    row("tiny", f.fft, [1e-310, 1e-310], norm="ortho")
    print("restored", np.geterr()["under"])
for name in ("hfft", "irfft"):
    for dtype in (float, complex):
        print("zero signs", name, np.signbit(getattr(f, name)(np.array([-0., 0.], dtype=dtype))).tolist())

import os
minimum = -os.cpu_count()
row("worker limit", f.fft, [1, 2], workers=minimum)
try:
    f.fft([1, 2], workers=minimum - 1)
except Exception as exc:
    # Keep this row portable across machines of different sizes.
    print("worker range", type(exc).__name__, str(exc).replace(str(minimum - 1), "below").replace(str(minimum), "minimum"))
row("orthogonalize", f.dct, [1, 2], orthogonalize="False")
row("unhashable norm", f.fft, [1, 2], norm=[])
row("fractional n", f.fft, [1, 2, 3], n=2.5)
row("none axis", f.fft, [1, 2, 3], axis=None)
row("negative sqrt", dft, -1, scale="sqrtn")
row("next array", f.next_fast_len, np.array(11))
row("prev array", f.prev_fast_len, np.array(11))

fig, ax = plt.subplots()
stem = ax.stem([1, 2], label="S", basefmt=None)
line, = ax.plot([1, 2], label="L")
print("legend order", [t.get_text() for t in ax.legend().get_texts()])
print("stem label", stem.get_label(), stem.markerline.get_label())
print("default base", stem.baseline.get_linestyle(), stem.baseline.get_visible())
print("visible", line.get_visible())
line.set_visible(False)
print("hidden", line.get_visible())
print("no marker", repr(ax.stem([1, 2], markerfmt=" ").markerline.get_marker()))
print("horizontal", ax.stem([1, 2], orientation="horizontal", bottom=3).stemlines.get_segments()[0].tolist())
print("positional", ax.stem([1, 2], [3, 4], "k-").stemlines.get_colors().tolist())
print("format override", ax.stem([1, 2], [3, 4], "k-", linefmt="b-").stemlines.get_colors().tolist())
row("extra format", ax.stem, [1, 2], [3, 4], "k-", "o")
plt.close(fig)

fig, ax = plt.subplots()
segments = [[(i, 0), (i, 1)] for i in range(3)]
masked = ax.add_collection(LineCollection(segments, array=[0, np.nan, 1], cmap="gray"))
fixed = ax.add_collection(LineCollection(segments, array=[1, 2, 3], colors="red"))
mapped = ax.add_collection(LineCollection(segments, array=[1, 2, 3], cmap="gray"))
fig.canvas.draw()
print("masked", masked.get_colors().tolist())
print("explicit", fixed.get_colors().tolist())
print("mapped", mapped.get_array().dtype, mapped.get_colors().tolist())
mapped.set_clim(1, 5)
fig.canvas.draw()
print("remapped", mapped.get_colors().tolist())
plt.close(fig)

import io
import re


def strokes(fig):
    svg = io.StringIO()
    fig.savefig(svg, format="svg")
    # Agg omits transparent strokes; Sagebrush writes them with zero opacity.
    return [c for tag in svg.getvalue().split(">") if 'stroke-opacity="0"' not in tag
            for c in re.findall(r'stroke(?:="|: )(#[0-9a-f]{6})', tag)]


def needs_mask(lc):
    # A real masked array is required. Sagebrush must refuse before exposing any data.
    if sys.implementation.name == "cpython":
        return bool(lc.get_array().mask.any())
    try:
        lc.get_array()
    except NotImplementedError as exc:
        return str(exc) == (
            "LineCollection.get_array() is not supported for masked or non-finite input values "
            "because Sagebrush lacks numpy.ma. set_array(), drawing, get_colors(), colorbars "
            "and set_clim() still work.")
    return False


fig, ax = plt.subplots()
ax.set_axis_off()
lc = ax.add_collection(LineCollection(segments, array=[0, np.nan, 1], cmap="gray"))
fig.canvas.draw()
print("needs mask", needs_mask(lc), strokes(fig))
lc.set_array([0., 0., 1.])
lc.get_array()[1] = 0.5
fig.canvas.draw()
print("in place", lc.get_array().tolist(), lc.get_colors().tolist())
lc.get_array()[0] = np.nan
fig.canvas.draw()
print("nan in place", lc.get_array().tolist(), lc.get_colors().tolist())
lc.set_array([np.inf, 0.5, -np.inf])
fig.canvas.draw()
print("set masked", needs_mask(lc), lc.get_colors().tolist(), strokes(fig))
lc.set_array(A=None)
fig.canvas.draw()
print("cleared", lc.get_array(), strokes(fig))
plt.close(fig)

fig, ax = plt.subplots()
ax.set_axis_off()
lc = ax.add_collection(LineCollection(segments, array=[0., 0., 1.], cmap="gray"))
lc.get_array()[1] = 0.5
fig.canvas.draw()
print("before draw", lc.get_array().tolist(), lc.get_colors().tolist())
print("svg strokes", strokes(fig))
lc.get_array()[:] = [np.inf, np.nan, -np.inf]
fig.canvas.draw()
print("nonfinite edits", lc.get_colors().tolist(), strokes(fig))
lc.set_clim(1, 1)
fig.canvas.draw()
print("constant range", lc.get_colors().tolist(), strokes(fig))
plt.close(fig)


class MaskedInput:
    mask = [True, False, False]

    def __array__(self, dtype=None, copy=None):
        return np.asarray([0., 1., 1.], dtype=dtype, copy=copy)


values = MaskedInput()
if sys.implementation.name == "cpython":
    values = np.ma.array(np.asarray(values), mask=values.mask)
fig, ax = plt.subplots()
ax.set_axis_off()
lc = ax.add_collection(LineCollection(segments, array=values, cmap="gray"))
print("explicit mask", needs_mask(lc))
fig.canvas.draw()
print("masked constant", lc.get_colors().tolist(), strokes(fig))
plt.close(fig)


def gray_strip(cb):
    # Compare every RGBA cell, top to bottom: Agg's drawn mesh and Sagebrush's PNG.
    if sys.implementation.name == "cpython":
        rgba = cb.solids.get_facecolors()[::-1, None, :]
    else:
        import base64
        png = base64.b64decode(cb.ax._prims[0].href.split(",", 1)[1])
        rgba = plt.imread(io.BytesIO(png), format="png")
        if cb.orientation == "horizontal":
            rgba = rgba[0, ::-1, None, :]
    pixels = (rgba * 255).round().astype(int)
    return np.array_equal(pixels, [[[i, i, i, 255]] for i in range(255, -1, -1)])


for kind, data in (("nan", [0, np.nan, 1]), ("explicit", values)):
    fig, ax = plt.subplots()
    lc = ax.add_collection(LineCollection(segments, array=data, cmap="gray", label=kind))
    cb = fig.colorbar(lc)
    legend = ax.legend()
    fig.canvas.draw()
    print(kind, "legend", [text.get_text() for text in legend.get_texts()])
    print(kind, "colorbar", float(cb.vmin), float(cb.vmax), gray_strip(cb), lc.get_clim(), lc.get_colors().tolist())
    lc.set_clim(-1, 3)
    fig.canvas.draw()
    print(kind, "bar limits", tuple(map(float, cb.ax.get_ylim())), lc.get_colors().tolist())
    lc.set_array(data)
    lc.autoscale()
    fig.canvas.draw()
    print(kind, "bar rescaled", float(cb.vmin), float(cb.vmax), lc.get_clim(), lc.get_colors().tolist())
    plt.close(fig)

    fig, ax = plt.subplots()
    lc = ax.add_collection(LineCollection(segments, array=[-1., 0., 3.], cmap="gray"))
    lc.set_array(data)
    lc.autoscale_None()
    fig.canvas.draw()
    print(kind, "autoscale_None", lc.get_clim(), lc.get_colors().tolist())
    lc.autoscale()
    fig.canvas.draw()
    print(kind, "autoscale", lc.get_clim(), lc.get_colors().tolist())
    lc.set_clim(0, 2)
    fig.canvas.draw()
    print(kind, "set_clim", lc.get_clim(), lc.get_colors().tolist())
    plt.close(fig)

fig, ax = plt.subplots()
lc = ax.add_collection(LineCollection(segments, array=[np.inf, np.nan, -np.inf], cmap="gray"))
cb = plt.colorbar(lc, orientation="horizontal")
fig.canvas.draw()
print("all masked", float(cb.vmin), float(cb.vmax), gray_strip(cb), lc.get_clim(), lc.get_colors().tolist())
lc.set_array([])
lc.autoscale()
fig.canvas.draw()
print("empty with bar", lc.get_clim(), tuple(map(float, cb.ax.get_xlim())))
plt.close(fig)

lc = LineCollection(segments)
row("no array", lc.autoscale)
row("no array None", lc.autoscale_None)
lc.set_array([])
lc.autoscale()
print("empty bounds", lc.get_clim())
lc.set_clim(vmax=4)
lc.set_array(values)
lc.autoscale_None()
print("partial bounds", lc.get_clim())
lc.set_array([0., 1., 2.])
lc.get_array()[1] = np.nan
lc.autoscale()
print("live nan bounds", lc.get_clim())
