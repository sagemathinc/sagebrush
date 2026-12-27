"""copyobj, findall, gobjects, newplot, reset, linkprop, linkdata, refreshdata, rotate, hggroup, hgtransform,
makehgtform, guidata and application data (lib/_matlab_fn/__init__.py: a file for each area, loaded at its first call).

The rules are those of each function's documentation page; what a page leaves open is refused, or said in the
function's catalog entry (catalog/matlab/graphics_objects.json).  The objects themselves are lib/_matlab_plot.py's."""

import math
import re

import numpy as np

import _matlab as _m
import _matlab_plot as _p
from _matlab import _err
from _matlab_fn import bi, bs


def _word(v, what):
    if not _m._istext(v):
        raise _err("%s must be text." % what)
    return _m._text(v)


def _objects(v, name):
    """the graphics objects of a value, each one still there"""
    if not (isinstance(v, _p.GObj) or type(v) is _m.HandleArr):
        raise _err("%s: the input must be a graphics object or an array of them." % name)
    out = _m._handles(v)
    for o in out:
        if not isinstance(o, _p.GObj):
            raise _err("%s: the input must be a graphics object or an array of them." % name)
        o.check_valid()
    return out


def _object(v, name):
    out = _objects(v, name)
    if len(out) != 1:
        raise _err("%s: one graphics object is expected, not %d." % (name, len(out)))
    return out[0]


def _numbers(v, what, sizes):
    """a real vector's finite elements, as many as one of sizes"""
    x = []
    if _m._isnumlike(v) and not _m._istext(v) and _m._farr(v).dtype.kind != "c":
        x = _p._vec(v)
    if len(x) not in sizes or not all(math.isfinite(t) for t in x):
        raise _err("%s must be %s." % (what, "a finite number" if list(sizes) == [1] else "%s finite real numbers" % " or ".join(str(n) for n in sizes)))
    return x


# ------------------------------------------------------------------ gobjects

class Placeholder(_p.GObj):
    """what gobjects fills its array with: no object yet, so every use of it as one is an error"""
    _mclass = "matlab.graphics.GraphicsPlaceholder"
    TYPE = "graphicsplaceholder"

    def __init__(self):
        _m.HandleObj.__init__(self)
        self.parent, self.children, self.valid = None, [], False


@bs("gobjects")
def gobjects_(*sizes):
    """an array of placeholders for graphics objects: gobjects, gobjects(n) (n-by-n), gobjects(m,n,...), gobjects([m n ...])"""
    d = []
    for s in sizes:
        if not _m._isnumlike(s) or _m._istext(s) or type(s) is bool or _m.class_(s) == "logical" or not _m._isvec(s) or len(sizes) > 1 and _m._numel(s) != 1:
            raise _err("gobjects: the sizes must be integers, or one row vector of them.")
        d += _numbers(s, "gobjects: each size", [_m._numel(s)])
    if sizes and (not d or _m._dims(sizes[0])[0] != 1 or any(t != math.floor(t) for t in d)):
        raise _err("gobjects: the sizes must be integers, or one row vector of them.")
    d = [max(0, int(t)) for t in d] or [1, 1]
    if len(d) == 1:
        d = d * 2
    n = 1
    for t in d:
        n *= t
    return Placeholder() if n == 1 else _m.HandleArr([Placeholder() for _ in range(n)], tuple(d))


# ------------------------------------------------------------------ application data

def _appdata_name(v):
    t = _word(v, "The name of application data")
    if not re.match(r"^[A-Za-z][A-Za-z0-9_]{0,62}$", t):
        raise _err("The name of application data must start with a letter, and have only letters, digits and underscores, 63 at most: '%s'." % t)
    return t


@bi("setappdata")
def setappdata_(nargout, obj, name, val):
    """setappdata(obj, name, val): val kept with the object, under the name"""
    o = _object(obj, "setappdata")
    o.__dict__.setdefault("appdata", {})[_appdata_name(name)] = _m.cp(val)
    return _m.NOVAL


@bs("getappdata")
def getappdata_(obj, *name):
    """getappdata(obj, name): the value kept under the name; getappdata(obj): a structure of all of them"""
    if len(name) > 1:
        raise _err("Too many input arguments.", "MATLAB:maxrhs")
    d = _object(obj, "getappdata").__dict__.get("appdata", {})
    if not name:
        return _m.Struct([{k: _m.cp(v) for k, v in d.items()}], (1, 1), list(d))
    t = _word(name[0], "The name of application data")
    if t not in d:
        raise _err("getappdata: the object has no application data named '%s' (isappdata tells whether it has); its value then isn't documented, and not supported in Sagebrush." % t)
    return _m.cp(d[t])


@bs("isappdata")
def isappdata_(obj, name):
    """isappdata(obj, name): whether the object keeps application data under the name"""
    return _word(name, "The name of application data") in _object(obj, "isappdata").__dict__.get("appdata", {})


@bi("guidata")
def guidata_(nargout, obj, *data):
    """guidata(obj, data): the one value kept with obj's figure; data = guidata(obj): that value, [] when there is none"""
    if len(data) > 1:
        raise _err("Too many input arguments.", "MATLAB:maxrhs")
    f = _object(obj, "guidata").figure()
    if f is None:
        raise _err("guidata: the object must be a figure or in one.")
    if data:
        f.guidata = _m.cp(data[0])
        return _m.NOVAL
    return _m.cp(f.__dict__["guidata"]) if "guidata" in f.__dict__ else np.zeros((0, 0))


# ------------------------------------------------------------------ findall

def _labels(o):
    """the texts that belong to o without being its children, those that say something"""
    if isinstance(o, _p.Figure):
        ts = [o.__dict__.get("suptitle")]
    elif isinstance(o, (_p.Axes, _p.TiledLayout)):
        ts = [getattr(o, k, None) for k in ("title", "subtitle", "xlabel", "ylabel", "zlabel")]
    elif isinstance(o, (_p.Legend, _p.Colorbar)):
        ts = [o.props["Title" if isinstance(o, _p.Legend) else "Label"]]
    else:
        ts = []
    return [t for t in ts if t is not None and t.valid and _p._text_value(t.props["String"])]


