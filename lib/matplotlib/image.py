"""matplotlib.image in Sagebrush: imread and imsave, for PNG files (lib/_png.py)."""

import os


def imread(fname, format=None):
    """matplotlib's imread for PNG files: float32 values in [0, 1], (h, w)
    for grayscale, (h, w, 3) for RGB and (h, w, 4) for RGBA (a palette or
    grayscale with alpha comes back as RGBA).  Other formats raise
    NotImplementedError."""
    import _png
    return _png.read(fname, format)


def imsave(fname, arr, vmin=None, vmax=None, cmap=None, format=None, origin=None, dpi=100, *, metadata=None,
           pil_kwargs=None):
    """matplotlib's imsave, for PNG files: a 2-D array through the colormap (rcParams' image.cmap, viridis by
    default) between vmin and vmax (the data's own range by default; NaN transparent), or an (h, w, 3) or
    (h, w, 4) array of colors (uint8, or floats in [0, 1]), one pixel each; origin 'lower' (or rcParams'
    image.origin) puts the first row at the bottom.  fname a path (its extension the format) or a binary file
    (rcParams' savefig.format).  Everything is checked before the file is touched; other formats raise
    NotImplementedError."""
    import math
    import numpy as np
    from matplotlib import rcParams
    if format is None:
        if isinstance(fname, (str, os.PathLike)):
            ext = os.path.splitext(os.fspath(fname))[1][1:].lower()
            if not ext:
                raise ValueError("unknown file extension: ")
            format = ext
        else:
            format = rcParams.get("savefig.format", "png")  # (a file object: no name to read the format from)
    if str(format).lower() != "png":
        raise NotImplementedError("imsave(format=%r): Sagebrush's matplotlib writes PNG images only" % (format,))
    if metadata is not None or pil_kwargs is not None:
        raise NotImplementedError("imsave(metadata=, pil_kwargs=): not supported by Sagebrush's matplotlib")
    if origin is None:
        origin = rcParams.get("image.origin", "upper")
    if origin not in ("upper", "lower"):
        raise ValueError("%r is not a valid value for origin. Supported values are 'upper', 'lower'" % (origin,))
    # (the colormap checked whatever the array's shape, as matplotlib's: before anything is written)
    from matplotlib.colors import Colormap as _Colormap
    cm = cmap if cmap is not None else rcParams.get("image.cmap", "viridis")
    if not isinstance(cm, (str, _Colormap)):
        # (only a name or a Colormap, as matplotlib's: a list its TypeError, another value its ValueError, before
        # the destination is touched)
        try:
            hash(cm)
        except TypeError:
            raise TypeError("cannot use '%s' as a dict key (unhashable type: '%s')" % (type(cm).__name__, type(cm).__name__)) from None
        raise ValueError("%r is not a valid value for cmap." % (cm,))
    if isinstance(cm, str):
        import matplotlib.pyplot as _plt
        try:
            _plt.get_cmap(cm)  # (an unknown name matplotlib's ValueError, never another colormap)
        except ValueError as e:
            raise ValueError(str(e).replace("for name.", "for cmap.") + "\nSee `matplotlib.bivar_colormaps()` and "
                             "`matplotlib.multivar_colormaps()` for bivariate and multivariate colormaps") from None
    a = np.asanyarray(arr)
    if a.ndim == 3 and a.shape[-1] in (3, 4):
        if a.size == 0:
            raise ValueError("zero-size array to reduction operation maximum which has no identity")
        # (colors: uint8 as they are, floats in [0, 1] times 255 (truncated), as matplotlib's to_rgba(bytes=True);
        # any other dtype matplotlib's ValueError)
        if a.dtype == np.uint8:
            px = a
        elif a.dtype.kind == "f":
            f = np.asarray(a, dtype=float)
            # (floats outside [0, 1] matplotlib's ValueError, not wrapped into a byte, whatever NaN there is beside
            # them; a NaN pixel transparent)
            v = f[~np.isnan(f)]
            if v.size and (v.max() > 1 or v.min() < 0):
                raise ValueError("Floating point image RGB values must be in the [0,1] range")
            px = (np.nan_to_num(f, nan=0.0) * 255).astype(np.uint8)
        else:
            raise ValueError("Image RGB array must be uint8 or floating point; found %s" % a.dtype)
        if px.shape[-1] == 3:
            px = np.concatenate([px, np.full(px.shape[:2] + (1,), 255, dtype=np.uint8)], axis=-1)
        if a.dtype.kind == "f":
            px = np.where(np.isnan(f).any(axis=-1)[..., None], np.uint8(0), px)
    elif a.ndim == 2:
        if a.size == 0:
            raise ValueError("cannot write empty image")
        from _graphics import image_rgba
        # (float32 data normalized in float32, as matplotlib's Normalize: the colors its rounding picks)
        F = np.asarray(a, dtype=np.float32 if a.dtype == np.float32 else float)
        # (the data's own range as matplotlib's Normalize autoscales it: a NaN in it makes the limits NaN, and a lower
        # limit of -inf (np.log of a 0, or vmin=-inf) below a larger upper one makes every value NaN, every pixel the
        # transparent "bad" color; equal limits, -inf too, every value 0, the first color)
        lo = float(vmin) if vmin is not None else float(F.min())
        hi = float(vmax) if vmax is not None else float(F.max())
        if lo > hi:
            # (reversed limits, given or with the data's own (vmin=2 alone): matplotlib's Normalize refuses them)
            raise ValueError("minvalue must be less than or equal to maxvalue")
        if math.isnan(lo) or math.isnan(hi) or (lo == -math.inf and hi != lo):
            px = np.zeros(F.shape + (4,), dtype=np.uint8)
        elif lo == hi:
            # (equal limits: every value 0, the colormap's first color, NaN too, as matplotlib's Normalize)
            px = image_rgba(np.zeros(F.shape, dtype=F.dtype), cm, lo, hi)
        elif math.isfinite(lo) and math.isfinite(hi):
            # (matplotlib's Normalize and lookup, step for step: the limits float64 (process_value reads a scalar
            # as a one-element list), the data shifted and then scaled in place, each step computed in float64 and
            # stored back in the data's own type (float32 stays float32); then t N in that type, N itself the last
            # color, below 0 the under color, above N the over one, NaN the bad one)
            cmo = _plt_get_cmap(cm) if isinstance(cm, str) else cm
            with np.errstate(invalid="ignore", over="ignore"):
                t = (F.astype(float) - lo).astype(F.dtype)
                t = (t.astype(float) / (hi - lo)).astype(F.dtype)
                xa = t * F.dtype.type(cmo.N)
            nan = np.isnan(xa)
            xa = np.where(nan, 0, xa)
            xa = np.where(xa == cmo.N, cmo.N - 1, xa)
            xa = np.where(xa < 0, -1, xa)
            idx = np.clip(xa, -1, cmo.N).astype(int)
            px = np.asarray(cmo(idx, bytes=True), dtype=np.uint8)
            if nan.any():
                px = np.where(nan[..., None], np.asarray(cmo(np.array([np.nan]), bytes=True), dtype=np.uint8)[0], px)
        else:
            # (an infinite limit: the finite values the colormap's first color, as matplotlib's (x - lo) / inf, the
            # infinities transparent)
            with np.errstate(invalid="ignore", divide="ignore"):
                px = image_rgba(F, cm, lo, hi)
    else:
        raise ValueError("Third dimension must be 3 or 4")
    if origin == "lower":
        px = px[::-1]
    data = _png_bytes(np.ascontiguousarray(px, dtype=np.uint8), dpi)
    if isinstance(fname, (str, os.PathLike)):
        with open(fname, "wb") as f:
            f.write(data)
    else:
        fname.write(data)


def _plt_get_cmap(name):
    import matplotlib.pyplot as _plt
    return _plt.get_cmap(name)


def _png_bytes(px, dpi):
    """An (h, w, 4) uint8 array as an RGBA PNG, its pixel density dpi (a pHYs chunk, as matplotlib writes)."""
    import struct, zlib
    h, w = int(px.shape[0]), int(px.shape[1])
    raw, row = px.tobytes(), w * 4
    data = b"".join(b"\x00" + raw[i * row:(i + 1) * row] for i in range(h))

    def chunk(t, d):
        return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)
    ppm = int(round(float(dpi) / 0.0254))
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0))
            + chunk(b"pHYs", struct.pack(">IIB", ppm, ppm, 1)) + chunk(b"IDAT", zlib.compress(data, 6))
            + chunk(b"IEND", b""))


try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
