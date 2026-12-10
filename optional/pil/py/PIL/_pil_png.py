"""PNG files for Sagebrush's PIL.

Reading: the chunks before and after the image data are read here (the
header, palette, transparency and the metadata Pillow puts in ``info``); the
pixels are decoded by Sagebrush's own PNG decoder, the one behind
matplotlib.image.imread, and turned back into 8- or 16-bit values; a palette
image's indices are read here (inflated and unfiltered), as that decoder
gives only their colors.

Writing: a plain PNG encoder (zlib-compressed rows, no filtering), for the
modes Sagebrush's PIL has.

The chunk handling follows Pillow 12.3.0's src/PIL/PngImagePlugin.py (HPND /
MIT-CMU licence, PIL._pil_license): which chunks set which ``info`` keys.
"""

import io
import struct
import zlib

import numpy as np

SIGNATURE = b"\x89PNG\r\n\x1a\n"

# Pillow's PngImagePlugin limits: a compressed text or ICC chunk expands to at
# most MAX_TEXT_CHUNK bytes, and the text chunks hold MAX_TEXT_MEMORY in all
MAX_TEXT_CHUNK = 1024 * 1024
MAX_TEXT_MEMORY = 64 * MAX_TEXT_CHUNK


def _pil_is_int(v):
    # (an int as Python's isinstance under CPython: not a NumPy integer)
    return isinstance(v, int) and not isinstance(v, np.generic)


class iTXt(str):
    """An iTXt chunk's text, with its language and translated key (Pillow's
    PngImagePlugin.iTXt)."""

    @staticmethod
    def __new__(cls, text, lang=None, tkey=None):
        self = str.__new__(cls, text)
        self.lang = lang
        self.tkey = tkey
        return self


iTXt.__module__ = "PIL.PngImagePlugin"


def _pil_safe_decompress(s):
    # (Pillow's _safe_zlib_decompress)
    dobj = zlib.decompressobj()
    plaintext = dobj.decompress(s, MAX_TEXT_CHUNK)
    if dobj.unconsumed_tail:
        raise ValueError("Decompressed data too large for PngImagePlugin.MAX_TEXT_CHUNK")
    return plaintext

# (bit depth, color type) -> mode, as Pillow 12.3.0 opens them (16-bit color
# keeps the high bytes; 2- and 4-bit gray is scaled to 8 bits)
_pil_modes = {
    (1, 0): "1", (2, 0): "L", (4, 0): "L", (8, 0): "L", (16, 0): "I;16",
    (8, 2): "RGB", (16, 2): "RGB",
    (1, 3): "P", (2, 3): "P", (4, 3): "P", (8, 3): "P",
    (8, 4): "LA", (16, 4): "RGBA",
    (8, 6): "RGBA", (16, 6): "RGBA",
}


def _pil_text(b, errors):
    return b.decode("latin-1", errors)