def _below(o):
    """the objects just below o, hidden handles too, the newest first"""
    out = []
    for c in reversed(o.children):
        if isinstance(c, _p.Axes):
            # (beside their axes, as MATLAB has them)
            out += [t for t in (c.legend, c.colorbar, getattr(c, "right_axes", None)) if t is not None and t.valid]
        out.append(c)
    if o.__dict__.get("annotations"):
        # (a figure's annotations are in front, in a container that isn't among its Children)
        out.insert(0, o.annotations)
    return [c for c in out if c.valid] + _labels(o)


def _has(o, k, v):
    """whether property k of o has the value v, as findobj compares them"""
    try:
        have = o.mget(k)
    except _m.MatlabError:
        return False
    same = _p._same_color(k, have, v)
    if same is not None:
        return same
    if _m._istext(v):
        return bool(_m._istext(have)) and _m._text(have).lower() == _m._text(v).lower()
    return have is v or bool(_m.isequal_(have, v))


def _has_property(o, k):
    try:
        o.mget(k)
        return True
    except _m.MatlabError:
        return False


def _like(o, k, expr):
    try:
        have = o.mget(k)
    except _m.MatlabError:
        return False
    if not _m._istext(have):
        return False
    return _m._numel(_m._B["regexp"].call(1, [_m.Char(_m._text(have)), _m.Char(expr), _m.Char("once")])) > 0


def _condition(args):
    """the test an object must pass, of findobj's list of conditions: pairs of a property and its value, '-regexp' with a
    property and an expression, '-property' with a name, '-not' before one, cell arrays as parentheses; joined by
    '-and' (which may be left out), '-or' or '-xor'"""
    terms, ops = [], []
    i, n = 0, len(args)

    def take(k):
        if i + k > n:
            raise _err("findall: the conditions end too early: a value is missing.")
        return args[i:i + k]

    while i < n:
        w = _m._text(args[i]).lower() if _m._istext(args[i]) else None
        if w in ("-and", "-or", "-xor"):
            if len(ops) != len(terms) - 1:
                raise _err("findall: '%s' must stand between two conditions." % w)
            ops.append(w)
            i += 1
            continue
        if terms and len(ops) == len(terms) - 1:
            ops.append("-and")
        negate = False
        while w == "-not":
            negate, i = not negate, i + 1
            take(1)
            w = _m._text(args[i]).lower() if _m._istext(args[i]) else None
        if type(args[i]) is _m.Cell:
            t = _condition(list(args[i].a))
            i += 1
        elif w is None:
            raise _err("findall: a condition starts with the name of a property.")
        elif w == "-property":
            t = lambda o, k=_word(take(2)[1], "findall: the property's name"): _has_property(o, k)
            i += 2
        elif w == "-regexp":
            _, k, e = take(3)
            t = lambda o, k=_word(k, "findall: the property's name"), e=_word(e, "findall: the regular expression"): _like(o, k, e)
            i += 3
        elif w.startswith("-") or w == "flat":
            raise _err("findall: the option '%s' is not supported here." % w)
        else:
            k, v = take(2)
            t = lambda o, k=_m._text(k), v=v: _has(o, k, v)
            i += 2
        terms.append((lambda o, t=t: not t(o)) if negate else t)
    if len(ops) != max(0, len(terms) - 1):
        raise _err("findall: '%s' must stand between two conditions." % ops[-1])
    if "-xor" in ops:
        if set(ops) != {"-xor"}:
            raise _err("findall: '-xor' beside '-and' or '-or' is not supported: put the conditions that belong together in cell arrays.")
        return lambda o: sum(1 for t in terms if t(o)) % 2 == 1
    # ('-and' before '-or')
    groups = [[]]
    for t, op in zip(terms, ["-and"] + ops):
        if op == "-or":
            groups.append([])
        groups[-1].append(t)
    return lambda o: any(all(t(o) for t in g) for g in groups)


@bs("findall")
def findall_(objs, *args):
    """findall(h), findall(h, name, value, ...): the objects h and all those under them, hidden handles too, that pass
    findobj's conditions"""
    args = list(args)
    tops = _objects(objs, "findall") if not (type(objs) is np.ndarray and _m._numel(objs) == 0) else []
    depth = math.inf
    if args and _m._istext(args[0]) and _m._text(args[0]).lower() == "flat":
        depth, args = 0, args[1:]
    elif args and _m._istext(args[0]) and _m._text(args[0]).lower() == "-depth":
        d = _p._vec(args[1]) if len(args) > 1 and _m._isnumlike(args[1]) and not _m._istext(args[1]) else []
        if len(d) != 1 or not d[0] >= 0 or d[0] != math.inf and d[0] != math.floor(d[0]):
            raise _err("findall: '-depth' takes a whole number that isn't negative, or Inf.")
        depth, args = d[0], args[2:]
    ok = _condition(args)
    out, seen, passed = [], {}, set()

    def walk(o, left):
        if seen.get(id(o), -1) >= left:
            return
        first = id(o) not in seen
        seen[id(o)] = left
        if first and ok(o):
            passed.add(id(o))
            out.append(o)
        if left > 0:
            for c in _below(o):
                walk(c, left - 1)
    for o in tops:
        walk(o, depth)
    return _p._harr(out) if out else _m.HandleArr([], (0, 0))


# ------------------------------------------------------------------ copyobj

# (what an object keeps for itself: made anew for its copy, or not copied: the page leaves out DataTipTemplate)
_OWN = ("parent", "children", "props", "_props", "legend", "colorbar", "title", "subtitle", "xlabel", "ylabel", "zlabel", "suptitle",
        "current_axes", "zoom_base", "leaving", "keep", "held", "appdata", "guidata", "linked", "annotations", "right_axes",
        "RAxis", "ThetaAxis", "owner", "items", "seen", "tip_template", "mode_Brush", "mode_DataCursorManager", "legacy_modes")
