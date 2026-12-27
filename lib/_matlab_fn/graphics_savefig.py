"""savefig, openfig, orient, hgexport and copygraphics (lib/_matlab_fn/__init__.py: a file for each area, loaded at its
first call).

A figure file of Sagebrush's is a line that names the format and then JSON: every graphics object of the figures, its
class by name, its properties and the few attributes lib/_matlab_plot.py keeps beside them, each value tagged with its
kind.  It holds data only: opening one makes objects of Sagebrush's own graphics classes and runs nothing from the file.
MATLAB's own FIG-files are another format, which isn't read or written."""

import base64
import importlib
import json
import math
import os
import re

import numpy as np

import _matlab as _m
import _matlab_plot as _p
from _matlab import _err, _istext, _text
from _matlab_fn import _paper, bi, bs

_MAGIC = "Sagebrush figure file, version 1\n"
_VERSIONS = ("-v7.3", "-v7", "-v6")
# (attributes that belong to the session, not to the figure)
_SKIP = ("valid", "dirty", "leaving", "seen")
_DTYPE = re.compile(r"[<>|=]?(b1|[iu][1248]|f[48]|c8|c16)")
# (the values of Python classes of the areas' own that a figure can hold: class and module.  Such a value's slots are
# saved, but for those whose name starts with _, which it makes again)
_VALUES = {"Categorical": "data_categorical", "Graph": "graphs_graph", "Digraph": "graphs_graph", "Polyshape": "geometry_polyshape",
           "Region": "geometry_polyshape"}
# (the figures openfig made of each file, for 'reuse')
_opened = {}


def _no_latex(name):
    if _m._latex[0]:
        raise _err("%s writes a file, and code in a LaTeX document can't write files. It works in a .m file or a notebook." % name)


def _figures(v, name):
    figs = _m._handles(v) if isinstance(v, _m.HandleObj) or type(v) is _m.HandleArr else []
    if not figs or not all(isinstance(f, _p.Figure) for f in figs):
        raise _err("%s: the first argument must be a figure%s." % (name, " or an array of figures" if name == "savefig" else ""))
    for f in figs:
        f.check_valid()
    return figs


# ------------------------------------------------------------------ a figure as data

def _slots(cls):
    return [k for c in cls.__mro__ for k in getattr(c, "__slots__", ()) if not k.startswith("__")]


def _interactions():
    from _matlab_fn.graphics_interactions import Interaction
    return {c.__name__: c for c in Interaction.__subclasses__()}


