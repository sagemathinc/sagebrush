"""Colors and colormaps: hex2rgb, rgb2hex, validatecolor, orderedcolors, brighten, cmunique, rgbplot, linestyleorder,
theme, colormaplist and the maps flag, prism, sky, abyss and nebula (lib/_matlab_fn/__init__.py: a file for each area,
loaded at its first call).

The rules are those of each function's documentation page; what a page leaves open is refused, or is our own choice and
said to be so in catalog/matlab/colors.json.  sky, abyss and nebula are published as pictures only: the maps here are
Sagebrush's own, chosen for the colors their names suggest, not measured from the pictures.
"""

import numpy as np

import _matlab as _m
from _matlab import Cell, Char, Str, StrArr, _arr, _box, _contig, _err, _istext, _numel, _strarr, _text
from _matlab_fn import bi, bs

_HEXDIGITS = frozenset("0123456789abcdefABCDEF")
_FULL = {"uint8": 255, "uint16": 65535}


def _plot():
    import _matlab_plot
    return _matlab_plot


def _shape(v):
    """a value's size in MATLAB's order"""
    return tuple(v.shape) if type(v) in (StrArr, Cell) else tuple(_arr(v).shape[::-1])


def _is_text(v):
    return type(v) in (Char, Str, StrArr)


def _words(v, who):
    """(the texts, the size) of a char vector, a string array or a cell array of char vectors"""
    if type(v) is Char:
        if v.a.ndim != 2 or v.a.shape[1] != 1:
            raise _err("%s: a character array must be one row; use a string array for several colors." % who)
        return [_text(v)], (1, 1)
    if type(v) is Str:
        words, size = [v.s], (1, 1)
    elif type(v) is StrArr:
        words, size = list(v.a), tuple(v.shape)
    else:
        if not all(type(e) in (Char, Str) for e in v.a):
            raise _err("%s: each cell must contain the text of one color." % who)
        words, size = [_text(e) for e in v.a], tuple(v.shape)
    if any(w is None for w in words):
        raise _err("%s: a missing string is not a color." % who)
    return words, size


def _hex_bytes(t):
    """the (red, green, blue) bytes of '#RRGGBB' or '#RGB', or None"""
    if len(t) not in (4, 7) or t[0] != "#" or not all(c in _HEXDIGITS for c in t[1:]):
        return None
    d = t[1:] if len(t) == 7 else "".join(c + c for c in t[1:])
    return tuple(int(d[k:k + 2], 16) for k in (0, 2, 4))


def _option(who, name, args):
    """the value of the one name-value argument a function has, or None"""
    if not args:
        return None
    if len(args) != 2 or not _istext(args[0]) or _text(args[0]).lower() != name.lower():
        raise _err("%s: the only option is %s, given as a name and a value." % (who, name))
    return args[1]


def _rows(v, who, what="a colormap"):
    """a colormap argument, an m-by-3 real floating-point matrix within [0, 1], as its three stored columns"""
    if _is_text(v) or not _m._isnumlike(v) or _arr(v).dtype.kind != "f":
        raise _err("%s: %s must be a double or single matrix with three columns." % (who, what))
    a = _arr(v)
    if a.ndim != 2 or a.shape[0] != 3:
        raise _err("%s: %s must be a matrix with three columns." % (who, what))
    if a.size and not bool(np.all((a >= 0) & (a <= 1))):
        raise _err("%s: the values of %s must be between 0 and 1." % (who, what))
    return a


# ------------------------------------------------------------------ color codes and names


@bs("hex2rgb")
def hex2rgb_(codes, *options):
    """'#RRGGBB' and '#RGB' codes as RGB triplets: m-by-3 for a vector, m-by-n-by-3 for a matrix of codes"""
    if not _is_text(codes) and type(codes) is not Cell:
        raise _err("hex2rgb: the color codes must be a string array, a character vector or a cell array of character vectors.")
    words, size = _words(codes, "hex2rgb")
    if len(size) > 2:
        raise _err("hex2rgb: the array of color codes must have at most two dimensions.")
    kind = _option("hex2rgb", "OutputType", options)
    kind = "double" if kind is None else _text(kind).lower() if _istext(kind) else ""
    if kind not in ("double", "single", "uint8", "uint16"):
        raise _err("hex2rgb: OutputType must be \"double\", \"single\", \"uint8\" or \"uint16\".")
    out = []
    for w in words:
        c = _hex_bytes(w)
        if c is None:
            raise _err("hex2rgb: '%s' is not a hexadecimal color code: '#' and three or six digits from 0 to F." % w)
        out.append(c)
    a = np.array(out, dtype=np.float64).reshape((len(out), 3)).T
    if kind == "uint8":
        a = a.astype(np.uint8)
    elif kind == "uint16":
        a = (a * 257).astype(np.uint16)  # (65535 = 255*257)
    else:
        a = a / 255
        if kind == "single":
            a = a.astype(np.float32)
    # (stored with the axes reversed: colors last in MATLAB, first here)
    return _box(_contig(a if 1 in size else a.reshape((3, size[1], size[0]))))


