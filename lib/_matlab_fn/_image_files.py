"""The image files of imread, imwrite and imfinfo (files_images.py): PNG, BMP, GIF, PBM/PGM/PPM and TIFF, as bytes.

Written from the formats' own specifications: PNG (W3C, third edition), GIF89a (CompuServe), TIFF 6.0 (Adobe), the
Netpbm format pages, and Microsoft's description of BITMAPINFOHEADER.  No code was taken over.

A reader returns pictures: dicts with
    a      the samples, rows by columns (by channels), of class bool (1 bit), uint8 or uint16
    map    the colormap's integers, colors by 3, and `full`, the integer that is 1.0; or None
    alpha  the alpha channel, or None
    bits, color   imfinfo's BitDepth and ColorType
"""

import struct
import zlib

import numpy as np

from _matlab import _err


def refuse(what):
    return _err("%s is not supported in Sagebrush." % what)


def damaged(kind):
    return _err("The %s file is damaged or ends too early." % kind)


def kind_of(b):
    """the format, from the file's first bytes, or None"""
    if b[:8] == b"\x89PNG\r\n\x1a\n":
        return "png"
    if b[:2] == b"BM":
        return "bmp"
    if b[:6] in (b"GIF87a", b"GIF89a"):
        return "gif"
    if b[:4] in (b"II*\0", b"MM\0*"):
        return "tif"
    if b[:1] == b"P" and b[1:2] in (b"1", b"2", b"3", b"4", b"5", b"6") and b[2:3] in (b" ", b"\t", b"\n", b"\r", b"#"):
        return {"1": "pbm", "2": "pgm", "3": "ppm", "4": "pbm", "5": "pgm", "6": "ppm"}[chr(b[1])]
    if b[:3] == b"\xff\xd8\xff":
        return "jpg"
    return None


def _bytes(data):
    return np.frombuffer(bytes(data), dtype=np.uint8)


def _pack(rows, bits):
    """samples of 1, 2, 4 or 8 bits, rows by columns, as rows of whole bytes, the leftmost sample in the high bits"""
    rows = rows.astype(np.uint8)
    if bits == 8:
        return np.array(rows, order="C")
    k = 8 // bits
    m, n = rows.shape
    w = (n + k - 1) // k
    full = np.zeros((m, w * k), dtype=np.int64)
    full[:, :n] = rows
    out = np.zeros((m, w), dtype=np.int64)
    for i in range(k):
        out += full[:, i::k] << (bits * (k - 1 - i))
    return out.astype(np.uint8)


def _unpack(rows, bits, n):
    """_pack's inverse: n samples of each row"""
    if bits == 8:
        return rows[:, :n]
    k = 8 // bits
    v = rows.astype(np.int64)
    out = np.zeros((v.shape[0], v.shape[1] * k), dtype=np.int64)
    for i in range(k):
        out[:, i::k] = (v >> (bits * (k - 1 - i))) & ((1 << bits) - 1)
    return out[:, :n].astype(np.uint8)


def _wide(b, big=True):
    """pairs of bytes as uint16, along the last axis"""
    v = b.astype(np.int64)
    hi, lo = (v[..., 0::2], v[..., 1::2]) if big else (v[..., 1::2], v[..., 0::2])
    return (hi * 256 + lo).astype(np.uint16)


def _narrow(a, big=True):
    """uint16 as pairs of bytes, along the last axis"""
    v = a.astype(np.int64)
    out = np.zeros(v.shape[:-1] + (2 * v.shape[-1],), dtype=np.int64)
    out[..., 0 if big else 1::2] = v >> 8
    out[..., 1 if big else 0::2] = v & 255
    return out.astype(np.uint8)


# ------------------------------------------------------------------ PNG

_CHANNELS = {0: 1, 2: 3, 3: 1, 4: 2, 6: 4}


