"""TIFF and BigTIFF files as the Tiff object needs them (files_tiff.py): directories read, written, rewritten and linked,
and the image data by strips and tiles.

Written from TIFF 6.0 (Adobe, 1992: the directory, sections 2 and 3; PackBits, 9; LZW, 13; differencing, 14; tiles, 15;
YCbCr, 21), Adobe's TIFF Technical Notes (subIFDs, Deflate), and LibTIFF's page "The BigTIFF File Format"
(libtiff.gitlab.io/libtiff/specification/bigtiff.html).  No code was taken over.
"""

import struct
import zlib

import numpy as np

from _matlab import _err
from _matlab_fn._image_files import _pack, _packbits, _unpack, _unpackbits

# the field types: number -> (bytes, struct's letter)
TYPES = {1: (1, "B"), 2: (1, "B"), 3: (2, "H"), 4: (4, "I"), 5: (8, "I"), 6: (1, "b"), 7: (1, "B"), 8: (2, "h"), 9: (4, "i"),
         10: (8, "i"), 11: (4, "f"), 12: (8, "d"), 13: (4, "I"), 16: (8, "Q"), 17: (8, "q"), 18: (8, "Q")}
SCHEMES = (1, 5, 8, 32773, 32946)
UNLIMITED = 4294967295


def damaged(what="The TIFF file is damaged or ends too early."):
    return _err(what)


def refuse(what):
    return _err("%s is not supported in Sagebrush." % what)


# ------------------------------------------------------------------ LZW (TIFF 6.0, section 13)


def lzw_decode(data, count):
    if data[:1] == b"\0" and data[1:2] and data[1] & 1:
        raise refuse("A TIFF file with the LZW codes of before TIFF 6.0")
    base = [bytes([i]) for i in range(256)] + [b"", b""]
    table, width, prev = list(base), 9, None
    out, got, acc, have = [], 0, 0, 0
    for x in data:
        acc = (acc << 8 | x) & 0xffffff
        have += 8
        if have < width:
            continue
        have -= width
        c = acc >> have & ((1 << width) - 1)
        if c == 256:
            table, width, prev = list(base), 9, None
            continue
        if c == 257:
            break
        if c < len(table) and (prev is not None or c < 256):
            s = table[c]
        elif prev is not None and c == len(table):
            s = prev + prev[:1]
        else:
            raise damaged()
        if prev is not None:
            table.append(prev + s[:1])
            # (the writer is one entry ahead, and changes the width as soon as its table has 511, 1023 or 2047)
            if len(table) == (1 << width) - 1 and width < 12:
                width += 1
        out.append(s)
        got += len(s)
        if got >= count:
            break
        prev = s
    return b"".join(out)


def lzw_encode(data):
    out = bytearray()
    acc, have, width = 256, 9, 9
    table, nxt, cur = {}, 258, -1
    for x in data:
        if cur < 0:
            cur = x
            continue
        key = cur << 8 | x
        k = table.get(key)
        if k is not None:
            cur = k
            continue
        acc = acc << width | cur
        have += width
        table[key] = nxt
        if nxt == (1 << width) - 1 and width < 12:
            width += 1
        nxt += 1
        if nxt == 4095:
            # (entry 4094 was the last: the table starts again)
            acc = acc << width | 256
            have += width
            table, nxt, width = {}, 258, 9
        while have >= 8:
            have -= 8
            out.append(acc >> have & 255)
        acc &= (1 << have) - 1
        cur = x
    if cur >= 0:
        acc = acc << width | cur
        have += width
        if nxt == (1 << width) - 1 and width < 12:
            width += 1
    acc = acc << width | 257
    have += width
    pad = -have % 8
    acc <<= pad
    have += pad
    while have:
        have -= 8
        out.append(acc >> have & 255)
    return bytes(out)


# ------------------------------------------------------------------ directories


class Dir:
    """a directory: tags {number: (type, bytes)} in the file's byte order; starts and sizes, the strips' or tiles' places;
    at, its place in the file (None: not written yet); link, the place of the pointer to it; next, the pointer after it"""

    def __init__(self):
        self.tags = {}
        self.starts = self.sizes = None
        self.at = self.link = None
        self.next = self.nextlink = 0
        self.changed = False  # tags set and not written
        self.moved = False  # image data placed that the directory in the file doesn't know


