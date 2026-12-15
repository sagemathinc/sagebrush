"""PIL.ImageFont in Sagebrush: Pillow 12.3.0's bitmap fonts, for ImageDraw's text.

``load_default_imagefont()`` is Pillow's bitmap default font (courB08), and its glyphs, sizes and
masks are Pillow's (the glyph table and its cuts are ported from _imaging.c's font object).
``load_default()`` gives that font too: Pillow 12.3.0 with FreeType gives a TrueType font there
(Aileron Regular at size 10), which Sagebrush can't rasterize, so text drawn with the default font
is courB08's (the package's known.json). TrueType and other font files are not in Sagebrush yet.

Ported from Pillow 12.3.0 (HPND / MIT-CMU licence): see PIL._pil_license and NOTICE.md.
"""

import enum
import io

import numpy as np

from .Image import _pil_absent

MAX_STRING_LENGTH = 1_000_000


class Layout(enum.IntEnum):
    BASIC = 0
    RAQM = 1


def _string_length_check(text):
    if MAX_STRING_LENGTH is not None and len(text) > MAX_STRING_LENGTH:
        raise ValueError("too many characters in string")


def _pil_s16(data, o):
    v = (data[o] << 8) | data[o + 1]
    return v - 65536 if v >= 32768 else v


def _pil_text_bytes(text):
    # (_font_text_asBytes: a str as Latin-1, then as a C string, which ends at a NUL)
    if isinstance(text, str):
        b = text.encode("latin-1")
    elif isinstance(text, bytes):
        b = text
    else:
        # (another object, a bytearray too, is read as no text)
        b = b""
    i = b.find(b"\0")
    return b if i < 0 else b[:i]


class ImageFont:
    """A bitmap font (Pillow's ImageFont.ImageFont): glyphs cut from one mode 1 or L image."""

    def _pil_load_data(self, file, image):
        if image.mode not in ("1", "L"):
            image.close()
            raise TypeError("invalid font image mode")
        if file.read(8) != b"PILfont\n":
            image.close()
            raise SyntaxError("Not a PILfont file")
        file.readline()
        self.info = []
        while True:
            s = file.readline()
            if not s or s == b"DATA\n":
                break
            self.info.append(s)
        data = file.read(256 * 20)
        self._load(image, data)

    def _load(self, image, data):
        image.load()
        if len(data) != 256 * 20:
            raise ValueError("descriptor table has wrong size")
        bitmap = image._pil_pixels()
        bh, bw = bitmap.shape[:2]
        glyphs = []
        y0 = y1 = 0
        for i in range(256):
            o = i * 20
            dx, dy, dx0, dy0, dx1, dy1, sx0, sy0, sx1, sy1 = (_pil_s16(data, o + 2 * k) for k in range(10))
            # (no glyph beyond the bitmap)
            if sx0 < 0:
                dx0 -= sx0
                sx0 = 0
            if sy0 < 0:
                dy0 -= sy0
                sy0 = 0
            if sx1 > bw:
                dx1 -= sx1 - bw
                sx1 = bw
            if sy1 > bh:
                dy1 -= sy1 - bh
                sy1 = bh
            if dy0 < y0:
                y0 = dy0
            if dy1 > y1:
                y1 = dy1
            glyphs.append((dx, dy, dx0, dy0, dx1, dy1, sx0, sy0, sx1, sy1))
        self._pil_bitmap = bitmap
        self._pil_glyphs = glyphs
        self._pil_baseline = -y0
        self._pil_ysize = y1 - y0

    def _pil_width(self, b):
        xsize = 0
        for c in b:
            xsize += self._pil_glyphs[c][0]
        return xsize if xsize > 0 else 0

    def _pil_mask(self, text):
        # (_font_getmask: the glyphs pasted into a blank mask, each at its box, clipped)
        _string_length_check(text)
        b = _pil_text_bytes(text)
        xsize, ysize = self._pil_width(b), self._pil_ysize
        out = np.zeros((ysize, xsize), dtype=np.uint8)
        bm = self._pil_bitmap
        x, base = 0, self._pil_baseline
        for c in b:
            dx, dy, dx0, dy0, dx1, dy1, sx0, sy0, sx1, sy1 = self._pil_glyphs[c]
            crop = _pil_crop(bm, sx0, sy0, sx1, sy1)
            _pil_paste(out, crop, dx0 + x, dy0 + base, dx1 + x, dy1 + base)
            x += dx
            base += dy
        return out

    def getmask(self, text, mode="", *args, **kwargs):
        raise _pil_absent("ImageFont.ImageFont.getmask (Pillow's internal image core)",
                          "; ImageDraw.Draw(im).text draws with the font")

    def getbbox(self, text, *args, **kwargs):
        """(left, top, right, bottom) of the text: (0, 0, width, height)."""
        _string_length_check(text)
        return 0, 0, self._pil_width(_pil_text_bytes(text)), self._pil_ysize

    def getlength(self, text, *args, **kwargs):
        """The width of the text, in pixels."""
        _string_length_check(text)
        return self._pil_width(_pil_text_bytes(text))


