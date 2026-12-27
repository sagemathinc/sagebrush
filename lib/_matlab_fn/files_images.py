"""Images: imread, imwrite and imfinfo for PNG, BMP, GIF, PBM/PGM/PPM and TIFF files, and im2double, im2gray, imtile and
imresize (lib/_matlab_fn/__init__.py: a file for each area, loaded at its first call; the file formats: _image_files.py).

The rules are those of MathWorks' reference page of each function.  What a page leaves open is refused in words, or is
named in catalog/matlab/images.json."""

import os

import numpy as np

import _matlab as _m
from _matlab import _box, _canon, _contig, _err, _istext, _text, Cell, Char, NOVAL, Sparse, Str, StrArr, Struct
from _matlab_fn import bi, bs


def _files():
    from _matlab_fn import _image_files
    return _image_files


def _refuse(what):
    return _err("%s is not supported in Sagebrush." % what)


def _value(a):
    """an array in rows, columns, ... as a MATLAB value"""
    return _box(_canon(_contig(np.array(a).T)))


def _image(v, name):
    """a MATLAB image as an array in rows, columns, ..., and its class"""
    if _istext(v) or not _m._isnumlike(v) or type(v) is Sparse:
        raise _err("%s: the image must be a full numeric or logical array, not %s."
                   % (name, "sparse" if type(v) is Sparse else _m.class_(v)))
    a = _m._arr(v)
    if a.dtype.kind == "c":
        raise _err("%s: the image must be real." % name)
    return a.T, _m.class_(v)


def _options(args, name, known):
    """Name, Value pairs as {name in lower case: value}; known: the names there are"""
    if len(args) % 2:
        raise _err("%s: each option needs a name and a value." % name)
    out = {}
    for k, v in zip(args[::2], args[1::2]):
        if not _istext(k):
            raise _err("%s: an option's name must be text." % name)
        t = _text(k)
        if t.lower() not in known:
            raise _refuse("%s: the option '%s'" % (name, t))
        out[t.lower()] = v
    return out


def _word(v, name, option, words):
    """one of the words, whatever its case"""
    t = _text(v).lower() if _istext(v) else None
    if t not in words:
        raise _refuse("%s: this value of '%s'" % (name, option))
    return t


def _flag(v, name, option):
    a = _m._arr(v) if _m._isnumlike(v) else None
    if a is None or a.size != 1 or a.reshape(-1)[0] not in (0, 1):
        raise _err("%s: '%s' must be true or false." % (name, option))
    return bool(a.reshape(-1)[0])


def _numbers(v, name, what):
    if _istext(v) or not _m._isnumlike(v) or type(v) is Sparse or _m._arr(v).dtype.kind == "c":
        raise _err("%s: %s must be numeric." % (name, what))
    return [float(x) for x in _m._farr(v).reshape(-1)]


