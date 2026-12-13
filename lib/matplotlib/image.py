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
    image.origin) puts the first row at the bottom.  fname a path or a binary file.  Other formats raise
    NotImplementedError."""
    import numpy as np
    from matplotlib import rcParams
    if format is None:
        name = fname if isinstance(fname, str) else getattr(fname, "name", "")
        ext = os.path.splitext(str(name))[1][1:].lower() if isinstance(name, (str, os.PathLike)) else ""
        format = ext or rcParams.get("savefig.format", "png")
    if str(format).lower() != "png":
        raise NotImplementedError("imsave(format=%r): Sagebrush's matplotlib writes PNG images only" % (format,))
    if metadata is not None or pil_kwargs is not None:
        raise NotImplementedError("imsave(metadata=, pil_kwargs=): not supported by Sagebrush's matplotlib")
    if origin is None:
        origin = rcParams.get("image.origin", "upper")
    a = np.asanyarray(arr)
    if a.ndim == 3 and a.shape[-1] in (3, 4):
        # (colors: uint8 as they are, floats in [0, 1] times 255 (truncated), as matplotlib's to_rgba(bytes=True))
        if a.dtype == np.uint8:
            px = a
        else:
            f = np.asarray(a, dtype=float)
            # (floats outside [0, 1] matplotlib's ValueError, not wrapped into a byte; a NaN passes its check, as
            # matplotlib's max/min comparison, and is 0)
            if f.size and (f.max() > 1 or f.min() < 0):
                raise ValueError("Floating point image RGB values must be in the [0,1] range")
            px = (np.nan_to_num(f, nan=0.0) * 255).astype(np.uint8)
        if px.shape[-1] == 3:
            px = np.concatenate([px, np.full(px.shape[:2] + (1,), 255, dtype=np.uint8)], axis=-1)
        if a.dtype != np.uint8:
            # (a pixel with a NaN in it transparent, as matplotlib masks it)
            px = np.where(np.isnan(f).any(axis=-1)[..., None], np.uint8(0), px)
    elif a.ndim == 2:
        from _graphics import image_rgba
        import math
        F = np.asarray(a, dtype=float)
        # (the data's own range, as matplotlib's Normalize autoscales it: a NaN or an infinity in it makes the limits
        # not finite, and then every pixel the transparent "bad" color, as matplotlib's)
        lo = float(vmin) if vmin is not None else (float(F.min()) if F.size else 0.0)
        hi = float(vmax) if vmax is not None else (float(F.max()) if F.size else 1.0)
        if not (math.isfinite(lo) and math.isfinite(hi)):
            px = np.zeros(F.shape + (4,), dtype=np.uint8)
        else:
            # (with finite limits, +inf is the colormap's "over" color and -inf its "under" one (its top and bottom,
            # matplotlib's defaults), NaN the transparent "bad" one)
            F = np.where(F == np.inf, max(hi, lo), np.where(F == -np.inf, lo, F))
            px = image_rgba(F, cmap if cmap is not None else rcParams.get("image.cmap", "viridis"), lo, hi)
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