class TiffFile:
    def __init__(self, path, mode):
        self.f = None
        self.big = mode == "w8"
        self.e = "<"
        fresh = mode in ("w", "w8")
        if mode == "a":
            try:
                with open(path, "rb") as fh:
                    fresh = not fh.read(1)
            except OSError:
                fresh = True
        try:
            self.f = open(path, "w+b" if fresh else "rb" if mode == "r" else "r+b")
        except OSError:
            raise _err("Tiff: the file '%s' can't be opened%s." % (path, "" if mode == "r" else " for writing"))
        if fresh:
            self.f.write(b"II+\0\x08\0\0\0" + b"\0" * 8 if self.big else b"II*\0" + b"\0" * 4)
        else:
            h = self.read(0, min(8, self.end()))
            if h[:4] in (b"II*\0", b"MM\0*"):
                self.e = "<" if h[:2] == b"II" else ">"
            elif h[:4] in (b"II+\0", b"MM\0+"):
                self.e, self.big = "<" if h[:2] == b"II" else ">", True
            else:
                self.f.close()
                raise _err("Tiff: '%s' is not a TIFF file." % path)
        self.first = 8 if self.big else 4
        # (values begin at an even place, in BigTIFF at a multiple of 8: TIFF 6.0, section 2, and "The BigTIFF File Format")
        self.step = 8 if self.big else 2

    # ---- bytes

    def end(self):
        self.f.seek(0, 2)
        return self.f.tell()

    def read(self, at, n):
        if at + n > self.end():
            raise damaged()
        self.f.seek(at)
        return self.f.read(n)

    def put(self, at, b):
        self.f.seek(at)
        self.f.write(b)

    def append(self, b):
        """b at the end of the file, at an even place, in BigTIFF at a multiple of 8; the place"""
        at = self.end()
        pad = -at % self.step
        if pad:
            self.f.write(b"\0" * pad)
            at += pad
        if not self.big and at + len(b) > UNLIMITED:
            raise _err("Tiff: the file grows beyond 4 GB: open it with the mode 'w8' (BigTIFF).")
        self.f.write(b)
        return at

    def pointer(self, at):
        return struct.unpack(self.e + "Q", self.read(at, 8))[0] if self.big else struct.unpack(self.e + "I", self.read(at, 4))[0]

    def pointed(self, x):
        return struct.pack(self.e + ("Q" if self.big else "I"), x)

    # ---- reading

    def layout(self):
        """the bytes of the count, of an entry, of an entry's count, and of a pointer"""
        return (8, 20, "Q", 8) if self.big else (2, 12, "I", 4)

    def load(self, link=None, at=None):
        """the directory that the pointer at link points to, or the one at at"""
        d = Dir()
        d.link = link
        d.at = at = self.pointer(link) if at is None else at
        cb, eb, ec, pb = self.layout()
        n = struct.unpack(self.e + ("Q" if self.big else "H"), self.read(at, cb))[0]
        if n == 0 or at + cb + n * eb + pb > self.end():
            raise damaged()
        body = self.read(at + cb, n * eb)
        for i in range(n):
            q = body[i * eb:(i + 1) * eb]
            tag, typ, count = struct.unpack(self.e + "HH" + ec, q[:4 + pb])
            if typ not in TYPES:
                continue
            size, v = TYPES[typ][0] * count, q[4 + pb:]
            d.tags[tag] = (typ, v[:size] if size <= pb else self.read(struct.unpack(self.e + ("Q" if self.big else "I"), v)[0], size))
        d.nextlink = at + cb + n * eb
        d.next = self.pointer(d.nextlink)
        tiled = 322 in d.tags
        a, b = (324, 325) if tiled else (273, 279)
        if a in d.tags:
            d.starts = [int(x) for x in self.values(d, a)]
            if b in d.tags:
                d.sizes = [int(x) for x in self.values(d, b)]
            elif len(d.starts) == 1 and self.one(d, 259, 1) == 1:
                g = Grid(self, d)
                d.sizes = [g.bytes(0)]
            else:
                raise damaged()
            if len(d.sizes) != len(d.starts):
                raise damaged()
        return d

    def chain(self):
        """the places of the pointers to the directories, and of the pointer after the last"""
        out, seen, link = [], set(), self.first
        cb, eb, _, _ = self.layout()
        while True:
            out.append(link)
            at = self.pointer(link)
            if at == 0:
                return out
            if at in seen:
                raise damaged()
            seen.add(at)
            link = at + cb + eb * struct.unpack(self.e + ("Q" if self.big else "H"), self.read(at, cb))[0]

    def values(self, d, tag):
        """a tag's numbers; for a rational the quotients"""
        typ, b = d.tags[tag]
        size, c = TYPES[typ]
        n = len(b) // struct.calcsize("=" + c)
        v = list(struct.unpack(self.e + "%d%s" % (n, c), b))
        if typ in (5, 10):
            return [p / q if q else (float("nan") if p == 0 else float("inf") if p > 0 else -float("inf")) for p, q in zip(v[::2], v[1::2])]
        return v

    def one(self, d, tag, default=None):
        """the tag's number (the same for every sample), or the default"""
        if tag not in d.tags:
            return default
        v = self.values(d, tag)
        if not v:
            raise damaged()
        if any(x != v[0] for x in v):
            raise refuse("A TIFF file whose samples differ in size or format")
        return v[0]

    def pack(self, typ, vals):
        return struct.pack(self.e + "%d%s" % (len(vals), TYPES[typ][1]), *vals)

    # ---- writing

    def write_dir(self, d, link, nxt):
        """d written at the end of the file, the pointer at link set to it; where each of its tags' values are"""
        tags = dict(d.tags)
        for t in (273, 279, 324, 325):
            tags.pop(t, None)
        if d.starts is not None:
            a, b = (324, 325) if 322 in tags else (273, 279)
            typ = 16 if self.big else 4
            tags[a], tags[b] = (typ, self.pack(typ, d.starts)), (typ, self.pack(typ, d.sizes))
        if not tags:
            # (a directory has at least one entry, TIFF 6.0, section 2: NewSubfileType, with its default)
            tags[254] = (4, self.pack(4, [0]))
        cb, eb, ec, pb = self.layout()
        step = self.step
        at = self.end()
        at += -at % step
        x = at + cb + eb * len(tags) + pb
        entries, extra, places = [], [b"\0" * (-x % step)], {}
        x += -x % step
        for i, tag in enumerate(sorted(tags)):
            typ, b = tags[tag]
            head = struct.pack(self.e + "HH" + ec, tag, typ, len(b) // TYPES[typ][0])
            if len(b) <= pb:
                places[tag] = at + cb + eb * i + 4 + pb
                entries.append(head + b + b"\0" * (pb - len(b)))
            else:
                places[tag] = x
                entries.append(head + self.pointed(x))
                b += b"\0" * (-len(b) % step)
                extra.append(b)
                x += len(b)
        body = struct.pack(self.e + ("Q" if self.big else "H"), len(tags)) + b"".join(entries) + self.pointed(nxt) + b"".join(extra)
        self.append(body)
        self.put(link, self.pointed(at))
        d.at, d.link, d.next, d.nextlink = at, link, nxt, at + cb + eb * len(tags)
        d.tags, d.changed, d.moved = tags, False, False
        self.f.flush()
        return places


# ------------------------------------------------------------------ strips and tiles


def _kind(bits, fmt):
    """numpy's type of the samples, as the Tiff object's page pairs BitsPerSample and SampleFormat"""
    k = {(1, 1): "bool", (8, 1): "u1", (8, 2): "i1", (16, 1): "u2", (16, 2): "i2", (32, 1): "u4", (32, 2): "i4", (32, 3): "f4", (64, 3): "f8"}.get((bits, fmt))
    if k is None:
        raise refuse("A TIFF image of %d bits per sample in the sample format %d" % (bits, fmt))
    return k


class Grid:
    """how a directory's image lies in its strips or tiles"""

    def __init__(self, file, d):
        self.file, self.d = file, d
        one = file.one
        self.w, self.h = one(d, 256), one(d, 257)
        if not self.w or not self.h:
            raise _err("Tiff: the image has no size: ImageLength and ImageWidth must be set, and not 0.")
        self.bits, self.spp = one(d, 258, 1), one(d, 277, 1)
        self.fmt, self.photo = one(d, 339, 1), one(d, 262)
        self.kind = _kind(self.bits, self.fmt)
        self.planar = one(d, 284, 1) == 2 and self.spp > 1
        self.tiled = 322 in d.tags
        if self.tiled:
            self.cw, self.ch = one(d, 322), one(d, 323)
            if not self.cw or not self.ch:
                raise _err("Tiff: a tiled image needs both TileWidth and TileLength.")
        else:
            self.cw, self.ch = self.w, min(one(d, 278, UNLIMITED), self.h)
            if self.ch == 0:
                raise damaged()
        self.across = (self.w + self.cw - 1) // self.cw
        self.down = (self.h + self.ch - 1) // self.ch
        self.plane = self.across * self.down
        self.n = self.plane * (self.spp if self.planar else 1)
        self.each = 1 if self.planar else self.spp
        self.sub = None
        if self.photo == 6:
            s = [int(x) for x in file.values(d, 530)] if 530 in d.tags else [2, 2]
            if len(s) != 2 or s[0] not in (1, 2, 4) or s[1] not in (1, 2, 4) or self.spp != 3:
                raise damaged("Tiff: a YCbCr image has 3 samples per pixel, and 1, 2 or 4 for each number of YCbCrSubSampling.")
            if s != [1, 1]:
                if self.planar:
                    raise refuse("A subsampled YCbCr image in separate planes")
                if self.bits == 1 or not self.tiled and self.ch % s[1] and self.down > 1 or self.tiled and (self.cw % s[0] or self.ch % s[1]):
                    raise damaged("Tiff: the strips or tiles of a YCbCr image must be whole multiples of its subsampling.")
                self.sub = s

    def box(self, i):
        """chunk i's plane, first row and column, rows and columns as stored, and those inside the image"""
        p, k = i // self.plane, i % self.plane
        r, c = k // self.across * self.ch, k % self.across * self.cw
        rows = self.ch if self.tiled else min(self.ch, self.h - r)
        return p, r, c, rows, self.cw, min(self.ch, self.h - r), min(self.cw, self.w - c)

    def bytes(self, i):
        rows, cols = self.box(i)[3:5]
        if self.sub:
            sh, sv = self.sub
            return -(-rows // sv) * -(-cols // sh) * (sh * sv + 2) * (self.bits // 8)
        return rows * ((cols * self.each * self.bits + 7) // 8)

    # ---- reading

    def get(self, i):
        """chunk i as it is stored: rows by columns by samples; or, subsampled, [Y, Cb, Cr]"""
        d, how = self.d, self.file.one(self.d, 259, 1)
        if how not in SCHEMES:
            raise refuse("A TIFF file with this compression (scheme %d)" % how)
        if self.file.one(d, 266, 1) != 1:
            raise refuse("A TIFF file with reversed bits (FillOrder 2)")
        if d.starts is None or i >= len(d.starts):
            raise _err("Tiff: the image has no data yet." if d.starts is None else "The TIFF file is damaged or ends too early.")
        need, rows, cols = self.bytes(i), self.box(i)[3], self.box(i)[4]
        if d.sizes[i] == 0:
            raise _err("Tiff: %s %d has no data yet." % ("tile" if self.tiled else "strip", i + 1))
        b = self.file.read(d.starts[i], min(d.sizes[i], need) if how == 1 else d.sizes[i])
        if how == 32773:
            b = _unpackbits(b, need)
        elif how == 5:
            b = lzw_decode(b, need)
        elif how != 1:
            try:
                b = zlib.decompress(b)
            except zlib.error:
                raise damaged()
        if len(b) < need:
            raise damaged()
        b = b[:need]
        diff = self.file.one(d, 317, 1)
        if diff != 1 and how in (5, 8, 32946):
            if diff != 2 or self.bits not in (8, 16, 32) or self.fmt == 3 or self.sub:
                raise refuse("A TIFF file with this predictor")
        else:
            diff = 1
        if self.sub:
            return self.apart(self.numbers(b), rows, cols)
        if self.bits == 1:
            a = _unpack(np.frombuffer(b, dtype=np.uint8).reshape((rows, need // rows)), 1, cols * self.each).astype(bool)
        else:
            a = self.numbers(b)
        a = a.reshape((rows, cols, self.each))
        if diff == 2:
            s = np.cumsum(a.astype(np.int64), axis=1) & ((1 << self.bits) - 1)
            if self.fmt == 2:
                s = np.where(s >= 1 << (self.bits - 1), s - (1 << self.bits), s)
            a = s.astype(a.dtype)
        return a

    def numbers(self, b):
        return np.frombuffer(b, dtype=np.dtype(self.kind if self.bits == 8 else self.file.e + self.kind)).astype(np.dtype(self.kind))

    def apart(self, v, rows, cols):
        """the data units of TIFF 6.0, section 21: sv rows of sh luminances, then Cb and Cr"""
        sh, sv = self.sub
        m, n = -(-rows // sv), -(-cols // sh)
        v = v.reshape((m, n, sh * sv + 2))
        y = np.zeros((m * sv, n * sh), dtype=v.dtype)
        for r in range(sv):
            for c in range(sh):
                y[r::sv, c::sh] = v[:, :, r * sh + c]
        return [y, v[:, :, sh * sv], v[:, :, sh * sv + 1]]

    def seen(self, i):
        """chunk i without what lies outside the image"""
        a, (rows, cols) = self.get(i), self.box(i)[5:7]
        if self.sub:
            sh, sv = self.sub
            return [a[0][:rows, :cols]] + [x[:-(-rows // sv), :-(-cols // sh)] for x in a[1:]]
        return a[:rows, :cols]

    def image(self):
        """the whole image: rows by columns by samples, or [Y, Cb, Cr]"""
        kind = np.dtype(self.kind)
        if self.sub:
            sh, sv = self.sub
            out = [np.zeros((self.h, self.w), dtype=kind)] + [np.zeros((-(-self.h // sv), -(-self.w // sh)), dtype=kind) for _ in range(2)]
            for i in range(self.n):
                _, r, c = self.box(i)[:3]
                for k, x in enumerate(self.seen(i)):
                    r0, c0 = (r, c) if k == 0 else (r // sv, c // sh)
                    out[k][r0:r0 + x.shape[0], c0:c0 + x.shape[1]] = x
            return out
        out = np.zeros((self.h, self.w, self.spp), dtype=kind)
        for i in range(self.n):
            p, r, c, _, _, rows, cols = self.box(i)
            if self.planar:
                out[r:r + rows, c:c + cols, p] = self.seen(i)[:, :, 0]
            else:
                out[r:r + rows, c:c + cols] = self.seen(i)
        return out

    # ---- writing

    def put(self, i, a, level=None):
        """chunk i from a, as get() gives it"""
        d, how = self.d, self.file.one(self.d, 259, 1)
        if d.starts is None:
            d.starts, d.sizes = [0] * self.n, [0] * self.n
        if d.sizes[i] and how != 1:
            raise _err("Tiff: image data that is there already can be written again only when it is not compressed.")
        rows, cols = self.box(i)[3:5]
        if self.sub:
            sh, sv = self.sub
            m, n = -(-rows // sv), -(-cols // sh)
            y = np.zeros((m * sv, n * sh), dtype=a[0].dtype)
            y[:a[0].shape[0], :a[0].shape[1]] = a[0]
            v = np.zeros((m, n, sh * sv + 2), dtype=y.dtype)
            for r in range(sv):
                for c in range(sh):
                    v[:, :, r * sh + c] = y[r::sv, c::sh]
            for k in (1, 2):
                v[:, :, sh * sv + k - 1] = a[k]
            a = v
        if self.bits == 1:
            b = _pack(np.array(a, order="C").reshape((rows, cols * self.each)), 1).tobytes()
        else:
            b = np.array(a, order="C").astype(np.dtype(self.kind if self.bits == 8 else self.file.e + self.kind)).tobytes()
        if how == 32773:
            k = len(b) // rows if not self.sub else len(b)
            b = b"".join(_packbits(b[j:j + k]) for j in range(0, len(b), k))
        elif how == 5:
            b = lzw_encode(b)
        elif how != 1:
            b = zlib.compress(b) if level is None else zlib.compress(b, level)
        if d.sizes[i] and d.sizes[i] == len(b):
            self.file.put(d.starts[i], b)
            return
        d.starts[i], d.sizes[i] = self.file.append(b), len(b)
        d.moved = True
