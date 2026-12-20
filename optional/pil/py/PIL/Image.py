"""PIL.Image in Sagebrush: Pillow 12.3.0's Image module, the minimal subset.

Images of mode "1", "L", "LA", "RGB", "RGBA", "P" (opened from a PNG file) and
"I;16" (16-bit gray PNG files and Image.new): open (PNG), new, fromarray,
frombytes, merge; on an image size/width/height/mode/format/info, save (PNG),
convert between 1, L, LA, RGB and RGBA (and from P), resize (every filter),
reduce, thumbnail, crop, copy, transpose, rotate by multiples of 90 degrees,
getpixel/putpixel/load, split, getbands, tobytes, np.asarray/np.array, and
the notebook display (_repr_png_).  Everything else Pillow has raises
NotImplementedError ("... is not in Sagebrush yet").

The pixel arithmetic (convert, resize, reduce, the getpixel/putpixel and
fill rules) is ported from Pillow 12.3.0's C sources (src/libImaging/Convert.c,
Resample.c, Reduce.c, Geometry.c and src/_imaging.c) and its Python layer
(src/PIL/Image.py); Pillow is HPND / MIT-CMU licensed (PIL._pil_license,
NOTICE.md).
"""

import enum
import hashlib
import io
import math
import operator
import os
import warnings

import numpy as np

from PIL import UnidentifiedImageError
from PIL import _pil_png
from PIL import _pil_resample
from PIL import _pil_names


class DecompressionBombWarning(RuntimeWarning):
    pass


class DecompressionBombError(Exception):
    pass


MAX_IMAGE_PIXELS = int(1024 * 1024 * 1024 // 4 // 3)


class Transpose(enum.IntEnum):
    FLIP_LEFT_RIGHT = 0
    FLIP_TOP_BOTTOM = 1
    ROTATE_90 = 2
    ROTATE_180 = 3
    ROTATE_270 = 4
    TRANSPOSE = 5
    TRANSVERSE = 6


class Transform(enum.IntEnum):
    AFFINE = 0
    EXTENT = 1
    PERSPECTIVE = 2
    QUAD = 3
    MESH = 4


class Resampling(enum.IntEnum):
    NEAREST = 0
    BOX = 4
    BILINEAR = 2
    HAMMING = 5
    BICUBIC = 3
    LANCZOS = 1


class Dither(enum.IntEnum):
    NONE = 0
    ORDERED = 1
    RASTERIZE = 2
    FLOYDSTEINBERG = 3


class Palette(enum.IntEnum):
    WEB = 0
    ADAPTIVE = 1


class Quantize(enum.IntEnum):
    MEDIANCUT = 0
    MAXCOVERAGE = 1
    FASTOCTREE = 2
    LIBIMAGEQUANT = 3


FLIP_LEFT_RIGHT = 0
FLIP_TOP_BOTTOM = 1
ROTATE_90 = 2
ROTATE_180 = 3
ROTATE_270 = 4
TRANSPOSE = 5
TRANSVERSE = 6
AFFINE = 0
EXTENT = 1
PERSPECTIVE = 2
QUAD = 3
MESH = 4
NEAREST = 0
BOX = 4
BILINEAR = 2
HAMMING = 5
BICUBIC = 3
LANCZOS = 1
NONE = 0
ORDERED = 1
RASTERIZE = 2
FLOYDSTEINBERG = 3
WEB = 0
ADAPTIVE = 1
MEDIANCUT = 0
MAXCOVERAGE = 1
FASTOCTREE = 2
LIBIMAGEQUANT = 3

MODES = ["1", "CMYK", "F", "HSV", "I", "I;16", "I;16B", "I;16L", "I;16N", "L", "LA", "La", "LAB", "P", "PA",
         "RGB", "RGBA", "RGBa", "RGBX", "YCbCr"]

_pil_bands = {"1": ("1",), "L": ("L",), "P": ("P",), "LA": ("L", "A"), "RGB": ("R", "G", "B"),
              "RGBA": ("R", "G", "B", "A"), "I;16": ("I",)}
_pil_nbands = {"1": 1, "L": 1, "P": 1, "LA": 2, "RGB": 3, "RGBA": 4, "I;16": 1}
_pil_all_modes = frozenset(MODES + ["I;16S", "I;16BS", "I;32", "I;32B", "I;32S", "I;32BS"])
_pil_modebands = {"1": 1, "L": 1, "P": 1, "I": 1, "I;16": 1, "F": 1, "LA": 2, "La": 2, "PA": 2, "RGB": 3,
                  "YCbCr": 3, "LAB": 3, "HSV": 3, "RGBA": 4, "RGBa": 4, "RGBX": 4, "CMYK": 4}
_pil_modetype = {"1": "L", "L": "L", "P": "L", "I": "I", "I;16": "L", "F": "F", "LA": "L", "La": "L",
                 "PA": "L", "RGB": "L", "YCbCr": "L", "LAB": "L", "HSV": "L", "RGBA": "L", "RGBa": "L",
                 "RGBX": "L", "CMYK": "L"}
_pil_modebase = {"1": "L", "L": "L", "LA": "L", "La": "L", "P": "P", "PA": "RGB", "RGB": "RGB", "RGBA": "RGB",
                 "RGBa": "RGB", "RGBX": "RGB", "I": "L", "I;16": "L", "F": "L", "CMYK": "RGB",
                 "YCbCr": "RGB", "LAB": "RGB", "HSV": "RGB"}

_pil_extensions = {
    ".apng": "PNG", ".avif": "AVIF", ".avifs": "AVIF", ".blp": "BLP", ".bmp": "BMP", ".bufr": "BUFR",
    ".bw": "SGI", ".cur": "CUR", ".dcx": "DCX", ".dds": "DDS", ".dib": "DIB", ".emf": "WMF", ".eps": "EPS",
    ".fit": "FITS", ".fits": "FITS", ".flc": "FLI", ".fli": "FLI", ".ftc": "FTEX", ".ftu": "FTEX",
    ".gbr": "GBR", ".gif": "GIF", ".grib": "GRIB", ".h5": "HDF5", ".hdf": "HDF5", ".icb": "TGA",
    ".icns": "ICNS", ".ico": "ICO", ".iim": "IPTC", ".im": "IM", ".j2c": "JPEG2000", ".j2k": "JPEG2000",
    ".jfif": "JPEG", ".jp2": "JPEG2000", ".jpc": "JPEG2000", ".jpe": "JPEG", ".jpeg": "JPEG",
    ".jpf": "JPEG2000", ".jpg": "JPEG", ".jpx": "JPEG2000", ".mpeg": "MPEG", ".mpg": "MPEG", ".mpo": "MPO",
    ".msp": "MSP", ".palm": "PALM", ".pbm": "PPM", ".pcd": "PCD", ".pcx": "PCX", ".pdf": "PDF",
    ".pfm": "PPM", ".pgm": "PPM", ".png": "PNG", ".pnm": "PPM", ".ppm": "PPM", ".ps": "EPS", ".psd": "PSD",
    ".pxr": "PIXAR", ".qoi": "QOI", ".ras": "SUN", ".rgb": "SGI", ".rgba": "SGI", ".sgi": "SGI",
    ".tga": "TGA", ".tif": "TIFF", ".tiff": "TIFF", ".vda": "TGA", ".vst": "TGA", ".webp": "WEBP",
    ".wmf": "WMF", ".xbm": "XBM", ".xpm": "XPM",
}
# Pillow's writers (Image.SAVE)
_pil_save_formats = frozenset(["AVIF", "BLP", "BMP", "DDS", "DIB", "EPS", "GIF", "ICNS", "ICO", "IM", "JPEG",
                               "JPEG2000", "MPO", "MSP", "PALM", "PCX", "PDF", "PNG", "PPM", "QOI", "SGI",
                               "TGA", "TIFF", "WEBP", "XBM", "BUFR", "GRIB", "HDF5", "WMF"])

# Pillow's image file formats, in the order Image.open tries them (the five
# preinit() registers, then the rest as init() does), each with its plugin's
# _accept test of the file's first 16 bytes (Pillow 12.3.0's *ImagePlugin.py);
# a format whose plugin has no test is tried on every file (None here:
# Sagebrush's PIL doesn't recognize those files, except TGA's, from its
# header checks).  Sagebrush's PIL reads PNG and refuses the others.
def _pil_i16(b, o=0):
    return b[o] | (b[o + 1] << 8)


def _pil_i32(b, o=0):
    return b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)


def _pil_tga(b):
    # (TgaImagePlugin._open's header checks)
    if len(b) < 18:
        return False
    w, h, depth = _pil_i16(b, 12), _pil_i16(b, 14), b[16]
    if b[1] not in (0, 1) or w <= 0 or h <= 0 or depth not in (1, 8, 16, 24, 32):
        return False
    if b[2] not in (1, 2, 3, 9, 10, 11):
        return False
    return not b[1] or b[7] in (16, 24, 32)