# (those that are objects beside its children: copied with it)
_BESIDE = ("title", "subtitle", "xlabel", "ylabel", "zlabel", "suptitle", "annotations", "right_axes", "RAxis", "ThetaAxis")


def _own(v, memo):
    """what an object keeps, for its copy: lists, sets, dictionaries and arrays of its own, and for another object that
    object's copy, None (in a list, nothing) when it wasn't copied"""
    t = type(v)
    if isinstance(v, _p.GObj):
        return memo.get(id(v))
    if t is list and v and type(v[0]) is float:
        return v[:]
    if t in (list, tuple, set):
        return t(w for w, e in ((_own(e, memo), e) for e in v) if w is not None or e is None)
    if t is dict:
        return {k: _own(e, memo) for k, e in v.items()}
    return _m.cp(v) if isinstance(v, np.ndarray) else v


def _clone(o, parent, memo, legacy):
    """a copy of o and of what is under it, for parent, whose children it isn't among yet; memo: the copies by the
    originals' ids, and all of them under "new", for _finish"""
    new = o.__class__.__new__(o.__class__)
    new.__dict__.update({k: v for k, v in o.__dict__.items() if k not in _OWN})
    memo[id(o)] = new
    memo.setdefault("new", []).append(new)
    new.parent, new.children = parent, []
    new.props = {k: v if isinstance(v, _p.GObj) else _m.cp(v) for k, v in o.props.items()}
    if "defaults_set" in o.__dict__:
        new.defaults_set = dict(o.defaults_set)
    if legacy:
        if "appdata" in o.__dict__:
            new.appdata = {k: _m.cp(v) for k, v in o.appdata.items()}
        if "guidata" in o.__dict__:
            new.guidata = _m.cp(o.guidata)
    else:
        d = o.defaults()
        for k in new.props:
            if k.endswith("Fcn"):
                new.props[k] = d.get(k, _m.Char(""))
    if isinstance(o, _p.Bar) and "series" in o.__dict__:
        # (stacked bars know those of their series by it)
        new.series = memo.setdefault(("series", id(o.series)), object())
    for k in _BESIDE:
        t = o.__dict__.get(k)
        if isinstance(t, _p.GObj) and t.valid:
            setattr(new, k, _clone(t, new if t.parent is o else parent, memo, legacy))
    if isinstance(new.props.get("Toolbar"), _p.GObj):
        t = new.props["Toolbar"] = _clone(new.props["Toolbar"], None, memo, legacy)
        t.owner = new
    if "Interactions" in new.props:
        # (an axes' aren't copied, the page says)
        if isinstance(o, _p.Axes):
            del new.props["Interactions"]
        else:
            new.props["Interactions"] = _p._interactions().own(new.props["Interactions"])
    if isinstance(o, _p.Axes):
        new.legend = new.colorbar = None
        if "held" in o.__dict__:
            new.held = [new.props[k] for k in o.props if any(o.props[k] is v for v in o.held)]
    for c in o.children:
        if c.valid:
            new.children.append(_clone(c, new, memo, legacy))
    if isinstance(o, _p.Figure):
        new.dirty = True
        new.current_axes = memo.get(id(o.current_axes))
        new.props["Number"] = _p._free_number()
    if isinstance(o, (_p.Figure, _p.TiledLayout)):
        # (their axes' legends and colorbars are among their children)
        for a in o.children:
            for part in (a.legend, a.colorbar) if isinstance(a, _p.Axes) else ():
                if part is not None and part.valid:
                    _clone_part(part, memo[id(a)], memo, legacy)
    return new


def _finish(memo):
    """the copies made, no longer sharing with the originals what is kept beside the properties"""
    for new in memo.get("new", ()):
        for k, v in list(new.__dict__.items()):
            if k not in _OWN:
                new.__dict__[k] = _own(v, memo)
        new.copied()


def _is_part(o):
    """whether o belongs to an axes: a legend, a colorbar, the second axes of pareto"""
    return isinstance(o, _p.AxesPart) or "host" in o.__dict__


def _axes_of(part):
    return part.__dict__.get("host", part.parent)


def _clone_part(o, ax, memo, legacy):
    """the copy of a legend, a colorbar or a second axes (made with its first), for ax, the copy of its axes"""
    if isinstance(o, _p.Axes):
        return ax.right_axes
    if isinstance(o, _p.Legend):
        listed = [memo[id(c)] for c in o.shown() if id(c) in memo]
    new = _clone(o, ax, memo, legacy)
    k = "Title" if isinstance(o, _p.Legend) else "Label"
    if new.props[k] is not None:
        new.props[k] = _clone(o.props[k], new, memo, legacy)
    if isinstance(o, _p.Legend):
        new.items, new.seen = listed, set(id(c) for c in ax.children)
        ax.legend = new
    else:
        ax.colorbar = new
    return new


def _place(o, new, parent):
    """an axes' copy at its place in parent: its tile in a layout (the first one, if it had none there), else the
    position it had"""
    if isinstance(parent, _p.TiledLayout):
        tile = o.tile if o.in_tiles() and _p._tile_grid(parent, *o.tile) is not None else (1, 1, 1)
        new.tile, new.manual_pos, new.grid = tile, None, _p._tile_grid(parent, *tile)
    elif o.in_tiles() or getattr(o, "manual_pos", None):
        new.grid = new.tile = None
        new.manual_pos = _p._normalized(o.position(), _m._text(o.props["Units"]).lower(), parent)


def _may_hold(parent, o):
    if isinstance(o, _p.Figure):
        return parent is _p._root
    if isinstance(o, _p.AxesPart):
        return isinstance(parent, (_p.Figure, _p.TiledLayout))
    return not isinstance(o, _p.Root) and isinstance(parent, o.PARENTS())


