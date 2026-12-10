# P images whose stored indices lie past the end of the palette: Pillow 12.3.0
# keeps each pixel's stored index (np.asarray, getpixel, tobytes, and save
# where the index fits the bits Pillow writes), so every line here is the
# stored indices the file was built with.
# test_indices.out was recorded under Sagebrush; under Pillow it is the same
# by construction (re-record it with Pillow as the README says).
import io
import struct
import zlib

import numpy as np
from PIL import Image

from _imgs import chunk, png


def paeth(a, b, c):
    p = a + b - c
    pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
    return a if pa <= pb and pa <= pc else (b if pb <= pc else c)


def filtered(rows, ft):
    """The rows (lists of bytes) filtered with PNG filter `ft` (one byte a pixel step)."""
    out = b""
    prev = [0] * len(rows[0])
    for row in rows:
        f = []
        for i, x in enumerate(row):
            left = row[i - 1] if i else 0
            ul = prev[i - 1] if i else 0
            pred = [0, left, prev[i], (left + prev[i]) >> 1, paeth(left, prev[i], ul)][ft]
            f.append((x - pred) & 255)
        out += bytes([ft] + f)
        prev = row
    return out


def packed(idx, depth):
    """The rows of indices `idx` packed `depth` bits a pixel."""
    rows = []
    for r in idx:
        bits = "".join(format(v, "0%db" % depth) for v in r)
        bits += "0" * (-len(bits) % 8)
        rows.append([int(bits[i:i + 8], 2) for i in range(0, len(bits), 8)])
    return rows


def check(label, data, want):
    im = Image.open(io.BytesIO(data))
    a = np.asarray(im)
    print(label, im.mode, a.dtype, a.tolist() == want, a.tolist() if len(want[0]) <= 4 else "",
          im.getpixel((len(want[0]) - 1, len(want) - 1)), im.tobytes() == bytes(v for r in want for v in r))


def saved(label, data):
    """The image saved and read back: its indices (where they fit the bits Pillow writes them in)."""
    f = io.BytesIO()
    Image.open(io.BytesIO(data)).save(f, "PNG")
    print(label, "saved", np.asarray(Image.open(io.BytesIO(f.getvalue()))).tolist())


pal2 = bytes([10, 20, 30, 40, 50, 60])
# the issue's file: two entries, stored indices 2 and 255
check("8-bit past end", png(2, 1, 8, 3, b"\0\2\xff", plte=pal2), [[2, 255]])
# a palette with opaque black: the decoder shows index 5 as that entry's color
check("8-bit past end, black entry", png(3, 1, 8, 3, b"\0\0\1\5", plte=b"\0\0\0" + pal2[:3]), [[0, 1, 5]])
# with transparency
check("8-bit past end, tRNS", png(3, 1, 8, 3, b"\0\1\0\7", plte=pal2, extra=chunk(b"tRNS", b"\x00\x80")),
      [[1, 0, 7]])
# an index past the end whose black takes the tRNS chunk's alpha for it, as an entry's does
check("8-bit past end, tRNS alpha past the palette",
      png(3, 1, 8, 3, b"\0\2\1\0", plte=b"\0\0\0" + pal2[:3], extra=chunk(b"tRNS", b"\x40\xff\x40")), [[2, 1, 0]])
# a palette that repeats a color, and an index past its end
check("8-bit past end, repeated color", png(3, 1, 8, 3, b"\0\0\1\3", plte=pal2[:3] * 2), [[0, 1, 3]])
# a tRNS chunk longer than the palette (which the PNG decoder then ignores)
check("8-bit tRNS longer than palette", png(3, 1, 8, 3, b"\0\1\0\1", plte=pal2, extra=chunk(b"tRNS", b"\x00\x80\x40")),
      [[1, 0, 1]])
# 1-, 2- and 4-bit indices
for depth in (1, 2, 4):
    top = (1 << depth) - 1
    idx = [[(x * 5 + y * 3) % (top + 1) for x in range(7)] for y in range(3)]
    idx[0][0] = top
    data = png(7, 3, depth, 3, filtered(packed(idx, depth), 0), plte=b"\x01\x02\x03")
    check("%d-bit past end" % depth, data, idx)
# each of PNG's filters
idx = [[(x * 37 + y * 101) % 256 for x in range(9)] for y in range(4)]
for ft in range(5):
    check("filter %d past end" % ft, png(9, 4, 8, 3, filtered(idx, ft), plte=pal2), idx)
# an interlaced file (Adam7), 8- and 2-bit
for depth in (8, 2):
    w, h = 11, 10
    idx = [[(x * 7 + y * 13) % (1 << depth) for x in range(w)] for y in range(h)]
    idx[0][0] = (1 << depth) - 1
    raw = b""
    for x0, y0, dx, dy in ((0, 0, 8, 8), (4, 0, 8, 8), (0, 4, 4, 8), (2, 0, 4, 4), (0, 2, 2, 4), (1, 0, 2, 2),
                           (0, 1, 1, 2)):
        sub = [r[x0::dx] for r in idx[y0::dy]]
        if sub and sub[0]:
            raw += filtered(packed(sub, depth), 4)
    data = (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, depth, 3, 0, 0, 1))
            + chunk(b"PLTE", pal2[:3]) + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b""))
    check("interlaced %d-bit past end" % depth, data, idx)
# a text chunk named interlace (info's key) doesn't change how the pixels are read
for il, text in ((0, b"interlace\0custom"), (1, b"interlace\0")):
    rows = [[0, 1], [1, 0]]
    if il:
        raw = b"\0\0" + b"\0\1" + b"\0\1\0"  # (Adam7 passes 1, 6 and 7 of a 2 x 2 image)
    else:
        raw = b"\0\0\1\0\1\0"
    data = (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", 2, 2, 8, 3, 0, 0, il))
            + chunk(b"PLTE", b"\0\0\0" + pal2[:3]) + chunk(b"IDAT", zlib.compress(raw))
            + chunk(b"tEXt", text) + chunk(b"IEND", b""))
    check("interlace %d, text chunk %r" % (il, text), data, rows)
# saved: an index past the palette's end that fits the bits Pillow writes (2 bits for 3 entries, 8 for 17)
saved("3 entries, index 3", png(3, 1, 8, 3, b"\0\0\3\2", plte=pal2 + b"\1\2\3"))
saved("17 entries, index 200", png(2, 1, 8, 3, b"\0\x10\xc8", plte=bytes(range(51))))