_pil_formats = [
    ("BMP", lambda b: b.startswith(b"BM")),
    ("DIB", lambda b: len(b) >= 4 and _pil_i32(b) in (12, 40, 52, 56, 64, 108, 124)),
    ("GIF", lambda b: b.startswith((b"GIF87a", b"GIF89a"))),
    ("JPEG", lambda b: b.startswith(b"\xff\xd8\xff")),
    ("PPM", lambda b: len(b) >= 2 and b.startswith(b"P") and b[1] in b"0123456fy"),
    ("PNG", lambda b: b.startswith(_pil_png.SIGNATURE)),
    ("AVIF", lambda b: b[4:8] == b"ftyp" and b[8:12] in (b"avif", b"avis", b"mif1", b"msf1")),
    ("BLP", lambda b: b.startswith((b"BLP1", b"BLP2"))),
    ("BUFR", lambda b: b.startswith((b"BUFR", b"ZCZC"))),
    # (CurImagePlugin._open: a file with no cursors isn't one)
    ("CUR", lambda b: b.startswith(b"\0\0\2\0") and len(b) >= 6 and _pil_i16(b, 4) > 0),
    ("PCX", lambda b: len(b) >= 2 and b[0] == 10 and b[1] in (0, 2, 3, 5)),
    ("DCX", lambda b: len(b) >= 4 and _pil_i32(b) == 0x3ADE68B1),
    ("DDS", lambda b: b.startswith(b"DDS ")),
    ("EPS", lambda b: b.startswith(b"%!PS") or (len(b) >= 4 and _pil_i32(b) == 0xC6D3D0C5)),
    ("FITS", lambda b: b.startswith(b"SIMPLE")),
    ("FLI", lambda b: len(b) >= 16 and _pil_i16(b, 4) in (0xAF11, 0xAF12) and _pil_i16(b, 14) in (0, 3)),
    ("FTEX", lambda b: b.startswith(b"FTEX")),
    ("GBR", lambda b: len(b) >= 8 and _pil_i32(b, 0) >= 20 and _pil_i32(b, 4) in (1, 2)),
    ("GRIB", lambda b: len(b) >= 8 and b.startswith(b"GRIB") and b[7] == 1),
    ("HDF5", lambda b: b.startswith(b"\x89HDF\r\n\x1a\n")),
    ("JPEG2000", lambda b: b.startswith((b"\xff\x4f\xff\x51", b"\x00\x00\x00\x0cjP  \x0d\x0a\x87\x0a"))),
    ("ICNS", lambda b: b.startswith(b"icns")),
    ("ICO", lambda b: b.startswith(b"\0\0\1\0")),
    ("IM", None), ("IMT", None), ("IPTC", None),
    ("MCIDAS", lambda b: b.startswith(b"\x00\x00\x00\x00\x00\x00\x00\x04")),
    ("MPEG", lambda b: b.startswith(b"\x00\x00\x01\xb3")),
    ("TIFF", lambda b: b.startswith((b"MM\x00\x2a", b"II\x2a\x00", b"MM\x2a\x00", b"II\x00\x2a", b"MM\x00\x2b",
                                     b"II\x2b\x00"))),
    ("MSP", lambda b: b.startswith((b"DanM", b"LinS"))),
    ("PCD", None),
    ("PIXAR", lambda b: b.startswith(b"\200\350\000\000")),
    ("PSD", lambda b: b.startswith(b"8BPS")),
    ("QOI", lambda b: b.startswith(b"qoif")),
    ("SGI", lambda b: len(b) >= 2 and (b[0] << 8 | b[1]) == 474),
    ("SPIDER", None),
    ("SUN", lambda b: len(b) >= 4 and (b[0] << 24 | b[1] << 16 | b[2] << 8 | b[3]) == 0x59A66A95),
    ("TGA", _pil_tga),
    ("WEBP", lambda b: b.startswith(b"RIFF") and b[8:12] == b"WEBP" and b[12:16] in (b"VP8 ", b"VP8X", b"VP8L")),
    ("WMF", lambda b: b.startswith((b"\xd7\xcd\xc6\x9a\x00\x00", b"\x01\x00\x00\x00"))),
    ("XBM", lambda b: b.lstrip().startswith(b"#define")),
    ("XPM", lambda b: b.startswith(b"/* XPM */")),
    ("XVTHUMB", lambda b: b.startswith(b"P7 332")),
]
_pil_format_ids = [f[0] for f in _pil_formats]
_pil_format_test = dict(_pil_formats)


def _pil_closed():
    return ValueError("Operation on closed image")


def _pil_absent(what, hint=""):
    return NotImplementedError("PIL.%s is not in Sagebrush yet%s" % (what, hint))


def getmodebase(mode):
    if mode not in _pil_modebase:
        raise KeyError(mode)
    return _pil_modebase[mode]


def getmodetype(mode):
    if mode not in _pil_modetype:
        raise KeyError(mode)
    return _pil_modetype[mode]


def getmodebands(mode):
    if mode not in _pil_modebands:
        raise KeyError(mode)
    return _pil_modebands[mode]


def getmodebandnames(mode):
    if mode in _pil_bands:
        return _pil_bands[mode]
    raise _pil_absent("Image.getmodebandnames(%r)" % mode)


# ---------------------------------------------------------------- helpers


def _pil_3d(a):
    """The pixels as (h, w, bands)."""
    if a.ndim == 2:
        return a.reshape((a.shape[0], a.shape[1], 1))
    return a


# (Pillow's integer arithmetic, carried out in float64, where every value
# here is an exact integer; NumPy's int64 is slower in Sagebrush)
def _pil_f(a):
    return a.astype(np.float64)


def _pil_l24(r, g, b):
    # Pillow's L24(rgb) >> 16
    v = _pil_f(r) * 19595.0 + _pil_f(g) * 38470.0 + _pil_f(b) * 7471.0 + 32768.0
    return np.floor(v / 65536.0).astype(np.uint8)


def _pil_l1000(r, g, b):
    # Pillow's L(rgb): R*299 + G*587 + B*114
    return _pil_f(r) * 299.0 + _pil_f(g) * 587.0 + _pil_f(b) * 114.0


def _pil_muldiv255(a, b):
    # MULDIV255: t = a*b + 128; ((t >> 8) + t) >> 8
    t = _pil_f(a) * _pil_f(b) + 128.0
    return np.floor((np.floor(t / 256.0) + t) / 256.0)