def _pil_crop(bm, x0, y0, x1, y1):
    # (ImagingCrop: outside the bitmap is 0)
    w, h = max(0, x1 - x0), max(0, y1 - y0)
    out = np.zeros((h, w), dtype=np.uint8)
    bh, bw = bm.shape[:2]
    lx, ty, rx, by = max(x0, 0), max(y0, 0), min(x1, bw), min(y1, bh)
    if lx < rx and ty < by:
        out[ty - y0:by - y0, lx - x0:rx - x0] = bm[ty:by, lx:rx]
    return out


def _pil_paste(out, src, dx0, dy0, dx1, dy1):
    # (ImagingPaste without a mask: src copied into the box, clipped to out; a box of another size is
    # Pillow's mismatch, which leaves nothing drawn)
    sh, sw = src.shape
    if dx1 - dx0 != sw or dy1 - dy0 != sh:
        raise ValueError("images do not match")
    oh, ow = out.shape
    sx0 = sy0 = 0
    if dx0 < 0:
        sx0, dx0 = -dx0, 0
    if dy0 < 0:
        sy0, dy0 = -dy0, 0
    xsize = min(sw - sx0, ow - dx0)
    ysize = min(sh - sy0, oh - dy0)
    if xsize > 0 and ysize > 0:
        out[dy0:dy0 + ysize, dx0:dx0 + xsize] = src[sy0:sy0 + ysize, sx0:sx0 + xsize]


_pil_default = None


def load_default_imagefont():
    """Pillow's bitmap default font, courB08: a new font object each time, as Pillow's (the glyph data,
    which nothing changes, is read once)."""
    global _pil_default
    if _pil_default is None:
        from . import Image, _pil_font
        f = ImageFont()
        f._pil_load_data(io.BytesIO(_pil_font.PILFONT), Image.open(io.BytesIO(_pil_font.PNG)))
        _pil_default = (list(f.info), f._pil_bitmap, f._pil_glyphs, f._pil_baseline, f._pil_ysize)
    info, bitmap, glyphs, baseline, ysize = _pil_default
    f = ImageFont()
    f.info = list(info)
    f._pil_bitmap, f._pil_glyphs, f._pil_baseline, f._pil_ysize = bitmap, glyphs, baseline, ysize
    return f


def load_default(size=None):
    """The default font. Pillow 12.3.0 with FreeType gives Aileron Regular (a TrueType font) here;
    Sagebrush gives the bitmap default font, courB08 (load_default_imagefont), and refuses a size."""
    if size is not None:
        raise _pil_absent("ImageFont.load_default(size) (a TrueType font)",
                          " (Sagebrush's PIL has the bitmap default font, ImageFont.load_default())")
    return load_default_imagefont()


def truetype(font=None, size=10, index=0, encoding="", layout_engine=None):
    raise _pil_absent("ImageFont.truetype (TrueType and OpenType fonts)",
                      " (Sagebrush's PIL has the bitmap default font, ImageFont.load_default())")


def load(filename):
    raise _pil_absent("ImageFont.load (PIL font files)",
                      " (Sagebrush's PIL has the bitmap default font, ImageFont.load_default())")


def load_path(filename):
    raise _pil_absent("ImageFont.load_path (PIL font files)",
                      " (Sagebrush's PIL has the bitmap default font, ImageFont.load_default())")


def __getattr__(name):
    if name in ("FreeTypeFont", "TransposedFont", "BaseImageFont", "Axis"):
        raise _pil_absent("ImageFont.%s" % name)
    raise AttributeError("module 'PIL.ImageFont' has no attribute %r" % name)