class _Writer:
    def __init__(self, figs):
        self.figs = figs
        self.at = {}
        self.objs = []
        self.tokens = []
        self.where = ""

    def ref(self, o):
        if o is _p._root:
            return ["root"]
        if not o.valid:
            return ["deleted", type(o).__name__, type(o).__module__]
        if not any(o.figure() is f for f in self.figs):
            raise _err("savefig: %s refers to a graphics object outside the figures being saved, which is not supported." % self.where)
        if id(o) not in self.at:
            self.at[id(o)] = len(self.objs)
            self.objs.append(o)
        return ["obj", self.at[id(o)]]

    def value(self, v):
        t = type(v)
        if v is None or t is bool or t is int or t is str:
            return v
        if t is float:
            return v if math.isfinite(v) else ["float", repr(v)]
        if t is complex:
            return ["complex", self.value(v.real), self.value(v.imag)]
        if isinstance(v, list) or t is tuple:
            t = list if t is not tuple else t
            return [t.__name__, [self.value(x) for x in v]]
        if t is dict:
            return ["dict", [[self.value(k), self.value(x)] for k, x in v.items()]]
        if t is np.ndarray or isinstance(v, np.generic):
            a = np.asarray(v)
            if not _DTYPE.fullmatch(a.dtype.str):
                raise _err("savefig: %s has a value of a class that is not supported in figure files." % self.where)
            return ["array" if t is np.ndarray else "element", a.dtype.str, list(a.shape),
                    base64.b64encode(np.ascontiguousarray(a).tobytes()).decode("ascii")]
        if t is _m.Char:
            return ["char", self.value(v.a)]
        if t is _m.Str:
            return ["string", self.value(v.s)]
        if t is _m.StrArr:
            return ["strings", [self.value(x) for x in v.a], list(v.shape)]
        if t is _m.Cell:
            return ["cell", [self.value(x) for x in v.a], list(v.shape)]
        if t is _m.Struct:
            return ["struct", list(v.fields), [[self.value(e[f]) for f in v.fields] for e in v.a], list(v.shape)]
        if t is _m.HandleArr:
            return ["handles", [self.value(x) for x in v.a], list(v.shape)]
        if isinstance(v, _p.GObj):
            return self.ref(v)
        if v is _p._LIGHT:
            return ["theme", "light"]
        if t is object:
            # (a mark that several objects share, as the bars of one call do: which ones share it is what counts)
            k = next((i for i, x in enumerate(self.tokens) if x is v), len(self.tokens))
            self.tokens[k:] = [v] if k == len(self.tokens) else self.tokens[k:]
            return ["token", k]
        if _VALUES.get(t.__name__) and t.__module__ == "_matlab_fn." + _VALUES[t.__name__]:
            return ["value", t.__name__, [[k, self.value(getattr(v, k))] for k in _slots(t) if not k.startswith("_")]]
        if t.__module__ == "_matlab_fn.graphics_interactions" and _interactions().get(t.__name__) is t:
            return ["interaction", t.__name__, [[k, self.value(x)] for k, x in v.props.items()]]
        what = "a function handle" if _m._iscallable(v) else "a sparse matrix" if t is _m.Sparse else "a value of class %s" % _m.class_(v)
        raise _err("savefig: %s is %s, which is not supported in figure files." % (self.where, what))

    def write(self):
        figs = [self.ref(f)[1] for f in self.figs]
        out = []
        # (self.objs grows as the objects' values name others)
        k = 0
        while k < len(self.objs):
            o = self.objs[k]
            attrs = {}
            # (in the order of their names, so that equal figures make equal files)
            for name, v in sorted(o.saved().items()):
                if name in _SKIP:
                    continue
                if name == "props":
                    attrs[name] = p = ["dict", []]
                    for q, x in v.items():
                        self.where = "the %s of %s" % (q, _a(o))
                        p[1].append([q, self.value(x)])
                    continue
                self.where = _a(o)
                attrs[name] = self.value(v)
            d = {"class": type(o).__name__, "module": type(o).__module__, "attrs": attrs}
            if isinstance(o, _p.Legend) and isinstance(o.parent, _p.Axes):
                # (the objects it has seen, kept there as their ids)
                d["seen"] = [self.ref(c)[1] for c in o.parent.kids("c") if id(c) in o.seen]
            out.append(d)
            k += 1
        links = []
        for axes, dim in _p._links:
            mine = [self.at[id(a)] for a in axes if a.valid and id(a) in self.at]
            if len(mine) > 1:
                links.append([mine, dim])
        return json.dumps({"figures": figs, "objects": out, "links": links}, separators=(",", ":"), allow_nan=False)


def _a(o):
    return ("an " if o.TYPE[0] in "aeiou" else "a ") + o.TYPE


class _Bad(Exception):
    pass


def _class(name, module):
    """a class of graphics objects by its name: one of ours, never anything else a file may name"""
    from _matlab_fn import TABLE
    if module.startswith("_matlab_fn.") and module[11:] in TABLE:
        __import__(module)
    for c in _p._gobj_classes(_p.GObj):
        if c.__name__ == name and c.__module__ == module and not issubclass(c, _p.Root):
            return c
    raise _Bad("it holds an object of a kind this version doesn't have")


def _blank(cls):
    o = cls.__new__(cls)
    _m.HandleObj.__init__(o)
    o.parent, o.children = None, []
    return o