def _pil_tobilevel(l):
    """tobilevel: Floyd-Steinberg error diffusion of the gray levels `l`
    (int64 (h, w), already L for RGB) to 0/255, as Pillow's Convert.c."""
    h, w = l.shape[0], l.shape[1]
    out = np.zeros((h, w), dtype=np.uint8)
    rows = l.tolist()
    errors = [0] * (w + 1)
    res = []
    for y in range(h):
        line = rows[y]
        o = [0] * w
        e = 0
        l0 = l1 = 0
        for x in range(w):
            s = e + errors[x + 1]
            q = -((-s) // 16) if s < 0 else s // 16
            v = line[x] + q
            v = 0 if v <= 0 else (v if v < 256 else 255)
            ov = 255 if v > 128 else 0
            o[x] = ov
            v -= ov
            l2 = v
            d2 = v + v
            v += d2
            errors[x] = v + l0
            v += d2
            l0 = v + l1
            l1 = l2
            v += d2
            e = v
        errors[w] = l0
        res.append(o)
    if h and w:
        out = np.array(res, dtype=np.uint8).reshape((h, w))
    return out


def _pil_convert_pixels(mode, a, to, dither=True):
    """Pixels `a` of `mode` (1, L, LA, RGB, RGBA) converted to `to` (1, L, LA,
    RGB, RGBA, or the premultiplied La / RGBa), as Pillow's converters."""
    a3 = _pil_3d(a)
    h, w = a3.shape[0], a3.shape[1]
    if mode == to:
        return a.copy()
    if to == "1":
        if dither:
            if mode in ("L", "1"):
                base = a3[:, :, 0].astype(np.int64)
                if mode == "1":
                    base = np.where(a3[:, :, 0] != 0, 255, 0).astype(np.int64)
                return _pil_tobilevel(base)
            if mode == "LA":
                return _pil_tobilevel(a3[:, :, 0].astype(np.int64))
            # RGB, RGBA (through RGB): L(in) / 1000
            return _pil_tobilevel(np.floor(_pil_l1000(a3[:, :, 0], a3[:, :, 1], a3[:, :, 2]) / 1000.0).astype(np.int64))
        if mode in ("L", "LA"):
            return np.where(a3[:, :, 0] >= 128, 255, 0).astype(np.uint8)
        return np.where(_pil_l1000(a3[:, :, 0], a3[:, :, 1], a3[:, :, 2]) >= 128000, 255, 0).astype(np.uint8)
    if mode == "1":
        v = np.where(a3[:, :, 0] != 0, 255, 0).astype(np.uint8)
        if to == "L":
            return v
        return _pil_convert_pixels("L", v, to)
    if mode == "L":
        v = a3[:, :, 0]
        if to == "LA":
            return np.stack([v, np.full((h, w), 255, dtype=np.uint8)], axis=2)
        if to == "RGB":
            return np.stack([v, v, v], axis=2)
        if to == "RGBA":
            return np.stack([v, v, v, np.full((h, w), 255, dtype=np.uint8)], axis=2)
    if mode == "LA":
        if to == "L":
            return a3[:, :, 0].copy()
        if to == "RGB":
            return np.stack([a3[:, :, 0]] * 3, axis=2)
        if to == "RGBA":
            return np.stack([a3[:, :, 0], a3[:, :, 0], a3[:, :, 0], a3[:, :, 1]], axis=2)
        if to == "La":
            return np.stack([_pil_muldiv255(a3[:, :, 0], a3[:, :, 1]).astype(np.uint8), a3[:, :, 1]], axis=2)
    if mode == "La" and to == "LA":
        return _pil_unpremultiply(a3)
    if mode in ("RGB", "RGBA"):
        if to == "L":
            return _pil_l24(a3[:, :, 0], a3[:, :, 1], a3[:, :, 2])
        if to == "LA":
            alpha = a3[:, :, 3] if mode == "RGBA" else np.full((h, w), 255, dtype=np.uint8)
            return np.stack([_pil_l24(a3[:, :, 0], a3[:, :, 1], a3[:, :, 2]), alpha], axis=2)
        if to == "RGB":
            return np.array(a3[:, :, :3], copy=True)
        if to == "RGBA":
            return np.concatenate([a3, np.full((h, w, 1), 255, dtype=np.uint8)], axis=2)
        if to == "RGBa" and mode == "RGBA":
            alpha = a3[:, :, 3]
            out = np.stack([_pil_muldiv255(a3[:, :, i], alpha).astype(np.uint8) for i in range(3)] + [alpha],
                           axis=2)
            return out
    if mode == "RGBa" and to == "RGBA":
        return _pil_unpremultiply(a3)
    raise ValueError("conversion from %s to %s not supported" % (mode, to))


def _pil_unpremultiply(a3):
    """RGBa -> RGBA (rgba2rgbA) and La -> LA (la2lA)."""
    alpha = _pil_f(a3[:, :, -1])
    keep = (alpha == 255.0) | (alpha == 0.0)
    safe = np.where(alpha == 0.0, 1.0, alpha)
    out = []
    for i in range(a3.shape[2] - 1):
        c = _pil_f(a3[:, :, i])
        # CLIP8((255 * c) / alpha), an unsigned division (exact here: a quotient
        # that isn't an integer is at least 1/255 away from one)
        v = np.minimum(np.floor(255.0 * c / safe), 255.0)
        out.append(np.where(keep, c, v).astype(np.uint8))
    out.append(a3[:, :, -1])
    return np.stack(out, axis=2)


def _pil_getxy(xy):
    """_getxy: (x, y) from a sequence of length 2 (ints, or floats truncated)."""
    if not isinstance(xy, tuple) or len(xy) != 2:
        raise TypeError("argument must be sequence of length 2")
    out = []
    for v in xy:
        if isinstance(v, bool) or isinstance(v, int):
            out.append(int(v))
        elif isinstance(v, float):
            out.append(int(v))
        else:
            try:
                out.append(v.__int__())
            except Exception:
                raise TypeError("an integer is required") from None
    return out[0], out[1]


def _pil_index_int(v):
    # PyArg_ParseTuple's "i"
    if isinstance(v, float):
        raise TypeError("'float' object cannot be interpreted as an integer")
    try:
        return v.__index__()
    except Exception:
        raise TypeError("'%s' object cannot be interpreted as an integer" % type(v).__name__) from None


def _pil_is_int(v):
    # PyLong_Check (a NumPy integer isn't a Python int under CPython)
    return isinstance(v, int) and not isinstance(v, np.generic)


def _pil_seq(v, n, argn):
    """PyArg_ParseTuple's "(...)" of n items: argument `argn` as a list."""
    try:
        k = len(v)
        items = [v[i] for i in range(k)]
    except Exception:
        raise TypeError("argument %d must be %d-item sequence, not %s" % (argn, n, type(v).__name__)) from None
    if k != n:
        raise TypeError("argument %d must be tuple of length %d, not %d" % (argn, n, k))
    return items


def _pil_buffer(data):
    """The bytes of a bytes-like object `data` (the buffer protocol)."""
    if isinstance(data, (bytes, bytearray)):
        return bytes(data)
    if isinstance(data, memoryview):
        return data.tobytes()
    if isinstance(data, np.ndarray):
        if not data.flags.c_contiguous:
            raise ValueError("ndarray is not C-contiguous")
        return data.tobytes()
    import array
    if isinstance(data, array.array):
        return data.tobytes()
    raise TypeError("a bytes-like object is required, not '%s'" % type(data).__name__)


def _pil_raw_args(args, mode):
    """The arguments after the raw mode in the raw codec's arguments `args`
    (as tobytes and frombytes take them: rawmode, stride=0, ystep=1, or
    that tuple as one argument), when the raw mode is `mode`; None for
    another raw mode."""
    if len(args) == 1 and isinstance(args[0], tuple):
        args = args[0]
    if not args:
        return ()
    if not isinstance(args[0], str) or args[0] != mode:
        return None
    return args[1:]


def _pil_raw_linesize(mode, w):
    """The bytes of a row of `w` pixels in Pillow's raw layout of `mode`."""
    if mode == "1":
        return (w + 7) // 8
    if mode == "I;16":
        return w * 2
    return w * _pil_nbands[mode]


def _pil_number_index(v):
    # PyNumber_Index (PyArg_ParseTuple's "i" and "n"): an int, or an int
    # subclass, as its own value, else __index__; the error names a NumPy
    # scalar by its C type name (numpy.float32), as CPython does
    try:
        return operator.index(v)
    except TypeError as e:
        t = type(v)
        bare = "'%s' object cannot be interpreted as an integer" % t.__name__
        if t.__module__ == "numpy" and str(e) == bare:
            raise TypeError("'numpy.%s' object cannot be interpreted as an integer" % t.__name__) from None
        raise


def _pil_raw_stride(extra, encoder):
    """(stride, ystep) of the raw codec's arguments `extra` (after the raw
    mode). Pillow's encoder takes them as C ssize_t cut to C int, its
    decoder as C int."""
    if len(extra) > 2:
        raise TypeError("function takes at most 4 arguments (%d given)" % (len(extra) + 2))
    vals = []
    for v in extra:
        v = _pil_number_index(v)
        if not -2 ** 63 <= v < 2 ** 63:
            raise OverflowError("Python int too large to convert to C %s" % ("ssize_t" if encoder else "long"))
        if encoder:
            v = (v + 2 ** 31) % 2 ** 32 - 2 ** 31
        elif v >= 2 ** 31:
            raise OverflowError("signed integer is greater than maximum")
        elif v < -2 ** 31:
            raise OverflowError("signed integer is less than minimum")
        vals.append(v)
    return (vals[0] if vals else 0), (vals[1] if len(vals) > 1 else 1)


def _decompression_bomb_check(size):
    if MAX_IMAGE_PIXELS is None:
        return
    pixels = max(1, size[0]) * max(1, size[1])
    if pixels > 2 * MAX_IMAGE_PIXELS:
        raise DecompressionBombError("Image size (%d pixels) exceeds limit of %d pixels, could be decompression "
                                     "bomb DOS attack." % (pixels, 2 * MAX_IMAGE_PIXELS))
    if pixels > MAX_IMAGE_PIXELS:
        warnings.warn("Image size (%d pixels) exceeds limit of %d pixels, could be decompression bomb DOS "
                      "attack." % (pixels, MAX_IMAGE_PIXELS), DecompressionBombWarning)


def _pil_clip8(v):
    return 0 if v <= 0 else (v if v < 256 else 255)


def _pil_ink(color, mode):
    """getink: the pixel value a color (int or tuple) gives in `mode`, as a
    tuple of band values."""
    nb = _pil_nbands[mode]
    if isinstance(color, tuple) and len(color) == 1:
        color = color[0]
    r_is_int = _pil_is_int(color)
    if not r_is_int:
        if nb == 1:
            raise TypeError("color must be int or single-element tuple")
        if not isinstance(color, tuple):
            raise TypeError("color must be int or tuple")
    if mode == "I;16":
        r = int(color)
        return (r & 0xFFFF,)
    if nb == 1:
        return (_pil_clip8(int(color)),)
    if r_is_int:
        r = int(color)
        a = (r >> 24) & 255
        b = (r >> 16) & 255
        g = (r >> 8) & 255
        r = r & 255
    else:
        a = 255
        if nb == 2:
            if len(color) not in (1, 2):
                raise TypeError("color must be int, or tuple of one or two elements")
            r = _pil_index_int(color[0])
            if len(color) == 2:
                a = _pil_index_int(color[1])
            g = b = r
        else:
            if len(color) not in (3, 4):
                raise TypeError("color must be int, or tuple of one, three or four elements")
            r, g, b = (_pil_index_int(v) for v in color[:3])
            if len(color) == 4:
                a = _pil_index_int(color[3])
    ink = (_pil_clip8(r), _pil_clip8(g), _pil_clip8(b), _pil_clip8(a))
    if nb == 2:
        return (ink[0], ink[3])
    if nb == 3:
        return ink[:3]
    return ink


def _pil_check_size(size):
    if not isinstance(size, (list, tuple)):
        raise ValueError("Size must be a list or tuple")
    if len(size) != 2:
        raise ValueError("Size must be a sequence of length 2")
    if size[0] < 0 or size[1] < 0:
        raise ValueError("Width and height must be >= 0")


def _pil_dtype(mode):
    return np.uint16 if mode == "I;16" else np.uint8


def _pil_blank(mode, w, h):
    nb = _pil_nbands[mode]
    if nb == 1:
        return np.zeros((h, w), dtype=_pil_dtype(mode))
    return np.zeros((h, w, nb), dtype=np.uint8)


def _pil_typestr(dt):
    kind = dt.kind
    size = dt.itemsize
    if size == 1:
        return "|%s1" % kind
    return "<%s%d" % (kind, size)


def _pil_unsupported_mode(what, mode):
    if mode in _pil_all_modes:
        return _pil_absent("%s for mode %r" % (what, mode),
                           " (Sagebrush's PIL has it for modes 1, L, LA, RGB, RGBA and I;16)")
    return ValueError("unrecognized image mode")


def _pil_splitext(name):
    base = name.replace("\\", "/").split("/")[-1]
    i = base.rfind(".")
    if i <= 0 or base[:i].strip(".") == "":
        return ""
    return base[i:]


# ---------------------------------------------------------------- the image


class _PixelAccess:
    """What Image.load() returns: px[x, y] reads and writes one pixel of the
    image's pixels as they were at load() (as Pillow's, which keeps the image
    core it was made from: a thumbnail() or close() afterwards leaves it on
    the old pixels); a read-only image's can't write."""

    def __init__(self, im):
        snap = Image()
        snap._pil_mode, snap._pil_size, snap._pil_a = im._pil_mode, im._pil_size, im._pil_a
        snap._pil_pal, snap._pil_ambig, snap._pil_pad = im._pil_pal, im._pil_ambig, im._pil_pad
        snap.readonly = im.readonly
        self._pil_im = snap

    def __getitem__(self, xy):
        im = self._pil_im
        im._pil_need_indices("load()[x, y]")
        return im._pil_get(_pil_getxy(xy))

    def __setitem__(self, xy, value):
        im = self._pil_im
        if im.readonly:
            raise ValueError("image is readonly")
        im._pil_put(_pil_getxy(xy), value)

    getpixel = __getitem__
    putpixel = __setitem__


_PixelAccess.__name__ = "PixelAccess"
_PixelAccess.__qualname__ = "PixelAccess"


class Image:
    """An image: Pillow's PIL.Image.Image, for the modes Sagebrush's PIL has
    (1, L, LA, RGB, RGBA, P from PNG files, I;16)."""

    format = None
    format_description = None

    def __init__(self):
        self._pil_mode = ""
        self._pil_size = (0, 0)
        self._pil_a = np.zeros((0, 0), dtype=np.uint8)
        self._pil_is_closed = False
        self._pil_pal = None
        self._pil_ambig = False
        self._pil_pad = None
        # (an ambiguous P image: its palette entries' alpha in the file, and
        # which file it was read from, kept only by copy())
        self._pil_alpha0 = None
        self._pil_token = None
        self.info = {}
        self.readonly = 0
        self.palette = None

    # -- attributes

    @property
    def width(self):
        return self._pil_size[0]

    @property
    def height(self):
        return self._pil_size[1]

    @property
    def size(self):
        return self._pil_size

    @property
    def mode(self):
        return self._pil_mode

    def __getattr__(self, name):
        if name.startswith("__") or name.startswith("_pil_"):
            raise AttributeError("'%s' object has no attribute %r" % (type(self).__name__, name))
        if name == "palette":
            raise _pil_absent("Image.Image.palette (a P image's ImagePalette)",
                              "; im.convert('RGB') gives its colors")
        if name in _pil_names.IMAGE_ATTRS:
            raise _pil_absent("Image.Image.%s" % name)
        raise AttributeError("'%s' object has no attribute %r" % (type(self).__name__, name))

    def _pil_pixels(self):
        if self._pil_is_closed:
            raise _pil_closed()
        return self._pil_a

    def _pil_new(self, mode, a, info=None, pal=None, ambig=False):
        im = Image()
        im._pil_mode = mode
        im._pil_a = a
        im._pil_size = (a.shape[1], a.shape[0])
        im.info = dict(self.info) if info is None else info
        if mode == "P":
            im._pil_pal = self._pil_pal if pal is None else pal
            im._pil_ambig = self._pil_ambig if pal is None else ambig
            im._pil_pad = self._pil_pad
            im._pil_alpha0 = self._pil_alpha0
            del im.palette
        return im

    def _pil_need_indices(self, what):
        if self._pil_mode == "P" and self._pil_ambig:
            raise _pil_absent("Image.Image.%s for this P image" % what,
                              ": its palette repeats a color the image uses, so Sagebrush can't tell "
                              "which index a pixel has (convert('RGB') or convert('RGBA') first)")

    def _pil_need_mode(self, what, modes=("1", "L", "LA", "RGB", "RGBA", "P")):
        if self._pil_mode not in modes:
            raise _pil_absent("Image.Image.%s for mode %r" % (what, self._pil_mode))

    def __repr__(self):
        return "<%s.%s image mode=%s size=%dx%d at 0x%X>" % (
            type(self).__module__, type(self).__name__, self.mode, self.size[0], self.size[1], id(self))

    def _repr_pretty_(self, p, cycle):
        p.text("<%s.%s image mode=%s size=%dx%d>" % (type(self).__module__, type(self).__name__, self.mode,
                                                     self.size[0], self.size[1]))

    def __eq__(self, other):
        if self.__class__ is not other.__class__:
            return False
        if self.mode != other.mode or self.size != other.size or self.info != other.info:
            return False
        if self.mode == "P" and self._pil_pal != other._pil_pal:
            return False
        if self.mode == "P" and (self._pil_ambig or other._pil_ambig):
            # (the indices of an ambiguous P image are known only as colors:
            # different colors are different indices, and two copies of the
            # pixels read from one file have the same indices)
            a, b = self._pil_pixels(), other._pil_pixels()
            if self._pil_ambig and other._pil_ambig:
                if not np.array_equal(a, b):
                    return False
                if self._pil_token is not None and self._pil_token == other._pil_token:
                    return True
            self._pil_need_indices("__eq__")
            other._pil_need_indices("__eq__")
        return self.tobytes() == other.tobytes()

    __hash__ = None

    def __enter__(self):
        return self

    def __exit__(self, *args):
        # (as Pillow: leaving the block closes the file, which Sagebrush's PIL
        # has already read; the image stays usable until close())
        pass

    def close(self):
        """Release the pixels; the image can't be used afterwards."""
        self._pil_is_closed = True
        self._pil_a = None

    def load(self):
        """The pixel access object (px[x, y]); the pixels are read when the
        image is opened."""
        self._pil_pixels()
        return _PixelAccess(self)

    def _pil_own(self, v):
        # (pixels of their own for a derived image: never a view of these)
        return np.array(v, copy=True)

    def verify(self):
        return None

    def tell(self):
        return 0

    def seek(self, frame):
        if frame != 0:
            raise EOFError("no more images in file")

    def getbands(self):
        return _pil_bands[self._pil_mode]

    # -- numpy

    def __array__(self, dtype=None, copy=None):
        a = self._pil_pixels()
        self._pil_need_indices("__array__")
        # (as Pillow's array interface, whose data is a bytes copy of the
        # pixels: np.asarray gives a read-only array that can't be made
        # writable, np.array a copy of its own)
        v = (a != 0) if self._pil_mode == "1" else a.copy()
        if not copy:
            v = np.frombuffer(v.tobytes(), dtype=v.dtype).reshape(v.shape)
        if dtype is not None and np.dtype(dtype) != v.dtype:
            v = v.astype(dtype)
        return v

    # -- bytes

    def tobytes(self, encoder_name="raw", *args):
        extra = _pil_raw_args(args, self._pil_mode) if encoder_name == "raw" else None
        if extra is None:
            raise _pil_absent("Image.Image.tobytes with encoder arguments", " (only the default raw form)")
        a = self._pil_pixels()
        self._pil_need_indices("tobytes")
        if self.width == 0 or self.height == 0:
            return b""
        if extra:
            # (the raw encoder's stride and ystep, as Pillow: each row padded
            # with zero bytes to `stride` bytes (a row's own bytes for 0 or
            # less), the rows bottom to top for a negative ystep; a stride
            # shorter than a row or longer than tobytes' buffer,
            # max(65536, 4 * width) bytes, is the encoder's error -8)
            stride, ystep = _pil_raw_stride(extra, True)
            linesize = _pil_raw_linesize(self._pil_mode, self.width)
            if stride <= 0:
                stride = linesize
            if stride < linesize or stride > max(65536, self.width * 4):
                raise RuntimeError("encoder error -8 in tobytes")
        if self._pil_mode == "1":
            h, w = a.shape
            bits = (a != 0).astype(np.int64)
            padded = (w + 7) // 8 * 8
            if padded != w:
                bits = np.concatenate([bits, np.zeros((h, padded - w), dtype=np.int64)], axis=1)
            weights = np.array([128, 64, 32, 16, 8, 4, 2, 1], dtype=np.int64)
            data = (bits.reshape((h, padded // 8, 8)) * weights).sum(axis=2).astype(np.uint8).tobytes()
        elif self._pil_mode == "I;16":
            v = a.astype(np.int64)
            data = np.stack([(v & 255).astype(np.uint8), (v >> 8).astype(np.uint8)], axis=2).tobytes()
        else:
            data = np.ascontiguousarray(a).tobytes()
        if not extra:
            return data
        h = self.height
        rows = np.frombuffer(data, dtype=np.uint8).reshape((h, linesize))
        if ystep < 0:
            rows = rows[::-1]
        out = np.zeros((h, stride), dtype=np.uint8)
        out[:, :linesize] = rows
        return out.tobytes()

    # -- pixels

    def getpixel(self, xy):
        self._pil_pixels()
        self._pil_need_indices("getpixel")
        return self._pil_get(_pil_getxy(tuple(xy)))

    def _pil_where(self, x, y):
        w, h = self.size
        if x < 0:
            x = w + x
        if y < 0:
            y = h + y
        if x < 0 or x >= w or y < 0 or y >= h:
            raise IndexError("image index out of range")
        return x, y

    def _pil_get(self, xy):
        a = self._pil_a
        x, y = self._pil_where(*xy)
        v = a[y, x]
        if a.ndim == 2:
            return int(v)
        return tuple(int(c) for c in v.tolist())

    def putpixel(self, xy, value):
        self._pil_pixels()
        if self.readonly:
            # (_ensure_mutable: a read-only image, from fromarray, gets pixels of its own first)
            self._pil_a = self._pil_a.copy()
            self.readonly = 0
        self._pil_put_check(value)
        if not isinstance(xy, (tuple, list)) or len(xy) != 2:
            raise TypeError("argument 1 must be sequence of length 2")
        self._pil_put((_pil_index_int(xy[0]), _pil_index_int(xy[1])), value)

    def _pil_put_check(self, value):
        if self._pil_mode == "P":
            if isinstance(value, (list, tuple)) and len(value) in (3, 4):
                raise _pil_absent("Image.Image.putpixel with an RGB value for a P image",
                                  " (give the palette index)")
            self._pil_need_indices("putpixel")

    def _pil_put(self, xy, value):
        a = self._pil_pixels()
        self._pil_put_check(value)
        x, y = self._pil_where(*xy)
        ink = _pil_ink(value, "L" if self._pil_mode in ("1", "P") else self._pil_mode)
        if a.ndim == 2:
            a[y, x] = ink[0]
        else:
            a[y, x] = np.array(ink, dtype=np.uint8)

    # -- copies

    def copy(self):
        im = self._pil_new(self._pil_mode, self._pil_pixels().copy())
        if self._pil_mode == "P":
            im._pil_token = self._pil_token
        return im

    __copy__ = copy

    def crop(self, box=None):
        if box is None:
            return self.copy()
        if box[2] < box[0]:
            raise ValueError("Coordinate 'right' is less than 'left'")
        elif box[3] < box[1]:
            raise ValueError("Coordinate 'lower' is less than 'upper'")
        a = self._pil_pixels()
        x0, y0, x1, y1 = (int(round(v)) for v in box)
        _decompression_bomb_check((abs(x1 - x0), abs(y1 - y0)))
        # (outside the image: zeros, palette index 0 for a P image, which an
        # ambiguous P image keeps as that entry's RGBA)
        out = np.zeros((y1 - y0, x1 - x0) + a.shape[2:], dtype=a.dtype)
        if self._pil_mode == "P" and self._pil_ambig:
            out[:, :] = np.array(self._pil_pad, dtype=np.uint8)
        w, h = self.size
        sx0, sy0, sx1, sy1 = max(x0, 0), max(y0, 0), min(x1, w), min(y1, h)
        if sx1 > sx0 and sy1 > sy0:
            out[sy0 - y0:sy1 - y0, sx0 - x0:sx1 - x0] = a[sy0:sy1, sx0:sx1]
        return self._pil_new(self._pil_mode, out)

    def transpose(self, method):
        a = self._pil_pixels()
        method = _pil_index_int(method)
        if method == 0:
            v = a[:, ::-1]
        elif method == 1:
            v = a[::-1]
        elif method == 2:
            v = np.rot90(a, 1)
        elif method == 3:
            v = a[::-1, ::-1]
        elif method == 4:
            v = np.rot90(a, -1)
        elif method == 5:
            v = np.swapaxes(a, 0, 1)
        elif method == 6:
            v = np.swapaxes(a, 0, 1)[::-1, ::-1]
        else:
            raise ValueError("No such transpose operation")
        return self._pil_new(self._pil_mode, self._pil_own(v))

    def rotate(self, angle, resample=Resampling.NEAREST, expand=0, center=None, translate=None, fillcolor=None):
        angle = angle % 360.0
        if not (center or translate):
            if angle == 0:
                return self.copy()
            if angle == 180:
                return self.transpose(Transpose.ROTATE_180)
            if angle in (90, 270) and (expand or self.width == self.height):
                return self.transpose(Transpose.ROTATE_90 if angle == 90 else Transpose.ROTATE_270)
        raise _pil_absent("Image.Image.rotate by %r degrees%s" % (
            angle, " with center or translate" if (center or translate) else ""),
            ": Sagebrush's PIL rotates by multiples of 90 degrees (a non-square image by 90 or 270 "
            "only with expand=True), without center or translate")

    # -- conversion

    def convert(self, mode=None, matrix=None, dither=None, palette=Palette.WEB, colors=256):
        a = self._pil_pixels()
        has_transparency = "transparency" in self.info
        if not mode and self._pil_mode == "P":
            mode = "RGBA" if has_transparency else "RGB"
        if not mode or (mode == self._pil_mode and not matrix):
            return self.copy()
        if matrix:
            raise _pil_absent("Image.Image.convert with a matrix")
        if mode not in ("1", "L", "LA", "RGB", "RGBA"):
            if mode in _pil_all_modes:
                raise _pil_absent("Image.Image.convert to mode %r" % mode,
                                  " (Sagebrush's PIL converts to 1, L, LA, RGB and RGBA)")
            raise ValueError("image has wrong mode")
        if self._pil_mode not in ("1", "L", "LA", "RGB", "RGBA", "P", "I;16"):
            raise _pil_absent("Image.Image.convert from mode %r" % self._pil_mode)
        src = self._pil_mode
        if src == "I;16":
            # (I16L_L: a value above 255 is 255; Pillow goes through L for the rest)
            a = np.where(a > 255, 255, a).astype(np.uint8)
        info = dict(self.info)
        if dither is None:
            dither = Dither.FLOYDSTEINBERG
        if src == "P":
            return self._pil_from_palette(mode, info)
        if has_transparency:
            t = self.info["transparency"]
            if (src in ("1", "L", "I;16") and mode in ("LA", "RGBA")) or (src == "RGB" and mode in ("LA", "RGBA")):
                out = _pil_convert_pixels("L" if src == "I;16" else src, a, mode)
                a3 = _pil_3d(a)
                if src == "RGB":
                    if not isinstance(t, (tuple, list)) or len(t) < 3:
                        raise TypeError("transparency for an RGB image must be a 3-tuple")
                    # (each value's low byte, as Pillow's 8-bit comparison: a
                    # 16-bit PNG's key (257, 514, 771) is the pixel (1, 2, 3))
                    t8 = [int(v) & 255 for v in t[:3]]
                    match = (a3[:, :, 0] == t8[0]) & (a3[:, :, 1] == t8[1]) & (a3[:, :, 2] == t8[2])
                    if mode == "LA":
                        # (Pillow writes the transparent color's red into the L band there)
                        out[:, :, 0] = np.where(match, a3[:, :, 0], out[:, :, 0])
                else:
                    v = np.where(a3[:, :, 0] != 0, 255, 0) if src == "1" else a3[:, :, 0]
                    match = v == (int(t) & 255)
                out[:, :, -1] = np.where(match, 0, out[:, :, -1])
                del info["transparency"]
                return self._pil_new(mode, out, info=info)
            elif src in ("L", "RGB") and mode in ("L", "RGB"):
                if isinstance(t, bytes):
                    warnings.warn("Palette images with Transparency expressed in bytes should be "
                                  "converted to RGBA images")
                    del info["transparency"]
                else:
                    one = new(src, (1, 1))
                    one.putpixel((0, 0), t)
                    info["transparency"] = one.convert(mode).getpixel((0, 0))
        out = _pil_convert_pixels("L" if src == "I;16" else src, a, mode, dither != Dither.NONE)
        return self._pil_new(mode, out, info=info)

    def _pil_ambig_alpha(self, alpha):
        """The alpha band of an ambiguous P image under the entries' alpha
        `alpha` (256 values, from info's transparency): each pixel's color
        (RGB and the file's alpha) stands for the palette entries with that
        color; they must all get the same alpha."""
        pal = self._pil_pal
        a0 = self._pil_alpha0
        if all(int(alpha[i]) == a0[i] for i in range(len(a0))):
            # (the file's transparency: the decoder's alpha)
            return self._pil_a[:, :, 3].copy()
        entries = {}
        for i in range(len(pal) // 3):
            key = (pal[3 * i] << 24) | (pal[3 * i + 1] << 16) | (pal[3 * i + 2] << 8) | a0[i]
            entries.setdefault(key, set()).add(int(alpha[i]))
        a = self._pil_a.astype(np.int64)
        codes = ((a[:, :, 0] << 24) | (a[:, :, 1] << 16) | (a[:, :, 2] << 8) | a[:, :, 3]).ravel()
        uniq = np.unique(codes).tolist()
        vals = []
        for c in uniq:
            got = entries.get(c)
            if got is None or len(got) != 1:
                raise _pil_absent("Image.Image.convert of this P image with its transparency changed",
                                  ": its palette repeats a color the image uses, and the repeats now differ "
                                  "in transparency, so Sagebrush can't tell which index a pixel has")
            vals.append(got.pop())
        if not uniq:
            return self._pil_a[:, :, 3].copy()
        pos = np.searchsorted(np.array(uniq, dtype=np.int64), codes)
        return np.array(vals, dtype=np.uint8)[pos].reshape(self._pil_a.shape[:2])

    def _pil_from_palette(self, mode, info):
        """frompalette, with Pillow's transparency handling for P images."""
        a = self._pil_a
        pal = np.frombuffer(self._pil_pal, dtype=np.uint8).reshape((-1, 3))
        n = pal.shape[0]
        alpha = np.full(256, 255, dtype=np.uint8)
        t = info.get("transparency")
        if mode in ("LA", "RGBA") and t is not None:
            if isinstance(t, bytes):
                for i, v in enumerate(t[:256]):
                    alpha[i] = v
            elif isinstance(t, int):
                if 0 <= t < 256:
                    alpha[t] = 0
            else:
                raise ValueError("Transparency for P mode should be bytes or int")
            del info["transparency"]
        full = np.zeros((256, 3), dtype=np.uint8)
        full[:min(n, 256)] = pal[:256]
        if self._pil_ambig:
            rgba = a  # (the RGBA the PNG decoder gave)
            r, g, b, al = rgba[:, :, 0], rgba[:, :, 1], rgba[:, :, 2], rgba[:, :, 3]
            if mode in ("LA", "RGBA"):
                al = self._pil_ambig_alpha(alpha if t is not None else np.full(256, 255, dtype=np.uint8))
        else:
            idx = a.astype(np.int64)
            r, g, b = full[idx, 0], full[idx, 1], full[idx, 2]
            al = alpha[idx]
        if mode in ("L", "RGB") and t is not None:
            if isinstance(t, bytes):
                warnings.warn("Palette images with Transparency expressed in bytes should be "
                              "converted to RGBA images")
                del info["transparency"]
            else:
                c = full[t] if 0 <= t < 256 else np.zeros(3, dtype=np.uint8)
                tr = (int(c[0]), int(c[1]), int(c[2]))
                if mode == "L":
                    info["transparency"] = int(_pil_l24(np.array([tr[0]]), np.array([tr[1]]),
                                                        np.array([tr[2]]))[0])
                else:
                    info["transparency"] = tr
        if mode == "1":
            out = np.where(_pil_l1000(r, g, b) >= 128000, 255, 0).astype(np.uint8)
        elif mode == "L":
            out = _pil_l24(r, g, b)
        elif mode == "LA":
            out = np.stack([_pil_l24(r, g, b), al], axis=2)
        elif mode == "RGB":
            out = np.stack([r, g, b], axis=2)
        else:
            out = np.stack([r, g, b, al], axis=2)
        return self._pil_new(mode, np.ascontiguousarray(out), info=info)

    # -- resizing

    def _pil_resample_check(self, resample):
        if resample not in (0, 2, 3, 1, 4, 5):
            filters = ["Image.Resampling.NEAREST (0)", "Image.Resampling.LANCZOS (1)",
                       "Image.Resampling.BILINEAR (2)", "Image.Resampling.BICUBIC (3)",
                       "Image.Resampling.BOX (4)", "Image.Resampling.HAMMING (5)"]
            raise ValueError("Unknown resampling filter (%s). Use %s or %s"
                             % (resample, ", ".join(filters[:-1]), filters[-1]))

    def resize(self, size, resample=None, box=None, reducing_gap=None):
        if resample is None:
            resample = Resampling.BICUBIC
        else:
            self._pil_resample_check(resample)
        if reducing_gap is not None and reducing_gap < 1.0:
            raise ValueError("reducing_gap must be 1.0 or greater")
        if box is None:
            box = (0, 0) + self.size
        size = tuple(size)
        if self.size == size and box == (0, 0) + self.size:
            return self.copy()
        self._pil_pixels()
        self._pil_need_mode("resize", ("1", "L", "LA", "RGB", "RGBA", "P", "I;16"))
        if self._pil_mode in ("1", "P"):
            resample = Resampling.NEAREST
        if self._pil_mode in ("LA", "RGBA") and resample != Resampling.NEAREST:
            # (premultiplied alpha, and as in Pillow, without reducing_gap)
            pm = {"LA": "La", "RGBA": "RGBa"}[self._pil_mode]
            im = self._pil_new(self._pil_mode, _pil_convert_pixels(self._pil_mode, self._pil_a, pm))
            out = im._pil_resize_rest(size, resample, box, None)
            return self._pil_new(self._pil_mode, _pil_convert_pixels(pm, out, self._pil_mode))
        return self._pil_new(self._pil_mode, self._pil_resize_rest(size, resample, box, reducing_gap))

    def _pil_resize_rest(self, size, resample, box, reducing_gap):
        if reducing_gap is not None and resample != Resampling.NEAREST:
            factor_x = int((box[2] - box[0]) / size[0] / reducing_gap) or 1
            factor_y = int((box[3] - box[1]) / size[1] / reducing_gap) or 1
            if factor_x > 1 or factor_y > 1:
                reduce_box = self._pil_safe_box(size, resample, box)
                self = self.reduce((factor_x, factor_y), box=reduce_box)
                box = ((box[0] - reduce_box[0]) / factor_x, (box[1] - reduce_box[1]) / factor_y,
                       (box[2] - reduce_box[0]) / factor_x, (box[3] - reduce_box[1]) / factor_y)
        if self.size[1] > self.size[0] * 100 and size[1] < self.size[1]:
            tmp = self._pil_new(self._pil_mode, self._pil_core_resize(
                (self.size[0], size[1]), resample, (0, box[1], self.size[0], box[3])))
            return tmp._pil_core_resize(size, resample, (box[0], 0, box[2], size[1]))
        return self._pil_core_resize(size, resample, box)

    def _pil_safe_box(self, size, resample, box):
        support = {4: 0.5, 2: 1.0, 5: 1.0, 3: 2.0, 1: 3.0}[int(resample)] - 0.5
        scale_x = (box[2] - box[0]) / size[0]
        scale_y = (box[3] - box[1]) / size[1]
        support_x = support * scale_x
        support_y = support * scale_y
        return (max(0, int(box[0] - support_x)), max(0, int(box[1] - support_y)),
                min(self.size[0], math.ceil(box[2] + support_x)), min(self.size[1], math.ceil(box[3] + support_y)))

    def _pil_core_resize(self, size, resample, box):
        """_imaging.c's _resize: the pixels, (h, w[, b])."""
        # (the C call's arguments: "(ii)|i(ffff)")
        size = _pil_seq(size, 2, 1)
        xsize, ysize = _pil_index_int(size[0]), _pil_index_int(size[1])
        resample = _pil_index_int(resample)
        box = _pil_seq(box, 4, 3)
        f = _pil_resample.f32
        b = [f(float(v)) for v in box]
        a = self._pil_a
        w, h = a.shape[1], a.shape[0]
        if xsize < 1 or ysize < 1:
            raise ValueError("height and width must be > 0")
        if b[0] < 0 or b[1] < 0:
            raise ValueError("box offset can't be negative")
        if b[2] > w or b[3] > h:
            raise ValueError("box can't exceed original image size")
        if b[2] - b[0] < 0 or b[3] - b[1] < 0:
            raise ValueError("box can't be empty")
        if (b[0] - int(b[0]) == 0 and f(b[2] - b[0]) == xsize and b[1] - int(b[1]) == 0
                and f(b[3] - b[1]) == ysize):
            x0, y0 = int(b[0]), int(b[1])
            return a[y0:y0 + ysize, x0:x0 + xsize].copy()
        if w == 0 or h == 0:
            # (nothing to sample: Pillow's transform and resampling fill with zeros)
            return np.zeros((ysize, xsize) + a.shape[2:], dtype=a.dtype)
        if self._pil_mode == "I;16":
            if resample == Resampling.NEAREST:
                return _pil_resample.nearest_generic(a, xsize, ysize, b)
            return _pil_resample.resample16(a, xsize, ysize, int(resample), b)
        if resample == Resampling.NEAREST:
            return _pil_resample.nearest(a, xsize, ysize, b)
        out = _pil_resample.resample(_pil_3d(a), xsize, ysize, int(resample), b)
        return out.reshape((ysize, xsize)) if a.ndim == 2 else out

    def reduce(self, factor, box=None):
        if not isinstance(factor, (list, tuple)):
            factor = (factor, factor)
        if box is None:
            box = (0, 0) + self.size
        if factor == (1, 1) and box == (0, 0) + self.size:
            return self.copy()
        self._pil_pixels()
        if self._pil_mode in ("1", "P", "I;16"):
            raise ValueError("image has wrong mode")
        if self._pil_mode in ("LA", "RGBA"):
            pm = {"LA": "La", "RGBA": "RGBa"}[self._pil_mode]
            pre = self._pil_new(self._pil_mode, _pil_convert_pixels(self._pil_mode, self._pil_a, pm))
            out = pre._pil_core_reduce(factor, box)
            return self._pil_new(self._pil_mode, _pil_convert_pixels(pm, out, self._pil_mode))
        return self._pil_new(self._pil_mode, self._pil_core_reduce(factor, box))

    def _pil_core_reduce(self, factor, box):
        # (the C call's arguments: "(ii)(iiii)")
        factor = _pil_seq(factor, 2, 1)
        xscale, yscale = _pil_index_int(factor[0]), _pil_index_int(factor[1])
        b = [_pil_index_int(v) for v in _pil_seq(box, 4, 2)]
        a = self._pil_a
        w, h = a.shape[1], a.shape[0]
        if xscale < 1 or yscale < 1:
            raise ValueError("scale must be > 0")
        if b[0] < 0 or b[1] < 0:
            raise ValueError("box offset can't be negative")
        if b[2] > w or b[3] > h:
            raise ValueError("box can't exceed original image size")
        if b[2] <= b[0] or b[3] <= b[1]:
            raise ValueError("box can't be empty")
        if xscale == 1 and yscale == 1:
            return a[b[1]:b[3], b[0]:b[2]].copy()
        out = _pil_resample.reduce(_pil_3d(a), xscale, yscale, b)
        return out.reshape(out.shape[:2]) if a.ndim == 2 else out

    def thumbnail(self, size, resample=Resampling.BICUBIC, reducing_gap=2.0):
        provided_size = tuple(map(math.floor, size))

        def round_aspect(number, key):
            return max(min(math.floor(number), math.ceil(number), key=key), 1)

        x, y = provided_size
        if x >= self.width and y >= self.height:
            return
        aspect = self.width / self.height
        if x / y >= aspect:
            x = round_aspect(y * aspect, key=lambda n: abs(aspect - n / y))
        else:
            y = round_aspect(x / aspect, key=lambda n: 0 if n == 0 else abs(aspect - x / n))
        final_size = (x, y)
        if self.size != final_size:
            im = self.resize(final_size, resample, box=None, reducing_gap=reducing_gap)
            self._pil_a = im._pil_a
            self._pil_size = final_size
            # (new pixels: no longer the file's, so not known to have the indices of another copy read from it)
            self._pil_token = im._pil_token
        self.readonly = 0

    # -- bands

    def split(self):
        a = self._pil_pixels()
        if _pil_nbands[self._pil_mode] == 1:
            return (self.copy(),)
        return tuple(self._pil_new("L", self._pil_own(a[:, :, i])) for i in range(a.shape[2]))

    def getchannel(self, channel):
        a = self._pil_pixels()
        if isinstance(channel, str):
            bands = self.getbands()
            if channel not in bands:
                raise ValueError('The image has no channel "%s"' % channel)
            channel = bands.index(channel)
        channel = _pil_index_int(channel)
        if self._pil_mode == "I;16":
            raise ValueError("image has wrong mode")
        nb = _pil_nbands[self._pil_mode]
        if channel < 0 or channel >= nb:
            raise ValueError("band index out of range")
        if nb == 1:
            # (a copy, as Pillow's; a P image's keeps its palette)
            return self._pil_new(self._pil_mode, a.copy())
        return self._pil_new("L", self._pil_own(a[:, :, channel]))

    # -- files

    def save(self, fp, format=None, **params):
        filename = ""
        open_fp = False
        if isinstance(fp, (str, bytes, os.PathLike)):
            filename = os.fspath(fp)
            if isinstance(filename, bytes):
                filename = os.fsdecode(filename)
            open_fp = True
        else:
            try:
                name = fp.name
            except AttributeError:
                name = None
            if isinstance(name, (str, bytes, os.PathLike)):
                filename = os.fspath(name)
                if isinstance(filename, bytes):
                    filename = os.fsdecode(filename)
        if not format:
            ext = _pil_splitext(filename).lower()
            if ext not in _pil_extensions:
                raise ValueError("unknown file extension: %s" % ext)
            format = _pil_extensions[ext]
        fmt = format.upper()
        if fmt not in _pil_save_formats:
            raise KeyError(fmt)
        if fmt != "PNG":
            raise _pil_absent("Image.Image.save as %s" % fmt, " (Sagebrush's PIL writes PNG files)")
        for k in ("pnginfo", "exif", "bits", "save_all", "append_images", "xmp",
                  "default_image", "duration", "loop", "disposal", "blend"):
            if params.get(k) is not None and params.get(k) is not False:
                raise _pil_absent("Image.Image.save's %s option" % k)
        data = self._pil_png_bytes(params)
        if open_fp:
            with io.open(filename, "wb") as f:
                f.write(data)
        else:
            fp.write(data)

    def _pil_png_bytes(self, params):
        a = self._pil_pixels()
        self._pil_need_mode("save", ("1", "L", "LA", "RGB", "RGBA", "P", "I;16"))
        self._pil_need_indices("save")
        transparency = params.get("transparency", self.info.get("transparency"))
        if transparency is not None and self._pil_mode in ("LA", "RGBA") and params.get("transparency") is not None:
            raise OSError("cannot use transparency for this mode")
        if self._pil_mode in ("LA", "RGBA"):
            transparency = None
        # (the zip encoder's configuration: compress_level an int, -1 for
        # zlib's default; optimize compresses best)
        level = _pil_index_int(params.get("compress_level", -1))
        if params.get("optimize", False):
            level = 9
        return _pil_png.encode(self._pil_mode, a, self._pil_pal, transparency, params.get("dpi"), level,
                               params.get("icc_profile", self.info.get("icc_profile")))

    def _repr_png_(self):
        try:
            if self._pil_mode == "P" and self._pil_ambig:
                # (its colors, which is what a viewer shows of Pillow's P file)
                im = self._pil_from_palette("RGBA", dict(self.info))
                return _pil_png.encode("RGBA", im._pil_a, compress_level=1, icc=self.info.get("icc_profile"))
            return self._pil_png_bytes({"compress_level": 1})
        except Exception:
            return None

    def _repr_jpeg_(self):
        return None

    def show(self, title=None):
        """Show the image in the notebook (where Pillow opens a viewer)."""
        from IPython import display
        display(self)


class PngImageFile(Image):
    """An image opened from a PNG file (Pillow's PngImagePlugin.PngImageFile)."""

    format = "PNG"
    format_description = "Portable network graphics"

    @property
    def n_frames(self):
        return 1

    @property
    def is_animated(self):
        return False

    def get_format_mimetype(self):
        return "image/png"


PngImageFile.__module__ = "PIL.PngImagePlugin"


# ---------------------------------------------------------------- constructors


def new(mode, size, color=0):
    """A new image of `mode` and `size` (width, height), filled with `color`
    (an int, a tuple, a color string, or None for black)."""
    _pil_check_size(size)
    if mode not in ("1", "L", "LA", "RGB", "RGBA", "I;16"):
        raise _pil_unsupported_mode("Image.new", mode)
    w, h = _pil_index_int(size[0]), _pil_index_int(size[1])
    a = _pil_blank(mode, w, h)
    if color is not None:
        if isinstance(color, str):
            from PIL import ImageColor
            color = ImageColor.getcolor(color, mode)
        ink = _pil_ink(color, mode)
        if a.ndim == 2:
            a[:, :] = ink[0]
        else:
            a[:, :] = np.array(ink, dtype=np.uint8)
    im = Image()
    return im._pil_new(mode, a, info={})


def fromarray(obj, mode=None):
    """An image from a NumPy array: uint8 (h, w) L, (h, w, 2) LA, (h, w, 3)
    RGB, (h, w, 4) RGBA, bool (h, w) 1."""
    if isinstance(obj, Image):
        # (Pillow 12.3.0 reads an Image's array interface and then fails on its data)
        raise TypeError("a bytes-like object is required, not '%s'" % type(obj).__name__)
    elif isinstance(obj, np.ndarray):
        arr = obj
    else:
        raise AttributeError("'%s' object has no attribute '__array_interface__'" % type(obj).__name__)
    shape = tuple(arr.shape)
    ndim = len(shape)
    typestr = _pil_typestr(arr.dtype)
    key = ((1, 1) + shape[2:], typestr)
    typemap = {((1, 1), "|b1"): "1", ((1, 1), "|u1"): "L", ((1, 1, 2), "|u1"): "LA",
               ((1, 1, 3), "|u1"): "RGB", ((1, 1, 4), "|u1"): "RGBA"}
    other = {((1, 1), "|i1"): "I", ((1, 1), "<u2"): "I", ((1, 1), "<i2"): "I", ((1, 1), "<u4"): "I",
             ((1, 1), "<i4"): "I", ((1, 1), "<f4"): "F", ((1, 1), "<f8"): "F"}
    if key in other:
        raise _pil_absent("Image.fromarray of an array of dtype %s (Pillow's mode %r)" % (arr.dtype.name, other[key]),
                          ": Sagebrush's PIL makes images from uint8 arrays ((h, w), (h, w, 2), (h, w, 3), "
                          "(h, w, 4)) and bool (h, w) arrays; for example (a * 255).astype(np.uint8)")
    if key not in typemap:
        raise TypeError("Cannot handle this data type: %s, %s" % (key[0], key[1]))
    typemode = typemap[key]
    if mode is not None and mode != typemode:
        raise _pil_absent("Image.fromarray with mode=%r for a %s array" % (mode, typemode))
    mode = typemode
    ndmax = 2 if mode in ("1", "L") else (3 if mode == "RGB" else 4)
    if ndim > ndmax:
        raise ValueError("Too many dimensions: %d > %d." % (ndim, ndmax))
    if ndim == 1:
        a = arr.reshape((shape[0], 1))
    else:
        a = arr
    im = Image()
    if mode in ("L", "RGBA"):
        # (as Pillow's frombuffer for these modes: a read-only image on the
        # array's own memory when it is C-contiguous, so that changes to the
        # array show in the image until the image is written to)
        im = im._pil_new(mode, a if arr.flags.c_contiguous else a.copy(), info={})
        im.readonly = 1
        return im
    if mode == "1":
        a = np.where(a, 255, 0).astype(np.uint8)
    else:
        a = np.array(a, dtype=np.uint8)
    return im._pil_new(mode, a, info={})


def frombytes(mode, size, data, decoder_name="raw", *args):
    """An image of `mode` and `size` from raw pixel bytes (Pillow's raw
    layout: packed bits for 1, little-endian for I;16)."""
    _pil_check_size(size)
    extra = _pil_raw_args(args, mode) if decoder_name == "raw" else None
    if extra is None:
        raise _pil_absent("Image.frombytes with a decoder or raw mode", " (only the default raw form)")
    if mode not in ("1", "L", "LA", "RGB", "RGBA", "I;16"):
        raise _pil_unsupported_mode("Image.frombytes", mode)
    w, h = _pil_index_int(size[0]), _pil_index_int(size[1])
    if w == 0 or h == 0:
        # (as Pillow: the data and the decoder's arguments aren't looked at)
        return new(mode, (w, h))
    stride, ystep = _pil_raw_stride(extra, False)
    data = _pil_buffer(data)
    linesize = _pil_raw_linesize(mode, w)
    # (the raw decoder's stride and ystep, as Pillow: rows `stride` bytes
    # apart (0 for a row's own bytes), bottom to top for a negative ystep;
    # the gap between rows, stride - a row's bytes, is a C int, and a
    # negative one is "cannot decode image data")
    gap = (stride - linesize + 2 ** 31) % 2 ** 32 - 2 ** 31 if stride else 0
    if gap < 0:
        raise ValueError("cannot decode image data")
    stride = linesize + gap
    need = stride * (h - 1) + linesize
    if len(data) < need:
        raise ValueError("not enough image data")
    raw = np.frombuffer(data[:need], dtype=np.uint8)
    if stride != linesize or ystep < 0:
        # (rows h - 1 strides, then the last row: no padding after it)
        rows = raw[:stride * (h - 1)].reshape((h - 1, stride))[:, :linesize]
        rows = np.concatenate([rows, raw[stride * (h - 1):].reshape((1, linesize))])
        if ystep < 0:
            rows = rows[::-1]
        raw = np.ascontiguousarray(rows).reshape(-1)
    if mode == "1":
        bits = raw.reshape((h, linesize)).astype(np.int64)
        cols = []
        for i in range(8):
            cols.append(((bits >> (7 - i)) & 1))
        a = np.stack(cols, axis=2).reshape((h, linesize * 8))[:, :w]
        a = np.where(a != 0, 255, 0).astype(np.uint8)
    elif mode == "I;16":
        pairs = raw.reshape((h, w, 2)).astype(np.int64)
        a = (pairs[:, :, 0] + (pairs[:, :, 1] << 8)).astype(np.uint16)
    elif _pil_nbands[mode] == 1:
        a = raw.reshape((h, w)).copy()
    else:
        a = raw.reshape((h, w, _pil_nbands[mode])).copy()
    im = Image()
    return im._pil_new(mode, a, info={})


def merge(mode, bands):
    """An image of `mode` from single-band (L) images, one per band."""
    if mode not in _pil_modebands or _pil_modebands[mode] != len(bands) or "*" in mode:
        if mode in _pil_modebands or mode in _pil_all_modes:
            raise ValueError("wrong number of bands")
        raise KeyError(mode)
    for band in bands[1:]:
        if band.mode != getmodetype(mode):
            raise ValueError("mode mismatch")
        if band.size != bands[0].size:
            raise ValueError("size mismatch")
    arrs = [b._pil_pixels() for b in bands]
    first = bands[0]
    if len(bands) == 1:
        # (ImagingMerge copies a single band of the same mode; "images do not match" otherwise)
        if first.mode != mode:
            raise ValueError("images do not match")
        return first._pil_new(mode, arrs[0].copy())
    if mode not in ("LA", "RGB", "RGBA"):
        raise _pil_unsupported_mode("Image.merge", mode)
    if _pil_nbands[first.mode] != 1:
        raise ValueError("image has wrong mode")
    first._pil_need_indices("merge")
    a0 = arrs[0]
    if first.mode == "I;16":
        # (ImagingMerge reads the band's rows as bytes: each row's first `width` bytes of I;16's little-endian
        # values, low byte then high byte, so pixel x takes byte x of its row)
        h, w = a0.shape
        a0 = np.stack([(a0 & 255).astype(np.uint8), (a0 >> 8).astype(np.uint8)], axis=2).reshape((h, 2 * w))[:, :w]
        a0 = np.ascontiguousarray(a0)
    return first._pil_new(mode, np.stack([a0] + arrs[1:], axis=2))


def open(fp, mode="r", formats=None):
    """Open an image file (a file name, path or binary file object): PNG
    files, as Pillow 12.3.0 reads them.  Other formats raise
    NotImplementedError."""
    if mode != "r":
        raise ValueError("bad mode %r" % mode)
    if isinstance(fp, io.StringIO):
        raise ValueError("StringIO cannot be used to open an image. Binary data must be used instead.")
    if formats is not None and not isinstance(formats, (list, tuple)):
        raise TypeError("formats must be a list or tuple")
    filename = ""
    if isinstance(fp, (str, bytes, os.PathLike)):
        filename = os.fspath(fp)
        if isinstance(filename, bytes):
            filename = os.fsdecode(filename)
        with io.open(filename, "rb") as f:
            data = f.read()
    else:
        try:
            fp.seek(0)
        except Exception:
            pass
        data = fp.read()
        if not isinstance(data, (bytes, bytearray)):
            raise ValueError("StringIO cannot be used to open an image. Binary data must be used instead.")
        data = bytes(data)
    # (Pillow's _open_core: the formats in order, a name Pillow doesn't have a KeyError)
    prefix = data[:16]
    for name in (_pil_format_ids if formats is None else formats):
        name = name.upper()
        test = _pil_format_test[name]
        # (TGA's header is 18 bytes, read by its plugin)
        if test is not None and test(data[:18] if name == "TGA" else prefix):
            if name == "PNG":
                return _pil_open_png(data, filename)
            raise _pil_absent("Image.open for %s files" % name, " (Sagebrush's PIL reads PNG files)")
    raise UnidentifiedImageError("cannot identify image file %r" % (filename if filename else fp))


def _pil_open_png(data, filename):
    chunks = _pil_png.parse(data)
    mode = chunks["mode"]
    w, h = chunks["size"]
    if mode is None:
        raise _pil_absent("Image.open for this PNG file (bit depth %d, color type %d)"
                          % (chunks["depth"], chunks["ctype"]),
                          ": Sagebrush's PIL reads 8-bit PNG files, 1-bit and 16-bit gray, and palettes")
    if chunks["apng"]:
        raise _pil_absent("Image.open for animated PNG files")
    _decompression_bomb_check((w, h))
    if w > 16384 or h > 16384 or w * h > 16777216:
        raise _pil_absent("Image.open for a PNG image of %d x %d pixels" % (w, h),
                          ": Sagebrush's PNG decoder reads at most 16384 pixels on a side and 16777216 in all")
    a = _pil_png.decode(data, chunks)
    im = PngImageFile()
    im._pil_mode = mode
    im._pil_size = (w, h)
    im.info = chunks["info"]
    im.filename = filename
    if mode == "P":
        pal = chunks["palette"] or b""
        pal = pal[:(len(pal) // 3) * 3]
        n = len(pal) // 3
        trns = chunks["trns"] or b""
        lut = {}
        dup = set()
        for i in range(n):
            key = (pal[3 * i], pal[3 * i + 1], pal[3 * i + 2], trns[i] if i < len(trns) else 255)
            if key in lut:
                dup.add(key)
            else:
                lut[key] = i
        flat = a.reshape((-1, 4)).astype(np.int64)
        codes = ((flat[:, 0] << 24) | (flat[:, 1] << 16) | (flat[:, 2] << 8) | flat[:, 3])
        uniq = np.unique(codes).tolist()
        ambig = False
        table_k = []
        table_v = []
        for c in uniq:
            key = ((c >> 24) & 255, (c >> 16) & 255, (c >> 8) & 255, c & 255)
            if key in dup or key not in lut:
                ambig = True
                break
            table_k.append(c)
            table_v.append(lut[key])
        im._pil_pal = pal
        del im.palette
        if ambig:
            im._pil_ambig = True
            im._pil_a = a
            im._pil_pad = (pal[0], pal[1], pal[2], trns[0] if trns else 255) if n else (0, 0, 0, 255)
            im._pil_alpha0 = [trns[i] if i < len(trns) else 255 for i in range(n)]
            im._pil_token = hashlib.sha256(data).hexdigest()
        else:
            keys = np.array(table_k, dtype=np.int64)
            vals = np.array(table_v, dtype=np.uint8)
            pos = np.searchsorted(keys, codes)
            im._pil_a = vals[pos].reshape((h, w))
    else:
        im._pil_a = a
    return im


def registered_extensions():
    return dict(_pil_extensions)


def __getattr__(name):
    if name in _pil_names.IMAGE_MODULE:
        raise _pil_absent("Image.%s" % name)
    raise AttributeError("module 'PIL.Image' has no attribute %r" % name)