@bs("copyobj")
def copyobj_(obj, parent, *how):
    """copyobj(h, p): copies of the objects h, with what is under them, in the parents p (one each, or one for all; one
    object may go to several parents), without their callbacks and application data; with 'legacy', with them"""
    if len(how) > 1 or how and _word(how[0], "copyobj: the third input").lower() != "legacy":
        raise _err("copyobj: the only option is 'legacy'.")
    objs, parents = _objects(obj, "copyobj"), _objects(parent, "copyobj")
    for v in (obj, parent):
        if not _m._isvec(v):
            raise _err("copyobj: the objects and the parents must each be one or a vector.")
    if len(objs) != len(parents) and 1 not in (len(objs), len(parents)):
        raise _err("copyobj: there must be as many parents as objects, or one of either.")
    shape = _m._dims(obj if len(objs) != 1 else parent)
    n = max(len(objs), len(parents)) if objs and parents else 0
    pairs = [(objs[k if len(objs) > 1 else 0], parents[k if len(parents) > 1 else 0]) for k in range(n)]
    if len(set((id(o), id(p)) for o, p in pairs)) < n:
        raise _err("copyobj: an object can't be copied to the same parent more than once in a call.")
    for o, p in pairs:
        if not _may_hold(p, o):
            raise _err("copyobj: the kind of parent is wrong: %s object, %s parent." % (o.TYPE, p.TYPE), "MATLAB:hg:InvalidParent")
        p.adopting(o)
        if hasattr(o, "check_place"):
            o.check_place(p)
        if _is_part(o) and not any(a is _axes_of(o) and q is p for a, q in pairs):
            raise _err("copyobj: a %s is copied together with its axes: copyobj([ax, h], parent)." % ("second axes" if isinstance(o, _p.Axes) else o.TYPE))
    memos, out = {}, [None] * n
    for part in (False, True):
        for k, (o, p) in enumerate(pairs):
            if _is_part(o) is not part:
                continue
            memo = memos.setdefault(id(p), {})
            if part:
                out[k] = _clone_part(o, memo[id(_axes_of(o))], memo, bool(how))
                continue
            new = out[k] = _clone(o, p, memo, bool(how))
            if isinstance(o, _p.Axes):
                _place(o, new, p)
            elif isinstance(o, _p.Figure):
                _p._state["figs"].append(new)
                _p._select(new)
            if not isinstance(o, _p.Figure):
                p.children.append(new)
                # (away from the axes it was drawn in: its color and style are its own)
                for c in _p._members([new]) if not isinstance(o, (_p.Axes, _p.TiledLayout)) else ():
                    c.fixed_color = True
                    if isinstance(c, _p.Line):
                        c.auto_style = c.auto_marker = False
    for o, p in pairs:
        # (a function's surface: the contour lines below it, an object beside it)
        t, memo = o.__dict__.get("floor"), memos[id(p)]
        if isinstance(t, _p.GObj) and t.valid and id(t) not in memo:
            p.children.append(_clone(t, p, memo, bool(how)))
    for memo in memos.values():
        _finish(memo)
    for new in out:
        new.touch()
    if how:
        for memo in memos.values():
            for new in memo["new"]:
                if new.valid:
                    _p._callback(new, "CreateFcn")
    return _p._harr(out) if n == 1 or not n else _m.HandleArr(out, shape)


# ------------------------------------------------------------------ newplot, reset

@bi("newplot")
def newplot_(nargout, *args):
    """newplot, newplot(ax): the axes ready for a new plot, as the figure's NextPlot and then the axes' says; ax = newplot"""
    if len(args) > 1:
        raise _err("Too many input arguments.", "MATLAB:maxrhs")
    ax = _object(args[0], "newplot") if args else None
    if ax is not None and not isinstance(ax, _p.Axes):
        raise _err("newplot: the input must be an axes.")
    f = ax.figure() if ax is not None else _p.gcf()
    k = next((k for k in f.props if k.lower() == "nextplot"), None)
    mode = _word(f.props[k], "The figure's NextPlot").lower() if k is not None else "add"
    if mode not in ("add", "new", "replace", "replacechildren"):
        raise _err("The figure's NextPlot must be 'new', 'add', 'replace' or 'replacechildren'.")
    if mode != "add":
        if ax is not None:
            raise _err("newplot: an axes given, in a figure whose NextPlot is '%s', is not supported in Sagebrush." % mode)
        if mode == "new":
            _p._figure()
        else:
            _p.clf_(0, [f] + ([_m.Char("reset")] if mode == "replace" else []))
            f.mset("NextPlot", _m.Char("add"))
    ax = ax if ax is not None else _p.gca()
    ax.keep = None
    # (polar axes begin a plot of their own kind)
    getattr(ax, "start", ax.newplot)()
    return ax if nargout else _m.NOVAL


_FIGURE_KEEPS = ("position", "units", "integerhandle", "windowstyle", "menubar", "toolbar")


@bi("reset")
def reset_(nargout, h):
    """reset(h): the properties of figures and axes at their defaults, except Position and Units (and a figure's number
    and window); what they hold stays"""
    objs = _objects(h, "reset")
    for o in objs:
        if not isinstance(o, (_p.Figure, _p.Axes)):
            raise _err("reset: %s objects are not supported in Sagebrush: only figures and axes." % o.TYPE)
    for o in objs:
        if isinstance(o, _p.Figure):
            keep = {k: v for k, v in o.props.items() if k.lower() in _FIGURE_KEEPS}
            o.__dict__.pop("color_order", None)
            o.reset_props()
            o.props.update(keep)
            o.colormap = None
        else:
            units = o.props["Units"]
            for k in ("zoom_base", "held"):
                o.__dict__.pop(k, None)
            o.color_index, o.index_set = 0, False
            o.reset_props()
            o.props["Units"] = units
        o.touch()
    return _m.NOVAL


# ------------------------------------------------------------------ groups and transforms

def _apply(A, x, y, z):
    """the points (x, y, z), arrays of one shape, moved by the 4-by-4 matrix A (a factor 0 takes nothing, so that an
    infinite coordinate stays out of the others)"""
    out = []
    for r in A[:3]:
        s = np.full(x.shape, float(r[3]))
        for a, v in zip(r[:3], (x, y, z)):
            if a:
                s = s + float(a) * v
        out.append(s)
    return out