class _Reader:
    def __init__(self, data):
        self.data = data
        self.tokens = {}
        self.objs = [_blank(_class(d["class"], d["module"])) for d in data["objects"]]

    def obj(self, k):
        if type(k) is not int or not 0 <= k < len(self.objs):
            raise _Bad("an object is missing")
        return self.objs[k]

    def value(self, v):
        if type(v) is not list:
            return v
        t = v[0]
        if t == "float":
            return float(v[1])
        if t == "complex":
            return complex(self.value(v[1]), self.value(v[2]))
        if t == "list" or t == "tuple":
            r = [self.value(x) for x in v[1]]
            return r if t == "list" else tuple(r)
        if t == "dict":
            return {self.value(k): self.value(x) for k, x in v[1]}
        if t == "array" or t == "element":
            if not _DTYPE.fullmatch(v[1]):
                raise _Bad("an array has an unknown class")
            a = np.frombuffer(base64.b64decode(v[3]), dtype=np.dtype(v[1])).reshape(tuple(v[2])).copy()
            return a if t == "array" else a[()]
        if t == "char":
            return _m.Char(self.value(v[1]))
        if t == "string":
            return _m.Str(self.value(v[1]))
        if t in ("strings", "cell", "handles"):
            cls = {"strings": _m.StrArr, "cell": _m.Cell, "handles": _m.HandleArr}[t]
            return cls(self.items(v[1], v[2]), tuple(v[2]))
        if t == "struct":
            return _m.Struct([dict(zip(v[1], (self.value(x) for x in e))) for e in self.checked(v[2], v[3])], tuple(v[3]), list(v[1]))
        if t == "obj":
            return self.obj(v[1])
        if t == "root":
            return _p._root
        if t == "theme" and v[1] == "light":
            return _p._LIGHT
        if t == "token":
            return self.tokens.setdefault(v[1], object())
        if t == "deleted":
            o = _blank(_class(v[1], v[2]))
            o.valid = False
            return o
        if t == "value" and v[1] in _VALUES:
            cls = getattr(importlib.import_module("_matlab_fn." + _VALUES[v[1]]), v[1])
            r = cls.__new__(cls)
            had = {k: self.value(x) for k, x in v[2]}
            names = _slots(cls)
            if set(had) != set(k for k in names if not k.startswith("_")):
                raise _Bad("a value of class %s is damaged" % v[1])
            for k in names:
                setattr(r, k, had.get(k))
            # (what a value makes for itself of what it is given)
            return r.copy() if hasattr(r, "copy") else r
        if t == "interaction":
            r = _interactions()[v[1]]()
            for k, x in v[2]:
                r.mset(k, self.value(x))
            return r
        raise _Bad("a value has an unknown kind")

    def checked(self, items, shape):
        if len(items) != math.prod(shape):
            raise _Bad("an array has the wrong number of elements")
        return items

    def items(self, items, shape):
        return [self.value(x) for x in self.checked(items, shape)]

    def read(self):
        for o, d in zip(self.objs, self.data["objects"]):
            for name, v in d["attrs"].items():
                # (never a method, nor one of Python's own names)
                if not name.isidentifier() or name.startswith("__") or name in _SKIP or callable(getattr(type(o), name, None)):
                    raise _Bad("an object has an unknown part")
                v = self.value(v)
                if name == "props" and type(v) is not dict or name == "children" and not (
                        type(v) is list and all(isinstance(c, _p.GObj) for c in v)):
                    raise _Bad("an object is damaged")
                setattr(o, name, v)
            if "props" not in d["attrs"]:
                raise _Bad("an object is damaged")
            if "seen" in d:
                o.seen = set(id(self.obj(k)) for k in d["seen"])
        for o in self.objs:
            for k, v in o.defaults().items():
                o.props.setdefault(k, v)
        for o in self.objs:
            o.copied()
        figs = [self.obj(k) for k in self.data["figures"]]
        if not figs or not all(isinstance(f, _p.Figure) for f in figs):
            raise _Bad("it holds no figure")
        links = [[[self.obj(k) for k in mine], str(dim)] for mine, dim in self.data["links"]]
        return figs, links


def _load(name, path):
    try:
        with open(path, "rb") as fh:
            data = fh.read()
    except OSError as e:
        raise _err("openfig: can't read %s: %s." % (name, e.strerror or "it cannot be opened"))
    if data[:6] == b"MATLAB":
        raise _err("openfig: %s was saved by MATLAB. Reading MATLAB's own FIG-files is not supported: Sagebrush opens those its savefig wrote." % name)
    magic = _MAGIC.encode("ascii")
    if data[:len(magic)] != magic:
        raise _err("openfig: %s is not a figure file of this version of Sagebrush." % name)
    try:
        return _Reader(json.loads(data[len(magic):].decode("ascii"))).read()
    except _Bad as e:
        raise _err("openfig: %s can't be opened: %s." % (name, e))
    except (ValueError, TypeError, KeyError, IndexError, AttributeError):
        raise _err("openfig: %s is damaged." % name)


# ------------------------------------------------------------------ the functions

