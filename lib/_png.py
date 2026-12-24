"""PNG files for matplotlib: savefig's PNG (the figure's SVG drawn by
Sagebrush's PNG module, src/runtime/raster.ts) and imread of PNG files.

The module is a WebAssembly module of its own, fetched and compiled the first
time a PNG is written or read; the limits it checks (16384 pixels on a side,
2**24 in all) apply to both."""

import os

# The most a PNG file read may be, in bytes (checked before it is read).
MAX_FILE_BYTES = 256 << 20
MAX_AXIS = 16384
MAX_PIXELS = 1 << 24

_SIGNATURE = b"\x89PNG\r\n\x1a\n"


def check_size(width_in, height_in, dpi):
    """(width, height, dpi) as floats, or ValueError: finite, positive, and
    within the pixel limits, checked before any arithmetic on them (an
    infinite or NaN dpi or size is this refusal, not an OverflowError)."""
    import math
    try:
        width_in, height_in, dpi = float(width_in), float(height_in), float(dpi)
    except (TypeError, ValueError, OverflowError):
        raise ValueError("a PNG needs a numeric size and dpi, not %r x %r at %r dpi" % (width_in, height_in, dpi)) from None
    if not all(math.isfinite(v) and v > 0 for v in (width_in, height_in, dpi)) or width_in * dpi > MAX_AXIS or height_in * dpi > MAX_AXIS:
        raise ValueError("a PNG of %r x %r inches at %r dpi: Sagebrush writes at most %d pixels on a side and %d in all"
                         % (width_in, height_in, dpi, MAX_AXIS, MAX_PIXELS))
    return width_in, height_in, dpi


# (a notebook's figure display, lib/_graphics.py _plan_of: a PNG with a glyph the font lacks can't be drawn
# faithfully, so it raises as before and the figure is shown as its SVG; a savefig of the user's warns, as
# matplotlib's does. Set while a figure's _sagebrush_png_ draws it)
_STRICT = [False]


def figure_png(svg, width_in, height_in, dpi, background, text, strict=None):
    """The figure's SVG (100 units per inch) as PNG bytes: int(width * dpi)
    by int(height * dpi) pixels, as matplotlib's Agg canvas, on `background`
    (a CSS color, or None for transparent), with the PNG text chunks in
    `text` [(key, value)]. A glyph the font lacks warns as matplotlib's does,
    or with `strict` (default: _STRICT) raises NotImplementedError."""
    import _sbraster
    width_in, height_in, dpi = check_size(width_in, height_in, dpi)
    w, h = int(width_in * dpi + 1e-8), int(height_in * dpi + 1e-8)  # (1e-8: matplotlib's, a size just under a whole pixel)
    if w < 1 or h < 1 or w > MAX_AXIS or h > MAX_AXIS or w * h > MAX_PIXELS:
        raise ValueError("a PNG of %d x %d pixels: Sagebrush writes at most %d on a side and %d in all"
                         % (w, h, MAX_AXIS, MAX_PIXELS))
    from _graphics import unshift_text
    png, missing = _sbraster.render(unshift_text(svg), dpi / 100.0, w, h, background, float(dpi), text)
    if missing and (_STRICT[0] if strict is None else strict):
        chars = ", ".join("%r (U+%04X)" % (c, ord(c)) for c in missing)
        raise NotImplementedError("savefig: PNG output in Sagebrush supports Latin-1, Greek and common math symbols, "
                                  "and this figure has %s; save it as SVG (a .svg file name) to keep them" % chars)
    if missing:
        import sys
        import warnings
        # (attributed to the first caller outside matplotlib and Sagebrush's
        # plotting modules, as matplotlib's warning is: plt.savefig's too)
        level = 2
        try:
            frame = sys._getframe(1)
            while frame.f_back is not None and _internal(frame.f_globals.get("__name__", "")):
                level, frame = level + 1, frame.f_back
        except (AttributeError, RuntimeError):
            # (where the runtime can't verify the stack, as on JavaScriptCore:
            # warnings.warn attributes it to <sys> there, as lib/warnings.py does)
            level = 2
        for c in missing:
            warnings.warn("Glyph %d (%s) missing from font(s) DejaVu Sans." % (ord(c), _glyph_name(c)), UserWarning, stacklevel=level)
    return png


def _internal(module):
    """Whether a frame of `module` is matplotlib's or Sagebrush's plotting code."""
    return module in ("_png", "_graphics") or module == "matplotlib" or module.startswith("matplotlib.")