def _data(v):
    return np.array(_m._farr(v), dtype=float)


def _moved(o, A):
    """{property: value} of the object o's data moved by A"""
    if isinstance(o, _p.Surface):
        m, n = _m._mat(o.props["ZData"]).shape
        X, Y = _p._grid_xy(o.props["XData"], o.props["YData"], m, n)
        Z = np.array(_m._mat(o.props["ZData"]), dtype=float)
        return {k: _m._unmat(v) for k, v in zip(("XData", "YData", "ZData"), _apply(A, np.array(X, dtype=float).reshape(m, n), np.array(Y, dtype=float).reshape(m, n), Z))}
    if isinstance(o, _p.Patch):
        V = np.array(_m._mat(o.props["Vertices"]), dtype=float)
        if V.size == 0:
            return {}
        flat = V.shape[1] == 2
        W = _apply(A, V[:, 0], V[:, 1], np.zeros(V.shape[0]) if flat else V[:, 2])
        return {"Vertices": _m._unmat(np.column_stack(W[:2] if flat and not np.any(W[2]) else W))}
    if isinstance(o, _p.Text):
        p = (_p._vec(o.props["Position"]) + [0.0, 0.0, 0.0])[:3]
        return {"Position": _p._colvec([float(v[0]) for v in _apply(A, *[np.array([t]) for t in p])])}
    x, y = _data(o.props["XData"]), _data(o.props["YData"])
    if x.size != y.size or not x.size:
        return {}
    given = _m._numel(o.props["ZData"]) > 0
    z = _data(o.props["ZData"]).reshape(x.shape) if given else np.zeros(x.shape)
    W = _apply(A, x, y.reshape(x.shape), z)
    r = {"XData": W[0], "YData": W[1].reshape(y.shape)}
    if given or np.any(W[2]):
        r["ZData"] = W[2]
    return r


class Transform(_p.Group):
    """hgtransform's object: a group whose objects are drawn moved by its Matrix, their own data as they are"""
    _mclass = "matlab.graphics.primitive.Transform"
    TYPE = "hgtransform"

    def defaults(self):
        return {"Visible": _m.Char("on"), "DisplayName": _m.Char(""), "Matrix": np.eye(4)}

    def set_prop(self, k, value):
        if k == "Matrix":
            A = _m._mat(value) if _m._isnumlike(value) and not _m._istext(value) else np.zeros((0, 0))
            if A.shape != (4, 4) or A.dtype.kind == "c" or not np.all(np.isfinite(A.astype(float))):
                raise _err("Matrix must be a 4-by-4 matrix of finite real numbers.")
            A = A.astype(float)
            if A[3].tolist() != [0.0, 0.0, 0.0, 1.0]:
                raise _err("Matrix: a perspective transform is not possible: the last row must be [0 0 0 1].")
            if not np.linalg.det(A[:3, :3]) > 0:
                raise _err("Matrix: scale factors of zero or less are not possible.")
            value = _m._unmat(A)
        _p.Group.set_prop(self, k, value)

    def adopting(self, o):
        for c in _p._members([o]):
            if not (type(c) in (_p.Line, _p.Scatter) or isinstance(c, (_p.Surface, _p.Patch, _p.Text, _p.Light))):
                raise _err("hgtransform: %s objects in it are not supported in Sagebrush: only lines, scatter plots, surfaces, patches, text and lights." % c.TYPE)
        _p.Group.adopting(self, o)

    def drawn(self):
        A = _m._mat(self.props["Matrix"])
        objs = _p.Group.drawn(self)
        if np.array_equal(A, np.eye(4)):
            return objs
        out = []
        for c in objs:
            if not isinstance(c, _p.Light):
                # (a stand-in for drawing: the same object with its data moved)
                new = c.__class__.__new__(c.__class__)
                new.__dict__.update(c.__dict__)
                new.props = dict(c.props)
                new.props.update(_moved(c, A.tolist()))
                if isinstance(c, _p.Patch):
                    new._sync_xyz()
                c = new
            out.append(c)
        return out


def _grouping(cls, name, args):
    args = list(args)
    parent = None
    if args and (isinstance(args[0], _p.GObj) or type(args[0]) is _m.HandleArr):
        parent = _object(args.pop(0), name)
    if len(args) % 2:
        raise _err("%s: properties are given as pairs of a name and a value." % name)
    props = []
    for i in range(0, len(args), 2):
        k = _word(args[i], "%s: a property's name" % name)
        if k.lower() == "parent":
            parent = _object(args[i + 1], name)
        else:
            props.append((k, args[i + 1]))
    if parent is None:
        parent = _p.gca()
    if not isinstance(parent, (_p.Axes, _p.Group)):
        raise _err("%s: the parent must be an axes, a group or a transform." % name, "MATLAB:hg:InvalidParent")
    g = cls(parent)
    try:
        for k, v in props:
            g.mset(k, v)
    except BaseException:
        g.delete()
        raise
    _p._callback(g, "CreateFcn")
    return g


@bs("hggroup")
def hggroup_(*args):
    """hggroup, hggroup(parent), with properties: a group in the axes, the parent of the objects put in it"""
    return _grouping(_p.Group, "hggroup", args)


@bs("hgtransform")
def hgtransform_(*args):
    """hgtransform, hgtransform(parent), with properties: a group whose Matrix moves, turns and scales what is in it"""
    return _grouping(Transform, "hgtransform", args)


def _turn(axis, c, s):
    """the rotation about the unit vector axis, by the right-hand rule (Rodrigues' formula), c and s the angle's
    cosine and sine"""
    x, y, z = axis
    v = 1.0 - c
    return [[x * x * v + c, x * y * v - z * s, x * z * v + y * s, 0.0],
            [x * y * v + z * s, y * y * v + c, y * z * v - x * s, 0.0],
            [x * z * v - y * s, y * z * v + x * s, z * z * v + c, 0.0],
            [0.0, 0.0, 0.0, 1.0]]