@bs("savefig")
def savefig_(*args):
    """savefig(filename), savefig(fig, filename, version): figures saved to a .fig file that openfig opens again"""
    _no_latex("savefig")
    args = list(args)
    figs = None
    if args and not _istext(args[0]):
        figs = _figures(args.pop(0), "savefig")
    words = []
    for a in args:
        if not _istext(a) or type(a) is _m.StrArr:
            raise _err("savefig: the file name and the version must be text.")
        words.append(_text(a))
    name = words.pop(0) if words else "Untitled.fig"
    if len(words) > 1:
        raise _err("savefig: 'compact' and a version can't be used together, and only one version can be given.")
    if words and words[0].lower() == "compact":
        _m.warning_("savefig: 'compact' is what savefig does without it, and will be removed.")
    elif words and (words[0] not in _VERSIONS or figs is None):
        raise _err("savefig: the version is '-v7.3', '-v7' or '-v6', after a figure and a file name.")
    ext = os.path.splitext(name)[1]
    if not name or ext.lower() not in ("", ".fig"):
        raise _err("savefig writes .fig files only: '%s' has another extension." % name)
    text = _MAGIC + _Writer(figs or [_p.gcf()]).write()
    path = name if ext else name + ".fig"
    try:
        with open(path, "wb") as fh:
            fh.write(text.encode("ascii"))
    except OSError as e:
        raise _err("savefig: can't write %s: %s." % (path, e.strerror or "it cannot be opened"))


def _on_screen(f):
    """the figure moved, if some of it is off the screen, so that all of it is on it (its lower left corner at least)"""
    x, y, w, h = _p._vec(f.props["Position"])
    W, H = _p._vec(_p._root.props["ScreenSize"])[2:4]
    at = [max(1.0, min(x, W - w + 1)), max(1.0, min(y, H - h + 1))]
    if at != [x, y]:
        f.props["Position"] = _p._colvec(at + [w, h])


@bi("openfig")
def openfig_(nargout, filename, *options):
    """fig = openfig(filename, copies, visibility): the figures of a file savefig wrote, opened again"""
    if not _istext(filename) or type(filename) is _m.StrArr:
        raise _err("openfig: the file name must be text; other inputs are not supported.")
    name = _text(filename)
    given = {}
    for a in options:
        t = _text(a).lower() if _istext(a) else ""
        kind = "copies" if t in ("new", "reuse") else "visibility" if t in ("visible", "invisible") else None
        if kind is None or kind in given:
            raise _err("openfig: the options are 'new' or 'reuse', and 'visible' or 'invisible'.")
        given[kind] = t
    path = _m._data_file(name if name.lower().endswith(".fig") else name + ".fig")
    if path is None:
        raise _err("openfig: there is no figure file '%s'." % name)
    key = os.path.realpath(path)
    figs = _opened.get(key, []) if given.get("copies") == "reuse" else []
    if figs and all(f.valid for f in figs):
        for f in figs:
            _on_screen(f)
            _p._select(f)
    else:
        figs, links = _load(name, path)
        for f in figs:
            f.parent = _p._root
            if _text(f.props["IntegerHandle"]) == "on":
                f.props["Number"] = _p._free_number()
            _p._state["figs"].append(f)
            _p._select(f)
        _p._links.extend(links)
        _opened[key] = figs
    for f in figs:
        if "visibility" in given:
            f.props["Visible"] = _m.Char("on" if given["visibility"] == "visible" else "off")
        f.dirty = True
    return _p._harr(figs) if nargout else _m.NOVAL


@bi("orient")
def orient_(nargout, *args):
    """orient landscape, orient(fig, orientation): the page's orientation; or = orient(fig) says which it is"""
    args = list(args)
    f = None
    if args and not _istext(args[0]):
        f = _figures(args.pop(0), "orient")
        if len(f) != 1:
            raise _err("orient: the first argument must be one figure.")
        f = f[0]
    if len(args) > 1:
        raise _err("orient: the arguments are a figure and 'portrait', 'landscape' or 'tall'; Simulink models are not supported.")
    f = f or _p.gcf()
    now = _text(f.props["PaperOrientation"])
    manual = _text(f.props["PaperPositionMode"]) == "manual"
    if not args:
        if now == "portrait" and manual and all(abs(a - b) < 1e-9 for a, b in zip(_paper.position(f), _paper.filled(f))):
            return _m.Char("tall")
        return _m.Char(now)
    if nargout:
        raise _err("orient: too many output arguments: orient returns the orientation when none is given.", "MATLAB:maxlhs")
    t, to = _text(args[0]).lower(), None
    if t not in ("portrait", "landscape", "tall"):
        raise _err("orient: the orientation must be 'portrait', 'landscape' or 'tall'.")
    if t == "portrait" and manual:
        default = lambda k: _p._root.get_default("DefaultFigure" + k)
        if _text(f.props["PaperType"]) == _text(default("PaperType")).lower():
            at, turned = _p._vec(default("PaperPosition")), _text(default("PaperOrientation")).lower() == "landscape"
        else:
            at, turned = _paper.position(f), now == "landscape"
        to = [at[1], at[0], at[3], at[2]] if turned else at
    _paper.put(f, "PaperOrientation", _m.Char("landscape" if t == "landscape" else "portrait"))
    if to is not None:
        _paper.place(f, to)
    if t == "tall" or t == "landscape" and manual:
        _paper.place(f, _paper.filled(f))
    f.touch()
    return _m.NOVAL


