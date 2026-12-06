"""Helpers for the tests: deterministic pixel arrays (pure Python, the same
under CPython and Sagebrush), a short printable digest of an image, and PNG
files built chunk by chunk."""
import struct
import zlib

import numpy as np


def arr(*shape, seed=1, dtype=np.uint8, top=256):
    n = 1
    for s in shape:
        n *= s
    v = [((i * 2654435761 + seed * 40503) >> 7) % top for i in range(n)]
    return np.array(v, dtype=dtype).reshape(shape)


def digest(a):
    a = np.ascontiguousarray(a)
    if a.dtype == np.bool_:
        # (Pillow's mode 1 arrays hold 255 for True under NumPy; the values are the same)
        a = a.astype(np.uint8)
    flat = a.ravel().tolist()
    return "%s %s crc=%08x head=%s" % (tuple(a.shape), a.dtype, zlib.crc32(a.tobytes()) & 0xFFFFFFFF,
                                       [int(x) for x in flat[:6]])


def show(label, im):
    a = np.asarray(im)
    print("%s: %s %s %s %s" % (label, im.mode, im.size, im.info, digest(a)))


def case(label, fn):
    try:
        r = fn()
    except Exception as e:
        print("%s: !! %s: %s" % (label, type(e).__name__, e))
        return None
    return r


def run(label, fn):
    """Show fn()'s image, or its exception."""
    try:
        im = fn()
    except Exception as e:
        print("%s: !! %s: %s" % (label, type(e).__name__, e))
        return
    show(label, im)


def chunk(cid, data):
    return struct.pack(">I", len(data)) + cid + data + struct.pack(">I", zlib.crc32(cid + data) & 0xFFFFFFFF)


def png(w, h, depth, ctype, raw, extra=b"", plte=None):
    """A PNG file: its header, the chunks `extra` (and PLTE) and `raw` (the
    filtered rows) as its image data."""
    out = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, depth, ctype, 0, 0, 0))
    if plte is not None:
        out += chunk(b"PLTE", plte)
    return out + extra + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b"")