def _unit(v, what):
    m = max(abs(t) for t in v)
    if m == 0:
        raise _err("%s must not be [0 0 0]." % what)
    v = [t / m for t in v]
    r = math.sqrt(sum(t * t for t in v))
    return [t / r for t in v]


@bs("makehgtform")
def makehgtform_(*args):
    """the 4-by-4 matrix of the transforms named: 'translate', [tx ty tz] (or tx, ty, tz); 'scale', s or [sx sy sz];
    'xrotate', 'yrotate' or 'zrotate', t; 'axisrotate', [x y z], t (angles in radians). The last one named is applied first"""
    args = list(args)
    A = np.eye(4)

    def take(what, sizes):
        if not args:
            raise _err("makehgtform: %s is missing." % what)
        return _numbers(args.pop(0), "makehgtform: " + what, sizes)
    while args:
        w = _word(args.pop(0), "makehgtform: the name of a transform").lower()
        if w == "translate":
            t = take("the translation", (3, 1))
            if len(t) == 1:
                t += take("the translation along y", (1,)) + take("the translation along z", (1,))
            B = np.eye(4)
            B[0, 3], B[1, 3], B[2, 3] = t
        elif w == "scale":
            s = take("the scale", (1, 3))
            if min(s) <= 0:
                raise _err("makehgtform: the scale factors must be positive.")
            s = s * 3 if len(s) == 1 else s
            B = np.diag(s + [1.0])
        elif w in ("xrotate", "yrotate", "zrotate", "axisrotate"):
            axis = [float(k == w[0]) for k in "xyz"] if w != "axisrotate" else _unit(take("the axis", (3,)), "makehgtform: the axis")
            t = take("the angle", (1,))[0]
            B = np.array(_turn(axis, math.cos(t), math.sin(t)))
        else:
            raise _err("makehgtform: unknown transform '%s'; use 'translate', 'scale', 'xrotate', 'yrotate', 'zrotate' or 'axisrotate'." % w)
        A = A @ B
    return _m._unmat(A + 0.0)


# ------------------------------------------------------------------ rotate