def _run_lengths(b):
    """bytes for PostScript's RunLengthDecode filter: 257 - n and a byte for n of it (2 to 128), 0 and a byte for one,
    and 128 at the end"""
    ends = np.append(np.flatnonzero(b[1:] != b[:-1]) + 1, b.size)
    n = np.diff(np.append(0, ends))
    parts = (n + 127) // 128
    size = np.full(int(parts.sum()), 128)
    size[np.cumsum(parts) - 1] = n - 128 * (parts - 1)
    out = np.empty(2 * size.size + 1, dtype=np.uint8)
    out[0:-1:2] = np.where(size == 1, 0, 257 - size)
    out[1::2] = np.repeat(b[ends - 1], parts)
    out[-1] = 128
    return out.tobytes()


def _eps(svg, w, h):
    """an SVG of w by h pixels as an EPS file: a page of the same size (96 pixels to the inch, 72 points) with the picture
    drawn at three times the screen's resolution, each of its rows as its red, its green and its blue bytes"""
    import io
    import _png
    from _graphics import svg_png
    try:
        a = _png.read(io.BytesIO(svg_png(svg, 300, strict=True)))
    except (ValueError, NotImplementedError) as e:
        raise _err("hgexport: this figure's picture is not supported as EPS: %s" % e)
    H, W = a.shape[:2]
    rows = np.rint(a[:, :, :3] * 255).astype(np.uint8).transpose(0, 2, 1)
    pw, ph = w * 0.75, h * 0.75
    text = _run_lengths(rows.reshape(-1)).hex()
    return "\n".join([
        "%!PS-Adobe-3.0 EPSF-3.0", "%%%%BoundingBox: 0 0 %d %d" % (math.ceil(pw), math.ceil(ph)),
        "%%%%HiResBoundingBox: 0 0 %.6f %.6f" % (pw, ph), "%%Creator: Sagebrush", "%%LanguageLevel: 2", "%%Pages: 1",
        "%%EndComments", "%%Page: 1 1", "10 dict begin", "gsave", "%.6f %.6f scale" % (pw, ph),
        "/red %d string def /green %d string def /blue %d string def" % (W, W, W),
        # (one procedure, so that what the filters leave of the data is read before the file goes on)
        "/picture {", "/hex currentfile /ASCIIHexDecode filter def", "/rows hex /RunLengthDecode filter def",
        "%d %d 8 [%d 0 0 -%d 0 %d]" % (W, H, W, H, H),
        "{ rows red readstring pop } { rows green readstring pop } { rows blue readstring pop } true 3 colorimage",
        "rows flushfile hex flushfile", "} def", "picture"]
        + [text[i:i + 78] for i in range(0, len(text), 78)] + [">", "grestore", "end", "showpage", "%%EOF", ""])


@bs("hgexport")
def hgexport_(fig, filename):
    """hgexport(fig, filename): the figure's picture in an EPS file"""
    _no_latex("hgexport")
    figs = _figures(fig, "hgexport")
    if len(figs) != 1 or not _istext(filename) or type(filename) is _m.StrArr:
        raise _err("hgexport: the arguments must be a figure and a file name.")
    name = _text(filename)
    if name.lower() == "-clipboard":
        raise _err("hgexport: copying to the clipboard is not supported in Sagebrush.")
    if os.path.splitext(name)[1].lower() != ".eps":
        raise _err("hgexport writes EPS files: names without the extension .eps are not supported.")
    data = _eps(_p.figure_svg(figs[0]), *_p._fig_size(figs[0]))
    try:
        with open(name, "wb") as fh:
            fh.write(data.encode("ascii"))
    except OSError as e:
        raise _err("hgexport: can't write %s: %s." % (name, e.strerror or "it cannot be opened"))


@bs("copygraphics")
def copygraphics_(obj, *options):
    """copygraphics(obj): refused, as programs here have no clipboard to copy to"""
    raise _err("copygraphics is not supported in Sagebrush: a program here can't reach the clipboard, so nothing was copied. "
               "saveas(gcf, 'picture.svg') writes the figure to a file.")