def parse(data):
    """The chunks of a PNG file `data` (bytes): a dict with size, mode,
    palette (bytes or None), trns (bytes or None), info (Pillow's), and
    whether the file is animated."""
    if data[:8] != SIGNATURE:
        raise SyntaxError("not a PNG file")
    pos = 8
    out = {"size": None, "mode": None, "palette": None, "trns": None, "info": {}, "apng": False,
           "depth": None, "ctype": None, "interlace": 0}
    info = out["info"]
    n = len(data)
    memory = [0]

    def text_memory(k):
        memory[0] += k
        if memory[0] > MAX_TEXT_MEMORY:
            raise ValueError("Too much memory used in text chunks: %d>MAX_TEXT_MEMORY" % memory[0])

    while pos + 8 <= n:
        length, cid = struct.unpack(">I4s", data[pos:pos + 8])
        s = data[pos + 8:pos + 8 + length]
        if len(s) < length:
            raise SyntaxError("broken PNG file (chunk %r)" % cid)
        pos += 12 + length
        if cid == b"IHDR":
            if length < 13:
                raise ValueError("Truncated IHDR chunk")
            w, h = struct.unpack(">II", s[0:8])
            out["size"] = (w, h)
            out["depth"], out["ctype"] = s[8], s[9]
            if (s[8], s[9]) not in _pil_modes:
                raise SyntaxError("unknown PNG mode (bit depth %d, color type %d)" % (s[8], s[9]))
            out["mode"] = _pil_modes[(s[8], s[9])]
            if s[12]:
                info["interlace"] = 1
            # (the header's own field: a text chunk may set info's key too)
            out["interlace"] = s[12]
            if s[11]:
                raise SyntaxError("unknown filter category")
        elif cid == b"PLTE":
            if out["ctype"] == 3:
                out["palette"] = bytes(s)
        elif cid == b"tRNS":
            out["trns"] = bytes(s)
            mode = out["mode"]
            if out["ctype"] == 3:
                # (one fully transparent entry, every other opaque: its index)
                zeros = [i for i, v in enumerate(s) if v == 0]
                if len(zeros) == 1 and all(v == 255 for i, v in enumerate(s) if i != zeros[0]):
                    info["transparency"] = zeros[0]
                else:
                    info["transparency"] = bytes(s)
            elif mode == "1":
                info["transparency"] = 255 if struct.unpack(">H", s[0:2])[0] else 0
            elif mode in ("L", "I;16"):
                info["transparency"] = struct.unpack(">H", s[0:2])[0]
            elif mode == "RGB":
                info["transparency"] = struct.unpack(">HHH", s[0:6])
        elif cid == b"gAMA":
            info["gamma"] = struct.unpack(">I", s[0:4])[0] / 100000.0
        elif cid == b"cHRM":
            vals = struct.unpack(">%dI" % (len(s) // 4), s[:(len(s) // 4) * 4])
            info["chromaticity"] = tuple(v / 100000.0 for v in vals)
        elif cid == b"sRGB":
            if length < 1:
                raise ValueError("Truncated sRGB chunk")
            info["srgb"] = s[0]
        elif cid == b"pHYs":
            if length < 9:
                raise ValueError("Truncated pHYs chunk")
            px, py = struct.unpack(">II", s[0:8])
            unit = s[8]
            if unit == 1:
                info["dpi"] = px * 0.0254, py * 0.0254
            elif unit == 0:
                info["aspect"] = px, py
        elif cid == b"iCCP":
            i = s.find(b"\0")
            if s[i + 1] != 0:
                raise SyntaxError("Unknown compression method %s in iCCP chunk" % s[i + 1])
            try:
                info["icc_profile"] = _pil_safe_decompress(bytes(s[i + 2:]))
            except zlib.error:
                info["icc_profile"] = None
        elif cid == b"tEXt":
            if b"\0" in s:
                k, v = s.split(b"\0", 1)
            else:
                k, v = s, b""
            if k:
                v_str = _pil_text(v, "replace")
                info[_pil_text(k, "strict")] = bytes(v) if k == b"exif" else v_str
                text_memory(len(v_str))
        elif cid == b"zTXt":
            if b"\0" in s:
                k, v = s.split(b"\0", 1)
            else:
                k, v = s, b""
            method = v[0] if v else 0
            if method != 0:
                raise SyntaxError("Unknown compression method %s in zTXt chunk" % method)
            try:
                v = _pil_safe_decompress(bytes(v[1:]))
            except zlib.error:
                v = b""
            if k:
                v_str = _pil_text(v, "replace")
                info[_pil_text(k, "strict")] = v_str
                text_memory(len(v_str))
        elif cid == b"iTXt":
            text_memory(_pil_itxt(s, info))
        elif cid == b"eXIf":
            info["exif"] = b"Exif\x00\x00" + bytes(s)
        elif cid == b"acTL":
            out["apng"] = True
        elif cid == b"IEND":
            break
    if out["size"] is None:
        raise SyntaxError("broken PNG file (no IHDR chunk)")
    return out


def _pil_itxt(s, info):
    """An iTXt chunk into info; the length of its text (0 if none)."""
    if b"\0" not in s:
        return 0
    k, r = s.split(b"\0", 1)
    if len(r) < 2:
        return 0
    cf, cm, r = r[0], r[1], r[2:]
    parts = r.split(b"\0", 2)
    if len(parts) != 3:
        return 0
    lang, tk, v = parts
    if cf != 0:
        if cm != 0:
            return 0
        try:
            v = _pil_safe_decompress(bytes(v))
        except zlib.error:
            return 0
    if k == b"XML:com.adobe.xmp":
        info["xmp"] = bytes(v)
    try:
        k_str = k.decode("latin-1", "strict")
        lang_str = lang.decode("utf-8", "strict")
        tk_str = tk.decode("utf-8", "strict")
        v_str = v.decode("utf-8", "strict")
    except UnicodeError:
        return 0
    info[k_str] = iTXt(v_str, lang_str, tk_str)
    return len(v_str)


# Adam7's passes: first column and row, column and row steps (the PNG
# specification, section 8.2)
_pil_adam7 = ((0, 0, 8, 8), (4, 0, 8, 8), (0, 4, 4, 8), (2, 0, 4, 4), (0, 2, 2, 4), (1, 0, 2, 2), (0, 1, 1, 2))


def _pil_unfilter(raw, pos, rows, stride):
    """`rows` rows of `stride` bytes, each after its filter type byte, from
    `raw` at `pos`, unfiltered with one byte per pixel (a palette image's:
    the PNG specification, section 9); a uint8 array (rows, stride) and the
    position after them."""
    out = np.zeros((rows, stride), dtype=np.uint8)
    prior = [0] * stride
    for y in range(rows):
        if pos + 1 + stride > len(raw):
            raise OSError("image file is truncated")
        f = raw[pos]
        cur = list(raw[pos + 1:pos + 1 + stride])
        pos += 1 + stride
        if f == 1:
            for i in range(1, stride):
                cur[i] = (cur[i] + cur[i - 1]) & 255
        elif f == 2:
            cur = [(c + p) & 255 for c, p in zip(cur, prior)]
        elif f == 3:
            left = 0
            for i in range(stride):
                left = cur[i] = (cur[i] + ((left + prior[i]) >> 1)) & 255
        elif f == 4:
            left = upleft = 0
            for i in range(stride):
                up = prior[i]
                pa = abs(up - upleft)
                pb = abs(left - upleft)
                pc = abs(left + up - 2 * upleft)
                if pa <= pb and pa <= pc:
                    pred = left
                elif pb <= pc:
                    pred = up
                else:
                    pred = upleft
                left = cur[i] = (cur[i] + pred) & 255
                upleft = up
        elif f != 0:
            raise SyntaxError("broken PNG file (unknown filter type %d)" % f)
        out[y] = cur
        prior = cur
    return out, pos


def _pil_indices(data, chunks):
    """The palette indices (uint8, (h, w)) of the palette PNG file `data`
    with the parsed `chunks`: its IDAT chunks inflated, unfiltered, unpacked
    from 1, 2 or 4 bits and de-interlaced."""
    w, h = chunks["size"]
    depth = chunks["depth"]
    idat = []
    pos = 8
    while pos + 8 <= len(data):
        length, cid = struct.unpack(">I4s", data[pos:pos + 8])
        if cid == b"IDAT":
            idat.append(data[pos + 8:pos + 8 + length])
        elif cid == b"IEND":
            break
        pos += 12 + length
    passes = _pil_adam7 if chunks["interlace"] else ((0, 0, 1, 1),)
    shapes = []
    for x0, y0, dx, dy in passes:
        pw = (w - x0 + dx - 1) // dx if w > x0 else 0
        ph = (h - y0 + dy - 1) // dy if h > y0 else 0
        if pw and ph:
            shapes.append((x0, y0, dx, dy, pw, ph))
    # (only the scanlines' bytes, as Pillow's decoder: data after them, and
    # the stream's checksum, are not read)
    need = sum(ph * (1 + (pw * depth + 7) // 8) for _, _, _, _, pw, ph in shapes)
    raw = zlib.decompressobj().decompress(b"".join(idat), need)
    out = np.zeros((h, w), dtype=np.uint8)
    pos = 0
    for x0, y0, dx, dy, pw, ph in shapes:
        rows, pos = _pil_unfilter(raw, pos, ph, (pw * depth + 7) // 8)
        if depth < 8:
            # (most significant bits first)
            per = 8 // depth
            shifts = np.array([8 - depth * (k + 1) for k in range(per)], dtype=np.uint8)
            v = (rows[:, :, None] >> shifts) & ((1 << depth) - 1)
            rows = v.reshape((ph, -1))[:, :pw].astype(np.uint8)
        out[y0::dy, x0::dx] = rows
    return out


def decode(data, chunks):
    """The pixels of the PNG file `data` with the parsed `chunks`: a uint8
    array (h, w) for 1, L and P (P: the palette indices), (h, w, 2) for LA,
    (h, w, 3) RGB, (h, w, 4) RGBA, or uint16 (h, w) for I;16."""
    from matplotlib.image import imread
    # (a palette file too: the decoder checks it, and refuses a broken one as for the other modes)
    a = imread(io.BytesIO(data))
    mode = chunks["mode"]
    if mode == "P":
        return _pil_indices(data, chunks)
    w, h = chunks["size"]
    a = np.asarray(a, dtype=np.float64)
    depth = chunks["depth"]
    if mode == "I;16":
        return np.rint(a * 65535.0).astype(np.uint16).reshape((h, w))
    if depth in (2, 4) and chunks["ctype"] == 0:
        # (imread gives 2- and 4-bit gray as matplotlib does, v * 85 / 3 and
        # v * 17 / 15; Pillow's L is v * 85 and v * 17)
        n = 3.0 if depth == 2 else 15.0
        step = 85.0 if depth == 2 else 17.0
        v = np.rint(a * n / step) * step
    else:
        # (16-bit color: imread keeps the high bytes, as Pillow does)
        v = np.rint(a * 255.0)
    v = v.astype(np.uint8)
    if mode in ("1", "L"):
        if v.ndim == 3:
            v = v[:, :, 0]
        return np.ascontiguousarray(v).reshape((h, w))
    if mode == "LA":
        return np.ascontiguousarray(np.stack([v[:, :, 0], v[:, :, 3]], axis=2))
    if mode == "RGB":
        return np.ascontiguousarray(v[:, :, :3])
    return np.ascontiguousarray(v)


def _pil_chunk(cid, payload):
    return (struct.pack(">I", len(payload)) + cid + payload
            + struct.pack(">I", zlib.crc32(cid + payload) & 0xFFFFFFFF))


def encode(mode, a, palette=None, transparency=None, dpi=None, compress_level=-1, icc=None):
    """PNG bytes for an image of `mode` with pixels `a` (as Sagebrush's PIL
    keeps them); `palette` (bytes, RGB triples) for P; `transparency` as in
    Pillow's info; `dpi` an (x, y) pair; `compress_level` zlib's (-1 its
    default); `icc` an ICC profile (bytes) for an iCCP chunk."""
    h, w = a.shape[0], a.shape[1]
    out = [SIGNATURE]
    # (Pillow's palette size: the entries, 1 to 256; tRNS no longer)
    colors = max(min(len(palette or b"") // 3, 256), 1)
    if mode == "1":
        depth, ctype = 1, 0
    elif mode == "P":
        # (as Pillow: the fewest bits for the palette's entries)
        depth, ctype = (1 if colors <= 2 else 2 if colors <= 4 else 4 if colors <= 16 else 8), 3
    elif mode == "I;16":
        depth, ctype = 16, 0
    else:
        depth = 8
        ctype = {"L": 0, "P": 3, "RGB": 2, "LA": 4, "RGBA": 6}[mode]
    out.append(_pil_chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, depth, ctype, 0, 0, 0)))
    if icc:
        # (as Pillow's _save: the profile from the save option or info, any bytes-like object, a memoryview too)
        out.append(_pil_chunk(b"iCCP", b"ICC Profile\0\0" + zlib.compress(bytes(memoryview(icc)))))
    if mode == "P":
        out.append(_pil_chunk(b"PLTE", (palette or b"")[:colors * 3].ljust(colors * 3, b"\0")))
    if transparency is not None:
        if mode == "P":
            if isinstance(transparency, bytes):
                out.append(_pil_chunk(b"tRNS", transparency[:colors]))
            elif _pil_is_int(transparency):
                t = max(0, min(255, transparency))
                out.append(_pil_chunk(b"tRNS", (b"\xff" * t + b"\0")[:colors]))
            else:
                raise ValueError("transparency for P must be an integer or bytes")
        elif mode in ("1", "L", "I;16"):
            if _pil_is_int(transparency):
                out.append(_pil_chunk(b"tRNS", struct.pack(">H", max(0, min(65535, transparency)))))
            else:
                raise ValueError("transparency for %s must be an integer" % mode)
        elif mode == "RGB":
            if not isinstance(transparency, (list, tuple)):
                raise ValueError("transparency for RGB must be list or tuple")
            if len(transparency) != 3:
                raise ValueError("transparency for RGB must have length 3")
            out.append(_pil_chunk(b"tRNS", struct.pack(">HHH", *transparency)))
    if dpi:
        out.append(_pil_chunk(b"pHYs", struct.pack(">IIB", int(dpi[0] / 0.0254 + 0.5),
                                                   int(dpi[1] / 0.0254 + 0.5), 1)))
    if w == 0 or h == 0:
        raise ValueError("cannot write empty image")
    if not -1 <= compress_level <= 9:
        raise OSError("codec configuration error when writing image file")
    if depth < 8:
        # (as Pillow's packers: at 1 bit any nonzero value sets the bit, at 2 and 4 bits the low bits)
        bits = (a != 0).astype(np.uint8) if depth == 1 else (a & ((1 << depth) - 1)).astype(np.uint8)
        per = 8 // depth
        padded = (w + per - 1) // per * per
        if padded != w:
            bits = np.concatenate([bits, np.zeros((h, padded - w), dtype=np.uint8)], axis=1)
        bits = bits.reshape((h, padded // per, per)).astype(np.int64)
        weights = np.array([1 << (8 - depth * (k + 1)) for k in range(per)], dtype=np.int64)
        rows = (bits * weights).sum(axis=2).astype(np.uint8)
    elif mode == "I;16":
        hi = (a.astype(np.int64) >> 8).astype(np.uint8)
        lo = (a.astype(np.int64) & 255).astype(np.uint8)
        rows = np.stack([hi, lo], axis=2).reshape((h, w * 2))
    else:
        rows = a.reshape((h, -1))
    raw = np.concatenate([np.zeros((h, 1), dtype=np.uint8), rows], axis=1).tobytes()
    out.append(_pil_chunk(b"IDAT", zlib.compress(raw, compress_level)))
    out.append(_pil_chunk(b"IEND", b""))
    return b"".join(out)