def _degrees(a):
    """(cosine, sine) of an angle in degrees, exact at the multiples of 90"""
    a = math.fmod(a, 360.0)
    if a % 90 == 0:
        return ((1.0, 0.0), (0.0, 1.0), (-1.0, 0.0), (0.0, -1.0))[int(a // 90) % 4]
    return math.cos(math.radians(a)), math.sin(math.radians(a))


def _middle(ax):
    """the center of the axes' plot box, in its data's units"""
    out = []
    for k in "XYZ":
        if k == "Z" and _m._text(ax.props["ZLimMode"]) == "auto" and ax.data_range("z") is None:
            # (nothing has a height: the plane z = 0, the middle of the default limits)
            out.append(0.0)
            continue
        lo, hi = _p._vec(ax.get_prop(k + "Lim"))
        if _m._text(ax.props[k + "Scale"]) == "log":
            raise _err("rotate: a plot with a logarithmic axis is not supported in Sagebrush without the origin given.")
        out.append(lo / 2 + hi / 2)
    return out


@bi("rotate")
def rotate_(nargout, h, direction, alpha, *origin):
    """rotate(h, direction, alpha), rotate(h, direction, alpha, origin): the data of lines, surfaces and patches turned by
    alpha degrees, by the right-hand rule, about the direction ([theta phi] in degrees, or [x y z]) through the origin
    (the center of the plot box)"""
    if len(origin) > 1:
        raise _err("Too many input arguments.", "MATLAB:maxrhs")
    objs = _objects(h, "rotate")
    for o in objs:
        if not (type(o) is _p.Line or isinstance(o, (_p.Surface, _p.Patch))):
            raise _err("rotate: turning %s objects is not supported in Sagebrush: only lines, surfaces and patches." % o.TYPE)
        if getattr(o, "READONLY", ()):
            raise _err("rotate: an object of type %s can't be turned: its data come from its function, and are read-only." % o.TYPE)
    d = _numbers(direction, "rotate: the direction", (2, 3))
    a = _numbers(alpha, "rotate: the angle", (1,))[0]
    if len(d) == 2:
        (ct, st), (cp, sp) = _degrees(d[0]), _degrees(d[1])
        d = [cp * ct, cp * st, sp]
    axis = _unit(d, "rotate: the direction")
    at = _numbers(origin[0], "rotate: the origin", (3,)) if origin else None
    if not objs:
        return _m.NOVAL
    axes = []
    for o in objs:
        ax = o.parent
        while ax is not None and not isinstance(ax, _p.Axes):
            ax = ax.parent
        axes.append(ax)
    if any(x is not axes[0] for x in axes):
        raise _err("rotate: the objects must be in the same axes.")
    at = at if at is not None else _middle(axes[0])
    c, s = _degrees(a)
    R = _turn(axis, c, s)
    # (about the point: moved to 0, turned, moved back)
    there, back = np.eye(4), np.eye(4)
    there[:3, 3], back[:3, 3] = [-t for t in at], at
    A = [r[:3] for r in R[:3]]
    objs = list({id(o): o for o in objs}.values())
    kept = [dict(o.props) for o in objs]
    try:
        for o, keep in zip(objs, kept):
            new = _moved(o, there.tolist())
            # (each step on the data's differences from the point, so that a turn in a plane leaves the plane exactly)
            for M in (None, [r + [0.0] for r in A] + [[0.0, 0.0, 0.0, 1.0]], back.tolist()):
                new = new if M is None else _moved(o, M)
                o.props.update(new)
                if isinstance(o, _p.Patch):
                    o._sync_xyz()
            if isinstance(o, _p.Line) and _m._numel(keep["ZData"]) == 0 and not np.any(_data(o.props["ZData"])):
                o.props["ZData"] = keep["ZData"]
            if isinstance(o, _p.Surface):
                # (its automatic colors are its new heights')
                o.set_prop("ZData", o.props["ZData"])
    except BaseException:
        # (all of the objects as they were)
        for o, keep in zip(objs, kept):
            o.props.clear()
            o.props.update(keep)
        raise
    for o in objs:
        o.touch()
    return _m.NOVAL


# ------------------------------------------------------------------ linkprop

_LINKS = []


class LinkProp(_m.HandleObj):
    """linkprop's object: the objects (targets) whose properties (names) are kept equal"""
    _mclass = "matlab.graphics.internal.LinkProp"

    def __init__(self, targets, names):
        _m.HandleObj.__init__(self)
        self.targets, self.names, self.last = targets, names, {}

    def mget(self, name):
        f = _METHODS.get(name)
        if f is None:
            raise _err("A link object has no property '%s'." % name, "MATLAB:noSuchMethodOrField")
        return _m.Builtin(lambda nargout, *a: f(nargout, self, *a), name)

    def mset(self, name, value):
        raise _err("A link object has no property '%s' to set." % name, "MATLAB:noSuchMethodOrField")

    def spread(self, name, o):
        """o's value of the property set on the other targets"""
        v = o.mget(name)
        for t in self.targets:
            if t is not o and not _m._isequal2(t.mget(name), v, True):
                t.mset(name, _m.cp(v))
        self.last[name] = [_m.cp(t.mget(name)) for t in self.targets]


_syncing = [False]


def _sync():
    """after each graphics call and property set: a linked property that changed on one target is set on the others"""
    if _syncing[0] or not _LINKS:
        return
    _syncing[0] = True
    try:
        for ln in list(_LINKS):
            if not all(t.valid for t in ln.targets):
                keep = [i for i, t in enumerate(ln.targets) if t.valid]
                ln.targets = [ln.targets[i] for i in keep]
                ln.last = {k: [v[i] for i in keep] for k, v in ln.last.items()}
            for k in ln.names:
                for t, v in zip(ln.targets, ln.last[k]):
                    if not _m._isequal2(t.mget(k), v, True):
                        ln.spread(k, t)
                        break
    finally:
        _syncing[0] = False


_p._AFTER.append(_sync)


def _names(v):
    if type(v) is _m.Cell:
        out = [_word(e, "linkprop: a property's name") for e in v.a]
    elif type(v) is _m.StrArr:
        out = list(v.a)
    else:
        out = [_word(v, "linkprop: a property's name")]
    for k in out:
        if k.lower().startswith("camera"):
            raise _err("linkprop: the camera properties are not supported in Sagebrush: link 'View', which its axes keep.")
    return out


def _link(ln, names):
    """the properties linked now, the first target's values on the others; nothing is linked unless every target has them"""
    for k in names:
        for t in ln.targets:
            t.mget(k)
    _syncing[0] = True
    try:
        for k in names:
            if k.lower() not in [n.lower() for n in ln.names]:
                ln.names.append(k)
            if ln.targets:
                ln.spread(next(n for n in ln.names if n.lower() == k.lower()), ln.targets[0])
            else:
                ln.last[k] = []
    finally:
        _syncing[0] = False


@bs("linkprop")
def linkprop_(objs, names):
    """link = linkprop(h, names): the objects' properties of those names kept equal, from now the first one's values"""
    ln = LinkProp(list({id(o): o for o in _objects(objs, "linkprop")}.values()), [])
    _link(ln, _names(names))
    # (a set of objects has one link object: a new one replaces it)
    ids = set(id(t) for t in ln.targets)
    _LINKS[:] = [x for x in _LINKS if set(id(t) for t in x.targets) != ids] + [ln]
    return ln


def _a_link(v, name):
    if not isinstance(v, LinkProp):
        raise _err("%s: only the link object of linkprop is supported in Sagebrush." % name)
    return v


@bi("addtarget")
def addtarget_(nargout, link, objs):
    """addtarget(link, h): the objects linked too, with the linked properties' values"""
    ln = _a_link(link, "addtarget")
    new = [o for o in _objects(objs, "addtarget") if not any(o is t for t in ln.targets)]
    for o in new:
        for k in ln.names:
            o.mget(k)
    ln.targets += list({id(o): o for o in new}.values())
    _link(ln, list(ln.names))
    return _m.NOVAL


@bi("removetarget")
def removetarget_(nargout, link, objs):
    """removetarget(link, h): the objects not linked any more; their values stay"""
    ln = _a_link(link, "removetarget")
    gone = _m._handles(objs)
    keep = [i for i, t in enumerate(ln.targets) if not any(t is o for o in gone)]
    ln.targets = [ln.targets[i] for i in keep]
    ln.last = {k: [v[i] for i in keep] for k, v in ln.last.items()}
    return _m.NOVAL


def _addprop(nargout, link, name):
    _link(link, _names(name))
    return _m.NOVAL


@bi("removeprop")
def removeprop_(nargout, link, name):
    """removeprop(link, name): the property not linked any more; the values stay"""
    ln = _a_link(link, "removeprop")
    gone = [k.lower() for k in _names(name)]
    ln.names = [k for k in ln.names if k.lower() not in gone]
    return _m.NOVAL


_METHODS = {"addtarget": addtarget_, "removetarget": removetarget_, "addprop": _addprop, "removeprop": removeprop_}


# ------------------------------------------------------------------ refreshdata, linkdata

def _variables():
    """the base workspace's variables: {name: value}"""
    ns = _m._workspace()
    out = {}
    for k in list(ns):
        n = k[3:] if k.startswith("_k_") else k
        if re.match(r"^[A-Za-z][A-Za-z0-9_]*$", n) and _m.wsvar(ns[k]):
            out[n] = _m._globals[n] if n in _m._base_globals and n in _m._globals else ns[k]
    return out


def _sources(o):
    """{data property: the name of its variable} of o's data sources (XDataSource, ...) that are set"""
    out = {}
    for k, v in o.props.items():
        if k.lower().endswith("datasource") and _m._istext(v) and _m._text(v).strip():
            out[o._key(k[:-6])] = _m._text(v).strip()
    return out


def _fits(o, new):
    """whether o's data with the new values are of sizes that go together"""
    get = lambda k: new.get(k, o.props.get(k, np.zeros((0, 0))))
    x, y, z = (_m._numel(get(k)) for k in ("XData", "YData", "ZData"))
    if isinstance(o, _p.Contour):
        d = _m._dims(get("ZData"))
        return len(d) == 2 and x in (d[1], z) and y in (d[0], z)
    if isinstance(o, _p.Quiver):
        return x == y == _m._numel(get("UData")) == _m._numel(get("VData"))
    if isinstance(o, (_p.Line, _p.Scatter, _p.Bar)) and not isinstance(o, _p.Histogram):
        return x == y and z in (0, x)
    return True


def _refresh(objs, name, strict):
    """the objects' data read again from the variables their data sources name"""
    now = None
    for o in objs:
        src = _sources(o)
        if not src:
            continue
        now = now if now is not None else _variables()
        new = {}
        for k, v in src.items():
            if not re.match(r"^[A-Za-z]\w*$", v):
                raise _err("%s: the data source '%s' is not supported in Sagebrush: only the name of a variable." % (name, v))
            if v not in now:
                if strict:
                    raise _err("%s: there is no variable '%s' in the base workspace (%sSource)." % (name, v, k))
                continue
            if not _m._isnumlike(now[v]) or _m._istext(now[v]):
                raise _err("%s: the variable '%s' (%sSource) is not numeric." % (name, v, k))
            if not _m._isequal2(now[v], o.props[k], True):
                new[k] = _m.cp(now[v])
        if new and not _fits(o, new):
            _m.warning_("%s: the sizes of the variables of a %s's data sources don't go together: its data are not changed." % (name, o.TYPE))
            continue
        for k, v in new.items():
            o.mset(k, v)


def _all_under(o):
    out = [o]
    for c in o.children:
        if c.valid:
            out += _all_under(c)
    return out


@bi("refreshdata")
def refreshdata_(nargout, *args):
    """refreshdata, refreshdata(h), refreshdata(h, 'base'): the data of the current figure's objects, or of h and what is
    in it, read again from the variables of the base workspace that XDataSource, YDataSource and the like name"""
    if len(args) > 2:
        raise _err("Too many input arguments.", "MATLAB:maxrhs")
    if len(args) == 2:
        w = _word(args[1], "refreshdata: the workspace").lower()
        if w == "caller":
            raise _err("refreshdata: the workspace 'caller' is not supported in Sagebrush: only 'base'.")
        if w != "base":
            raise _err("refreshdata: the workspace is 'base' or 'caller'.")
    tops = _objects(args[0], "refreshdata") if args else [_p.gcf()]
    _refresh(list({id(o): o for t in tops for o in _all_under(t)}.values()), "refreshdata", True)
    return _m.NOVAL


class LinkData(_m.HandleObj):
    """l = linkdata: Enable, whether the figure's plots follow the workspace's variables"""
    _mclass = "matlab.graphics.internal.LinkData"

    def __init__(self, f):
        _m.HandleObj.__init__(self)
        self.f = f
        self.props = {"Enable": _m.Char("on" if f.__dict__.get("linked") else "off")}

    def mget(self, name):
        self.props["Enable"] = _m.Char("on" if self.f.__dict__.get("linked") else "off")
        return _m.HandleObj.mget(self, name)

    def mset(self, name, value):
        self._key(name)
        raise _err("Enable is read-only: use linkdata on or linkdata off.", "MATLAB:class:SetProhibited")


def _identify(o, now):
    """o's data sources set to the variables that have its data's values, where one variable alone has them"""
    known = _sources(o)
    for k in ("XData", "YData", "ZData", "UData", "VData", "CData"):
        if k not in o.props or k in known or k == "CData" and not isinstance(o, _p.Image) and not (isinstance(o, _p.Surface) and _m._text(o.props["CDataMode"]) == "manual"):
            continue
        v = o.props[k]
        if not _m._isnumlike(v) or _m._numel(v) < 2 or isinstance(o, _p.Image) and k != "CData":
            continue
        flat, dims = _p._vec(v), _m._dims(v)
        same = [n for n, w in now.items() if _m._isnumlike(w) and not _m._istext(w) and _m._numel(w) == len(flat)
                and (_m._isvec(w) and _m._isvec(v) or _m._dims(w) == dims) and _p._vec(w) == flat]
        if len(same) == 1:
            o.props[k + "Source"] = _m.Char(same[0])
        elif not (k == "XData" and flat == [float(t) for t in range(1, len(flat) + 1)]):
            _m.warning_("linkdata: %s variable of the base workspace has the values of a %s's %s, which is not linked: set its %sSource."
                        % ("no" if not same else "more than one", o.TYPE, k, k))


def _follow():
    """before figures are shown: the linked ones' data read again"""
    for f in list(_p._state["figs"]):
        if f.valid and f.__dict__.get("linked"):
            _refresh(_all_under(f), "linkdata", False)


_p._BEFORE_SHOWN.append(_follow)


@bi("linkdata")
def linkdata_(nargout, *args):
    """linkdata on, linkdata off, linkdata (from one to the other), linkdata(fig, ...): whether the figure's plots follow
    the variables they were made from, each time it is shown; l = linkdata: l.Enable tells"""
    args = list(args)
    f = _object(args.pop(0), "linkdata") if args and not _m._istext(args[0]) else _p.gcf()
    if not isinstance(f, _p.Figure):
        raise _err("linkdata: the first input must be a figure, 'on' or 'off'.")
    if len(args) > 1:
        raise _err("Too many input arguments.", "MATLAB:maxrhs")
    if nargout:
        if args:
            raise _err("linkdata: an output goes with no mode.")
        return LinkData(f)
    w = _word(args[0], "linkdata: the mode").lower() if args else "off" if f.__dict__.get("linked") else "on"
    if w == "showdialog":
        raise _err("linkdata showdialog is not supported in Sagebrush: set XDataSource, YDataSource and the like.")
    if w not in ("on", "off"):
        raise _err("linkdata: the mode is 'on' or 'off'.")
    if w == "on":
        now = _variables()
        for o in _all_under(f):
            _identify(o, now)
    f.linked = w == "on"
    return _m.NOVAL