# The CJK unified and compatibility ideographs (Unicode 16.0), whose names
# are algorithmic: "CJK UNIFIED IDEOGRAPH-" or "CJK COMPATIBILITY IDEOGRAPH-"
# and the code point.
_CJK_UNIFIED = ((0x3400, 0x4DBF), (0x4E00, 0x9FFF), (0x20000, 0x2A6DF), (0x2A700, 0x2B739), (0x2B740, 0x2B81D),
                (0x2B820, 0x2CEA1), (0x2CEB0, 0x2EBE0), (0x2EBF0, 0x2EE5D), (0x30000, 0x3134A), (0x31350, 0x323AF))
_CJK_COMPATIBILITY = ((0xF900, 0xFA6D), (0xFA70, 0xFAD9), (0x2F800, 0x2FA1D))


def _glyph_name(c):
    """How matplotlib's missing-glyph warning names a character
    (c.encode("ascii", "namereplace")): \\N{...} for a CJK ideograph (whose name is
    algorithmic), else the \\x, \\u or \\U escape (Sagebrush has no table of
    the other characters' names)."""
    o = ord(c)
    for kind, ranges in (("UNIFIED", _CJK_UNIFIED), ("COMPATIBILITY", _CJK_COMPATIBILITY)):
        if any(lo <= o <= hi for lo, hi in ranges):
            return "\\N{CJK %s IDEOGRAPH-%04X}" % (kind, o)
    return "\\x%02x" % o if o < 0x100 else "\\u%04x" % o if o < 0x10000 else "\\U%08x" % o


def _url_scheme(s):
    """urllib.parse.urlparse(s).scheme"""
    i = s.find(":")
    if i > 0 and s[0].isascii() and s[0].isalpha():
        ok = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789+-."
        if all(c in ok for c in s[:i]):
            return s[:i].lower()
    return ""


def _suffix(name):
    """pathlib.Path(name).suffix.lower()[1:]"""
    return os.path.splitext(os.path.basename(name))[1].lower()[1:]


def read(fname, format=None):
    """matplotlib's imread for a PNG file (a file name, path or binary file
    object): float32 values in [0, 1], (h, w) for grayscale, (h, w, 3) for
    RGB and (h, w, 4) for RGBA, a palette or grayscale with alpha.  Like
    matplotlib, it goes by the file's contents, the format (from `format`,
    else the name) only deciding the error for a file that is not a PNG."""
    import numpy as np
    import _sbraster
    if format is None:
        if isinstance(fname, str):
            ext = "png" if len(_url_scheme(fname)) > 1 else _suffix(fname)
        elif hasattr(fname, "geturl"):
            ext = "png"
        elif hasattr(fname, "name"):
            ext = _suffix(str(fname.name))
        else:
            ext = "png"
    else:
        ext = format
    if isinstance(fname, str) and len(_url_scheme(fname)) > 1:
        raise ValueError("Please open the URL for reading and pass the result to Pillow, e.g. with "
                         "``np.array(PIL.Image.open(urllib.request.urlopen(url)))``.")
    if hasattr(fname, "read"):
        data = fname.read(MAX_FILE_BYTES + 1)
        if not isinstance(data, (bytes, bytearray)):
            raise TypeError("imread: the file must be opened in binary mode")
    else:
        name = os.fspath(fname)
        if os.path.getsize(name) > MAX_FILE_BYTES:
            raise ValueError("imread: %s is larger than the %d bytes Sagebrush reads" % (name, MAX_FILE_BYTES))
        with open(name, "rb") as f:
            data = f.read(MAX_FILE_BYTES + 1)
    if len(data) > MAX_FILE_BYTES:
        raise ValueError("imread: the file is larger than the %d bytes Sagebrush reads" % MAX_FILE_BYTES)
    if bytes(data[:8]) != _SIGNATURE:
        if ext == "png":
            raise SyntaxError("not a PNG file")
        raise NotImplementedError("imread: Sagebrush reads PNG files only, and this file is not one%s"
                                  % (" (.%s)" % ext if ext else ""))
    try:
        w, h, ch, raw = _sbraster.decode(bytes(data))
    except ValueError as e:
        # (Pillow's errors, which matplotlib passes on: SyntaxError for a file
        # broken before its image data, OSError for one whose image data
        # cannot be read; a limit is a ValueError)
        if str(e).startswith("a broken PNG file"):
            raise SyntaxError("imread: " + str(e)) from None
        if str(e).startswith("a PNG file that cannot be read"):
            raise OSError("imread: " + str(e)) from None
        raise ValueError("imread: " + str(e)) from None
    a = np.frombuffer(raw, dtype=np.float32)
    return a.reshape((h, w) if ch == 1 else (h, w, ch)).copy()
