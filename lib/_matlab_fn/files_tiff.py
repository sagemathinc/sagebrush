"""The Tiff object: TIFF files by their directories, tags, strips and tiles (the bytes: _tiff_files.py).

The rules are those of MathWorks' reference pages of Tiff and its functions, and of the tables of tags in "Exporting to
Images"; the numbers of the tags and of their values are TIFF 6.0's, and for the tags without a place in a file LibTIFF's
public names.  What the pages leave open is refused in words, or is named in catalog/matlab/tiff.json."""

import os

import numpy as np

import _matlab as _m
from _matlab import _box, _canon, _contig, _err, _istext, _text, Cell, Char, NOVAL, Sparse, Struct, ValueObj
from _matlab_fn import bi, bs, overload
from _matlab_fn._tiff_files import damaged, Dir, Grid, refuse, SCHEMES, TiffFile, UNLIMITED

# the constant properties: {property: {name: number}}
CONSTANTS = {
    "Compression": {"None": 1, "CCITTRLE": 2, "CCITTFax3": 3, "CCITTFax4": 4, "LZW": 5, "OJPEG": 6, "JPEG": 7, "AdobeDeflate": 8,
                    "CCITTRLEW": 32771, "PackBits": 32773, "Deflate": 32946},
    "ExtraSamples": {"Unspecified": 0, "AssociatedAlpha": 1, "UnassociatedAlpha": 2},
    "Group3Options": {"Encoding2D": 1, "Uncompressed": 2, "FillBits": 4},
    "InkSet": {"CMYK": 1, "MultiInk": 2},
    "JPEGColorMode": {"Raw": 0, "RGB": 1},
    "Orientation": {"TopLeft": 1, "TopRight": 2, "BottomRight": 3, "BottomLeft": 4, "LeftTop": 5, "RightTop": 6, "RightBottom": 7,
                    "LeftBottom": 8},
    "Photometric": {"MinIsWhite": 0, "MinIsBlack": 1, "RGB": 2, "Palette": 3, "Mask": 4, "Separated": 5, "YCbCr": 6, "CIELab": 8,
                    "ICCLab": 9, "ITULab": 10, "LogL": 32844, "LogLUV": 32845, "CFA": 32803, "LinearRaw": 34892},
    "PlanarConfiguration": {"Chunky": 1, "Separate": 2},
    "ResolutionUnit": {"None": 1, "Inch": 2, "Centimeter": 3},
    "SampleFormat": {"UInt": 1, "Int": 2, "IEEEFP": 3},
    "SGILogDataFmt": {"Float": 0, "Bits8": 3},
    "SubFileType": {"Default": 0, "ReducedImage": 1, "Page": 2, "Mask": 4},
    "Thresholding": {"BiLevel": 1, "HalfTone": 2, "ErrorDiffuse": 3},
    "YCbCrPositioning": {"Centered": 1, "Cosited": 2},
}

# the tags: number -> (name, the field type written, how MATLAB has it): "one" a number, "row" 1-by-N (with how many),
# "cols" N-by-k, "text", "bytes" uint8, and what is named in _get and _put
TAGS = {
    254: ("SubFileType", 4, "one"), 256: ("ImageWidth", 4, "one"), 257: ("ImageLength", 4, "one"), 258: ("BitsPerSample", 3, "one"),
    259: ("Compression", 3, "one"), 262: ("Photometric", 3, "one"), 263: ("Thresholding", 3, "one"), 266: ("FillOrder", 3, "one"),
    269: ("DocumentName", 2, "text"), 270: ("ImageDescription", 2, "text"), 271: ("Make", 2, "text"), 272: ("Model", 2, "text"),
    273: ("StripOffsets", 4, "places"), 274: ("Orientation", 3, "one"), 277: ("SamplesPerPixel", 3, "one"),
    278: ("RowsPerStrip", 4, "one"), 279: ("StripByteCounts", 4, "places"), 280: ("MinSampleValue", 3, "one"),
    281: ("MaxSampleValue", 3, "one"), 282: ("XResolution", 5, "one"), 283: ("YResolution", 5, "one"),
    284: ("PlanarConfiguration", 3, "one"), 285: ("PageName", 2, "text"), 286: ("XPosition", 5, "one"), 287: ("YPosition", 5, "one"),
    292: ("Group3Options", 4, "one"), 293: ("Group4Options", 4, "one"), 296: ("ResolutionUnit", 3, "one"),
    297: ("PageNumber", 3, "row", 2), 301: ("TransferFunction", 3, "curves"), 305: ("Software", 2, "text"), 306: ("DateTime", 2, "text"),
    315: ("Artist", 2, "text"), 316: ("HostComputer", 2, "text"), 318: ("WhitePoint", 5, "row", 2),
    319: ("PrimaryChromaticities", 5, "row", 6), 320: ("ColorMap", 3, "map"), 321: ("HalfToneHints", 3, "row", 2),
    322: ("TileWidth", 4, "one"), 323: ("TileLength", 4, "one"), 324: ("TileOffsets", 4, "places"), 325: ("TileByteCounts", 4, "places"),
    330: ("SubIFD", 4, "sub"), 332: ("InkSet", 3, "one"), 333: ("InkNames", 2, "names"), 334: ("NumberOfInks", 3, "one"),
    336: ("DotRange", 3, "row", 2), 337: ("TargetPrinter", 2, "text"), 338: ("ExtraSamples", 3, "row", None),
    339: ("SampleFormat", 3, "one"), 340: ("SMinSampleValue", 12, "one"), 341: ("SMaxSampleValue", 12, "one"),
    529: ("YCbCrCoefficients", 5, "row", 3), 530: ("YCbCrSubSampling", 3, "row", 2), 531: ("YCbCrPositioning", 3, "one"),
    532: ("ReferenceBlackWhite", 5, "row", 6), 700: ("XMP", 1, "text"), 33432: ("Copyright", 2, "text"),
    33550: ("ModelPixelScaleTag", 12, "row", 3), 33723: ("RICHTIFFIPTC", 7, "bytes"), 33922: ("ModelTiepointTag", 12, "cols", 6),
    34264: ("ModelTransformationMatrixTag", 12, "row", 16), 34377: ("Photoshop", 1, "bytes"), 34675: ("ICCProfile", 7, "bytes"),
    34735: ("GeoKeyDirectoryTag", 3, "cols", 4), 34736: ("GeoDoubleParamsTag", 12, "row", None), 34737: ("GeoAsciiParamsTag", 2, "text"),
    50844: ("RPCCoefficientTag", 12, "row", 92), 65537: ("JPEGQuality", 0, "none"), 65538: ("JPEGColorMode", 0, "none"),
    65557: ("ZipQuality", 0, "none"), 65560: ("SGILogDataFmt", 0, "none"),
}
IDS = {v[0]: k for k, v in TAGS.items()}
# (TIFF 6.0's defaults of the tags that have one that depends on nothing else)
DEFAULTS = {254: 0, 258: 1, 259: 1, 263: 1, 266: 1, 274: 1, 277: 1, 278: UNLIMITED, 284: 1, 296: 2, 339: 1}
# (the tags that say how the image data lies in the file)
LAYOUT = (256, 257, 258, 259, 277, 278, 284, 322, 323, 339, 530)
# (the Photometric values with which the table of tags allows a tag)
ONLY = {263: (0, 1), 318: (2, 3, 6, 8, 9, 10), 320: (3,), 332: (5,), 333: (5,), 334: (5,), 336: (5,), 529: (6,), 530: (6,), 531: (6,)}
# (Photometric -> the bits per sample, and the fewest samples per pixel: tables 3 and 5 of "Exporting to Images")
PIXELS = {0: ((1, 8, 16, 32, 64), 1), 1: ((1, 8, 16, 32, 64), 1), 2: ((8, 16, 32, 64), 3), 3: ((8, 16), 1), 4: ((1,), 1),
          5: ((8, 16, 32, 64), 1), 6: ((8, 16, 32, 64), 3), 8: ((8, 16), 3), 9: ((8, 16), 3), 10: ((8, 16), 3)}