def _whole(v, name, what, low, high=float("inf")):
    out = _numbers(v, name, what)
    if not out or any(not (low <= x <= high) or x != x // 1 for x in out):
        raise _err("%s: %s must be whole numbers from %d%s." % (name, what, low, "" if high == float("inf") else " to %d" % high))
    return [int(x) for x in out]


def _to_int(x, full):
    """round(full*x), a half away from zero, saturated to 0..full (NaN: 0): MATLAB's conversion to uint8 or uint16"""
    return _rounded(x.astype(np.float64) * full, full)


def _rounded(v, full):
    v = np.where(np.isnan(v), 0.0, np.minimum(np.maximum(v, 0.0), float(full)))
    r = np.floor(v)
    r = r + (v - r >= 0.5)
    return r.astype(np.uint8 if full == 255 else np.uint16)


# ------------------------------------------------------------------ classes


@bi("im2double", sparse=True)
def im2double_(nargout, x, kind=None):
    """im2double(I): uint8, uint16 and int16 images rescaled to doubles in [0, 1]; im2double(X, "indexed"): the indices plus 1"""
    a, cls = _image(x, "im2double")
    if kind is not None:
        if not _istext(kind) or _text(kind).lower() != "indexed":
            raise _err('im2double: the second input can only be "indexed".')
        if cls in ("uint8", "uint16"):
            return _value(a.astype(np.float64) + 1.0)
        if cls == "double":
            return _m.cp(x)
        raise _refuse("im2double: an indexed image of class %s" % cls)
    if cls in ("double", "single", "logical"):
        return _value(a.astype(np.float64))
    if cls not in ("uint8", "uint16", "int16"):
        raise _err("im2double: the image must be double, single, logical, uint8, uint16 or int16, not %s." % cls)
    return _value(_as_double(a, cls))


def _as_double(a, cls):
    v = a.astype(np.float64)
    return v / 255.0 if cls == "uint8" else v / 65535.0 if cls == "uint16" else (v + 32768.0) / 65535.0 if cls == "int16" else v


_GRAY = (0.298936021293775, 0.587043074451121, 0.114020904255103)


@bs("im2gray", sparse=True)
def im2gray_(x):
    """the luminance of an m-by-n-by-3 image; an m-by-n image as it is"""
    a, cls = _image(x, "im2gray")
    if cls not in ("double", "single", "uint8", "uint16"):
        raise _err("im2gray: the image must be double, single, uint8 or uint16, not %s." % cls)
    if a.ndim == 2:
        return _m.cp(x)
    if a.ndim != 3 or a.shape[2] != 3:
        raise _err("im2gray: the image must be m-by-n or m-by-n-by-3.")
    r, g, b = [a[:, :, k].astype(np.float64) for k in range(3)]
    y = _GRAY[0] * r + _GRAY[1] * g + _GRAY[2] * b
    if cls == "double":
        return _value(y)
    if cls == "single":
        return _value(y.astype(np.float32))
    return _value(_rounded(y, 255 if cls == "uint8" else 65535))


# ------------------------------------------------------------------ files


def _path(v, name, fmt=None):
    """the file's path, for reading"""
    if not _istext(v):
        raise _err("%s: the file name must be text." % name)
    p = _text(v)
    if "://" in p:
        raise _refuse("%s: an address on the network" % name)
    for q in (p,) if fmt is None else (p, p + "." + fmt):
        if os.path.isfile(q):
            return q
    raise _err("%s: there is no file '%s'." % (name, p))


def _load(p, name, head=False, want=None):
    """the pictures in the file at p, and its format"""
    f = _files()
    with open(p, "rb") as fh:
        b = fh.read()
    kind = f.kind_of(b)
    if kind is None or kind not in f.READERS:
        raise _err("%s: %s is not supported in Sagebrush: only PNG, BMP, GIF, PBM, PGM, PPM and TIFF files are read."
                   % (name, "a JPEG file" if kind == "jpg" else "a file of this format"))
    if want is not None and kind in ("gif", "tif"):
        return f.READERS[kind](b, head, want), kind
    return f.READERS[kind](b, head), kind


def _turn(a, how):
    """the picture as the Exif orientation says to show it (the transformations that imfinfo's page lists)"""
    if how in (2, 4, 5, 7):
        a = a[:, ::-1]
    if how in (3, 4):
        a = a[::-1, ::-1]
    elif how in (5, 8):
        a = np.swapaxes(a, 0, 1)[::-1]
    elif how in (6, 7):
        a = np.swapaxes(a, 0, 1)[:, ::-1]
    return a


def _region(v, size):
    """PixelRegion's {rows, cols} as two slices"""
    if type(v) is not Cell or len(v.a) != 2:
        raise _err("imread: 'PixelRegion' must be {rows, cols}.")
    out = []
    for x, n in zip(v.a, size):
        x = _whole(x, "imread", "the ends and the step of 'PixelRegion'", 1)
        if len(x) not in (2, 3) or x[0] > x[-1] or x[-1] > n:
            raise _err("imread: 'PixelRegion' must hold [start stop] or [start step stop] inside the image.")
        out.append(slice(x[0] - 1, x[-1], x[1] if len(x) == 3 else 1))
    return out


@bi("imread")
def imread_(nargout, filename, *args):
    """[A, map, transparency] = imread(filename, fmt, idx, Name, Value, ...)"""
    args = list(args)
    names = {"frames", "index", "pixelregion", "autoorient", "backgroundcolor"}
    fmt = idx = None
    if args and _istext(args[0]) and _text(args[0]).lower() not in names | {"info"}:
        fmt = _text(args.pop(0)).lstrip(".")
    if args and not _istext(args[0]):
        idx = args.pop(0)
    opts = _options(args, "imread", names)
    p = _path(filename, "imread", fmt)
    for k in ("frames", "index"):
        if k in opts:
            if idx is not None:
                raise _err("imread: the image's number is given twice.")
            idx = opts[k]
    everything = _istext(idx) and _text(idx).lower() == "all"
    want = [0]
    if idx is not None and not everything:
        want = [k - 1 for k in _whole(idx, "imread", "the numbers of the images", 1)]
    pics, kind = _load(p, "imread", want=None if everything else set(want))
    for k, on in (("backgroundcolor", ("png",)), ("frames", ("gif",)), ("index", ("tif",)), ("pixelregion", ("tif",))):
        if k in opts and kind not in on:
            raise _err("imread: the option '%s' is for %s files." % (k, "TIFF" if on[0] == "tif" else on[0].upper()))
    if idx is not None and kind in ("png", "bmp"):
        raise _err("imread: a %s file has one image, and no number for it." % kind.upper())
    if everything:
        want = list(range(len(pics)))
    if max(want) >= len(pics):
        raise _err("imread: the file has %d image%s." % (len(pics), "" if len(pics) == 1 else "s"))
    if len(want) > 1 and kind != "gif":
        raise _err("imread: several images at once are read from GIF files only.")
    pic = pics[want[0]]
    a = pic["a"]
    if len(want) > 1:
        if any(pics[k]["a"].dtype != a.dtype for k in want):
            raise _refuse("imread: frames with color tables of different sizes at once")
        if nargout > 1 and any(pics[k]["map"].tobytes() != pic["map"].tobytes() for k in want):
            raise _refuse("imread: one map for frames with different color tables")
        full = np.zeros(a.shape + (1, len(want)), dtype=a.dtype)
        for i, k in enumerate(want):
            full[:, :, 0, i] = pics[k]["a"]
        a = full
    if "pixelregion" in opts:
        rows, cols = _region(opts["pixelregion"], a.shape)
        a = a[rows, cols]
    if "autoorient" in opts and _flag(opts["autoorient"], "imread", "AutoOrient"):
        a = _turn(a, pic.get("orientation", 1))
    back, alpha = opts.get("backgroundcolor"), pic["alpha"]
    none = back is not None and _istext(back) and _text(back).lower() == "none"
    if alpha is not None and not none and (back is not None or nargout < 3):
        a, alpha = _over(a, alpha, back, pic), None
    out = [_value(a)]
    if nargout > 1:
        out.append(_m._empty_double() if pic["map"] is None else _value(pic["map"].astype(np.float64) / pic["full"]))
    if nargout > 2:
        out.append(_m._empty_double() if alpha is None else _value(alpha))
    return out if nargout > 1 else out[0]


def _over(a, alpha, back, pic):
    """the picture on its background: alpha*a + (1 - alpha)*background, to the nearest integer (PNG 13.16, without gamma)"""
    full, ch = 65535 if a.dtype == np.uint16 else 255, 3 if a.ndim == 3 else 1
    if back is not None:
        c = _numbers(back, "imread", "'BackgroundColor'")
        if len(c) != ch or not all(0 <= x <= 1 for x in c):
            raise _err("imread: 'BackgroundColor' must be %s in [0, 1] for this image." % ("three numbers" if ch == 3 else "a number"))
        c = [int(x) for x in _to_int(np.array(c), full)]
    else:
        c = pic["background"] or [0] * ch
    w, out = alpha.astype(np.float64), np.zeros(a.shape, dtype=a.dtype)
    for k in range(ch):
        v = a[:, :, k] if ch == 3 else a
        # (exact: the products are below 2^33, and full is odd, so there is no half)
        t = np.floor((w * v.astype(np.float64) + (full - w) * float(c[k])) / full + 0.5).astype(a.dtype)
        if ch == 3:
            out[:, :, k] = t
        else:
            out = t
    return out


_MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")


@bs("imfinfo")
def imfinfo_(filename, fmt=None):
    """a structure of facts about the image file, one element for each image"""
    import time
    p = _path(filename, "imfinfo", None if fmt is None else _text(fmt).lstrip("."))
    pics, kind = _load(p, "imfinfo", head=True)
    t = time.localtime(os.stat(p).st_mtime)
    out = []
    for pic in pics:
        if pic.get("has_alpha"):
            raise _refuse("imfinfo: a PNG file with an alpha channel")
        w, h = pic["width"], pic["height"]
        d = {"Filename": Char(p if os.path.dirname(p) in ("", os.getcwd()) and os.path.basename(p) == p else os.path.abspath(p)),
             "FileModDate": Char("%02d-%s-%04d %02d:%02d:%02d" % (t.tm_mday, _MONTHS[t.tm_mon - 1], t.tm_year, t.tm_hour, t.tm_min, t.tm_sec)),
             "FileSize": float(os.stat(p).st_size), "Format": Char(kind)}
        if kind == "png":
            d["FormatVersion"] = _m._empty_double()
        turned = pic.get("orientation", 1) >= 5
        d.update({"Width": float(w), "Height": float(h), "BitDepth": float(pic["bits"]), "ColorType": Char(pic["color"]),
                  "AutoOrientedWidth": float(abs(h) if turned else w), "AutoOrientedHeight": float(w if turned else h)})
        if kind == "gif":
            d["DelayTime"] = float(pic["delay"])
        if kind == "tif":
            d["Orientation"] = float(pic["orientation"])
        out.append(d)
    return Struct(out, (len(out), 1), list(out[0].keys()))


_EXT = {"png": "png", "bmp": "bmp", "gif": "gif", "tif": "tif", "tiff": "tif", "pbm": "pbm", "pgm": "pgm", "ppm": "ppm", "pnm": "pnm"}
_WRITE = {
    "png": {"bitdepth", "alpha", "xresolution", "yresolution", "resolutionunit", "interlacetype"},
    "bmp": set(),
    "gif": {"writemode", "delaytime", "loopcount", "disposalmethod", "transparentcolor", "comment"},
    "tif": {"writemode", "compression", "description", "resolution", "rowsperstrip", "colorspace"},
    "pnm": {"encoding", "maxvalue"},
}
_PNG_TEXT = {"author": "Author", "description": "Description", "copyright": "Copyright", "creationtime": "Creation Time",
             "software": "Software", "disclaimer": "Disclaimer", "warning": "Warning", "source": "Source", "comment": "Comment"}
_WRITE["png"] |= set(_PNG_TEXT)


@bi("imwrite", sparse=True)
def imwrite_(nargout, *args):
    """imwrite(A, filename), imwrite(A, map, filename), with fmt and Name, Value pairs after them"""
    if nargout > 0:
        raise _err("Too many output arguments.", "MATLAB:TooManyOutputs")
    if len(args) < 2:
        raise _err("Not enough input arguments.", "MATLAB:minrhs")
    a, cls = _image(args[0], "imwrite")
    if cls not in ("double", "single", "logical", "uint8", "uint16"):
        raise _err("imwrite: the image must be double, single, logical, uint8 or uint16, not %s." % cls)
    rest, cmap = list(args[1:]), None
    if not _istext(rest[0]):
        cmap = _colormap(rest.pop(0), "imwrite")
    if not rest or not _istext(rest[0]):
        raise _err("imwrite: the file name must be text.")
    path = _text(rest.pop(0))
    if "://" in path:
        raise _refuse("imwrite: an address on the network")
    if len(rest) % 2:
        fmt = _text(rest.pop(0)) if _istext(rest[0]) else ""
        ext = fmt.lower().lstrip(".")
    else:
        ext = os.path.splitext(path)[1][1:].lower()
        if not ext:
            raise _err("imwrite: the file name has no extension, and no format is given.")
    if ext not in _EXT:
        raise _err("imwrite: the format '%s' is not supported in Sagebrush: only PNG, BMP, GIF, PBM, PGM, PPM and TIFF files are written." % ext)
    kind = _EXT[ext]
    opts = _options(rest, "imwrite", _WRITE["pnm" if kind in ("pbm", "pgm", "ppm") else kind])
    if a.size == 0:
        raise _err("imwrite: the image is empty.")
    if cls == "single" and kind in ("gif", "tif"):
        raise _err("imwrite: a single image must be converted to double for a %s file." % ("GIF" if kind == "gif" else "TIFF"))
    if not (a.ndim == 2 or a.ndim == 3 and a.shape[2] == 3 and cmap is None or kind == "gif" and a.ndim == 4 and a.shape[2] == 1
            or kind == "tif" and a.ndim == 3 and a.shape[2] == 4 and cmap is None):
        raise _err("imwrite: %s" % ("an indexed image must be m-by-n." if cmap is not None else "the image must be m-by-n or m-by-n-by-3."))
    data = {"png": _png, "bmp": _bmp, "gif": _gif, "tif": _tif}.get(kind, _pnm)(a, cls, cmap, opts, path, kind)
    try:
        with open(path, "wb") as fh:
            fh.write(data)
    except OSError:
        raise _err("imwrite: the file '%s' can't be written." % path)
    return NOVAL


def _colormap(v, name):
    m = _image(v, name)[0]
    if m.ndim != 2 or m.shape[1] != 3 or m.shape[0] == 0 or _m.class_(v) != "double" or not bool(np.all((m >= 0) & (m <= 1))):
        raise _err("%s: the map must be a c-by-3 double matrix of numbers in [0, 1]." % name)
    return m


def _indices(a, cls, cmap):
    """an indexed image's numbers from 0, as uint8"""
    if cls == "uint16":
        raise _refuse("imwrite: an indexed image of class uint16")
    if cmap.shape[0] > 256:
        raise _err("imwrite: the map has more than 256 colors.")
    whole = cls in ("logical", "uint8")
    if float(np.nanmax(a.astype(np.float64))) > cmap.shape[0] - whole:
        raise _err("imwrite: the image has an index beyond its map's %d colors." % cmap.shape[0])
    # (uint8(X - 1))
    return a.astype(np.uint8) if whole else _rounded(a.astype(np.float64) - 1.0, 255)


def _plain(a, cls):
    """a grayscale or truecolor image as it is written: bool, uint8 or uint16"""
    return _to_int(a, 255) if cls in ("double", "single") else a


def _png(a, cls, cmap, opts, path, kind):
    f = _files()
    depth = _whole(opts["bitdepth"], "imwrite", "'BitDepth'", 1, 16)[0] if "bitdepth" in opts else None
    if "interlacetype" in opts:
        _word(opts["interlacetype"], "imwrite", "InterlaceType", ("none",))
    alpha = opts.get("alpha")
    if alpha is not None and _m._numel(alpha) == 0:
        alpha = None
    if cmap is not None:
        if alpha is not None:
            raise _err("imwrite: 'Alpha' is for grayscale and truecolor images.")
        depth = 8 if depth is None else depth
        if depth not in (1, 2, 4, 8):
            raise _err("imwrite: 'BitDepth' of an indexed image must be 1, 2, 4 or 8.")
        s = _indices(a, cls, cmap)
        if cmap.shape[0] > 1 << depth:
            raise _err("imwrite: a map of %d colors needs a larger 'BitDepth'." % cmap.shape[0])
        cmap = _to_int(cmap, 255)
    else:
        usual = {"logical": 1, "uint16": 16}.get(cls, 8)
        depth = usual if depth is None else depth
        if depth != usual and not (cls in ("double", "single") and depth == 16):
            raise _refuse("imwrite: a 'BitDepth' of %d for %s image of class %s" % (depth, "a truecolor" if a.ndim == 3 else "a grayscale", cls))
        if a.ndim == 3 and depth == 1:
            raise _refuse("imwrite: a truecolor image of class logical")
        s = _to_int(a, 65535) if depth == 16 and cls != "uint16" else _plain(a, cls)
        if alpha is not None:
            v, c = _image(alpha, "imwrite")
            if v.shape != a.shape[:2]:
                raise _err("imwrite: 'Alpha' must have the image's rows and columns.")
            if depth == 1 or c not in ("double", "single", "uint8", "uint16") or c == "uint8" and depth != 8 or c == "uint16" and depth != 16:
                raise _refuse("imwrite: 'Alpha' of class %s with an image of %d bits" % (c, depth))
            if c in ("double", "single") and not bool(np.all((v >= 0) & (v <= 1))):
                raise _err("imwrite: 'Alpha' must be in [0, 1].")
            alpha = _to_int(v, 65535 if depth == 16 else 255) if c in ("double", "single") else v
    chunks = []
    unit = _word(opts["resolutionunit"], "imwrite", "ResolutionUnit", ("unknown", "meter")) if "resolutionunit" in opts else "unknown"
    x, y = opts.get("xresolution"), opts.get("yresolution")
    if x is not None or y is not None:
        import struct
        x, y = [_whole(v, "imwrite", "the resolution", 1, 4294967295)[0] for v in (x if x is not None else y, y if y is not None else x)]
        chunks.append((b"pHYs", struct.pack(">IIB", x, y, 1 if unit == "meter" else 0)))
    elif "resolutionunit" in opts:
        raise _err("imwrite: 'ResolutionUnit' needs 'XResolution' or 'YResolution'.")
    for k, v in opts.items():
        if k in _PNG_TEXT:
            chunks.append((b"tEXt", _PNG_TEXT[k].encode() + b"\0" + _latin(v, k)))
    return f.write_png(s, cmap, depth, alpha, chunks)


def _latin(v, what):
    if not _istext(v):
        raise _refuse("imwrite: '%s' that isn't a character vector or a string" % what)
    t = _text(v)
    if any(ord(c) > 255 or ord(c) < 32 and c != "\n" for c in t):
        raise _refuse("imwrite: '%s' with characters outside Latin-1" % what)
    return t.encode("latin-1")


def _gray_map(n):
    return np.array([[i, i, i] for i in (range(256) if n == 256 else (0, 255))], dtype=np.uint8)


def _bmp(a, cls, cmap, opts, path, kind):
    f = _files()
    if cls == "uint16":
        raise _err("imwrite: a BMP file holds no 16-bit values.")
    if cmap is not None:
        x = _indices(a, cls, cmap)
        one = cls == "logical"
        return f.write_bmp(x, _to_int(cmap, 255)[:2 if one else 256], 1 if one else 8)
    if a.ndim == 3:
        if cls == "logical":
            raise _refuse("imwrite: a truecolor image of class logical")
        return f.write_bmp(_plain(a, cls), None, 24)
    return f.write_bmp(_plain(a, cls), _gray_map(2 if cls == "logical" else 256), 1 if cls == "logical" else 8)


def _pnm(a, cls, cmap, opts, path, kind):
    if cmap is not None:
        raise _refuse("imwrite: an indexed image in a PBM, PGM or PPM file")
    has = "pbm" if cls == "logical" and a.ndim == 2 else "ppm" if a.ndim == 3 else "pgm"
    if cls == "logical" and has != "pbm" or kind not in ("pnm", has):
        raise _refuse("imwrite: a %s image of class %s in a %s file" % ("truecolor" if a.ndim == 3 else "grayscale", cls, kind.upper()))
    if "maxvalue" in opts and (has == "pbm" or _numbers(opts["maxvalue"], "imwrite", "'MaxValue'") != [65535.0 if cls == "uint16" else 255.0]):
        raise _refuse("imwrite: 'MaxValue' other than the image class's own")
    enc = _word(opts["encoding"], "imwrite", "Encoding", ("rawbits", "ascii")) if "encoding" in opts else "rawbits"
    return _files().write_pnm(_plain(a, cls), enc == "ascii")


def _old(path, kind):
    """the bytes and the pictures of the file that an image is appended to"""
    p = _path(Char(path), "imwrite")
    pics, has = _load(p, "imwrite", head=True)
    if has != kind:
        raise _err("imwrite: '%s' isn't a %s file." % (path, "GIF" if kind == "gif" else "TIFF"))
    with open(p, "rb") as fh:
        return fh.read(), pics


def _gif(a, cls, cmap, opts, path, kind):
    if a.ndim == 3:
        raise _err("imwrite: a GIF file holds grayscale and indexed images, no truecolor ones.")
    if cls == "uint16":
        raise _err("imwrite: a GIF file holds no 16-bit values.")
    if cmap is None and cls == "logical":
        raise _refuse("imwrite: a logical image without a map in a GIF file")
    x = _plain(a, cls) if cmap is None else _indices(a, cls, cmap)
    table = _gray_map(256) if cmap is None else _to_int(cmap, 255)
    frames = [x] if a.ndim == 2 else [x[:, :, 0, k] for k in range(x.shape[3])]
    add = "writemode" in opts and _word(opts["writemode"], "imwrite", "WriteMode", ("overwrite", "append")) == "append"
    delay = _numbers(opts["delaytime"], "imwrite", "'DelayTime'") if "delaytime" in opts else [0.5]
    if len(delay) != 1 or not 0 <= delay[0] <= 655:
        raise _err("imwrite: 'DelayTime' must be a number of seconds from 0 to 655.")
    loop = None
    if "loopcount" in opts:
        if add:
            raise _refuse("imwrite: 'LoopCount' with an appended frame")
        n = _numbers(opts["loopcount"], "imwrite", "'LoopCount'")
        # (the file's own count: how often to repeat, 0 without end, and nothing at all to play once)
        loop = 0 if n == [float("inf")] else _whole(opts["loopcount"], "imwrite", "'LoopCount'", 0, 65535)[0] or None
    dispose = 0
    if "disposalmethod" in opts:
        words = ("donotspecify", "leaveinplace", "restorebg", "restoreprevious")
        dispose = words.index(_word(opts["disposalmethod"], "imwrite", "DisposalMethod", words))
    clear = None
    if "transparentcolor" in opts:
        one = 1 if cls == "double" else 0
        clear = _whole(opts["transparentcolor"], "imwrite", "'TransparentColor'", one, 255 + one)[0] - one
    comment = [_latin(opts["comment"], "Comment")] if "comment" in opts else []
    old, end = None, 0
    if add:
        old, pics = _old(path, "gif")
        end = pics[0]["end"]
    return _files().write_gif(frames, table, int(delay[0] * 100 + 0.5), loop, dispose, clear, comment, old, end)


def _tif(a, cls, cmap, opts, path, kind):
    how = _word(opts["compression"], "imwrite", "Compression", ("packbits", "none", "deflate")) if "compression" in opts else "packbits"
    if "colorspace" in opts:
        _word(opts["colorspace"], "imwrite", "ColorSpace", ("rgb",))
    if cls == "logical" and (a.ndim == 3 or cmap is not None):
        raise _refuse("imwrite: this image of class logical in a TIFF file")
    x = _plain(a, cls) if cmap is None else _indices(a, cls, cmap)
    text = None
    if "description" in opts:
        text = _latin(opts["description"], "Description") + b"\0"
    dpi = _numbers(opts["resolution"], "imwrite", "'Resolution'") if "resolution" in opts else [72.0]
    if len(dpi) not in (1, 2) or any(not 0 < v <= 65535 for v in dpi):
        raise _err("imwrite: 'Resolution' must be one or two positive numbers.")
    ratio = [(int(v), 1) if v == v // 1 else (int(v * 65536 + 0.5), 65536) for v in (dpi[0], dpi[-1])]
    per = _whole(opts["rowsperstrip"], "imwrite", "'RowsPerStrip'", 1)[0] if "rowsperstrip" in opts else None
    old = None
    if "writemode" in opts and _word(opts["writemode"], "imwrite", "WriteMode", ("overwrite", "append")) == "append":
        old = _old(path, "tif")[0]
    return _files().write_tif(x, None if cmap is None else _to_int(cmap, 65535), {"none": 1, "packbits": 32773, "deflate": 8}[how],
                              ratio, text, per, old)


# ------------------------------------------------------------------ arrangements


def _frames_of(v):
    """imtile's images: a list of arrays (None: an empty cell)"""
    if type(v) is Cell and not all(_istext(x) for x in v.a):
        out = []
        for x in v.a:
            a = None if _m._isnumlike(x) and _m._numel(x) == 0 else _image(x, "imtile")[0]
            if a is not None and not (a.ndim == 2 or a.ndim == 3 and a.shape[2] == 3):
                raise _err("imtile: each cell must hold an m-by-n or m-by-n-by-3 image.")
            out.append(a)
        return out
    if type(v) in (Cell, StrArr) or _istext(v):
        out = []
        for x in v.a if type(v) in (Cell, StrArr) else [v]:
            pics, _ = _load(_path(Str(x) if type(x) is str else x, "imtile"), "imtile", want={0})
            if pics[0]["map"] is not None or pics[0]["alpha"] is not None:
                raise _refuse("imtile: a file with a colormap or an alpha channel")
            out.append(pics[0]["a"])
        return out
    a, _ = _image(v, "imtile")
    if a.ndim == 2:
        return [a]
    if a.ndim == 3:
        return [a[:, :, k] for k in range(a.shape[2])]
    if a.ndim == 4 and a.shape[2] in (1, 3):
        return [a[:, :, 0, k] if a.shape[2] == 1 else a[:, :, :, k] for k in range(a.shape[3])]
    raise _err("imtile: the array must be m-by-n-by-k, m-by-n-by-1-by-k or m-by-n-by-3-by-k.")


@bs("imtile", sparse=True)
def imtile_(x, *args):
    """the images side by side in one: GridSize, BorderSize, BackgroundColor, Frames"""
    if args and not _istext(args[0]):
        raise _refuse("imtile: a colormap")
    opts = _options(args, "imtile", {"gridsize", "bordersize", "backgroundcolor", "frames", "thumbnailsize"})
    frames = _frames_of(x)
    if "frames" in opts:
        v = opts["frames"]
        if _m.class_(v) == "logical":
            on = _m._arr(v).reshape(-1).tolist()
            if len(on) != len(frames):
                raise _err("imtile: a logical 'Frames' must have an element for each of the %d images." % len(frames))
            frames = [f for f, k in zip(frames, on) if k]
        else:
            k = _whole(v, "imtile", "'Frames'", 1, len(frames))
            frames = [frames[i - 1] for i in k]
    full = [f for f in frames if f is not None]
    if not full or full[0].size == 0:
        raise _refuse("imtile: no image at all")
    m, n = full[0].shape[:2]
    if any(f.shape[:2] != (m, n) for f in full):
        raise _err("imtile: resizing is not supported in Sagebrush: the images must have the same rows and columns.")
    if "thumbnailsize" in opts and _m._numel(opts["thumbnailsize"]):
        if _numbers(opts["thumbnailsize"], "imtile", "'ThumbnailSize'") != [m, n]:
            raise _refuse("imtile: a 'ThumbnailSize' other than the images' own size")
    kinds = {_m._dtclass(f.dtype) for f in full}
    if len(kinds) > 1:
        full_class = np.dtype(np.float64)
        if not kinds <= {"double", "single", "logical", "uint8", "uint16", "int16"}:
            raise _refuse("imtile: images of the classes %s together" % ", ".join(sorted(kinds)))
        frames = [None if f is None else _as_double(f, _m._dtclass(f.dtype)) for f in frames]
    else:
        full_class = full[0].dtype
    border = _whole(opts["bordersize"], "imtile", "'BorderSize'", 0) if "bordersize" in opts else [0]
    if len(border) > 2:
        raise _err("imtile: 'BorderSize' must have one or two elements.")
    bm, bn = border[0], border[-1]
    rows, cols = _grid(opts.get("gridsize"), len(frames), m + 2 * bm, n + 2 * bn)
    back = opts.get("backgroundcolor")
    color = back is not None or any(f is not None and f.ndim == 3 for f in frames)
    M, N = m + 2 * bm, n + 2 * bn
    out = np.zeros((rows * M, cols * N, 3 if color else 1), dtype=full_class)
    if back is not None:
        from _matlab_plot import _color
        c = _color(back)
        if c == "none" or not all(0 <= v <= 1 for v in c):
            raise _err("imtile: 'BackgroundColor' must be a color.")
        name = _m._dtclass(full_class)
        if name not in ("double", "single", "uint8", "uint16") and any(v != 0 for v in c):
            raise _refuse("imtile: a 'BackgroundColor' with images of class %s" % name)
        for k in range(3):
            out[:, :, k] = c[k] if name in ("double", "single") else int(_to_int(np.array([c[k]]), 255 if name == "uint8" else 65535)[0]) if c[k] else 0
    for i, f in enumerate(frames):
        if f is None:
            continue
        r, c = i // cols * M + bm, i % cols * N + bn
        for k in range(out.shape[2]):
            out[r:r + m, c:c + n, k] = f[:, :, k] if f.ndim == 3 else f
    return _value(out if color else out[:, :, 0])


def _grid(v, count, M, N):
    g = [float("nan")] * 2 if v is None else _numbers(v, "imtile", "'GridSize'")
    if len(g) != 2:
        raise _err("imtile: 'GridSize' must have two elements.")
    open_ = [x != x or x == float("inf") for x in g]
    if any(not o and (x < 1 or x != x // 1) for x, o in zip(g, open_)):
        raise _err("imtile: 'GridSize' must hold positive whole numbers, NaN or Inf.")
    if all(open_):
        k = 1
        while k * k < count:
            k += 1
        if count > 1 and (k * k != count or M != N):
            raise _err("imtile: the default grid for %d images of this shape is not supported in Sagebrush: give 'GridSize'." % count)
        return k, k
    if open_[0]:
        g[0] = -(-count // int(g[1]))
    if open_[1]:
        g[1] = -(-count // int(g[0]))
    if g[0] * g[1] < count:
        raise _refuse("imtile: a 'GridSize' with fewer places than images (choose them with 'Frames')")
    return int(g[0]), int(g[1])


@bi("imresize", sparse=True)
def imresize_(nargout, x, *args):
    """an image resized by the nearest pixel"""
    a, cls = _image(x, "imresize")
    args = list(args)
    if nargout > 1:
        raise _refuse("imresize: an indexed image with its map")
    size = args.pop(0) if args and not _istext(args[0]) else None
    if args and type(args[0]) is Cell:
        raise _refuse("imresize: a kernel of one's own")
    method = args.pop(0) if len(args) % 2 else None
    if size is not None and args and not _istext(args[0]):
        raise _refuse("imresize: an indexed image with its map")
    opts = _options(args, "imresize", {"method", "scale", "outputsize", "antialiasing"})
    method = opts.get("method", method)
    if type(method) is Cell:
        raise _refuse("imresize: a kernel of one's own")
    word = "bicubic" if method is None else _word(method, "imresize", "Method", (
        "nearest", "box", "bilinear", "triangle", "bicubic", "cubic", "lanczos2", "lanczos3"))
    if (size is not None) + ("scale" in opts) + ("outputsize" in opts) != 1:
        raise _err("imresize: give the scale or the output size, once.")
    old = a.shape[:2]
    if a.size == 0:
        raise _refuse("imresize: an empty image")
    v = _numbers(size if size is not None else opts["scale"] if "scale" in opts else opts["outputsize"], "imresize", "the size")
    if "outputsize" in opts or size is not None and len(v) == 2:
        new = _wanted(v, old)
    else:
        if len(v) not in ((1, 2) if "scale" in opts else (1,)) or not all(0 < s < float("inf") for s in v):
            raise _err("imresize: the scale must be a positive number.")
        new = [n * s for n, s in zip(old, (v[0], v[-1]))]
        if any(t != t // 1 or t < 1 for t in new):
            raise _refuse("imresize: a scale that gives no whole number of rows and columns")
        new = [int(t) for t in new]
    if "antialiasing" in opts:
        if _flag(opts["antialiasing"], "imresize", "Antialiasing") and word == "nearest" and (new[0] < old[0] or new[1] < old[1]):
            raise _refuse("imresize: 'Antialiasing' with 'nearest'")
    if tuple(new) == tuple(old):
        return _m.cp(x)
    if word not in ("nearest", "box") or word == "box" and (new[0] < old[0] or new[1] < old[1]):
        raise _err("imresize: the method '%s'%s is not supported in Sagebrush: use 'nearest'." % (word, " for a smaller image" if word == "box" else ""))
    r, c = _nearest(old[0], new[0]), _nearest(old[1], new[1])
    return _value(a[r][:, c])


def _wanted(v, old):
    if len(v) != 2 or all(x != x for x in v) or any(x == x and (x < 1 or x != x // 1 or x == float("inf")) for x in v):
        raise _err("imresize: the output size must be two positive whole numbers, one of them NaN at most.")
    for i in (0, 1):
        if v[i] != v[i]:
            t = int(v[1 - i]) * old[i]
            if t % old[1 - i]:
                raise _refuse("imresize: NaN where the aspect ratio gives no whole number")
            v[i] = t // old[1 - i]
    return [int(x) for x in v]


def _nearest(old, new):
    """for each of the new pixels, the old one that its centre falls in: (i + 1/2)*old/new, in integers"""
    i = 2 * np.arange(new) + 1
    if bool(np.any((i * old) % (2 * new) == 0)):
        raise _err("imresize: %d pixels made %d is not supported in Sagebrush: a new pixel's centre would fall just between two old ones." % (old, new))
    return i * old // (2 * new)