@bs("rgb2hex")
def rgb2hex_(rgb, *options):
    """RGB triplets (m-by-3, or an m-by-n-by-3 image) as '#RRGGBB' strings, or '#RGB' with Shorthand=true"""
    if _is_text(rgb) or not _m._isnumlike(rgb):
        raise _err("rgb2hex: the RGB values must be numeric.")
    a = _arr(rgb)
    cls = _m.class_(rgb)
    if cls not in ("double", "single", "uint8", "uint16") or a.dtype.kind == "c":
        raise _err("rgb2hex: the RGB values must be real, of class double, single, uint8 or uint16.")
    if a.ndim not in (2, 3) or a.shape[0] != 3:
        raise _err("rgb2hex: the RGB values must be an m-by-3 matrix or an m-by-n-by-3 array.")
    tf = _option("rgb2hex", "Shorthand", options)
    if tf is not None and (_is_text(tf) or not _m._isnumlike(tf) or _numel(tf) != 1 or _arr(tf).reshape(-1)[0] not in (0, 1)):
        raise _err("rgb2hex: Shorthand must be true or false.")
    short = tf is not None and bool(_arr(tf).reshape(-1)[0])
    if a.dtype.kind == "f":
        if a.size and not bool(np.all((a >= 0) & (a <= 1))):
            raise _err("rgb2hex: double and single RGB values must be between 0 and 1.")
        b = a * 255
    else:
        b = a.astype(np.float64) / (_FULL[cls] // 255)
    b = np.floor(b + 0.5)  # (a half goes up)
    if short:
        # (the nearest multiple of 17, the byte a repeated digit stands for)
        b = np.floor(b / 17 + 0.5)
    r, g, bl = ([int(x) for x in b[k].reshape(-1).tolist()] for k in range(3))
    form = "#%X%X%X" if short else "#%02X%02X%02X"
    size = (a.shape[1], 1) if a.ndim == 2 else (a.shape[2], a.shape[1])
    return _strarr([form % t for t in zip(r, g, bl)], size)


@bs("validatecolor")
def validatecolor_(colors, size=None):
    """the RGB triplets of a color, or with 'multiple' of any number of colors; an error if one isn't a color"""
    many = "one" if size is None else _text(size).lower() if _istext(size) else ""
    if many not in ("one", "multiple"):
        raise _err("validatecolor: the size option must be 'one' or 'multiple'.")
    if _is_text(colors) or type(colors) is Cell:
        words, sz = _words(colors, "validatecolor")
        if len(sz) > 2 or words and 1 not in sz:
            raise _err("validatecolor: an array of color names must be a vector.")
        named, out = _plot()._NAMED, []
        for w in words:
            c = _hex_bytes(w)
            c = tuple(x / 255 for x in c) if c is not None else named.get(w.lower())
            if c is None:
                raise _err("validatecolor: '%s' is not a color. A color is one of the names red, green, blue, cyan, magenta, yellow, black "
                           "and white (or r, g, b, c, m, y, k, w), or '#' and three or six hexadecimal digits." % w)
            out.append(c)
        a = np.array(out, dtype=np.float64).reshape((len(out), 3)).T
    else:
        if not _m._isnumlike(colors) or type(colors) is bool or _arr(colors).dtype.kind not in "fiu":
            raise _err("validatecolor: a color must be an RGB triplet, a name or a hexadecimal color code.")
        a, cls = _arr(colors), _m.class_(colors)
        if a.ndim != 2 or a.shape[0] != 3:
            raise _err("validatecolor: RGB triplets must be a matrix with three columns.")
        if a.dtype.kind != "f":
            if cls not in _FULL:
                raise _err("validatecolor: RGB triplets of class %s are not supported in Sagebrush (double, single, uint8 and uint16 are)." % cls)
            a = a.astype(np.float64) / _FULL[cls]
        elif a.size and not bool(np.all((a >= 0) & (a <= 1))):
            raise _err("validatecolor: double and single RGB values must be between 0 and 1.")
        a = a.astype(np.float64)
    if many == "one" and a.shape[1] != 1:
        raise _err("validatecolor: specify one color, or use the option 'multiple'.")
    return _box(_contig(a))


@bs("fliplightness")
def fliplightness_(colors):
    """refused: the page gives neither the color space nor how the lightness changes"""
    raise _err("fliplightness is not supported in Sagebrush: its documentation gives neither the color space nor the rule for the new "
               "lightness. Choose the colors for a dark background yourself, for example with rgb2hsv and hsv2rgb.")


# ------------------------------------------------------------------ palettes

_PICTURED = ("gem12", "glow", "glow12", "sail", "meadow", "dye", "earth")
# (the values that orderedcolors's page prints)
_REEF = ((0.866, 0.329, 0.0), (0.329, 0.713, 1.0), (0.066, 0.443, 0.745), (0.996, 0.564, 0.262), (0.454, 0.921, 0.854), (0.0, 0.639, 0.639))


@bs("orderedcolors")
def orderedcolors_(name):
    """the RGB triplets of a color palette by name, a row for each color"""
    w = _text(name).lower() if _istext(name) else None
    if w == "gem":
        rows = _plot().COLOR_ORDER  # (the axes' colors here, those of releases before R2025a: design/matlab.md)
    elif w == "reef":
        rows = _REEF
    elif w in _PICTURED:
        raise _err("The color palette \"%s\" is not supported in Sagebrush: its colors are published only as a picture. \"gem\" and \"reef\" "
                   "are available." % w)
    else:
        raise _err("orderedcolors: the palette must be \"gem\", \"gem12\", \"glow\", \"glow12\", \"sail\", \"reef\", \"meadow\", \"dye\" or \"earth\".")
    return _box(_contig(np.array(rows, dtype=np.float64).T))


# ------------------------------------------------------------------ colormaps

_CYCLES = {
    "flag": ((1, 0, 0), (1, 1, 1), (0, 0, 1), (0, 0, 0)),
    "prism": ((1, 0, 0), (1, 0.5, 0), (1, 1, 0), (0, 1, 0), (0, 0, 1), (2 / 3, 0, 1)),
}
# (our own: evenly spaced colors, linear between them)
_STOPS = {
    "sky": ((0.92, 0.96, 1.0), (0.48, 0.72, 0.94), (0.04, 0.38, 0.72)),
    "abyss": ((0.02, 0.02, 0.12), (0.05, 0.12, 0.38), (0.10, 0.32, 0.65), (0.35, 0.62, 0.85), (0.80, 0.92, 0.97)),
    "nebula": ((0.10, 0.08, 0.35), (0.40, 0.15, 0.60), (0.75, 0.30, 0.65), (0.95, 0.60, 0.60), (1.0, 0.90, 0.75)),
}


def _count(name, args):
    if not args:
        return _plot()._map_length()
    v = args[0]
    ok = not _is_text(v) and _m._isnumlike(v) and _numel(v) == 1 and _arr(v).dtype.kind != "c"
    x = float(_arr(v).reshape(-1)[0]) if ok else -1.0
    if not 0 <= x < float("inf") or x != int(x):
        raise _err("%s: the number of colors must be a nonnegative integer." % name)
    return int(x)


def _map(name, args):
    m = _count(name, args)
    if name in _CYCLES:
        c = _CYCLES[name]
        rows = [c[k % len(c)] for k in range(m)]
    else:
        rows = _plot()._interp_stops(_STOPS[name], m)
    return _m._unmat(np.array(rows, dtype=np.float64).reshape((m, 3)))


@bs("flag")
def flag_(*m):
    """the colormap that repeats red, white, blue and black"""
    return _map("flag", _one("flag", m))


@bs("prism")
def prism_(*m):
    """the colormap that repeats red, orange, yellow, green, blue and violet"""
    return _map("prism", _one("prism", m))


@bs("sky")
def sky_(*m):
    """a colormap from pale to deep blue (Sagebrush's own colors)"""
    return _map("sky", _one("sky", m))


@bs("abyss")
def abyss_(*m):
    """a colormap from near black through blue to pale blue (Sagebrush's own colors)"""
    return _map("abyss", _one("abyss", m))


@bs("nebula")
def nebula_(*m):
    """a colormap from dark violet through pink to a pale yellow (Sagebrush's own colors)"""
    return _map("nebula", _one("nebula", m))


def _one(name, args):
    if len(args) > 1:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    return args


@bs("colorcube")
def colorcube_(*m):
    """refused: which colors it has, and in which order, isn't documented"""
    raise _err("colorcube is not supported in Sagebrush: which colors the map has, and in which order, is not documented. prism, flag, hsv and "
               "turbo are available.")


@bs("colormaplist")
def colormaplist_():
    """the names of MATLAB's colormaps, a string column"""
    names = ("parula turbo hsv hot cool spring summer autumn winter gray bone copper pink sky abyss nebula jet lines colorcube prism flag").split()
    return StrArr(names, (len(names), 1))


@bi("brighten")
def brighten_(nargout, *args):
    """a colormap to the power 1-beta (beta > 0, brighter) or 1/(1+beta) (darker): the current figure's, or a given one"""
    P = _plot()
    if not 1 <= len(args) <= 2:
        raise _err("brighten takes beta, or a colormap or figure and beta.")
    beta = args[-1]
    if _is_text(beta) or not _m._isnumlike(beta) or _numel(beta) != 1 or _arr(beta).dtype.kind == "c" or not abs(float(_arr(beta).reshape(-1)[0])) <= 1:
        raise _err("brighten: beta must be a real number from -1 to 1.")
    b = float(_arr(beta).reshape(-1)[0])
    fig = None
    if len(args) == 2 and not isinstance(args[0], P.Figure):
        a = _rows(args[0], "brighten")
    else:
        if len(args) == 2:
            fig = args[0]
            fig.check_valid()
            if not nargout:
                raise _err("brighten(f, beta) without an output is not supported in Sagebrush: it also changes the colors of the axes and labels, "
                           "by a rule that is not documented. Use colormap(f, brighten(f, beta)) for the colormap alone.")
        else:
            fig = P._current_figure() if nargout else P.gcf()
        c = getattr(fig, "colormap", None)
        a = _rows(c if c is not None else P.colormap_values("parula", 256), "brighten", "the figure's colormap")
    if b == -1:
        r = (a == 1).astype(a.dtype)  # (the power Inf)
    else:
        r = (a ** (1 - b if b > 0 else 1 / (1 + b))).astype(a.dtype)
    r = _box(_contig(r))
    if nargout:
        return r
    P.colormap_(0, [P.gcf(), r])
    return _m.NOVAL


@bi("spinmap")
def spinmap_(nargout, *args):
    """refused: an animation, and which colormap it leaves isn't documented"""
    raise _err("spinmap is not supported in Sagebrush: it animates a figure's colormap, and figures here are still pictures. "
               "colormap(circshift(colormap, n)) turns the colormap by n rows.")


@bi("rgbplot")
def rgbplot_(nargout, cmap):
    """a colormap's red, green and blue values as three lines, over the row numbers"""
    if nargout:
        raise _err("Too many output arguments.", "MATLAB:TooManyOutputs")
    a = _rows(cmap, "rgbplot").astype(np.float64)
    x = _box(np.arange(1, a.shape[1] + 1, dtype=np.float64).reshape((1, -1)))
    args = []
    for k, c in enumerate("rgb"):
        args += [x, _box(_contig(a[k:k + 1])), Char(c)]
    _plot().call("plot", 0, args)
    return _m.NOVAL


def _pack(planes):
    """(the distinct triples of three flat arrays in ascending order as a k-by-3 array, each element's place among them)"""
    key = None
    for p in planes:
        _, inv = np.unique(p, return_inverse=True)
        inv = np.asarray(inv).reshape(-1).astype(np.float64)
        key = inv if key is None else key * (inv.max() + 1) + inv
        _, at = np.unique(key, return_inverse=True)
        key = np.asarray(at).reshape(-1).astype(np.float64)
    _, first = np.unique(key, return_index=True)
    return np.stack([p[first] for p in planes], axis=1), key


@bi("cmunique")
def cmunique_(nargout, image, *cmap):
    """an indexed, truecolor or grayscale image as an indexed one whose colormap has each of the image's colors once"""
    if len(cmap) > 1:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    cls = None if _is_text(image) or not _m._isnumlike(image) else _m.class_(image)
    if cls not in ("double", "uint8", "uint16") or _arr(image).dtype.kind == "c":
        raise _err("cmunique: the image must be real, of class double, uint8 or uint16.")
    a = _arr(image)
    rgb = not cmap and a.ndim == 3 and a.shape[0] == 3
    if a.ndim != 2 and not rgb:
        raise _err("cmunique: the image must be a matrix" + (" of colormap indices." if cmap else " or an m-by-n-by-3 array."))
    size = a.shape[1:] if rgb else a.shape
    if cmap:
        table = _rows(cmap[0], "cmunique").astype(np.float64)
        x = a.reshape(-1).astype(np.float64) - (1 if cls == "double" else 0)  # (integer classes count from 0)
        if x.size and not bool(np.all((x >= 0) & (x < table.shape[1]) & (x == np.floor(x)))):
            raise _err("cmunique: the image has an element that is not the index of a row of the colormap.")
        x = x.astype(np.int64)
        planes = [table[k][x] for k in range(3)]
    else:
        v = a.astype(np.float64) / _FULL.get(cls, 1)
        if v.size and not bool(np.all((v >= 0) & (v <= 1))):
            raise _err("cmunique: the values of a double image must be between 0 and 1.")
        planes = [(v[k] if rgb else v).reshape(-1) for k in range(3)]
    if planes[0].size:
        colors, at = _pack(planes)
    else:
        colors, at = np.zeros((0, 3)), planes[0]
    y = at.astype(np.uint8) if len(colors) <= 256 else at + 1
    return [_box(_contig(y.reshape(size))), _m._unmat(colors)]


# ------------------------------------------------------------------ the figure's line styles and theme

_MIXED = {"mixedstyles": ("-", "--", "-.", ":"), "mixedmarkers": ("-o", "-*", "-^", "-x", "-s", "-p", "-d")}


@bi("linestyleorder")
def linestyleorder_(nargout, *args):
    """the line styles that the lines of a figure's or an axes' plots take in turn, set or (with an output) returned"""
    P = _plot()
    args, target = list(args), None
    if args and isinstance(args[0], (P.Axes, P.Figure)):
        target = args.pop(0)
        target.check_valid()
    if len(args) > 2:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    if not args:
        ax = target if isinstance(target, P.Axes) else P._current_axes(target) if target is not None else P.gca()
        kept = getattr(target, "line_styles", None)
        v = ax.props["LineStyleOrder"] if ax is not None else kept[0] if kept is not None else Char("-")
        return _style_cell(v)
    v = args[0]
    if not _is_text(v) and type(v) is not Cell:
        raise _err("linestyleorder: the line styles must be a string array or a cell array of character vectors.")
    if _istext(v) and _text(v).lower() in _MIXED:
        names = _MIXED[_text(v).lower()]
        v = StrArr(list(names), (1, len(names)))
    P._line_styles(v)
    how = "withcolor" if len(args) < 2 else _text(args[1]).lower() if _istext(args[1]) else ""
    if how not in ("withcolor", "beforecolor", "aftercolor"):
        raise _err("linestyleorder: the cycling method must be \"withcolor\", \"beforecolor\" or \"aftercolor\".")
    v = _style_cell(v)
    if isinstance(target, P.Axes):
        axes = [target]
    else:
        # (the figure's: its axes', those it has and those made later)
        f = target if target is not None else P.gcf()
        axes, f.line_styles = f.axes(), (v, Char(how))
    for a in axes:
        a.mset("LineStyleCyclingMethod", Char(how))
        a.mset("LineStyleOrder", v)
    return v if nargout else _m.NOVAL


def _style_cell(v):
    words, size = _words(v, "linestyleorder")
    return Cell([Char(w) for w in words], size)


@bi("theme")
def theme_(nargout, *args):
    """a figure's theme, set or returned: \"light\", or \"auto\", which is light here"""
    P = _plot()
    args = list(args)
    figs = None
    if args and (isinstance(args[0], P.Figure) or type(args[0]) is _m.HandleArr):
        figs = list(_m._handles(args.pop(0)))
        for f in figs:
            if not isinstance(f, P.Figure):
                raise _err("theme: the target must be a figure or an array of figures.")
            f.check_valid()
    if len(args) > 1:
        raise _err("theme takes a figure and a theme.")
    if figs is None:
        figs = [P.gcf()]
    if args:
        new = P._theme(args[0], True)
        for f in figs:
            f.mset("Theme", new)
            if _istext(args[0]) and _text(args[0]).lower() == "auto":
                f.mset("ThemeMode", Char("auto"))
        if not nargout:
            return _m.NOVAL
    if len(figs) != 1:
        raise _err("theme: an output is the theme of one figure.")
    return figs[0].mget("Theme")