def _value(a):
    """an array in rows, columns, ... as a MATLAB value"""
    return _box(_canon(_contig(np.array(a).T)))


def _row(v):
    return _value(np.array([v], dtype=np.float64).reshape((1, len(v))))


_OPEN = []


def _close_all():
    for t in list(_OPEN):
        try:
            t.close()
        except Exception:
            pass


class Tiff(ValueObj):
    """an open TIFF file, and its current directory.  Every variable that holds it shares it, as a MATLAB handle"""
    __slots__ = ("file", "mode", "path", "dir", "number", "made", "subs", "nested", "level", "deleted")
    mclass = "Tiff"
    shape = (1, 1)
    methods = ("close", "computeStrip", "computeTile", "currentDirectory", "getTag", "isTiled", "lastDirectory", "nextDirectory",
               "numberOfStrips", "numberOfTiles", "read", "readEncodedStrip", "readEncodedTile", "readRGBAImage", "readRGBAStrip",
               "readRGBATile", "rewriteDirectory", "setDirectory", "setSubDirectory", "setTag", "write", "writeDirectory",
               "writeEncodedStrip", "writeEncodedTile", "delete", "isvalid")

    def __init__(self, path, mode):
        self.path, self.mode = path, mode
        self.file = TiffFile(path, mode)
        self.subs, self.nested, self.level, self.deleted = [], False, None, False
        # (made: how many directories writeDirectory has written since the file was made; None: another history)
        self.made, self.number = 0 if mode in ("w", "w8") else None, None
        if mode in ("r", "r+"):
            if self.file.pointer(self.file.first) == 0:
                self.file.f.close()
                raise _err("Tiff: '%s' has no image in it." % path)
            self.dir, self.number = self.file.load(self.file.first), 1
        else:
            self.dir = Dir()
        if mode != "r":
            if not _OPEN:
                import atexit
                atexit.register(_close_all)
            _OPEN.append(self)

    # ---- as a value

    def copy(self):
        return self

    def blocks(self):
        return ["  Tiff object:"], ["    file '%s'%s" % (self.path, ", closed" if self.file is None else ", opened with '%s'" % self.mode)], True

    def brief(self, in_cell):
        return "1×1 Tiff" if in_cell else "[1×1 Tiff]"

    def paren(self, args):
        for a in args:
            if a is not _m.COLON and (_istext(a) or not _m._isnumlike(a) or [float(x) for x in _m._farr(a).reshape(-1)] != [1.0]):
                raise _err("Index exceeds the number of array elements. A Tiff object is a scalar.", "MATLAB:badsubscript")
        return self

    def join(self, vals, dim):
        raise refuse("An array of Tiff objects")

    def operator(self, name, a, b):
        if name in ("eq", "ne"):
            return (a is b) == (name == "eq")
        raise _err("Operator '%s' is not supported for operands of type 'Tiff'." % name, "MATLAB:UndefinedFunction")

    def equal(self, other, nan_equal):
        return self is other

    def getprop(self, name):
        if name == "TagID" or name in CONSTANTS:
            return _constant(name)
        raise _err("Unrecognized method, property, or field '%s' for class 'Tiff'." % name, "MATLAB:noSuchMethodOrField")

    def setprop(self, name, v):
        raise _err("A Tiff object's properties are constant: a tag is set by setTag.", "MATLAB:class:SetProhibited")

    # ---- directories

    def writable(self, name):
        if self.mode == "r":
            raise _err("%s: the file is open for reading only." % name)

    def leave(self):
        """before another directory becomes the current one: nothing may be lost"""
        d = self.dir
        if d.at is None:
            if d.tags or d.starts is not None:
                raise _err("Tiff: the current directory isn't in the file yet: call writeDirectory first.")
        elif d.changed:
            raise _err("Tiff: tags of the current directory were changed: call rewriteDirectory first.")
        elif d.moved:
            self.rewrite()

    def flush(self):
        """a new directory into the file: after the last one, or where a SubIFD tag has a place for it"""
        d = self.dir
        if 256 in d.tags or 257 in d.tags or d.starts is not None:
            Grid(self.file, d)
        n = self.one(277, 1)
        for tag in (258, 339, 340, 341):
            if tag in d.tags and n > 1:
                typ = d.tags[tag][0]
                d.tags[tag] = (typ, self.file.pack(typ, [self.file.one(d, tag)] * n))
        if self.subs and 330 in d.tags:
            raise _err("Tiff: a subdirectory can't have a SubIFD tag.")
        link = self.subs.pop(0) if self.subs else self.file.chain()[-1]
        places = self.file.write_dir(d, link, 0)
        if 330 in places:
            size = 8 if self.file.big else 4
            self.subs = [places[330] + size * k for k in range(len(d.tags[330][1]) // size)]
            self.made = None

    def rewrite(self):
        d = self.dir
        if d.link is None:
            raise refuse("rewriteDirectory for a directory reached with setSubDirectory")
        self.file.write_dir(d, d.link, d.next)

    def close(self):
        if self.file is None:
            return
        d = self.dir
        try:
            if self.mode != "r":
                if d.at is None:
                    if d.tags or d.starts is not None:
                        self.flush()
                elif d.changed:
                    _m.warning_("Tiff: tags were changed and not written: rewriteDirectory writes them.")
                elif d.moved:
                    self.rewrite()
        finally:
            self.file.f.close()
            self.file = None
            if self in _OPEN:
                _OPEN.remove(self)

    # ---- tags

    def one(self, tag, default=None):
        return self.file.one(self.dir, tag, default)

    def grid(self, name, tiled=None):
        g = Grid(self.file, self.dir)
        if tiled is not None and g.tiled != tiled:
            raise _err("%s: the image is stored in %s." % (name, "tiles" if g.tiled else "strips"))
        return g


def _tiff(t, name):
    """the first argument, an open Tiff object"""
    if type(t) is not Tiff:
        raise _err("Undefined function '%s' for input arguments of type '%s'." % (name, _m.class_(t)), "MATLAB:UndefinedFunction")
    if t.file is None:
        raise _err("%s: the Tiff object is closed." % name)
    return t


def _none(nargout):
    if nargout > 0:
        raise _err("Too many output arguments.", "MATLAB:TooManyOutputs")
    return NOVAL


def _numbers(v, name, what):
    if _istext(v) or not _m._isnumlike(v) or type(v) is Sparse or _m._arr(v).dtype.kind == "c":
        raise _err("%s: %s must be numeric and real." % (name, what))
    return [float(x) for x in _m._farr(v).reshape(-1)]


def _whole(v, name, what, count=1):
    out = _numbers(v, name, what)
    if len(out) != count or any(x != x or x in (float("inf"), -float("inf")) or x != int(x) for x in out):
        raise _err("%s: %s must be %s." % (name, what, "a whole number" if count == 1 else "%d whole numbers" % count))
    return [int(x) for x in out]


# ------------------------------------------------------------------ the object


@bs("Tiff")
def tiff_(filename, mode=None):
    """Tiff(filename, mode): an object for the TIFF file, opened with "r" (default), "w", "w8", "a" or "r+" """
    if not _istext(filename):
        raise _err("Tiff: the file name must be text.")
    if mode is not None and (not _istext(mode) or _text(mode) not in ("r", "w", "w8", "a", "r+")):
        raise _err("Tiff: the mode must be 'r', 'w', 'w8', 'a' or 'r+'.")
    path, how = _text(filename), "r" if mode is None else _text(mode)
    if "://" in path:
        raise refuse("Tiff: an address on the network")
    if how != "r" and _m._latex[0]:
        raise _err("Tiff with '%s' opens a file for writing, and code in a LaTeX document can't write files. Tiff with 'r' still reads." % how)
    if how in ("r", "r+") and not os.path.isfile(path):
        raise _err("Tiff: there is no file '%s'." % path)
    return Tiff(path, how)


@overload(Tiff, "close")
def close_(nargout, t, *rest):
    """close(t): what isn't in the file yet is written, and the file closed"""
    if type(t) is not Tiff or rest:
        raise _err("close: a Tiff object is closed by itself: close(t).")
    t.close()
    return _none(nargout)


@overload(Tiff, "delete")
def delete_(nargout, *ts):
    """delete(t): closes the file; the object is no longer valid"""
    for t in ts:
        if type(t) is not Tiff:
            raise _err("delete: Tiff objects are deleted by themselves.")
        t.close()
        t.deleted = True
    return _none(nargout)


@overload(Tiff, "isvalid")
def isvalid_(nargout, t):
    """isvalid(t): false once t is deleted"""
    return not t.deleted


# ------------------------------------------------------------------ the constants


def _constant(name):
    d = {v[0]: float(k) for k, v in TAGS.items()} if name == "TagID" else {k: float(v) for k, v in CONSTANTS[name].items()}
    return Struct([d], (1, 1), list(d))


@bs("Tiff.getVersion")
def version_():
    """the version text of the LibTIFF that MATLAB R2026b has (the page of Tiff: 4.7.1), as LibTIFF's own tools print it"""
    return Char("LIBTIFF, Version %s\nCopyright (c) 1988-1996 Sam Leffler\nCopyright (c) 1991-1996 Silicon Graphics, Inc." % "4.7.1")


@bs("Tiff.getTagNames")
def names_():
    """refused: MATLAB's list has two names more than its documentation"""
    raise _err("Tiff.getTagNames is not supported in Sagebrush: MATLAB lists 74 tags, and its documentation names %d of them. "
               "fieldnames(Tiff.TagID) lists those." % len(TAGS))


@bs("Tiff.TagID")
def tagid_():
    """the tags' numbers, by name"""
    return _constant("TagID")


@bs("Tiff.Compression")
def compression_():
    """the compression schemes"""
    return _constant("Compression")


@bs("Tiff.ExtraSamples")
def extrasamples_():
    """what a channel beyond the colors is"""
    return _constant("ExtraSamples")


@bs("Tiff.Group3Options")
def group3options_():
    """the options of CCITT Group 3 compression"""
    return _constant("Group3Options")


@bs("Tiff.InkSet")
def inkset_():
    """the inks of a separated image"""
    return _constant("InkSet")


@bs("Tiff.JPEGColorMode")
def jpegcolormode_():
    """how YCbCr data in JPEG compression is handed over"""
    return _constant("JPEGColorMode")


@bs("Tiff.Orientation")
def orientation_():
    """where the first row and column are"""
    return _constant("Orientation")


@bs("Tiff.Photometric")
def photometric_():
    """the color spaces"""
    return _constant("Photometric")


@bs("Tiff.PlanarConfiguration")
def planar_():
    """samples together, or in planes"""
    return _constant("PlanarConfiguration")


@bs("Tiff.ResolutionUnit")
def resolutionunit_():
    """the unit of XResolution and YResolution"""
    return _constant("ResolutionUnit")


@bs("Tiff.SampleFormat")
def sampleformat_():
    """what a sample's bits are"""
    return _constant("SampleFormat")


@bs("Tiff.SGILogDataFmt")
def sgilogdatafmt_():
    """how LogL and LogLuv data is handed over"""
    return _constant("SGILogDataFmt")


@bs("Tiff.SubFileType")
def subfiletype_():
    """what an image is to the others of its file"""
    return _constant("SubFileType")


@bs("Tiff.Thresholding")
def thresholding_():
    """how gray became black and white"""
    return _constant("Thresholding")


@bs("Tiff.YCbCrPositioning")
def ycbcrpositioning_():
    """where the subsampled colors lie"""
    return _constant("YCbCrPositioning")


# ------------------------------------------------------------------ tags


def _tag(v, name):
    """a tag's number, from its name or number"""
    if _istext(v):
        s = _text(v)
        if s in IDS:
            return IDS[s]
        raise _err("%s: '%s' is not the name of a tag that the Tiff object knows." % (name, s))
    k = _whole(v, name, "the tag")[0]
    if k not in TAGS:
        raise _err("%s: %d is not the number of a tag that the Tiff object knows." % (name, k))
    return k


@bs("getTag")
def gettag_(t, tag):
    """getTag(t, tagID): the value of a tag of the current directory"""
    t = _tiff(t, "getTag")
    k = _tag(tag, "getTag")
    return _get(t, k)


def _get(t, k):
    f, d, (name, _, how) = t.file, t.dir, TAGS[k][:3]
    if k == 65557 and t.level is not None:
        return float(t.level)
    if how == "places" and d.starts is not None and (k >= 324) == (322 in d.tags):
        return _row([float(x) for x in (d.starts if k in (273, 324) else d.sizes)])
    if k not in d.tags:
        if k == 278 and 322 in d.tags:
            pass
        elif k in DEFAULTS:
            return float(DEFAULTS[k])
        elif k == 530 and t.one(262) == 6:
            return _row([2.0, 2.0])
        elif k == 531 and t.one(262) == 6:
            return 1.0
        raise _err("getTag: the current directory has no tag %s." % name)
    if how == "text":
        return _string(d.tags[k][1], 19 if k == 306 else 0)
    if how == "names":
        s = [_string(x, 0) for x in d.tags[k][1].rstrip(b"\0").split(b"\0")]
        return Cell(s, (1, len(s)))
    if how == "bytes":
        b = np.frombuffer(d.tags[k][1], dtype=np.uint8)
        return _value(b.reshape((1, b.size)))
    if how == "one":
        return float(f.one(d, k))
    v = f.values(d, k)
    if how == "sub":
        return _value(np.array([int(x) for x in v], dtype=np.uint64).reshape((1, len(v))))
    v = [float(x) for x in v]
    rows = {"cols": len(v) // (TAGS[k][3] if how == "cols" else 1), "map": 3, "curves": 1}.get(how)
    if how == "curves" and len(v) == 3 << t.one(258, 1):
        rows = 3
    if rows is None:
        return _row(v)
    if not rows or len(v) % rows:
        raise damaged()
    a = np.array(v, dtype=np.float64).reshape((rows, len(v) // rows))
    # (a color map holds all reds, then all greens and all blues: TIFF 6.0, section 5)
    return _value(a.T / 65535.0 if how == "map" else a)


def _string(b, width):
    b = b.rstrip(b"\0")
    try:
        s = b.decode("utf-8")
    except UnicodeDecodeError:
        s = b.decode("latin-1")
    return Char(s.ljust(width))


@bi("setTag")
def settag_(nargout, t, tag, *value):
    """setTag(t, tagID, value), or setTag(t, s) with a structure of tags: sets them in the current directory"""
    t = _tiff(t, "setTag")
    if len(value) > 1:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    if not value:
        if type(tag) is not Struct or len(tag.a) != 1:
            raise _err("setTag: a tag and its value, or one structure of tags, is needed.")
        # (first those that others depend on)
        pairs = sorted([(_tag(Char(k), "setTag"), tag.a[0][k]) for k in tag.fields],
                       key=lambda p: (262, 258, 277).index(p[0]) if p[0] in (262, 258, 277) else 3)
    else:
        pairs = [(_tag(tag, "setTag"), value[0])]
    t.writable("setTag")
    d = t.dir
    old = dict(d.tags), d.changed, t.level
    try:
        for k, v in pairs:
            _put(t, k, v)
    except BaseException:
        # (a structure of tags is set as a whole or not at all)
        d.tags, d.changed, t.level = old
        raise
    return _none(nargout)


def _put(t, k, v):
    f, d, (name, typ, how) = t.file, t.dir, TAGS[k][:3]
    what = "the value of " + name
    if how == "places":
        raise _err("setTag: %s is read-only." % name)
    if k == 65557:
        q = _whole(v, "setTag", what)[0]
        if not 0 <= q <= 9:
            raise _err("setTag: ZipQuality must be from 0 to 9.")
        t.level = q
        return
    if how == "none" or k in (292, 293):
        raise refuse("setTag: %s, as JPEG, SGILog and CCITT compression," % name)
    if k in ONLY and t.one(262) not in ONLY[k]:
        raise _err("setTag: %s is for images whose Photometric is %s; set that first."
                   % (name, " or ".join(n for n, x in CONSTANTS["Photometric"].items() if x in ONLY[k])))
    if how == "text":
        if not _istext(v):
            raise _err("setTag: %s must be text." % what)
        b = _ascii(_text(v), name)
        if k == 306 and len(b) > 19:
            raise _err("setTag: DateTime has at most 19 characters.")
        if k == 700 and len(b) <= 5:
            raise _err("setTag: XMP needs more than 5 characters.")
        new = (typ, b if k == 700 else (b.ljust(19) if k == 306 else b) + b"\0")
    elif how == "names":
        if type(v) is not Cell or not v.a or not all(_istext(x) for x in v.a):
            raise _err("setTag: %s must be a cell array of text." % what)
        new = (typ, b"".join(_ascii(_text(x), name) + b"\0" for x in v.a))
    elif how == "bytes":
        if _m.class_(v) != "uint8":
            raise _err("setTag: %s must be of class uint8." % what)
        new = (typ, _m._arr(v).tobytes())
    elif how == "sub":
        n = _whole(v, "setTag", what)[0]
        if n < 1:
            raise _err("setTag: SubIFD is set to the number of subdirectories that follow, 1 or more.")
        if d.at is not None:
            raise refuse("setTag: new subdirectories for a directory that is in the file already")
        typ = 16 if f.big else 4
        new = (typ, f.pack(typ, [0] * n))
    else:
        new = (typ, f.pack(typ, _fields(t, k, v, name, typ, how, what)))
    if d.starts is not None and k in LAYOUT or k == 262 and d.starts is not None and 6 in (f.values(_with(d, k, new), k)[0], t.one(262)):
        old = f.values(d, k) if k in d.tags else [DEFAULTS.get(k)]
        if any(x != old[0] for x in f.values(_with(d, k, new), k)[:1]) or k == 530 and old != f.values(_with(d, k, new), k):
            raise _err("setTag: %s can't change: the image data is written already." % name)
        return
    d.tags[k] = new
    d.changed = True


def _with(d, k, new):
    x = Dir()
    x.tags[k] = new
    return x


def _ascii(s, name):
    if any(ord(c) > 126 or ord(c) == 0 for c in s):
        raise refuse("setTag: %s with characters other than ASCII ones" % name)
    return s.encode("ascii")


def _fields(t, k, v, name, typ, how, what):
    """a numeric tag's numbers, as the file has them"""
    x = _numbers(v, "setTag", what)
    a = _m._arr(v).T
    if how == "one" and len(x) != 1:
        raise _err("setTag: %s must be one number." % what)
    if how == "row" and (not x or TAGS[k][3] is not None and len(x) != TAGS[k][3]):
        raise _err("setTag: %s must be %s numbers." % (what, TAGS[k][3] or "one or more"))
    if how in ("cols", "map", "curves"):
        n = 1 << t.one(258, 1)
        want = {"cols": (a.shape[0], TAGS[k][3] if how == "cols" else 0), "map": (n, 3), "curves": (a.shape[0], n)}[how]
        if a.ndim != 2 or a.shape != want or a.shape[0] == 0 or how == "curves" and a.shape[0] not in (1, 3):
            raise _err("setTag: %s must be a matrix of %s columns%s." % (what, want[1], " and %d rows" % n if how == "map" else ""))
        if how == "map":
            if not all(0 <= y <= 1 for y in x):
                raise _err("setTag: the colors of ColorMap must be from 0 to 1.")
            return [int(y * 65535 + 0.5) for y in x]
        x = [float(y) for y in np.array(a, order="C").reshape(-1)]
    if typ == 12:
        return x
    if typ == 5:
        return [n for y in x for n in _ratio(y, name)]
    if any(y != y or y < 0 or y > (65535 if typ == 3 else UNLIMITED) or y != int(y) for y in x):
        raise _err("setTag: %s must be a whole number from 0 to %d." % (what, 65535 if typ == 3 else UNLIMITED))
    x = [int(y) for y in x]
    if name in CONSTANTS and any(y not in CONSTANTS[name].values() for y in x):
        raise _err("setTag: %d is not a value of %s: Tiff.%s lists them." % (x[0], name, name))
    if k == 259 and x[0] not in SCHEMES:
        raise refuse("setTag: this compression (scheme %d)" % x[0])
    if k == 262 and x[0] not in PIXELS:
        raise refuse("setTag: this value of Photometric (%d)" % x[0])
    if k == 258 and x[0] not in (1, 8, 16, 32, 64):
        raise _err("setTag: BitsPerSample must be 1, 8, 16, 32 or 64.")
    if k == 266 and x[0] != 1:
        raise refuse("setTag: a FillOrder other than 1")
    if k in (322, 323) and (x[0] == 0 or x[0] % 16):
        raise _err("setTag: %s must be a multiple of 16." % name)
    if k in (256, 257, 277, 278) and x[0] == 0:
        raise _err("setTag: %s must not be 0." % name)
    if k == 530 and any(y not in (1, 2, 4) for y in x):
        raise _err("setTag: the numbers of YCbCrSubSampling must be 1, 2 or 4.")
    return x


def _ratio(x, name):
    """the nearest fraction of two 32-bit numbers"""
    from fractions import Fraction
    if not 0 <= x <= UNLIMITED:
        raise _err("setTag: %s must be from 0 to %d." % (name, UNLIMITED))
    q = Fraction(x).limit_denominator(UNLIMITED if x <= 1 else int(UNLIMITED / x))
    return q.numerator, q.denominator


# ------------------------------------------------------------------ directories


@bs("currentDirectory")
def currentdirectory_(t):
    """currentDirectory(t): the number of the current directory, from 1"""
    t = _tiff(t, "currentDirectory")
    if t.nested or t.number is None:
        raise refuse("currentDirectory for %s" % ("a subdirectory" if t.nested else "a new directory that isn't in the file yet"))
    return float(t.number)


@bs("lastDirectory")
def lastdirectory_(t):
    """lastDirectory(t): whether no directory follows the current one"""
    t = _tiff(t, "lastDirectory")
    return t.dir.at is None or t.dir.next == 0


@bi("nextDirectory")
def nextdirectory_(nargout, t):
    """nextDirectory(t): the next directory becomes the current one"""
    t = _tiff(t, "nextDirectory")
    if t.nested:
        raise refuse("nextDirectory from a subdirectory")
    if t.dir.at is None or t.dir.next == 0:
        raise _err("nextDirectory: the current directory is the file's last.")
    t.leave()
    t.dir = t.file.load(t.dir.nextlink)
    t.number = None if t.number is None else t.number + 1
    return _none(nargout)


@bi("setDirectory")
def setdirectory_(nargout, t, number):
    """setDirectory(t, n): the file's n-th directory becomes the current one"""
    t = _tiff(t, "setDirectory")
    n = _whole(number, "setDirectory", "the number of the directory")[0]
    t.leave()
    links = t.file.chain()
    if not 1 <= n < len(links):
        raise _err("setDirectory: the file has no directory %d: it has %d." % (n, len(links) - 1))
    t.dir, t.number, t.made, t.nested = t.file.load(links[n - 1]), n, None, False
    return _none(nargout)


@bi("setSubDirectory")
def setsubdirectory_(nargout, t, offset):
    """setSubDirectory(t, offset): the directory at that place in the file, one of the SubIFD tag's, becomes the current one"""
    t = _tiff(t, "setSubDirectory")
    at = _whole(offset, "setSubDirectory", "the offset")[0]
    if at <= 0:
        raise _err("setSubDirectory: the offset must be positive.")
    t.leave()
    t.dir, t.number, t.made, t.nested = t.file.load(at=at), None, None, True
    return _none(nargout)


@bi("writeDirectory")
def writedirectory_(nargout, t):
    """writeDirectory(t): the current directory into the file, and a new one after it becomes the current one"""
    t = _tiff(t, "writeDirectory")
    t.writable("writeDirectory")
    if t.dir.at is None:
        t.flush()
        t.made = None if t.made is None else t.made + 1
    else:
        t.leave()
        t.made = None
    # (the page of writeDirectory: 1 after the first call for a new file, 2 after the second)
    t.dir, t.number, t.nested = Dir(), t.made, False
    return _none(nargout)


@bi("rewriteDirectory")
def rewritedirectory_(nargout, t):
    """rewriteDirectory(t): the tags as they are now into the current directory, which is in the file already"""
    t = _tiff(t, "rewriteDirectory")
    t.writable("rewriteDirectory")
    if t.dir.at is None:
        raise _err("rewriteDirectory: the current directory isn't in the file yet: writeDirectory and close write it.")
    t.rewrite()
    return _none(nargout)


# ------------------------------------------------------------------ strips and tiles


@bs("isTiled")
def istiled_(t):
    """isTiled(t): whether the image is stored in tiles"""
    return 322 in _tiff(t, "isTiled").dir.tags


@bs("numberOfStrips")
def numberofstrips_(t):
    """numberOfStrips(t): of all planes together"""
    return float(_tiff(t, "numberOfStrips").grid("numberOfStrips", False).n)


@bs("numberOfTiles")
def numberoftiles_(t):
    """numberOfTiles(t): of all planes together"""
    return float(_tiff(t, "numberOfTiles").grid("numberOfTiles", True).n)


def _plane(g, plane, name):
    if not g.planar:
        if plane is not None:
            raise _err("%s: a plane is given only for an image in separate planes." % name)
        return 0
    if plane is None:
        raise _err("%s: the image is in separate planes: which one is needed." % name)
    p = _whole(plane, name, "the plane")[0]
    if not 1 <= p <= g.spp:
        raise _err("%s: the image has %d planes." % (name, g.spp))
    return (p - 1) * g.plane


def _inside(x, n):
    return min(max(x, 1), n) - 1


@bs("computeStrip")
def computestrip_(t, row, plane=None):
    """computeStrip(t, row, plane): the number of the strip with that row; a row outside the image is taken to its edge"""
    g = _tiff(t, "computeStrip").grid("computeStrip", False)
    return float(_plane(g, plane, "computeStrip") + _inside(_whole(row, "computeStrip", "the row")[0], g.h) // g.ch + 1)


@bs("computeTile")
def computetile_(t, coord, plane=None):
    """computeTile(t, [row col], plane): the number of the tile with that pixel; one outside the image is taken to its edge"""
    g = _tiff(t, "computeTile").grid("computeTile", True)
    r, c = _whole(coord, "computeTile", "the pixel, [row col],", 2)
    return float(_plane(g, plane, "computeTile") + _inside(r, g.h) // g.ch * g.across + _inside(c, g.w) // g.cw + 1)


def _chunk(g, number, name):
    k = _whole(number, name, "the number of the %s" % ("tile" if g.tiled else "strip"))[0]
    if not 1 <= k <= g.n:
        raise _err("%s: the image has %d %s." % (name, g.n, "tiles" if g.tiled else "strips"))
    return k - 1


def _out(g, a, nargout, name):
    """image data as the outputs: one array, or Y, Cb and Cr"""
    if g.photo == 6:
        if nargout != 3:
            raise refuse("%s: YCbCr data in %d output%s, instead of [Y, Cb, Cr]," % (name, max(nargout, 1), "" if nargout < 2 else "s"))
        return [_value(x) for x in (a if g.sub else [a[:, :, k] for k in range(3)])]
    if nargout > 1:
        raise _err("%s: only a YCbCr image has three outputs." % name)
    return _value(a[:, :, 0] if a.shape[2] == 1 else a)


@overload(Tiff, "read")
def read_(nargout, t):
    """read(t): the whole image; [Y, Cb, Cr] = read(t) for a YCbCr image"""
    g = _tiff(t, "read").grid("read")
    return _out(g, g.image(), nargout, "read")


def _part(nargout, t, number, name, tiled):
    g = _tiff(t, name).grid(name, tiled)
    k = _chunk(g, number, name)
    if g.planar and g.photo == 6:
        raise refuse("%s: a YCbCr image in separate planes" % name)
    return _out(g, g.seen(k), nargout, name)


@bi("readEncodedStrip")
def readencodedstrip_(nargout, t, number):
    """readEncodedStrip(t, n): the n-th strip, without what lies below the image"""
    return _part(nargout, t, number, "readEncodedStrip", False)


@bi("readEncodedTile")
def readencodedtile_(nargout, t, number):
    """readEncodedTile(t, n): the n-th tile, without what lies outside the image"""
    return _part(nargout, t, number, "readEncodedTile", True)


# ------------------------------------------------------------------ writing


def _ready(t, name):
    """the image's layout, checked with the tables of what goes together"""
    t = _tiff(t, name)
    t.writable(name)
    for k in (257, 256, 262):
        if k not in t.dir.tags:
            raise _err("%s: the tag %s must be set first." % (name, TAGS[k][0]))
    g = t.grid(name)
    bits, least = PIXELS.get(g.photo, ((), 0))
    if g.bits not in bits or g.photo in (3, 4) and g.spp != 1 or g.spp < least or g.photo not in (0, 1) and g.fmt == 2:
        raise _err("%s: %d samples per pixel of %d bits don't go with this Photometric (%d) and SampleFormat (%d)." % (name, g.spp, g.bits, g.photo, g.fmt))
    return t, g


def _samples(g, v, name, flat=False):
    """image data as rows by columns by samples (flat: by columns only), of the class that the tags say"""
    want = {"bool": "logical", "f4": "single", "f8": "double"}.get(g.kind) or ("u" if g.kind[0] == "u" else "") + "int%d" % g.bits
    if _istext(v) or not _m._isnumlike(v) or type(v) is Sparse or _m.class_(v) != want or _m._arr(v).dtype.kind == "c":
        raise _err("%s: with these values of BitsPerSample and SampleFormat the image data must be real, and of class %s." % (name, want))
    a = _m._arr(v).T
    if a.ndim > (2 if flat else 3):
        raise _err("%s: the image data has too many dimensions." % name)
    return a if flat else a.reshape(a.shape + (1,)) if a.ndim == 2 else a


def _three(g, data, name, rows, cols):
    """Y, Cb and Cr of rows by cols pixels, or an error: as [Y, Cb, Cr], or without subsampling as one array"""
    if len(data) != 3:
        raise refuse("%s: YCbCr data in one array, instead of Y, Cb and Cr," % name)
    a = [_samples(g, x, name, True) for x in data]
    sh, sv = g.sub or (1, 1)
    small = (-(-rows // sv), -(-cols // sh))
    if a[0].shape != (rows, cols) or a[1].shape != small or a[2].shape != small:
        raise _err("%s: Y must be %d-by-%d here, and Cb and Cr %d-by-%d." % (name, rows, cols, small[0], small[1]))
    return a if g.sub else np.concatenate([x.reshape(x.shape + (1,)) for x in a], axis=2)


def _filled(a, rows, cols):
    """a with zeros after it, up to rows by cols"""
    if a.shape[:2] == (rows, cols):
        return a
    out = np.zeros((rows, cols) + a.shape[2:], dtype=a.dtype)
    out[:a.shape[0], :a.shape[1]] = a
    return out


def _store(g, i, a, level):
    """one strip or tile, filled up to its size in the file"""
    rows, cols = g.box(i)[3:5]
    if g.sub:
        sh, sv = g.sub
        a = [_filled(a[0], rows, cols)] + [_filled(x, -(-rows // sv), -(-cols // sh)) for x in a[1:]]
    else:
        a = _filled(a, rows, cols)
    g.put(i, a, level)


@overload(Tiff, "write")
def write_(nargout, t, data, *more):
    """write(t, A), or write(t, Y, Cb, Cr): the whole image, in the strips or tiles that the tags describe"""
    t, g = _ready(t, "write")
    if g.photo == 6:
        a = _three(g, (data,) + more, "write", g.h, g.w)
    else:
        if more:
            raise _err("write: only a YCbCr image is written from three arrays.")
        a = _samples(g, data, "write")
        if a.shape != (g.h, g.w, g.spp):
            raise _err("write: the tags describe an image of %d-by-%d-by-%d, and the data is %s." % (g.h, g.w, g.spp, "-by-".join(str(n) for n in a.shape)))
    if t.dir.sizes is not None and any(t.dir.sizes) and t.one(259, 1) != 1:
        raise _err("write: image data that is there already can be written again only when it is not compressed.")
    for i in range(g.n):
        p, r, c, _, _, rows, cols = g.box(i)
        if g.sub:
            sh, sv = g.sub
            x = [a[0][r:r + rows, c:c + cols]] + [b[r // sv:r // sv - (-rows // sv), c // sh:c // sh - (-cols // sh)] for b in a[1:]]
        else:
            x = a[r:r + rows, c:c + cols, p:p + 1] if g.planar else a[r:r + rows, c:c + cols]
        _store(g, i, x, t.level)
    return _none(nargout)


def _write_part(nargout, t, number, data, name, tiled):
    t, g = _ready(t, name)
    if g.tiled != tiled:
        raise _err("%s: the image is stored in %s." % (name, "tiles" if g.tiled else "strips"))
    i = _chunk(g, number, name)
    word = "tile" if tiled else "strip"
    rows, cols, seen, across = g.box(i)[3:7]
    if g.photo == 6:
        if g.planar:
            raise refuse("%s: a YCbCr image in separate planes" % name)
        first = _m._arr(data[0]).T.shape if _m._isnumlike(data[0]) else ()
        a = _three(g, data, name, *((seen, across) if first == (seen, across) else (rows, cols)))
    else:
        if len(data) != 1:
            raise _err("%s: only a YCbCr image is written from three arrays." % name)
        a = _samples(g, data[0], name)
        if a.shape[2] != g.each or a.shape[1] != cols:
            raise refuse("%s: data of %d columns and %d samples per pixel for a %s of %d columns and %d samples" % (name, a.shape[1], a.shape[2], word, cols, g.each))
        if a.shape[0] > g.ch:
            _m.warning_("%s: the data has more rows than the %s: those after row %d are left out." % (name, word, g.ch))
        a = a[:rows]
    _store(g, i, a, t.level)
    return _none(nargout)


@bi("writeEncodedStrip")
def writeencodedstrip_(nargout, t, number, *data):
    """writeEncodedStrip(t, n, A), or (t, n, Y, Cb, Cr): the n-th strip; missing rows are filled with zeros"""
    if not data:
        raise _err("Not enough input arguments.", "MATLAB:minrhs")
    return _write_part(nargout, t, number, data, "writeEncodedStrip", False)


@bi("writeEncodedTile")
def writeencodedtile_(nargout, t, number, *data):
    """writeEncodedTile(t, n, A), or (t, n, Y, Cb, Cr): the n-th tile; missing rows are filled with zeros"""
    if not data:
        raise _err("Not enough input arguments.", "MATLAB:minrhs")
    return _write_part(nargout, t, number, data, "writeEncodedTile", True)


# ------------------------------------------------------------------ as red, green, blue and alpha


def _rgba(nargout, t, g, a, name):
    """image data as uint8 colors and alpha, where that needs no rounding"""
    extra = [int(x) for x in t.file.values(t.dir, 338)] if 338 in t.dir.tags else []
    usual = 3 if g.photo == 2 else 1
    if (g.photo not in (0, 1, 2, 3) or g.fmt != 1 or g.bits not in ((1, 8) if g.photo < 2 else (8,)) or t.one(274, 1) != 1
            or not (g.spp == usual or g.spp == usual + 1 and extra == [1] and usual == 3)):
        raise refuse("%s: an image of these tags (only 8-bit gray, palette and RGB images, the last also with associated alpha, "
                     "and 1-bit ones, all of the orientation TopLeft)" % name)
    alpha = a[:, :, 3] if g.spp == 4 else np.full(a.shape[:2], 255, dtype=np.uint8)
    if g.photo == 2:
        rgb = a[:, :, :3]
    elif g.photo == 3:
        m = t.file.values(t.dir, 320) if 320 in t.dir.tags else []
        if len(m) != 768:
            raise damaged()
        if any(x % 257 for x in m):
            raise refuse("%s: a color map with colors between those of 8 bits" % name)
        rgb = np.array([x // 257 for x in m], dtype=np.uint8).reshape((3, 256)).T[a[:, :, 0].astype(np.int64)]
    else:
        y = a[:, :, 0].astype(np.int64) * (255 if g.bits == 1 else 1)
        y = (255 - y if g.photo == 0 else y).astype(np.uint8)
        rgb = np.concatenate([y.reshape(y.shape + (1,))] * 3, axis=2)
    return [_value(rgb), _value(alpha)] if nargout > 1 else _value(rgb)


def _rgba_part(nargout, t, g, name, i):
    if g.planar:
        raise refuse("%s: an image in separate planes" % name)
    return _rgba(nargout, t, g, g.seen(i), name) if g.photo != 6 else _rgba(nargout, t, g, None, name)


@bi("readRGBAImage")
def readrgbaimage_(nargout, t):
    """[RGB, alpha] = readRGBAImage(t): the image as uint8 colors, whatever its Photometric, and its alpha (255 without one)"""
    g = _tiff(t, "readRGBAImage").grid("readRGBAImage")
    return _rgba(nargout, t, g, None if g.photo == 6 else g.image(), "readRGBAImage")


@bi("readRGBAStrip")
def readrgbastrip_(nargout, t, row):
    """[RGB, alpha] = readRGBAStrip(t, row): the strip with that row, as readRGBAImage gives it"""
    g = _tiff(t, "readRGBAStrip").grid("readRGBAStrip", False)
    r = _whole(row, "readRGBAStrip", "the row")[0]
    if not 1 <= r <= g.h:
        raise _err("readRGBAStrip: the image has %d rows." % g.h)
    return _rgba_part(nargout, t, g, "readRGBAStrip", (r - 1) // g.ch)


@bi("readRGBATile")
def readrgbatile_(nargout, t, row, col):
    """[RGB, alpha] = readRGBATile(t, row, col): the tile with that pixel, as readRGBAImage gives it"""
    g = _tiff(t, "readRGBATile").grid("readRGBATile", True)
    r, c = _whole(row, "readRGBATile", "the row")[0], _whole(col, "readRGBATile", "the column")[0]
    if not (1 <= r <= g.h and 1 <= c <= g.w):
        raise _err("readRGBATile: the image has %d rows and %d columns." % (g.h, g.w))
    return _rgba_part(nargout, t, g, "readRGBATile", (r - 1) // g.ch * g.across + (c - 1) // g.cw)