def _unfilter(raw, h, stride, bpp):
    """the scanlines without their filters (PNG 9.2)"""
    out = np.zeros((h, stride), dtype=np.uint8)
    prev = np.zeros(stride, dtype=np.int64)
    for r in range(h):
        p = r * (stride + 1)
        f = raw[p]
        line = _bytes(raw[p + 1:p + 1 + stride]).astype(np.int64)
        if f == 1:
            for c in range(bpp):
                line[c::bpp] = np.cumsum(line[c::bpp]) & 255
        elif f == 2:
            line = (line + prev) & 255
        elif f == 3 or f == 4:
            x, up = line.tolist(), prev.tolist()
            if f == 3:
                for i in range(stride):
                    x[i] = (x[i] + (((x[i - bpp] if i >= bpp else 0) + up[i]) >> 1)) & 255
            else:
                for i in range(stride):
                    a, b, c = (x[i - bpp], up[i], up[i - bpp]) if i >= bpp else (0, up[i], 0)
                    pa, pb, pc = abs(b - c), abs(a - c), abs(a + b - 2 * c)
                    x[i] = (x[i] + (a if pa <= pb and pa <= pc else b if pb <= pc else c)) & 255
            line = np.array(x, dtype=np.int64)
        elif f != 0:
            raise damaged("PNG")
        out[r] = line.astype(np.uint8)
        prev = line
    return out


def read_png(b, head=False):
    p, data, palette, background = 8, [], None, None
    ihdr = None
    trns = ended = False
    while p + 12 <= len(b):
        n, tag = struct.unpack(">I", b[p:p + 4])[0], b[p + 4:p + 8]
        body = b[p + 8:p + 8 + n]
        if len(body) < n or len(b) < p + 12 + n or struct.unpack(">I", b[p + 8 + n:p + 12 + n])[0] != zlib.crc32(tag + body) & 0xffffffff:
            raise damaged("PNG")
        p += 12 + n
        if tag == b"IHDR":
            ihdr = struct.unpack(">IIBBBBB", body)
        elif tag == b"PLTE":
            palette = _bytes(body).reshape((n // 3, 3))
        elif tag == b"tRNS":
            trns = True
        elif tag == b"bKGD":
            background = body
        elif tag == b"IDAT":
            data.append(body)
        elif tag == b"IEND":
            ended = True
            break
        elif not tag[0] & 32:
            raise refuse("A PNG file with a critical chunk of an unknown type")
    if ihdr is None or not ended:
        raise damaged("PNG")
    w, h, depth, color, _, _, lace = ihdr
    if color not in _CHANNELS or depth not in (1, 2, 4, 8, 16) or w == 0 or h == 0 or lace > 1 or color == 3 and palette is None:
        raise damaged("PNG")
    if trns:
        raise refuse("A PNG file with a transparent color (a tRNS chunk)")
    ch = _CHANNELS[color]
    pic = {"width": w, "height": h, "bits": depth * ch, "alpha": None, "map": None, "background": None,
           "color": "indexed" if color == 3 else "truecolor" if color & 2 else "grayscale", "has_alpha": color >= 4}
    if head:
        return [pic]
    if color == 0 and depth in (2, 4):
        raise refuse("imread: a grayscale PNG file of 2 or 4 bits per sample")
    try:
        raw = zlib.decompress(b"".join(data))
    except zlib.error:
        raise damaged("PNG")
    bits = depth * ch
    bpp = max(1, bits // 8)
    passes = [(0, 0, 1, 1)] if not lace else [(0, 0, 8, 8), (0, 4, 8, 8), (4, 0, 8, 4), (0, 2, 4, 4), (2, 0, 4, 2), (0, 1, 2, 2), (1, 0, 2, 1)]
    a = np.zeros((h, w, ch), dtype=np.uint16 if depth == 16 else np.uint8)
    at = 0
    for r0, c0, dr, dc in passes:
        ph, pw = (h - r0 + dr - 1) // dr, (w - c0 + dc - 1) // dc
        if ph <= 0 or pw <= 0:
            continue
        stride = (pw * bits + 7) // 8
        size = ph * (stride + 1)
        if len(raw) < at + size:
            raise damaged("PNG")
        lines = _unfilter(raw[at:at + size], ph, stride, bpp)
        at += size
        s = _wide(lines) if depth == 16 else _unpack(lines, depth, pw * ch)
        a[r0::dr, c0::dc] = s.reshape((ph, pw, ch))
    if color >= 4:
        pic["alpha"] = a[:, :, ch - 1]
        a = a[:, :, :ch - 1]
        if background is not None:
            pic["background"] = list(struct.unpack(">%dH" % (len(background) // 2), background))
    a = a if color & 2 and color != 3 else a[:, :, 0]
    pic["a"] = a.astype(bool) if bits == 1 else a
    if color == 3:
        pic["map"], pic["full"] = palette, 255
    return [pic]


def write_png(a, cmap, depth, alpha, chunks):
    """a: rows by columns (by 3), integers; chunks: [(type, bytes)] to go before the image data"""
    rgb = a.ndim == 3
    h, w = a.shape[:2]
    s = a if rgb else a.reshape((h, w, 1))
    if alpha is not None:
        s = np.concatenate([s, alpha.reshape((h, w, 1)).astype(s.dtype)], axis=2)
    ch = s.shape[2]
    s = np.array(s, order="C").reshape((h, w * ch))
    rows = _narrow(s) if depth == 16 else _pack(s, depth)
    lines = np.zeros((h, rows.shape[1] + 1), dtype=np.uint8)
    lines[:, 1:] = rows
    color = 3 if cmap is not None else (2 if rgb else 0) + (4 if alpha is not None else 0)
    out = [b"\x89PNG\r\n\x1a\n"]
    parts = [(b"IHDR", struct.pack(">IIBBBBB", w, h, depth, color, 0, 0, 0))]
    if cmap is not None:
        parts.append((b"PLTE", cmap.astype(np.uint8).tobytes()))
    parts += chunks
    parts += [(b"IDAT", zlib.compress(lines.tobytes())), (b"IEND", b"")]
    for tag, body in parts:
        out.append(struct.pack(">I", len(body)) + tag + body + struct.pack(">I", zlib.crc32(tag + body) & 0xffffffff))
    return b"".join(out)


# ------------------------------------------------------------------ BMP


def read_bmp(b, head=False):
    if len(b) < 54:
        raise damaged("BMP")
    start, size = struct.unpack("<II", b[10:18])
    if size < 40:
        raise refuse("A BMP file with an OS/2 header")
    w, h, _, bits, how, _, _, _, used = struct.unpack("<iiHHIIiiI", b[18:50])
    if w <= 0 or h == 0:
        raise damaged("BMP")
    pic = {"width": w, "height": h, "bits": bits, "alpha": None, "map": None, "color": "indexed" if bits <= 8 else "truecolor"}
    if how != 0 or bits not in (1, 4, 8, 24, 32):
        raise refuse("A BMP file that is compressed or has %d bits per pixel" % bits)
    if head:
        return [pic]
    rows, stride = abs(h), (w * bits + 31) // 32 * 4
    if len(b) < start + rows * stride:
        raise damaged("BMP")
    lines = _bytes(b[start:start + rows * stride]).reshape((rows, stride))
    if h > 0:
        lines = lines[::-1]
    if bits <= 8:
        a = _unpack(lines, bits, w)
        n = used or 1 << bits
        table = _bytes(b[14 + size:14 + size + 4 * n])
        if table.size < 4 * n:
            raise damaged("BMP")
        pic["map"], pic["full"] = table.reshape((n, 4))[:, 2::-1], 255
        pic["a"] = a.astype(bool) if bits == 1 else a
    else:
        k = bits // 8
        pic["a"] = lines[:, :w * k].reshape((rows, w, k))[:, :, 2::-1]
    return [pic]


def write_bmp(a, cmap, bits):
    h, w = a.shape[:2]
    if bits == 24:
        rows, table = np.array(a[:, :, ::-1], order="C").reshape((h, 3 * w)), b""
    else:
        rows = _pack(a, bits)
        quads = np.zeros((cmap.shape[0], 4), dtype=np.uint8)
        quads[:, :3] = cmap[:, ::-1]
        table = quads.tobytes()
    stride = (rows.shape[1] + 3) // 4 * 4
    lines = np.zeros((h, stride), dtype=np.uint8)
    lines[:, :rows.shape[1]] = rows[::-1]
    start = 54 + len(table)
    return (b"BM" + struct.pack("<IHHI", start + h * stride, 0, 0, start)
            + struct.pack("<IiiHHIIiiII", 40, w, h, 1, bits, 0, h * stride, 0, 0, len(table) // 4, 0) + table + lines.tobytes())


# ------------------------------------------------------------------ PBM, PGM, PPM


def _pnm_head(b, p, count):
    """count integers of the header from b[p], with # comments, and where the last one ends"""
    out = []
    while len(out) < count:
        while p < len(b) and (b[p] in b" \t\r\n\v\f" or b[p] == 35):
            if b[p] == 35:
                while p < len(b) and b[p] not in b"\r\n":
                    p += 1
            else:
                p += 1
        q = p
        while q < len(b) and 48 <= b[q] <= 57:
            q += 1
        if q == p:
            raise damaged("PNM")
        out.append(int(b[p:q]))
        p = q
    return out, p


def read_pnm(b, head=False):
    t = b[1] - 48
    raw, ch, bit = t > 3, 3 if t in (3, 6) else 1, t in (1, 4)
    v, p = _pnm_head(b, 2, 2 if bit else 3)
    w, h, top = v[0], v[1], 1 if bit else v[2]
    if w == 0 or h == 0 or not 0 < top < 65536:
        raise damaged("PNM")
    if not bit and top not in (255, 65535):
        raise refuse("A PGM or PPM file whose largest value is %d, other than 255 or 65535," % top)
    wide = top == 65535
    if raw:
        p += 1
        size = (h * ((w + 7) // 8)) if bit else h * w * ch * (2 if wide else 1)
        if len(b) < p + size:
            raise damaged("PNM")
        if b[p + size:].strip(b" \t\r\n"):
            raise refuse("A PBM, PGM or PPM file with more than one image")
    pic = {"width": w, "height": h, "bits": 1 if bit else ch * (16 if wide else 8), "alpha": None, "map": None,
           "color": "truecolor" if ch == 3 else "grayscale"}
    if head:
        return [pic]
    if raw and ch == 3 and wide:
        raise refuse("imread: a binary PPM file of 16 bits per color")
    if raw:
        body = _bytes(b[p:p + size])
        a = _unpack(body.reshape((h, (w + 7) // 8)), 1, w) if bit else _wide(body.reshape((h, 2 * w))) if wide else body
    else:
        # (a comment may stand among the samples; PBM's digits need no space between them)
        words = b"\n".join(l.split(b"#")[0] for l in b[p:].replace(b"\r", b"\n").split(b"\n"))
        try:
            vals = [c - 48 for c in words if c not in b" \t\n\v\f"] if bit else [int(x) for x in words.split()]
        except ValueError:
            raise damaged("PNM")
        if len(vals) < h * w * ch or any(x < 0 or x > top for x in vals):
            raise damaged("PNM")
        if len(vals) > h * w * ch:
            raise refuse("A PBM, PGM or PPM file with more than one image")
        a = np.array(vals, dtype=np.uint16 if wide else np.uint8)
    a = a.reshape((h, w, 3) if ch == 3 else (h, w))
    # (a PBM file's 1 is black, and black is false)
    pic["a"] = a == 0 if bit else a
    return [pic]


def write_pnm(a, ascii):
    h, w = a.shape[:2]
    bit, ch = a.dtype.kind == "b", 3 if a.ndim == 3 else 1
    wide = a.dtype == np.uint16
    t = (1 if bit else 3 if ch == 3 else 2) + (0 if ascii else 3)
    head = ("P%d\n%d %d\n" % (t, w, h) + ("" if bit else "%d\n" % (65535 if wide else 255))).encode()
    v = (a == 0).astype(np.uint8) if bit else a
    if ascii:
        # (no line is longer than 70 characters, as the format asks)
        flat = [str(int(x)) for x in np.array(v, order="C").reshape(-1).tolist()]
        return head + "".join(" ".join(flat[i:i + 11]) + "\n" for i in range(0, len(flat), 11)).encode()
    if bit:
        return head + _pack(v, 1).tobytes()
    v = np.array(v, order="C").reshape((h, w * ch))
    return head + (_narrow(v) if wide else v).tobytes()


# ------------------------------------------------------------------ GIF


def _lzw_encode(data):
    """the codes of GIF's LZW (GIF89a, appendix F) for 8-bit samples, as bytes, the first code in the low bits"""
    out = bytearray()
    acc, have, width = 256, 9, 9
    table, nxt, cur = {}, 258, -1
    for x in data:
        if cur < 0:
            cur = x
            continue
        key = cur * 256 + x
        k = table.get(key)
        if k is not None:
            cur = k
            continue
        acc |= cur << have
        have += width
        if nxt < 4096:
            table[key] = nxt
            if nxt == 1 << width:
                width += 1
            nxt += 1
        else:
            acc |= 256 << have
            have += width
            table, nxt, width = {}, 258, 9
        while have >= 8:
            out.append(acc & 255)
            acc >>= 8
            have -= 8
        cur = x
    acc |= cur << have
    have += width
    if nxt < 4096 and nxt == 1 << width:
        width += 1
    acc |= 257 << have
    have += width
    while have > 0:
        out.append(acc & 255)
        acc >>= 8
        have -= 8
    return bytes(out)


def _lzw_decode(data, low, count):
    clear, end = 1 << low, (1 << low) + 1
    base = [bytes([i]) for i in range(clear)] + [b"", b""]
    table, width, prev = list(base), low + 1, None
    out, got = [], 0
    acc = have = 0
    for x in data:
        acc |= x << have
        have += 8
        while have >= width:
            c = acc & ((1 << width) - 1)
            acc >>= width
            have -= width
            if c == clear:
                table, width, prev = list(base), low + 1, None
                continue
            if c == end:
                return b"".join(out)
            if prev is None:
                if c >= clear:
                    raise damaged("GIF")
                s = table[c]
            else:
                if c < len(table):
                    s = table[c]
                elif c == len(table) and c < 4096:
                    s = prev + prev[:1]
                else:
                    raise damaged("GIF")
                if len(table) < 4096:
                    table.append(prev + s[:1])
                    if len(table) == 1 << width and width < 12:
                        width += 1
            out.append(s)
            got += len(s)
            if got >= count:
                return b"".join(out)
            prev = s
    return b"".join(out)


def _gif_blocks(b, p):
    parts = []
    while True:
        if p >= len(b):
            raise damaged("GIF")
        n = b[p]
        if n == 0:
            return b"".join(parts), p + 1
        parts.append(b[p + 1:p + 1 + n])
        p += 1 + n


def read_gif(b, head=False, want=None):
    """the frames, or with want those of these numbers (from 0), None in the others' places"""
    if len(b) < 14:
        raise damaged("GIF")
    w, h, flags = struct.unpack("<HHB", b[6:11])
    p, table = 13, None
    if flags & 128:
        n = 2 << (flags & 7)
        table = _bytes(b[p:p + 3 * n]).reshape((n, 3))
        p += 3 * n
    pics, delay = [], 0
    while True:
        if p >= len(b):
            raise damaged("GIF")
        c = b[p]
        if c == 0x3b:
            break
        if c == 0x21:
            label = b[p + 1]
            body, p = _gif_blocks(b, p + 2)
            if label == 0xf9 and len(body) >= 4:
                delay = body[1] + 256 * body[2]
            continue
        if c != 0x2c:
            raise damaged("GIF")
        x, y, fw, fh, fl = struct.unpack("<HHHHB", b[p + 1:p + 10])
        p += 10
        local = table
        if fl & 128:
            n = 2 << (fl & 7)
            local = _bytes(b[p:p + 3 * n]).reshape((n, 3))
            p += 3 * n
        if local is None:
            raise refuse("A GIF file without a color table")
        low = b[p]
        body, p = _gif_blocks(b, p + 1)
        if (x, y, fw, fh) != (0, 0, w, h):
            raise refuse("A GIF file with a frame smaller than its screen")
        bits = 1
        while 1 << bits < local.shape[0]:
            bits += 1
        pic = {"width": w, "height": h, "bits": bits, "alpha": None, "map": local, "full": 255, "color": "indexed", "delay": delay}
        delay = 0
        if not head and (want is None or len(pics) in want):
            if not 2 <= low <= 8:
                raise damaged("GIF")
            s = _lzw_decode(body, low, w * h)
            if len(s) < w * h:
                raise damaged("GIF")
            a = _bytes(s[:w * h]).reshape((h, w))
            if fl & 64:
                order = [r for r0, d in ((0, 8), (4, 8), (2, 4), (1, 2)) for r in range(r0, h, d)]
                full = np.zeros((h, w), dtype=np.uint8)
                full[np.array(order, dtype=np.int64)] = a
                a = full
            pic["a"] = a.astype(bool) if bits == 1 else a
        pics.append(pic)
    if not pics:
        raise damaged("GIF")
    pics[0]["end"] = p
    return pics


def write_gif(frames, cmap, delay, loop, dispose, clear, comment, old=None, end=0):
    """frames: rows by columns of uint8, each; old: the file they are appended to, whose trailer is at end"""
    h, w = frames[0].shape
    table = np.zeros((256, 3), dtype=np.uint8)
    table[:cmap.shape[0]] = cmap
    table = table.tobytes()
    if old is None:
        out = [b"GIF89a" + struct.pack("<HHBBB", w, h, 0xf7, 0, 0) + table]
        if loop is not None:
            out.append(b"\x21\xff\x0bNETSCAPE2.0\x03\x01" + struct.pack("<H", loop) + b"\0")
    else:
        if (w, h) != struct.unpack("<HH", old[6:10]):
            raise refuse("imwrite: a GIF frame of another size than the file's first")
        out = [b"GIF89a" + old[6:end]]
    for text in comment:
        out.append(b"\x21\xfe" + b"".join(bytes([len(text[i:i + 255])]) + text[i:i + 255] for i in range(0, len(text), 255)) + b"\0")
    for a in frames:
        out.append(b"\x21\xf9\x04" + struct.pack("<BHB", dispose << 2 | (clear is not None), delay, clear or 0) + b"\0")
        out.append(b"\x2c" + struct.pack("<HHHHB", 0, 0, w, h, 0 if old is None else 0x87) + (b"" if old is None else table) + b"\x08")
        s = _lzw_encode(np.array(a, order="C").tobytes())
        out += [bytes([len(s[i:i + 255])]) + s[i:i + 255] for i in range(0, len(s), 255)]
        out.append(b"\0")
    return b"".join(out) + b"\x3b"


# ------------------------------------------------------------------ TIFF

_SIZES = {1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8}


def _ifds(b):
    """the file's directories, {tag: values}, its byte order, and where the last link is"""
    e = "<" if b[:2] == b"II" else ">"
    link, out, seen = 4, [], set()
    while True:
        at = struct.unpack(e + "I", b[link:link + 4])[0]
        if at == 0:
            return out, e, link
        if at in seen or at + 2 > len(b):
            raise damaged("TIFF")
        seen.add(at)
        n = struct.unpack(e + "H", b[at:at + 2])[0]
        d = {}
        if at + 6 + 12 * n > len(b):
            raise damaged("TIFF")
        for i in range(n):
            q = at + 2 + 12 * i
            tag, typ, count = struct.unpack(e + "HHI", b[q:q + 8])
            size = _SIZES.get(typ, 0) * count
            if typ not in (1, 3, 4):
                continue
            q = q + 8 if size <= 4 else struct.unpack(e + "I", b[q + 8:q + 12])[0]
            if q + size > len(b):
                raise damaged("TIFF")
            d[tag] = list(struct.unpack(e + "%d%s" % (count, {1: "B", 3: "H", 4: "I"}[typ]), b[q:q + size]))
        out.append(d)
        link = at + 2 + 12 * n


def _unpackbits(s, count):
    """PackBits (TIFF 6.0, section 9)"""
    out, got, p = [], 0, 0
    while got < count and p < len(s):
        n = s[p]
        p += 1
        if n < 128:
            out.append(s[p:p + n + 1])
            p += n + 1
            got += n + 1
        elif n > 128:
            out.append(s[p:p + 1] * (257 - n))
            p += 1
            got += 257 - n
    return b"".join(out)


def _packbits(row):
    out, n, p = [], len(row), 0
    lit = 0  # (where the bytes not written yet begin)
    while p < n:
        q = p + 1
        x = row[p]
        while q < n and row[q] == x and q - p < 128:
            q += 1
        if q - p >= 3 or q == n and q - p == 2 and lit == p:
            while lit < p:
                k = min(128, p - lit)
                out.append(bytes([k - 1]) + row[lit:lit + k])
                lit += k
            out.append(bytes([257 - (q - p), x]))
            lit = q
        p = q
    while lit < n:
        k = min(128, n - lit)
        out.append(bytes([k - 1]) + row[lit:lit + k])
        lit += k
    return b"".join(out)


def read_tif(b, head=False, want=None):
    dirs, e, _ = _ifds(b)
    if not dirs:
        raise damaged("TIFF")
    return [_tif_picture(b, d, e, head or want is not None and i not in want) for i, d in enumerate(dirs)]


def _tif_picture(b, d, e, head):
    def one(tag, default=None):
        v = d.get(tag)
        if not v:
            if default is None:
                raise damaged("TIFF")
            return default
        return v[0]
    w, h, ch = one(256), one(257), one(277, 1)
    depths = d.get(258, [1])
    bits, photo, how = depths[0], one(262), one(259, 1)
    kind = {0: "grayscale", 1: "grayscale", 2: "truecolor", 3: "indexed", 5: "CMYK"}.get(photo)
    if w == 0 or h == 0:
        raise damaged("TIFF")
    pic = {"width": w, "height": h, "bits": bits * ch, "alpha": None, "map": None, "color": kind, "orientation": one(274, 1)}
    if (kind is None or any(x != bits for x in depths) or ch != {"truecolor": 3, "CMYK": 4}.get(kind, 1)
            or bits not in ((1, 8, 16) if kind == "grayscale" else (8, 16)) or one(339, 1) != 1 or 338 in d):
        raise refuse("A TIFF file with this kind of pixels")
    if head:
        return pic
    if how not in (1, 32773, 8, 32946):
        raise refuse("A TIFF file with this compression (scheme %d)" % how)
    if 322 in d or one(317, 1) != 1 or ch > 1 and one(284, 1) != 1 or one(266, 1) != 1:
        raise refuse("A TIFF file in tiles or planes, with a predictor or with reversed bits")
    stride, per = (w * ch * bits + 7) // 8, min(one(278, h), h)
    starts, sizes = d.get(273), d.get(279)
    if not starts or not sizes or per == 0 or len(starts) != len(sizes) or len(starts) < (h + per - 1) // per:
        raise damaged("TIFF")
    parts = []
    for i in range((h + per - 1) // per):
        s, need = b[starts[i]:starts[i] + sizes[i]], min(per, h - i * per) * stride
        if how == 32773:
            s = _unpackbits(s, need)
        elif how != 1:
            try:
                s = zlib.decompress(s)
            except zlib.error:
                raise damaged("TIFF")
        if len(s) < need:
            raise damaged("TIFF")
        parts.append(s[:need])
    lines = _bytes(b"".join(parts)).reshape((h, stride))
    a = _wide(lines, e == ">") if bits == 16 else _unpack(lines, bits, w * ch)
    a = a.reshape((h, w, ch) if ch > 1 else (h, w))
    if photo == 0:
        a = (1 << bits) - 1 - a.astype(np.int64)
        a = a.astype(np.uint16 if bits == 16 else np.uint8)
    pic["a"] = a.astype(bool) if bits == 1 else a
    if photo == 3:
        t = d.get(320)
        if not t or len(t) != 3 << bits:
            raise damaged("TIFF")
        pic["map"], pic["full"] = np.array(t, dtype=np.int64).reshape((3, 1 << bits)).T, 65535
    return pic


def write_tif(a, cmap, how, dpi, text, per, old=None):
    """a: bool, uint8 or uint16; cmap: 16-bit colors; how: the compression's number; old: the file to append to"""
    e, base, link = "<", b"II*\0\0\0\0\0", 4
    if old is not None:
        _, e, link = _ifds(old)
        base = old + b"\0" * (len(old) % 2)
    h, w = a.shape[:2]
    ch = a.shape[2] if a.ndim == 3 else 1
    bits = 1 if a.dtype.kind == "b" else 16 if a.dtype == np.uint16 else 8
    flat = np.array(a, order="C").reshape((h, w * ch))
    rows = _narrow(flat, e == ">") if bits == 16 else _pack(flat, bits)
    stride = rows.shape[1]
    raw = rows.tobytes()
    per = min(h, per or max(1, 8192 // stride))
    strips = []
    for r in range(0, h, per):
        s = raw[r * stride:min(h, r + per) * stride]
        if how == 32773:
            s = b"".join(_packbits(s[i:i + stride]) for i in range(0, len(s), stride))
        elif how == 8:
            s = zlib.compress(s)
        strips.append(s)
    body, starts, at = [], [], len(base)
    for s in strips:
        starts.append(at)
        s2 = s + b"\0" * (len(s) % 2)
        body.append(s2)
        at += len(s2)
    S, L = (3, "H"), (4, "I")
    tags = [(256, L, [w]), (257, L, [h]), (258, S, [bits] * ch), (259, S, [how]),
            (262, S, [3 if cmap is not None else {1: 1, 3: 2, 4: 5}[ch]]), (270, (2, "s"), text), (273, L, starts),
            (277, S, [ch]), (278, L, [per]), (279, L, [len(s) for s in strips]), (282, (5, "I"), dpi[0]), (283, (5, "I"), dpi[1]),
            (284, S, [1]), (296, S, [2])]
    if cmap is not None:
        table = np.zeros((256, 3), dtype=np.int64)
        table[:cmap.shape[0]] = cmap
        tags.append((320, S, [int(x) for x in np.array(table.T, order="C").reshape(-1)]))
    tags = [t for t in tags if t[2] is not None]
    entries, extra, x = [], [], at + 2 + 12 * len(tags) + 4
    for tag, (typ, c), v in tags:
        data = v if c == "s" else struct.pack(e + "%d%s" % (len(v), c), *v)
        count = len(v) // 2 if typ == 5 else len(v)
        if len(data) <= 4:
            field = data + b"\0" * (4 - len(data))
        else:
            field = struct.pack(e + "I", x)
            data += b"\0" * (len(data) % 2)
            extra.append(data)
            x += len(data)
        entries.append(struct.pack(e + "HHI", tag, typ, count) + field)
    return (base[:link] + struct.pack(e + "I", at) + base[link + 4:] + b"".join(body)
            + struct.pack(e + "H", len(tags)) + b"".join(entries) + b"\0\0\0\0" + b"".join(extra))


READERS = {"png": read_png, "bmp": read_bmp, "gif": read_gif, "tif": read_tif, "pbm": read_pnm, "pgm": read_pnm, "ppm": read_pnm}
