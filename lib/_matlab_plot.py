"""MATLAB's graphics for MATLAB programs (lib/_matlab.py): figures, axes and
plots as MATLAB objects with MATLAB's property names (get, set, h.Prop), drawn
with Sagebrush's matplotlib (SVG) when a program or a notebook cell ends.

Semantics kept from MATLAB:
- hold off by default: a plotting function replaces what the axes held (and
  their title, labels, limits and color order);
- the color order of MATLAB releases before R2025a, LineSpec strings ('r--o'); name-value
  properties (LineWidth=2, 'Color', [1 0 0]);
- matrices are MATLAB's: plot(Y) draws a line per column of Y, imagesc(C)
  shows C's rows top to bottom.  Arrays cross into matplotlib through
  _m._mat (MATLAB orientation), the one place the axes are reversed back.

A figure whose one axes is 3-D (surf, mesh, plot3, scatter3, stem3) is also
shown as an interactive 3-D view in the notebook (web/viewer3d.js: drag to
rotate, scroll to zoom), with MATLAB's axes and colors; its SVG is shown
everywhere else, and is the picture when the view cannot start.

Not yet: an interactive view for figures with several axes, or with patches
or a legend in the 3-D axes (they show the SVG), and raster output (print
and saveas write SVG).
"""

import itertools
import math
import _matlab_tex as _mtex

import numpy as np

import _matlab as _m

# the default line colors of MATLAB releases before R2025a (the "lines" colormap);
# current MATLAB's default "gem" palette differs, and Sagebrush keeps these
COLOR_ORDER = [(0.0, 0.4470, 0.7410), (0.8500, 0.3250, 0.0980), (0.9290, 0.6940, 0.1250), (0.4940, 0.1840, 0.5560),
               (0.4660, 0.6740, 0.1880), (0.3010, 0.7450, 0.9330), (0.6350, 0.0780, 0.1840)]
_NAMED = {"r": (1, 0, 0), "g": (0, 1, 0), "b": (0, 0, 1), "c": (0, 1, 1), "m": (1, 0, 1), "y": (1, 1, 0), "k": (0, 0, 0), "w": (1, 1, 1),
          "red": (1, 0, 0), "green": (0, 1, 0), "blue": (0, 0, 1), "cyan": (0, 1, 1), "magenta": (1, 0, 1), "yellow": (1, 1, 0),
          "black": (0, 0, 0), "white": (1, 1, 1)}
_MARKERS = {"o": "o", "+": "+", "*": "*", ".": ".", "x": "x", "_": "_", "|": "|", "s": "s", "square": "s", "d": "D", "diamond": "D",
            "^": "^", "v": "v", ">": ">", "<": "<", "p": "p", "pentagram": "p", "h": "h", "hexagram": "h", "none": None}


def _f(v):
    return _m._scalar(v)


def _vec(v):
    """a MATLAB value's elements as Python floats (column-major)"""
    return [float(x) for x in _m._farr(v).reshape(-1).real] if _m._numel(v) else []


def _color(v):
    """a MATLAB color (name, short name, RGB triplet, hex) as an (r, g, b) tuple"""
    if _m._istext(v):
        t = _m._text(v).strip().lower()
        if t in _NAMED:
            return tuple(float(x) for x in _NAMED[t])
        if t.startswith("#") and len(t) in (4, 7) and all(ch in "0123456789abcdef" for ch in t[1:]):
            if len(t) == 4:
                # (the short form, '#F00' = '#FF0000')
                t = "#" + "".join(ch * 2 for ch in t[1:])
            return tuple(int(t[k:k + 2], 16) / 255 for k in (1, 3, 5))
        if t == "none":
            return "none"
        raise _m._err("Invalid color name '%s'." % t)
    c = _vec(v)
    if len(c) != 3:
        raise _m._err("Color value must be a 3 element vector.")
    return tuple(c)


def _iscolor(t):
    """whether a text is a color's name, short name or hex code"""
    try:
        return _color(_m.Char(t)) != "none"
    except _m.MatlabError:
        return False


def _hex(c):
    if c is None or c == "none":
        return None
    return "#%02x%02x%02x" % tuple(max(0, min(255, int(round(float(x) * 255)))) for x in c)


def _rgb_value(c):
    if c == "none" or c is None:
        return _m.Char("none")
    return np.array([[float(c[0])], [float(c[1])], [float(c[2])]])


def _linespec(s):
    """(color, linestyle, marker) of a LineSpec ('r--o'), each None when absent"""
    color = ls = marker = None
    i = 0
    while i < len(s):
        two = s[i:i + 2]
        if two in ("--", "-."):
            ls = two
            i += 2
            continue
        word = next((w for w in ("square", "diamond", "pentagram", "hexagram") if s.startswith(w, i)), None)
        if word:
            marker = word[0]
            i += len(word)
            continue
        ch = s[i]
        if ch in "-:":
            ls = ch
        elif ch in "rgbcmykw":
            color = _NAMED[ch]
        elif ch in _MARKERS or ch == "V":
            # (the pages of xtickformat and ytickformat write the triangle V too)
            marker = ch.lower()
        else:
            raise _m._err("Error in color/linetype argument.")
        i += 1
    return color, ls, marker


def _islinespec(v):
    if not _m._istext(v):
        return False
    t = _m._text(v)
    try:
        _linespec(t)
        return bool(t)
    except _m.MatlabError:
        return False


# ------------------------------------------------------------------ the objects

# (properties whose objects lib/_matlab_fn/graphics_interactions.py makes, loaded when one is first used)
_PARTS = ("interactions", "toolbar", "datatiptemplate")


def _interactions():
    import _matlab_fn.graphics_interactions as g
    return g


class GObj(_m.HandleObj):
    """A graphics object: its type, parent, children and properties."""
    _mclass = "matlab.graphics.Graphics"
    TYPE = "graphics"
    # (the properties its display lists, in order; none: the first twelve)
    SUMMARY = ()
    # (whether its color was given, and its place in the axes' color order)
    fixed_color = False
    color_at = None
    # (how large its text is drawn, _points: ("usual", times the size of one whose FontSize was never set), ("points", n),
    # or ("box", a part of the plot box's height))
    font = ("usual", 1.0)

    def __init__(self, parent, **props):
        _m.HandleObj.__init__(self)
        self.parent = parent
        self.children = []
        self.reset_props()
        for k, v in props.items():
            self.props[k] = v
        if parent is not None:
            parent.children.append(self)
            if getattr(parent, "index_set", False):
                self.fixed_color = True
        self.touch()

    def defaults(self):
        return {}

    def reset_props(self):
        """every property at its default: the class's, or the nearest one set on an ancestor (DefaultLineLineWidth)"""
        d = self.defaults()
        for k, v in (("HandleVisibility", "on"), ("Tag", ""), ("Visible", "on"), ("CreateFcn", ""), ("DeleteFcn", "")):
            d.setdefault(k, _m.Char(v))
        d.setdefault("UserData", np.zeros((0, 0)))
        self.props.clear()
        self.props.update(d)
        self.font = GObj.font
        self.inherit()

    def inherit(self):
        font = self.font
        up = []
        o = self.parent
        while o is not None:
            up.append(o)
            o = o.parent
        if _root is not None and _root not in up:
            up.append(_root)
        for o in reversed(up):
            for (t, low), (name, v) in getattr(o, "defaults_set", {}).items():
                if t == self.TYPE:
                    GObj.mset(self, name, _m.cp(v))
        if self.TYPE == "text":
            # (an axes' title and labels follow the axes' size, not text's default)
            self.font = font

    gaps = True  # an array of these grows with placeholders where nothing is assigned

    def shown_handle(self):
        """whether searches (findobj, Children, gca, cla, close) see the object: HandleVisibility is 'on', or groot's
        ShowHiddenHandles is"""
        return self.valid and (_m._text(self.props["HandleVisibility"]) == "on" or _m._text(_root.props["ShowHiddenHandles"]) == "on")

    def unseen(self):
        """the objects under it that aren't in children: those of the other side of axes with two y-axes"""
        return []

    # (of the properties, how many a class without a SUMMARY shows)
    FIRST = 12

    def shown_keys(self):
        """the properties of the short display: SUMMARY's, or the first it has"""
        # (a line's ZData only when it has some)
        return [k for k in self.SUMMARY if k in self.props and (k != "ZData" or _m._numel(self.props[k]))] or list(self.props)[:self.FIRST]

    def brief_blocks(self):
        """the display of the object (h = plot(...) without a semicolon): its main properties; _matlab._handle_blocks"""
        name = self._mclass.split(".")[-1]
        keys = self.shown_keys()
        if not keys:
            return ["  %s with no properties." % name], []
        label = _display_label(self)
        return ["  %s with properties:" % (name + (" (%s)" % label if label else ""))], [_listing(self, keys), "  Show all properties"]

    def figure(self):
        o = self
        while o is not None and not isinstance(o, Figure):
            o = o.parent
        return o

    def touch(self):
        f = self.figure()
        if f is not None:
            f.dirty = True

    def check_valid(self):
        if not self.valid:
            raise _m._err("Invalid or deleted object.", "MATLAB:class:InvalidHandle")

    def mget(self, name):
        self.check_valid()
        low = name.lower()
        if low == "type":
            return _m.Char(self.TYPE)
        if low == "parent":
            return self.parent if self.parent is not None else _no_object()
        if low == "children":
            # (newest first, as MATLAB lists them)
            return _harr([c for c in reversed(self.children) if c.shown_handle()] or _no_object())
        if low.startswith("default") and len(low) > 7:
            return self.get_default(name)
        if low in _PARTS:
            v = _interactions().part(self, low)
            if v is not None:
                return v
        return self.get_prop(self._key(name))

    def get_default(self, name):
        cls, prop = _default_name(name)
        o = self
        while o is not None:
            if (cls.TYPE, prop.lower()) in getattr(o, "defaults_set", {}):
                return _m.cp(o.defaults_set[(cls.TYPE, prop.lower())][1])
            o = o.parent if o.parent is not None or o is _root else _root
        return self.get_factory(name)

    def get_factory(self, name):
        """the value a property has when nobody set a default for it (name: factoryLineLineWidth)"""
        cls, prop = _default_name(name)
        if (cls.TYPE, prop.lower()) in _THEME_COLORS:
            return _rgb_value(_THEME_COLORS[(cls.TYPE, prop.lower())])
        d = cls.defaults(cls.__new__(cls))
        for k, v in d.items():
            if k.lower() == prop.lower() and v is not None:
                return v
        raise _m._err("Unrecognized property '%s' for class '%s'." % (name, self._mclass), "MATLAB:class:InvalidProperty")

    def set_default(self, name, value):
        cls, prop = _default_name(name)
        d = self.__dict__.setdefault("defaults_set", {})
        if _m._istext(value) and _m._text(value).lower() in ("remove", "factory"):
            d.pop((cls.TYPE, prop.lower()), None)
        else:
            d[(cls.TYPE, prop.lower())] = (prop, _m.cp(value))

    def own_defaults(self):
        """the defaults set on this object (get(h, 'default')): a structure with a field for each"""
        d = {}
        for (t, low), (name, v) in getattr(self, "defaults_set", {}).items():
            cls = _default_name("default" + t + name)[0]
            name = next((n for n in _documented(cls) if n.lower() == low), name)
            d["default" + cls._mclass.split(".")[-1] + name] = _m.cp(v)
        return _m.Struct([d], (1, 1), list(d))

    def set_parent(self, new):
        if not isinstance(new, self.PARENTS()) or not new.valid:
            raise _m._err("Parent: a %s object can't be put in that object." % self.TYPE, "MATLAB:hg:InvalidParent")
        old = self.parent
        if old is new:
            return
        up = new
        while up is not None:
            if up is self:
                raise _m._err("Parent: an object can't be put in itself.", "MATLAB:hg:InvalidParent")
            up = up.parent
        new.adopting(self)
        self.touch()
        f = self.figure()
        if old is not None and self in old.children:
            old.children.remove(self)
        if f is not None and f.current_axes is self and new.figure() is not f:
            f.current_axes = None
        self.parent = new
        new.children.append(self)

    def PARENTS(self):
        return (Axes, Group)

    def adopting(self, o):
        """called before o is put in this object: a transform refuses what it can't move"""

    def set_children(self, value):
        """Children: the same objects in another order (the first is in front)"""
        new = _m._handles(value)
        old = [c for c in self.children if c.shown_handle()]
        if len(new) != len(old) or set(map(id, new)) != set(map(id, old)):
            raise _m._err("Children: the new value must be the same objects in another order.", "MATLAB:hg:InvalidChildren")
        self.children = [c for c in self.children if not c.shown_handle()] + new[::-1]

    def get_prop(self, k):
        return self.props[k]

    def mset(self, name, value):
        self.check_valid()
        low = name.lower()
        if low == "parent":
            self.set_parent(value)
            self.touch()
            return
        if low == "children":
            self.set_children(value)
            self.touch()
            return
        if low == "type":
            raise _m._err("The 'Type' property is read-only.", "MATLAB:class:SetProhibited")
        if low.startswith("default") and len(low) > 7:
            self.set_default(name, value)
            return
        if low in _PARTS and _interactions().set_part(self, low, value):
            self.touch()
            return
        try:
            k = self._key(name)
        except _m.MatlabError:
            # (MATLAB's objects have many more properties than are modeled here:
            # one set is kept, so that get returns it, and has no effect on the drawing)
            k = name
            self.props[k] = None
        self.set_prop(k, _converted(self, k, value))
        if low == "fontsize":
            self.font = _font_given(self, value)
        self.touch()
        for g in _AFTER:
            g()

    def set_prop(self, k, value):
        self.props[k] = value

    def delete(self):
        _invalidate(self)
        if self.parent is not None and self in self.parent.children:
            self.parent.children.remove(self)
        self.touch()
        _prune_links()


# (called after each graphics function and each property set, and before figures are shown:
# lib/_matlab_fn/graphics_objects.py's linkprop and linkdata)
_AFTER = []
_BEFORE_SHOWN = []
def _display_label(o):
    """what an object's display puts in parentheses after its class: a figure's number, a text's string, another
    object's DisplayName, or its Tag; '' for none (or a text of several lines)"""
    if not o.valid:
        return ""
    if isinstance(o, Figure):
        n = o.get_prop("Number")
        return "%d" % int(_f(n)) if _m._numel(n) else ""
    for k in ("String",) if isinstance(o, Text) else ("DisplayName", "Tag"):
        v = o.props.get(k)
        if _m._istext(v) and _m._numel(v) and type(v) is not _m.StrArr and (type(v) is not _m.Char or _m._dims(v)[0] == 1):
            t = _m._text(v)
            if t and "\n" not in t:
                return t
    return ""


def _shown_value(o, k):
    """property k of o as its display and get(o) print it"""
    v = o.mget(k)
    if v is None:
        return "[]"
    if _m._isnumlike(v) and not _m._istext(v) and _m._numel(v) == 0:
        if k in ("Parent", "Children", "CurrentFigure", "CurrentAxes", "Legend"):
            return "[0×0 GraphicsPlaceholder]"
        d = _m._dims(v)
        return "[]" if d == (0, 0) else "[%s %s]" % (_m._dimstr(d), _m.class_(v))
    if type(v) is _m.Char and k != "HandleVisibility" and _m._text(v) in ("on", "off"):
        # (an on/off property's value is not text: no quotes)
        d = _m.Char("on") if k == "Visible" else o.defaults().get(k)
        if type(d) is _m.Char and _m._text(d) in ("on", "off"):
            return _m._text(v)
    return _m._brief(v, False)


def _listing(o, keys):
    """a line for each property: its name, right-aligned, and its value"""
    w = max(len(k) for k in keys)
    return "\n".join("    %s: %s" % (k.rjust(w), _shown_value(o, k)) for k in keys)


def array_blocks(v):
    """the display of an array of handles: its size and class ("graphics" when they differ), then a line for each object,
    its class and label (_matlab._blocks)"""
    names = [o._mclass.split(".")[-1] for o in v.a]
    # (no objects at all: the class of an empty array)
    name = "graphics" if len(set(o._mclass for o in v.a)) > 1 else _m.class_(v).split(".")[-1]
    w = max([len(n) for n in names] + [0])
    labels = [_display_label(o) if isinstance(o, GObj) else "" for o in v.a]
    rows = ["%s    (%s)" % (n.ljust(w), t) if t else n for n, t in zip(names, labels)]
    if not rows:
        return [], ["  %s empty GraphicsPlaceholder array." % _m._dimstr(v.shape)], False
    if len(v.shape) == 2 and v.shape[0] == 1 and len(rows) > 1:
        # (a row's objects stand side by side, their classes alone: pie's page)
        rows = ["  " + "    ".join(n.ljust(w) for n in names)]
    return ["  %s %s array:" % (_m._dimstr(v.shape), name)], ["\n".join("  " + r for r in rows)], True


def _invalidate(o):
    """o and everything under it deleted: deleting (or closing) an object deletes its children"""
    if not o.valid:
        return
    if not getattr(o, "leaving", False):
        # (its DeleteFcn first, with the object still there)
        o.leaving = True
        _callback(o, "DeleteFcn")
        if not o.valid:
            return
    o.valid = False
    for c in list(o.children) + o.unseen():
        _invalidate(c)
    if isinstance(o, Figure) and isinstance(o.__dict__.get("suptitle"), GObj):
        _invalidate(o.suptitle)
    if isinstance(o, Figure) and o.__dict__.get("annotations"):
        _invalidate(o.annotations)
    # (an axes' title, subtitle and labels are its own, not among its children: deleted with it, Codex final round on
    # #8833)
    for name in ("title", "subtitle", "xlabel", "ylabel", "zlabel"):
        t = getattr(o, name, None)
        if isinstance(t, GObj):
            _invalidate(t)
    # (its legend and colorbar too: closing a figure deletes them with their axes, Codex train review on #12733)
    for name in ("legend", "colorbar", "right_axes", "baseline", "bubble_legend"):
        t = getattr(o, name, None)
        if isinstance(t, GObj) and t is not o:
            _invalidate(t)
    # (and a legend's title, a colorbar's label)
    if isinstance(o, (Legend, Colorbar)):
        t = o.props["Title" if isinstance(o, Legend) else "Label"]
        if t is not None:
            _invalidate(t)


def _callback_of(o, name):
    """(function handle, more arguments) of o's callback property, or None when it is empty; text is refused"""
    fn = o.props.get(name)
    more = []
    if type(fn) is _m.Cell and fn.a:
        fn, more = fn.a[0], list(fn.a[1:])
    if fn is None or _m._istext(fn) and not _m._text(fn).strip() or not _m._iscallable(fn) and _m._numel(fn) == 0:
        return None
    if not _m._iscallable(fn):
        raise _m._err("%s: a callback given as text is not supported: use a function handle." % name)
    return fn, more


def _callback(o, name):
    """the function handle, or {function handle, more arguments}, in o's property name called with o and an empty event;
    its error is a warning, as MATLAB reports a callback's"""
    fn = _callback_of(o, name)
    if fn is None:
        return
    fn, more = fn
    try:
        _m._call(fn, [o, np.zeros((0, 0))] + more, 0)
    except _m.MatlabError as e:
        _m.warning_("Error while evaluating %s %s.\n%s" % (type(o).__name__, name, e))


_COLOR_WORDS = ("none", "auto", "flat", "interp", "texturemap", "factory", "remove")


def _converted(o, k, value):
    """a property's value as its object keeps it: a color name, short name or hex code as its RGB triplet, an on/off
    property's logical or number as 'on' or 'off'; another value for either is refused"""
    if k.lower().endswith("color") and _m._istext(value):
        t = _m._text(value).strip().lower()
        return _m.Char(t) if t in _COLOR_WORDS else _rgb_value(_color(value))
    if k == "HandleVisibility":
        t = _m._text(value).lower() if _m._istext(value) else ""
        if t not in ("on", "off", "callback"):
            raise _m._err("HandleVisibility must be 'on', 'callback' or 'off'.", "MATLAB:datatypes:InvalidEnumValueFor")
        return _m.Char(t)
    if k == "FaceAlpha" and isinstance(o, Surface) and _m._istext(value):
        # (a number given as text, as mesh's page does: the number)
        try:
            return float(_m._text(value))
        except ValueError:
            return value
    d = o.defaults().get(k) if k != "Visible" else _m.Char("on")
    if type(d) is _m.Char and _m._text(d) in ("on", "off"):
        if _m._istext(value):
            t = _m._text(value).lower()
            t = {"true": "on", "false": "off"}.get(t, t)
        else:
            t = ""
            if _m._isnumlike(value) and _m._numel(value) == 1:
                t = "on" if _f(value) else "off"
        if t not in ("on", "off"):
            raise _m._err("%s must be 'on' or 'off'." % k, "MATLAB:datatypes:onoffboolean:IncorrectValue")
        return _m.Char(t)
    return value


# (the colors of the light theme that aren't those of the objects drawn here: MathWorks' get and Default Property Values
# pages, which print four digits)
_THEME_COLORS = {("line", "color"): (0.1294, 0.1294, 0.1294), ("text", "color"): (0.1294, 0.1294, 0.1294)}


def _documented(cls):
    from _matlab_fn._graphics_props import documented
    return documented(cls) or []


def isprop_(x, name):
    """isprop of a graphics object, or of an array for each element: whether its class's page lists the property"""
    if not _m._istext(name) or type(name) is _m.StrArr:
        r = lambda o: False
    else:
        n = _m._text(name)

        def r(o):
            names = _documented(type(o))
            if n not in names and any(n.lower() == k.lower() for k in names + list(o.defaults())):
                raise _m._err("isprop: whether a %s object has a property written '%s' is not documented, and so not supported "
                              "in Sagebrush." % (o._mclass.split(".")[-1], n))
            return n in names
    if type(x) is not _m.HandleArr:
        return r(x)
    return _m._box(np.array([r(o) for o in x.a], dtype=bool).reshape(_m._stored(x.shape)))


def _default_name(name):
    """(class, property) of a default property's name: DefaultLineLineWidth is a line's LineWidth"""
    low = name[7:].lower()
    for cls in sorted((c for c in _gobj_classes(GObj) if low.startswith(c.TYPE) and len(low) > len(c.TYPE)), key=lambda c: -len(c.TYPE)):
        return cls, name[7 + len(cls.TYPE):]
    raise _m._err("There is no %s property." % name, "MATLAB:class:InvalidProperty")


def _gobj_classes(c):
    out = []
    for k in c.__subclasses__():
        out += [k] + _gobj_classes(k)
    return out


def _harr(objs):
    if type(objs) is _m.HandleArr:
        return objs
    if not objs:
        return np.zeros((0, 1))
    if len(objs) == 1:
        return objs[0]
    return _m.HandleArr(list(objs), (len(objs), 1))


class Group(GObj):
    """hggroup's object: axes objects handled as one (hgtransform's, which also moves them, is made in
    lib/_matlab_fn/graphics_objects.py)"""
    _mclass = "matlab.graphics.primitive.Group"
    TYPE = "hggroup"

    def defaults(self):
        return {"Visible": _m.Char("on"), "DisplayName": _m.Char("")}

    def adopting(self, o):
        self.parent.adopting(o)

    def drawn(self):
        """what is drawn of it: its objects, none while it is invisible"""
        return [] if _m._text(self.props["Visible"]) == "off" else _drawn(self.children)


def _drawn(objs):
    """the objects to draw, the groups' in the groups' places"""
    return [d for c in objs if c.valid for d in (c.drawn() if isinstance(c, Group) else [c])]


def _members(objs):
    """the objects themselves, those in groups too"""
    return [d for c in objs for d in (_members(c.children) if isinstance(c, Group) else [c])]


def _no_object():
    """what a property without an object holds: a 0-by-0 GraphicsPlaceholder array"""
    return _m.HandleArr([], (0, 0))


class Root(GObj):
    _mclass = "matlab.ui.Root"
    TYPE = "root"

    def set_parent(self, new):
        raise _m._err("Parent: groot has no parent.", "MATLAB:hg:InvalidParent")

    def delete(self):
        raise _m._err("groot cannot be deleted.", "MATLAB:hg:InvalidObject")

    def defaults(self):
        return {"ShowHiddenHandles": _m.Char("off"), "CurrentFigure": None, "ScreenSize": np.array([[1.0], [1.0], [1920.0], [1080.0]])}

    def get_prop(self, k):
        if k == "CurrentFigure":
            f = _current_figure()
            return f if f is not None else _no_object()
        return self.props[k]

    def set_prop(self, k, value):
        if k == "CurrentFigure":
            if not isinstance(value, Figure) or not value.valid:
                raise _m._err("CurrentFigure must be a figure.")
            _select(value)
            return
        self.props[k] = value


class GraphicsTheme(_m.HandleObj):
    """a figure's Theme (the theme page): Name and BaseColorStyle, both read-only"""
    _mclass = "matlab.graphics.theme.GraphicsTheme"

    def __init__(self):
        _m.HandleObj.__init__(self)
        self.props = {"Name": _m.Char("Light Theme"), "BaseColorStyle": _m.Char("light")}

    def mset(self, name, value):
        raise _m._err("The '%s' property of a graphics theme is read-only." % self._key(name), "MATLAB:class:SetProhibited")


_LIGHT = GraphicsTheme()


def _theme(v, auto=False):
    """a value of a figure's Theme as its object: the light theme is the only one here"""
    if isinstance(v, GraphicsTheme):
        return v
    w = _m._text(v).lower() if _m._istext(v) else ""
    if w == "dark":
        raise _m._err("The dark theme is not supported in Sagebrush: its colors are not documented. Set a figure's Color and the colors of its axes instead.")
    if w != "light" and not (auto and w == "auto"):
        raise _m._err("The theme must be \"light\", \"dark\"" + (", \"auto\"" if auto else "") + " or a GraphicsTheme object.")
    return _LIGHT


class Figure(GObj):
    _mclass = "matlab.ui.Figure"
    TYPE = "figure"
    SUMMARY = ("Number", "Name", "Color", "Position", "Units")

    def __init__(self, number, **props):
        self.dirty = True
        self.current_axes = None
        GObj.__init__(self, _root, Number=float(number), **props)

    def defaults(self):
        return {"Number": 1.0, "Name": _m.Char(""), "Visible": _m.Char("on"), "Color": _rgb_value((1, 1, 1)),
                "Position": np.array([[100.0], [100.0], [560.0], [420.0]]), "CurrentAxes": None, "NumberTitle": _m.Char("on"),
                "Units": _m.Char("pixels"), "Tag": _m.Char(""), "UserData": np.zeros((0, 0)), "IntegerHandle": _m.Char("on"),
                "CloseRequestFcn": _m.Char("closereq"), "InnerPosition": None,
                "Theme": _LIGHT, "ThemeMode": _m.Char("auto"),
                # (lengths in inches, read in PaperUnits: _matlab_fn/_paper.py)
                "PaperUnits": _m.Char("inches"), "PaperType": _m.Char("usletter"), "PaperSize": _colvec([8.5, 11.0]),
                "PaperOrientation": _m.Char("portrait"), "PaperPosition": _colvec([0.25, 2.5, 8.0, 6.0]), "PaperPositionMode": _m.Char("auto"),
                "Alphamap": _colvec([k / 63 for k in range(64)])}

    def get_prop(self, k):
        if k == "CurrentAxes":
            a = _current_axes(self)
            return a if a is not None else np.zeros((0, 0))
        if k == "Number" and _m._text(self.props["IntegerHandle"]) == "off":
            return np.zeros((0, 0))
        if k in ("Position", "InnerPosition"):
            # (kept in pixels; read in the figure's Units)
            return _colvec(_screen_units(_vec(self.props["Position"]), _m._text(self.props["Units"]).lower(), False))
        if k.startswith("Paper") and k in self.defaults():
            from _matlab_fn import _paper
            return _paper.get(self, k)
        return self.props[k]

    def set_prop(self, k, value):
        if k == "Number":
            raise _m._err("Unable to set the 'Number' property of class 'Figure' because it is read-only.", "MATLAB:class:SetProhibited")
        if k == "CurrentAxes":
            if not isinstance(value, Axes) or not value.valid or value.figure() is not self:
                raise _m._err("CurrentAxes must be an axes of the figure.")
            self.current_axes = value
            return
        if k.startswith("Paper") and k in self.defaults():
            from _matlab_fn import _paper
            _paper.put(self, k, value)
            return
        if k in ("Position", "InnerPosition"):
            v = _vec(value)
            if len(v) != 4 or not all(math.isfinite(t) for t in v) or v[2] <= 0 or v[3] <= 0:
                raise _m._err("Position must be [left bottom width height], finite, with a positive width and height.")
            # (axes placed in units other than the figure's own stay where they are, and as large)
            fixed = [(a, a.position()) for a in self.axes() if getattr(a, "manual_pos", None) and _m._text(a.props["Units"]).lower() != "normalized"]
            self.props["Position"] = _colvec(_screen_units(v, _m._text(self.props["Units"]).lower(), True))
            for a, at in fixed:
                a.manual_pos = _normalized(at, _m._text(a.props["Units"]).lower(), self)
            return
        if k == "Units":
            value = _units_word(value)
        if k == "Theme":
            # (a theme that is set stays: ThemeMode 'manual')
            value = _theme(value)
            self.props["ThemeMode"] = _m.Char("manual")
        if k == "ThemeMode":
            if not _m._istext(value) or _m._text(value).lower() not in ("auto", "manual"):
                raise _m._err("ThemeMode must be 'auto' or 'manual'.")
            value = _m.Char(_m._text(value).lower())
        if k == "Alphamap":
            value = _alphamap_value(value)
        if k == "IntegerHandle" and _m._text(value) == "on" and _m._text(self.props[k]) == "off":
            # (it takes the next free number)
            self.props["Number"] = _free_number()
        self.props[k] = value

    def axes(self):
        """its axes, those in a tiled layout too"""
        return [a for c in self.children for a in (c.children if isinstance(c, TiledLayout) else [c]) if isinstance(a, Axes) and a.valid]

    def reset_props(self):
        number = self.props.get("Number", 1.0)
        GObj.reset_props(self)
        self.props["Number"] = number

    def reset_own(self):
        """every property at its default but those MathWorks' reset and clf pages list: the number, the size on the screen
        and on paper, the window's behaviour and tools"""
        keep = {k: v for k, v in self.props.items() if k.lower() in
                ("position", "units", "integerhandle", "visible", "windowstyle", "menubar", "toolbar", "paperposition", "paperunits")}
        self.reset_props()
        self.props.update(keep)
        self.colormap = None

    def set_parent(self, new):
        if new is not _root:
            raise _m._err("Parent: a figure's parent is groot.", "MATLAB:hg:InvalidParent")

    def delete(self):
        _invalidate(self)
        if self in _state["figs"]:
            _state["figs"].remove(self)
        if self in _root.children:
            _root.children.remove(self)
        if _state["fig"] is self:
            _state["fig"] = None
        _prune_links()

    def touch(self):
        self.dirty = True


class Text(GObj):
    _mclass = "matlab.graphics.primitive.Text"
    TYPE = "text"

    def delete(self):
        GObj.delete(self)
        # (an axes' or a layout's title or label: a new empty one takes its place)
        for name in ("title", "subtitle", "xlabel", "ylabel", "zlabel", "suptitle"):
            if self.parent is not None and self.parent.__dict__.get(name) is self:
                new = None
                if name != "suptitle":
                    new = type(self)(None, **({"FontWeight": _m.Char("bold")} if name == "title" else {}))
                    new.parent = self.parent
                    new.inherit()
                    if isinstance(self.parent, Axes):
                        new.props["HandleVisibility"] = _m.Char("off")
                setattr(self.parent, name, new)
        o = self.parent
        k = "Title" if isinstance(o, Legend) else "Label"
        if isinstance(o, (Legend, Colorbar)) and o.props[k] is self:
            o.props[k] = None

    def defaults(self):
        return {"String": _m.Char(""), "Position": np.array([[0.0], [0.0], [0.0]]), "Color": _rgb_value((0, 0, 0)), "FontSize": 10.0,
                "FontWeight": _m.Char("normal"), "HorizontalAlignment": _m.Char("left"), "VerticalAlignment": _m.Char("middle"),
                "Rotation": 0.0, "Interpreter": _m.Char("tex"), "Visible": _m.Char("on")}


def _number_text(v):
    """a line of a label: text as it is, a number as sprintf('%g', v) writes it (MathWorks' ylabel page)"""
    if not _m._istext(v) and _m._isnumlike(v) and _m._numel(v) == 1:
        return _m._text(_m._call(_m._B["sprintf"], [_m.Char("%g"), v], 1))
    return _m._text(v)


def _text_value(v):
    """a title or label's text: char, string or a cell of lines"""
    if type(v) is _m.Cell:
        return "\n".join(_number_text(e) for e in v.a)
    if type(v) is _m.StrArr:
        return "\n".join(v.a)
    if _m._istext(v):
        return _m._text(v)
    return _m._text(_m.num2str_(v))


def _tex(h, s, prop="Interpreter"):
    """s as the TeX markup the figure's text is drawn from (lib/_matlab_tex.py),
    as h's interpreter says: 'tex' (the default) as it is, 'none' its
    markup characters escaped, 'latex' translated (an error for what of LaTeX is not supported)"""
    it = _m._text(h.props.get(prop, _m.Char("tex"))).lower() if h is not None else "tex"
    if it == "tex":
        return _in_font(h, s)
    if it == "none":
        return _in_font(h, _mtex.literal(s))
    if it == "latex":
        return _mtex.latex(s)
    raise _m._err("%s must be 'tex', 'latex' or 'none'." % prop)


def _tex_checked(h, s, prop="Interpreter"):
    """_tex, and the markup checked now (an error at the call, not when drawn)"""
    t = _tex(h, s, prop)
    _mtex.check(t)
    return t


# (FontUnits, in points as drawn: a figure's pixel is one of the picture's, which has 100 to the inch)
_FONT_UNITS = {"points": 1.0, "pixels": 72 / 100, "inches": 72.0, "centimeters": 72 / 2.54}


def _font_given(o, v):
    """GObj.font of o with the FontSize v, in its FontUnits; as it was where v is no size"""
    s = _vec(v) if _m._isnumlike(v) and not _m._istext(v) else []
    if len(s) != 1 or not math.isfinite(s[0]) or s[0] <= 0:
        return o.font
    u = o.props.get("FontUnits")
    u = _m._text(u).lower() if u is not None and _m._istext(u) else "points"
    return ("box", s[0]) if u == "normalized" else ("points", s[0] * _FONT_UNITS.get(u, 1.0))


def _font_from(o):
    """the axes whose FontSize (and FontName) o's text follows, not having its own: its title's, labels', legend's or
    colorbar's (MathWorks' Axes page, FontSize); or None"""
    ax = o.parent
    if o.font != GObj.font or not isinstance(ax, Axes):
        return None
    return ax if isinstance(o, AxesPart) or any(o is t for t in (ax.title, ax.subtitle, ax.xlabel, ax.ylabel, ax.zlabel)) else None


def _font_of(o):
    """o.font, or what it is from its axes: 110% of the axes' size for a title or label, 90% for a legend or colorbar"""
    ax = _font_from(o)
    if ax is None:
        return o.font
    kind, v = ax.font
    return kind, v if kind == "usual" else v * (0.9 if isinstance(o, AxesPart) else 1.1)


def _points(o, usual):
    """the size, in points, o's text is drawn at; usual: the one it is drawn at when no FontSize is set"""
    kind, v = _font_of(o)
    if kind == "box":
        ax = o
        while ax is not None and not isinstance(ax, Axes):
            ax = ax.parent
        h = _fig_size(o.figure())[1]
        if ax is not None:
            h *= _normalized(ax.position(), _m._text(ax.props["Units"]).lower(), o.figure())[3]
        return v * h * _FONT_UNITS["pixels"]
    return v * usual if kind == "usual" else v


def _text_points(c):
    """the size, in points, of a text in the axes: its FontSize, in its FontUnits"""
    return _f(c.props["FontSize"]) if c.font[0] == "usual" else _points(c, 10.0)


def _sized(o, usual):
    """the fontsize argument for o's text, none when it is drawn at its usual size"""
    return {} if _font_of(o) == GObj.font else {"fontsize": _points(o, usual)}


def _tex_sized(o, s, usual):
    """the markup s in o's size, where the renderer takes no size (lib/_matlab_tex.py: at most 1000 points)"""
    size = _sized(o, usual)
    return _each_line("\\fontsize{%.6f}" % min(1000.0, max(0.01, size["fontsize"])), s) if size and s else s


def _each_line(mark, s):
    # (each line of a text is drawn, and its markup read, by itself)
    return "\n".join(mark + t for t in s.split("\n"))


def _own_font(o):
    # (font_named: a chart whose FontName is there from the start says whether it was set)
    if not getattr(o, "font_named", True):
        return None
    v = next((o.props[k] for k in o.props if k.lower() == "fontname"), None) if o is not None else None
    v = _m._text(v).strip() if v is not None and _m._istext(v) else ""
    # (the root's FixedWidthFontName is the system's: here the page's own)
    return "monospace" if v.lower() == "fixedwidth" else v if _mtex.is_font(v) else None


def _in_font(o, s):
    """the markup s in o's FontName, or that of the axes whose title, label, legend or colorbar o is"""
    if o is None or not s:
        return s
    name, ax = _own_font(o), o.parent
    if name is None and isinstance(ax, Axes) and (isinstance(o, AxesPart) or any(o is t for t in (ax.title, ax.subtitle, ax.xlabel, ax.ylabel, ax.zlabel))):
        name = _own_font(ax)
    return _each_line("\\fontname{%s}" % name, s) if name else s


class Axes(GObj):
    _mclass = "matlab.graphics.axis.Axes"
    TYPE = "axes"
    SUMMARY = ("XLim", "YLim", "XScale", "YScale", "GridLineStyle", "Position", "Units")

    def __init__(self, fig, grid=None):
        GObj.__init__(self, fig)
        self.grid = grid  # (m, n, [indices]) of subplot, or None
        self.color_index = 0
        # (whether ColorOrderIndex was set)
        self.index_set = False
        # (the next plotted line's series index: LineStyleOrder restyles a line by the index it was created with)
        self.series_index = 0
        self.title = Text(None, FontWeight=_m.Char("bold"))  # (TitleFontWeight's documented default)
        self.xlabel = Text(None)
        self.ylabel = Text(None)
        self.zlabel = Text(None)
        self.subtitle = Text(None)
        for t in (self.title, self.xlabel, self.ylabel, self.zlabel, self.subtitle):
            t.parent = self
            t.inherit()
            t.props["HandleVisibility"] = _m.Char("off")
        self.legend = None
        self.colorbar = None

    def PARENTS(self):
        return (Figure, TiledLayout)

    def defaults(self):
        return {"XLim": np.array([[0.0], [1.0]]), "YLim": np.array([[0.0], [1.0]]), "ZLim": np.array([[-1.0], [1.0]]),
                "XLimMode": _m.Char("auto"), "YLimMode": _m.Char("auto"), "ZLimMode": _m.Char("auto"),
                "XLimitMethod": _m.Char("tickaligned"), "YLimitMethod": _m.Char("tickaligned"), "ZLimitMethod": _m.Char("tickaligned"),
                "NextPlot": _m.Char("replace"), "XScale": _m.Char("linear"), "YScale": _m.Char("linear"), "ZScale": _m.Char("linear"),
                "DataAspectRatio": np.array([[1.0], [1.0], [1.0]]), "ZTick": np.zeros((0, 0)), "ZTickMode": _m.Char("auto"),
                "ZTickLabel": _m.Cell([], (0, 1)), "ZTickLabelMode": _m.Char("auto"),
                "PlotBoxAspectRatio": np.array([[1.0], [1.0], [1.0]]), "PlotBoxAspectRatioMode": _m.Char("auto"),
                "XGrid": _m.Char("off"), "YGrid": _m.Char("off"), "ZGrid": _m.Char("off"), "Box": _m.Char("on"),
                "TickLabelInterpreter": _m.Char("tex"), "LineStyleOrder": _m.Char("-"), "LineStyleCyclingMethod": _m.Char("aftercolor"),
                "FontSize": 10.0, "XTick": np.zeros((0, 0)), "YTick": np.zeros((0, 0)), "XTickMode": _m.Char("auto"),
                "YTickMode": _m.Char("auto"), "XTickLabel": _m.Cell([], (0, 1)), "YTickLabel": _m.Cell([], (0, 1)),
                "XTickLabelMode": _m.Char("auto"), "YTickLabelMode": _m.Char("auto"),
                "XTickLabelRotation": 0.0, "YTickLabelRotation": 0.0, "ZTickLabelRotation": 0.0,
                "CLim": np.array([[0.0], [1.0]]), "CLimMode": _m.Char("auto"), "Colormap": None,
                "DataAspectRatioMode": _m.Char("auto"), "CameraViewAngleMode": _m.Char("auto"), "Visible": _m.Char("on"), "XDir": _m.Char("normal"),
                "YDir": _m.Char("normal"), "Position": np.array([[0.13], [0.11], [0.775], [0.815]]),
                "InnerPosition": None, "Units": _m.Char("normalized"),
                # (a camera property's value is in props only while it is set: _Proj, camera_value)
                "CameraPositionMode": _m.Char("auto"), "CameraTargetMode": _m.Char("auto"), "CameraUpVectorMode": _m.Char("auto"),
                "Projection": _m.Char("orthographic"), "ALim": np.array([[0.0], [1.0]]), "ALimMode": _m.Char("auto"), "Alphamap": None,
                "ColorOrder": np.array(COLOR_ORDER).T.copy(), "ColorOrderIndex": 1.0, "View": np.array([[0.0], [90.0]]),
                "Layer": _m.Char("bottom"), "TickDir": _m.Char("in"), "LineWidth": 0.5,
                # (properties computed when read: get_prop)
                "Title": None, "XLabel": None, "YLabel": None, "ZLabel": None, "Subtitle": None, "Legend": None}

    def mget(self, name):
        if name.lower() == "layout" and self.valid and self.in_tiles():
            return TileOptions(self)
        return GObj.mget(self, name)

    def _key(self, name):
        return _CAMERA.get(name.lower()) or GObj._key(self, name)

    def camera_value(self, k, ask=True):
        """a camera property's value: the one set, or the automatic one.  ask: refused where MathWorks' pages leave the
        automatic one open (how far the camera is, and so its angle, with an aspect ratio set)"""
        if k in self.props:
            return self.props[k]
        if ask and k in ("CameraPosition", "CameraViewAngle") and (_ratio_set(self, "DataAspectRatio") or _ratio_set(self, "PlotBoxAspectRatio")):
            raise _m._err("%s: its automatic value while an aspect ratio is set (axis equal, daspect, pbaspect) is not known in Sagebrush; "
                          "a value that was set can be read." % k)
        p = _Proj(self)
        if k == "CameraViewAngle":
            return p.angle()
        if k == "CameraUpVector":
            return _colvec([0.0, 0.0, 1.0] if self.is3d() else [0.0, 1.0, 0.0])
        return _colvec(p.data(p.at if k == "CameraTarget" else p.eye()))

    def set_camera(self, k, value):
        """a camera property set (value None: automatic again)"""
        if value is None:
            self.props.pop(k, None)
        else:
            if k == "CameraViewAngle":
                if not _m._isnumlike(value) or _m._istext(value) or _m._numel(value) != 1 or not 0 < _f(value) < 180:
                    raise _m._err("CameraViewAngle must be an angle in degrees, more than 0 and less than 180.")
                value = float(_f(value))
            else:
                a = None if _m._istext(value) or not _m._isnumlike(value) or _m._numel(value) != 3 else _m._farr(value)
                if a is None or a.dtype.kind == "c" or not np.isfinite(a).all():
                    raise _m._err("%s must be a vector of 3 finite real numbers." % k)
                value = _colvec(_vec(value))
                if k == "CameraUpVector" and not any(_vec(value)):
                    raise _m._err("CameraUpVector must not be [0 0 0].")
            if not self.is3d() and any(_flat_only(c) for c in self.children):
                raise _m._err("%s: Sagebrush can't move the camera of axes seen from above that hold images, bars, areas, contours or "
                              "the like." % k)
            self.props[k] = value
        self.props[k + "Mode"] = _m.Char("auto" if value is None else "manual")
        self.angle_held = False
        if "CameraPosition" in self.props:
            # (View follows the camera)
            f = _Proj(self).T[2]
            az = math.degrees(math.atan2(f[0], -f[1])) if math.hypot(f[0], f[1]) > 1e-12 else 0.0
            self.props["View"] = _colvec([az, math.degrees(math.asin(max(-1.0, min(1.0, f[2]))))])

    def camera_moved(self):
        """whether the camera was moved, or its angle set (axis vis3d only holds the angle)"""
        return any(k in self.props for k in ("CameraPosition", "CameraTarget", "CameraUpVector")) or (
            "CameraViewAngle" in self.props and not getattr(self, "angle_held", False))

    def seen_from(self, az, el):
        """view: the camera at its automatic distance again, its up direction automatic"""
        for k in ("CameraPosition", "CameraUpVector"):
            self.props.pop(k, None)
            self.props[k + "Mode"] = _m.Char("auto")
        self.props["View"] = _colvec([az, el])

    def get_prop(self, k):
        if k in _CAMERA_NAMES:
            return _m.cp(self.camera_value(k))
        if k == "ALim" and _m._text(self.props["ALimMode"]) == "auto":
            return self.auto_alim()
        if k == "Alphamap" and self.props[k] is None:
            return self.figure().props["Alphamap"]
        if k == "Title":
            return self.title
        if k == "XLabel":
            return self.xlabel
        if k == "YLabel":
            return self.ylabel
        if k == "ZLabel":
            return self.zlabel
        if k == "Subtitle":
            return self.subtitle
        if k == "Legend":
            return self.legend if self.legend is not None else _no_object()
        if k in ("Position", "InnerPosition"):
            return _colvec(self.position())
        if k in ("XLim", "YLim", "ZLim") and _m._text(self.props[k + "Mode"]) == "auto":
            return self.auto_limits(k[0])
        if k in ("XLim", "YLim", "ZLim"):
            lo, hi = _vec(self.props[k])
            if math.isinf(lo) or math.isinf(hi):
                # (an infinite limit is the data's own end there, as it is when the limits are read)
                r = self.data_range(k[0])
                if math.isinf(lo):
                    lo = r[0] if r is not None else 0.0 if hi > 0 else hi - 1
                    lo = lo if lo < hi else hi - 1
                if math.isinf(hi):
                    hi = r[1] if r is not None else 1.0 if lo < 1 else lo + 1
                    hi = hi if hi > lo else lo + 1
            return np.array([[lo], [hi]])
        if k == "CLim" and _m._text(self.props["CLimMode"]) == "auto":
            return self.auto_clim()
        if k in ("XTick", "YTick", "ZTick") and _m._text(self.props[k + "Mode"]) == "auto":
            l = _vec(self.get_prop(k[0] + "Lim"))
            at = self.bar_ticks(k[0])
            if at:
                return _colvec(at)
            if _m._text(self.props[k[0] + "Scale"]) == "log":
                at = _decades(l[0], l[1])
                if at:
                    return _colvec([10.0 ** p for p in at])
            return _colvec(_tick_values(l[0], l[1], 3 if k == "ZTick" and self.is3d() else 5))
        if k in ("XTickLabel", "YTickLabel", "ZTickLabel") and _m._text(self.props[k + "Mode"]) == "auto":
            t = _vec(self.get_prop(k[0] + "Tick"))
            label = self.rulers[k[0]].get("label")
            if label is not None:
                if _m._text(self.props[k[0] + "Scale"]) == "log":
                    raise _m._err("A tick label format on a logarithmic axis is not supported in Sagebrush: use %stickformat('auto')." % k[0].lower())
                return _m.Cell([_m.Char(label(v)) for v in t], (len(t), 1))
            if _m._text(self.props[k[0] + "Scale"]) == "log" and t and all(v > 0 and v == 10.0 ** round(math.log10(v)) for v in t):
                return _m.Cell([_m.Char("10^{%d}" % round(math.log10(v))) for v in t], (len(t), 1))
            return _m.Cell([_m.Char(_m._text(_m.num2str_(v))) for v in t], (len(t), 1))
        if k == "ColorOrderIndex":
            return float(self.slots(self.color_index)[0] + 1)
        if k == "Colormap":
            return self.props["Colormap"] if self.props["Colormap"] is not None else self.figure_colormap()
        return self.props[k]

    def set_prop(self, k, value):
        if k in _CAMERA_NAMES:
            self.set_camera(k, value)
            return
        if k[:-4] in _CAMERA_NAMES or k == "ALimMode":
            t = _m._text(value).lower() if _m._istext(value) else ""
            if t not in ("auto", "manual"):
                raise _m._err("%s must be 'auto' or 'manual'." % k)
            if k == "ALimMode":
                self.props["ALim"], self.props[k] = self.get_prop("ALim"), _m.Char(t)
            else:
                self.set_camera(k[:-4], self.camera_value(k[:-4], False) if t == "manual" else None)
            return
        if k == "Projection":
            t = _m._text(value).lower() if _m._istext(value) else ""
            if t not in ("orthographic", "perspective"):
                raise _m._err("Projection must be 'orthographic' or 'perspective'.")
            value = _m.Char(t)
        if k == "View":
            v = _vec(value)
            if len(v) != 2 or not all(math.isfinite(t) for t in v):
                raise _m._err("View must be [azimuth elevation], in degrees.")
            self.seen_from(*v)
            return
        if k == "ALim":
            v = _vec(value) if _m._isnumlike(value) and not _m._istext(value) else []
            if len(v) != 2 or not v[0] < v[1] or not all(math.isfinite(t) for t in v):
                raise _m._err("ALim must be a vector of 2 finite increasing numbers.")
            self.props[k], self.props["ALimMode"] = _colvec(v), _m.Char("manual")
            return
        if k == "Alphamap":
            value = _alphamap_value(value)
        if k in ("Title", "XLabel", "YLabel", "ZLabel", "Subtitle"):
            target = {"Title": self.title, "XLabel": self.xlabel, "YLabel": self.ylabel, "ZLabel": self.zlabel, "Subtitle": self.subtitle}[k]
            if isinstance(value, Text):
                if value is not target:
                    target.props.update(value.props)
                    target.font = value.font
            else:
                target.props["String"] = value
            return
        if k in ("XLim", "YLim", "ZLim", "CLim"):
            v = _vec(value)
            if len(v) != 2 or not v[0] < v[1]:
                raise _m._err("Value must be a 2-element vector of increasing numeric values.")
            if k == "CLim":
                a = _vec(self.auto_clim())
                v = [a[i] if math.isinf(t) else t for i, t in enumerate(v)]
            self.props[k] = np.array([[v[0]], [v[1]]])
            self.props[k + "Mode"] = _m.Char("manual")
            if k != "CLim":
                # (axes linked by linkaxes take the same limit)
                for b in _linked(self, k):
                    b.props[k] = np.array([[v[0]], [v[1]]])
                    b.props[k + "Mode"] = _m.Char("manual")
                    b.touch()
            return
        if k in ("XTick", "YTick", "ZTick"):
            self.props[k] = _m.cp(value)
            self.props[k + "Mode"] = _m.Char("manual")
            return
        if k in ("XTickLabel", "YTickLabel", "ZTickLabel"):
            self.props[k] = _m.cp(value)
            self.props[k + "Mode"] = _m.Char("manual")
            return
        if k in ("XTickLabelRotation", "YTickLabelRotation", "ZTickLabelRotation"):
            v = _vec(value) if _m._isnumlike(value) and not _m._istext(value) and np.asarray(value).dtype.kind != "c" else []
            if len(v) != 1 or not math.isfinite(v[0]):
                raise _m._err("%s must be a finite real number of degrees." % k)
            self.props[k] = float(v[0])
            return
        if k == "ColorOrderIndex":
            self.color_index = self.first_at(int(_f(value)) - 1)
            # (the objects drawn so far, and those drawn later, keep their colors and styles from then on, whatever
            # the orders become)
            self.index_set = True
            for c in self.children:
                if _order_color(c) is not None:
                    c.fixed_color = True
                if isinstance(c, Line):
                    c.auto_style = c.auto_marker = False
            return
        if k == "ColorOrder":
            rows = [tuple(r) for r in _m._mat(value).tolist()] if _m._numel(value) else []
            if not rows or any(len(r) != 3 or not all(0 <= c <= 1 for c in r) for r in rows):
                raise _m._err("ColorOrder must be a matrix of 3 columns with values from 0 to 1.")
            old = [tuple(r) for r in _m._mat(self.props["ColorOrder"]).tolist()]
            self.props[k] = _m.cp(value)
            self.recolor(old)
            return
        if k in ("Position", "InnerPosition", "OuterPosition") and _m._istext(value) and _m._text(value).lower() == "default":
            # (the default place: the only axes of its figure's)
            if isinstance(self.parent, TiledLayout):
                raise _m._err("%s: the place of an axes in a tiled layout is its tile's." % k)
            self.manual_pos = self.grid = self.tile = None
            self.props.pop("OuterPosition", None)
            return
        if k in ("Position", "InnerPosition"):
            v = _vec(value)
            if len(v) != 4 or not all(math.isfinite(t) for t in v) or v[2] < 0 or v[3] < 0:
                raise _m._err("Position must be [left bottom width height], finite, with a width and height that aren't negative.")
            self.manual_pos = _normalized(v, _m._text(self.props["Units"]).lower(), self.figure())
            return
        if k == "Units":
            self.props[k] = _units_word(value)
            return
        if k == "LineStyleCyclingMethod":
            w = _m._text(value).lower() if _m._istext(value) else ""
            if w not in ("aftercolor", "beforecolor", "withcolor"):
                raise _m._err("LineStyleCyclingMethod must be 'aftercolor', 'beforecolor' or 'withcolor'.")
            self.props[k] = _m.Char(w)
            self.recolor()
            for ln in _members(self.children):
                if isinstance(ln, Line):
                    self.restyle(ln)
            self.touch()
            return
        if k == "LineStyleOrder":
            # (validated before it is installed: a rejected order, an empty one included, leaves the previous one,
            # Codex train review on #12733)
            _line_styles(value)
            self.props[k] = value
            # (lines already drawn with automatic styles take the new ones as LineStyleCyclingMethod says, by each
            # line's series index; a line given a style keeps it)
            if _m._text(self.props["LineStyleCyclingMethod"]) == "beforecolor":
                self.recolor()
            for ln in _members(self.children):
                if isinstance(ln, Line):
                    self.restyle(ln)
            self.touch()
            return
        if k in ("XLimMode", "YLimMode", "ZLimMode"):
            if (_m._istext(value) and _m._text(value) == "manual" and _m._text(self.props[k]) == "auto"):
                # (automatic to manual: the limits frozen at their current value, the one the axes shows (tight to the
                # data under axis tight or image), not the stored default, MathWorks' xlim manual)
                self.props[k[:4]] = self.auto_limits(k[0])
            self.props[k] = value
            # (automatic limits on a linked axes: the axes it is linked to go automatic too, and all take the limits
            # of their data together, Codex train review on #12733)
            if _m._istext(value) and _m._text(value) == "auto":
                for b in _linked(self, k[:4]):
                    b.props[k] = _m.Char("auto")
                    b.touch()
            return
        self.props[k] = value

    def position(self):
        """[left bottom width height] in the axes' Units: set, a subplot's, or the default"""
        p = getattr(self, "manual_pos", None)
        if not p or len(p) != 4:
            p = _tile_position(self.parent, self.grid) if self.in_tiles() else _grid_position(self.grid) if self.grid is not None else [0.13, 0.11, 0.775, 0.815]
        return _in_units(p, _m._text(self.props["Units"]).lower(), self.figure())

    def in_tiles(self):
        return isinstance(self.parent, TiledLayout) and self.grid is not None

    def set_parent(self, new):
        old = self.parent
        at = self.position() if new is not old and (getattr(self, "manual_pos", None) or isinstance(old, TiledLayout)) else None
        GObj.set_parent(self, new)
        if new is old:
            return
        if isinstance(new, TiledLayout):
            # (in a layout, its first tile, as an axes made in one)
            self.tile, self.manual_pos = (1, 1, 1), None
            self.grid = _tile_grid(new, 1, 1, 1)
        elif at is not None:
            # (in a figure, the position it had, in its Units)
            self.grid = self.tile = None
            self.manual_pos = _normalized(at, _m._text(self.props["Units"]).lower(), self.figure())

    def kids(self, axis):
        """the objects an axis' range is taken from (those of both sides of axes with two y-axes, but for y)"""
        return self.children

    def draw2d(self, mx, mfig):
        _draw_axes(self, mx, mfig)

    def put_legend(self, mx):
        _draw_legend(self.legend, mx)

    def color_rows(self):
        return [tuple(c) for c in _m._mat(self.props["ColorOrder"]).tolist()] if _m._numel(self.props["ColorOrder"]) >= 3 else COLOR_ORDER

    def slots(self, n):
        """the (color, line style) indices of the object at position n: every color before the next style, every style
        before the next color, or both at once (the axes page's LineStyleCyclingMethod)"""
        nc, ns = len(self.color_rows()), len(_line_styles(self.props["LineStyleOrder"]))
        how = _m._text(self.props["LineStyleCyclingMethod"])
        if how == "beforecolor":
            return (n // ns) % nc, n % ns
        return n % nc, (n if how == "withcolor" else n // nc) % ns

    def first_at(self, color):
        """the first position with a color"""
        return color * len(_line_styles(self.props["LineStyleOrder"])) if _m._text(self.props["LineStyleCyclingMethod"]) == "beforecolor" else color

    def recolor(self, old=()):
        """what was drawn in an automatic color takes the one its position has now (old: the color order before); a
        color given on the object stays"""
        rows = self.color_rows()
        for c in _members(self.children):
            p = _order_color(c)
            if p is None or c.fixed_color:
                continue
            if c.color_at is None and _rgbof(c.props[p]) in old:
                c.color_at = self.first_at(old.index(_rgbof(c.props[p])))
            if c.color_at is not None:
                c.props[p] = _rgb_value(rows[self.slots(c.color_at)[0]])

    def restyle(self, ln):
        """a line drawn with an automatic style or marker: the LineStyleOrder entry for its series index; the line style and the marker each follow the order unless set on the line
        itself, as their separate modes do, Codex final round on #8833"""
        if not (ln.auto_style or ln.auto_marker):
            return
        styles = _line_styles(self.props["LineStyleOrder"])
        ls, mk = styles[self.slots(ln.series)[1]]
        if ln.auto_style:
            ln.props["LineStyle"] = _m.Char(ls or ("none" if mk else "-"))
        if ln.auto_marker:
            ln.props["Marker"] = _m.Char(mk or "none")

    def figure_colormap(self):
        f = self.figure()
        return f.colormap if f is not None and getattr(f, "colormap", None) is not None else colormap_values("parula", 256)

    def reset_props(self):
        GObj.reset_props(self)
        # (tick formats and secondary labels: lib/_matlab_fn/graphics_ticks.py)
        self.rulers = {"X": {}, "Y": {}, "Z": {}}
        f = self.figure()
        if getattr(f, "color_order", None) is not None:
            # (colororder(C): the figure's, for its axes from then on)
            self.props["ColorOrder"] = f.color_order
        if getattr(f, "line_styles", None) is not None:
            # (linestyleorder(styles): the figure's too)
            self.props["LineStyleOrder"], self.props["LineStyleCyclingMethod"] = f.line_styles

    def next_color(self):
        c = self.color_rows()[self.slots(self.color_index)[0]]
        self.color_index += 1
        return c

    def holding(self):
        return _m._text(self.props["NextPlot"]) == "add"

    def is3d(self):
        v = _vec(self.props["View"])
        return len(v) == 2 and not (v[1] == 90 and v[0] % 360 == 0) or self.camera_moved()

    def newplot(self):
        """before a plotting function: with hold off, start over (MATLAB's newplot)"""
        mode = _m._text(self.props["NextPlot"]).lower()
        # (the group the new plot's Parent names stays: _axes_arg)
        keep = self.__dict__.pop("keep", None)
        while keep is not None and keep.parent is not self:
            keep = keep.parent
        if mode == "replacechildren":
            # (the objects go, the axes' properties, title and labels stay)
            self.clear_children(keep=keep)
        elif mode != "add":
            self.reset(keep)
        self.touch()

    def clear_children(self, hidden=False, keep=None):
        """the objects gone (those with hidden handles only if hidden), the colors and styles started again"""
        for c in list(self.children):
            if c is not keep and (hidden or c.shown_handle()):
                c.delete()
        self.color_index = 0
        self.series_index = 0
        if self.legend is not None:
            self.legend.delete()
        if getattr(self, "bubble_legend", None) is not None:
            self.bubble_legend.delete()

    def reset(self, keep=None):
        """cla reset: every object gone, and every property but Position and Units at its default"""
        self.clear_children(True, keep)
        self.__dict__.pop("bubble", None)  # (what bubblelim and bubblesize set)
        if self.colorbar is not None:
            self.colorbar.delete()
        self.reset_own()

    def reset_own(self):
        """the axes' own properties but Position and Units at their defaults (reset(ax)), its title and labels too"""
        self.__dict__.pop("zoom_base", None)
        self.index_set = False
        self.color_index = self.series_index = 0
        old = self.color_rows()
        units = self.props["Units"]
        self.reset_props()
        self.props["Units"] = units
        for t in (self.title, self.xlabel, self.ylabel, self.zlabel, self.subtitle):
            t.reset_props()
            t.props["HandleVisibility"] = _m.Char("off")
        self.title.props["FontWeight"] = _m.Char("bold")
        # (what stays, drawn in automatic colors and styles, follows the orders)
        self.recolor(old)
        for ln in self.children:
            if isinstance(ln, Line):
                self.restyle(ln)

    def bar_ticks(self, axis):
        """a bar chart of a few bars has a tick at each bar, on the axis they stand on; None otherwise"""
        bars = [c for c in _drawn(self.kids(axis)) if type(c) is Bar]
        if not bars or axis != ("Y" if _m._text(bars[0].props["Horizontal"]) == "on" else "X"):
            return None
        at = sorted(set(t for c in bars for t in _vec(c.props["XData"])))
        return at if 0 < len(at) <= 12 else None

    def tight_method(self, axis):
        return _m._text(self.props.get(axis.upper() + "LimitMethod", _m.Char("tickaligned"))) == "tight"

    def data_range(self, axis):
        axis = axis.lower()
        lo, hi = math.inf, -math.inf
        for c in _drawn(self.kids(axis)):
            r = c.extent(axis) if hasattr(c, "extent") else None
            if r is not None:
                lo, hi = min(lo, r[0]), max(hi, r[1])
        return (lo, hi) if lo <= hi else None

    def auto_limits(self, axis):
        """MATLAB's automatic limits: the data's range widened to tick marks
        (images, contours and surfaces: exactly their extent)"""
        # (axes linked by linkaxes: the limits of all their data, the same on each, Codex train review on #12733)
        group = [self] + _linked(self, axis.upper() + "Lim")
        rs = [r for r in (a.data_range(axis) for a in group) if r is not None]
        if not rs:
            return np.array([[0.0], [1.0]])
        lo, hi = min(r[0] for r in rs), max(r[1] for r in rs)
        # (each child judged by its own axes, so the group's decision, and its limits, are the same whichever linked
        # axes is asked: TESTS on #8833, a 3-D surface linked with a 2-D line)
        tight = any(isinstance(c, Image) or (isinstance(c, Contour) and not (isinstance(c, Surface) and a.is3d())) or (type(c) is Bar and (axis.lower() == "x") != (_m._text(c.props["Horizontal"]) == "on"))
                    for a in group for c in _drawn(a.kids(axis)))
        # (axis tight and axis image: the limit method 'tight', the limits still automatic, so they follow the data as
        # it changes, MathWorks' XLimitMethod)
        tight = tight or any(a.tight_method(axis) for a in group)
        log = any(_m._text(a.props.get(axis.upper() + "Scale", _m.Char("linear"))) == "log" for a in group)
        if log and lo <= 0 < hi and any(a.is3d() for a in group):
            # (a log axis shows the positive values only, as the page of xscale says; in 2-D such data is refused when
            # drawn, _log_span)
            k = axis.upper() + "Data"
            lo = min((t for a in group for c in a.children if k in c.props for t in _vec(c.props[k]) if 0 < t < math.inf), default=lo)
        if lo == hi:
            lo, hi = (lo / 10, hi * 10) if log and lo > 0 else (lo - 1, hi + 1)
        elif any(_m._text(a.props[axis.upper() + "LimitMethod"]) == "padded" for a in group):
            # (axis padded: a margin of about 7% of the data's range at each end, of its decades on a log axis)
            if log and lo > 0:
                a, b = math.log10(lo), math.log10(hi)
                pad = 0.07 * (b - a)
                # (within the positive doubles)
                lo, hi = max(10.0 ** (a - pad), 5e-324), 10.0 ** (b + pad) if b + pad < 308.25 else _LARGEST
            else:
                pad = 0.07 * hi - 0.07 * lo
                lo, hi = max(lo - pad, -_LARGEST), min(hi + pad, _LARGEST)
        elif not tight:
            # (log rounding when any linked axes is log, so the shared range is valid for every one of them: a log
            # axes can't take 0, Codex check on #8833)
            lo, hi = _nice_limits(lo, hi, log,
                                  2.5 if axis.upper() == "Z" and any(a.is3d() for a in group) else 5)
        return np.array([[float(lo)], [float(hi)]])

    def auto_alim(self):
        """the automatic ALim: the span of the scaled alpha data given, or [0 1]"""
        v = []
        for c in self.children:
            D = c.props.get(_alpha_name(c))
            if D is not None and _m._numel(D) > 1 and _m._text(c.props["AlphaDataMapping"]) == "scaled":
                v += [x for x in _vec(D) if math.isfinite(x)]
        lo, hi = (min(v), max(v)) if v else (0.0, 1.0)
        return _colvec([lo, hi] if lo < hi else [lo - 1, hi + 1])

    def auto_clim(self):
        lo, hi = math.inf, -math.inf
        for c in _drawn(self.kids("c")):
            r = c.crange() if hasattr(c, "crange") else None
            if r is not None:
                lo, hi = min(lo, r[0]), max(hi, r[1])
        if lo > hi:
            return np.array([[0.0], [1.0]])
        if lo == hi:
            lo, hi = lo - (0 if any(getattr(c, "first_color", False) for c in self.children) else 1), hi + 1
        return np.array([[lo], [hi]])


_LARGEST = 1.7976931348623157e308

_CAMERA_NAMES = ("CameraPosition", "CameraTarget", "CameraUpVector", "CameraViewAngle")
_CAMERA = {k.lower(): k for k in _CAMERA_NAMES}


def _flat_only(c):
    """whether c is drawn only by an axes seen from above, not by _draw_axes3d"""
    if isinstance(c, Stem):
        return not _m._numel(c.props["ZData"])
    return isinstance(c, (Stair, ErrorBar, Area)) or not isinstance(c, (Surface, Patch, Line, Scatter, Text, Light))


def _alphamap_value(v):
    """an alphamap: a vector of numbers from 0 to 1"""
    a = _m._farr(v) if _m._isnumlike(v) and not _m._istext(v) and _m._isvec(v) | (_m._numel(v) == 1) else None
    if a is None or a.dtype.kind == "c" or not ((a >= 0) & (a <= 1)).all():
        raise _m._err("An alphamap must be a vector of numbers from 0 to 1.")
    return _m.cp(v)


def _alpha_name(c):
    """the property with c's alpha data"""
    return "FaceVertexAlphaData" if isinstance(c, Patch) else "AlphaData"


def _alphas(c, D):
    """alpha data D of c (an array in MATLAB's orientation) as opacities, as its AlphaDataMapping says; NaN: clear"""
    a = np.asarray(D, dtype=float)
    how = _m._text(c.props["AlphaDataMapping"]).lower()
    if how == "none":
        out = np.clip(a, 0.0, 1.0)
    else:
        ax = c.parent
        amap = np.array(_vec(ax.get_prop("Alphamap")))
        m = len(amap)
        with np.errstate(all="ignore"):
            if how == "scaled":
                lo, hi = _vec(ax.get_prop("ALim"))
                k = np.floor((a - lo) / (hi - lo) * m)
            else:
                # (direct: the first is 1 for floating-point data, 0 for integers and logicals)
                k = np.floor(a) - 1 if _m.class_(c.props[_alpha_name(c)]) in ("double", "single") else a
        out = amap[np.clip(np.nan_to_num(k, nan=0.0), 0, m - 1).astype(np.int64)]
    return np.where(np.isnan(a), 0.0, out)


def _surface_alphas(c, m, n):
    """the opacity of each face [i][j] of a surface of m by n points; None: opaque.  'flat': its first vertex's,
    'interp': the mean of its vertices' (as the colors).  Alpha data of another size draws nothing"""
    fa = c.props["FaceAlpha"]
    if not _m._istext(fa):
        return None if _f(fa) >= 1 else [[_f(fa)] * n] * m
    D = np.asarray(_m._mat(c.props["AlphaData"]))
    if D.size == 1:
        D = np.broadcast_to(D.reshape(1, 1), (m, n))
    if D.shape != (m, n):
        return [[0.0] * n] * m
    A = _alphas(c, D)
    if _m._text(fa).lower() == "interp":
        A = (A[:-1, :-1] + A[:-1, 1:] + A[1:, 1:] + A[1:, :-1]) / 4
    return A.tolist()


def _patch_alphas(c, nf, nv, rows):
    """a function (face, its corners among the used vertices) -> opacity; None: opaque"""
    fa = c.props["FaceAlpha"]
    if not _m._istext(fa):
        s = _f(fa)
        return None if s >= 1 else lambda f, idx: s
    D = np.asarray(_m._mat(c.props["FaceVertexAlphaData"])).reshape(-1)
    interp = _m._text(fa).lower() == "interp"
    if D.size not in (1, nf, nv) or not D.size:
        return lambda f, idx: 0.0
    A = _alphas(c, D).tolist()
    if len(A) == 1:
        return lambda f, idx: A[0]
    if len(A) == nf and not (interp and nf == nv):
        return lambda f, idx: A[f]
    if interp:
        return lambda f, idx: sum(A[rows[i]] for i in idx) / len(idx)
    return lambda f, idx: A[rows[idx[0]]]

_UNITS = {"normalized": None, "pixels": 1.0, "inches": 96.0, "centimeters": 96 / 2.54, "points": 96 / 72, "characters": 7.0}


def _units_word(value):
    t = _m._text(value).lower() if _m._istext(value) else ""
    if t not in _UNITS:
        raise _m._err("Units must be 'normalized', 'pixels', 'inches', 'centimeters', 'points' or 'characters'.")
    return _m.Char(t)


def _screen_units(v, units, to_pixels):
    """a figure's position from units to pixels, or from pixels to units, on groot's ScreenSize"""
    if len(v) != 4 or units == "pixels":
        return list(v)
    w, h = _vec(_root.props["ScreenSize"])[2:4]
    a, b = (w, h) if units == "normalized" else (_UNITS[units], 15.0 if units == "characters" else _UNITS[units])
    if to_pixels:
        return [v[0] * a + 1, v[1] * b + 1, v[2] * a, v[3] * b]
    return [(v[0] - 1) / a, (v[1] - 1) / b, v[2] / a, v[3] / b]


def _fig_size(f):
    p = _vec(f.props["Position"]) if f is not None else []
    return (p[2], p[3]) if len(p) == 4 and p[2] > 0 and p[3] > 0 else (560.0, 420.0)


def _normalized(v, units, f):
    """a position in units as fractions of the figure (a pixel position counts from 1)"""
    if units == "normalized":
        return list(v)
    w, h = _fig_size(f)
    q = _UNITS[units]
    r = 15.0 if units == "characters" else q
    one = 1.0 if units == "pixels" else 0.0
    return [(v[0] * q - one) / w, (v[1] * r - one) / h, v[2] * q / w, v[3] * r / h]


def _in_units(p, units, f):
    if units == "normalized":
        return list(p)
    w, h = _fig_size(f)
    q = _UNITS[units]
    r = 15.0 if units == "characters" else q
    one = 1.0 if units == "pixels" else 0.0
    return [(p[0] * w + one) / q, (p[1] * h + one) / r, p[2] * w / q, p[3] * h / r]


def _grid_position(grid, box=(0.13, 0.11, 0.775, 0.815), gap=(0.24, 0.28)):
    """a subplot's position: the default axes' box shared by the cells, 24% of a column's pitch and 28% of a row's
    between them, which gives the documented positions of subplot(2,1,1) and subplot(1,2,1)"""
    m, n, ps = grid
    rows = [(p - 1) // n for p in ps]
    cols = [(p - 1) % n for p in ps]
    dx, dy = box[2] / (n - gap[0]), box[3] / (m - gap[1])
    return [box[0] + min(cols) * dx, box[1] + (m - 1 - max(rows)) * dy, (max(cols) - min(cols) + 1 - gap[0]) * dx, (max(rows) - min(rows) + 1 - gap[1]) * dy]


def _order_color(c):
    """the property of c that takes the axes' color order, or None"""
    if isinstance(c, Histogram) or not isinstance(c, (Line, Bar, Scatter, Area)):
        return None
    p = "FaceColor" if isinstance(c, (Bar, Area)) else "CData" if isinstance(c, Scatter) else "Color"
    return p if _rgbof(c.props[p]) is not None and _m._numel(c.props[p]) == 3 else None


def _line_styles(value):
    """a LineStyleOrder value's (line style, marker) pairs; each element a line style and/or a marker, at least one"""
    specs = [_m._text(e) for e in value.a] if type(value) is _m.Cell else [e for e in value.a] if type(value) is _m.StrArr else [_m._text(value)]
    if not specs:
        raise _m._err("Invalid LineStyleOrder value: specify at least one line style and/or marker, such as '-' or '--o'.")
    styles = []
    for t in specs:
        c, ls, mk = _linespec(t) if t else (None, None, None)
        if c is not None or not (ls or mk):
            raise _m._err("Invalid LineStyleOrder value '%s': each element must be a line style and/or marker, such as '--' or ':o'." % t)
        styles.append((ls, mk))
    return styles


def _nice_limits(lo, hi, log=False, ticint=5):
    if log and lo > 0:
        return 10.0 ** math.floor(math.log10(lo)), 10.0 ** math.ceil(math.log10(hi))
    # (Sagebrush's rule: the tick step a fifth of the span, rounded to 1, 2, 5 or 10
    # times a power of 10 at the geometric means (sqrt 2, sqrt 10, sqrt 50), the limits
    # on multiples of it.  It agrees with Octave's limits for most spans, not all.  A 3-D
    # axes' z axis is short on the screen: 1/2.5 of the span, which gives surf(peaks) its
    # [-10 10] and data within 0.43 of 0 [-0.5 0.5], as MathWorks' daspect page implies)
    raw = (hi - lo) / ticint
    b = math.floor(math.log10(raw))
    x = raw / 10.0 ** b
    step = (1 if x < math.sqrt(2) else 2 if x < math.sqrt(10) else 5 if x < math.sqrt(50) else 10) * 10.0 ** b
    return math.floor(lo / step + 1e-9) * step, math.ceil(hi / step - 1e-9) * step


class Line(GObj):
    _mclass = "matlab.graphics.chart.primitive.Line"
    TYPE = "line"
    SUMMARY = ("Color", "LineStyle", "LineWidth", "Marker", "MarkerSize", "MarkerFaceColor", "XData", "YData", "ZData")
    # (plot's lines drawn without a line style or marker: LineStyleOrder restyles them, by their series index)
    auto_style = False
    auto_marker = False
    series = 0

    def set_prop(self, k, value):
        if k == "LineStyle":
            self.auto_style = False
        elif k == "Marker":
            self.auto_marker = False
        elif k in ("Color", "FaceColor"):
            self.fixed_color = True
        GObj.set_prop(self, k, value)

    def defaults(self):
        return {"XData": np.zeros((0, 1)), "YData": np.zeros((0, 1)), "ZData": np.zeros((0, 0)), "Color": _rgb_value(COLOR_ORDER[0]),
                "LineStyle": _m.Char("-"), "LineWidth": 0.5, "Marker": _m.Char("none"), "MarkerSize": 6.0,
                "MarkerFaceColor": _m.Char("none"), "MarkerEdgeColor": _m.Char("auto"), "DisplayName": _m.Char(""),
                "Visible": _m.Char("on"), "Tag": _m.Char(""), "UserData": np.zeros((0, 0))}

    def extent(self, axis):
        v = [x for x in _vec(self.props[axis.upper() + "Data"]) if x == x and abs(x) != math.inf]
        return (min(v), max(v)) if v else None


class FunctionLine(Line):
    """fplot's line of one function of x"""
    _mclass = "matlab.graphics.function.FunctionLine"
    TYPE = "functionline"
    SUMMARY = ("Function", "Color", "LineStyle", "LineWidth")

    def defaults(self):
        d = Line.defaults(self)
        d["Function"] = np.zeros((0, 0))
        return d


class Stair(Line):
    _mclass = "matlab.graphics.chart.primitive.Stair"
    TYPE = "stair"
    SUMMARY = ()


class Stem(Line):
    _mclass = "matlab.graphics.chart.primitive.Stem"
    TYPE = "stem"
    SUMMARY = ()

    def defaults(self):
        d = Line.defaults(self)
        d["Marker"] = _m.Char("o")
        d["BaseValue"] = 0.0
        d["ShowBaseLine"] = _m.Char("on")
        # (made when first asked for)
        d["BaseLine"] = None
        return d

    baseline = None

    def get_prop(self, k):
        if k == "BaseLine":
            if self.baseline is None:
                self.baseline = Baseline(None)
                self.baseline.owner = self
            self.baseline.parent = self.parent
            return self.baseline
        return self.props[k]

    def set_prop(self, k, value):
        if k == "BaseLine":
            raise _m._err("Unable to set the 'BaseLine' property of class 'Stem' because it is read-only.", "MATLAB:class:SetProhibited")
        if k == "BaseValue" and not (_m._isnumlike(value) and _m._numel(value) == 1 and math.isfinite(_f(value))):
            raise _m._err("BaseValue must be a finite scalar.")
        Line.set_prop(self, k, value)


class Baseline(GObj):
    """a stem chart's baseline: its Visible and BaseValue are the chart's ShowBaseLine and BaseValue (MathWorks' Baseline
    Properties); not among the children of its axes"""
    _mclass = "matlab.graphics.axis.decorator.Baseline"
    TYPE = "baseline"
    SAME = {"Visible": "ShowBaseLine", "BaseValue": "BaseValue"}
    owner = None

    def defaults(self):
        # (the page gives no default values: these are Sagebrush's, the axes' lines)
        return {"Color": _rgb_value((0.15, 0.15, 0.15)), "LineStyle": _m.Char("-"), "LineWidth": 0.5, "BaseValue": 0.0}

    def get_prop(self, k):
        return self.owner.props[self.SAME[k]] if k in self.SAME else self.props[k]

    def set_prop(self, k, value):
        if k in self.SAME:
            self.owner.set_prop(self.SAME[k], value)
        else:
            self.props[k] = value

    def set_parent(self, new):
        raise _m._err("Parent: a baseline stays with its chart.", "MATLAB:hg:InvalidParent")

    def delete(self):
        raise _m._err("A baseline can't be deleted in Sagebrush: set its Visible property to 'off'.")


class ErrorBar(Line):
    _mclass = "matlab.graphics.chart.primitive.ErrorBar"
    TYPE = "errorbar"
    SUMMARY = ("Color", "LineStyle", "LineWidth", "Marker", "XData", "YData", "XNegativeDelta", "XPositiveDelta",
               "YNegativeDelta", "YPositiveDelta")

    def defaults(self):
        d = Line.defaults(self)
        d.update({"YNegativeDelta": np.zeros((0, 1)), "YPositiveDelta": np.zeros((0, 1)), "XNegativeDelta": np.zeros((0, 1)),
                  "XPositiveDelta": np.zeros((0, 1)), "CapSize": 6.0})
        return d

    def extent(self, axis):
        if axis not in "xy":
            return None
        v = _vec(self.props[axis.upper() + "Data"])
        lo = _vec(self.props[axis.upper() + "NegativeDelta"])
        hi = _vec(self.props[axis.upper() + "PositiveDelta"])
        a = [t - (lo[i] if i < len(lo) else 0.0) for i, t in enumerate(v)] + [t + (hi[i] if i < len(hi) else 0.0) for i, t in enumerate(v)]
        a = [t for t in a if t == t]
        return (min(a), max(a)) if a else None


class Area(Line):
    _mclass = "matlab.graphics.chart.primitive.Area"
    TYPE = "area"
    SUMMARY = ()

    def defaults(self):
        d = Line.defaults(self)
        d.update({"FaceColor": _rgb_value(COLOR_ORDER[0]), "BaseValue": 0.0, "FaceAlpha": 1.0})
        return d


class Patch(GObj):
    """polygons: Faces (a row of vertex indices each, NaN-padded) into Vertices (a row of x, y[, z] each), or the
    same as XData, YData and ZData (a column of corners each face); setting either keeps the other in step"""
    _mclass = "matlab.graphics.primitive.Patch"
    TYPE = "patch"
    SUMMARY = ("FaceColor", "FaceAlpha", "EdgeColor", "LineStyle", "Faces", "Vertices")

    def defaults(self):
        return {"XData": np.zeros((0, 1)), "YData": np.zeros((0, 1)), "ZData": np.zeros((0, 0)), "Faces": np.zeros((0, 0)),
                "Vertices": np.zeros((0, 0)), "FaceVertexCData": np.zeros((0, 0)), "CData": np.zeros((0, 0)),
                "CDataMapping": _m.Char("scaled"), "FaceColor": _rgb_value(COLOR_ORDER[0]), "EdgeColor": _rgb_value((0, 0, 0)),
                "FaceAlpha": 1.0, "DisplayName": _m.Char(""), "LineWidth": 0.5, "LineStyle": _m.Char("-"),
                "FaceLighting": _m.Char("flat"), "BackFaceLighting": _m.Char("reverselit"), "AmbientStrength": 0.3,
                "DiffuseStrength": 0.6, "SpecularStrength": 0.9, "SpecularExponent": 10.0, "VertexNormals": np.zeros((0, 0)),
                "FaceVertexAlphaData": np.zeros((0, 0)), "AlphaDataMapping": _m.Char("scaled")}

    def set_prop(self, k, value):
        GObj.set_prop(self, k, value)
        if k in ("Faces", "Vertices"):
            self._sync_xyz()
        elif k in ("XData", "YData", "ZData"):
            self._sync_fv()

    def _sync_xyz(self):
        """XData, YData and ZData from Faces and Vertices: each face's corners down a column, a face with fewer
        corners than the widest padded with its last vertex's"""
        F, Vt = self.fv()
        if F is None:
            return
        Fz = np.array(F)
        for r in Fz:
            # (a NaN-padded face repeats its last corner)
            good = [t for t in r if t == t]
            r[len(good):] = good[-1] if good else np.nan
        idx = np.nan_to_num(Fz, nan=1.0).astype(np.int64) - 1
        cols = []
        for a in range(Vt.shape[1]):
            M = Vt[:, a][idx].T
            M[np.isnan(Fz.T)] = np.nan
            cols.append(M)
        self.props["XData"], self.props["YData"] = _m._unmat(cols[0]), _m._unmat(cols[1])
        self.props["ZData"] = _m._unmat(cols[2]) if len(cols) > 2 else np.zeros((0, 0))

    def _sync_fv(self):
        """Faces and Vertices from XData, YData and ZData: the corners in order, a face a column"""
        X, Y = _m._mat(self.props["XData"]), _m._mat(self.props["YData"])
        Zd = self.props["ZData"]
        if X.size == 0 or X.shape != Y.shape:
            return
        X, Y = X.reshape(X.shape[0], -1), Y.reshape(Y.shape[0], -1)
        cols = [X.T.reshape(-1), Y.T.reshape(-1)]
        if _m._numel(Zd) == X.size:
            cols.append(_m._mat(Zd).reshape(X.shape).T.reshape(-1))
        self.props["Vertices"] = _m._unmat(np.column_stack(cols))
        self.props["Faces"] = _m._unmat(np.arange(1.0, X.size + 1).reshape(X.shape[1], X.shape[0]))

    def used(self, corners_allowed=None):
        """(faces, vertices, rows) for drawing: faces an nf-by-k float array of 0-based indices into vertices (NaN
        where a face has fewer corners), vertices only the rows the faces use (rows, their indices in Vertices), so
        that unused vertices are never copied; None when there is nothing to draw, False when the faces' corners
        (counted from Faces' size, before anything is copied) are more than corners_allowed"""
        df, dv = _m._dims(self.props["Faces"]), _m._dims(self.props["Vertices"])
        if len(df) != 2 or len(dv) != 2 or 0 in df or dv[0] == 0 or dv[1] not in (2, 3):
            return None
        if corners_allowed is not None and df[0] * df[1] > corners_allowed:
            return False
        F = np.asarray(_m._mat(self.props["Faces"]), dtype=float)
        ok = F == F
        if not ok.any() or np.nanmax(F) > dv[0] or np.nanmin(F) < 1:
            return None
        idx = np.where(ok, F, 1.0).astype(np.int64) - 1
        rows = np.sort(idx[ok])
        keep = np.ones(rows.size, dtype=bool)
        keep[1:] = rows[1:] != rows[:-1]
        rows = rows[keep]
        Fl = np.where(ok, np.searchsorted(rows, idx).astype(float), np.nan)
        return Fl, _value_rows(self.props["Vertices"], rows), rows

    def fv(self):
        """(faces, vertices) as float arrays, faces 1-based; (None, None) when there are none"""
        F, Vt = _m._mat(self.props["Faces"]), _m._mat(self.props["Vertices"])
        if F.size == 0 or Vt.size == 0 or Vt.ndim != 2 or Vt.shape[1] not in (2, 3):
            return None, None
        F = np.asarray(F, dtype=float).reshape(F.shape[0], -1)
        if np.nanmax(F) > Vt.shape[0] or np.nanmin(F) < 1:
            return None, None
        return F, np.asarray(Vt, dtype=float)

    def extent(self, axis):
        if axis == "z":
            v = [x for x in _vec(self.props["ZData"]) if x == x and abs(x) != math.inf]
            return (min(v), max(v)) if v else None
        return Line.extent(self, axis)

    def crange(self):
        # (color data sets the color limits when the faces or the edges are colored by it)
        mapped = [_m._istext(v) and _m._text(v).lower() in ("flat", "interp") for v in (self.props["FaceColor"], self.props["EdgeColor"])]
        if not any(mapped) or _m._text(self.props["CDataMapping"]) != "scaled":
            return None
        C = _m._mat(self.props["FaceVertexCData"])
        if C.ndim != 2 or C.shape[1] != 1:
            return None
        v = [x for x in C.reshape(-1).tolist() if x == x]
        return (min(v), max(v)) if v else None


def _value_rows(v, rows):
    """rows of a MATLAB matrix value as a float array, copying only those rows"""
    if type(v) is np.ndarray and v.ndim == 2:
        # (stored transposed: a row of the matrix is a column here)
        return np.asarray(v[:, rows].T, dtype=float)
    return np.asarray(_m._mat(v), dtype=float)[rows]


class Light(GObj):
    """a light: infinitely far in the direction of Position from the axes' center, or ('local') at Position"""
    _mclass = "matlab.graphics.primitive.Light"
    TYPE = "light"

    def defaults(self):
        return {"Position": np.array([[1.0], [0.0], [1.0]]), "Color": _rgb_value((1, 1, 1)), "Style": _m.Char("infinite"),
                "Visible": _m.Char("on")}

    def extent(self, axis):
        return None


class Scatter(GObj):
    _mclass = "matlab.graphics.chart.primitive.Scatter"
    TYPE = "scatter"

    def defaults(self):
        return {"XData": np.zeros((0, 1)), "YData": np.zeros((0, 1)), "ZData": np.zeros((0, 0)), "SizeData": 36.0,
                "CData": _rgb_value(COLOR_ORDER[0]), "Marker": _m.Char("o"), "MarkerFaceColor": _m.Char("none"),
                "MarkerEdgeColor": _m.Char("flat"), "LineWidth": 0.5, "DisplayName": _m.Char(""), "MarkerFaceAlpha": 1.0,
                "MarkerEdgeAlpha": 1.0, "AlphaData": 1.0, "AlphaDataMapping": _m.Char("scaled")}

    def extent(self, axis):
        return Line.extent(self, axis)

    def crange(self):
        c = self.props["CData"]
        if _m._isnumlike(c) and _m._numel(c) not in (0, 3) or (_m._numel(c) == 3 and _m._numel(self.props["XData"]) == 3 and _m._dims(c)[1] != 3):
            v = _vec(c)
            return (min(v), max(v))
        return None


class Bar(GObj):
    _mclass = "matlab.graphics.chart.primitive.Bar"
    TYPE = "bar"
    SUMMARY = ("BarLayout", "BarWidth", "FaceColor", "EdgeColor", "BaseValue", "XData", "YData")

    def defaults(self):
        return {"XData": np.zeros((0, 1)), "YData": np.zeros((0, 1)), "BarWidth": 0.8, "FaceColor": _rgb_value(COLOR_ORDER[0]),
                "EdgeColor": _rgb_value((0, 0, 0)), "Horizontal": _m.Char("off"), "DisplayName": _m.Char(""),
                "BaseValue": 0.0, "FaceAlpha": 1.0, "GroupIndex": 1.0, "GroupCount": 1.0, "XEndPoints": None, "YEndPoints": None,
                "Labels": _m.Cell([], (0, 0)), "Interpreter": _m.Char("tex")}

    def get_prop(self, k):
        if k in ("XEndPoints", "YEndPoints"):
            offs, _, _, tops = _bar_geometry(self)
            return _colvec(offs if k == "XEndPoints" else tops)
        return GObj.get_prop(self, k)

    def extent(self, axis):
        horiz = _m._text(self.props["Horizontal"]) == "on"
        xs = _vec(self.props["XData"])
        ys = _vec(self.props["YData"])
        if not xs:
            return None
        w = _f(self.props["BarWidth"])
        step = min((b - a for a, b in zip(xs, xs[1:])), default=1.0) or 1.0
        pos = (min(xs) - step * 0.5, max(xs) + step * 0.5)
        val = (min(ys + [0.0]), max(ys + [0.0]))
        return (pos if (axis == "x") != horiz else val) if axis in "xy" else None


class Histogram(Bar):
    _mclass = "matlab.graphics.chart.primitive.Histogram"
    TYPE = "histogram"
    SUMMARY = ()
    # (a part of a property assigned, h.Data(1) = 3, sets the property: the values follow it)
    SET_WHOLE = True

    def defaults(self):
        d = Bar.defaults(self)
        d.update({"Data": np.zeros((0, 1)), "BinEdges": np.zeros((0, 1)), "Values": np.zeros((0, 1)), "NumBins": 0.0,
                  "BinWidth": 0.0, "BinLimits": np.zeros((0, 0)), "BinMethod": _m.Char("manual"), "BinCounts": np.zeros((0, 1)),
                  "Normalization": _m.Char("count"), "FaceAlpha": 0.6})
        return d

    def set_prop(self, k, value):
        """its data, bins and normalization: the values follow them. What is refused changes nothing"""
        if k in ("Values", "BinLimits", "BinMethod", "BinCounts"):
            if k == "Values":
                raise _m._err("Unable to set the 'Values' property of class 'Histogram' because it is read-only.", "MATLAB:class:SetProhibited")
            raise _m._err("histogram: setting '%s' of a histogram is not supported in Sagebrush; set its BinEdges." % k)
        if k not in ("Data", "Normalization", "BinEdges", "NumBins", "BinWidth"):
            GObj.set_prop(self, k, value)
            return
        old = _vec(self.props["BinEdges"])
        if k == "Normalization":
            value = _m.Char(_normalization(value))
        if not old:
            # (a default set on an ancestor, before the histogram has its bins, which are always given)
            if k == "Normalization":
                self.props[k] = value
            return
        X, edges, norm = self.props["Data"], old, self.props["Normalization"]
        if k == "Normalization":
            norm = value
        elif k == "Data":
            X = _hist_data(value)
        elif k == "BinEdges":
            edges = _given_edges(value, "histogram")
        elif not (math.isfinite(old[0]) and math.isfinite(old[-1])):
            raise _m._err("histogram: '%s' needs finite bin limits; set its BinEdges." % k)
        elif k == "NumBins":
            edges = _hist_edges([], _num_bins(value, "histogram"), limits=(old[0], old[-1]), name="histogram")
        else:
            edges = _hist_edges([], limits=(old[0], old[-1]), width=_bin_width(value, "histogram"), name="histogram")
        self.bin(X, edges, norm, self.props["BinMethod"] if edges is old else _m.Char("manual"))

    def bin(self, X, edges, norm, method):
        """the bins with these edges, and the values of the data X in them"""
        c = _counts([v for v in _vec(X) if v == v], edges)
        self.props.update({"Data": X, "BinEdges": _colvec(edges), "NumBins": float(len(edges) - 1), "BinWidth": float(edges[1] - edges[0]),
                           "BinLimits": _colvec([edges[0], edges[-1]]), "BinMethod": method, "BinCounts": _colvec(c),
                           "Normalization": norm, "Values": _colvec(_normalized_counts(c, edges, _m._text(norm), _m._numel(X)))})

    def extent(self, axis):
        e = _vec(self.props["BinEdges"])
        v = _vec(self.props["Values"])
        if not e:
            return None
        return (e[0], e[-1]) if axis == "x" else (0.0, max(v + [0.0])) if axis == "y" else None


class Image(GObj):
    _mclass = "matlab.graphics.primitive.Image"
    TYPE = "image"

    def defaults(self):
        return {"CData": np.zeros((0, 0)), "XData": np.array([[1.0], [1.0]]), "YData": np.array([[1.0], [1.0]]),
                "CDataMapping": _m.Char("direct"), "AlphaData": 1.0,
                "AlphaDataMapping": _m.Char("none")}

    def edges(self, axis):
        """the image's outer pixel edges along axis ('x': the columns, 'y': the rows), first then last: MathWorks'
        XData/YData are the first and last pixel centres (descending ones turn the image), a scalar the first centre
        with the pixels 1 apart; each pixel reaches half the centres' spacing past its centre"""
        d = _m._dims(self.props["CData"])
        v = _vec(self.props["XData" if axis == "x" else "YData"])
        n = d[1] if axis == "x" else d[0]
        if not v:
            v = [1.0]
        a = v[0]
        b = v[-1] if len(v) > 1 else a + max(n - 1, 0)
        half = abs(b - a) / (n - 1) / 2 if n > 1 else 0.5
        s = -1.0 if b < a else 1.0
        return a - s * half, b + s * half

    def extent(self, axis):
        if axis not in ("x", "y"):
            return None
        e = self.edges(axis)
        return (min(e), max(e))

    def crange(self):
        if _m._text(self.props["CDataMapping"]) != "scaled":
            return None
        v = [x for x in _vec(self.props["CData"]) if x == x]
        return (min(v), max(v)) if v else None


class Contour(GObj):
    _mclass = "matlab.graphics.chart.primitive.Contour"
    TYPE = "contour"

    def defaults(self):
        return {"XData": np.zeros((0, 0)), "YData": np.zeros((0, 0)), "ZData": np.zeros((0, 0)), "LevelList": np.zeros((0, 1)),
                "Fill": _m.Char("off"), "LineColor": _m.Char("flat"), "LineWidth": 0.5, "LineStyle": _m.Char("-"),
                "ShowText": _m.Char("off"), "TextList": np.zeros((0, 0)), "DisplayName": _m.Char(""), "ContourMatrix": None}

    def get_prop(self, k):
        if k == "ContourMatrix" and type(self) is Contour:
            return contour_matrix(self.lines())
        return GObj.get_prop(self, k)

    def lines(self):
        return contour_lines(self.props["XData"], self.props["YData"], self.props["ZData"], _vec(self.props["LevelList"]))

    def extent(self, axis):
        return Line.extent(self, axis) if axis in "xy" else None

    def crange(self):
        v = [x for x in _vec(self.props["ZData"]) if x == x]
        return (min(v), max(v)) if v else None


class Surface(Contour):
    _mclass = "matlab.graphics.chart.primitive.Surface"
    TYPE = "surface"
    SUMMARY = ("EdgeColor", "LineStyle", "FaceColor", "FaceLighting", "FaceAlpha", "XData", "YData", "ZData", "CData")

    def defaults(self):
        d = Contour.defaults(self)
        for k in ("ContourMatrix", "ShowText", "LevelList", "Fill"):
            del d[k]
        d.update({"CData": np.zeros((0, 0)), "FaceColor": _m.Char("flat"), "EdgeColor": _rgb_value((0, 0, 0)), "FaceAlpha": 1.0,
                  "CDataMapping": _m.Char("scaled"), "FaceLighting": _m.Char("flat"), "CDataMode": _m.Char("manual"),
                  "AlphaData": 1.0, "AlphaDataMapping": _m.Char("scaled")})
        return d

    def set_prop(self, k, value):
        Contour.set_prop(self, k, value)
        if k == "CData":
            self.props["CDataMode"] = _m.Char("manual")
        elif k in ("ZData", "CDataMode") and _m._text(self.props["CDataMode"]) == "auto":
            # (automatic colors are the heights')
            self.props["CData"] = _m.cp(self.props["ZData"])

    def extent(self, axis):
        if axis == "z":
            v = [x for x in _vec(self.props["ZData"]) if x == x and abs(x) != math.inf]
            return (min(v), max(v)) if v else None
        return Contour.extent(self, axis)

    def crange(self):
        v = [x for x in _vec(self.props["CData"]) if x == x]
        return (min(v), max(v)) if v else Contour.crange(self)


class PrimitiveSurface(Surface):
    """the surface object slice makes: MATLAB's low-level surface class, its edges dark gray"""
    _mclass = "matlab.graphics.primitive.Surface"

    def defaults(self):
        d = Surface.defaults(self)
        d["EdgeColor"] = _rgb_value((33 / 255, 33 / 255, 33 / 255))
        return d


class AxesPart(GObj):
    """a legend or a colorbar: kept with its axes (parent), beside which it stands in their parent, a figure or a layout"""

    def mget(self, name):
        if name.lower() == "parent" and self.valid and isinstance(self.parent, Axes):
            return self.parent.parent
        return GObj.mget(self, name)

    def set_parent(self, new):
        if not isinstance(self.parent, Axes) or new is not self.parent.parent:
            raise _m._err("Parent: moving a %s away from its axes is not supported in Sagebrush." % self.TYPE)


class Legend(AxesPart):
    _mclass = "matlab.graphics.illustration.Legend"
    TYPE = "legend"

    def defaults(self):
        return {"String": _m.Cell([], (1, 0)), "Location": _m.Char("northeast"), "Visible": _m.Char("on"), "FontSize": 9.0,
                "Box": _m.Char("on"), "Orientation": _m.Char("vertical"), "Title": None, "Interpreter": _m.Char("tex"),
                "AutoUpdate": _m.Char("on"), "Color": _rgb_value((1, 1, 1)), "TextColor": _rgb_value((0, 0, 0)),
                "EdgeColor": _rgb_value((0.15, 0.15, 0.15))}

    # (the objects listed, and the ids of all those seen: AutoUpdate adds the ones drawn later)
    items = ()
    seen = ()

    def shown(self):
        """the objects the legend lists now: the deleted ones gone, and with AutoUpdate those drawn since added"""
        self.items = [c for c in self.items if c.valid]
        ax = self.parent
        if _m._text(self.props["AutoUpdate"]) == "on" and isinstance(ax, Axes):
            for c in _legend_objects(ax):
                if id(c) not in self.seen:
                    self.seen = set(self.seen) | {id(c)}
                    self.items.append(c)
                    if not _m._text(c.props["DisplayName"]):
                        c.props["DisplayName"] = _m.Char("data%d" % len(self.items))
        return self.items

    def get_prop(self, k):
        if k == "String":
            it = self.shown()
            return _m.Cell([_m.Char(_m._text(c.props["DisplayName"])) for c in it], (1, len(it)))
        if k == "Title":
            if self.props[k] is None:
                self.props[k] = Text(None, FontWeight=_m.Char("bold"))
                self.props[k].parent = self
            return self.props[k]
        return self.props[k]

    def set_prop(self, k, value):
        if k == "String":
            names = _label_list(value)
            for c, t in zip(self.shown(), names):
                _tex_checked(self, t)
                c.props["DisplayName"] = _m.Char(t)
            return
        if k == "Title" and not isinstance(value, Text):
            self.get_prop("Title").props["String"] = value
            return
        if k == "AutoUpdate":
            # (what was drawn until now is in it, before it stops following the plots)
            self.shown()
        self.props[k] = value

    def delete(self):
        _invalidate(self)
        if isinstance(self.parent, Axes) and self.parent.legend is self:
            self.parent.legend = None
        self.touch()


def _draw_own(ax, mx, layer):
    """the objects that draw themselves (lib/_matlab_fn/graphics_regions.py), under ("bottom") or over ("top") the plots"""
    for c in _drawn(ax.children):
        if hasattr(c, "draw") and c.valid and _m._text(c.props["Visible"]) != "off":
            c.draw(ax, mx, layer)


def _legend_objects(ax):
    return [c for c in ax.kids("c") if (isinstance(c, (Line, Scatter, Bar, Patch, Contour, Histogram, ConstantLine, Quiver)) or hasattr(c, "IN_LEGEND")) and c.valid
            and getattr(c, "in_legend", True) and _m._text(c.props.get("HandleVisibility", _m.Char("on"))) != "off"]


def _legend_labels(ax):
    """{id of an object the axes' legend lists: its text, as the TeX markup it is drawn from}"""
    lg = ax.legend
    if lg is None or _m._text(lg.props["Visible"]) == "off":
        return {}
    return {id(c): _tex(lg, _m._text(c.props["DisplayName"])) for c in lg.shown()}


def _label_list(v):
    """legend labels: the elements of a cell or string array, or a char matrix's rows"""
    if type(v) is _m.Cell:
        return [_m._text(e) for e in v.a]
    if type(v) is _m.StrArr:
        return list(v.a)
    if type(v) is _m.Char and _m._dims(v)[0] > 1:
        return [r.rstrip(" ") for r in v.rows()]
    return [_m._text(v)]


class Colorbar(AxesPart):
    _mclass = "matlab.graphics.illustration.ColorBar"
    TYPE = "colorbar"

    def defaults(self):
        return {"Location": _m.Char("eastoutside"), "Label": None, "Limits": np.array([[0.0], [1.0]]), "Direction": _m.Char("normal"),
                "Ticks": np.zeros((0, 0)), "TicksMode": _m.Char("auto"), "TickLabels": _m.Cell([], (0, 1)), "TickLabelsMode": _m.Char("auto"),
                "TickLabelInterpreter": _m.Char("tex")}

    def get_prop(self, k):
        if k == "Limits" and isinstance(self.parent, Axes):
            return self.parent.get_prop("CLim")
        if k == "Ticks" and _m._text(self.props["TicksMode"]) == "auto":
            l = _vec(self.get_prop("Limits"))
            return _colvec(_tick_values(l[0], l[1]))
        if k == "TickLabels" and _m._text(self.props["TickLabelsMode"]) == "auto":
            t = _vec(self.get_prop("Ticks"))
            return _m.Cell([_m.Char(_m._text(_m.num2str_(v))) for v in t], (len(t), 1))
        if k == "Label":
            if self.props[k] is None:
                self.props[k] = Text(None)
                self.props[k].parent = self
            return self.props[k]
        return self.props[k]

    def set_prop(self, k, value):
        if k == "Direction":
            t = _m._text(value).lower() if _m._istext(value) else ""
            if t not in ("normal", "reverse"):
                raise _m._err("Direction must be 'normal' or 'reverse'.")
            value = _m.Char(t)
        if k == "Limits" and isinstance(self.parent, Axes):
            self.parent.mset("CLim", value)
            return
        if k == "Label" and not isinstance(value, Text):
            self.get_prop("Label").props["String"] = value
            return
        if k in ("Ticks", "TickLabels"):
            self.props[k + "Mode"] = _m.Char("manual")
            value = _m.cp(value)
        self.props[k] = value

    def delete(self):
        _invalidate(self)
        if isinstance(self.parent, Axes) and self.parent.colorbar is self:
            self.parent.colorbar = None
        self.touch()


class Quiver(GObj):
    _mclass = "matlab.graphics.chart.primitive.Quiver"
    TYPE = "quiver"
    # (the arrows' length on the axes for UData and VData as given)
    scale = 1.0

    def defaults(self):
        return {"XData": np.zeros((0, 1)), "YData": np.zeros((0, 1)), "UData": np.zeros((0, 1)), "VData": np.zeros((0, 1)),
                "Color": _rgb_value(COLOR_ORDER[0]), "LineStyle": _m.Char("-"), "LineWidth": 0.5, "MaxHeadSize": 0.2,
                "DisplayName": _m.Char("")}

    def extent(self, axis):
        if axis not in "xy":
            return None
        a = _vec(self.props[axis.upper() + "Data"])
        d = [t * self.scale for t in _vec(self.props["UData" if axis == "x" else "VData"])]
        v = [t for t in a + [p + q for p, q in zip(a, d)] if t == t]
        return (min(v), max(v)) if v else None


class ConstantLine(GObj):
    _mclass = "matlab.graphics.chart.decoration.ConstantLine"
    TYPE = "constantline"

    def PARENTS(self):
        return (Axes,)

    def defaults(self):
        return {"Value": 0.0, "InterceptAxis": _m.Char("x"), "Color": _rgb_value((0.15, 0.15, 0.15)), "LineStyle": _m.Char("-"),
                "LineWidth": 0.5, "Label": _m.Char(""), "DisplayName": _m.Char(""), "LabelOrientation": _m.Char("aligned"),
                "LabelHorizontalAlignment": _m.Char("right"), "LabelVerticalAlignment": _m.Char("top"),
                "Interpreter": _m.Char("tex"), "FontSize": 10.0}


# ------------------------------------------------------------------ the state: figures, the current figure and axes

_root = None
_root = Root(None)
_state = {"fig": None, "figs": []}


def _select(f):
    """f the current figure, in front of the others"""
    _state["fig"] = f
    if f in _root.children:
        _root.children.remove(f)
    _root.children.append(f)
    return f


def _current_figure():
    """the current figure, or after it is deleted the one in front; None when none is open.  A figure whose handle is
    hidden is no current figure (HandleVisibility)"""
    f = _state["fig"]
    if f is None or not f.shown_handle():
        f = next((g for g in reversed(_root.children) if g.shown_handle()), None)
        _state["fig"] = f
    return f


def _current_axes(f):
    """f's current axes, or after it is deleted the one in front; None when f has none"""
    a = f.current_axes
    if a is None or not a.shown_handle():
        a = next((b for b in reversed(f.axes()) if b.shown_handle()), None)
        f.current_axes = a
    return a


def _numbered():
    """{number: figure} of the open figures that have an integer handle"""
    return {f.props["Number"]: f for f in _state["figs"] if f.valid and _m._text(f.props["IntegerHandle"]) == "on"}


def _free_number():
    n, taken = 1.0, _numbered()
    while n in taken:
        n += 1.0
    return n


def _figure(number=None):
    if number is not None:
        if not (number == math.floor(number) and 1 <= number <= 2147483647):
            raise _m._err("Figure number must be a positive integer.", "MATLAB:figure:InvalidFigureNumber")
        f = _numbered().get(number)
        if f is not None:
            return _select(f)
    # (a new figure takes the smallest number that is free)
    n = number
    if n is None:
        n = _free_number()
    f = Figure(n)
    _state["figs"].append(f)
    return _select(f)


def gcf():
    f = _current_figure()
    if f is None:
        f = _figure()
        _callback(f, "CreateFcn")
    return f


def gca():
    f = gcf()
    a = _current_axes(f)
    if a is None:
        a = f.current_axes = Axes(f)
        _callback(a, "CreateFcn")
    return a


def _axes_arg(args):
    """(axes, remaining args): a plotting function's optional first argument, or its 'Parent' property; the current
    axes stay the current ones.  A group as Parent: its axes, whose next newplot keeps the group; the pair stays among
    the arguments, so that the object made is put there"""
    ax, args, group = _axes_named(list(args))
    ax.keep = group
    return ax, args


def _axes_named(args):
    """(axes, remaining args, the group given as Parent or None)"""
    if args and isinstance(args[0], Axes):
        args[0].check_valid()
        g = [args[i + 1] for i in range(1, len(args) - 1) if isinstance(args[i + 1], Group) and _m._istext(args[i]) and _m._text(args[i]).lower() == "parent"]
        return args[0], args[1:], g[-1] if g else None
    for i in range(len(args) - 1):
        if isinstance(args[i + 1], Group) and _m._istext(args[i]) and _m._text(args[i]).lower() == "parent":
            o = args[i + 1]
            o.check_valid()
            while not isinstance(o, Axes):
                o = o.parent
            return o, args, args[i + 1]
        if isinstance(args[i + 1], Axes) and _m._istext(args[i]) and _m._text(args[i]).lower() == "parent":
            args[i + 1].check_valid()
            return args[i + 1], args[:i] + args[i + 2:], None
    return gca(), args, None


def _split_props(args, start=0):
    """(positional, {Name: value}) where the name-value pairs start at the first text that is not a LineSpec"""
    pos = list(args)
    props = {}
    k = start
    while k < len(pos):
        a = pos[k]
        if _m._istext(a) and not _islinespec(a) and k + 1 < len(pos):
            break
        k += 1
    rest = pos[k:]
    pos = pos[:k]
    i = 0
    while i + 1 < len(rest):
        props[_m._text(rest[i])] = rest[i + 1]
        i += 2
    return pos, props


def _apply(obj, props):
    for k, v in props.items():
        if k.lower() == "color" and not (_m._istext(v) and _m._text(v).strip().lower() in _COLOR_WORDS):
            v = _rgb_value(_color(v))
        # (a copy: the same values may go to several objects)
        obj.mset(k, _m.cp(v))


def _make(obj, props):
    """_apply for an object just made: its CreateFcn is called once every property is set"""
    _apply(obj, props)
    _callback(obj, "CreateFcn")


def _columns(x, y):
    """MATLAB's pairing of plot arguments: [(xs, ys)] per line"""
    Y = _m._farr(y)
    yd = _m._dims(y)
    if x is None:
        if Y.dtype.kind == "c":
            if _m._isvec(y):
                v = Y.reshape(-1)
                return [([float(z.real) for z in v], [float(z.imag) for z in v])]
            M = _m._mat(y)
            return [([float(z.real) for z in M[:, j]], [float(z.imag) for z in M[:, j]]) for j in range(M.shape[1])]
        if _m._isvec(y):
            v = _vec(y)
            return [(list(range(1, len(v) + 1)), v)]
        M = _m._mat(y)
        xs = list(range(1, M.shape[0] + 1))
        return [(xs, [float(t) for t in M[:, j]]) for j in range(M.shape[1])]
    xv = _m._isvec(x) or _m._numel(x) == 1
    yv = _m._isvec(y) or _m._numel(y) == 1
    if xv and yv:
        return [(_vec(x), _vec(y))]
    if xv:
        xs = _vec(x)
        M = _m._mat(y)
        if M.shape[0] == len(xs):
            return [(xs, [float(t) for t in M[:, j]]) for j in range(M.shape[1])]
        if M.shape[1] == len(xs):
            return [(xs, [float(t) for t in M[i, :]]) for i in range(M.shape[0])]
        raise _m._err("Vectors must be the same length.")
    if yv:
        ys = _vec(y)
        M = _m._mat(x)
        if M.shape[0] == len(ys):
            return [([float(t) for t in M[:, j]], ys) for j in range(M.shape[1])]
        return [([float(t) for t in M[i, :]], ys) for i in range(M.shape[0])]
    MX = _m._mat(x)
    MY = _m._mat(y)
    if MX.shape != MY.shape:
        raise _m._err("Vectors must be the same length.")
    return [([float(t) for t in MX[:, j]], [float(t) for t in MY[:, j]]) for j in range(MX.shape[1])]


def _colvec(v):
    return np.array([float(t) for t in v]).reshape((len(v), 1)) if v else np.zeros((1, 0))


def _sets3(xyz):
    """_columns3 for scatter, scatter3 and errorbar: one object without points where every array is []"""
    return _columns3(xyz) if any(_m._dims(a) != (0, 0) for a in xyz) else [tuple([] for _ in xyz)]


def _columns3(xyz):
    """plot3's pairing of X, Y and Z: [(xs, ys, zs)] per line. The matrices have one size; a vector goes with each of
    their columns, or with each row if its length is the number of columns"""
    vector = [_m._isvec(a) or _m._numel(a) == 1 for a in xyz]
    if all(vector):
        cols = [tuple(_vec(a) for a in xyz)]
    else:
        mats = [None if v else _m._mat(a) for a, v in zip(xyz, vector)]
        shapes = set(M.shape for M in mats if M is not None)
        if len(shapes) > 1:
            raise _m._err("Vectors must be the same length.")
        (m, n), = shapes
        lengths = set(_m._numel(a) for a, v in zip(xyz, vector) if v)
        if lengths and lengths != {m} and lengths == {n}:
            mats, m, n = [None if M is None else M.T for M in mats], n, m
        cols = [tuple(_vec(a) if M is None else [float(t) for t in M[:, j]] for a, M in zip(xyz, mats)) for j in range(n)]
    if any(len(set(map(len, c))) > 1 for c in cols):
        raise _m._err("Vectors must be the same length.")
    return cols


def _line_args(ax, args, cls=Line):
    """plot's arguments: X1,Y1,LineSpec1,...; then name-value properties"""
    pos, props = _split_props(args)
    groups = []
    i = 0
    while i < len(pos):
        a = pos[i]
        if _m._istext(a):
            raise _m._err("Data must be numeric, datetime, duration, categorical, or an array convertible to double.")
        if i + 1 < len(pos) and not _m._istext(pos[i + 1]):
            x, y = a, pos[i + 1]
            i += 2
        else:
            x, y = None, a
            i += 1
        spec = None
        if i < len(pos) and _m._istext(pos[i]):
            spec = _m._text(pos[i])
            i += 1
        groups.append((x, y, spec))
    ax.newplot()
    lines = []
    for x, y, spec in groups:
        for xs, ys in _columns(x, y):
            lines.append(_new_line(ax, cls, spec, props, XData=_colvec(xs), YData=_colvec(ys)))
    return lines


def _new_line(ax, cls, spec, props, **data):
    """a line of plot or plot3, its color, style and marker from its LineSpec, else from the axes' orders"""
    color, ls, marker = _linespec(spec) if spec else (None, None, None)
    c = color if color is not None else ax.next_color()
    ln = cls(ax, Color=_rgb_value(c), LineStyle=_m.Char(ls if ls else ("none" if marker else "-")), Marker=_m.Char(marker or "none"), **data)
    if color is None:
        ln.color_at = ax.color_index - 1
    else:
        ln.fixed_color = True
    ln.series = ax.series_index
    ax.series_index += 1
    ln.auto_style = ln.auto_marker = not ls and not marker
    # (a new line with no style or marker given takes its LineStyleOrder entry, Codex train review on #12733)
    ax.restyle(ln)
    if ax.index_set:
        ln.auto_style = ln.auto_marker = False
    _make(ln, props)
    return ln


# ------------------------------------------------------------------ colormaps


def _hot(x):
    return (min(1.0, x * 8 / 3), max(0.0, min(1.0, x * 8 / 3 - 1)), max(0.0, min(1.0, x * 4 - 3)))


def _hot_rows(m):
    """hot: red, then green, then blue rise in turn, n = floor(3m/8) steps each"""
    n = int(3 * m / 8)
    r = [(k + 1) / n for k in range(n)] + [1.0] * (m - n) if n else [1.0] * m
    g = [0.0] * n + [(k + 1) / n for k in range(n)] + [1.0] * (m - 2 * n) if n else [1.0] * m
    b = [0.0] * (2 * n) + [(k + 1) / (m - 2 * n) for k in range(m - 2 * n)]
    return [(r[k], g[k], b[k]) for k in range(m)]


def _jet_rows(m):
    """jet: a ramp u (up over n, flat over n-1, down over n), n = ceil(m/4),
    placed for green at the middle and for red and blue n later and earlier"""
    n = -(-m // 4)
    u = [(k + 1) / n for k in range(n)] + [1.0] * (n - 1) + [(n - k) / n for k in range(n)]
    g0 = -(-n // 2) - (1 if m % 4 == 1 else 0)
    rows = [[0.0, 0.0, 0.0] for _ in range(m)]
    for i, uv in enumerate(u):
        for ch, off in ((0, n), (1, 0), (2, -n)):
            k = g0 + (i + 1) + off  # (1-based)
            if 1 <= k <= m:
                rows[k - 1][ch] = uv
    return [tuple(r) for r in rows]


def _cmap_formula(name, m):
    """the colormaps MATLAB defines by formulas"""
    if name == "hot":
        return _hot_rows(m)
    if name == "jet":
        return _jet_rows(m)
    if name in ("bone", "pink"):
        hot = _hot_rows(m)
        out = []
        for k in range(m):
            x = k / (m - 1) if m > 1 else 0.0
            h = hot[k]
            if name == "bone":
                # (7 gray + hot with its colors reversed) / 8
                out.append(((7 * x + h[2]) / 8, (7 * x + h[1]) / 8, (7 * x + h[0]) / 8))
            else:
                out.append(tuple(math.sqrt((2 * x + v) / 3) for v in h))
        return out
    out = []
    for k in range(m):
        x = k / (m - 1) if m > 1 else 0.0
        if name == "gray":
            c = (x, x, x)
        elif name == "jet":
            f = lambda v: max(0.0, min(1.0, 1.5 - abs(4 * x - v)))
            c = (f(3), f(2), f(1))
        elif name == "hot":
            c = _hot(x)
        elif name == "cool":
            c = (x, 1 - x, 1.0)
        elif name == "spring":
            c = (1.0, x, 1 - x)
        elif name == "summer":
            c = (x, 0.5 + x / 2, 0.4)
        elif name == "autumn":
            c = (1.0, x, 0.0)
        elif name == "winter":
            c = (0.0, x, 1 - x / 2)
        elif name == "bone":
            # (7 gray + hot with its colors reversed) / 8
            h = _hot(x)
            c = ((7 * x + h[2]) / 8, (7 * x + h[1]) / 8, (7 * x + h[0]) / 8)
        elif name == "copper":
            c = (min(1.0, 1.25 * x), 0.7812 * x, 0.4975 * x)
        elif name == "pink":
            h = _hot(x)
            c = tuple(math.sqrt((2 * x + v) / 3) for v in h)
        elif name == "hsv":
            import colorsys
            c = colorsys.hsv_to_rgb(x * (1 - 1 / m) if m > 1 else 0.0, 1, 1)
        else:
            raise _m._err("Unknown colormap '%s'." % name)
        out.append(c)
    return out


# (an approximation of MATLAB's parula: the colors it passes through)
_PARULA = [(0.2422, 0.1504, 0.6603), (0.2810, 0.3228, 0.9579), (0.1786, 0.5289, 0.9682), (0.0689, 0.6948, 0.8394),
           (0.2161, 0.7843, 0.5923), (0.6720, 0.7793, 0.2227), (0.9970, 0.7659, 0.2199), (0.9769, 0.9839, 0.0805)]


def _interp_stops(stops, m):
    out = []
    for k in range(m):
        x = k / (m - 1) * (len(stops) - 1) if m > 1 else 0
        i = min(int(x), len(stops) - 2)
        f = x - i
        a, b = stops[i], stops[i + 1]
        out.append(tuple(a[j] * (1 - f) + b[j] * f for j in range(3)))
    return out


def _map_length():
    """how many colors a colormap has when its size isn't given: as many as the current figure's, 256 without one"""
    M = getattr(_current_figure(), "colormap", None)
    return _m._mat(M).shape[0] if M is not None else 256


# (lib/_matlab_fn/graphics_colors.py)
_NEW_MAPS = ("flag", "prism", "sky", "abyss", "nebula", "colorcube")


def colormap_values(name, m=256):
    if name in _NEW_MAPS:
        return _m._B[name].call(1, [float(m)])
    if name == "parula":
        rows = _interp_stops(_PARULA, m)
    elif name == "turbo" and m == 1:
        # (one color: the table's last, as Octave's turbo(1) is)
        from _matlab_turbo import TURBO
        rows = [TURBO[-1]]
    elif name == "turbo":
        # (Google's published table, lib/_matlab_turbo.py, interpolated linearly
        # for other sizes, as Octave's turbo is)
        from _matlab_turbo import TURBO
        rows = _interp_stops(TURBO, m)
    elif name == "lines":
        rows = [COLOR_ORDER[k % len(COLOR_ORDER)] for k in range(m)]
    else:
        rows = _cmap_formula(name, m)
    M = np.array(rows, dtype=np.float64).reshape((m, 3))
    return _m._unmat(M)


class _MCmap:
    """a MATLAB colormap (an m-by-3 matrix) for the SVG renderer: color k of m for t in [0, 1]"""

    def __init__(self, values):
        self.M = _m._mat(values)

    def _color(self, t):
        m = self.M.shape[0]
        k = min(m - 1, max(0, int(math.floor(t * m))))
        return _hex(tuple(self.M[k]))


# ------------------------------------------------------------------ the functions


# (each takes f, name, nargout and the arguments, and calls f(nargout, args): what a function does when the axes are polar,
# set by lib/_matlab_fn/graphics_polar.py, and once there are charts that aren't axes, by graphics_piechart.py)
_around = None
around = None


def call(name, nargout, args):
    if _m._latex[0] and name in ("print", "saveas", "exportgraphics"):
        # (a LaTeX run writes no picture file: refused by the name called, before anything is drawn or written)
        _m._latex_refuse(name)
    f = _FUNCS.get(name)
    if f is None:
        raise _m._err("'%s' is not supported yet." % name)
    for guard in CHART_GUARDS:
        guard(name, nargout, args)
    g = f if _around is None else lambda n, a: _around(f, name, n, a)
    r = g(nargout, list(args)) if around is None else around(g, name, nargout, list(args))
    for h in _AFTER:
        h()
    if nargout == 0 and name not in _RETURN_ALWAYS and not (name in _QUERIES and r is not None):
        return _m.NOVAL
    return _m.NOVAL if r is None else r


_RETURN_ALWAYS = {"gcf", "gca", "groot", "ishold", "get", "isgraphics", "ishandle", "ishghandle", "parula", "jet", "hot", "gray", "cool",
                  "spring", "summer", "autumn", "winter", "bone", "copper", "pink", "hsv", "turbo", "lines"}
# (functions that, asked a question, answer it even without an output: `xlim` shows ans)
_QUERIES = {"xlim", "ylim", "zlim", "xticks", "yticks", "zticks", "xticklabels", "yticklabels", "zticklabels", "axis", "view",
            "caxis", "clim", "daspect", "pbaspect", "colormap", "colororder", "histcounts", "discretize", "contourc", "findobj",
            "close"}
_FUNCS = {}
# (a chart that is a whole axes, as lib/_matlab_fn/graphics_heatmap.py's: called before each function, to refuse it or make room)
CHART_GUARDS = []


def _fn(*names):
    def deco(f):
        for n in names:
            _FUNCS[n] = f
        return f
    return deco


@_fn("figure")
def figure_(nargout, args):
    num = None
    if args and not _m._istext(args[0]):
        if isinstance(args[0], Figure):
            f = args[0]
            f.check_valid()
            f.mset("Visible", _m.Char("on"))
            return _select(f)
        if not _m._isnumlike(args[0]) or _m._numel(args[0]) != 1:
            raise _m._err("Figure number must be a positive integer.", "MATLAB:figure:InvalidFigureNumber")
        num = _f(args[0])
        args = args[1:]
    had = len(_state["figs"])
    f = _figure(num)
    for i in range(0, len(args) - 1, 2):
        f.mset(_m._text(args[i]), args[i + 1])
    if len(_state["figs"]) > had:
        _callback(f, "CreateFcn")
    f.dirty = True
    return f


@_fn("gcf")
def gcf_(nargout, args):
    return gcf()


@_fn("gca")
def gca_(nargout, args):
    return gca()


@_fn("groot")
def groot_(nargout, args):
    return _root


@_fn("clf")
def clf_(nargout, args):
    """clf: the figure's objects with visible handles deleted; clf reset (clf(f,'reset')): all of them, and the
    figure's properties but its position to their defaults"""
    args = list(args)
    f = None
    if args and not _m._istext(args[0]) and _m._numel(args[0]) > 1:
        # (an array of figures or of their numbers: each, in turn; all of them checked first)
        given = args[0].a if type(args[0]) is _m.HandleArr else _vec(args[0])
        figs = [_numbered().get(v, v) if type(v) is float else v for v in given]
        for v in figs:
            if not isinstance(v, Figure) or not v.valid:
                raise _m._err("clf: there is no figure %g." % v if type(v) is float else "clf: the array must hold figures.")
        for v in figs:
            clf_(0, [v] + args[1:])
        return _m.HandleArr(figs, _m._dims(args[0]))
    if args and isinstance(args[0], Figure):
        f = args.pop(0)
        f.check_valid()
    elif args and _m._isnumlike(args[0]) and _m._numel(args[0]) == 1:
        num = _f(args.pop(0))
        f = _numbered().get(num)
        if f is None:
            raise _m._err("clf: there is no figure %g." % num)
    if args and not (len(args) == 1 and _m._istext(args[0]) and _m._text(args[0]).lower() == "reset"):
        raise _m._err("clf: the only option is 'reset'.")
    f = f or gcf()
    for c in list(f.children):
        if args or c.shown_handle():
            c.delete()
    f.current_axes = None
    if f.__dict__.get("suptitle") is not None:
        f.suptitle.delete()
    if f.__dict__.get("annotations"):
        f.annotations.delete()
    f.__dict__.pop("color_order", None)
    f.__dict__.pop("line_styles", None)
    if args:
        f.reset_own()
    f.dirty = True
    return f


@_fn("cla")
def cla_(nargout, args):
    """cla: the plotted objects (visible handles) deleted, the color order
    started again; the title, labels and axes' properties kept.  cla reset:
    the axes' properties too, to their defaults (as a new plot's)"""
    args = list(args)
    ax = args.pop(0) if args and isinstance(args[0], Axes) else gca()
    ax.check_valid()
    if args and not (len(args) == 1 and _m._istext(args[0]) and _m._text(args[0]).lower() == "reset"):
        raise _m._err("cla: the only option is 'reset'.")
    if args:
        ax.reset()
    else:
        ax.clear_children()
    ax.figure().dirty = True


@_fn("close")
def close_(nargout, args):
    """close, close(f), close(name), close all [hidden|force]: each figure's CloseRequestFcn decides whether it closes,
    unless forced; the output says whether every one did"""
    force = False
    words = []
    targets = []
    listed = False
    for a in args:
        if type(a) in (_m.Cell, _m.StrArr):
            words += _label_list(a)
        elif _m._istext(a):
            words.append(_m._text(a))
        elif isinstance(a, GObj) or type(a) is _m.HandleArr:
            listed = True
            for o in _m._handles(a):
                if not isinstance(o, Figure) or not o.valid:
                    raise _m._err("Invalid figure handle.", "MATLAB:close:InvalidFigureHandle")
                targets.append(o)
        elif _m._isnumlike(a):
            listed = True
            for v in _vec(a):
                if v not in _numbered():
                    raise _m._err("Invalid figure handle.", "MATLAB:close:InvalidFigureHandle")
                targets.append(_numbered()[v])
    if words and words[-1].lower() == "force":
        force = True
        words.pop()
    if words and words[-1].lower() == "hidden" or words == ["all"] or force and not words and not listed:
        hidden = words[-1:] != [] and words[-1].lower() == "hidden"
        if hidden:
            words.pop()
        if words == ["all"]:
            targets = [f for f in _state["figs"] if hidden or force or f.shown_handle()]
            words = []
        elif not words and not listed:
            # (close hidden: the figure in front, seen or not; close force: the current figure)
            f = _root.children[-1] if hidden and _root.children else _current_figure()
            targets = [f] if f is not None else []
    for w in words:
        # (a figure's name, or as close 2 its number)
        g = [f for f in _state["figs"] if _m._text(f.props["Name"]) == w]
        if not g and w.isdigit():
            g = [_numbered()[float(w)]] if float(w) in _numbered() else []
        if not g:
            raise _m._err("The specified figure does not exist.", "MATLAB:close:WindowNotFound")
        targets += g
    if not args:
        f = _current_figure()
        targets = [f] if f is not None else []
    ok = True
    for f in targets:
        if f.valid:
            fn = f.props["CloseRequestFcn"]
            if force or _m._istext(fn) and _m._text(fn).strip() == "closereq":
                f.delete()
                continue
            fn = _callback_of(f, "CloseRequestFcn")
            if fn is not None:
                _m._call(fn[0], [f, np.zeros((0, 0))] + fn[1], 0)
            ok = ok and not f.valid
    if nargout:
        return ok


def _axes_list(args):
    """(axes, remaining args): the axes a first argument names, or the current one"""
    if args and isinstance(args[0], Axes) or args and type(args[0]) is _m.HandleArr:
        axes = _m._handles(args[0])
        for a in axes:
            if not isinstance(a, Axes):
                raise _m._err("The first argument must be axes.")
            a.check_valid()
        return axes, list(args[1:])
    return [gca()], list(args)


@_fn("hold")
def hold_(nargout, args):
    axes, args = _axes_list(args)
    if args and _m._isnumlike(args[0]) and not _m._istext(args[0]) and _m._numel(args[0]) == 1 and _f(args[0]) in (0, 1):
        args = [_m.Char("on" if _f(args[0]) else "off")]
    if args and not _m._istext(args[0]):
        raise _m._err("hold: the state must be 'on', 'off', true or false.")
    t = _m._text(args[0]).lower() if args else ""
    if t not in ("on", "all", "off", ""):
        raise _m._err("hold: unknown option '%s'; use 'on' or 'off'." % t)
    for ax in axes:
        on = t in ("on", "all") or not t and not ax.holding()
        ax.props["NextPlot"] = _m.Char("add" if on else "replace")


@_fn("ishold")
def ishold_(nargout, args):
    axes, _ = _axes_list(args)
    if len(axes) == 1:
        return axes[0].holding()
    return _m._box(np.array([a.holding() for a in axes], dtype=bool).reshape(_m._stored(args[0].shape)))


@_fn("subplot")
def subplot_(nargout, args):
    """subplot(m,n,p), subplot(mnp), subplot('Position',pos), with 'replace', axes to move there, or axes properties;
    subplot(ax): ax the current axes"""
    args = list(args)
    if len(args) == 1 and isinstance(args[0], Axes):
        ax = args[0]
        ax.check_valid()
        # (its figure's; that figure does not become the current one)
        ax.figure().current_axes = ax
        return ax
    key = pos = None
    if args and _m._istext(args[0]) and _m._text(args[0]).lower() == "position":
        if len(args) < 2:
            raise _m._err("Not enough input arguments.")
        pos = _vec(args[1])
        if len(pos) != 4:
            raise _m._err("Position must be [left bottom width height].")
        rest = args[2:]
    elif args and _m._isnumlike(args[0]) and _m._numel(args[0]) == 1 and (len(args) == 1 or not _m._isnumlike(args[1])):
        k = _f(args[0])
        if not (k == math.floor(k) and 111 <= k <= 999):
            raise _m._err("subplot: the one number is three digits, rows, columns and position, such as 211.")
        m, n, p = int(k) // 100, (int(k) // 10) % 10, [int(k) % 10]
        rest = args[1:]
    else:
        if len(args) < 3:
            raise _m._err("Not enough input arguments.")
        m, n, p = _f(args[0]), _f(args[1]), _vec(args[2])
        rest = args[3:]
        if not all(t == math.floor(t) and t >= 1 for t in [m, n] + p) or not p:
            raise _m._err("subplot: the numbers of rows, columns and the position must be positive integers.", "MATLAB:subplot:SubplotIndexNonInteger")
        m, n, p = int(m), int(n), [int(v) for v in p]
    if pos is None:
        if not (m >= 1 and n >= 1 and 1 <= min(p) and max(p) <= m * n):
            raise _m._err("subplot: the position is not one of the %d of the grid." % (m * n), "MATLAB:subplot:SubplotIndexTooLarge")
        key = (m, n, tuple(sorted(set(p))))
    replace = False
    moved = None
    while rest and (isinstance(rest[0], Axes) or _m._istext(rest[0]) and _m._text(rest[0]).lower() in ("replace", "align")):
        a = rest.pop(0)
        if isinstance(a, Axes):
            a.check_valid()
            moved = a
        else:
            replace = replace or _m._text(a).lower() == "replace"
    if len(rest) % 2:
        raise _m._err("subplot: properties are given as pairs of a name and a value.")
    # (nothing changes before the arguments are checked; then a layout goes, but not an axes moved out of it)
    f = gcf()
    if moved is not None:
        moved.set_parent(f)
    for t in [c for c in f.children if isinstance(c, TiledLayout)]:
        t.delete()
    same = lambda a: a.grid == key and getattr(a, "manual_pos", None) is None if key is not None else a.grid is None and _near(getattr(a, "manual_pos", None), pos)
    ax = moved
    if ax is None and not replace:
        ax = next((a for a in f.children if isinstance(a, Axes) and a.valid and same(a)), None)
    # (a new subplot replaces the axes it overlaps)
    box = _grid_box(key) if key is not None else pos
    if ax is None or moved is not None:
        for a in list(f.children):
            if isinstance(a, Axes) and a is not moved and _overlap(box, _axes_box(a)):
                a.delete()
    made = ax is None
    if made:
        ax = Axes(f, key)
    if moved is not None:
        ax.grid, ax.tile = key, None
    if ax is moved or key is None:
        ax.manual_pos = pos
    f.current_axes = ax
    (_make if made else _apply)(ax, {_m._text(rest[i]): rest[i + 1] for i in range(0, len(rest), 2)})
    ax.touch()
    return ax


def _near(a, b):
    return a is not None and len(a) == len(b) and all(abs(x - y) < 1e-6 for x, y in zip(a, b))


def _grid_box(grid):
    """[left bottom width height] of the cells a subplot covers"""
    cs = _cells(grid)
    t, l, b, r = min(c[0] for c in cs), min(c[1] for c in cs), max(c[2] for c in cs), max(c[3] for c in cs)
    return [l, 1 - b, r - l, b - t]


def _axes_box(a):
    p = getattr(a, "manual_pos", None)
    if p and len(p) == 4:
        return p
    return _grid_box(a.grid) if a.grid is not None else [0.13, 0.11, 0.775, 0.815]


def _overlap(a, b):
    e = 1e-9
    return a[0] + e < b[0] + b[2] and b[0] + e < a[0] + a[2] and a[1] + e < b[1] + b[3] and b[1] + e < a[1] + a[3]


def _cells(grid):
    """the subplot cells (row, column) as fractions of the figure that a grid position covers"""
    m, n, ps = grid
    out = set()
    rows = [(p - 1) // n for p in ps]
    cols = [(p - 1) % n for p in ps]
    for r in range(min(rows), max(rows) + 1):
        for c in range(min(cols), max(cols) + 1):
            out.add((r / m, c / n, (r + 1) / m, (c + 1) / n))
    return out


@_fn("plot")
def plot_(nargout, args):
    ax, args = _axes_arg(args)
    return _harr(_line_args(ax, args))


def _semilog(kind):
    def g(nargout, args):
        ax, a = _axes_arg(args)
        lines = _line_args(ax, a)
        if kind in ("semilogx", "loglog"):
            ax.props["XScale"] = _m.Char("log")
        if kind in ("semilogy", "loglog"):
            ax.props["YScale"] = _m.Char("log")
        return _harr(lines)
    return g


for _k in ("semilogx", "semilogy", "loglog"):
    _FUNCS[_k] = _semilog(_k)


@_fn("spy")
def spy_(nargout, args):
    """spy(S), spy(S, LineSpec), spy(S, MarkerSize), spy(S, LineSpec, MarkerSize): a marker at
    each nonzero (its column across, its row down), the limits 0 to n + 1 and 0 to m + 1,
    equal axes, and the count of nonzeros as the x label"""
    import _matlab_sparse as sp
    ax, args = _axes_arg(args)
    if not args:
        raise _m._err("Not enough input arguments.")
    S = sp._as_sparse(args[0]) if type(args[0]) is not _m.Sparse else args[0]
    spec, size = "b.", None
    for a in args[1:]:
        if _m._istext(a):
            spec = _m._text(a)
        else:
            size = _m._scalar(a)
    rows = (S.ir + 1).astype(np.float64).reshape((1, -1))
    cols = (sp._cols(S) + 1).astype(np.float64).reshape((1, -1))
    line = _line_args(ax, [_m._box(cols), _m._box(rows), _m.Char(spec), _m.Char("MarkerSize"), size if size is not None else 6.0])
    ax.props["YDir"] = _m.Char("reverse")
    ax.mset("XLim", _colvec([0.0, S.n + 1.0]))
    ax.mset("YLim", _colvec([0.0, S.m + 1.0]))
    ax.props["DataAspectRatioMode"] = _m.Char("manual")
    ax.get_prop("XLabel").props["String"] = _m.Char("nz = %d" % sp.nnz(S))
    ax.touch()
    return _harr(line) if nargout else None


@_fn("plot3")
def plot3_(nargout, args):
    ax, args = _axes_arg(args)
    pos, props = _split_props(args)
    groups = []
    while pos:
        if len(pos) < 3 or any(_m._istext(a) for a in pos[:3]):
            raise _m._err("Not enough input arguments." if len(pos) < 3 else "Data must be numeric, datetime, duration, categorical, or an array convertible to double.")
        spec = _m._text(pos[3]) if len(pos) > 3 and _m._istext(pos[3]) else None
        groups.append((_columns3(pos[:3]), spec))
        pos = pos[3 if spec is None else 4:]
    view3 = not ax.holding()
    ax.newplot()
    if view3:
        ax.props["View"] = np.array([[-37.5], [30.0]])
    lines = []
    for cols, spec in groups:
        for xs, ys, zs in cols:
            lines.append(_new_line(ax, Line, spec, props, XData=_colvec(xs), YData=_colvec(ys), ZData=_colvec(zs)))
    return _harr(lines)


@_fn("line")
def line_(nargout, args):
    ax, args = _axes_arg(args)
    pos, props = _split_props(args, 0)
    if len(pos) >= 2:
        lines = []
        zs = [z for _, z in _columns(pos[0], pos[2])] if len(pos) >= 3 else []
        for i, (xs, ys) in enumerate(_columns(pos[0], pos[1])):
            ln = Line(ax, XData=_colvec(xs), YData=_colvec(ys), Color=_rgb_value(ax.next_color()))
            ln.color_at = ax.color_index - 1
            if zs:
                ln.props["ZData"] = _colvec(zs[i])
            _make(ln, props)
            lines.append(ln)
        return _harr(lines)
    ln = Line(ax)
    _make(ln, props)
    return ln


def _scatter(args, three):
    """scatter(x,y,sz,c,marker) and scatter3(x,y,z,sz,c,marker), 'filled', name-value pairs"""
    ax, args = _axes_arg(args)
    filled = False
    rest = []
    for a in args:
        if _m._istext(a) and _m._text(a) == "filled":
            filled = True
        else:
            rest.append(a)
    k = 3 if three else 2
    # (the numbers, then a color and a marker as text, then names and values)
    n = next((i for i, a in enumerate(rest) if _m._istext(a)), len(rest))
    pos, texts, color, marker = rest[:n], rest[n:], None, None
    if n < k:
        raise _m._err("Not enough input arguments.")
    while texts and _m._istext(texts[0]):
        t = _m._text(texts[0]).strip()
        if marker is None and t in _MARKERS:
            marker = t
        elif color is None and n < k + 2 and _iscolor(t):
            color = t
        else:
            break
        texts = texts[1:]
    if len(texts) % 2 or not all(map(_m._istext, texts[::2])):
        raise _m._err("Name-value arguments must come in pairs.")
    props = {}
    for i in range(0, len(texts), 2):
        props[_m._text(texts[i])] = texts[i + 1]
    data, sz = pos[:k], pos[k] if len(pos) > k and _m._numel(pos[k]) else None
    # (a size for each point goes with the coordinates, and a matrix of sizes makes as many sets of points)
    each = sz is not None and not _m._isvec(sz) and _m._numel(sz) > 1
    many = each or not all(_m._isvec(a) or _m._numel(a) <= 1 for a in data)
    each = each or many and sz is not None and _m._numel(sz) > 1
    sets = _sets3(data + [sz] if each else data)
    view3 = three and not ax.holding()
    ax.newplot()
    if view3:
        ax.props["View"] = np.array([[-37.5], [30.0]])
    colors = [None] * len(sets)
    if color is not None:
        colors = [_rgb_value(_color(_m.Char(color))) for _ in sets]
    elif len(pos) > k + 1:
        cv = pos[k + 1]
        if not many or _m._dims(cv) == (1, 3):
            colors = [_m.cp(cv) for _ in sets]
        elif _m._dims(cv) == (len(sets), 3):
            colors = [_rgb_value([float(t) for t in row]) for row in _m._mat(cv)]
        else:
            raise _m._err("The color of several sets of points must be a color name, an RGB triplet, or a matrix with an RGB triplet for each set.")
    out = []
    for cols, c in zip(sets, colors):
        own = _rgb_value(ax.next_color())
        s = Scatter(ax, XData=_colvec(cols[0]), YData=_colvec(cols[1]), CData=own if c is None else c)
        if three:
            s.props["ZData"] = _colvec(cols[2])
        if each:
            s.props["SizeData"] = _colvec(cols[k])
        elif sz is not None:
            s.props["SizeData"] = _m.cp(sz)
        if marker is not None:
            s.props["Marker"] = _m.Char(marker)
        if filled:
            s.props["MarkerFaceColor"] = _m.Char("flat")
        _make(s, props)
        out.append(s)
    return _harr(out)


_FUNCS["scatter"] = lambda nargout, args: _scatter(args, False)
_FUNCS["scatter3"] = lambda nargout, args: _scatter(args, True)


def _bar(args, horizontal):
    ax, args = _axes_arg(args)
    pos, props = _split_props(args, 1)
    style = "grouped"
    width = 0.8
    # (bar locations as a string array or cell array of names: the bars in that order, named)
    names = None
    if len(pos) >= 2 and type(pos[0]) in (_m.StrArr, _m.Cell):
        names = [_m._text(e) if type(pos[0]) is _m.Cell else e for e in pos[0].a]
        pos = [_colvec(list(range(1, len(names) + 1)))] + pos[1:]
    keep = []
    for a in pos:
        if _m._istext(a):
            t = _m._text(a)
            if t in ("grouped", "stacked", "hist", "histc"):
                style = t
            else:
                keep.append(a)
        else:
            keep.append(a)
    pos = keep
    if len(pos) >= 2 and not _m._istext(pos[1]) and _m._numel(pos[1]) > 1 or (len(pos) >= 2 and _m._numel(pos[0]) == _m._numel(pos[1]) and _m._numel(pos[1]) >= 1 and not (len(pos) == 2 and _m._numel(pos[1]) == 1 and _m._numel(pos[0]) > 1)):
        x, y = pos[0], pos[1]
        if len(pos) > 2 and not _m._istext(pos[2]):
            width = _f(pos[2])
    else:
        y = pos[0]
        if len(pos) > 1 and not _m._istext(pos[1]):
            width = _f(pos[1])
        n = _m._dims(y)[0] if not _m._isvec(y) else _m._numel(y)
        x = _colvec(list(range(1, n + 1)))
    ax.newplot()
    xs = _vec(x)
    if _m._isvec(y) or _m._numel(y) == 1:
        series = [_vec(y)]
    else:
        Y = _m._mat(y)
        # (a matrix y: a series per column, or per row when x's length is y's number of columns
        # and not of its rows, as bar's page shows: x = [1 2 3], vals 2-by-3 is two series)
        if len(xs) == Y.shape[1] and len(xs) != Y.shape[0]:
            Y = Y.T
        series = [[float(t) for t in col] for col in Y.T]
    bars = []
    group = object()
    for k, ys in enumerate(series):
        c = ax.next_color()
        b = Bar(ax, XData=_colvec(xs), YData=_colvec(ys), BarWidth=width, FaceColor=_rgb_value(c),
                Horizontal=_m.Char("on" if horizontal else "off"), GroupIndex=float(k + 1), GroupCount=float(len(series)))
        b.style = style
        b.series = group
        _make(b, props)
        bars.append(b)
    if names is not None:
        a = "Y" if horizontal else "X"
        ax.set_prop(a + "Tick", _colvec(list(range(1, len(names) + 1))))
        ax.set_prop(a + "TickLabel", _m.Cell([_m.Char(t) for t in names], (len(names), 1)))
    return _harr(bars)


_FUNCS["bar"] = lambda nargout, args: _bar(args, False)
_FUNCS["barh"] = lambda nargout, args: _bar(args, True)


def _nice(x, round_to_nearest):
    """Heckbert's "nice number" (Graphics Gems, 1990) for x > 0: 1, 2, 5 or
    10 times x's power of 10, the nearest (thresholds 1.5, 3, 7), or the
    smallest at least x"""
    e = math.floor(math.log10(x))
    f = x / 10.0 ** e
    if round_to_nearest:
        nf = 1.0 if f < 1.5 else 2.0 if f < 3.0 else 5.0 if f < 7.0 else 10.0
    else:
        nf = 1.0 if f <= 1.0 else 2.0 if f <= 2.0 else 5.0 if f <= 5.0 else 10.0
    return nf * 10.0 ** e


def _hist_edges(data, nbins=None, method="auto", limits=None, width=None, name="histcounts"):
    """histogram's, histcounts' and discretize's bin edges, where they are fully
    determined: BinLimits with NumBins (equal bins between the limits), or BinLimits
    with a BinWidth that divides them. MATLAB documents what its automatic bins do
    (uniform widths covering the data, "nice" edges) but not how it chooses them, and
    different edges give different counts: automatic edges are refused"""
    if limits is not None:
        a, b = limits
        if width is not None and nbins is None and width > 0 and (b - a) / width > 65536.5:
            # (the page: at most 65,536 bins, wider ones past that; how wide it doesn't say)
            raise _m._err("%s: more than 65,536 bins are not supported; pass a larger 'BinWidth'." % name)
        if nbins is not None:
            # (equal bins: each edge is a + (b - a)*i/n correctly rounded, computed exactly on the limits' integer
            # ratios, so an edge that is exactly representable is exact and no intermediate overflows near realmax;
            # the scaled forms, b/2 - a/2 doubled back, rounded twice and moved 0 off q*[-117 26]'s 10th edge,
            # Codex train review on #12256. Python's int / int is correctly rounded, and the edge lies between the
            # finite limits, so it is finite)
            if nbins < 1 or not (math.isfinite(a) and math.isfinite(b)):
                return [a + (b - a) * i / nbins for i in range(nbins)] + [b]
            pa, qa = float(a).as_integer_ratio()
            pb, qb = float(b).as_integer_ratio()
            d = max(qa, qb)
            ia, ib = pa * (d // qa), pb * (d // qb)
            den = d * nbins
            return [a] + [(ia * nbins + (ib - ia) * i) / den for i in range(1, nbins)] + [b]
        if width is not None and width > 0:
            k = (b - a) / width
            if abs(k - round(k)) < 1e-9 * max(1.0, abs(k)) and round(k) >= 1:
                n = int(round(k))
                return [a + width * i for i in range(n)] + [b]
    raise _m._err("%s: automatic bin edges are not supported; pass explicit edges, e.g. %s(X, linspace(min(X), max(X), n+1))" % (name, name))


_BIN_OPTIONS = ("binedges", "numbins", "binlimits", "binwidth", "binmethod", "normalization")


def _increasing(edges, name):
    """bin edges given: at least two, none smaller than the one before it"""
    if len(edges) < 2 or not all(a <= b for a, b in zip(edges, edges[1:])):
        raise _m._err("%s: the bin edges must be a vector of at least two increasing values." % name)
    return edges


def _given_edges(v, name):
    """bin edges given as a value: a real numeric vector"""
    if not _m._isnumlike(v) or _m._istext(v) or _m._arr(v).dtype.kind == "c" or not _m._isvec(v):
        raise _m._err("%s: the bin edges must be a vector of at least two increasing values." % name)
    return _increasing(_vec(v), name)


def _bin_width(v, name):
    """a bin width given: a positive finite number"""
    w = _f(v) if _m._isnumlike(v) and not _m._istext(v) and _m._numel(v) == 1 and _m._arr(v).dtype.kind != "c" else 0.0
    if not 0 < w < math.inf:
        raise _m._err("%s: the bin width must be a positive number." % name)
    return w


def _hist_data(v):
    """a histogram's data, a copy: real numbers"""
    if not (_m._isnumlike(v) and not _m._istext(v) and _m._arr(v).dtype.kind != "c"):
        raise _m._err("histogram: the data must be a real numeric or logical array.")
    return _m.cp(v)


def _normalization(v):
    """a Normalization given, checked; count if none is"""
    t = "count" if v is None else _m._text(v).lower() if _m._istext(v) else ""
    if t not in ("count", "probability", "percentage", "countdensity", "cumcount", "pdf", "cdf"):
        raise _m._err("Invalid 'Normalization' value%s." % (" '%s'" % _m._text(v) if t else ""))
    return t


def _normalized_counts(counts, edges, norm, total):
    """the bins' values from their counts, by the formulas of the Normalization table of histogram's and histcounts' pages;
    total is the number of elements of the input data, NaNs and those outside the bins among them"""
    total = float(total) or 1.0
    if norm in ("cumcount", "cdf"):
        counts = list(itertools.accumulate(counts))
    if norm in ("probability", "cdf"):
        return [c / total for c in counts]
    if norm == "percentage":
        return [100.0 * c / total for c in counts]
    if norm in ("pdf", "countdensity"):
        n = total if norm == "pdf" else 1.0
        # (n*w rounds once; past the largest double, step by step)
        return [c / (n * w) if math.isfinite(n * w) else c / n / w for c, w in zip(counts, (b - a for a, b in zip(edges, edges[1:])))]
    return counts


def _num_bins(v, name):
    """a number of bins given: a positive integer"""
    n = _f(v) if _m._isnumlike(v) and not _m._istext(v) and _m._numel(v) == 1 and _m._arr(v).dtype.kind != "c" else 0.0
    if not (math.isfinite(n) and n >= 1 and n == math.floor(n)):
        raise _m._err("%s: the number of bins must be a positive integer." % name)
    return int(n)


def _counts(data, edges):
    nb = len(edges) - 1
    c = [0.0] * nb
    for v in data:
        if v < edges[0] or v > edges[-1]:
            continue
        lo, hi = 0, nb
        while hi - lo > 1:
            mid = (lo + hi) // 2
            if v < edges[mid]:
                hi = mid
            else:
                lo = mid
        c[lo] += 1
    return c


@_fn("histogram")
def histogram_(nargout, args):
    ax, args = _axes_arg(args)
    if not args:
        raise _m._err("Not enough input arguments.")
    n = 2 if len(args) > 1 and not _m._istext(args[1]) else 1
    bins, props = list(args[:n]), {}
    # (the bin options in the order given: of two that exclude each other the last one counts)
    for i in range(n, len(args) - 1, 2):
        name = _m._text(args[i]) if _m._istext(args[i]) else ""
        if name.lower() in _BIN_OPTIONS:
            bins += args[i:i + 2]
        else:
            props.pop(name, None)
            props[name] = args[i + 1]
    if (len(args) - n) % 2 or "" in props:
        raise _m._err("Name-value arguments must come in pairs.")
    X, edges, opts = _hc_args(bins, "histogram")
    X = _hist_data(X)
    edges = _increasing(edges, "histogram")
    ax.newplot()
    h = Histogram(ax, FaceColor=_rgb_value(ax.next_color()))
    norm = _m.Char(_normalization(opts["normalization"])) if "normalization" in opts else h.props["Normalization"]
    method = "manual" if "binmethod" not in opts or "binlimits" in opts or "binedges" in opts else _m._text(opts["binmethod"]).lower()
    h.bin(X, edges, norm, _m.Char(method))
    _make(h, props)
    return h


@_fn("hist")
def hist_(nargout, args):
    """the old hist: 10 bins (or n) of equal width over the data's range, as
    documented, or bins around the centers given, their edges halfway between.
    A value on an inner edge goes to the bin above it, as histcounts documents
    its bins (Octave's hist puts it in the bin below); data all at one value
    spread over a range n wide around it: both Sagebrush's choices. The range is the finite values', -Inf counted in
    the first bin and Inf in the last, NaN in none; a matrix's columns are counted apart, one column of counts each"""
    y = args[0]
    d = _m._dims(y)
    if len(d) > 2:
        raise _m._err("hist: the data must be a vector or a matrix.")
    data = _vec(y)
    # (a matrix: a histogram of each column, over the same bins; 0-by-n too, but [] has the one of an empty vector)
    many = 1 not in d and d != (0, 0)
    cols = [data[k * d[0]:(k + 1) * d[0]] for k in range(d[1])] if many else [data]
    finite = [v for v in data if math.isfinite(v)]
    lo, hi = (min(finite), max(finite)) if finite else (0.0, 1.0)
    if len(args) > 1 and _m._numel(args[1]) > 1:
        centers = _vec(args[1])
        if len(_m._dims(args[1])) > 2 or min(_m._dims(args[1])) > 1:
            raise _m._err("hist: the bin centers must be a vector.")
        if not all(map(math.isfinite, centers)) or not all(a < b for a, b in zip(centers, centers[1:])):
            raise _m._err("hist: the bin centers must be finite and increasing.")
        edges = [-math.inf] + [(a + b) / 2 if math.isfinite(a + b) else a / 2 + b / 2 for a, b in zip(centers, centers[1:])] + [math.inf]
    else:
        n = int(_f(args[1])) if len(args) > 1 else 10
        if n < 1:
            raise _m._err("hist: the number of bins must be a positive integer.")
        if lo == hi:
            lo, hi = lo - n / 2, hi + n / 2
        # (a range past realmax is divided at a quarter of its size)
        s = 1.0 if math.isfinite(hi - lo) else 4.0
        w = (hi / s - lo / s) / n
        centers = [s * (lo / s + w * (k + 0.5)) for k in range(n)]
        edges = [-math.inf] + [s * (lo / s + w * k) for k in range(1, n)] + [math.inf]
    inner = np.array(edges[1:-1])
    counts = np.zeros((len(cols), len(centers)))
    for row, c in zip(counts, cols):
        c = np.array(c, dtype=np.float64)
        row[:] = np.bincount(np.searchsorted(inner, c[c == c], side="right"), minlength=len(centers))
    if nargout >= 1:
        N = _m._box(counts if many else counts.reshape((-1, 1)))
        return N if nargout == 1 else [N, _m._box(np.array(centers).reshape((-1, 1)))]
    ax = gca()
    ax.newplot()
    for row in counts:
        Bar(ax, XData=_colvec(centers), YData=_colvec(row.tolist()), BarWidth=1.0, FaceColor=_rgb_value(ax.next_color()))


@_fn("stairs")
def stairs_(nargout, args):
    if nargout >= 2:
        # ([xb, yb] = stairs(...): the steps' corners, for plot(xb, yb); nothing is drawn)
        if args and isinstance(args[0], Axes):
            args = args[1:]
        if not args or len(args) > 2 or any(_m._istext(a) for a in args):
            raise _m._err("stairs: with two outputs the inputs are Y, or X and Y.")
        cols = _columns(args[0] if len(args) == 2 else None, args[-1])
        X = [[x[(i + 1) // 2] for i in range(2 * len(x) - 1)] for x, _ in cols]
        Y = [[y[i // 2] for i in range(2 * len(y) - 1)] for _, y in cols]
        return [_m._box(np.array(X, dtype=float)), _m._box(np.array(Y, dtype=float))]
    ax, args = _axes_arg(args)
    return _harr(_line_args(ax, args, Stair))


@_fn("stem")
def stem_(nargout, args):
    ax, args = _axes_arg(args)
    rest = [a for a in args if not (_m._istext(a) and _m._text(a) == "filled")]
    lines = _line_args(ax, rest, Stem)
    for ln in lines:
        if _m._text(ln.props["Marker"]) == "none":
            ln.props["Marker"] = _m.Char("o")
        if len(rest) != len(args):
            ln.props["MarkerFaceColor"] = ln.props["Color"]
    return _harr(lines)


@_fn("stem3")
def stem3_(nargout, args):
    """stems from the x-y plane up to Z (at X, Y; or at Z's columns and rows)"""
    ax, args = _axes_arg(args)
    filled = any(_m._istext(a) and _m._text(a) == "filled" for a in args)
    args = [a for a in args if not (_m._istext(a) and _m._text(a) == "filled")]
    pos, props = _split_props(args, 1)
    spec = _m._text(pos.pop()) if pos and _m._istext(pos[-1]) else None
    if len(pos) >= 3:
        X, Y, Z = pos[0], pos[1], pos[2]
        xs, ys, zs = _vec(X), _vec(Y), _vec(Z)
    else:
        Z = pos[0]
        d = _m._dims(Z)
        zs = _vec(Z)
        if _m._isvec(Z):
            xs, ys = [float(k + 1) for k in range(len(zs))], [1.0] * len(zs)
        else:
            # (column-major: element k is at row k % m + 1, column k // m + 1)
            xs = [float(k // d[0] + 1) for k in range(len(zs))]
            ys = [float(k % d[0] + 1) for k in range(len(zs))]
    view3 = not ax.holding()
    ax.newplot()
    if view3:
        ax.props["View"] = np.array([[-37.5], [30.0]])
    color, ls, marker = _linespec(spec) if spec else (None, None, None)
    st = Stem(ax, XData=_colvec(xs), YData=_colvec(ys), ZData=_colvec(zs), Color=_rgb_value(color or ax.next_color()),
              LineStyle=_m.Char(ls or "-"), Marker=_m.Char(marker or "o"))
    if filled:
        st.props["MarkerFaceColor"] = st.props["Color"]
    _make(st, props)
    return st


@_fn("area")
def area_(nargout, args):
    ax, args = _axes_arg(args)
    lines = _line_args(ax, args, Area)
    for ln in lines:
        ln.props["FaceColor"] = ln.props["Color"]
    return _harr(lines)


@_fn("errorbar")
def errorbar_(nargout, args):
    """errorbar(y,err), (x,y,err), (x,y,neg,pos), (x,y,yneg,ypos,xneg,xpos), each with an
    orientation ('vertical', 'horizontal', 'both') and a LineSpec"""
    ax, args = _axes_arg(args)
    # (the numbers, then an orientation and a LineSpec in either order, then names and values)
    n = next((i for i, a in enumerate(args) if _m._istext(a)), len(args))
    pos, rest = args[:n], args[n:]
    spec, ornt = None, "vertical"
    while rest and _m._istext(rest[0]) and (_m._text(rest[0]).lower() in ("vertical", "horizontal", "both") or _islinespec(rest[0])):
        t = _m._text(rest.pop(0))
        if t.lower() in ("vertical", "horizontal", "both"):
            ornt = t.lower()
        else:
            spec = t
    if len(rest) % 2:
        raise _m._err("Name-value arguments must come in pairs.")
    props = {_m._text(rest[i]): rest[i + 1] for i in range(0, len(rest), 2)}
    xn = xp = None
    x = None
    if len(pos) == 2:
        y, yn = pos
        yp = yn
    elif len(pos) == 3:
        x, y, yn = pos
        yp = yn
    elif len(pos) == 4:
        x, y, yn, yp = pos
    elif len(pos) == 6:
        x, y, yn, yp, xn, xp = pos
        ornt = None
    else:
        raise _m._err("Not enough input arguments." if len(pos) < 2 else "errorbar: the data must be y, err or x, y with err, "
                      "with neg, pos, or with yneg, ypos, xneg, xpos.")
    if ornt == "horizontal":
        xn, xp, yn, yp = yn, yp, None, None
    elif ornt == "both":
        xn, xp = yn, yp
    # (an empty array omits that half of the bars)
    given = {"XData": x, "YData": y, "YNegativeDelta": yn, "YPositiveDelta": yp, "XNegativeDelta": xn, "XPositiveDelta": xp}
    given = {k: v for k, v in given.items() if v is not None and (k[1:] == "Data" or _m._numel(v))}
    ax.newplot()
    color, ls, marker = _linespec(spec) if spec else (None, None, None)
    out = []
    for cols in _sets3(list(given.values())):
        data = {k: _colvec(v) for k, v in zip(given, cols)}
        if x is None:
            data["XData"] = _colvec(list(range(1, len(cols[0]) + 1)))
        eb = ErrorBar(ax, Color=_rgb_value(color or ax.next_color()), LineStyle=_m.Char(ls or ("none" if marker else "-")),
                      Marker=_m.Char(marker or "none"), **data)
        _make(eb, props)
        out.append(eb)
    return _harr(out)


@_fn("patch")
def patch_(nargout, args):
    """patch(X, Y, C), patch(X, Y, Z, C), patch(S) (the structure's fields as property names and values, as an
    isosurface's are), patch('Faces', F, 'Vertices', V, ...): each column of X, Y and Z a face; C a color name or
    RGB triple (FaceColor), a value for each face ('flat') or each vertex ('interp'), or RGB rows of either"""
    ax, args = _axes_arg(list(args))
    if len(args) >= 1 and type(args[0]) is _m.Struct and _m._numel(args[0]) == 1:
        d = args[0].a[0]
        args = [v for f in args[0].fields for v in (_m.Char(f), d[f])] + list(args[1:])
    # (the numbers first, then a color if what follows them is odd in count, then names and values)
    k = next((i for i, a in enumerate(args) if _m._istext(a)), len(args))
    pos, rest = list(args[:k]), list(args[k:])
    if len(rest) % 2:
        pos.append(rest.pop(0))
    props = {_m._text(rest[i]): rest[i + 1] for i in range(0, len(rest), 2)}
    if len(pos) not in (0, 3, 4):
        raise _m._err("Not enough input arguments." if len(pos) < 3 else "Too many input arguments.")
    p = Patch(ax)
    if pos:
        xyz = pos[:-1]
        if len({_m._dims(t) if not _m._isvec(t) else (_m._numel(t),) for t in xyz}) != 1:
            raise _m._err("Vectors must be the same length.")
        cols = [_m._mat(t).reshape(-1, 1) if _m._isvec(t) else _m._mat(t) for t in xyz]
        p.props["XData"], p.props["YData"] = _m._unmat(cols[0]), _m._unmat(cols[1])
        p.set_prop("ZData", _m._unmat(cols[2]) if len(cols) > 2 else np.zeros((0, 0)))
        _patch_color(p, pos[-1], cols[0].shape)
    _make(p, props)
    return p


def _patch_color(p, c, shape):
    """a patch's color argument: a color (its FaceColor), or color data, a value or RGB row for each face (a
    flat face) or each vertex (interpolated), as FaceVertexCData"""
    nv, nf = shape
    if _m._istext(c) or _m._numel(c) == 3 and len(_m._dims(c)) == 2 and nf != 3 and nv * nf != 3:
        p.props["FaceColor"] = _rgb_value(_color(c))
        return
    d = _m._dims(c)
    C = np.asarray(_m._farr(c), dtype=float).reshape(-1)
    if len(d) == 3 and d[2] == 3:
        rows = C.reshape(3, -1).T
    elif C.size in (nf, nv * nf):
        rows = C.reshape(-1, 1)
    else:
        raise _m._err("Color data must be a color, a value for each face or vertex, or RGB triples for each.")
    if rows.shape[0] not in (nf, nv * nf):
        raise _m._err("Color data must be a color, a value for each face or vertex, or RGB triples for each.")
    p.props["CData"] = _m.cp(c)
    p.props["FaceVertexCData"] = _m._unmat(rows)
    p.props["FaceColor"] = _m.Char("flat" if rows.shape[0] == nf else "interp")


@_fn("fill")
def fill_(nargout, args):
    ax, args = _axes_arg(args)
    pos, props = _split_props(args, 2)
    if len(pos) == 0 and props:
        p = Patch(ax)
        _make(p, props)
        return p
    x, y = pos[0], pos[1]
    c = pos[2] if len(pos) > 2 else None
    if c is not None and _m._istext(c):
        fc = _rgb_value(_color(c))
    elif c is not None and _m._numel(c) == 3:
        fc = _rgb_value(_color(c))
    else:
        fc = _rgb_value(ax.next_color())
    p = Patch(ax, XData=_colvec(_vec(x)), YData=_colvec(_vec(y)), FaceColor=fc)
    _make(p, props)
    return p


@_fn("pie")
def pie_(nargout, args):
    ax, args = _axes_arg(args)
    ax.newplot()
    vals = _vec(args[0])
    labels = None
    if len(args) > 1 and type(args[-1]) in (_m.Cell, _m.StrArr):
        labels = [_m._text(e) if type(e) is not str else e for e in args[-1].a]
    total = sum(vals)
    # (as documented: values summing to more than 1 are normalized; otherwise
    # they are the slices' areas, a partial pie if they sum to less than 1)
    frac = [v / total for v in vals] if total > 1 else vals
    a = math.pi / 2
    out = []
    for k, f in enumerate(frac):
        b = a - 2 * math.pi * f
        npts = max(2, int(60 * f) + 2)
        xs = [0.0] + [math.cos(a + (b - a) * j / npts) for j in range(npts + 1)]
        ys = [0.0] + [math.sin(a + (b - a) * j / npts) for j in range(npts + 1)]
        p = Patch(ax, XData=_colvec(xs), YData=_colvec(ys), FaceColor=_rgb_value(_cmap_row(ax, k, len(frac))), EdgeColor=_rgb_value((0, 0, 0)))
        mid = (a + b) / 2
        # (each label its percentage rounded half away from zero, at 1.2 times the
        # radius: as Octave's are)
        lab = labels[k] if labels else "%d%%" % math.floor(100 * f + 0.5)
        t = Text(ax, String=_m.Char(lab), Position=np.array([[1.2 * math.cos(mid)], [1.2 * math.sin(mid)], [0.0]]),
                 HorizontalAlignment=_m.Char("center"))
        out += [p, t]
        a = b
    ax.props["DataAspectRatioMode"] = _m.Char("manual")
    ax.props["Visible"] = _m.Char("off")
    return _m.HandleArr(out, (1, len(out))) if out else np.zeros((0, 0))


def _cmap_row(ax, k, n):
    M = _m._mat(ax.get_prop("Colormap"))
    i = int(round(k * (M.shape[0] - 1) / max(1, n - 1))) if n > 1 else 0
    return tuple(float(v) for v in M[i])


def _image(args, scaled):
    ax, args = _axes_arg(args)
    pos, props = _split_props(args, 1)
    if len(pos) >= 3:
        x, y, C = pos[0], pos[1], pos[2]
    else:
        C = pos[0]
        d = _m._dims(C)
        x = np.array([[1.0], [float(d[1])]])
        y = np.array([[1.0], [float(d[0])]])
    ax.newplot()
    im = Image(ax, CData=_m.cp(C), XData=_m.cp(x), YData=_m.cp(y), CDataMapping=_m.Char("scaled" if scaled else "direct"))
    if len(pos) == 2 and scaled:
        lim = _vec(pos[1])
        ax.props["CLim"] = np.array([[lim[0]], [lim[1]]])
        ax.props["CLimMode"] = _m.Char("manual")
    _make(im, props)
    # (images: row 1 at the top, and the axes as tight as the image)
    ax.props["YDir"] = _m.Char("reverse")
    return im


_FUNCS["imagesc"] = lambda nargout, args: _image(args, True)
_FUNCS["image"] = lambda nargout, args: _image(args, False)


@_fn("imshow")
def imshow_(nargout, args):
    im = _image(args[:1], _m.class_(args[0]) not in ("uint8",) and len(_m._dims(args[0])) != 3)
    ax = im.parent
    ax.props["DataAspectRatioMode"] = _m.Char("manual")
    ax.props["Visible"] = _m.Char("off")
    if not getattr(ax.figure(), "colormap", None) is not None:
        ax.figure().colormap = colormap_values("gray", 256)
    if len(args) > 1 and _m._numel(args[1]) == 2:
        lim = _vec(args[1])
        ax.props["CLim"] = np.array([[lim[0]], [lim[1]]])
        ax.props["CLimMode"] = _m.Char("manual")
    return im


def _contour(args, filled, nargout=1):
    ax, args = _axes_arg(args)
    pos, props = _split_props(args, 1)
    if len(pos) >= 3:
        X, Y, Z = pos[0], pos[1], pos[2]
        levels = pos[3] if len(pos) > 3 else None
    else:
        Z = pos[0]
        d = _m._dims(Z)
        X = _colvec(list(range(1, d[1] + 1)))
        Y = _colvec(list(range(1, d[0] + 1)))
        levels = pos[1] if len(pos) > 1 else None
    ax.newplot()
    L = _levels(Z, levels, filled)
    c = Contour(ax, XData=_m.cp(X), YData=_m.cp(Y), ZData=_m.cp(Z), LevelList=_colvec(L), Fill=_m.Char("on" if filled else "off"))
    if filled:
        c.props["LineColor"] = _rgb_value((0, 0, 0))
    _make(c, props)
    # (C = contour(...): the contour matrix; the object is the second output)
    return [c.get_prop("ContourMatrix"), c] if nargout >= 2 else c.get_prop("ContourMatrix") if nargout == 1 else c


_FUNCS["contour"] = lambda nargout, args: _contour(args, False, nargout)
_FUNCS["contourf"] = lambda nargout, args: _contour(args, True, nargout)


def _grid_xy(X, Y, m, n):
    """the grid's x and y coordinates as m-by-n lists (X, Y vectors or matrices)"""
    if _m._numel(X) == m * n and not (_m._isvec(X) and m > 1 and n > 1):
        GX = _m._mat(X).tolist()
    else:
        xs = _vec(X)
        GX = [list(xs) for _ in range(m)]
    if _m._numel(Y) == m * n and not (_m._isvec(Y) and m > 1 and n > 1):
        GY = _m._mat(Y).tolist()
    else:
        ys = _vec(Y)
        GY = [[ys[i]] * n for i in range(m)]
    return GX, GY


def contour_lines(X, Y, Z, levels, admit=None, rising=False):
    """[(level, xs, ys)]: marching squares on the grid, each line traced end to end
    (a closed line repeats its first point at the end, as MATLAB's contour matrix does); admit, when given, is
    called before each level's work with the number of points found so far; rising (contourc's order): a closed line
    starts on the first grid edge along Y, columns first, on which Z rises through the level as the row grows
    (seen in MATLAB's output for a pit; around a peak not confirmed)"""
    Zm = _m._mat(Z)
    if Zm.dtype.kind == "c":
        Zm = Zm.real
    m, n = Zm.shape
    if m < 2 or n < 2:
        return []
    z = Zm.tolist()
    GX, GY = _grid_xy(X, Y, m, n)
    out = []
    for L in levels:
        if admit is not None:
            admit(sum(len(xs) for _, xs, _ in out))

        def point(e):
            kind, i, j = e
            i2, j2 = (i, j + 1) if kind == "h" else (i + 1, j)
            z1, z2 = z[i][j], z[i2][j2]
            t = (L - z1) / (z2 - z1)
            return (GX[i][j] + t * (GX[i2][j2] - GX[i][j]), GY[i][j] + t * (GY[i2][j2] - GY[i][j]))
        nbr = {}

        def link(a, b):
            nbr.setdefault(a, []).append(b)
            nbr.setdefault(b, []).append(a)
        for i in range(m - 1):
            r0, r1 = z[i], z[i + 1]
            for j in range(n - 1):
                a, b, c, d = r0[j], r0[j + 1], r1[j + 1], r1[j]
                if a != a or b != b or c != c or d != d:
                    continue
                sa, sb, sc, sd = a > L, b > L, c > L, d > L
                if sa == sb == sc == sd:
                    continue
                top, right, bottom, left = ("h", i, j), ("v", i, j + 1), ("h", i + 1, j), ("v", i, j)
                cross = [e for e, s1, s2 in ((top, sa, sb), (right, sb, sc), (bottom, sd, sc), (left, sa, sd)) if s1 != s2]
                if len(cross) == 2:
                    link(cross[0], cross[1])
                else:
                    # (a saddle: the corners above the level join through the centre when it is above too)
                    if ((a + b + c + d) / 4 > L) == sa:
                        link(top, right)
                        link(bottom, left)
                    else:
                        link(top, left)
                        link(right, bottom)
        seen = set()
        def trace(start):
            path = [start]
            seen.add(start)
            prev, cur = None, start
            while True:
                nxt = [e for e in nbr[cur] if e != prev and (e not in seen or (e == start and len(path) > 2))]
                if not nxt:
                    return path
                prev, cur = cur, nxt[0]
                path.append(cur)
                if cur == start:
                    return path
                seen.add(cur)
        lines = []
        for e in sorted(nbr):
            if e not in seen and len(nbr[e]) == 1:
                lines.append(trace(e))
        rest = sorted(nbr)
        if rising:
            # (a closed line crosses the grid's columns both ways, so it has such an edge)
            rest = sorted((e for e in rest if e[0] == "v" and z[e[1]][e[2]] <= L < z[e[1] + 1][e[2]]), key=lambda e: (e[2], e[1]))
        for e in rest:
            if e not in seen:
                lines.append(trace(e))
        for p in lines:
            pts, es = [], []
            for e in p:
                q = point(e)
                # (a grid point exactly at the level is on two edges: one point)
                if not pts or q != pts[-1]:
                    pts.append(q)
                    es.append(e)
            if len(pts) < 2:
                continue
            # (oriented with the higher values on the left, as Octave's are)
            for k in range(len(pts) - 1):
                (x0, y0), (x1, y1) = pts[k], pts[k + 1]
                if (x0, y0) == (x1, y1):
                    continue
                kind, i, j = es[k]
                i2, j2 = (i, j + 1) if kind == "h" else (i + 1, j)
                hi_i, hi_j = (i, j) if z[i][j] > L else (i2, j2)
                if (x1 - x0) * (GY[hi_i][hi_j] - y0) - (y1 - y0) * (GX[hi_i][hi_j] - x0) < 0:
                    pts.reverse()
                break
            out.append((L, [q[0] for q in pts], [q[1] for q in pts]))
    return out


def contour_matrix(lines):
    """MATLAB's contour matrix: for each line, a column [level; number of points], then its points"""
    cols = []
    for L, xs, ys in lines:
        cols.append((L, float(len(xs))))
        cols.extend(zip(xs, ys))
    a = np.zeros((len(cols), 2))
    for k, (u, v) in enumerate(cols):
        a[k, 0] = u
        a[k, 1] = v
    return a


@_fn("contourc")
def contourc_(nargout, args):
    if not args:
        raise _m._err("Not enough input arguments.", "MATLAB:narginchk:notEnoughInputs")
    if len(args) > 4:
        raise _m._err("Too many input arguments.", "MATLAB:narginchk:tooManyInputs")
    if len(args) >= 3:
        X, Y, Z = args[0], args[1], args[2]
        levels = args[3] if len(args) > 3 else None
    else:
        Z = args[0]
        d = _m._dims(Z)
        X = _colvec(list(range(1, d[1] + 1)))
        Y = _colvec(list(range(1, d[0] + 1)))
        levels = args[1] if len(args) > 1 else None
    if levels is None:
        L = _contourc_levels(Z)
    else:
        L = _levels(Z, levels)
    return contour_matrix(contour_lines(X, Y, Z, L, rising=True))


def _contourc_levels(Z):
    """contourc's automatic levels.  MATLAB 6's manual bounds their number by 20 and asks for multiples of 2 or 5.
    Taken here as the multiples, within the data's range, of the smallest step 1, 2 or 5 times a power of 10 that has
    at most 20 of them.  That agrees with what MATLAB's documentation shows today; that the smallest such step is
    always the one chosen is not confirmed"""
    from fractions import Fraction
    zs = [v for v in _vec(Z) if v - v == 0]
    if not zs or min(zs) == max(zs):
        return []
    lo, hi = min(zs), max(zs)
    a, b = Fraction(lo), Fraction(hi)
    e = math.floor(math.log10(hi / 20 - lo / 20) if hi / 20 > lo / 20 else -324) - 1
    while True:
        for d in (1, 2, 5):
            step = d * Fraction(10) ** e
            k0, k1 = math.ceil(a / step), math.floor(b / step)
            # (an end that is the double nearest a multiple, as 0.3 is, counts as that multiple)
            k0 -= float((k0 - 1) * step) >= lo
            k1 += float((k1 + 1) * step) <= hi
            if k1 - k0 < 20:
                return [float(k * step) for k in range(k0, k1 + 1)]
        e += 1


def _levels(Z, levels, filled=False):
    """contour's levels: given; n of them, evenly spaced inside the data's
    range; or chosen automatically, which MATLAB documents without its rule.
    Sagebrush's rule: a round step, 1, 2 or 5 times a power of 10 (rounded at
    the geometric means sqrt 2, sqrt 10, sqrt 50), near a seventh of the
    data's span, and the levels its multiples within the data's range; a
    filled contour also has the data's minimum, so that its lowest band is
    filled.  It gives the published fcontour example's LevelList, 0.2:0.2:1.4"""
    zs = [v for v in _vec(Z) if v == v]
    if not zs:
        return []
    if levels is not None and _m._numel(levels) > 1:
        return sorted(set(_vec(levels)))
    lo, hi = min(zs), max(zs)
    if hi <= lo:
        return [lo]
    if levels is not None:
        n = int(_f(levels))
        return [lo + (hi - lo) * (k + 1) / (n + 1) for k in range(n)]
    raw = (hi - lo) / 7
    e = 10.0 ** math.floor(math.log10(raw))
    x = raw / e
    step = (1 if x < math.sqrt(2) else 2 if x < math.sqrt(10) else 5 if x < math.sqrt(50) else 10) * e
    k = math.floor(lo / step)
    while k * step < lo:
        k += 1
    out = []
    while k * step <= hi:
        out.append(k * step + 0.0)
        k += 1
    if filled and (not out or out[0] > lo):
        out.insert(0, lo)
    return out


@_fn("clabel")
def clabel_(nargout, args):
    """clabel(C, h), clabel(C, h, v): the contour's lines labelled, all or those at the levels v; clabel(C): a + and an
    upright label on each line of C in the current axes, returned as lines and texts"""
    args = list(args)
    ax = args.pop(0) if args and isinstance(args[0], Axes) else gca()
    if not args:
        raise _m._err("Not enough input arguments.")
    h = next((a for a in args if isinstance(a, Contour)), None)
    rest = [a for a in args[1:] if a is not h]
    levels = _vec(rest.pop(0)) if rest and not _m._istext(rest[0]) else None
    if rest and _m._istext(rest[0]) and _m._text(rest[0]).lower() == "manual":
        raise _m._err("clabel: 'manual' (choosing the places with the mouse) is not supported.")
    props = {_m._text(rest[i]): rest[i + 1] for i in range(0, len(rest) - 1, 2)}
    if h is not None:
        h.check_valid()
        h.props["ShowText"] = _m.Char("on")
        h.props["TextList"] = _colvec(levels) if levels is not None else np.zeros((0, 0))
        h.touch()
        return _harr([]) if nargout else None
    C = _m._mat(args[0])
    if C.ndim != 2 or C.shape[0] != 2:
        raise _m._err("clabel: C must be a contour matrix (2 rows).")
    out = []
    k = 0
    while k < C.shape[1]:
        v, n = float(C[0, k]), int(C[1, k])
        if n > 0 and (levels is None or any(abs(v - t) <= 1e-9 * max(1.0, abs(t)) for t in levels)):
            x, y = float(C[0, k + 1 + n // 2 if n > 1 else k + 1]), float(C[1, k + 1 + n // 2 if n > 1 else k + 1])
            out.append(Line(ax, XData=_colvec([x]), YData=_colvec([y]), LineStyle=_m.Char("none"), Marker=_m.Char("+"), Color=_rgb_value((0, 0, 0)), HandleVisibility=_m.Char("off")))
            t = Text(ax, String=_m.Char(_m._text(_m.num2str_(v))), Position=np.array([[x], [y], [0.0]]))
            _make(t, props)
            out.append(t)
        k += max(n, 0) + 1
    return _harr(out) if nargout else None


def _surface(args, mesh):
    ax, args = _axes_arg(args)
    pos, props = _split_props(args, 1)
    if not pos:
        # (surf and mesh need Z at least: MATLAB's error, not an internal one)
        raise _m._err("Not enough input arguments.", "MATLAB:narginchk:notEnoughInputs")
    if len(pos) >= 3:
        X, Y, Z = pos[0], pos[1], pos[2]
    else:
        Z = pos[0]
        d = _m._dims(Z)
        X = _colvec(list(range(1, d[1] + 1)))
        Y = _colvec(list(range(1, d[0] + 1)))
    view3 = not ax.holding()
    ax.newplot()
    s = Surface(ax, XData=_m.cp(X), YData=_m.cp(Y), ZData=_m.cp(Z), CData=_m.cp(pos[3] if len(pos) > 3 else pos[1] if len(pos) == 2 else Z),
                CDataMode=_m.Char("manual" if len(pos) > 3 or len(pos) == 2 else "auto"),
                FaceColor=_rgb_value((1, 1, 1)) if mesh else _m.Char("flat"))
    if mesh:
        s.props["EdgeColor"] = _m.Char("flat")
        s.props["FaceLighting"] = _m.Char("none")
    _make(s, props)
    if view3:
        ax.props["View"] = np.array([[-37.5], [30.0]])
    return s


@_fn("slice")
def slice_(nargout, args):
    """slice(X, Y, Z, V, xslice, yslice, zslice[, method]), slice(V, xslice, yslice, zslice): a surface for
    each plane x = xslice(k), then y = yslice(k), then z = zslice(k), on the volume's grid lines and colored
    by V interpolated there; with matrices xslice, yslice and zslice of one size, the one surface they make"""
    import _matlab_numeric as _mn
    ax, args = _axes_arg(args)
    method = "linear"
    if args and _m._istext(args[-1]):
        method = _mn.interp_method(args.pop(), "slice")
    if len(args) not in (4, 7):
        raise _m._err("Not enough input arguments." if len(args) < 4 else "Too many input arguments.")
    if any(len(_m._dims(s)) > 2 for s in args[-3:]):
        # (slice(X, Y, Z, V) is slice(V, xslice, yslice, zslice) with 3-D planes: MATLAB's surface error)
        raise _m._err("Value must be a vector or 2D array of numeric type.", "MATLAB:hg:shaped_arrays:SurfaceXYDataSize")
    x, y, z, V, (xs, ys, zs) = _mn.volume_args(args, "slice")
    pieces = []
    if all(_m._numel(s) > 1 and not _m._isvec(s) for s in (xs, ys, zs)) and len({_m._dims(s) for s in (xs, ys, zs)}) == 1:
        XI, YI, ZI = (np.array(_m._mat(s)) for s in (xs, ys, zs))
        pieces.append((XI, YI, ZI))
    else:
        for k in _m._farr(xs).reshape(-1):
            Yp, Zp = np.meshgrid(y, z, indexing="ij")
            pieces.append((np.full(Yp.shape, float(k)), Yp, Zp))
        for k in _m._farr(ys).reshape(-1):
            Xp, Zp = np.meshgrid(x, z, indexing="ij")
            pieces.append((Xp, np.full(Xp.shape, float(k)), Zp))
        for k in _m._farr(zs).reshape(-1):
            Yp, Xp = np.meshgrid(y, x, indexing="ij")
            pieces.append((Xp, Yp, np.full(Xp.shape, float(k))))
    view3 = not ax.holding()
    ax.newplot()
    objs = []
    for XP, YP, ZP in pieces:
        C = _mn.interp_volume(x, y, z, V, XP.reshape(-1), YP.reshape(-1), ZP.reshape(-1), method).reshape(XP.shape)
        objs.append(PrimitiveSurface(ax, XData=_m._unmat(XP), YData=_m._unmat(YP), ZData=_m._unmat(ZP), CData=_m._unmat(C),
                            FaceColor=_m.Char("flat")))
    if view3:
        ax.props["View"] = np.array([[-37.5], [30.0]])
    return _harr(objs)


def _iso_split(args):
    """(volume arguments, the rest) of isosurface's or isonormals' (X, Y, Z, V, ...) or (V, ...), V checked 3-D;
    nothing is copied"""
    if not args:
        raise _m._err("Not enough input arguments.")
    full = len(args) >= 4 and not _m._istext(args[3]) and len(_m._dims(args[3])) == 3
    if len(_m._dims(args[3] if full else args[0])) != 3:
        raise _m._err("V must be a 3-D array.")
    return (list(args[:4]), list(args[4:])) if full else (list(args[:1]), list(args[1:]))


def _copy_bytes(v):
    """the bytes of v's float copy in MATLAB's index order, and of the conversion before it when v isn't double"""
    n = _m._numel(v) * 8
    return n, (0 if type(v) is np.ndarray and v.dtype == np.float64 else n)


def _iso_volume(vol, fname):
    """(x, y, z, V) from the volume arguments _iso_split gave"""
    import _matlab_numeric as _mn
    x, y, z, V, _ = _mn.volume_args(vol + [0.0, 0.0, 0.0], fname)
    return x, y, z, V


def _iso_admit(vol, colors, per_point, what, extra=0):
    """admitted before any copy is made: V's copy (and colors'), and the grid's coordinate vectors, kept
    throughout, with the largest of the conversions (one at a time: V's, colors', a full grid array's) and
    per_point bytes of work for each of V's points, and extra bytes; returns the bytes kept.  A full grid array
    (volume_args' _grid_vec) is converted twice when it isn't double (_farr, then _nd's), copied, and compared
    with its own first line for the meshgrid check, a flag a point, all while the earlier vectors are kept"""
    held, peak = 0, 0
    for v in [vol[-1]] + ([colors] if colors is not None else []):
        c, conv = _copy_bytes(v)
        held += c
        peak = max(peak, c + conv)
    # (the three coordinate vectors, each copied once from its grid argument)
    held += 2 * 8 * sum(_m._dims(vol[-1])[:3])
    for G in vol[:-1]:
        if sum(1 for k in _m._dims(G) if k != 1) > 1:
            c, conv = _copy_bytes(G)
            # (the comparison's flags and its reduction's, a byte a point each)
            peak = max(peak, c + 2 * conv + 2 * _m._numel(G))
    # (and the interpreter's own small allocations meanwhile, measured at about 35 KB)
    _m._admit_bytes(held + max(peak, _m._numel(vol[-1]) * per_point) + extra + (64 << 10), what)
    return held


@_fn("isosurface")
def isosurface_(nargout, args):
    """isosurface(X, Y, Z, V, isovalue[, colors][, 'noshare'][, 'verbose']), isosurface(V, isovalue, ...): the
    surface where V is isovalue (lib/_matlab_numeric.isosurface_mesh), as a structure of faces and vertices (and
    facevertexcdata, colors there), as [f, v[, c]], or drawn as a patch"""
    import _matlab_numeric as _mn
    args = list(args)
    share = True
    while args and _m._istext(args[-1]):
        t = _m._text(args.pop()).lower()
        if t == "noshare":
            share = False
        elif t != "verbose":
            raise _m._err("Invalid option '%s': isosurface's options are 'noshare' and 'verbose'." % t)
    vol, rest = _iso_split(args)
    if not rest:
        raise _m._err("isosurface: give the isovalue. MATLAB chooses one when it is left out, by a rule it does not "
                      "document, so Sagebrush needs it.")
    if len(rest) > 2:
        raise _m._err("Too many input arguments.")
    iso = _m._real_scalar(rest[0], "isovalue")
    colors = rest[1] if len(rest) == 2 else None
    if colors is not None and tuple(_m._dims(colors)) != tuple(_m._dims(vol[-1])):
        raise _m._err("The colors array must be the same size as V.")
    held = _iso_admit(vol, colors, 0, "An isosurface's volume of %s points" % "x".join(str(k) for k in _m._dims(vol[-1])))
    x, y, z, V = _iso_volume(vol, "isosurface")
    C = _mn._nd(colors) if colors is not None else None
    F, P, cols = _mn.isosurface_mesh(x, y, z, V, iso, C, share, held)
    if not F.size:
        # (no surface: 0-by-0 faces and vertices, as MATLAB gives)
        F, P, cols = np.zeros((0, 0)), np.zeros((0, 0)), np.zeros((0, 0))
    if nargout == 0:
        ax = gca()
        view3 = not ax.holding()
        ax.newplot()
        p = Patch(ax, FaceColor=_m.Char("flat") if C is not None else _rgb_value(COLOR_ORDER[0]), EdgeColor=_m.Char("none"))
        p.mset("Faces", _m._unmat(F))
        p.mset("Vertices", _m._unmat(P))
        if C is not None:
            p.props["FaceVertexCData"] = _m._unmat(cols)
            p.props["FaceColor"] = _m.Char("interp")
        if view3:
            ax.props["View"] = np.array([[-37.5], [30.0]])
        return None
    # (the struct's fields as the page shows them, vertices first; [faces, verts, colors] = isosurface(...) as
    # its syntax lists them)
    outs = [_m._unmat(F), _m._unmat(P)] + ([_m._unmat(cols)] if C is not None else [])
    if nargout == 1:
        fv = {"vertices": outs[1], "faces": outs[0]}
        if C is not None:
            fv["facevertexcdata"] = outs[2]
        return _m._struct1(fv)
    return outs[:nargout]


@_fn("isonormals")
def isonormals_(nargout, args):
    """isonormals(X, Y, Z, V, vertices|p[, 'negate']), isonormals(V, ...): V's gradient (MATLAB's gradient: central
    differences inside, one-sided at the ends) at each vertex, linearly interpolated, made unit length; with a
    patch and no output, its VertexNormals"""
    import _matlab_numeric as _mn
    from _matlab_data import gradient_
    args = list(args)
    negate = False
    if args and _m._istext(args[-1]):
        if _m._text(args.pop()).lower() != "negate":
            raise _m._err("isonormals' option is 'negate'.")
        negate = True
    vol, rest = _iso_split(args)
    if len(rest) != 1:
        raise _m._err("Not enough input arguments." if not rest else "Too many input arguments.")
    target = rest[0]
    src = target.props["Vertices"] if isinstance(target, Patch) else target
    d = _m._dims(src)
    if _m._numel(src) and (len(d) != 2 or d[1] != 3):
        raise _m._err("The vertices must be an N-by-3 array.")
    if not _m._numel(src):
        # (no vertices: no normals, and nothing of the volume is made)
        N = np.zeros((0, 3))
    else:
        # (admitted first: V's copy, the copy gradient takes, its three gradients and their scratch, each one's copy
        # for the interpolation and the interpolation's own, about 80 bytes a point; and the vertices' work)
        _iso_admit(vol, None, 80, "isonormals of a volume of %s points" % "x".join(str(k) for k in _m._dims(vol[-1])),
                   d[0] * 3 * 8 * 8)
        x, y, z, V = _iso_volume(vol, "isonormals")
        Pv = _m._mat(src)
        G = gradient_(3, _mn._un_nd(V), _m._unmat(x.reshape(1, -1)), _m._unmat(y.reshape(-1, 1)), _m._unmat(z.reshape(-1, 1)))
        N = np.column_stack([_mn.interp_volume(x, y, z, _mn._nd(g), Pv[:, 0], Pv[:, 1], Pv[:, 2]) for g in G])
    with np.errstate(invalid="ignore", divide="ignore"):
        N = N / np.sqrt((N * N).sum(axis=1, keepdims=True))
    if negate:
        N = -N
    if nargout == 0 and isinstance(target, Patch):
        target.mset("VertexNormals", _m._unmat(N))
        return None
    return _m._unmat(N)


@_fn("isocaps")
def isocaps_(nargout, args):
    """isocaps(X, Y, Z, V, isovalue[, enclose][, whichplane]), isocaps(V, isovalue, ...): the faces that close
    isosurface's surface where it meets the volume's boundary (lib/_matlab_numeric.isocaps_mesh), enclosing the
    values above isovalue ('above', the default) or below it, on all six planes ('all') or one; as a structure of
    faces, vertices and facevertexcdata (V there), as [f, v, c], or drawn as a patch"""
    import _matlab_numeric as _mn
    args = list(args)
    below, planes = False, tuple(_mn._CAP_PLANES)
    while args and _m._istext(args[-1]):
        t = _m._text(args.pop()).lower()
        if t in ("above", "below"):
            below = t == "below"
        elif t == "all":
            planes = tuple(_mn._CAP_PLANES)
        elif t in _mn._CAP_PLANES:
            planes = (t,)
        else:
            raise _m._err("Invalid option '%s': isocaps' options are 'above', 'below', 'all', 'xmin', 'xmax', 'ymin', "
                          "'ymax', 'zmin' and 'zmax'." % t)
    vol, rest = _iso_split(args)
    if not rest:
        raise _m._err("isocaps: give the isovalue. MATLAB chooses one when it is left out, by a rule it does not "
                      "document, so Sagebrush needs it.")
    if len(rest) > 1:
        raise _m._err("Too many input arguments.")
    iso = _m._real_scalar(rest[0], "isovalue")
    held = _iso_admit(vol, None, 0, "isocaps of a volume of %s points" % "x".join(str(k) for k in _m._dims(vol[-1])))
    x, y, z, V = _iso_volume(vol, "isocaps")
    F, P, C = _mn.isocaps_mesh(x, y, z, V, iso, below, planes, held)
    if not F.size:
        F, P, C = np.zeros((0, 0)), np.zeros((0, 0)), np.zeros((0, 0))
    if nargout == 0:
        ax = gca()
        view3 = not ax.holding()
        ax.newplot()
        p = Patch(ax, FaceColor=_m.Char("interp"), EdgeColor=_m.Char("none"))
        p.mset("Faces", _m._unmat(F))
        p.mset("Vertices", _m._unmat(P))
        p.props["FaceVertexCData"] = _m._unmat(C)
        if view3:
            ax.props["View"] = np.array([[-37.5], [30.0]])
        return None
    out = [_m._unmat(F), _m._unmat(P), _m._unmat(C)]
    if nargout == 1:
        return _m._struct1({"faces": out[0], "vertices": out[1], "facevertexcdata": out[2]})
    return out[:nargout]


# (contourslice's memory, measured in CPython: a level kept, and each of a list given while it is read, deduplicated and
# sorted; each point of a plane, its grids, V there and the contouring's lists of them (measured at up to 100 bytes);
# each cell's work for one level, its crossings' links and traced lines (up to 1004); each point of a line found (up to
# 190), and of its patch (72), and each patch (3,800))
_CS_LEVEL_ITEM = 64
_CS_LEVEL_GIVEN = 160
_CS_PLANE_POINT = 200
_CS_CELL_LEVEL = 1200
_CS_LINE_POINT = 240
_CS_PATCH_POINT = 96
_CS_PATCH = 4800


def _cs_interp_bytes(shape, nq, method):
    """the most interp_volume's work takes for nq queries in a volume of this shape (measured: linear and nearest up
    to 172 bytes a query; cubic, the volume extended by a point at each end twice over, 2.07 times its doubles; a
    spline, each axis's weights for its grid and for the queries, up to 1.6 times 8 (m + n + p) a query).  'cubic'
    becomes a spline on a grid that isn't uniform, so it is charged as both"""
    m, n, p = shape
    b = nq * 240
    if method == "cubic":
        b += 24 * (m + 2) * (n + 2) * (p + 2)
    if method in ("cubic", "spline"):
        b += 200 * (m * m + n * n + p * p) + 16 * nq * (m + n + p)
    return b


def _contour_surface(ax, vol, S, method, L, held):
    """contourslice's lines on the surface of the matrices S = [Sx, Sy, Sz]: V interpolated at its grid points and
    contoured on its grid of rows and columns, where each point of a line is on an edge between two neighbors, and so
    in space on the segment between them"""
    import _matlab_numeric as _mn
    m, n = S[0].shape
    what = "contourslice's surface of %dx%d points" % (m, n)
    base = held + m * n * _CS_PLANE_POINT + _cs_interp_bytes(vol[3].shape, m * n, method) + (64 << 10)
    _m._admit_bytes(base, what)
    C = _mn.interp_volume(*vol, *(a.reshape(-1) for a in S), method).reshape(m, n)
    lines = contour_lines(_colvec(range(n)), _colvec(range(m)), _m._unmat(C), L,
                          lambda found: _m._admit_bytes(base + found * _CS_LINE_POINT + (m - 1) * (n - 1) * _CS_CELL_LEVEL, what))
    found = sum(len(us) + 1 for _, us, _ in lines)
    _m._admit_bytes(base + found * (_CS_LINE_POINT + _CS_PATCH_POINT) + len(lines) * _CS_PATCH, what)
    objs = []
    for level, us, vs in lines:
        u, v = np.array(us), np.array(vs)
        j, i = np.floor(u).astype(int), np.floor(v).astype(int)
        j2, i2 = np.minimum(j + 1, n - 1), np.minimum(i + 1, m - 1)
        # (at most one of the two fractions isn't 0)
        s, t = u - j, v - i
        xyz = [np.append(a[i, j] + s * (a[i, j2] - a[i, j]) + t * (a[i2, j] - a[i, j]), np.nan).reshape(-1, 1) for a in S]
        c = _m._unmat(np.full((u.size + 1, 1), float(level)))
        p = Patch(ax, FaceColor=_m.Char("none"), EdgeColor=_m.Char("flat"), CData=c, FaceVertexCData=_m.cp(c))
        p.props["XData"], p.props["YData"] = _m._unmat(xyz[0]), _m._unmat(xyz[1])
        p.set_prop("ZData", _m._unmat(xyz[2]))
        objs.append(p)
    return objs


@_fn("contourslice")
def contourslice_(nargout, args):
    """contourslice(X, Y, Z, V, Sx, Sy, Sz[, levels][, method]), contourslice(V, Sx, Sy, Sz, ...): contour lines on
    the planes x = Sx(k), then y = Sy(k), then z = Sz(k), of V interpolated there as slice does (linear by default),
    or on the one surface that matrices Sx, Sy and Sz of one size give;
    levels a count or the levels themselves ([v v] for the one level v), else chosen as contour chooses them from
    V's range, the same on every plane.  Each line is a patch, its corners down XData, YData and ZData and closed
    by a NaN, its edges colored by its level (CData), as MATLAB draws contour lines in 3-D.  Matrices Sx, Sy and Sz
    of one size are one surface instead of planes"""
    import _matlab_numeric as _mn
    ax, args = _axes_arg(list(args))
    method = "linear"
    if args and _m._istext(args[-1]):
        method = _mn.interp_method(args.pop(), "contourslice")
    full = len(args) >= 7 and len(_m._dims(args[3])) == 3
    nv = 4 if full else 1
    if len(args) < nv + 3:
        raise _m._err("Not enough input arguments.")
    if len(args) > nv + 4:
        raise _m._err("Too many input arguments.")
    vol, planes_args, levels = list(args[:nv]), list(args[nv:nv + 3]), (args[nv + 3] if len(args) > nv + 3 else None)
    if len(_m._dims(vol[-1])) != 3:
        raise _m._err("V must be a 3-D array.")
    surface = all(_m._numel(a) and not _m._isvec(a) and len(_m._dims(a)) == 2 for a in planes_args)
    if surface and len({_m._dims(a) for a in planes_args}) > 1:
        raise _m._err("contourslice: the matrices of a surface must have the same size.")
    if surface and any(_m._farr(a).dtype.kind == "c" for a in planes_args):
        raise _m._err("contourslice: the matrices of a surface must be real.")
    if not surface and any(_m._numel(a) and not _m._isvec(a) for a in planes_args):
        raise _m._err("contourslice: the planes' positions must be vectors, or all three matrices, which make one surface.")
    # (admitted before any copy: V's copy, and its finite values' mask and copy for its range; and the positions'
    # float copies, all of them counted as kept through the planes' loop)
    what = "contourslice of a volume of %s points" % "x".join(str(k) for k in _m._dims(vol[-1]))
    kept_positions = sum(_m._numel(a) * (16 if getattr(a, "dtype", None) is not None and a.dtype.kind == "c" else 8)
                         for a in planes_args)
    held = _iso_admit(vol, None, 12, what, kept_positions) + kept_positions
    x, y, z, V = _iso_volume(vol, "contourslice")
    finite = V[np.isfinite(V)]
    span = [float(finite.min()), float(finite.max())] if finite.size else []
    del finite
    # (the levels, admitted before they are made: a list given is read, deduplicated and sorted, a count made)
    count, given = 0, levels is not None and _m._numel(levels) > 1
    if given:
        count = _m._numel(levels)
    elif levels is not None and _m._numel(levels) and math.isfinite(_f(levels)) and _f(levels) > 0:
        count = int(_f(levels))
    _m._admit_bytes(held + count * (_CS_LEVEL_GIVEN if given else _CS_LEVEL_ITEM) + (128 << 10), "contourslice's %d levels" % count)
    L = _levels(_colvec(span) if span else np.zeros((0, 1)), levels)
    held += len(L) * _CS_LEVEL_ITEM
    view3 = not ax.holding()
    ax.newplot()
    objs = []
    # (what the lines made so far keep: their patches)
    kept = 0
    if surface:
        objs = _contour_surface(ax, (x, y, z, V), [_m._mat(a).astype(float) for a in planes_args], method, L, held)
        planes_args = []
    for axis, ks in enumerate(_m._farr(a).reshape(-1) for a in planes_args):
        a, b = [(y, z), (x, z), (x, y)][axis]
        npts, cells = a.size * b.size, max(a.size - 1, 0) * max(b.size - 1, 0)
        for k in ks:
            k = float(k)
            # (one plane at a time, admitted before it is made: its grids, V interpolated there and the contouring's
            # copies of them; then before each level the level's work and its lines, with the lines found so far)
            base = held + kept + npts * _CS_PLANE_POINT + _cs_interp_bytes(V.shape, npts, method) + (64 << 10)
            plane = "contourslice's plane of %dx%d points" % (a.size, b.size)
            _m._admit_bytes(base, plane)
            A, B = np.meshgrid(a, b, indexing="ij")
            K = np.full(A.shape, k)
            XP, YP, ZP = [(K, A, B), (A, K, B), (A, B, K)][axis]
            C = _mn.interp_volume(x, y, z, V, XP.reshape(-1), YP.reshape(-1), ZP.reshape(-1), method).reshape(A.shape)
            del XP, YP, ZP, K
            lines = contour_lines(_m._unmat(A), _m._unmat(B), _m._unmat(C), L,
                                  lambda found: _m._admit_bytes(base + found * _CS_LINE_POINT + cells * _CS_CELL_LEVEL, plane))
            del A, B, C
            # (then the lines' patches, before they are made)
            found = sum(len(us) + 1 for _, us, _ in lines)
            _m._admit_bytes(base + found * (_CS_LINE_POINT + _CS_PATCH_POINT) + len(lines) * _CS_PATCH, plane)
            for level, us, vs in lines:
                u_ = np.array(list(us) + [np.nan])
                v_ = np.array(list(vs) + [np.nan])
                K = np.where(np.isnan(u_), np.nan, k)
                px, py, pz = [(K, u_, v_), (u_, K, v_), (u_, v_, K)][axis]
                c = np.full((u_.size, 1), float(level))
                p = Patch(ax, FaceColor=_m.Char("none"), EdgeColor=_m.Char("flat"), CData=_m._unmat(c),
                          FaceVertexCData=_m._unmat(c))
                p.props["XData"], p.props["YData"] = _m._unmat(px.reshape(-1, 1)), _m._unmat(py.reshape(-1, 1))
                p.set_prop("ZData", _m._unmat(pz.reshape(-1, 1)))
                objs.append(p)
            kept += found * _CS_PATCH_POINT + len(lines) * _CS_PATCH
            del lines
    if view3:
        ax.props["View"] = np.array([[-37.5], [30.0]])
    return _harr(objs) if nargout else None


def _view_dir_to_data(ax, d):
    """a direction in the view's frame (x right, y up, z toward the viewer) as a direction in data units"""
    proj = _Proj(ax)
    T = proj.T
    u = [sum(T[r][c] * d[r] for r in range(3)) for c in range(3)]
    return [u[i] / proj.size[i] * proj.spans[i] * proj.sign[i] for i in range(3)]


@_fn("camlight")
def camlight_(nargout, args):
    """camlight, camlight right|left|headlight, camlight(az, el)[, style]: a light placed from the camera,
    turned az degrees right and el up (right: 30 and 30; left: -30 and 30; headlight: at the camera)"""
    ax, args = _axes_arg(list(args))
    if args and isinstance(args[0], Light):
        lt, args = args[0], list(args[1:])
    else:
        lt = None
    style = "local"
    if args and _m._istext(args[-1]) and _m._text(args[-1]).lower() in ("local", "infinite"):
        style = _m._text(args.pop()).lower()
    az, el = 30.0, 30.0
    if args and _m._istext(args[0]):
        t = _m._text(args[0]).lower()
        if t not in ("right", "left", "headlight"):
            raise _m._err("camlight: unknown position '%s'." % t)
        az, el = {"right": (30.0, 30.0), "left": (-30.0, 30.0), "headlight": (0.0, 0.0)}[t]
    elif len(args) >= 2:
        az, el = _f(args[0]), _f(args[1])
    a, e = math.radians(az), math.radians(el)
    d = _view_dir_to_data(ax, [math.sin(a) * math.cos(e), math.sin(e), math.cos(a) * math.cos(e)])
    lim = [_vec(ax.get_prop(k + "Lim")) for k in "XYZ"]
    mid = [(l[0] + l[1]) / 2 for l in lim]
    pos = _colvec([mid[i] + 10 * d[i] for i in range(3)])
    if lt is None:
        lt = Light(ax)
    lt.props.update({"Position": pos, "Style": _m.Char(style)})
    lt.touch()
    return lt if nargout else None


@_fn("light")
def light_(nargout, args):
    ax, args = _axes_arg(list(args))
    lt = Light(ax)
    _make(lt, _split_props(args)[1])
    return lt


@_fn("lighting")
def lighting_(nargout, args):
    """lighting flat|gouraud|none: the faces' (and edges') lighting of the axes' surfaces and patches"""
    ax, args = _axes_arg(list(args))
    t = _m._text(args[0]).lower() if args else "flat"
    if t not in ("flat", "gouraud", "none"):
        raise _m._err("lighting: the method is flat, gouraud or none.")
    for c in _members(ax.children):
        if isinstance(c, (Surface, Patch)):
            c.props["FaceLighting"] = _m.Char(t)
            c.touch()


# (material's named reflectances: ambient, diffuse, specular strength and exponent)
_MATERIALS = {"shiny": (0.3, 0.6, 0.9, 20.0), "dull": (0.3, 0.8, 0.0, 10.0), "metal": (0.3, 0.3, 1.0, 25.0),
              "default": (0.3, 0.6, 0.9, 10.0)}


@_fn("material")
def material_(nargout, args):
    ax, args = _axes_arg(list(args))
    if not args:
        return None
    if _m._istext(args[0]):
        t = _m._text(args[0]).lower()
        if t not in _MATERIALS:
            raise _m._err("material: the name is shiny, dull, metal or default.")
        ka, kd, ks, n = _MATERIALS[t]
    else:
        v = _vec(args[0])
        ka, kd, ks, n = (v + [None] * 4)[:4]
    for c in _members(ax.children):
        if isinstance(c, (Surface, Patch)):
            for k, val in zip(("AmbientStrength", "DiffuseStrength", "SpecularStrength", "SpecularExponent"), (ka, kd, ks, n)):
                if val is not None:
                    c.props[k] = float(val)
            c.touch()


@_fn("pcolor")
def pcolor_(nargout, args):
    """a flat surface seen from above: each face the color of its first corner's C"""
    ax, args = _axes_arg(args)
    if len(args) >= 3:
        X, Y, C = args[0], args[1], args[2]
    else:
        C = args[0]
        d = _m._dims(C)
        X = _colvec(list(range(1, d[1] + 1)))
        Y = _colvec(list(range(1, d[0] + 1)))
    ax.newplot()
    d = _m._dims(C)
    s = Surface(ax, XData=_m.cp(X), YData=_m.cp(Y), ZData=np.zeros((d[1], d[0])), CData=_m.cp(C), FaceColor=_m.Char("flat"))
    return s


@_fn("shading")
def shading_(nargout, args):
    ax, args = _axes_arg(args)
    t = _m._text(args[0]).lower() if args else "faceted"
    for c in _members(ax.children):
        if isinstance(c, (Surface, Patch)):
            if t == "flat":
                c.props["FaceColor"], c.props["EdgeColor"] = _m.Char("flat"), _m.Char("none")
            elif t == "interp":
                c.props["FaceColor"], c.props["EdgeColor"] = _m.Char("interp"), _m.Char("none")
            else:
                c.props["FaceColor"], c.props["EdgeColor"] = _m.Char("flat"), _rgb_value((0, 0, 0))
    ax.touch()


_FUNCS["surf"] = lambda nargout, args: _surface(args, False)
_FUNCS["mesh"] = lambda nargout, args: _surface(args, True)


@_fn("colorbar")
def colorbar_(nargout, args):
    if args and isinstance(args[0], Colorbar) and len(args) == 2 and _m._text(args[1]).lower() in ("off", "delete"):
        args[0].check_valid()
        args[0].delete()
        return None
    ax, args = _axes_arg(args)
    word = _m._text(args[0]).lower() if args and _m._istext(args[0]) else ""
    if word in ("off", "delete"):
        if ax.colorbar is not None:
            ax.colorbar.delete()
        return None
    cb = Colorbar(None)
    cb.parent = ax  # (its axes; not shown until ax.colorbar is it)
    if word in _BAR_PLACES:
        cb.props["Location"] = _m.Char(word)
        args = args[1:]
    if len(args) % 2:
        raise _m._err("colorbar: properties are given as pairs of a name and a value.")
    _make(cb, {_m._text(args[i]): args[i + 1] for i in range(0, len(args), 2)})
    if ax.colorbar is not None:
        ax.colorbar.delete()
    ax.colorbar = cb
    ax.touch()
    return cb


_BAR_PLACES = tuple(a + b for a in ("north", "south", "east", "west") for b in ("", "outside"))


def _colormap_fn(name):
    def g(nargout, args):
        m = int(_f(args[0])) if args else _map_length()
        return colormap_values(name, m)
    return g


for _k in ("parula", "jet", "hot", "gray", "cool", "spring", "summer", "autumn", "winter", "bone", "copper", "pink", "hsv", "turbo", "lines"):
    _FUNCS[_k] = _colormap_fn(_k)


@_fn("colormap")
def colormap_(nargout, args):
    target = None
    if args and isinstance(args[0], (Axes, Figure)):
        target = args[0]
        args = args[1:]
    f = target if isinstance(target, Figure) else target.figure() if target is not None else gcf()
    if not args:
        ax = target if isinstance(target, Axes) else _current_axes(f)
        return ax.get_prop("Colormap") if ax is not None else getattr(f, "colormap", None) if getattr(f, "colormap", None) is not None else colormap_values("parula", 256)
    v = args[0]
    if _m._istext(v):
        # (a named map is as long as the current one, and 'default' is parula as a new figure has it)
        name = _m._text(v)
        if name == "default":
            vals = colormap_values("parula", 256)
        else:
            cur = target if isinstance(target, Axes) else None
            M = cur.get_prop("Colormap") if cur is not None else getattr(f, "colormap", None)
            vals = colormap_values(name, _m._mat(M).shape[0] if M is not None else 256)
    else:
        vals = _m.cp(v)
    if isinstance(target, Axes):
        target.props["Colormap"] = vals
    else:
        f.colormap = vals
        for ax in f.axes():
            ax.props["Colormap"] = None
    f.dirty = True
    return vals if nargout else None


@_fn("caxis", "clim")
def clim_(nargout, args):
    ax, args = _axes_arg(args)
    if not args:
        return ax.get_prop("CLim")
    if _m._istext(args[0]):
        ax.props["CLimMode"] = _m.Char(_m._text(args[0]))
    else:
        ax.mset("CLim", args[0])


def _label(prop):
    def g(nargout, args):
        if args and isinstance(args[0], (Legend, TiledLayout)) and (prop == "Title" or isinstance(args[0], TiledLayout)):
            ax, args = args[0], list(args[1:])
            ax.check_valid()
        else:
            ax, args = _axes_arg(args)
        target = ax.get_prop(prop)
        subtitle = ax.subtitle if not isinstance(ax, Legend) else Text(None)
        sub = None
        if prop == "Title" and len(args) >= 2 and len(args) % 2 == 0:
            # (title(titletext, subtitletext, Name, Value, ...): the even count
            # leaves the subtitle second)
            sub, args = args[1], [args[0]] + list(args[2:])
        pos, props = _split_props(args, 1)
        if len(pos) > 1:
            raise _m._err("Too many input arguments.")
        # (refused markup or interpreter: the title and subtitle as they were)
        saved = [(h, dict(h.props), h.font) for h in (target, subtitle)]
        try:
            t = _m.cp(pos[0]) if pos else _m.Char("")
            if not _m._istext(t) and _m._isnumlike(t) and _m._numel(t) == 1:
                # (a number: its text, 6 significant digits at most)
                t = _m.Char(_number_text(t))
            target.set_prop("String", t)
            _apply(target, props)
            if sub is not None:
                # (title(titletext, subtitletext, Name, Value): the properties are both lines')
                subtitle.set_prop("String", _m.cp(sub))
                _apply(subtitle, props)
                _tex_checked(subtitle, _text_value(subtitle.props["String"]))
            _tex_checked(target, _text_value(target.props["String"]))
        except BaseException:
            for h, p, font in saved:
                h.props.clear()
                h.props.update(p)
                h.font = font
            raise
        ax.touch()
        return [target, subtitle] if prop == "Title" and nargout >= 2 else target
    return g


for _k, _p in (("title", "Title"), ("xlabel", "XLabel"), ("ylabel", "YLabel"), ("zlabel", "ZLabel"), ("subtitle", "Subtitle")):
    _FUNCS[_k] = _label(_p)


@_fn("sgtitle")
def sgtitle_(nargout, args):
    args = list(args)
    f = args.pop(0) if args and isinstance(args[0], Figure) else gcf()
    f.check_valid()
    if not args:
        raise _m._err("Not enough input arguments.")
    t = Text(None, String=_m.cp(args[0]), FontWeight=_m.Char("normal"), HorizontalAlignment=_m.Char("center"))
    t.parent = f
    _make(t, {_m._text(args[i]): args[i + 1] for i in range(1, len(args) - 1, 2)})
    _tex_checked(t, _text_value(t.props["String"]))
    f.suptitle = t
    f.dirty = True
    return t


_LEGEND_WORDS = ("location", "orientation", "fontsize", "autoupdate", "box", "numcolumns", "textcolor", "interpreter")
# (names that are as likely labels: properties only when a value follows and no label came first)
_LEGEND_MORE = ("color", "edgecolor", "fontname", "fontweight", "fontangle", "linewidth", "position", "units", "string", "visible",
                "tag", "backgroundalpha", "direction", "iconcolumnwidth")


@_fn("legend")
def legend_(nargout, args):
    ax, args = _axes_arg(args)
    if args and isinstance(args[0], Legend):
        args[0].check_valid()
        ax, args = args[0].parent, args[1:]
    if len(args) == 1 and _m._istext(args[0]) and _m._text(args[0]).lower() in ("off", "hide", "toggle", "show", "boxoff", "boxon"):
        t = _m._text(args[0]).lower()
        lg = ax.legend
        if t == "off":
            if lg is not None:
                lg.delete()
        elif lg is None:
            if t in ("show", "toggle"):
                legend_(0, [ax])
        elif t in ("boxoff", "boxon"):
            lg.props["Box"] = _m.Char(t[3:])
        else:
            on = t == "show" or t == "toggle" and _m._text(lg.props["Visible"]) == "off"
            lg.props["Visible"] = _m.Char("on" if on else "off")
        ax.touch()
        return None
    names = []
    props = {}
    pos = list(args)
    chosen = None
    if pos and (isinstance(pos[0], GObj) or type(pos[0]) is _m.HandleArr):
        chosen = _m._handles(pos.pop(0))
        for c in chosen:
            c.check_valid()
    if pos and (type(pos[0]) in (_m.Cell, _m.StrArr) or type(pos[0]) is _m.Char and _m._dims(pos[0])[0] > 1):
        names = _label_list(pos.pop(0))
    else:
        while pos and _m._istext(pos[0]):
            w = _m._text(pos[0]).lower()
            if w in _LEGEND_WORDS or w in _LEGEND_MORE and not names and len(pos) % 2 == 0:
                break
            names += _label_list(pos.pop(0))
    for i in range(0, len(pos) - 1, 2):
        props[_m._text(pos[i])] = pos[i + 1]
    plotted = chosen if chosen is not None else _legend_objects(ax)
    # (the new names first, checked as the legend's interpreter says, before anything changes: a refused call leaves
    # the lines and the old legend as they were)
    new = {}
    for k, c in enumerate(plotted):
        if k < len(names):
            new[id(c)] = names[k]
        elif not names and not _m._text(c.props.get("DisplayName", _m.Char(""))):
            new[id(c)] = "data%d" % (k + 1)
    # (an object whose label is given empty is left out)
    # (unless the objects are given: a blank entry then)
    if chosen is not None:
        names = [t or " " for t in names]
        new = {i: t or " " for i, t in new.items()}
    shown = [c for k, c in enumerate(plotted) if not names or k < len(names) and names[k]]
    label = lambda c: new.get(id(c), _m._text(c.props.get("DisplayName", _m.Char(""))))
    # (an axes' legend is one object: called again, it keeps its properties)
    old = ax.legend
    lg = Legend(None)
    lg.parent = ax  # (its axes, for its properties; not shown until ax.legend is it)
    lg.inherit()
    if old is not None:
        lg.props.update(old.props)
        lg.font = old.font
        lg.props["Visible"] = _m.Char("on")
    texts = [v for k, v in props.items() if k.lower() == "string"]
    _apply(lg, {k: v for k, v in props.items() if k.lower() != "string"})
    for c in shown:
        _tex_checked(lg, label(c))
    for c in plotted:
        if new.get(id(c)):
            c.props["DisplayName"] = _m.Char(new[id(c)])
    if old is not None:
        old.props.update(lg.props)
        old.font = lg.font
        lg = old
    lg.items = shown
    lg.seen = set(id(c) for c in _legend_objects(ax)) | set(id(c) for c in shown)
    ax.legend = lg
    if texts:
        lg.mset("String", texts[-1])
    ax.touch()
    return lg


def _onoff(name):
    def g(nargout, args):
        ax, args = _axes_arg(args)
        props = (["XGrid", "YGrid", "ZGrid"] if name == "grid" else ["Box"])
        if not args:
            v = "off" if _m._text(ax.props[props[0]]) == "on" else "on"
        else:
            v = _m._text(args[0]).lower()
            if v == "minor":
                v = "on"
        for p in props:
            ax.props[p] = _m.Char(v)
        ax.touch()
    return g


_FUNCS["grid"] = _onoff("grid")
_FUNCS["box"] = _onoff("box")


def _axis_tight(ax):
    """axis tight: the x and y limits automatic, with the limit method 'tight' (MathWorks' XLimitMethod): the data's
    extent as it is when they are read or drawn (an image's to its pixels' outer edges), not a snapshot of it"""
    # (z too: MathWorks' axis tight and axis image set all three limit methods)
    for k in ("XLim", "YLim", "ZLim"):
        for b in [ax] + _linked(ax, k):
            b.props[k[0] + "LimitMethod"] = _m.Char("tight")
        ax.set_prop(k + "Mode", _m.Char("auto"))


@_fn("axis")
def axis_(nargout, args):
    if args and type(args[0]) is _m.HandleArr:
        for a in args[0].a:
            axis_(0, [a] + list(args[1:]))
        return None
    ax, args = _axes_arg(args)
    if not args:
        v = _vec(ax.get_prop("XLim")) + _vec(ax.get_prop("YLim")) + (_vec(ax.get_prop("ZLim")) if ax.is3d() else [])
        return _m._box(np.array(v).reshape((len(v), 1)))
    for a in args:
        if _m._istext(a):
            t = _m._text(a).lower()
            if t in ("equal", "image"):
                # (MathWorks: "the same length for the data units along each axis", DataAspectRatio [1 1 1])
                ax.props["DataAspectRatioMode"] = _m.Char("manual")
                ax.props["DataAspectRatio"] = np.array([[1.0], [1.0], [1.0]])
                if t == "equal":
                    # (MathWorks' axis page: equal fixes the plot box's shape as it is, image leaves it automatic; in
                    # 3-D equal also fits the limits to the data)
                    if _m._text(ax.props["PlotBoxAspectRatioMode"]) != "manual":
                        ax.props["PlotBoxAspectRatio"] = _colvec([1.0, 1.0, 1.0] if ax.is3d() else [1.0, 0.7899, 0.7899])
                    ax.props["PlotBoxAspectRatioMode"] = _m.Char("manual")
                    if ax.is3d():
                        _axis_tight(ax)
                if t == "image":
                    ax.props["PlotBoxAspectRatioMode"] = _m.Char("auto")
                    # (MathWorks: axis image also "fit[s] the axes box tightly around the data": axis tight's limits,
                    # the image's half pixel past its first and last centre included, and the plot box, not the
                    # limits, takes their shape, _equal.  The limits were left at their stored [0 1] before, the
                    # image drawn on the wrong x range, #15800)
                    _axis_tight(ax)
            elif t == "square":
                # (MathWorks: "axis lines with equal lengths", the data units free: a square plot box, not equal units)
                ax.props["PlotBoxAspectRatio"] = np.array([[1.0], [1.0], [1.0]])
                ax.props["PlotBoxAspectRatioMode"] = _m.Char("manual")
            elif t == "tight":
                _axis_tight(ax)
            elif t == "manual":
                # (MathWorks: axis manual freezes the limits at their current values (axis tight manual: the tight
                # ones), so data added later leaves them)
                for k in ("XLimMode", "YLimMode") + (("ZLimMode",) if ax.is3d() else ()):
                    ax.set_prop(k, _m.Char("manual"))
            elif t in ("normal", "fill"):
                # (the automatic shapes; the limits as they are)
                for p in ("DataAspectRatio", "PlotBoxAspectRatio", "CameraViewAngle"):
                    ax.props[p + "Mode"] = _m.Char("auto")
                ax.props.pop("CameraViewAngle", None)
            elif t in ("tickaligned", "padded") or t[:4] == "auto" and set(t[4:].strip()) <= set("xyz"):
                # (axis auto: all three axes' limits automatic and tick-aligned, z too after axis tight manual on a
                # 3-D plot; axis 'auto x': those named; the aspect ratios as they are)
                method = "padded" if t == "padded" else "tickaligned"
                for k in ("XLim", "YLim", "ZLim"):
                    if t[:4] == "auto" and t[4:].strip() and k[0].lower() not in t[4:]:
                        continue
                    for b in [ax] + _linked(ax, k):
                        b.props[k[0] + "LimitMethod"] = _m.Char(method)
                    ax.set_prop(k + "Mode", _m.Char("auto"))
            elif t == "vis3d":
                # (both ratios and the view angle stay as they are; ax.held: the ratios that were automatic, with
                # which a 2-D axes is drawn as before)
                if "CameraViewAngle" not in ax.props:
                    ax.props["CameraViewAngle"] = ax.camera_value("CameraViewAngle", False)
                    ax.angle_held = True
                now = [(p, _FUNCS[f](1, [ax])) for p, f in (("DataAspectRatio", "daspect"), ("PlotBoxAspectRatio", "pbaspect"))]
                ax.held = [v for p, v in now if not _ratio_set(ax, p)]
                for p, v in now:
                    ax.props[p] = v
                    ax.props[p + "Mode"] = _m.Char("manual")
                ax.props["CameraViewAngleMode"] = _m.Char("manual")
            elif t == "off":
                ax.props["Visible"] = _m.Char("off")
            elif t == "on":
                ax.props["Visible"] = _m.Char("on")
            elif t == "ij":
                ax.props["YDir"] = _m.Char("reverse")
            elif t == "xy":
                ax.props["YDir"] = _m.Char("normal")
            else:
                raise _m._err("axis: unknown option '%s'." % _m._text(a))
        else:
            v = _vec(a)
            if len(v) not in (4, 6, 8):
                raise _m._err("axis: the limits are a vector of 4, 6 or 8 elements.")
            ax.mset("XLim", _colvec(v[0:2]))
            ax.mset("YLim", _colvec(v[2:4]))
            if len(v) >= 6:
                ax.mset("ZLim", _colvec(v[4:6]))
            if len(v) == 8:
                ax.mset("CLim", _colvec(v[6:8]))
    ax.touch()


def _lim(prop):
    def g(nargout, args):
        ax, args = _axes_arg(args)
        if not args:
            return ax.get_prop(prop)
        if _m._istext(args[0]):
            ax.set_prop(prop + "Mode", _m.Char(_m._text(args[0])))
        else:
            ax.mset(prop, args[0])
        ax.touch()
    return g


for _k, _p in (("xlim", "XLim"), ("ylim", "YLim"), ("zlim", "ZLim")):
    _FUNCS[_k] = _lim(_p)


def _ticks(prop):
    def g(nargout, args):
        ax, args = _axes_arg(args)
        if not args:
            return ax.get_prop(prop)
        v = args[0]
        word = _m._text(v).lower() if _m._istext(v) and _m._dims(v)[0] <= 1 else ""
        if word == "mode":
            return ax.props[prop + "Mode"]
        if word in ("auto", "manual"):
            if word == "manual":
                ax.props[prop] = ax.get_prop(prop)
            ax.props[prop + "Mode"] = _m.Char(word)
            ax.touch()
            return None
        if prop.endswith("Label"):
            # (xticklabels: the ticks stay where they are from then on; those past the labels given have none)
            t = prop[:5]
            at = ax.get_prop(t)
            ax.props[t], ax.props[t + "Mode"] = at, _m.Char("manual")
        ax.mset(prop, v)
        return None
    return g


for _k, _p in (("xticks", "XTick"), ("yticks", "YTick"), ("zticks", "ZTick"), ("xticklabels", "XTickLabel"), ("yticklabels", "YTickLabel"),
               ("zticklabels", "ZTickLabel")):
    _FUNCS[_k] = _ticks(_p)


@_fn("text")
def text_(nargout, args):
    ax, args = _axes_arg(args)
    # (text(x,y,str) or text(x,y,z,str), then name-value pairs)
    si = 2 if len(args) > 2 and (_m._istext(args[2]) or type(args[2]) in (_m.Char, _m.Cell, _m.StrArr, _m.Str)) else 3
    if len(args) <= si:
        raise _m._err("Not enough input arguments.")
    _, props = _split_props(args[si + 1:])
    x, y, s = args[0], args[1], args[si]
    z = _f(args[2]) if si == 3 else 0.0
    xs, ys = _vec(x), _vec(y)
    if len(ys) == 1 and len(xs) > 1:
        ys = ys * len(xs)
    # (several texts: a cell or string array of them, or a char matrix's rows)
    each = None
    if type(s) in (_m.Cell, _m.StrArr) and len(s.a) == len(xs) > 1:
        each = [s.a[k] if type(s) is _m.Cell else _m.Str(s.a[k]) for k in range(len(xs))]
    elif type(s) is _m.Char and _m._dims(s)[0] == len(xs) > 1:
        each = [_m.Char(r) for r in s.rows()]
    out = []
    for k in range(len(xs)):
        t = Text(ax, String=_m.cp(each[k] if each else s), Position=np.array([[xs[k]], [ys[k]], [z]]))
        _make(t, props)
        try:
            _tex_checked(t, _text_value(t.props["String"]))
        except BaseException:
            # (a refused text is not left in the axes, nor those made before it)
            for u in out + [t]:
                u.delete()
            raise
        out.append(t)
    return _harr(out)


def _constline(axis):
    def g(nargout, args):
        ax, args = _axes_arg(args)
        # (a value, then a LineSpec, a label after it, and name-value pairs: what is left after a label is even)
        pos, rest = args[:1], args[1:]
        spec = None
        names = [""]
        if len(rest) == 1 or rest and _islinespec(rest[0]):
            spec = _m._text(rest.pop(0))
            if len(rest) % 2:
                # (one label for every line, or one each)
                names = _label_list(rest.pop(0))
        if len(rest) % 2:
            raise _m._err("%sline: properties are given as pairs of a name and a value." % axis)
        props = {_m._text(rest[i]): rest[i + 1] for i in range(0, len(rest), 2)}
        color, ls, _ = _linespec(spec) if spec else (None, None, None)
        out = []
        for i, v in enumerate(_vec(pos[0])):
            label = names[i] if i < len(names) and len(names) > 1 else names[0] if len(names) == 1 else ""
            c = ConstantLine(ax, Value=v, InterceptAxis=_m.Char(axis), Color=_rgb_value(color or (0.15, 0.15, 0.15)),
                             LineStyle=_m.Char(ls or "-"), Label=_m.Char(label))
            _make(c, props)
            out.append(c)
        return _harr(out)
    return g


_FUNCS["xline"] = _constline("x")
_FUNCS["yline"] = _constline("y")


@_fn("view")
def view_(nargout, args):
    """view(az, el), view(v) ([az el], or [x y z] toward the camera), view(2),
    view(3), view(ax, ...); [caz, cel] = view(...): the angles"""
    args = list(args)
    ax = args.pop(0) if args and isinstance(args[0], Axes) else gca()
    if args:
        if len(args) == 2:
            az, el = _f(args[0]), _f(args[1])
        elif len(args) == 1:
            v = _vec(args[0])
            if v == [2.0]:
                az, el = 0.0, 90.0
            elif v == [3.0]:
                az, el = -37.5, 30.0
            elif len(v) == 2:
                az, el = v
            elif len(v) == 3:
                # (the direction toward the camera: x = cos(el) sin(az),
                # y = -cos(el) cos(az), z = sin(el), as _viewmtx's depth row)
                r = math.sqrt(sum(t * t for t in v))
                if r == 0:
                    raise _m._err("view: the line of sight must not be [0 0 0].")
                az = math.degrees(math.atan2(v[0], -v[1])) if v[0] or v[1] else 0.0
                el = math.degrees(math.asin(max(-1.0, min(1.0, v[2] / r))))
            else:
                raise _m._err("view: the argument must be 2, 3, [az el] or [x y z].")
        else:
            raise _m._err("Too many input arguments.")
        ax.set_prop("View", _colvec([az, el]))
        ax.figure().dirty = True
    v = _vec(ax.props["View"])
    if nargout >= 2:
        return [v[0], v[1]]
    if nargout == 1 or not args:
        # (the documented outputs are [caz, cel]; one output is another
        # contract, not implemented)
        raise _m._err("view: one output is not supported; use [caz, cel] = view.")


@_fn("set")
def set_(nargout, args):
    objs = _m._handles(args[0])
    rest = list(args[1:])
    if len(rest) == 1 and type(rest[0]) is _m.Struct:
        d = rest[0].a[0]
        for o in objs:
            for k, v in d.items():
                _apply(o, {k: v})
        return None
    if len(rest) == 2 and type(rest[0]) is _m.Cell:
        names = [_m._text(e) for e in rest[0].a]
        vals = rest[1]
        for i, o in enumerate(objs):
            for j, n in enumerate(names):
                _apply(o, {n: vals.a[i + j * len(objs)] if type(vals) is _m.Cell else vals})
        return None
    for o in objs:
        _apply(o, {_m._text(rest[i]): rest[i + 1] for i in range(0, len(rest) - 1, 2)})


@_fn("get")
def get_(nargout, args):
    objs = _m._handles(args[0])
    if not objs:
        return np.zeros((0, 0)) if nargout else _m.NOVAL
    if len(args) == 1:
        for o in objs:
            o.check_valid()
        if len(set(type(o) for o in objs)) > 1:
            raise _m._err("get of objects of different types needs a property name.", "MATLAB:hg:InvalidGetOfDifferentTypes")
        if not nargout:
            # (no output: the properties are printed)
            if len(objs) > 1:
                raise _m._err("get: without an output argument, give a single object.")
            o = objs[0]
            _m._write(_listing(o, sorted(set(o.props) | {"Type", "Parent", "Children"}, key=str.lower)) + "\n")
            return None
        # (every object the same fields: a property set on one that isn't modeled is empty for the others)
        keys = sorted(set(k for o in objs for k in o.props) | {"Type", "Parent", "Children"})
        a = [{k: o.mget(k) if k in o.props or k in ("Type", "Parent", "Children") else np.zeros((0, 0)) for k in keys} for o in objs]
        return _m.Struct(a, (len(objs), 1), keys)
    names = args[1]
    if type(names) is _m.Cell:
        ns = [_m._text(e) for e in names.a]
        # (a row for each object, a column for each property, stored by columns)
        items = [_get_one(o, n) for n in ns for o in objs]
        return _m.Cell(items, (len(objs), len(ns)))
    n = _m._text(names)
    if len(objs) == 1:
        return _get_one(objs[0], n)
    return _m.Cell([_get_one(o, n) for o in objs], (len(objs), 1))


def _get_one(o, name):
    """get(o, name): a property, 'default' (the defaults set on o), 'default<Type><Property>' or 'factory<Type><Property>'"""
    low = name.lower()
    if low == "default":
        o.check_valid()
        return o.own_defaults()
    if low.startswith("factory"):
        o.check_valid()
        if low == "factory" or any(low[7:] == c.TYPE for c in _gobj_classes(GObj)):
            raise _m._err("get: the list of all factory values is not supported in Sagebrush: name a property, as in "
                          "get(groot, 'factoryLineLineWidth').")
        return o.get_factory(name)
    return o.mget(name)


def _valid(typed):
    def g(nargout, args):
        """whether each element is a graphics object that still exists (of the type given); a number is one when it is
        an open figure's"""
        if not args:
            raise _m._err("Not enough input arguments.")
        if len(args) > (2 if typed else 1):
            raise _m._err("Too many input arguments.")
        t = _m._text(args[1]).lower() if len(args) > 1 else None
        is_a = lambda o: isinstance(o, GObj) and o.valid and (t is None or o.TYPE == t)
        v = args[0]
        if isinstance(v, GObj):
            return is_a(v)
        if type(v) is _m.HandleArr:
            return _m._box(np.array([is_a(x) for x in v.a], dtype=bool).reshape(_m._stored(v.shape)))
        if _m._isnumlike(v) and not _m._istext(v):
            nums = set(f.props["Number"] for f in _state["figs"] if _m._text(f.props["IntegerHandle"]) == "on") if t in (None, "figure") else set()
            a = _m._farr(v)
            return _m._box(np.array([x in nums for x in a.reshape(-1).tolist()], dtype=bool).reshape(a.shape))
        return False
    return g


_FUNCS["isgraphics"] = _valid(True)
_FUNCS["ishandle"] = _valid(False)
_FUNCS["ishghandle"] = _valid(True)


@_fn("drawnow", "refresh")
def drawnow_(nargout, args):
    # (an animation's figure waits for its last picture: lib/_matlab_fn/graphics_animation.py)
    flush(animated=False)


@_fn("shg")
def shg_(nargout, args):
    """shg: the current figure made visible, in front, as figure(gcf); like any figure it is drawn when the program (or
    the cell) ends"""
    if args:
        raise _m._err("Too many input arguments.")
    figure_(0, [gcf()])


for _k in ("rotate3d", "pan"):
    _FUNCS[_k] = lambda nargout, args: None


@_fn("zoom")
def zoom_(nargout, args):
    """zoom(factor): the current axes' limits, factor times closer about their middle; zoom reset: these limits are the
    ones zoom out goes back to; zoom on and off (a mode of the figure's window) change nothing here"""
    args = list(args)
    axes = None
    if args and isinstance(args[0], Figure):
        axes = args.pop(0).axes()
    elif args and (isinstance(args[0], Axes) or type(args[0]) is _m.HandleArr):
        axes, args = _axes_list(args)
    if nargout:
        raise _m._err("zoom: the zoom object is not supported; use zoom(factor), zoom out or zoom reset.")
    if not args:
        return None
    word = _m._text(args[0]).lower() if _m._istext(args[0]) else None
    if word in ("on", "off", "xon", "yon"):
        return None
    if word not in (None, "out", "reset"):
        raise _m._err("zoom: unknown option '%s'." % word)
    factor = _f(args[0]) if word is None else 1.0
    if not (factor > 0 and math.isfinite(factor)):
        raise _m._err("zoom: the factor must be a positive number.")
    axes = axes if axes is not None else [gca()]
    limits = lambda a: {k: (a.props[k], a.props[k + "Mode"], a.get_prop(k)) for k in ("XLim", "YLim")}
    # (every axes' limits before any changes: axes linked to one of these change with it, once)
    before = {id(a): (a, limits(a)) for ax in axes for a in [ax] + _linked(ax, "XLim") + _linked(ax, "YLim")}
    if word != "reset":
        for a, now in before.values():
            a.__dict__.setdefault("zoom_base", now)
    done = set()
    for ax in axes:
        now = before[id(ax)][1]
        if word == "reset":
            # (and for each limit linked to the axes', what zoom out goes back to on the linked axes)
            ax.zoom_base = now
            for k in ("XLim", "YLim"):
                for a in _linked(ax, k):
                    a.zoom_base = {**a.__dict__.get("zoom_base", before[id(a)][1]), k: before[id(a)][1][k]}
            continue
        for k in ("XLim", "YLim"):
            if (id(ax), k) in done:
                continue
            group = [ax] + _linked(ax, k)
            done |= {(id(a), k) for a in group}
            if word == "out":
                for a in group:
                    a.props[k], a.props[k + "Mode"] = a.zoom_base[k][:2]
                    a.touch()
                continue
            lo, hi = _vec(now[k][2])
            log = _m._text(ax.props[k[0] + "Scale"]) == "log" and lo > 0
            if log:
                lo, hi = math.log10(lo), math.log10(hi)
            mid, half = (lo + hi) / 2, (hi - lo) / 2 / factor
            v = [mid - half, mid + half]
            if v[0] < v[1]:
                ax.mset(k, _colvec([10.0 ** t for t in v] if log else v))
        ax.touch()
    return None

# (linkaxes's links: each [axes, dim], the axes whose limit in dim ("x", "y" or "z") is shared)
_links = []
_LINK_OPTS = {"x", "y", "z", "xy", "xz", "yz", "xyz", "off"}


def _prune_links():
    """deleted axes leave their links; a link left with one axes is gone"""
    for ln in _links:
        ln[0][:] = [a for a in ln[0] if a.valid]
    _links[:] = [ln for ln in _links if len(ln[0]) > 1]


@_fn("linkaxes")
def linkaxes_(nargout, args):
    """linkaxes(ax, dims): the axes share their limits in dims ('xyz' by default; 'x', 'y', 'z', 'xy', 'xz', 'yz';
    'off' unlinks them). Linking first sets each shared limit to one covering all the axes' current limits; then
    setting one axes' limit sets the others' too. Linking in some dimensions leaves the axes' links in the others."""
    axes = [a for a in _m._handles(args[0]) if isinstance(a, Axes) and a.valid] if args else []
    opt = _m._text(args[1]).lower() if len(args) > 1 else "xyz"
    if opt not in _LINK_OPTS:
        raise _m._err("Invalid dimension; specify 'x', 'y', 'z', 'xy', 'xz', 'yz', 'xyz' or 'off'.")
    dims = "xyz" if opt == "off" else opt
    if opt == "off":
        for ln in _links:
            ln[0][:] = [a for a in ln[0] if not any(a is b for b in axes)]
        _prune_links()
        return None
    _prune_links()
    if len(axes) < 2:
        return None
    for d in dims:
        # (a link in d that shares an axes with these joins them: earlier links are kept, linkaxes([a b],'x') then
        # linkaxes([b c],'x') links all three, Codex final round on #8833)
        group = list(axes)
        for ln in [ln for ln in _links if ln[1] == d and any(a is b for a in ln[0] for b in axes)]:
            group += [a for a in ln[0] if not any(a is b for b in group)]
            _links.remove(ln)
        axes_d = group
        k = d.upper() + "Lim"
        lims = [_vec(a.get_prop(k)) for a in axes_d]
        lo, hi = min(l[0] for l in lims), max(l[1] for l in lims)
        for a in axes_d:
            a.props[k] = np.array([[lo], [hi]])
            a.props[k + "Mode"] = _m.Char("manual")
            a.touch()
        _links.append([list(axes_d), d])
    return None


def _linked(ax, k):
    """the other axes whose limit k (XLim, YLim, ZLim) is linked to ax's"""
    d = k[0].lower()
    return [b for ln in _links if ln[1] == d and any(a is ax for a in ln[0]) for b in ln[0] if b is not ax and b.valid]


def _aspect(prop):
    """daspect and pbaspect: the ratio (with values: set, manual), or its mode"""
    def g(nargout, args):
        ax, args = _axes_arg(args)
        if args and _m._istext(args[0]):
            t = _m._text(args[0]).lower()
            if t == "mode":
                return _m.Char(_m._text(ax.props.get(prop + "Mode", _m.Char("auto"))))
            ax.props[prop + "Mode"] = _m.Char(t)
            ax.touch()
            return None
        if args:
            ax.props[prop] = _colvec(_vec(args[0]))
            ax.props[prop + "Mode"] = _m.Char("manual")
            ax.touch()
            return None
        if _m._text(ax.props.get(prop + "Mode", _m.Char("auto"))) == "manual" and prop in ax.props:
            return _m.cp(ax.props[prop])
        if prop == "PlotBoxAspectRatio":
            return _colvec([1.0, 1.0, 1.0] if ax.is3d() else [1.0, 0.7899, 0.7899])
        # (automatic: the limits' spans, scaled so that the smallest is 1 in 3-D, as for surf)
        spans = [_vec(ax.get_prop(k + "Lim"))[1] - _vec(ax.get_prop(k + "Lim"))[0] for k in "XYZ"]
        if not ax.is3d():
            spans[2] = max(spans[0], spans[1]) if spans[2] <= 0 else spans[2]
            return _colvec([1.0, 1.0, 1.0] if spans[0] == spans[1] else [spans[0] / min(spans[:2]), spans[1] / min(spans[:2]), 1.0])
        m = min(t for t in spans if t > 0)
        return _colvec([t / m for t in spans])
    return g


_FUNCS["daspect"] = _aspect("DataAspectRatio")
_FUNCS["pbaspect"] = _aspect("PlotBoxAspectRatio")


@_fn("print")
def print_cmd(nargout, args):
    from _matlab_fn._print import fileless
    r = fileless(nargout, args)
    return print_(nargout, args) if r is None else r


@_fn("saveas", "exportgraphics")
def print_(nargout, args):
    fig = None
    names = []
    for a in args:
        if isinstance(a, (Figure, Axes)):
            fig = a.figure()
        elif _m._istext(a):
            t = _m._text(a)
            if t.startswith("-d") or t.startswith("-r") or t.startswith("-"):
                continue
            names.append(t)
    fig = fig or gcf()
    if not names:
        raise _m._err("A file name is required.")
    name = names[0]
    import os
    base, ext = os.path.splitext(name)
    if ext.lower() not in (".svg", ""):
        _m.warning_("Only SVG output is supported: writing %s.svg" % base, note=True)
    path = base + ".svg"
    from _graphics import save_svg
    save_svg(figure_svg(fig), path)


@_fn("axes")
def axes_(nargout, args):
    """axes: new axes filling the figure (or at 'Position'); axes(ax): make ax current"""
    if args and isinstance(args[0], Axes):
        ax = args[0]
        ax.check_valid()
        f = ax.figure()
        f.mset("Visible", _m.Char("on"))
        _select(f)
        f.current_axes = ax
        # (in front of the other objects beside it)
        ax.parent.children.remove(ax)
        ax.parent.children.append(ax)
        return ax
    args = list(args)
    f = None
    if args and isinstance(args[0], (Figure, TiledLayout)):
        f = args.pop(0)
    for i in range(0, len(args) - 1, 2):
        if _m._istext(args[i]) and _m._text(args[i]).lower() == "parent" and isinstance(args[i + 1], (Figure, TiledLayout)):
            f = args[i + 1]
            del args[i:i + 2]
            break
    if f is not None:
        f.check_valid()
        _select(f.figure())
    f = f or gcf()
    ax = Axes(f, _tile_grid(f, 1, 1, 1)) if isinstance(f, TiledLayout) else Axes(f)
    if isinstance(f, TiledLayout):
        ax.tile = (1, 1, 1)
    f.figure().current_axes = ax
    # (in the order given: a position after Units is in them)
    for name, v in [(_m._text(args[i]), args[i + 1]) for i in range(0, len(args) - 1, 2)]:
        if name.lower() == "outerposition":
            ax.manual_pos = _vec(v)
        ax.mset(name, v)
    _callback(ax, "CreateFcn")
    return ax


# (MATLAB's named color orders, as the 8-bit colors of the samples on orderedcolors' page. "gem", the default, stays the
# one before R2025a: COLOR_ORDER. The page prints reef's numbers and the present gem's, and each is the sample's k/255 cut
# to 3 decimals; that the other palettes' are too is inferred from those)
_PALETTES = {"gem12": "1171be dd5400 edb120 8516d1 3baa32 2fbeef d1048b ffd60a 6582fd ff453a 00a3a3 cb845d",
             "glow": "268cdd f57729 ffe864 c05cfb 49db40 6cf4ff f267c5",
             "glow12": "268cdd f57729 ffe864 c05cfb 49db40 6cf4ff f267c5 fec04c 7da9ff ff7a74 1fcfbe dc996c",
             "sail": "104280 54b6ff ff453a 902622 1171be", "reef": "dd5400 54b6ff 1171be fe9043 74ebda 00a3a3",
             "meadow": "02580e 3ac831 ffd60a f57729 c04c0b fa8ad4 7da9ff", "dye": "b7312c 3baa32 5e2296 1171be dd5400 027880 e951b8",
             "earth": "104280 b7312c 9c7720 02580e dc996c 5f1b08 ffd19e"}


def _order_named(name):
    """the RGB triplets of one of _PALETTES"""
    return [[int(h[k:k + 2], 16) * 1000 // 255 / 1000 for k in (0, 2, 4)] for h in _PALETTES[name].split()]


@_fn("colororder")
def colororder_(nargout, args):
    target = None
    if args and isinstance(args[0], (Axes, Figure)):
        target, args = args[0], args[1:]
    if not args:
        ax = target if isinstance(target, Axes) else _current_axes(target) if target is not None else gca()
        f = target if ax is None else None
        M = ax.props["ColorOrder"] if ax is not None else getattr(f, "color_order", None)
        return _m.cp(M) if M is not None else np.array(COLOR_ORDER).T.copy()
    ax = target
    v = args[0]
    if _m._istext(v) or type(v) in (_m.StrArr, _m.Cell):
        names = [_m._text(v)] if _m._istext(v) else [_m._text(e) if type(v) is _m.Cell else e for e in v.a]
        if len(names) == 1 and names[0].lower() in ("gem", "default"):
            rows = COLOR_ORDER
        elif len(names) == 1 and names[0].lower() in _PALETTES:
            rows = _order_named(names[0].lower())
        else:
            rows = [_color(_m.Char(n)) for n in names]
    else:
        rows = [tuple(r) for r in _m._mat(v).tolist()]
    M = np.array([[float(c) for c in r] for r in rows]).T.copy()
    if not isinstance(target, Axes):
        # (the figure's: its axes', those it has and those made later)
        f = target if target is not None else gcf()
        axes = f.axes()
        f.color_order = M
    else:
        axes = [ax]
    for a in axes:
        a.mset("ColorOrder", M)
    return _m.cp(M) if nargout else None


@_fn("findobj")
def findobj_(nargout, args):
    """findobj(h, 'flat' or '-depth', d, conditions): the objects at and under those of h (or groot), down to d levels,
    that meet the conditions, each object before its children and a level before the next"""
    roots, args = [_root], list(args)
    if args and not _m._istext(args[0]) and type(args[0]) is not _m.Cell:
        roots = list(_m._handles(args.pop(0)))
    depth = math.inf
    word = _m._text(args[0]).lower() if args and _m._istext(args[0]) else ""
    if word == "flat":
        depth = 0
        args.pop(0)
    elif word == "-depth":
        if len(args) < 2 or not _m._isnumlike(args[1]) or _m._istext(args[1]) or _m._numel(args[1]) != 1 or not _f(args[1]) >= 0:
            raise _m._err("findobj: '-depth' needs a number of levels, 0 or more.")
        depth = _f(args[1])
        del args[:2]
    ok = _condition(args)
    out, seen = [], set()
    for r in roots:
        level, d = [r], 0
        while level:
            level = [o for o in level if o.shown_handle()]
            for o in level:
                if id(o) not in seen:
                    seen.add(id(o))
                    if ok(o):
                        out.append(o)
            if d >= depth:
                break
            d += 1
            level = [c for o in level for c in reversed([f for f in _state["figs"] if f.valid] if o is _root else o.children + o.unseen())]
    return _harr(out) if out else _m.HandleArr([], (0, 0))


def _condition(args):
    """findobj's conditions as a function of an object: name, value; '-regexp', name, expression; '-property', name; a
    cell array of conditions; '-not' before one of these; '-and' (or nothing) between them, before '-or', and '-xor'"""
    args = list(args)

    def word():
        return _m._text(args[0]).lower() if args and _m._istext(args[0]) else ""

    def take(what):
        if not args:
            raise _m._err("findobj: %s is missing." % what)
        return args.pop(0)

    def name(after):
        v = take("the property name after %s" % after)
        if not _m._istext(v):
            raise _m._err("findobj: a property name must be text.")
        return _m._text(v)

    def one():
        w = word()
        if w == "-not":
            args.pop(0)
            f = one()
            return lambda o: not f(o)
        c = take("a condition")
        if type(c) is _m.Cell:
            return _condition(c.a)
        if not _m._istext(c):
            raise _m._err("findobj: a property name must be text.")
        if w == "-property":
            k = name("'-property'")
            if not any(k.lower() in ("type", "parent", "children") or k.lower() in map(str.lower, cls.defaults(cls.__new__(cls)))
                       for cls in _gobj_classes(GObj)) and k.lower() not in _COMMON:
                raise _m._err("findobj: whether objects have a property '%s' is not known in Sagebrush." % k)
            return lambda o: _property(o, k) is not None
        if w == "-regexp":
            k = name("'-regexp'")
            pat = take("the expression after '-regexp'")
            if args and not word().startswith("-"):
                raise _m._err("findobj: more than one pair after '-regexp' is not supported: put '-and' and '-regexp' before the next one.")

            def match(o):
                have = _property(o, k)
                return have is not None and _m._istext(have[0]) and _m._numel(_m._B["regexp"].call(1, [_m.Char(_m._text(have[0])), pat])) > 0
            return match
        if w.startswith("-") or w == "flat":
            raise _m._err("findobj: the option '%s' is not supported here." % w)
        k, v = _m._text(c), take("the value of '%s'" % _m._text(c))
        return lambda o: _has_value(o, k, v)

    if not args:
        return lambda o: True
    terms, ops = [[one()]], set()
    while args:
        w = word()
        if w in ("-or", "-xor"):
            args.pop(0)
            ops.add(w)
            terms.append([one()])
        else:
            if w == "-and":
                args.pop(0)
                ops.add(w)
            terms[-1].append(one())
    if "-xor" in ops and (len(ops) > 1 or any(len(t) > 1 for t in terms)):
        # (their order is not documented)
        raise _m._err("findobj: '-xor' beside other conditions: put cell arrays around the parts.")
    if "-xor" in ops:
        return lambda o: sum(bool(t[0](o)) for t in terms) % 2 == 1
    return lambda o: any(all(f(o) for f in t) for t in terms)


# (the properties every object has: GObj.reset_props)
_COMMON = ("handlevisibility", "tag", "visible", "createfcn", "deletefcn", "userdata")


def _property(o, k):
    """(o's property k,), or None when it has none"""
    try:
        return (o.mget(k),)
    except _m.MatlabError:
        return None


def _has_value(o, k, v):
    """whether o has a property k with the value v"""
    have = _property(o, k)
    if have is None:
        return False
    have = have[0]
    same = _same_color(k, have, v)
    if same is not None:
        # (a color property: any spelling of the same color matches, findobj('Color', 'red') a line whose
        # Color is [1 0 0]; ordinary data, UserData = [1 0 0], is compared as data)
        return same
    if _m._istext(v):
        return _m._istext(have) and _m._text(have).lower() == _m._text(v).lower()
    return have is v or bool(_m.isequal_(have, v))


def _same_color(k, have, v):
    """for a color property k (Color, FaceColor, ...): whether have and v are the same color, whatever their spellings
    (a name, short name, hex or triplet); None when k is not a color property or either value is not a color"""
    if not k.lower().endswith("color"):
        return None
    try:
        a, b = _color(have), _color(v)
    except Exception:
        return None
    if a == "none" or b == "none":
        return a == b
    # (exactly: a stored [1 5e-13 0] is not [1 0 0], Codex final round on #8833)
    return all(float(x) == float(y) for x, y in zip(a, b))


@_fn("fplot")
def fplot_(nargout, args):
    """fplot(f, [a b]): f at 200 points of [a, b] (default [-5 5]); fplot(x(t), y(t), [a b])"""
    ax, args = _axes_arg(args)
    fs = [a for a in args if isinstance(a, (_m.Anon, _m.Function, _m.Builtin, _m.Handle))]
    rest = [a for a in args if not any(a is f for f in fs)]
    lim = [-5.0, 5.0]
    if rest and not _m._istext(rest[0]):
        lim = _vec(rest[0])
        rest = rest[1:]
    t = np.linspace(lim[0], lim[1], 200)

    def ev(f):
        try:
            v = _vec(f.call(1, [_m._box(t.reshape((200, 1)).copy())]))
            if len(v) == 200:
                return v
        except _m.MatlabError:
            pass
        return [float(_f(f.call(1, [float(x)]))) for x in t]
    if len(fs) >= 2:
        xs, ys = ev(fs[0]), ev(fs[1])
    else:
        xs, ys = [float(x) for x in t], ev(fs[0])
    lines = _line_args(ax, [_colvec(xs), _colvec(ys)] + rest, FunctionLine if len(fs) == 1 else Line)
    if len(fs) == 1:
        for ln in lines:
            ln.props["Function"] = fs[0]
    for ln in lines:
        ln.sampled = True
    return _harr(lines)


@_fn("quiver")
def quiver_(nargout, args):
    """arrows (u, v) at (x, y), scaled (automatically by 0.9) to fit the grid's spacing"""
    ax, args = _axes_arg(args)
    pos, props = _split_props(args, 2)
    spec = _m._text(pos.pop()) if pos and _m._istext(pos[-1]) else None
    scale = 0.9
    if len(pos) in (3, 5):
        scale = _f(pos.pop()) if _m._numel(pos[-1]) == 1 else scale
    if len(pos) >= 4:
        X, Y, U, V = pos[:4]
        u, v = _vec(U), _vec(V)
        xs, ys = _vec(X), _vec(Y)
        if len(xs) != len(u):
            d = _m._dims(U)
            xs = [xs[k // d[0]] for k in range(len(u))]
            ys = [ys[k % d[0]] for k in range(len(u))]
    else:
        U, V = pos[:2]
        u, v = _vec(U), _vec(V)
        d = _m._dims(U)
        xs = [float(k // d[0] + 1) for k in range(len(u))]
        ys = [float(k % d[0] + 1) for k in range(len(u))]
    k = 1.0
    if scale:
        # (MATLAB documents that the arrows are scaled not to overlap, by
        # AutoScaleFactor 0.9; how is Sagebrush's: the longest arrow as long as
        # the grid's spacing, times the factor)
        n = max(1, len(u))
        rx = (max(xs) - min(xs)) if xs else 1.0
        ry = (max(ys) - min(ys)) if ys else 1.0
        m = max(1.0, math.sqrt(n))
        dx, dy = (rx / m or 1.0), (ry / m or 1.0)
        lengths = [math.hypot(a / dx, b / dy) for a, b in zip(u, v) if a == a and b == b]
        big = max(lengths) if lengths else 0.0
        k = scale / big if big > 0 else 1.0
    ax.newplot()
    color, ls, marker = _linespec(spec) if spec else (None, None, None)
    q = Quiver(ax, XData=_colvec(xs), YData=_colvec(ys), UData=_colvec(u), VData=_colvec(v),
               Color=_rgb_value(color or ax.next_color()), LineStyle=_m.Char(ls or "-"))
    q.scale = k
    _apply(q, props)
    return q


def _bin_integer(x):
    """floor(x + 0.5) without the rounding of the addition: the integer whose bin [k - 0.5, k + 0.5) holds x"""
    f = math.floor(x)
    return int(f) + (1 if x - f >= 0.5 else 0)


def _hc_args(args, name="histcounts"):
    """histcounts' and discretize's data, and its edges (given, or chosen as histogram's)"""
    X = args[0]
    # (automatic bins cover the finite values: Inf is counted only where an edge given is Inf)
    data = [v for v in _vec(X) if math.isfinite(v)]
    rest = list(args[1:])
    edges = nbins = last = None
    if rest and not _m._istext(rest[0]):
        e = rest.pop(0)
        if _m._numel(e) == 1:
            nbins = _num_bins(e, name)
        else:
            edges = _vec(e)
    opts = {}
    if len(rest) % 2:
        raise _m._err("Name-value arguments must come in pairs.")
    for i in range(0, len(rest) - 1, 2):
        k = _m._text(rest[i]).lower() if _m._istext(rest[i]) else None
        if k not in _BIN_OPTIONS:
            raise _m._err("%s: the option '%s' is not supported in Sagebrush." % (name, _m._text(rest[i]) if k else "?"))
        opts[k] = rest[i + 1]
        if k in ("numbins", "binwidth", "binmethod"):
            # (of NumBins, BinWidth and BinMethod, only the last one given counts, a number of bins given by position
            # being the first)
            last = k
    if "binmethod" in opts and _m._text(opts["binmethod"]).lower() not in ("auto", "integers", "scott", "fd", "sturges", "sqrt"):
        raise _m._err("%s: 'BinMethod', '%s' is not supported in Sagebrush." % (name, _m._text(opts["binmethod"])))
    _normalization(opts.get("normalization"))
    if "binedges" in opts:
        edges = _vec(opts["binedges"])
    if "numbins" in opts:
        nbins = _num_bins(opts["numbins"], name)
    if last is not None:
        for k in ("numbins", "binwidth", "binmethod"):
            if k != last:
                opts.pop(k, None)
        if last != "numbins":
            nbins = None
    method = _m._text(opts.get("binmethod", _m.Char("auto"))).lower()
    if edges is None and "binlimits" in opts:
        lo, hi = _vec(opts["binlimits"])
        edges = _hist_edges(data, nbins, limits=(lo, hi), width=_f(opts["binwidth"]) if "binwidth" in opts else None, name=name)
    if edges is None and method == "integers":
        # (as documented: a bin per integer, the edges halfway between)
        # (a bin for each integer, edges halfway between, from the one holding the
        # smallest value to the one holding the largest; past the documented limit of
        # 65536 bins MATLAB widens them, which isn't specified exactly: refused)
        if not data:
            raise _m._err("%s: automatic bin edges are not supported for empty data; pass explicit edges." % name)
        lo, hi = min(data), max(data)
        # (the integer whose bin [k - 0.5, k + 0.5) holds the value, the bins closed on the left: floor(x + 0.5),
        # taken exactly, as the addition rounds 0.5 - 2^-54 up to 1; -0.5 is 0's, as an edge's value is the bin to its
        # right's, Codex round 1 on #9254)
        first, last = _bin_integer(lo), _bin_integer(hi)
        if last - first + 1 > 65536:
            raise _m._err("%s: 'BinMethod', 'integers' over more than 65536 integers is not supported; pass explicit edges." % name)
        edges = [first - 0.5 + i for i in range(int(last - first) + 2)]
    if edges is None:
        edges = _hist_edges(data, nbins, method, width=_f(opts["binwidth"]) if "binwidth" in opts else None, name=name)
    return X, edges, opts


def _bin_of(v, edges):
    """the bin (1-based) holding v: [e(k), e(k+1)), the last bin closed; 0 outside"""
    if v != v or v < edges[0] or v > edges[-1]:
        return 0
    lo, hi = 0, len(edges) - 1
    while hi - lo > 1:
        mid = (lo + hi) // 2
        if v < edges[mid]:
            hi = mid
        else:
            lo = mid
    return lo + 1


@_fn("histcounts")
def histcounts_(nargout, args):
    X, edges, opts = _hc_args(args)
    data = [v for v in _vec(X) if v == v]
    N = _normalized_counts(_counts(data, edges), edges, _normalization(opts.get("normalization")), _m._numel(X))
    row = lambda vs: np.array(vs, dtype=float).reshape((len(vs), 1))
    out = [row(N), row(edges)]
    if nargout >= 3:
        d = _m._dims(X)
        b = np.array([float(_bin_of(v, edges)) for v in _vec(X)], dtype=np.float64)
        out.append(_m._box(b.reshape(tuple(reversed(d)))))
    return out[0] if nargout <= 1 else out[:nargout]


@_fn("discretize")
def discretize_(nargout, args):
    """the bins of X's elements (NaN outside the edges), or the values given for the bins, of any class"""
    if len(args) < 2:
        raise _m._err("Not enough input arguments.")
    if not _m._isnumlike(args[0]) or type(args[0]) is _m.Char or not _m._isnumlike(args[1]) or type(args[1]) is _m.Char:
        raise _m._err("discretize: X and the edges must be numeric in Sagebrush (datetime and duration values are not supported).")
    X, edges, opts = _hc_args(args[:2], "discretize")
    rest = list(args[2:])
    if len(edges) < 2 or any(not b >= a for a, b in zip(edges, edges[1:])):
        raise _m._err("discretize: the edges must be a vector of at least two increasing values.")
    values = None
    # (one string for one bin is a value, not an option: the options come in pairs)
    if rest and (not _m._istext(rest[0]) or len(rest) % 2 and _m._text(rest[0]).lower() != "categorical"):
        values = rest.pop(0)
        if _m._numel(values) != len(edges) - 1:
            raise _m._err("discretize: there must be one value for each of the %d bins." % (len(edges) - 1))
    right = False
    while rest:
        k = _m._text(rest.pop(0)).lower() if _m._istext(rest[0]) else ""
        if k == "categorical":
            raise _m._err("discretize: categorical arrays are not in Sagebrush; give the bins' names as a string array, "
                          "discretize(X, edges, [\"low\" \"high\"]).")
        side = _m._text(rest.pop(0)).lower() if rest and _m._istext(rest[0]) else ""
        if k != "includededge" or side not in ("left", "right"):
            raise _m._err("discretize: after the edges and the values comes 'IncludedEdge', 'left' or 'right'.")
        right = side == "right"
    bins = []
    for v in _vec(X):
        if right:
            # ((e(k), e(k+1)], the first bin closed)
            k = 0
            if v == v and edges[0] <= v <= edges[-1]:
                k = 1
                while k < len(edges) - 1 and v > edges[k]:
                    k += 1
        else:
            k = _bin_of(v, edges)
        bins.append(k)
    d = _m._dims(X)
    Y = _bin_values(values, bins, d)
    if nargout < 2:
        return Y
    # (the edges as they were given; a row when they were computed)
    return [Y, _m.cp(args[1]) if _m._numel(args[1]) != 1 else np.array(edges, dtype=float).reshape((len(edges), 1))][:nargout]


def _bin_values(values, bins, d):
    """each bin's value (its number, when values is None), and outside the bins NaN, an integer class's 0 or a
    missing string"""
    shape = tuple(reversed(d))
    if values is None:
        return _m._box(np.array([float(k) if k else np.nan for k in bins], dtype=float).reshape(shape))
    if type(values) is _m.StrArr or type(values) is _m.Str:
        names = values.a if type(values) is _m.StrArr else [values.s]
        return _m._strarr([names[k - 1] if k else None for k in bins], d)
    if _m._isnumlike(values) and type(values) is not _m.Char and _m.class_(values) != "logical":
        a = _m._arr(values).reshape(-1)
        out = np.zeros(len(bins), dtype=a.dtype) if a.dtype.kind in "iu" else np.full(len(bins), np.nan, dtype=a.dtype)
        for i, k in enumerate(bins):
            if k:
                out[i] = a[k - 1]
        return _m._canon(out.reshape(shape)) if a.dtype != np.float64 else _m._box(out.reshape(shape))
    if 0 in bins:
        raise _m._err("discretize: every element of X must be in a bin when the values are of class %s." % _m.class_(values))
    r = _m.index(values, [_m._box(np.array([[float(k)] for k in bins], dtype=float).reshape((1, len(bins))))])
    return _m._B["reshape"].call(1, [r, _m._box(np.array(d, dtype=float).reshape((len(d), 1)))])



# ------------------------------------------------------------------ drawing (Sagebrush's matplotlib)


def _mpl_marker(m):
    return _MARKERS.get(m, m if m not in ("none", "") else None)


def _annotated(fig):
    """whether the figure has annotations (lib/_matlab_fn/graphics_annotation.py)"""
    pane = fig.__dict__.get("annotations")
    return bool(pane and pane.children)


def render(fig):
    """fig as a matplotlib (shim) Figure"""
    import matplotlib.pyplot as plt
    pos = _vec(fig.props["Position"])
    mfig = plt.Figure(figsize=(pos[2] / 100, pos[3] / 100))
    top = _top_title(fig)
    # (annotations are placed by the axes' Position: the axes are drawn just there)
    placed = _annotated(fig)
    for ax in fig.axes():
        box = None if placed else _font_box(ax, fig, top)
        if placed:
            max_ = mfig.add_axes(_normalized(ax.position(), _m._text(ax.props["Units"]).lower(), fig))
        elif box is not None:
            max_ = mfig.add_axes(box)
        elif ax.in_tiles() and not getattr(ax, "manual_pos", None) and not _is_loose(ax.parent):
            max_ = mfig.add_axes(_tile_position(ax.parent, ax.grid))
        elif ax.grid is not None and not getattr(ax, "manual_pos", None):
            m, n, ps = ax.grid
            if len(ps) == 1:
                max_ = mfig.add_subplot(m, n, ps[0])
            else:
                cells = _cells(ax.grid)
                t = min(c[0] for c in cells)
                l = min(c[1] for c in cells)
                b = max(c[2] for c in cells)
                r = max(c[3] for c in cells)
                h = 0.8 * (b - t)
                if t == 0 and top is not None:
                    # (room above the top row for the figure's or the layout's title)
                    h = max(0.5 * h, h - 0.06)
                max_ = mfig.add_axes([l + 0.08 * (r - l), 1 - b + 0.1 * (b - t), 0.84 * (r - l), h])
        elif getattr(ax, "manual_pos", None) and len(ax.manual_pos) == 4:
            max_ = mfig.add_axes(list(ax.manual_pos))
        else:
            max_ = mfig.add_subplot(1, 1, 1)
        mfig.__dict__.setdefault("_drawn_for", {})[id(ax)] = max_
        # (MATLAB's text: TeX markup, not the shim's $...$ math)
        max_._opts["markup"] = _mtex.Markup(_own_font(ax)) if _own_font(ax) else _mtex.MARKUP
        # (MATLAB's log axes: its own log-domain rule, not matplotlib's log autoscaling and nonpositive-limit warning)
        max_._opts["log_autoscale"] = "domain"
        if hasattr(ax, "draw_polar"):
            ax.draw_polar(max_, mfig)
        elif hasattr(ax, "draw"):
            # (another kind of axes, which draws itself: lib/_matlab_fn/graphics_geo.py)
            ax.draw(max_, mfig)
        elif ax.is3d():
            _draw_axes3d(ax, max_, mfig, _MCmap(ax.get_prop("Colormap")), _vec(ax.get_prop("CLim")))
        else:
            ax.draw2d(max_, mfig)
    if top is not None:
        mfig._markup = _mtex.MARKUP
        mfig.suptitle(_tex_sized(top, _tex(top, _text_value(top.props["String"])), 10.8))
    return mfig


def _font_box(ax, fig, top):
    """[left bottom width height] of a plot box made smaller for text around it set larger than usual, by as much as that text
    grows (Sagebrush's rule: a line's height is 1.3 of its size, and a tick label four digits wide), which would leave the
    picture or cover other text otherwise; None where it does not grow, or the renderer finds the room itself (no colorbar,
    no larger title over the figure, and tiles or a subplot of the usual spacing)"""
    exact = any(a.colorbar is not None for a in fig.axes()) or top is not None and _sized(top, 10.8) \
        or (not _is_loose(ax.parent) if ax.in_tiles() else ax.grid is not None and len(ax.grid[2]) > 1)
    if getattr(ax, "manual_pos", None) or not exact:
        return None

    def more(o, usual, k=1.3, given=False):
        # (in pixels; none for an empty text, or a smaller one)
        return k * max(0.0, _points(o, usual) - usual) * _mtex.PT if given or _text_value(o.props["String"]) else 0.0
    flat = not ax.is3d()
    down = flat * (more(ax, 10.0, 1.75, True) + more(ax.xlabel, 10.0))
    left = flat * (more(ax, 10.0, 2.4, True) + more(ax.ylabel, 10.0))
    up = more(ax.title, 12.0) + more(ax.subtitle, 12.0) + (more(top, 10.8) if top is not None else 0.0)
    cb = ax.colorbar
    right = more(cb, 10.0, 2.4, True) + more(cb.get_prop("Label"), 10.0) if cb is not None and not _bar_inside(cb) else 0.0
    if not (down or left or up or right):
        return None
    x, y, w, h = _normalized(ax.position(), _m._text(ax.props["Units"]).lower(), fig)
    W, H = _fig_size(fig)
    # (two fifths of the box stay at least)
    a = min(1.0, 0.6 * w * W / (left + right)) / W if left + right else 0.0
    b = min(1.0, 0.6 * h * H / (down + up)) / H if down + up else 0.0
    return [x + a * left, y + b * down, w - a * (left + right), h - b * (down + up)]


def _equal(mx, ax=None):
    """An equal aspect as MATLAB's axes keep it: with a limit automatic (the
    usual tick-aligned method), the box stays and the ranges widen to its shape
    (matplotlib's adjustable='box' would shrink the box).  A 2-D axes ax whose
    x and y limits are both fixed, set (xlim, ylim, axis([...])) or tight to the
    data (axis image, axis tight), keeps them and its plot box shrinks to their
    shape, centred where it was: MathWorks' axes with the limits and
    DataAspectRatio both given adjust the plot box, and axis image "fit[s] the
    axes box tightly around the data" (#15800)."""
    if ax is not None and all(_m._text(ax.props[k + "LimMode"]) == "manual" or ax.tight_method(k) for k in "XY"):
        mx.set_aspect("equal", adjustable="box")
        return
    mx.set_aspect("equal")
    mx._opts["_adjustable"] = "_widen"


def _ratio_set(ax, p):
    """whether the axes' ratio p is set, not automatic nor only held by axis vis3d"""
    return _m._text(ax.props[p + "Mode"]) == "manual" and not any(ax.props[p] is v for v in getattr(ax, "held", ()))


def _plot_box(mx, ax, xl, yl):
    """a 2-D axes' PlotBoxAspectRatio set (axis square, pbaspect): its box takes that shape, centred, the limits kept"""
    pb = _vec(ax.props["PlotBoxAspectRatio"])
    log = lambda k: _m._text(ax.props[k + "Scale"]) == "log"
    span = lambda l, lg: abs(math.log10(l[1]) - math.log10(l[0])) if lg and l[0] > 0 and l[1] > 0 else abs(l[1] - l[0])
    sx, sy = span(xl, log("X")), span(yl, log("Y"))
    if len(pb) >= 2 and pb[0] > 0 and pb[1] > 0 and sx > 0 and sy > 0:
        mx.set_aspect(pb[1] / pb[0] * sx / sy, adjustable="box")


def _set_title(ax, mx):
    """the title in its FontWeight (bold by default), and after it the subtitle in its own"""
    t = _text_value(ax.title.props["String"])
    st = _text_value(ax.subtitle.props["String"])
    weight = lambda h: "bold" if _m._text(h.props["FontWeight"]).lower() == "bold" else "normal"
    if t:
        mx.set_title(_tex(ax.title, t), fontweight=weight(ax.title), **_sized(ax.title, 12.0))
        if st:
            mx._opts["subtitle"] = (_tex_sized(ax.subtitle, _tex(ax.subtitle, st), 12.0), weight(ax.subtitle))
    elif st:
        mx.set_title(_tex(ax.subtitle, st), fontweight=weight(ax.subtitle), **_sized(ax.subtitle, 12.0))


def _shown_ticks(ax, k, ticks, labs):
    """(ticks, labels) as set, without those at or below 0 on a log axis: MATLAB shows none there"""
    if _m._text(ax.props[k + "Scale"]) == "log" and any(t <= 0 for t in ticks):
        keep = [i for i, t in enumerate(ticks) if t > 0]
        return [ticks[i] for i in keep], [labs[i] for i in keep]
    return ticks, labs


def _log_span(ax, k, span):
    """the axis' (lower, upper) ends to draw; refused on a log axis when they reach 0 or below, which it can't show"""
    if _m._text(ax.props[k + "Scale"]) == "log" and not span[0] > 0:
        raise _m._err("The %s axis is logarithmic, but its range [%s %s] is not all positive. Set a positive one, such as %slim([1 10])."
                      % (k.lower(), _m._text(_m.num2str_(span[0])), _m._text(_m.num2str_(span[1])), k.lower()))
    return span


def _second_label(ax, k):
    """the axis' secondary label as TeX markup, "" when it has none or it is hidden"""
    r = ax.rulers[k]
    return "" if r.get("hidden") else _tex(None, r.get("second", ""))


def _draw_axes(ax, mx, mfig):
    cmap = _MCmap(ax.get_prop("Colormap"))
    clim = _vec(ax.get_prop("CLim"))
    # (YDir reverse, as images have: drawn with y negated, the ticks relabeled)
    global _FLIP
    _FLIP = _m._text(ax.props["YDir"]) == "reverse"
    labels = _legend_labels(ax)
    _draw_own(ax, mx, "bottom")
    for c in _drawn(ax.children):
        if not c.valid or _m._text(c.props.get("Visible", _m.Char("on"))) == "off":
            continue
        label = labels.get(id(c))
        if isinstance(c, Histogram):
            e = _vec(c.props["BinEdges"])
            v = _vec(c.props["Values"])
            mx.bar([(e[k] + e[k + 1]) / 2 for k in range(len(v))], v, width=[e[k + 1] - e[k] for k in range(len(v))], color=_hex(_rgbof(c.props["FaceColor"])),
                   edgecolor="#000000", linewidth=_BAR_EDGE, label=label, alpha=_f(c.props["FaceAlpha"]))
        elif isinstance(c, Bar):
            _draw_bar(c, mx, label)
        elif isinstance(c, ErrorBar):
            col = _hex(_rgbof(c.props["Color"]))
            ls = _m._text(c.props["LineStyle"])
            _draw_errorbar(c, mx, label)
        elif isinstance(c, Area):
            xs = _vec(c.props["XData"])
            ys = _vec(c.props["YData"])
            mx.fill_between(xs, ys, _f(c.props["BaseValue"]), color=_hex(_rgbof(c.props["FaceColor"])), alpha=_f(c.props["FaceAlpha"]), label=label)
        elif isinstance(c, Stair):
            _draw_line(c, mx, label, stairs=True)
        elif isinstance(c, Stem):
            _draw_stem(c, mx, label)
        elif isinstance(c, Line):
            _draw_line(c, mx, label)
        elif isinstance(c, Scatter):
            _draw_scatter(c, mx, label, cmap, clim)
        elif hasattr(c, "draw_polygon"):
            # (an object of lib/_matlab_fn's: a polyshape's Polygon)
            c.draw_polygon(mx, label, _fy)
        elif isinstance(c, Patch):
            fc = c.props["FaceColor"]
            df = _m._dims(c.props["Faces"])
            if len(df) == 2 and 0 not in df and (df[0] > 1 or _m._istext(fc) and _m._text(fc).lower() in ("flat", "interp") or _m._istext(c.props["FaceAlpha"])):
                # (several faces, or colors from color data: each face, flat, in data coordinates)
                faces = _patch_faces(c, lambda x, y, z: (x, _fy(y), 0.0), cmap, clim)
                if faces:
                    mx._add(_Faces([f[1:] for f in faces], thickness=0.5,
                                   alpha=_f(c.props["FaceAlpha"]) if _m._isnumlike(c.props["FaceAlpha"]) else None))
                continue
            col = _hex(_rgbof(fc)) if not (_m._istext(fc) and _m._text(fc) == "none") else None
            xs = _vec(c.props["XData"])
            ys = _vec(c.props["YData"])
            mx.fill(xs, ys, color=col, alpha=_f(c.props["FaceAlpha"]), label=label) if hasattr(mx, "fill") else mx.fill_between(xs, ys, ys, color=col)
        elif isinstance(c, Image):
            _draw_image(c, mx, cmap, clim)
        elif isinstance(c, Quiver):
            _draw_quiver(c, mx, label)
        elif isinstance(c, (Contour, Surface)):
            if isinstance(c, Surface):
                # (seen from above: its faces, flat, in data coordinates)
                faces = _surface_faces(c, lambda x, y, z: (x, _fy(y), 0.0), cmap, clim)
                if faces:
                    mx._add(_Faces([f[1:] for f in faces], thickness=0.5,
                                   alpha=_f(c.props["FaceAlpha"]) if _m._isnumlike(c.props["FaceAlpha"]) else None))
            elif _m._text(c.props["Fill"]) == "on" and _draw_filled(c, mx, cmap, clim):
                pass
            elif _m._text(c.props["Fill"]) == "on":
                Z = _m._mat(c.props["ZData"])
                X, Y = c.props["XData"], c.props["YData"]
                xs, ys = _vec(X), _vec(Y)
                Xg = _m._mat(X) if not _m._isvec(X) else None
                mx.contourf(np.array(sorted(set(xs))) if Xg is not None else np.array(xs), np.array(sorted(set(ys))) if Xg is not None else np.array(ys),
                            Z, levels=_bands(c), cmap=cmap)
            if not isinstance(c, Surface):
                _draw_contour_lines(c, mx, cmap, clim)
        elif isinstance(c, Text):
            p = _vec(c.props["Position"])
            mx.text(p[0], _fy(p[1]), _tex(c, _text_value(c.props["String"])), fontsize=_text_points(c),
                    color=_hex(_rgbof(c.props["Color"])), ha=_m._text(c.props["HorizontalAlignment"]),
                    va=_VA.get(_m._text(c.props["VerticalAlignment"]).lower(), "center"), rotation=_f(c.props["Rotation"]))
        elif hasattr(c, "draw_graph"):  # (a graph's plot, _matlab_fn/graphs_plot.py)
            c.draw_graph(mx, cmap, clim, lambda x, y, z: (x, _fy(y), 0.0))
        elif isinstance(c, ConstantLine):
            col = _hex(_rgbof(c.props["Color"]))
            ls = _m._text(c.props["LineStyle"])
            if _m._text(c.props["InterceptAxis"]) == "x":
                mx.axvline(_f(c.props["Value"]), color=col, linestyle=ls)
            else:
                mx.axhline(_fy(_f(c.props["Value"])), color=col, linestyle=ls)
        elif hasattr(c, "draw"):
            c.draw(ax, mx, "children", label)
    _draw_own(ax, mx, "top")
    _set_title(ax, mx)
    if _text_value(ax.xlabel.props["String"]):
        mx.set_xlabel(_tex(ax.xlabel, _text_value(ax.xlabel.props["String"])), **_sized(ax.xlabel, 10.0))
    if _text_value(ax.ylabel.props["String"]):
        mx.set_ylabel(_tex(ax.ylabel, _text_value(ax.ylabel.props["String"])), **_sized(ax.ylabel, 10.0))
    if _sized(ax, 10.0):
        mx.tick_params(labelsize=_points(ax, 10.0))
    if _m._text(ax.props["XScale"]) == "log":
        mx.set_xscale("log")
    if _m._text(ax.props["YScale"]) == "log":
        mx.set_yscale("log")
    xl = _vec(ax.get_prop("XLim"))
    yl = _vec(ax.get_prop("YLim"))
    # (the axes' own limits, MATLAB's, not the shim's padded ones: whenever there is data to bound)
    if _m._text(ax.props["XLimMode"]) != "auto" or ax.data_range("x") is not None:
        mx.set_xlim(*_log_span(ax, "X", xl))
    if _FLIP:
        mx.set_ylim(-yl[1], -yl[0])
        if _m._text(ax.props["YTickMode"]) != "manual":
            from _graphics import nice_ticks
            ts, _ = nice_ticks(yl[0], yl[1], 6)
            ts = [t for t in ts if yl[0] <= t <= yl[1]]
            mx.set_yticks([-t for t in ts], [_m._text(_m.num2str_(float(t))) for t in ts])
    elif _m._text(ax.props["YLimMode"]) != "auto" or ax.data_range("y") is not None:
        mx.set_ylim(*_log_span(ax, "Y", yl))
    for k, put in (("X", mx.set_xticks), ("Y", mx.set_yticks)):
        # (ticks set, at a chart's bars, or where the labels given go; the others are the renderer's own)
        named = _m._text(ax.props[k + "TickLabelMode"]) == "manual"
        if _m._text(ax.props[k + "TickMode"]) != "manual" and not named and not ax.bar_ticks(k) and "label" not in ax.rulers[k]:
            continue
        at = _vec(ax.get_prop(k + "Tick"))
        labs = _ticklabels(ax.get_prop(k + "TickLabel"))
        at, labs = _shown_ticks(ax, k, at, _cycled(labs, len(at)))
        put([_fy(t) for t in at] if k == "Y" else at, [_tex(ax, l, "TickLabelInterpreter") for l in labs])
    # (x's under the tick labels, farther down when they are turned; y's above the axis)
    below = -(60 if ax.props["XTickLabelRotation"] else 30) / max(1.0, mx._rect[3] * _fig_size(ax.figure())[1])
    for k, x, y, ha, va in (("X", 1.0, below, "right", "top"), ("Y", 0.0, 1.01, "left", "bottom")):
        if ax.props[k + "TickLabelRotation"]:
            mx.tick_params(axis=k.lower(), labelrotation=ax.props[k + "TickLabelRotation"])
        if _second_label(ax, k):
            mx.text(x, y, _second_label(ax, k), transform=mx.transAxes, fontsize=9, color=_INK, ha=ha, va=va)
    ink = _rgbof(ax.get_prop("YColor")) if "YColor" in ax.props else None
    if ink is not None:
        mx.tick_params(axis="y", colors=_hex(ink))
    if getattr(ax, "right_axes", None) is not None and ax.right_axes.valid:
        # (a second y axis at the right: pareto's)
        ax.right_axes.draw_right(mx)
    _draw_line_labels(ax, mx, xl, yl)
    if _m._text(ax.props["XGrid"]) == "on" or _m._text(ax.props["YGrid"]) == "on":
        mx.set_axisbelow(True)  # (MATLAB's Layer 'bottom': under every plot, which are drawn as they were added)
        mx.grid(True)
    if _ratio_set(ax, "DataAspectRatio"):
        _equal(mx, ax)
    elif _ratio_set(ax, "PlotBoxAspectRatio"):
        _plot_box(mx, ax, xl, yl)
    if _m._text(ax.props["Visible"]) == "off":
        mx.axis("off")
    if ax.legend is not None and _m._text(ax.legend.props["Visible"]) == "on" and ax.legend.shown():
        ax.put_legend(mx)
    if getattr(ax, "bubble_legend", None) is not None:
        ax.bubble_legend.draw(mx)
    if ax.colorbar is not None and _m._text(ax.colorbar.props.get("Visible", _m.Char("on"))) == "on":
        # (the shim puts the bar just right of the axes' 82%: room left for its tick labels)
        if not _bar_inside(ax.colorbar):
            fx, fy, fw, fh = mx._rect
            mx._rect = (fx, fy, fw * 0.92, fh)
        _draw_colorbar(ax.colorbar, cmap, clim, mx, mfig)


def _draw_line_labels(ax, mx, xl, yl):
    """the labels of xline and yline's lines, beside them, at the end their alignments say"""
    def at(l, log, f):
        # (the point a fraction f along the limits)
        if log and l[0] > 0:
            return 10.0 ** (math.log10(l[0]) + f * (math.log10(l[1]) - math.log10(l[0])))
        return l[0] + f * (l[1] - l[0])
    xlog, ylog = (_m._text(ax.props[k + "Scale"]) == "log" for k in "XY")
    dl = [-yl[1], -yl[0]] if _FLIP else yl
    for c in _drawn(ax.children):
        if not isinstance(c, ConstantLine) or not c.valid or _m._text(c.props["Visible"]) == "off":
            continue
        t = _text_value(c.props["Label"])
        if not t:
            continue
        h, v = _m._text(c.props["LabelHorizontalAlignment"]).lower(), _m._text(c.props["LabelVerticalAlignment"]).lower()
        p = _f(c.props["Value"])
        kw = {"fontsize": _text_points(c), "color": _INK}
        if _m._text(c.props["InterceptAxis"]) == "x":
            f = 0.0 if xl[1] == xl[0] else (math.log10(p / xl[0]) / math.log10(xl[1] / xl[0]) if xlog and p > 0 and xl[0] > 0 else (p - xl[0]) / (xl[1] - xl[0]))
            x = at(xl, xlog, f + {"right": 0.01, "left": -0.01}.get(h, 0.0))
            y = at(dl, ylog and not _FLIP, {"top": 0.98, "bottom": 0.02}.get(v, 0.5))
            kw.update(ha={"right": "left", "left": "right"}.get(h, "center"), va={"top": "top", "bottom": "bottom"}.get(v, "center"),
                      rotation=0 if _m._text(c.props["LabelOrientation"]).lower() == "horizontal" else 90)
        else:
            q = _fy(p)
            f = 0.0 if dl[1] == dl[0] else (math.log10(q / dl[0]) / math.log10(dl[1] / dl[0]) if ylog and q > 0 and dl[0] > 0 else (q - dl[0]) / (dl[1] - dl[0]))
            x = at(xl, xlog, {"right": 0.99, "left": 0.01}.get(h, 0.5))
            y = at(dl, ylog and not _FLIP, f + {"top": 0.01, "bottom": -0.01}.get(v, 0.0))
            kw.update(ha={"right": "right", "left": "left"}.get(h, "center"), va={"top": "bottom", "bottom": "top"}.get(v, "center"))
        mx.text(x, y, _tex(c, t), **kw)


def _draw_legend(lg, mx):
    t = lg.props["Title"]
    title = _tex(t, _text_value(t.props["String"])) if t is not None else ""
    mx._opts["legend_frame"] = _m._text(lg.props["Box"]) == "on"
    kw = {"title": title} if title else {}
    # (the renderer draws a legend's text 11 pixels high, 7.92 points, at its size 10)
    for h, k in ((lg, "fontsize"), (t if title else None, "title_fontsize")):
        if h is not None and _sized(h, 7.92):
            kw[k] = _points(h, 7.92) / 0.792
    mx.legend(loc=_LOC.get(_m._text(lg.props["Location"]).lower(), "upper right"), **kw)


def _bar_inside(cb):
    return _m._text(cb.props["Location"]).lower() in ("north", "south", "east", "west")


def _draw_colorbar(cb, cmap, clim, mx, mfig):
    side = _m._text(cb.props["Location"]).lower().replace("outside", "")
    side = {"west": "left", "north": "top", "south": "bottom"}.get(side, "right")
    if _bar_inside(cb):
        # (along that edge, inside the axes)
        x, y, w, h = mx.get_position().bounds
        if side in ("left", "right"):
            box, kw = [x + (0.04 if side == "left" else 0.88) * w, y + 0.05 * h, 0.04 * w, 0.9 * h], {}
        else:
            box, kw = [x + 0.05 * w, y + (0.92 if side == "top" else 0.1) * h, 0.9 * w, 0.04 * h], {"orientation": "horizontal"}
        bar = mfig.colorbar(_ColorbarBands(cmap, clim), cax=mfig.add_axes(box), **kw)
    else:
        bar = mfig.colorbar(_ColorbarBands(cmap, clim), ax=mx, **({} if side == "right" else {"location": side}))
    t = cb.props["Label"]
    if t is not None and _text_value(t.props["String"]):
        bar.set_label(_tex(t, _text_value(t.props["String"])), **_sized(t, 10.0))
    if _sized(cb, 10.0):
        bar.ax.tick_params(labelsize=_points(cb, 10.0))
    name = _own_font(cb) or _own_font(cb.parent)
    if name:
        bar.ax._opts["markup"] = _mtex.Markup(name)
    if _m._text(cb.props["Direction"]) == "reverse":
        (bar.ax.invert_yaxis if side in ("left", "right") else bar.ax.invert_xaxis)()
    if _m._text(cb.props["TicksMode"]) == "manual" or _m._text(cb.props["TickLabelsMode"]) == "manual":
        at = _vec(cb.get_prop("Ticks"))
        labs = _ticklabels(cb.get_prop("TickLabels"))
        labs = _cycled(labs, len(at))
        inside = [(t, l) for t, l in zip(at, labs) if clim[0] <= t <= clim[1]]
        bar.set_ticks([t for t, _ in inside], [_tex(cb, l, "TickLabelInterpreter") for _, l in inside])


class _ColorbarBands:
    """what the shim's colorbar draws: the colormap over CLim, as (at most 64) bands, on a linear scale with its own ticks"""
    _linear = True

    def __init__(self, cmap, clim):
        lo, hi = (clim[0], clim[1]) if len(clim) == 2 and clim[1] > clim[0] else (0.0, 1.0)
        m = cmap.M.shape[0]
        k = min(m, 64)
        self.levels = [lo + (hi - lo) * i / k for i in range(k + 1)]
        self._band = [_hex(tuple(cmap.M[min(m - 1, (2 * i + 1) * m // (2 * k))])) for i in range(k)]


def _draw_filled(c, mx, cmap, clim):
    """contourf's bands as one PNG of the bands, sampled finely (Z interpolated
    bilinearly, as the lines are), each band in its lower level's color.
    False when the grid is not rectangular (then the shim draws it)"""
    from _graphics import Image as GImage
    from matplotlib.pyplot import _png_url
    Zm = np.array(_m._mat(c.props["ZData"]).real, dtype=float)
    m, n = Zm.shape
    if m < 2 or n < 2:
        return False
    GX, GY = _grid_xy(c.props["XData"], c.props["YData"], m, n)
    xs, ys = list(GX[0]), [GY[i][0] for i in range(m)]
    if any(GX[i] != xs for i in range(m)) or any(GY[i][j] != ys[i] for i in range(m) for j in range(n)):
        return False
    if xs[0] > xs[-1]:
        xs = xs[::-1]
        Zm = Zm[:, ::-1]
    if ys[0] > ys[-1]:
        ys = ys[::-1]
        Zm = Zm[::-1, :]
    if any(b <= a for a, b in zip(xs, xs[1:])) or any(b <= a for a, b in zip(ys, ys[1:])):
        return False
    W, H = 480, 360
    fx = np.interp(np.linspace(xs[0], xs[-1], W), np.array(xs), np.arange(float(n)))
    fy = np.interp(np.linspace(ys[-1], ys[0], H), np.array(ys), np.arange(float(m)))  # (top row first)
    j0 = np.clip(np.floor(fx), 0, n - 2).astype(int)
    i0 = np.clip(np.floor(fy), 0, m - 2).astype(int)
    tx = (fx - j0).reshape((1, W))
    ty = (fy - i0).reshape((H, 1))
    I0 = np.tile(i0.reshape((H, 1)), (1, W))
    J0 = np.tile(j0.reshape((1, W)), (H, 1))
    V = ((Zm[I0, J0] * (1 - tx) + Zm[I0, J0 + 1] * tx) * (1 - ty) + (Zm[I0 + 1, J0] * (1 - tx) + Zm[I0 + 1, J0 + 1] * tx) * ty)
    L = sorted(set(_vec(c.props["LevelList"])))
    zs = Zm[~np.isnan(Zm)]
    zmin = float(zs.min()) if zs.size else 0.0
    # (band k: above level k-1, below level k; band 0 is below every level and has the data's minimum's color)
    values = [zmin] + L
    lo, hi = (clim[0], clim[1]) if len(clim) == 2 and clim[1] > clim[0] else (0.0, 1.0)
    cm = cmap.M.shape[0]
    palette = []
    for v in values:
        k = min(cm - 1, max(0, int(math.floor((v - lo) / (hi - lo) * cm))))
        palette.append(tuple(max(0, min(255, int(round(float(t) * 255)))) for t in cmap.M[k]) + (255,))
    palette.append((255, 255, 255, 0))
    idx = np.digitize(V, np.array(L)) if L else np.zeros(V.shape, dtype=int)
    idx = np.where(np.isnan(V), len(values), idx).astype(np.uint8)
    y0, y1 = _fy(ys[0]), _fy(ys[-1])
    if _FLIP:
        idx = idx[::-1]
    mx._add(GImage(_png_url(np.array(idx), palette), xs[0], xs[-1], min(y0, y1), max(y0, y1),
                   what="filled contours, %d levels" % len(L), pixelated=True))
    return True


def _draw_contour_lines(c, mx, cmap, clim):
    """contour's lines, in their level's colormap color (LineColor 'flat') or LineColor;
    with ShowText on, each line's level written at its middle"""
    lc = c.props["LineColor"]
    if _m._istext(lc) and _m._text(lc).lower() == "none":
        return
    fixed = _rgbof(lc)
    ls = _m._text(c.props["LineStyle"])
    show = _m._text(c.props["ShowText"]) == "on"
    only = _vec(c.props["TextList"])
    lo, hi = (clim[0], clim[1]) if len(clim) == 2 and clim[1] > clim[0] else (0.0, 1.0)
    for L, xs, ys in c.lines():
        col = _hex(fixed) if fixed is not None else cmap._color((L - lo) / (hi - lo) if hi > lo else 0.5)
        mx.plot(xs, [_fy(y) for y in ys], color=col, linestyle=ls if ls != "none" else "-", linewidth=_lw(c.props["LineWidth"]))
        if show and len(xs) > 1 and (not only or any(abs(L - t) <= 1e-9 * max(1.0, abs(t)) for t in only)):
            k = len(xs) // 2
            mx.text(xs[k], _fy(ys[k]), _m._text(_m.num2str_(float(L))), fontsize=8, color="#000000", ha="center")


def _bands(c):
    """the filled bands' edges: the contour levels, widened to the data's range"""
    zs = [v for v in _vec(c.props["ZData"]) if v == v]
    lo, hi = min(zs), max(zs)
    L = sorted(set(_vec(c.props["LevelList"]))) if isinstance(c, Contour) and not isinstance(c, Surface) else []
    if len(L) < 2:
        a, b = _nice_limits(lo, hi)
        L = [a + k * (b - a) / 10 for k in range(11)]
    if L[0] > lo:
        L.insert(0, lo)
    if L[-1] < hi:
        L.append(hi)
    return L


_VA = {"middle": "center", "top": "top", "cap": "top", "bottom": "bottom", "baseline": "baseline"}
_LOC = {"northeast": "upper right", "northwest": "upper left", "southeast": "lower right", "southwest": "lower left",
        "north": "upper center", "south": "lower center", "east": "center right", "west": "center left", "best": "best",
        "northeastoutside": "upper right", "eastoutside": "center right"}


def _cycled(labels, n):
    """n tick labels: given fewer, they repeat, as the pages of axes and colorbars say; given none, there are none"""
    return [labels[i % len(labels)] for i in range(n)] if labels else [""] * n


def _ticklabels(v):
    if type(v) is _m.Cell:
        return [_m._text(e) for e in v.a]
    if type(v) is _m.StrArr:
        return list(v.a)
    if type(v) is _m.Char:
        return [r.strip() for r in v.rows()] if _m._dims(v)[0] > 1 else v.text().split("|")
    return [_m._text(_m.num2str_(float(x))) for x in _vec(v)]


def _rgbof(v):
    if _m._istext(v):
        t = _m._text(v).lower()
        if t in ("none", "auto", "flat", "interp"):
            return None
        return _color(v)
    c = _vec(v)
    return tuple(c[:3]) if len(c) >= 3 else None


# (the edge MATLAB's bars and histograms are drawn with: 0.8 SVG units, in
# points as pyplot's bar takes it, whose own default is matplotlib's 1 point)
_BAR_EDGE = 0.8 / (100 / 72)


def _lw(v):
    # (MATLAB's line widths are points on a 96-dpi screen; matplotlib's look thinner)
    return 0.5 + _f(v)


_FLIP = False


def _fy(y):
    return -y if _FLIP else y


def _draw_line(c, mx, label, stairs=False, xy=None):
    """(xy: the points to draw instead of the data's, projected from 3-D)"""
    xs, ys = xy if xy is not None else (_vec(c.props["XData"]), [_fy(y) for y in _vec(c.props["YData"])])
    col = _hex(_rgbof(c.props["Color"]))
    ls = _m._text(c.props["LineStyle"])
    marker = _mpl_marker(_m._text(c.props["Marker"]))
    kw = {"color": col, "linewidth": _lw(c.props["LineWidth"]), "markersize": _f(c.props["MarkerSize"])}
    if label:
        kw["label"] = label
    if stairs:
        sx, sy = [], []
        for k in range(len(xs)):
            if k:
                sx.append(xs[k])
                sy.append(ys[k - 1])
            sx.append(xs[k])
            sy.append(ys[k])
        xs, ys = sx, sy
    if ls == "none":
        mx.plot(xs, ys, linestyle="none", marker=marker or "o", **kw)
    else:
        if marker:
            kw["marker"] = marker
        mx.plot(xs, ys, linestyle=ls, **kw)


def _draw_scatter(c, mx, label, cmap, clim, xy=None):
    if hasattr(c, "draw_bubbles"):  # (a bubble chart: _matlab_fn/graphics_bubble.py)
        return c.draw_bubbles(mx, label, cmap, clim, xy)
    xs, ys = xy if xy is not None else (_vec(c.props["XData"]), [_fy(y) for y in _vec(c.props["YData"])])
    sz = c.props["SizeData"]
    s = _vec(sz) if _m._numel(sz) > 1 else _f(sz)
    cd = c.props["CData"]
    kw = {"s": s, "marker": _mpl_marker(_m._text(c.props["Marker"])) or "o"}
    if label:
        kw["label"] = label
    if _m._numel(cd) == 3 and not (_m._numel(cd) == len(xs) and len(xs) == 3 and _m._dims(cd)[1] != 3):
        kw["color"] = _hex(_rgbof(cd))
    elif _m._isvec(cd) and _m._numel(cd) == len(xs):
        lo, hi = (clim[0], clim[1])
        vals = _vec(cd)
        lo, hi = min(vals), max(vals)
        kw["c"] = [cmap._color((v - lo) / (hi - lo) if hi > lo else 0.5) for v in vals]
    else:
        M = _m._mat(cd)
        kw["c"] = [_hex(tuple(r)) for r in M]
    a = c.props["MarkerFaceAlpha"]
    if _m._istext(a):
        D = np.asarray(_m._mat(c.props["AlphaData"])).reshape(-1)
        o = _alphas(c, D).tolist() if D.size in (1, len(xs)) else [0.0]
        kw["alpha"] = o * len(xs) if len(o) == 1 else o
    elif not _m._istext(c.props["MarkerEdgeAlpha"]) and _f(a) == _f(c.props["MarkerEdgeAlpha"]) < 1:
        # (one opacity for a marker's face and edge: the renderer has no other)
        kw["alpha"] = _f(a)
    mx.scatter(xs, ys, **kw)


def _bar_geometry(c):
    """(centers, widths, bottoms, tops) of a Bar's bars: grouped side by side,
    or stacked on the series before it.  A group of n bars takes 0.8 of the
    spacing, as one bar does (10% of it on each side), in n equal slots, each
    bar BarWidth of its slot, so that at BarWidth 1 a group's bars touch, as
    documented.  MATLAB documents GroupWidth (the fraction of the space a
    group takes, GroupWidthMode "auto" by default) but not how its auto mode
    chooses the value; Sagebrush always uses 0.8, and MATLAB's groups are
    narrower: Sagebrush's rule, not MATLAB's"""
    xs = _vec(c.props["XData"])
    ys = _vec(c.props["YData"])
    w = _f(c.props["BarWidth"])
    k = int(_f(c.props["GroupIndex"])) - 1
    n = int(_f(c.props["GroupCount"]))
    step = min((b - a for a, b in zip(xs, xs[1:])), default=1.0) or 1.0
    style = getattr(c, "style", "grouped")
    base = _f(c.props["BaseValue"])
    bottoms = [base] * len(xs)
    if n > 1 and style == "stacked":
        for o in c.parent.kids("c") if c.parent is not None else []:
            if isinstance(o, Bar) and o.valid and getattr(o, "style", "") == "stacked" and getattr(o, "series", None) is getattr(c, "series", None) \
                    and int(_f(o.props["GroupIndex"])) - 1 < k:
                for i, v in enumerate(_vec(o.props["YData"])[:len(xs)]):
                    bottoms[i] += v - base
        return xs, [w * step] * len(xs), bottoms, [b + y - base for b, y in zip(bottoms, ys)]
    if n > 1 and style == "grouped":
        gw = 0.8 * step
        return [x - gw / 2 + (k + 0.5) * gw / n for x in xs], [w * gw / n] * len(xs), bottoms, ys
    return xs, [w * step] * len(xs), bottoms, ys


def _draw_stem(c, mx, label):
    # Keep the stems together and the legend on their markers. Axes.stem
    # adds Matplotlib's own baseline in a separate cycle color.
    from _graphics import Line as GLine, Points
    col = _hex(_rgbof(c.props["Color"]))
    xs, ys = _vec(c.props["XData"]), _vec(c.props["YData"])
    sx, sy = [], []
    base = _f(c.props["BaseValue"])
    line = c.get_prop("BaseLine").props
    color = _hex(_rgbof(line["Color"]))
    if _m._text(c.props["ShowBaseLine"]) == "on" and color and _m._text(line["LineStyle"]) != "none" \
            and (base > 0 or _m._text(c.parent.props["YScale"]) != "log"):
        mx.axhline(_fy(base), color=color, linestyle=_m._text(line["LineStyle"]), linewidth=_f(line["LineWidth"]))
    for x, y in zip(xs, ys):
        sx += [x, x, None]
        sy += [_fy(base), _fy(y), None]
    mx._add(GLine(sx, sy, color=col, thickness=1.2, legend_role="none"))
    mx._add(Points(xs, [_fy(y) for y in ys], color=col, marker="o", size=4, label=label, legend_role="container"))


def _draw_errorbar(c, mx, label):
    """the error bars (with caps a fraction of the data's span wide), then the line"""
    from _graphics import Line as GLine
    col = _hex(_rgbof(c.props["Color"]))
    xs, ys = _vec(c.props["XData"]), _vec(c.props["YData"])
    sx = (max(xs) - min(xs)) if xs else 1.0
    sy = (max(ys) - min(ys)) if ys else 1.0
    segx, segy = [], []
    for axis, (cap_span, horizontal) in (("Y", (sx, False)), ("X", (sy, True))):
        lo, hi = _vec(c.props[axis + "NegativeDelta"]), _vec(c.props[axis + "PositiveDelta"])
        if not lo and not hi:
            continue
        cap = 0.012 * (cap_span or 1.0)
        for i, (x, y) in enumerate(zip(xs, ys)):
            a = lo[i] if i < len(lo) else (lo[0] if len(lo) == 1 else 0.0)
            b = hi[i] if i < len(hi) else (hi[0] if len(hi) == 1 else 0.0)
            if horizontal:
                segx += [x - a, x + b, None, x - a, x - a, None, x + b, x + b, None]
                segy += [_fy(y), _fy(y), None, _fy(y) - cap, _fy(y) + cap, None, _fy(y) - cap, _fy(y) + cap, None]
            else:
                segx += [x, x, None, x - cap, x + cap, None, x - cap, x + cap, None]
                segy += [_fy(y - a), _fy(y + b), None, _fy(y - a), _fy(y - a), None, _fy(y + b), _fy(y + b), None]
    if segx:
        # (1.2 at the default LineWidth of 0.5)
        mx._add(GLine(segx, segy, color=col, thickness=0.7 + _f(c.props["LineWidth"])))
    _draw_line(c, mx, label)


def _draw_quiver(c, mx, label):
    """each arrow a line with a two-stroke head (MaxHeadSize of its length)"""
    if hasattr(c, "draw3d"):  # (quiver3's arrows, seen from above)
        return c.draw3d(mx, lambda x, y, z: (x, _fy(y), 0.0), None, None, label)
    from _graphics import Line as GLine
    col = _hex(_rgbof(c.props["Color"]))
    hs = _f(c.props["MaxHeadSize"])
    sx, sy = [], []
    for x, y, u, v in zip(_vec(c.props["XData"]), _vec(c.props["YData"]), _vec(c.props["UData"]), _vec(c.props["VData"])):
        if u != u or v != v:
            continue
        u, v = u * c.scale, v * c.scale
        x2, y2 = x + u, y + v
        sx += [x, x2, None]
        sy += [_fy(y), _fy(y2), None]
        for ang in (0.35, -0.35):
            ca, sa = math.cos(ang), math.sin(ang)
            hx, hy = -u * hs, -v * hs
            sx += [x2, x2 + ca * hx - sa * hy, None]
            sy += [_fy(y2), _fy(y2 + sa * hx + ca * hy), None]
    if sx:
        mx._add(GLine(sx, sy, color=col, thickness=1.0, label=label))


def _draw_bar(c, mx, label):
    offs, widths, bottoms, tops = _bar_geometry(c)
    col = _hex(_rgbof(c.props["FaceColor"]))
    kw = {"color": col}
    if _f(c.props["FaceAlpha"]) < 1:
        kw["alpha"] = _f(c.props["FaceAlpha"])
    if label:
        kw["label"] = label
    heights = [t - b for b, t in zip(bottoms, tops)]
    width = widths[0] if widths else 0.8
    names = _ticklabels(c.props["Labels"]) if _m._numel(c.props["Labels"]) else []
    flat = _m._text(c.props["Horizontal"]) == "on"
    gap = 0.015 * (max(tops + bottoms) - min(tops + bottoms)) if names and tops else 0.0
    for x, b, t, name in zip(offs, bottoms, tops, names):
        # (just past each bar's end)
        up = t >= b
        t += gap if up else -gap
        mx.text(t if flat else x, x if flat else t, _tex(c, name), fontsize=_points(c, 10), color=_INK,
                ha=("left" if up else "right") if flat else "center", va="center" if flat else "bottom" if up else "top")
    if flat:
        mx.barh(offs, heights, height=width, left=bottoms, **kw)
    else:
        mx.bar(offs, heights, width=width, bottom=bottoms, edgecolor="#000000", linewidth=_BAR_EDGE, **kw)


def _draw_image(c, mx, cmap, clim):
    """an image as one PNG: indexed through the colormap, or true color (m-by-n-by-3)"""
    from _graphics import Image as GImage
    from matplotlib.pyplot import _png_url
    C = c.props["CData"]
    d = _m._dims(C)
    nr, nc = d[0], d[1]
    A = _m._farr(C).real
    if len(d) == 3 and d[2] == 3:
        scale = 255.0 if _m.class_(C) == "uint8" else (65535.0 if _m.class_(C) == "uint16" else 1.0)
        # (stored with the axes reversed: A[channel, column, row])
        px = np.zeros((nr, nc, 4), dtype=np.uint8)
        for ch in range(3):
            px[:, :, ch] = np.clip(np.round(np.ascontiguousarray(A[ch].T) / scale * 255), 0, 255).astype(np.uint8)
        px[:, :, 3] = 255
        url = _png_url(px)
    else:
        M = np.array(A.T)
        m = cmap.M.shape[0]
        if _m._text(c.props["CDataMapping"]) == "scaled":
            lo, hi = clim
            k = np.floor((M - lo) / (hi - lo) * m) if hi > lo else np.zeros(M.shape)
        else:
            k = np.floor(M) - 1
        k = np.where(np.isnan(M), 0, np.clip(k, 0, m - 1)).astype(np.uint8)
        palette = []
        for r in cmap.M:
            palette.append(tuple(max(0, min(255, int(round(float(v) * 255)))) for v in r) + (255,))
        url = _png_url(k, palette)
        px = np.array(palette, dtype=np.uint8)[k]
    D = np.asarray(_m._mat(c.props["AlphaData"]))
    if D.size == 1 and _m._numel(C) != 1:
        D = np.broadcast_to(D.reshape(1, 1), (nr, nc))
    # (alpha data of another size draws nothing)
    o = _alphas(c, D) if D.shape == (nr, nc) else np.zeros((nr, nc))
    if (o < 1).any():
        px = np.array(px)
        px[:, :, 3] = np.round(o * 255).astype(np.uint8)
        url = _png_url(px)
    # (the first column at the first x edge and the first row at the first y edge, wherever the axes' directions put
    # them: descending XData or YData turn the picture, and so does axis xy, row 1 then at the bottom)
    x0, x1 = c.edges("x")
    y0, y1 = (_fy(e) for e in c.edges("y"))
    mx._add(GImage(url, min(x0, x1), max(x0, x1), min(y0, y1), max(y0, y1), what="image %d by %d" % (nr, nc), pixelated=True,
                   first_col_x=x0, first_row_y=y0))


# ------------------------------------------------------------------ 3-D: MATLAB's view, drawn in 2-D


def _viewmtx(az, el):
    """MATLAB's orthographic view (az from the negative y axis, el above the x-y plane):
    rows give the screen's x, its y, and the depth toward the viewer"""
    a, e = math.radians(az), math.radians(el)
    return ((math.cos(a), math.sin(a), 0.0),
            (-math.sin(e) * math.sin(a), math.sin(e) * math.cos(a), math.cos(e)),
            (math.cos(e) * math.sin(a), -math.cos(e) * math.cos(a), math.sin(e)))


# (the automatic camera's distance, in lengths of a plot box that is a cube: 5 times its diagonal.  Derived here from the
# default view angle that the axes page gives, 6.6086 degrees, the smallest that shows a square of side 1 from in front:
# 0.5 / tan(6.6086 / 2) = 8.660)
_CAMERA_DISTANCE = 5 * math.sqrt(3)
_CAMERA_NEAR = 1e-3


def _cross(a, b):
    return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]


class _Proj:
    """data (x, y, z) to (screen x, screen y, depth): the limits' box scaled to the plot
    box (a cube, or the data's proportions with axis equal), then viewed by the axes' camera"""

    def __init__(self, ax):
        self.lim = [_log_span(ax, k, _vec(ax.get_prop(k + "Lim"))) for k in "XYZ"]
        self.log = [_m._text(ax.props[k + "Scale"]) == "log" for k in "XYZ"]
        # (where the limits are along each axis: on a log axis, by decades)
        self.ends = [[math.log10(t) for t in l] if g else l for l, g in zip(self.lim, self.log)]
        spans = [(l[1] - l[0]) or 1.0 for l in self.ends]
        if _m._text(ax.props["DataAspectRatioMode"]) == "manual":
            d = _vec(ax.props.get("DataAspectRatio", _colvec([1.0, 1.0, 1.0])))
            if len(d) != 3:
                d = [1.0, 1.0, 1.0]
            u = [spans[i] / d[i] for i in range(3)]
            self.size = [t / max(u) for t in u]
        else:
            pb = _vec(ax.props.get("PlotBoxAspectRatio", _colvec([1.0, 1.0, 1.0])))
            self.size = [t / max(pb) for t in pb] if len(pb) == 3 and max(pb) > 0 else [1.0, 1.0, 1.0]
        self.spans = spans
        # (an axis whose direction is 'reverse' runs the other way through the box)
        self.sign = [-1.0 if _m._text(ax.props.get(k + "Dir", _m.Char("normal"))) == "reverse" else 1.0 for k in "XYZ"]
        v = _vec(ax.props["View"])
        self.T = _viewmtx(v[0], v[1])
        # the camera, in the plot box's units from its center: the target (at), the distance from it (d), T[2] toward the camera
        self.at, self.d, self.deep = [0.0, 0.0, 0.0], _CAMERA_DISTANCE, _m._text(ax.props["Projection"]) == "perspective"
        self.set_angle = ax.props.get("CameraViewAngle")
        P, C, U = (ax.props.get(k) for k in _CAMERA_NAMES[:3])
        # (as before the camera functions unless one of them, or axis vis3d, had a part in it)
        self.moved = self.deep or any(t is not None for t in (P, C, U, self.set_angle))
        if C is not None:
            self.at = self.box(_vec(C))
        if P is None and U is None:
            return
        f = list(self.T[2])
        if P is not None:
            e = self.box(_vec(P))
            e = [e[i] - self.at[i] for i in range(3)]
            self.d = math.sqrt(sum(t * t for t in e))
            if self.d > 0:
                f = [t / self.d for t in e]
        flat = v[1] == 90 and v[0] % 360 == 0
        ups = [self.box(_vec(U), 0)] if U is not None else [[0.0, 1.0, 0.0]] if flat and P is None else []
        for up in ups + [[0.0, 0.0, 1.0], [0.0, 1.0, 0.0]]:
            q = math.sqrt(sum(t * t for t in up)) or 1.0
            x = _cross([t / q for t in up], f)
            r = math.sqrt(sum(t * t for t in x))
            # (an up direction along the line of sight has no part in it: the next one)
            if r > 1e-12:
                x = [t / r for t in x]
                self.T = (tuple(x), tuple(_cross(f, x)), tuple(f))
                break

    def box(self, p, point=1):
        """a point (point=0: a direction) of the data in the plot box's units"""
        if any(self.log):
            if not point:
                raise _m._err("CameraUpVector with a logarithmic axis is not supported in Sagebrush.")
            # (nothing at or below 0 is shown on a log axis)
            p = [(math.log10(t) if t > 0 else math.nan) if g else t for t, g in zip(p, self.log)]
        u = [(p[i] - self.ends[i][0]) / self.spans[i] - 0.5 if point else p[i] / self.spans[i] for i in range(3)]
        return [u[i] * self.size[i] * self.sign[i] for i in range(3)]

    def data(self, u, point=1):
        p = [u[i] / self.size[i] * self.sign[i] * self.spans[i] + point * (self.ends[i][0] + self.ends[i][1]) / 2 for i in range(3)]
        return [10.0 ** t if g else t for t, g in zip(p, self.log)]

    def eye(self):
        return [self.at[i] + self.d * self.T[2][i] for i in range(3)]

    def turned(self, d):
        """a direction of the data in the view's frame"""
        u = self.box(d, 0)
        return [sum(t[i] * u[i] for i in range(3)) for t in self.T]

    def reach(self, corners=None):
        """how far from the target the scene (corners: points in the box's units; by default the plot box) goes on the
        screen, in the plane of the target; inf when some of it is beside or behind a perspective's camera"""
        out = 0.0
        for c in corners or [[sx * self.size[0] / 2, sy * self.size[1] / 2, sz * self.size[2] / 2]
                             for sx in (-1, 1) for sy in (-1, 1) for sz in (-1, 1)]:
            x, y, z = (sum(t[i] * (c[i] - self.at[i]) for i in range(3)) for t in self.T)
            far = 1.0 if not self.deep else (self.d - z) / self.d if self.d > z else 0.0
            out = max(out, max(abs(x), abs(y)) / far if far > 1e-9 else math.inf)
        return out

    def angle(self):
        """the view angle in degrees: the one set, or the smallest that shows the whole plot box"""
        if self.set_angle is not None:
            return self.set_angle
        r = self.reach()
        # (inside a perspective's scene no angle shows it all: a wide one)
        return 2 * math.degrees(math.atan2(r, self.d)) if math.isfinite(r) else 160.0

    def half(self):
        """half the height that the camera sees in the target's plane"""
        return self.d * math.tan(math.radians(self.angle()) / 2) if self.d > 0 else self.reach()

    def flat(self, q):
        """a projected point without its foreshortening, for normals"""
        s = (self.d - q[2]) / self.d if self.deep else 1.0
        return (q[0] * s, q[1] * s, q[2])

    def segment(self, p, q):
        """a line's two ends on the screen, cut where it passes a perspective's camera; None when nothing is before it"""
        if self.deep:
            za, zb = (sum(self.T[2][i] * (u[i] - self.at[i]) for i in range(3)) for u in (self.box(p), self.box(q)))
            top = self.d - 2 * _CAMERA_NEAR
            if min(za, zb) >= top:
                return None
            if max(za, zb) > top:
                t = (top - za) / (zb - za)
                m = [p[i] + t * (q[i] - p[i]) for i in range(3)]
                p, q = (m, q) if za > zb else (p, m)
        return self(*p), self(*q)

    def __call__(self, x, y, z):
        u = self.box((x, y, z))
        u = [u[i] - self.at[i] for i in range(3)]
        T = self.T
        if self.deep:
            x, y, z = (t[0] * u[0] + t[1] * u[1] + t[2] * u[2] for t in T)
            # (a point beside or behind the camera isn't seen)
            s = self.d / (self.d - z) if self.d - z > _CAMERA_NEAR else math.nan
            return x * s, y * s, z
        return (T[0][0] * u[0] + T[0][1] * u[1] + T[0][2] * u[2],
                T[1][0] * u[0] + T[1][1] * u[1] + T[1][2] * u[2],
                T[2][0] * u[0] + T[2][1] * u[1] + T[2][2] * u[2])


def _decades(lo, hi):
    """the powers of 10 in [lo, hi], at most ten, evenly thinned; none for limits that aren't positive"""
    if not (0 < lo < hi) or math.isinf(hi):
        return []
    a, b = math.ceil(math.log10(lo) - 1e-9), math.floor(math.log10(hi) + 1e-9)
    step = max(1, -(-(b - a + 1) // 10))
    return list(range(a, b + 1, step))


def _tick_values(lo, hi, ticint=5):
    """round tick values in [lo, hi], with the axes' tick step (_nice_limits)"""
    if not hi > lo:
        return [lo]
    raw = (hi - lo) / ticint
    b = math.floor(math.log10(raw))
    x = raw / 10.0 ** b
    step = (1 if x < math.sqrt(2) else 2 if x < math.sqrt(10) else 5 if x < math.sqrt(50) else 10) * 10.0 ** b
    k = math.ceil(lo / step - 1e-9)
    out = []
    while k * step <= hi + step * 1e-9:
        out.append(float("%.12g" % (k * step)) + 0.0)
        k += 1
    return out


from _graphics import Primitive as _Primitive, _fmt as _gfmt, _esc as _gesc, InlineFigure as _InlineFigure


class _Faces(_Primitive):
    """surface faces, drawn in the order given (far to near): [(points, fill, edge)], or (points, None, edge, True)
    for an open line (a patch face cut by NaN corners: its edges only, not closed); a fifth item is the face's opacity
    (None: alpha), a sixth its edge's width"""
    kind = "polygon"

    def __init__(self, faces, what="surface", thickness=0.6, alpha=None, dash=None, edge_alpha=None):
        _Primitive.__init__(self)
        self.dash = dash
        self.edge_alpha = edge_alpha
        self.faces = faces
        self.what = what
        self.thickness = thickness
        self.alpha = alpha

    def bbox(self):
        xs = [p[0] for f in self.faces for p in f[0]]
        ys = [p[1] for f in self.faces for p in f[0]]
        return (min(xs), max(xs), min(ys), max(ys)) if xs else None

    def svg(self, P):
        out = []
        op = ' fill-opacity="%s"' % _gfmt(self.alpha) if self.alpha is not None and self.alpha < 1 else ""
        same = op
        for f in self.faces:
            pts, fill, edge = f[:3]
            op = same if len(f) < 5 or f[4] is None else ' fill-opacity="%s"' % _gfmt(f[4]) if f[4] < 1 else ""
            q = [P.map(x, y) for x, y in pts]
            if any(t is None for t in q):
                continue
            d = "M" + "L".join(_gfmt(x) + " " + _gfmt(y) for x, y in q) + ("" if len(f) > 3 and f[3] else "Z")
            # (a face without edges is stroked in its own color: no seams between faces)
            stroke = edge or (fill if not op else None)
            out.append('<path d="%s" fill="%s"%s%s%s/>' % (
                d, _gesc(fill or "none"), op,
                ' stroke="%s" stroke-width="%s" stroke-linejoin="round"' % (_gesc(stroke), _gfmt((f[5] if len(f) > 5 else self.thickness) if edge else 0.5)) if stroke else "",
                (' stroke-dasharray="%s"' % self.dash if self.dash and edge else "")
                + (' stroke-opacity="%s"' % _gfmt(self.edge_alpha) if self.edge_alpha is not None and edge else "")))
        return "".join(out)

    def describe(self):
        return "%s of %d faces" % (self.what, len(self.faces))


class _LegendSwatch(_Primitive):
    """a legend entry alone, nothing drawn in the axes: a 3-D surface's swatch"""
    kind = "polygon"

    def __init__(self, label, fill, edge):
        _Primitive.__init__(self, label=label, color=fill or "none", legend_edge=edge)

    def bbox(self):
        return None

    def svg(self, P):
        return ""

    def describe(self):
        return 'legend entry "%s"' % self.options["label"]


def _surface_swatch(c, cmap, clim):
    """a surface's legend colors (fill, edge): its FaceColor and EdgeColor, colormapped
    ones ('flat', 'interp') at the middle of CLim, as Octave's legend draws them"""
    pal = _palette(cmap)
    lo, hi = (clim[0], clim[1]) if len(clim) == 2 else (0.0, 1.0)
    # (a surface of one color value has that color: a ribbon's, a bar series')
    r = c.crange() if isinstance(c, Surface) else None
    mid = pal[_cindex(r[0] if r is not None and r[0] == r[1] else (lo + hi) / 2, lo, hi, len(pal))]

    def one(v):
        mode = _m._text(v).lower() if _m._istext(v) else None
        if mode in ("flat", "interp", "texturemap"):
            return mid
        return None if mode == "none" else _hex(_rgbof(v))
    return one(c.props.get("FaceColor", _m.Char("none"))), one(c.props.get("EdgeColor", c.props.get("LineColor")))


def _palette(cmap):
    return [_hex(tuple(r)) for r in cmap.M]


def _cindex(v, lo, hi, m):
    if v != v:
        return None
    return min(m - 1, max(0, int(math.floor((v - lo) / (hi - lo) * m)))) if hi > lo else m // 2


def _surface_faces(c, proj, cmap, clim, shade=None):
    """a Surface's faces as (depth, points, fill, edge): its grid's quadrilaterals,
    colored as FaceColor and EdgeColor say ('flat': the face's first vertex's CData,
    'interp': their mean, approximately), lit by shade"""
    Zm = _m._mat(c.props["ZData"])
    m, n = Zm.shape
    if m < 2 or n < 2:
        return []
    z = Zm.real.tolist() if Zm.dtype.kind == "c" else Zm.tolist()
    GX, GY = _grid_xy(c.props["XData"], c.props["YData"], m, n)
    C = c.props.get("CData")
    cz = _m._mat(C).tolist() if C is not None and _m._numel(C) == m * n else z
    pal = _palette(cmap)
    lo, hi = (clim[0], clim[1]) if len(clim) == 2 else (0.0, 1.0)
    fc, ec = c.props["FaceColor"], c.props["EdgeColor"]
    fmode = _m._text(fc).lower() if _m._istext(fc) else None
    emode = _m._text(ec).lower() if _m._istext(ec) else None
    ffix = None if fmode in ("flat", "interp", "none", "texturemap") else _hex(_rgbof(fc))
    efix = None if emode in ("flat", "interp", "none") else _hex(_rgbof(ec))
    P = [[proj(GX[i][j], GY[i][j], z[i][j]) for j in range(n)] for i in range(m)]
    alphas = _surface_alphas(c, m, n)
    out = []
    for i in range(m - 1):
        for j in range(n - 1):
            vs = (P[i][j], P[i][j + 1], P[i + 1][j + 1], P[i + 1][j])
            if any(v[0] != v[0] or v[1] != v[1] for v in vs):
                continue
            if fmode == "interp" or emode == "interp":
                cv = (cz[i][j] + cz[i][j + 1] + cz[i + 1][j + 1] + cz[i + 1][j]) / 4
            else:
                cv = cz[i][j]
            k = _cindex(cv, lo, hi, len(pal))
            col = pal[k] if k is not None else None
            fill = col if fmode in ("flat", "interp", "texturemap") else ffix
            edge = col if emode in ("flat", "interp") else efix
            if fill is None and edge is None:
                continue
            if shade is not None and fill is not None:
                # (the normal: the cross product of the quadrilateral's diagonals, in the view's frame)
                seen, vs = vs, [proj.flat(v) for v in vs]
                nrm = [(vs[2][(k + 1) % 3] - vs[0][(k + 1) % 3]) * (vs[3][(k + 2) % 3] - vs[1][(k + 2) % 3])
                       - (vs[2][(k + 2) % 3] - vs[0][(k + 2) % 3]) * (vs[3][(k + 1) % 3] - vs[1][(k + 1) % 3]) for k in range(3)]
                fill = _hex(shade(tuple(int(fill[i:i + 2], 16) / 255 for i in (1, 3, 5)), nrm))
                vs = seen
            out.append(((vs[0][2] + vs[1][2] + vs[2][2] + vs[3][2]) / 4, [(v[0], v[1]) for v in vs], fill, edge)
                       + ((False, alphas[i][j]) if alphas is not None else ()))
    return out


def _wide(c, faces):
    """_surface_faces' faces with the surface's LineWidth, where it isn't the default"""
    w = _f(c.props.get("LineWidth", 0.5))
    return faces if w == 0.5 else [f[:4] + (False, f[5] if len(f) > 5 else None, 0.1 + w) for f in faces]


def _patch_colors(c, which, cmap, clim, nf, nv, rows):
    """a patch's face (which: "Face") or edge colors: (mode, colors, per_face), mode None (not drawn), "fixed"
    (colors one RGB), "flat" or "interp", colors an RGB for each face (per_face) or for each of the used vertices
    (rows), from its FaceColor or EdgeColor and FaceVertexCData (colormapped values, or RGB rows)"""
    v = c.props[which + "Color"]
    mode = _m._text(v).lower() if _m._istext(v) else None
    if mode == "none":
        return None, None, False
    if mode not in ("flat", "interp"):
        return "fixed", _rgbof(v), False
    D = c.props["FaceVertexCData"]
    d = _m._dims(D)
    if len(d) != 2 or d[0] not in (nf, nv) or d[1] not in (1, 3) or not _m._isnumlike(D):
        # (no usable color data: MATLAB draws nothing)
        return None, None, False
    # (a color each face, or each vertex: only the used vertices' rows)
    C = _value_rows(D, np.arange(nf) if d[0] == nf and (mode == "flat" or d[0] != nv) else rows)
    if C.shape[1] == 3:
        rgb = [tuple(min(1.0, max(0.0, t)) for t in r) for r in C.tolist()]
    else:
        M = cmap.M
        if _m._text(c.props["CDataMapping"]) == "direct":
            rgb = [tuple(M[min(len(M) - 1, max(0, int(math.floor(t)) - 1))]) if t == t else None for t in C[:, 0].tolist()]
        else:
            lo, hi = (clim[0], clim[1]) if len(clim) == 2 else (0.0, 1.0)
            rgb = [tuple(M[k]) if k is not None else None for k in (_cindex(t, lo, hi, len(M)) for t in C[:, 0].tolist())]
    # (a color each face when there is one each face; with as many faces as vertices, each face's for 'flat')
    return mode, rgb, d[0] == nf and (mode == "flat" or d[0] != nv)


def _lights(ax):
    """the axes' visible lights' directions in data units (toward the light) and colors"""
    out = []
    lim = [_vec(ax.get_prop(k + "Lim")) for k in "XYZ"]
    mid = [(l[0] + l[1]) / 2 for l in lim]
    for c in _drawn(ax.children):
        if isinstance(c, Light) and c.valid and _m._text(c.props["Visible"]) != "off":
            p = (_vec(c.props["Position"]) + [0.0, 0.0, 0.0])[:3]
            d = [p[i] - mid[i] for i in range(3)] if _m._text(c.props["Style"]) == "local" else p
            out.append((d, _rgbof(c.props["Color"]) or (1.0, 1.0, 1.0)))
    return out


def _shader(ax, proj, c):
    """a function (rgb, normal in the view's frame) -> lit rgb for c's faces, or None when it is unlit (no
    lights, or FaceLighting none): ambient, diffuse and specular light (MATLAB's reflectance model), the face
    turned toward the viewer when BackFaceLighting is reverselit (the default)"""
    lights = _lights(ax)
    if not lights or _m._text(c.props.get("FaceLighting", _m.Char("flat"))).lower() == "none":
        return None
    if any(proj.log):
        raise _m._err("Lights in an axes with a logarithmic axis are not supported in Sagebrush.")
    dirs = []
    for d, col in lights:
        v = proj.turned(d)
        r = math.sqrt(sum(t * t for t in v)) or 1.0
        dirs.append(([t / r for t in v], col))
    ka, kd, ks = (float(_f(c.props.get(k, dv))) for k, dv in (("AmbientStrength", 0.3), ("DiffuseStrength", 0.6), ("SpecularStrength", 0.9)))
    ne = float(_f(c.props.get("SpecularExponent", 10.0)))
    flip = _m._text(c.props.get("BackFaceLighting", _m.Char("reverselit"))).lower() != "unlit"

    def shade(rgb, n):
        r = math.sqrt(sum(t * t for t in n))
        if not r or rgb is None:
            return rgb
        n = [t / r for t in n]
        if flip and n[2] < 0:
            n = [-t for t in n]
        out = [ka * t for t in rgb]
        for l, lc in dirs:
            nl = sum(a * b for a, b in zip(n, l))
            if nl <= 0:
                continue
            # (the reflection of the light about the normal, against the view direction (0, 0, 1))
            rz = 2 * nl * n[2] - l[2]
            sp = ks * max(0.0, rz) ** ne
            out = [out[i] + kd * nl * rgb[i] * lc[i] + sp * lc[i] for i in range(3)]
        return tuple(min(1.0, max(0.0, t)) for t in out)
    return shade


def _pick_color(mode, cols, per_face, f, idx):
    """face f's color (corners idx, among the used vertices): one color, the face's own, its first vertex's
    ('flat'), or the mean of its vertices' ('interp'); None where a color is missing"""
    if mode == "fixed" or mode is None:
        return cols
    if per_face:
        return cols[f]
    if mode == "flat":
        return cols[idx[0]]
    cs = [cols[i] for i in idx]
    if any(t is None for t in cs):
        return None
    return tuple(sum(t[k] for t in cs) / len(cs) for k in range(3))


def _patch_faces(c, proj, cmap, clim, shade=None):
    """a Patch's faces as (depth, points, fill, edge), each face's corners in order (NaN-padded faces cut short),
    colored as FaceColor and EdgeColor say ('flat': the face's color data, or its first vertex's; 'interp': the
    mean of its vertices'), lit by shade; only the vertices the faces use are read"""
    u = c.used()
    if not u:
        return []
    F, Vt, rows = u
    nf, nv = F.shape[0], _m._dims(c.props["Vertices"])[0]
    fmode, fcol, fper = _patch_colors(c, "Face", cmap, clim, nf, nv, rows)
    emode, ecol, eper = _patch_colors(c, "Edge", cmap, clim, nf, nv, rows)
    if _m._text(c.props["LineStyle"]) == "none":
        emode = None
    if fmode is None and emode is None:
        return []
    V3 = Vt if Vt.shape[1] == 3 else np.column_stack([Vt, np.zeros(Vt.shape[0])])
    P = [proj(*r) for r in V3.tolist()]
    alpha = _patch_alphas(c, nf, nv, rows)
    out = []
    for f, row in enumerate(F.tolist()):
        idx = [int(t) for t in row if t == t]
        if len(idx) < 2:
            continue
        vs = [P[i] for i in idx]
        if any(not (math.isfinite(v[0]) and math.isfinite(v[1])) for v in vs):
            # (NaN corners cut the face's outline: its finite runs drawn as open lines, edges only, as MATLAB draws
            # a contour line's patch)
            if emode is not None:
                run = []
                for i, v in zip(idx + [None], vs + [None]):
                    if v is not None and math.isfinite(v[0]) and math.isfinite(v[1]):
                        run.append(i)
                        continue
                    if len(run) >= 2:
                        edge = _pick_color(emode, ecol, eper, f, run)
                        if edge is not None:
                            out.append((sum(P[i][2] for i in run) / len(run), [(P[i][0], P[i][1]) for i in run], None, _hex(edge), True))
                    run = []
            continue
        fill = _pick_color(fmode, fcol, fper, f, idx) if fmode else None
        edge = _pick_color(emode, ecol, eper, f, idx) if emode else None
        if shade is not None and fill is not None and len(vs) >= 3:
            # (Newell's normal, in the view's frame)
            n = [0.0, 0.0, 0.0]
            ws = [proj.flat(v) for v in vs]
            for a, b in zip(ws, ws[1:] + ws[:1]):
                n[0] += (a[1] - b[1]) * (a[2] + b[2])
                n[1] += (a[2] - b[2]) * (a[0] + b[0])
                n[2] += (a[0] - b[0]) * (a[1] + b[1])
            fill = shade(fill, n)
        if fill is None and edge is None:
            continue
        out.append((sum(v[2] for v in vs) / len(vs), [(v[0], v[1]) for v in vs], _hex(fill) if fill is not None else None,
                    _hex(edge) if edge is not None else None) + ((False, alpha(f, idx)) if alpha is not None else ()))
    return out


def _patch_look(c):
    """how a patch's faces are drawn in 3-D where that isn't the default, as _Faces' options: FaceAlpha, LineWidth and
    LineStyle"""
    from _graphics import DASHES
    look = []
    alpha, width, dash = c.props["FaceAlpha"], _f(c.props["LineWidth"]), DASHES.get(_m._text(c.props["LineStyle"]))
    if _m._isnumlike(alpha) and _f(alpha) < 1:
        look.append(("alpha", _f(alpha)))
    if width != 0.5:
        look.append(("thickness", 0.1 + width))
    if dash:
        look.append(("dash", dash))
    return tuple(look)


def _add_faces(mx, faces, looks):
    """the faces, sorted far to near; looks: id(face) -> its _patch_look"""
    # (neighbors in depth that are drawn alike go together)
    for look, run in itertools.groupby(faces, key=lambda f: looks.get(id(f), ())):
        mx._add(_Faces([f[1:] for f in run], **dict(look)))


def _draw_axes3d(ax, mx, mfig, cmap, clim):
    """an axes seen from MATLAB's view: back planes with grid lines, the surfaces'
    faces far to near, then lines, markers and text; tick labels on the front edges"""
    proj = _Proj(ax)
    (x0, x1), (y0, y1), (z0, z1) = [(l[0], l[1]) for l in proj.lim]
    lims = [(x0, x1), (y0, y1), (z0, z1)]
    mid = [math.sqrt(a) * math.sqrt(b) if g else (a + b) / 2 for (a, b), g in zip(lims, proj.log)]

    def at(i, v, base):
        p = list(base)
        p[i] = v
        return p
    # the back plane of each axis: the one farther from the viewer
    back = []
    for i in range(3):
        d0 = proj(*at(i, lims[i][0], mid))[2]
        d1 = proj(*at(i, lims[i][1], mid))[2]
        if proj.deep:
            d0, d1 = 0.0, proj.eye()[i]
        back.append(lims[i][0] if d0 < d1 else lims[i][1])
    front = [lims[i][1] if back[i] == lims[i][0] else lims[i][0] for i in range(3)]
    ticks = [[t for t in _vec(ax.get_prop(k + "Tick")) if lims[i][0] - 1e-9 <= t <= lims[i][1] + 1e-9] for i, k in enumerate("XYZ")]
    ticklabels = [_ticklabels(ax.get_prop(k + "TickLabel")) for k in "XYZ"]
    grid_on = _m._text(ax.props["XGrid"]) == "on" or _m._text(ax.props["YGrid"]) == "on" or getattr(ax, "grid3d", True)
    gx, gy = [], []

    def seg(p, q, xs, ys):
        ends = proj.segment(p, q)
        if ends is None:
            return
        a, b = ends
        xs += [a[0], b[0], None]
        ys += [a[1], b[1], None]
    ex, ey = [], []
    for i in range(3):
        j, k = [t for t in range(3) if t != i]
        # (plane i = back[i]: grid lines of constant j and of constant k)
        for jj, kk in ((j, k), (k, j)):
            for t in ticks[jj]:
                p = [0.0] * 3
                q = [0.0] * 3
                p[i] = q[i] = back[i]
                p[jj] = q[jj] = t
                p[kk], q[kk] = lims[kk]
                if grid_on:
                    seg(p, q, gx, gy)
        # its outline
        for jj, kk in ((j, k), (k, j)):
            for v in lims[jj]:
                p = [0.0] * 3
                q = [0.0] * 3
                p[i] = q[i] = back[i]
                p[jj] = q[jj] = v
                p[kk], q[kk] = lims[kk]
                seg(p, q, ex, ey)
    from _graphics import Line as GLine
    # (axis off: no planes, ticks or labels, as in 2-D)
    hidden = _m._text(ax.props["Visible"]) == "off"
    if gx and not hidden:
        mx._add(GLine(gx, gy, color="#dfdfdf", thickness=0.6))
    if not hidden:
        mx._add(GLine(ex, ey, color="#262626", thickness=0.6))
    # the surfaces' faces, far to near
    faces, looks = [], {}
    for c in _drawn(ax.children):
        if not c.valid or _m._text(c.props.get("Visible", _m.Char("on"))) == "off":
            continue
        if hasattr(c, "faces3d"):
            # (a chart that knows its own order from far to near, or draws lines among the faces: _matlab_fn/graphics_charts3d.py)
            new = c.faces3d(ax, proj, cmap, clim, _shader(ax, proj, c))
            if hasattr(c, "face_look"):
                looks.update((id(f), c.face_look()) for f in new)
            faces += new
        elif isinstance(c, Surface):
            faces += _wide(c, _surface_faces(c, proj, cmap, clim, _shader(ax, proj, c)))
        elif isinstance(c, Patch):
            new = _patch_faces(c, proj, cmap, clim, _shader(ax, proj, c))
            look = _patch_look(c)
            looks.update((id(f), look) for f in new if look)
            faces += new
    faces.sort(key=lambda f: f[0])
    flat = [c for c in ax.children if hasattr(c, "flat3d") and c.valid and _m._text(c.props["Visible"]) != "off"]
    if flat:
        from _matlab_fn.graphics_regions import paint3d
        paint3d(ax, mx, proj, flat, faces, looks)
    else:
        _add_faces(mx, faces, looks)
    # (the legend's entries, in the children's order, as in 2-D)
    shown = ax.legend is not None and _m._text(ax.legend.props["Visible"]) == "on" and bool(ax.legend.shown())
    labels = _legend_labels(ax)
    for c in _drawn(ax.children):
        if not c.valid or _m._text(c.props.get("Visible", _m.Char("on"))) == "off":
            continue
        label = labels.get(id(c))
        if hasattr(c, "draw3d"):  # (contour3's lines, quiver3's arrows: _matlab_fn/graphics_contour3.py, graphics_vector_fields.py)
            c.draw3d(mx, proj, cmap, clim, label)
            continue
        if isinstance(c, (Contour, Patch)):
            if label:
                mx._add(_LegendSwatch(label, *_surface_swatch(c, cmap, clim)))
            continue
        if isinstance(c, Stem) and _m._numel(c.props["ZData"]):
            col = _hex(_rgbof(c.props["Color"]))
            sx, sy, px, py = [], [], [], []
            for x, y, z in zip(_vec(c.props["XData"]), _vec(c.props["YData"]), _vec(c.props["ZData"])):
                a, b = proj(x, y, z0 if proj.log[2] else 0.0), proj(x, y, z)
                sx += [a[0], b[0], None]
                sy += [a[1], b[1], None]
                px.append(b[0])
                py.append(b[1])
            mx._add(GLine(sx, sy, color=col, thickness=1.0))
            fill = c.props["MarkerFaceColor"]
            mx.plot(px, py, linestyle="none", marker=_mpl_marker(_m._text(c.props["Marker"])) or "o", color=col,
                    markersize=_f(c.props["MarkerSize"]), markerfacecolor=col if not (_m._istext(fill) and _m._text(fill) == "none") else "none",
                    **({"label": label} if label else {}))
            continue
        if isinstance(c, (Line, Scatter)) and not isinstance(c, (Stem, ErrorBar, Area)):
            xs, ys = _vec(c.props["XData"]), _vec(c.props["YData"])
            zs = _vec(c.props["ZData"]) if _m._numel(c.props["ZData"]) else [0.0] * len(xs)
            pts = [proj(x, y, z) for x, y, z in zip(xs, ys, zs)]
            xy = ([p[0] for p in pts], [p[1] for p in pts])
            if isinstance(c, Line):
                _draw_line(c, mx, label, xy=xy)
            else:
                _draw_scatter(c, mx, label, cmap, clim, xy=xy)
        elif hasattr(c, "over3d"):
            c.over3d(ax, mx, proj, label)
        elif hasattr(c, "draw_graph"):
            c.draw_graph(mx, cmap, clim, proj)
        elif isinstance(c, Text):
            p = _vec(c.props["Position"]) + [0.0, 0.0]
            q = proj(p[0], p[1], p[2])
            if q[0] != q[0]:
                continue
            mx.text(q[0], q[1], _tex(c, _text_value(c.props["String"])), fontsize=_text_points(c),
                    color=_hex(_rgbof(c.props["Color"])), ha=_m._text(c.props["HorizontalAlignment"]),
                    va=_VA.get(_m._text(c.props["VerticalAlignment"]).lower(), "center"))
    # tick labels: x on the front edge (y = front) at the bottom (z = z0), y likewise,
    # z on the leftmost vertical edge
    center = proj(*mid)
    labels = [ax.xlabel, ax.ylabel, ax.zlabel]
    zb = z0 if ((proj.T[2][2] if proj.moved else _vec(ax.props["View"])[1]) >= 0) == (proj.sign[2] > 0) else z1
    # (what a moved camera sees, with the room for labels that an unmoved one has around the box: 1.28 times it)
    wide = 1.28 * proj.half() if proj.moved else 0.0
    unit = wide or 1.0
    # (the longer side of the axes sees more)
    r = _normalized(ax.position(), _m._text(ax.props["Units"]).lower(), ax.figure())
    fw, fh = _fig_size(ax.figure())
    shape = (r[2] * fw) / (r[3] * fh) if r[2] > 0 and r[3] > 0 else 1.0
    outside = lambda q: q[0] != q[0] or wide and (abs(q[0]) > wide * max(1.0, shape) or abs(q[1]) > wide * max(1.0, 1 / shape))
    for i in range(0 if hidden else 3):
        if i < 2:
            other = 1 - i
            base = [0.0] * 3
            base[other] = front[other]
            base[2] = zb
            # (outward: from the back edge to this one, on the screen)
            pa = proj(*at(other, front[other], at(i, mid[i], at(2, zb, mid))))
            pb = proj(*at(other, back[other], at(i, mid[i], at(2, zb, mid))))
            dx, dy = pa[0] - pb[0], pa[1] - pb[1]
        else:
            corners = [(x, y) for x in (x0, x1) for y in (y0, y1)]
            cx, cy = min(corners, key=lambda c: proj(c[0], c[1], mid[2])[0])
            base = [cx, cy, 0.0]
            dx, dy = -1.0, 0.0
        r = math.hypot(dx, dy) or 1.0
        dx, dy = (dx / r, dy / r) if r == r else (0.0, -1.0)
        ha = "right" if dx < -0.35 else "left" if dx > 0.35 else "center"
        va = "top" if dy < -0.35 else "bottom" if dy > 0.35 else "center"
        all_ticks = _vec(ax.get_prop("XYZ"[i] + "Tick"))
        for t in ticks[i]:
            p = list(base)
            p[i] = t
            q = proj(*p)
            if outside(q):
                continue
            k = all_ticks.index(t) if t in all_ticks else -1
            lab = ticklabels[i][k] if 0 <= k < len(ticklabels[i]) else _m._text(_m.num2str_(float(t)))
            mx.text(q[0] + 0.04 * unit * dx, q[1] + 0.04 * unit * dy, _tex(ax, lab, "TickLabelInterpreter"), fontsize=_points(ax, 9), color="#262626", ha=ha, va=va,
                    rotation=ax.props["XYZ"[i] + "TickLabelRotation"])
        if _second_label(ax, "XYZ"[i]):
            # (past the axis' upper end: above it for z, beyond the tick labels for x and y)
            q = proj(*at(i, lims[i][1], base))
            if not outside(q):
                mx.text(q[0] + 0.16 * unit * dx * (i < 2), q[1] + (0.16 * dy if i < 2 else 0.06) * unit, _second_label(ax, "XYZ"[i]),
                        fontsize=9, color=_INK, ha=ha, va=va if i < 2 else "bottom")
        lab = _text_value(labels[i].props["String"])
        p = list(base)
        p[i] = mid[i]
        if lab and not outside(proj(*p)):
            q = proj(*p)
            off = (0.24 if i < 2 else 0.22) * unit
            mx.text(q[0] + off * dx, q[1] + off * dy, _tex(labels[i], lab), fontsize=_points(labels[i], 10), color="#262626", ha="center", va="center",
                    rotation=90 if i == 2 else 0)
    corners = [proj(x, y, z) for x in (x0, x1) for y in (y0, y1) for z in (z0, z1)]
    sx = [c[0] for c in corners]
    sy = [c[1] for c in corners]
    pad = 0.22
    if wide:
        mx.set_xlim(-wide, wide)
        mx.set_ylim(-wide, wide)
    else:
        mx.set_xlim(min(sx) - pad, max(sx) + pad)
        mx.set_ylim(min(sy) - pad, max(sy) + pad * 0.6)
    _equal(mx)
    mx.axis("off")
    _set_title(ax, mx)
    if shown:
        _draw_legend(ax.legend, mx)
    if getattr(ax, "bubble_legend", None) is not None:
        ax.bubble_legend.draw(mx)
    if ax.colorbar is not None and _m._text(ax.colorbar.props.get("Visible", _m.Char("on"))) == "on":
        if not _bar_inside(ax.colorbar):
            fx, fy, fw, fh = mx._rect
            mx._rect = (fx, fy, fw * 0.92, fh)
        _draw_colorbar(ax.colorbar, cmap, clim, mx, mfig)


# ------------------------------------------------------------------ the figure as shown: SVG, and a 3-D scene

# the text and axis lines: dark gray, the documented default of the axes'
# XColor, YColor and ZColor ([0.15 0.15 0.15]), on the figure's own color,
# whatever the page's theme
_INK = "#262626"


def figure_svg(fig, mfig=None):
    """fig's SVG on the figure's Color (white unless set: Sagebrush's choice;
    MATLAB documents another default), its text and axis lines in _INK.  The
    shim paints them currentColor: the root's color says which, so the text
    itself is left as it is; legends get a white box, not the page's"""
    svg = (mfig or render(fig))._svg()
    bg = _rgbof(fig.props.get("Color", _m.Char("w")))
    i = svg.find("<svg")
    j = svg.find(">", i) if i >= 0 else -1
    if j < 0:
        return svg
    # (the root tag's attribute values are escaped: ' style="' is its own)
    tag, style = svg[i:j], "color:%s;--sb-legend-bg:#ffffff" % _INK
    tag = tag.replace(' style="', ' style="%s;' % style, 1) if ' style="' in tag else tag + ' style="%s"' % style
    rect = '<rect width="100%%" height="100%%" fill="%s"/>' % _hex(bg) if bg is not None else ""
    body = svg[j + 1:]
    if _annotated(fig):
        from _matlab_fn.graphics_annotation import overlay
        k = body.rindex("</svg>")
        if not fig.axes():
            # (no axes: not the empty ones a figure without any is drawn with)
            import re
            said = "Plot: annotations (%d)" % len(fig.annotations.children)
            tag = re.sub(r' aria-label="[^"]*"', ' aria-label="%s"' % said, tag)
            body, k = "<title>%s</title></svg>" % said, len(said) + 15
        body = body[:k] + '<g class="sb-annotations">' + overlay(fig) + "</g>" + body[k:]
    return svg[:i] + tag + ">" + rect + body


# a scene of more vertices than this is shown as its SVG only (the interactive
# view's data would be too big for a notebook's output); nor one that draws
# more than _SCENE_MAX_DRAWN vertices, counted as the viewer counts them
# (web/viewer3d.js's LIMITS, which are twice these: lines 1.4 wide and wider
# are tubes, 36 vertices a segment), or has more than _SCENE_MAX_OBJECTS objects
_SCENE_MAX_VERTICES = 250000
_SCENE_MAX_DRAWN = 1000000
_SCENE_MAX_OBJECTS = 10000


def _scene_drawn(objs):
    """the vertices the viewer builds for these version 1 objects (a mesh's
    own, and one for each index)"""
    n = 0
    for o in objs:
        if o["type"] == "mesh":
            n += len(o["pos"]) // 3 + len(o["idx"])
        elif o["type"] == "lines":
            segs = len(o["pos"]) // 6
            n += 36 * segs if o.get("width", 1) >= 1.4 else 2 * segs
        elif o["type"] == "points":
            n += len(o["pos"]) // 3
    return n


def _r5(v):
    # (coordinates in the scene: 5 significant digits, as Sage's scenes)
    return float("%.5g" % v)


def _point_size(ms):
    # (the viewer's discs are sqrt(size) * 2.4 pixels across; MATLAB's
    # markers ms points, about 4/3 ms pixels)
    return (ms * 4 / 3 / 2.4) ** 2


def _scene_surface(c, cmap, clim, objs, budget):
    """a Surface's faces (a mesh, unlit: its colors as MATLAB gives them) and
    edges (lines), as FaceColor and EdgeColor say ('flat': the face's first
    vertex's CData, as the SVG; 'interp': each vertex's own color)"""
    Zm = _m._mat(c.props["ZData"])
    m, n = Zm.shape
    if m < 2 or n < 2:
        return True
    if 4 * m * n > budget[0]:
        return False
    budget[0] -= 4 * m * n
    z = Zm.real.tolist() if Zm.dtype.kind == "c" else Zm.tolist()
    GX, GY = _grid_xy(c.props["XData"], c.props["YData"], m, n)
    C = c.props.get("CData")
    cz = _m._mat(C).tolist() if C is not None and _m._numel(C) == m * n else z
    pal = _palette(cmap)
    lo, hi = (clim[0], clim[1]) if len(clim) == 2 else (0.0, 1.0)
    fc, ec = c.props["FaceColor"], c.props["EdgeColor"]
    fmode = _m._text(fc).lower() if _m._istext(fc) else None
    emode = _m._text(ec).lower() if _m._istext(ec) else None
    ffix = None if fmode in ("flat", "interp", "none", "texturemap") else _hex(_rgbof(fc))
    efix = None if emode in ("flat", "interp", "none") else _hex(_rgbof(ec))

    def ok(i, j):
        return all(math.isfinite(v) for v in (GX[i][j], GY[i][j], z[i][j]))

    def rgb(v):
        k = _cindex(v, lo, hi, len(pal))
        h = pal[k] if k is not None else None
        return [int(h[1:3], 16), int(h[3:5], 16), int(h[5:7], 16)] if h else None

    def vert(i, j):
        return [_r5(GX[i][j]), _r5(GY[i][j]), _r5(z[i][j])]
    quads = [(i, j) for i in range(m - 1) for j in range(n - 1) if ok(i, j) and ok(i, j + 1) and ok(i + 1, j + 1) and ok(i + 1, j)]
    edges = emode != "none" and (efix is not None or emode in ("flat", "interp"))
    if fmode not in ("none", None) or ffix:
        pos, idx, col = [], [], []
        for i, j in quads:
            if fmode in ("flat", "texturemap"):
                rc = rgb(cz[i][j])
                cs = [rc] * 4
            elif fmode == "interp":
                cs = [rgb(cz[a][b]) for a, b in ((i, j), (i, j + 1), (i + 1, j + 1), (i + 1, j))]
            else:
                cs = [[int(ffix[1:3], 16), int(ffix[3:5], 16), int(ffix[5:7], 16)]] * 4
            if any(t is None for t in cs):
                continue
            b = len(pos) // 3
            for (a, bb), cc in zip(((i, j), (i, j + 1), (i + 1, j + 1), (i + 1, j)), cs):
                pos.extend(vert(a, bb))
                col.extend(cc)
            idx.extend((b, b + 1, b + 2, b, b + 2, b + 3))
        if idx:
            alpha = c.props.get("FaceAlpha", 1.0)
            o = {"type": "mesh", "pos": pos, "idx": idx, "colors": col, "color": "#000000", "lit": False,
                 "opacity": float(_f(alpha)) if not _m._istext(alpha) else 1.0}
            if edges:
                o["offset"] = True
            objs.append(o)
    if edges:
        # (each grid segment once; by color, a lines object per color)
        groups = {}
        for i in range(m):
            for j in range(n):
                if not ok(i, j):
                    continue
                for a, b in ((i, j + 1), (i + 1, j)):
                    if a < m and b < n and ok(a, b):
                        h = efix or (lambda v: _hex(tuple(t / 255 for t in v)) if v else None)(rgb(cz[i][j]))
                        if h:
                            groups.setdefault(h, []).extend(vert(i, j) + vert(a, b))
        w = float(_f(c.props.get("LineWidth", 0.5)))
        for h, pos in groups.items():
            objs.append({"type": "lines", "pos": pos, "color": h, "width": min(w, 1.0)})
    return True


def _scene_patch(c, cmap, clim, objs, budget, lit):
    """a Patch's faces (a mesh, each face fanned into triangles, its vertices shared when its colors are a
    vertex's or one color, so that gouraud lighting is smooth) and edges (lines), as FaceColor and EdgeColor
    say; lit when the axes have a light and FaceLighting isn't none.  Its share of the view's vertices, two a
    corner, is checked from Faces' size before anything is copied, and only the vertices the faces use are
    read"""
    u = c.used(budget[0] // 2)
    if u is None:
        return True
    if u is False:
        return False
    F, Vt, used = u
    nf, nv = F.shape[0], _m._dims(c.props["Vertices"])[0]
    V3 = Vt if Vt.shape[1] == 3 else np.column_stack([Vt, np.zeros(Vt.shape[0])])
    ok = np.isfinite(V3).all(axis=1).tolist()
    # (each face's corners among the used vertices; None for a face not drawn)
    raw = [[int(t) for t in r if t == t] for r in F.tolist()]
    rows = [r if len(r) >= 2 and all(ok[i] for i in r) else None for r in raw]
    corners = sum(len(r) for r in raw)
    budget[0] -= 2 * corners
    fmode, fcol, fper = _patch_colors(c, "Face", cmap, clim, nf, nv, used)
    emode, ecol, eper = _patch_colors(c, "Edge", cmap, clim, nf, nv, used)
    if _m._text(c.props["LineStyle"]) == "none":
        emode = None
    to255 = lambda t: [int(round(255 * max(0.0, min(1.0, float(u))))) for u in t]
    vert = lambda i: [_r5(float(v)) for v in V3[i]]
    faces = [(f, r) for f, r in enumerate(rows) if r and len(r) >= 3]
    if fmode is not None and faces:
        pos, idx, col = [], [], []
        if fper or fmode == "flat":
            # (a color each face: its corners its own)
            for f, r in faces:
                rgb = _pick_color(fmode, fcol, fper, f, r)
                if rgb is None:
                    continue
                b = len(pos) // 3
                for i in r:
                    pos.extend(vert(i))
                    col.extend(to255(rgb))
                idx.extend(t for k in range(1, len(r) - 1) for t in (b, b + k, b + k + 1))
        else:
            drawn = sorted(set(i for _, r in faces for i in r))
            at = {i: k for k, i in enumerate(drawn)}
            for i in drawn:
                pos.extend(vert(i))
                col.extend(to255(fcol if fmode == "fixed" else fcol[i] or (0.0, 0.0, 0.0)))
            idx = [at[t] for _, r in faces for k in range(1, len(r) - 1) for t in (r[0], r[k], r[k + 1])]
        if idx:
            alpha = c.props.get("FaceAlpha", 1.0)
            light = lit and _m._text(c.props.get("FaceLighting", _m.Char("flat"))).lower() != "none"
            o = {"type": "mesh", "pos": pos, "idx": idx, "colors": col, "color": "#000000", "lit": bool(light),
                 "opacity": float(_f(alpha)) if not _m._istext(alpha) else 1.0}
            if light and _m._text(c.props.get("FaceLighting", _m.Char("flat"))).lower() == "flat":
                o["flat"] = True
            if emode is not None:
                o["offset"] = True
            objs.append(o)
    if emode is not None:
        groups = {}
        seen = set()
        for f, r in enumerate(raw):
            if rows[f]:
                pairs = list(zip(r, r[1:] + r[:1]))
            else:
                # (a face cut by NaN corners: its finite runs, open, as the SVG draws them)
                pairs = [(a, b) for a, b in zip(r, r[1:]) if ok[a] and ok[b]]
            for a, b in pairs:
                if (min(a, b), max(a, b)) in seen or a == b:
                    continue
                seen.add((min(a, b), max(a, b)))
                rgb = _pick_color(emode, ecol, eper, f, [a])
                if rgb is not None:
                    groups.setdefault(_hex(rgb), []).extend(vert(a) + vert(b))
        w = float(_f(c.props.get("LineWidth", 0.5)))
        for h, pos in groups.items():
            objs.append({"type": "lines", "pos": pos, "color": h, "width": min(w, 1.0)})
    return True


def _scene_line(c, objs):
    xs, ys = _vec(c.props["XData"]), _vec(c.props["YData"])
    zs = _vec(c.props["ZData"]) if _m._numel(c.props["ZData"]) else [0.0] * len(xs)
    col = _hex(_rgbof(c.props["Color"]) or (0, 0, 0))
    pts = list(zip(xs, ys, zs))
    if _m._text(c.props["LineStyle"]) != "none":
        pos = []
        for a, b in zip(pts, pts[1:]):
            if all(math.isfinite(v) for v in a + b):
                pos.extend(_r5(v) for v in a + b)
        if pos:
            objs.append({"type": "lines", "pos": pos, "color": col, "width": float(_f(c.props["LineWidth"]))})
    mk = _m._text(c.props["Marker"])
    if mk not in ("none", ""):
        pos = [_r5(v) for p in pts if all(math.isfinite(t) for t in p) for v in p]
        if pos:
            fill = c.props["MarkerFaceColor"]
            fc = _rgbof(fill)
            objs.append({"type": "points", "pos": pos, "color": _hex(fc) if fc else col, "size": _point_size(float(_f(c.props["MarkerSize"])))})


def _scene_scatter(c, cmap, clim, objs):
    xs, ys = _vec(c.props["XData"]), _vec(c.props["YData"])
    zs = _vec(c.props["ZData"]) if _m._numel(c.props["ZData"]) else [0.0] * len(xs)
    n = len(xs)
    C = c.props["CData"]
    pal = _palette(cmap)
    lo, hi = (clim[0], clim[1]) if len(clim) == 2 else (0.0, 1.0)
    if _m._istext(C) or _m._numel(C) == 3 and n != 3:
        cols = [_hex(_rgbof(C) or COLOR_ORDER[0])] * n
    elif _m._numel(C) == n:
        cols = [pal[k] if k is not None else None for k in (_cindex(v, lo, hi, len(pal)) for v in _vec(C))]
    elif _m._numel(C) == 3 * n:
        rows = _m._mat(C).tolist()
        cols = [_hex(tuple(r)) for r in rows]
    else:
        cols = [_hex(COLOR_ORDER[0])] * n
    sz = _vec(c.props["SizeData"]) or [36.0]
    groups = {}
    for k in range(n):
        p = (xs[k], ys[k], zs[k])
        if cols[k] is None or not all(math.isfinite(t) for t in p):
            continue
        s_ = sz[k] if len(sz) == n else sz[0]
        groups.setdefault((cols[k], s_), []).extend(_r5(v) for v in p)
    for (h, s_), pos in groups.items():
        objs.append({"type": "points", "pos": pos, "color": h, "size": _point_size(math.sqrt(max(s_, 0.0)))})


def _scene_stem(c, objs):
    col = _hex(_rgbof(c.props["Color"]) or COLOR_ORDER[0])
    pos, tips = [], []
    for x, y, z in zip(_vec(c.props["XData"]), _vec(c.props["YData"]), _vec(c.props["ZData"])):
        if math.isfinite(x) and math.isfinite(y) and math.isfinite(z):
            pos.extend([x, y, 0.0, x, y, z])
            tips.extend([x, y, z])
    if pos:
        objs.append({"type": "lines", "pos": pos, "color": col, "width": float(_f(c.props["LineWidth"]))})
        objs.append({"type": "points", "pos": tips, "color": col, "size": _point_size(float(_f(c.props["MarkerSize"])))})


def figure_scene(fig):
    """the scene of the 3-D viewer (web/viewer3d.js) for a figure whose one
    axes is 3-D: its surfaces, lines, markers and text in the axes' limits,
    seen from its View, with MATLAB's axes (a grid on the back planes, its
    ticks and labels), orthographic, on the figure's color.  None when the
    figure has other axes, or something the viewer does not show (patches,
    legends, ...): then only the SVG is shown."""
    axes = fig.axes()
    if len(axes) != 1 or not axes[0].is3d() or _top_title(fig) is not None or _annotated(fig):
        return None
    ax = axes[0]
    if ax.camera_moved() or _m._text(ax.props["Projection"]) == "perspective" or any(
            isinstance(c, (Surface, Patch)) and _m._istext(c.props["FaceAlpha"]) for c in ax.children):
        # (the viewer has no such camera, and one opacity for a surface)
        return None
    if getattr(ax, "legend", None) is not None and _m._text(ax.legend.props.get("Visible", _m.Char("on"))) == "on":
        return None
    if any(_m._text(ax.props[k + "Scale"]) == "log" or ax.props[k + "TickLabelRotation"] or _second_label(ax, k) for k in "XYZ"):
        # (the viewer has linear axes, upright tick labels and no secondary labels)
        return None
    cmap = _MCmap(ax.get_prop("Colormap"))
    clim = _vec(ax.get_prop("CLim"))
    proj = _Proj(ax)
    objs = []
    budget = [_SCENE_MAX_VERTICES]
    lit = bool(_lights(ax))
    for c in _drawn(ax.children):
        if not c.valid or _m._text(c.props.get("Visible", _m.Char("on"))) == "off" or isinstance(c, Light):
            continue
        if hasattr(c, "scene3d"):
            if not c.scene3d(ax, cmap, clim, objs, budget):
                return None
        elif isinstance(c, Surface):
            k = len(objs)
            if not _scene_surface(c, cmap, clim, objs, budget):
                return None
            if lit and _m._text(c.props.get("FaceLighting", _m.Char("flat"))).lower() != "none":
                # (with a light, the surface's faces are lit: smooth for gouraud, else flat)
                for o in objs[k:]:
                    if o["type"] == "mesh":
                        o["lit"] = True
                        if _m._text(c.props.get("FaceLighting", _m.Char("flat"))).lower() == "flat":
                            o["flat"] = True
        elif isinstance(c, Patch):
            if _m._text(c.props["LineStyle"]) not in ("-", "none"):
                # (the viewer has no dashed lines)
                return None
            if not _scene_patch(c, cmap, clim, objs, budget, lit):
                return None
        elif type(c) is Stem and _m._numel(c.props["ZData"]):
            _scene_stem(c, objs)
        elif type(c) in (Line, FunctionLine) or c.TYPE == "parameterizedfunctionline":
            _scene_line(c, objs)
        elif type(c) is Scatter:
            _scene_scatter(c, cmap, clim, objs)
        elif isinstance(c, Text):
            p = _vec(c.props["Position"]) + [0.0, 0.0, 0.0]
            if not all(math.isfinite(v) for v in p[:3]):
                continue
            objs.append({"type": "text", "pos": p[:3], "text": _scene_runs(c, _tex(c, _text_value(c.props["String"])), _SCENE_TEXT_PX),
                         "color": _hex(_rgbof(c.props["Color"]) or (0, 0, 0))})
        else:
            return None
    n_vert = sum(len(o["pos"]) // 3 for o in objs)
    if n_vert > _SCENE_MAX_VERTICES or _scene_drawn(objs) > _SCENE_MAX_DRAWN or len(objs) > _SCENE_MAX_OBJECTS:
        return None
    lo = [l[0] for l in proj.lim]
    hi = [l[1] for l in proj.lim]
    scale = [2 * proj.size[i] / proj.spans[i] for i in range(3)]
    ticks = [[t for t in _vec(ax.get_prop(k + "Tick"))] for k in "XYZ"]
    ticklabels = []
    for i, k in enumerate("XYZ"):
        labs = _ticklabels(ax.get_prop(k + "TickLabel"))
        ticklabels.append([_scene_runs(ax, _tex(ax, labs[j], "TickLabelInterpreter"), _SCENE_TICK_PX) if j < len(labs) else _m._text(_m.num2str_(float(t)))
                           for j, t in enumerate(ticks[i])])
    v = _vec(ax.props["View"])
    t = _text_value(ax.title.props["String"])
    st = _text_value(ax.subtitle.props["String"])
    bg = _rgbof(fig.props.get("Color", _m.Char("w")))
    scene = {"version": 1, "lo": lo, "hi": hi, "scale": scale, "objects": objs, "frame": False, "axes": False,
             "labels": [_scene_runs(l, _tex(l, _text_value(l.props["String"])), _SCENE_LABEL_PX) for l in (ax.xlabel, ax.ylabel, ax.zlabel)],
             # (text as MATLAB's TeX markup draws it: a string, or runs of styled text)
             "title": _scene_runs(ax.title, _tex(ax.title, t), _SCENE_TITLE_PX) if t else None,
             "subtitle": _scene_runs(ax.subtitle, _tex(ax.subtitle, st), _SCENE_TITLE_PX) if st else None,
             "title_weight": "bold" if _m._text(ax.title.props["FontWeight"]).lower() == "bold" else "normal",
             "subtitle_weight": "bold" if _m._text(ax.subtitle.props["FontWeight"]).lower() == "bold" else "normal",
             # (MATLAB's azimuth is from the negative y axis, the viewer's from the x axis)
             "azimuth": v[0] - 90.0, "elevation": max(-89.0, min(89.0, v[1])),
             "projection": "orthographic", "background": _hex(bg) if bg else "#ffffff", "ink": _INK,
             "box": {"ticks": ticks, "ticklabels": ticklabels, "grid": "#dfdfdf"}}
    if ax.colorbar is not None and _m._text(ax.colorbar.props.get("Visible", _m.Char("on"))) == "on" and len(clim) == 2:
        cm = []
        M = cmap.M
        for k, r in enumerate(M):
            cm.extend([k / max(1, len(M) - 1), float(r[0]), float(r[1]), float(r[2])])
        scene["colorbar"] = {"color_map": cm, "range": [clim[0], clim[1]]}
    if not _scene_within(scene):
        return None
    for i in range(3):
        if proj.sign[i] < 0:
            # (a reversed axis: the scene of the negated coordinate, its ticks labelled with the axis' own values)
            scene["lo"][i], scene["hi"][i] = 0.0 - hi[i], 0.0 - lo[i]
            ticks[i][:] = [0.0 - t for t in ticks[i]]
            for o in objs:
                o["pos"][i::3] = [0.0 - t for t in o["pos"][i::3]]
    if _m._text(ax.props["Visible"]) == "off":
        # (axis off: no planes, ticks or labels)
        scene["box"] = scene["labels"] = None
    return scene


# the viewer's text sizes (px), to which a scene's styled runs are relative
# (web/viewer3d.js: the title's, a MATLAB axis label's, a tick label's, a text's)
_SCENE_TITLE_PX, _SCENE_LABEL_PX, _SCENE_TICK_PX, _SCENE_TEXT_PX = 15.0, 11.0, 10.0, 12.0


def _scene_runs(o, s, px):
    """the markup s, o's text, as the viewer's runs: in o's size where one is set, else px"""
    return _mtex.runs(_tex_sized(o, s, px / _mtex.PT), px)


def _run_elements(runs, level):
    """the elements the viewer makes for styled runs (web/viewer3d.js's
    runElements: a span a run, a box and two cells a group of a pair)"""
    n, k = 0, 0
    while k < len(runs):
        j = runs[k].get("j", [])
        if len(j) <= level:
            n += 1
            k += 1
            continue
        sid, parts = j[level][0], ([], [])
        while k < len(runs) and len(runs[k].get("j", [])) > level and runs[k]["j"][level][0] == sid:
            parts[runs[k]["j"][level][1]].append(runs[k])
            k += 1
        n += 3 + _run_elements(parts[0], level + 1) + _run_elements(parts[1], level + 1)
    return n


def _scene_within(scene):
    """whether the viewer would take the scene (web/viewer3d.js's checkScene:
    its LIMITS on text and ticks, and positions near the box)"""
    def size(v):
        # (a text's characters, and its runs: the viewer's limits)
        return (len(v), 1) if isinstance(v, str) else (sum(len(r["t"]) for r in v), len(v))
    texts = [scene["title"] or "", scene["subtitle"] or ""] + scene["labels"] + [o["text"] for o in scene["objects"] if o["type"] == "text"]
    if any(n > 2000 or k > 200 for n, k in map(size, texts)) or len(texts) - 5 > 2000:
        return False
    # (the styled runs in all: the viewer's spans, LIMITS.spans; and each run's
    # size and rise within its LIMITS)
    rich = [t for t in texts + [s for t in scene["box"]["ticklabels"] for s in t] if not isinstance(t, str)]
    # (nor does it draw LaTeX's fractions, whose bar is a third part: _matlab_tex.runs)
    if any(g[1] > 1 for t in rich for r in t for g in r.get("j", [])) or sum(_run_elements(t, 0) for t in rich) > 20000:
        return False
    if any(not (0.01 <= r.get("s", 1) <= 10 and abs(r.get("r", 0)) <= 10 and len(r.get("j", [])) <= 8) for t in rich for r in t):
        return False
    box = scene["box"]
    if any(len(t) > 100 for t in box["ticks"]) or any(n > 200 or k > 200 for t in box["ticklabels"] for n, k in map(size, t)):
        return False
    if not all(math.isfinite(v) for v in scene["lo"] + scene["hi"] + scene["scale"] + [scene["azimuth"]]):
        return False
    mid = [(a + b) / 2 for a, b in zip(scene["lo"], scene["hi"])]
    for o in scene["objects"]:
        p = o["pos"]
        if any(abs((p[i] - mid[i % 3]) * scene["scale"][i % 3]) > 1e6 for i in range(len(p))):
            return False
    return True


class FigureView(_InlineFigure):
    """a figure as shown: its SVG everywhere, and for one 3-D axes also the
    interactive 3-D view (drag to rotate), as Sage's 3-D graphics show"""

    def __init__(self, fig, mfig=None):
        self.svg = figure_svg(fig, mfig)
        self.scene = figure_scene(fig)

    def _sagebrush_svg_(self):
        return self.svg

    def _repr_png_(self):
        # (a 3-D axes shows its interactive view, with its SVG as the still picture, as before)
        return None if self.scene is not None else _InlineFigure._repr_png_(self)

    def description(self):
        from _graphics import describe_svg
        return describe_svg(self.svg)

    def _repr_mimebundle_(self, include=None, exclude=None):
        if self.scene is None:
            # (in the formats figures are shown in: _graphics.figure_formats)
            b, md = {"text/plain": self.description()}, {}
            svg, png = self._repr_svg_(), self._repr_png_()
            if svg is not None:
                b["image/svg+xml"] = svg
            if isinstance(png, tuple):  # ("retina": the PNG at twice the size, and the size to show it at)
                png, md["image/png"] = png
            if png is not None:
                b["image/png"] = png
            return (b, md) if md else b
        import json
        from sage_plot3d import SCENE_MIME, viewer_html, jupyter_bundle, _in_jupyter
        title = self.description()
        self.scene["description"] = title
        scene = json.dumps(self.scene, separators=(",", ":"))
        if _in_jupyter():
            def page():
                s = dict(self.scene, fill=True)
                return viewer_html(json.dumps(s, separators=(",", ":")), self.svg, title, standalone=True, full=True)
            return jupyter_bundle(scene, self.svg, title, page)
        return {SCENE_MIME: scene, "image/svg+xml": self.svg, "text/html": viewer_html(scene, self.svg, title),
                "text/plain": title}


def flush(animated=True):
    """show every visible figure drawn or changed since it was last shown; those of animations only if animated"""
    from _graphics import show as _gshow
    for g in _BEFORE_SHOWN:
        g()
    for f in list(_state["figs"]):
        if not f.valid or not f.dirty or not animated and f.__dict__.get("animated"):
            continue
        # (movie's last frame, to show over the figure, or True)
        last, f.dirty = f.dirty, False
        if _m._text(f.props["Visible"]) == "off":
            continue
        if last is True and not any(a.kids("c") or _text_value(a.title.props["String"]) for a in f.axes()) and not _annotated(f):
            continue
        if _m._latex[0]:
            # (a LaTeX run: the figure isn't drawn, and its item's output says so)
            _m._write(_m.LATEX_FIGURE + "\n")
            continue
        _gshow(FigureView(f) if last is True else last.view(f), "figure")



# ------------------------------------------------------------------ tiled layouts (as subplot grids), and test data


class LayoutText(Text):
    """a tiled layout's subtitle or axis label, which can be read but isn't drawn yet: text for it is refused"""

    def set_prop(self, k, value):
        if k == "String" and _text_value(value):
            raise _m._err("A tiled layout's subtitle and axis labels are not supported yet.")
        Text.set_prop(self, k, value)


class TiledLayout(GObj):
    _mclass = "matlab.graphics.layout.TiledChartLayout"
    TYPE = "tiledlayout"
    # ('flow', 'vertical' or 'horizontal' of a layout that grows, False of one with a fixed size)
    flow = False

    def __init__(self, parent, **props):
        GObj.__init__(self, parent, **props)
        self.title = Text(None, FontWeight=_m.Char("bold"))
        self.subtitle, self.xlabel, self.ylabel = LayoutText(None), LayoutText(None), LayoutText(None)
        for t in (self.title, self.subtitle, self.xlabel, self.ylabel):
            t.parent = self
            t.inherit()

    def defaults(self):
        return {"GridSize": np.array([[1.0], [1.0]]), "TileSpacing": _m.Char("loose"), "Padding": _m.Char("loose"),
                "Title": None, "Subtitle": None, "XLabel": None, "YLabel": None, "TileIndexing": _m.Char("rowmajor")}

    def PARENTS(self):
        return (Figure,)

    def get_prop(self, k):
        return getattr(self, k.lower()) if k in ("Title", "Subtitle", "XLabel", "YLabel") else self.props[k]

    def set_prop(self, k, value):
        if k in ("Title", "Subtitle", "XLabel", "YLabel"):
            t = self.get_prop(k)
            if isinstance(value, Text):
                value = value.props["String"]
            t.set_prop("String", value)
            return
        if k == "GridSize":
            v = _vec(value) if _m._isnumlike(value) and not _m._istext(value) else []
            if len(v) != 2 or not all(math.isfinite(x) and x == math.floor(x) and x >= 1 for x in v):
                raise _m._err("GridSize must be the numbers of rows and columns, two positive integers.")
            if any(isinstance(a, Axes) for a in self.children):
                raise _m._err("GridSize can be set only while the layout is empty.")
            self.props[k] = _colvec(v)
            self.flow = False
            return
        if k in ("TileSpacing", "Padding", "TileIndexing"):
            t = _m._text(value).lower() if _m._istext(value) else ""
            if k == "TileIndexing":
                if t not in ("rowmajor", "columnmajor"):
                    raise _m._err("TileIndexing must be 'rowmajor' or 'columnmajor'.")
            else:
                # (Padding 'normal' and 'none' are the earlier names of 'loose' and 'tight')
                t = {"normal": "loose", "none": "tight" if k == "Padding" else "none"}.get(t, t)
                if t not in ("loose", "compact", "tight") + (("none",) if k == "TileSpacing" else ()):
                    raise _m._err("%s must be 'loose', 'compact' or 'tight'%s." % (k, ", or 'none'" if k == "TileSpacing" else ""))
            self.props[k] = _m.Char(t)
            if k == "TileIndexing":
                here = [a for a in self.children if isinstance(a, Axes) and getattr(a, "tile", None)]
                before = [a.grid for a in here]
                shared = lambda gs: sum(len(g[2]) for g in gs) - len(set(q for g in gs for q in g[2]))
                after = [_tile_grid(self, *a.tile) for a in here]
                if all(after) and shared(after) <= shared(before):
                    # (the axes keep their tiles' numbers)
                    for a, g in zip(here, after):
                        a.grid = g
                else:
                    # (where that would put one over another, their places, numbered anew)
                    for a in here:
                        rows, columns, q = a.grid[0], a.grid[1], min(a.grid[2]) - 1
                        i, j = divmod(q, columns)
                        a.tile = (j * rows + i + 1 if t == "columnmajor" else q + 1,) + tuple(a.tile[1:])
            return
        self.props[k] = value

    def set_parent(self, new):
        f = self.parent
        GObj.set_parent(self, new)
        if new is not f and f is not None and f.current_axes is not None and f.current_axes.parent is self:
            f.current_axes = None


class TileOptions(_m.HandleObj):
    """an axes' Layout in a tiled layout: its Tile and TileSpan, read and set there"""
    _mclass = "matlab.graphics.layout.TiledChartLayoutOptions"

    def __init__(self, ax):
        _m.HandleObj.__init__(self)
        self.ax = ax
        self.props = {"Tile": float(ax.tile[0]), "TileSpan": np.array([[float(ax.tile[1])], [float(ax.tile[2])]])}

    def mset(self, name, value):
        k, ax = self._key(name), self.ax
        ax.check_valid()
        v = _vec(value) if _m._isnumlike(value) and not _m._istext(value) else []
        if len(v) != (1 if k == "Tile" else 2) or not all(math.isfinite(x) and x == math.floor(x) and x >= 1 for x in v):
            raise _m._err("Layout.%s must be %s." % (k, "the number of a tile" if k == "Tile" else "two positive integers, the rows and columns covered"))
        v = [int(x) for x in v]
        tile = (v[0],) + tuple(ax.tile[1:]) if k == "Tile" else (ax.tile[0], v[0], v[1])
        t = ax.parent
        grid = _tile_grid(t, *tile)
        if grid is None and t.flow:
            here = [a for a in t.children if isinstance(a, Axes) and a is not ax and getattr(a, "tile", None)]
            size = _grown(t, [a.tile for a in here], tile)
            if size is not None:
                t.props["GridSize"] = _colvec(size)
                for a in here:
                    a.grid = _tile_grid(t, *a.tile)
                grid = _tile_grid(t, *tile)
        if grid is None:
            raise _m._err("Layout.%s: that is outside the layout." % k)
        ax.tile, ax.grid = tile, grid
        self.props[k] = _m.cp(value)
        ax.touch()


def _layout(f):
    """the figure's tiled layout, or None"""
    return next((c for c in reversed(f.children) if isinstance(c, TiledLayout) and c.valid), None)


def _tile_position(t, grid):
    """the place of the tiles a grid position covers in the layout t: loose is subplot's; else the room, in pixels, for
    the tick labels, titles and axis labels there are, and some more for compact than for tight. With no spacing at all
    the plot boxes touch, as the page says"""
    m, n, _ = grid
    w, h = _fig_size(t.figure())
    axes = [a for a in t.children if isinstance(a, Axes)]
    has = lambda *names: any(_text_value(getattr(a, k).props["String"]) for a in axes for k in names)
    title, below, left = 22 * has("title", "subtitle"), 24 + 18 * has("xlabel"), 42 + 18 * has("ylabel")
    pad, gap = _m._text(t.props["Padding"]), _m._text(t.props["TileSpacing"])
    if pad == "loose":
        box = (0.13, 0.11, 0.775, 0.815)
    else:
        more = 14 if pad == "compact" else 4
        over = more + title + 24 * bool(_text_value(t.title.props["String"]))
        # (in a figure too small for them, no room for the axes rather than less than none)
        box = (min(1.0, (left + more) / w), min(1.0, (below + more) / h), max(0.0, 1 - (left + 3 * more) / w), max(0.0, 1 - (below + more + over) / h))
    if gap == "loose":
        space = (0.24, 0.28)
    elif gap == "none":
        space = (0.0, 0.0)
    else:
        more = 12 if gap == "compact" else 2
        # (as parts of a tile's pitch: k tiles and the room between them fill the box)
        space = tuple(min(0.5, g * k / (b + g)) for g, k, b in (((left + more) / w, n, box[2]), ((below + title + more) / h, m, box[3])))
    return _grid_position(grid, box, space)


def _is_loose(t):
    return _m._text(t.props["Padding"]) == _m._text(t.props["TileSpacing"]) == "loose"


def _top_title(f):
    """the text drawn over a figure's axes: sgtitle's, or its layout's title; None when there is none"""
    layout = _layout(f)
    for t in (f.__dict__.get("suptitle"), layout.title if layout is not None else None):
        if t is not None and _text_value(t.props["String"]):
            return t
    return None


def _tile_grid(t, k, r, c, size=None):
    """(rows, columns, the cells covered, counted along the rows) of r-by-c tiles from tile k of the layout t, in the
    order its TileIndexing counts them; None when they don't fit (size: other numbers of rows and columns)"""
    m, n = size or (int(v) for v in _vec(t.props["GridSize"]))
    by_columns = _m._text(t.props["TileIndexing"]) == "columnmajor"
    if k > m * n:
        return None
    i, j = ((k - 1) % m, (k - 1) // m) if by_columns else ((k - 1) // n, (k - 1) % n)
    if i + r > m or j + c > n:
        return None
    return m, n, tuple(p * n + q + 1 for p in range(i, i + r) for q in range(j, j + c))


@_fn("tiledlayout")
def tiledlayout_(nargout, args):
    """tiledlayout(m, n), tiledlayout('flow') and tiledlayout(fig, ...), with properties"""
    args = list(args)
    f = args.pop(0) if args and isinstance(args[0], Figure) else gcf()
    f.check_valid()
    pos = []
    while args and not _m._istext(args[0]):
        pos.append(args.pop(0))
    flow = not pos and "flow"
    if args and not pos and _m._istext(args[0]) and _m._text(args[0]).lower() in ("flow", "vertical", "horizontal"):
        flow = _m._text(args.pop(0)).lower()
    if len(args) % 2:
        raise _m._err("tiledlayout: properties are given as pairs of a name and a value.")
    size = [v for a in pos for v in _vec(a)]
    if not flow and (len(size) != 2 or not all(v == math.floor(v) and v >= 1 for v in size)):
        raise _m._err("tiledlayout: the numbers of rows and columns must be positive integers.")
    m, n = (int(v) for v in size) if not flow else (1, 1)
    t = TiledLayout(None)
    t.parent = f
    _apply(t, {_m._text(args[i]): args[i + 1] for i in range(0, len(args), 2)})
    for c in list(f.children):
        c.delete()
    if f.__dict__.get("suptitle") is not None:
        f.suptitle.delete()
    f.children.append(t)
    t.props["GridSize"] = _colvec([m, n])
    t.flow = flow
    f.current_axes = None
    _callback(t, "CreateFcn")
    return t


def _clashes(t, tiles, size=None):
    """the pairs (i, j), i < j, of the (tile, rows, columns) in tiles that share a cell of the layout t, one of the given
    size; None when one doesn't fit"""
    cells = [_tile_grid(t, *a, size=size) for a in tiles]
    if not all(cells):
        return None
    owner, out = {}, set()
    for j, g in enumerate(cells):
        for q in g[2]:
            out |= {(i, j) for i in owner.setdefault(q, [])}
            owner[q].append(j)
    return out


def _grown(t, there, new):
    """the (rows, columns) to which the layout t, one that grows, must grow for the (tile, rows, columns) new beside
    those there, or None. Each keeps its tile's number and cells of its own: only what already shared cells may, and
    what has the numbers new asks for, which it replaces. A vertical layout only gets more rows, a horizontal one more
    columns"""
    m, n = (int(v) for v in _vec(t.props["GridSize"]))
    may = _clashes(t, there) or set()
    tiles = there + [new]
    by_columns = _m._text(t.props["TileIndexing"]) == "columnmajor"
    wide = lambda a: (a[1], a[2]) if by_columns else (a[2], a[1])
    numbers = lambda a: (a[0], a[0] + wide(a)[0])
    for i, a in enumerate(there):
        if numbers(a)[0] < numbers(new)[1] and numbers(new)[0] < numbers(a)[1]:
            may.add((i, len(there)))
    m, n = max([m] + [r for _, r, _ in tiles]), max([n] + [c for _, _, c in tiles])
    last = max(k for k, _, _ in tiles)
    # (along: the tiles in one run of the numbering; runs: how many of them)
    along, runs = (m, n) if by_columns else (n, m)
    # (runs of the same length leave everything in its place, so what new covers is there to be replaced)
    same = along == (int(_vec(t.props["GridSize"])[0 if by_columns else 1]))
    longer = t.flow == "flow" or t.flow == ("vertical" if by_columns else "horizontal")
    more = t.flow == "flow" or not longer
    first = [along]
    if longer:
        # (about square first; then the runs as long as they are, where the others stay in place; then longer ones, up
        # to one that holds every number, in which nothing new is shared)
        start = max(along, int(math.ceil(math.sqrt(last))) if more else -(-last // runs))
        first = [start, along] + list(range(start + 1, max(sum(wide(a)) + a[0] for a in tiles) + 1))
    for along in first:
        need = max([runs] + [-(-a[0] // along) + wide(a)[1] - 1 for a in tiles]) if more else runs
        size = (along, need) if by_columns else (need, along)
        shared = _clashes(t, tiles, size)
        if shared is not None and (same and not longer or shared <= may):
            return size
    return None


def _first_free(t, used, r, c):
    """the number of the first tile from which r-by-c tiles are free, or None"""
    m, n = (int(v) for v in _vec(t.props["GridSize"]))
    for k in range(1, m * n + 1):
        g = _tile_grid(t, k, r, c)
        if g is not None and not used & set(g[2]):
            return k
    return None


@_fn("nexttile")
def nexttile_(nargout, args):
    """nexttile, nexttile(k), nexttile([r c]), nexttile(k, [r c]) and nexttile(layout, ...): the axes of the next empty
    tile, or of the tile given, over r-by-c tiles"""
    args = list(args)
    if args and isinstance(args[0], TiledLayout):
        t = args.pop(0)
        t.check_valid()
        f = t.figure()
    else:
        f = gcf()
        t = _layout(f) or tiledlayout_(1, [f])
    flow = t.flow
    k, r, c = None, 1, 1
    for a in args:
        v = _vec(a) if _m._isnumlike(a) and not _m._istext(a) else []
        if len(v) not in (1, 2) or not all(x == math.floor(x) and x >= 1 for x in v):
            raise _m._err("nexttile: a tile is a positive integer, and a span two of them.")
        if len(v) == 1 and k is None:
            k = int(v[0])
        else:
            r, c = (int(x) for x in v) if len(v) == 2 else (r, c)
    here = [a for a in t.children if isinstance(a, Axes) and a.valid and getattr(a, "tile", None)]
    m, n = (int(v) for v in _vec(t.props["GridSize"]))
    if flow and k is None:
        # (a flow layout grows to fit, about square, its axes placed again in turn; a vertical one is a column of
        # tiles, a horizontal one a row)
        spans = [a.tile[1:] for a in here] + [(r, c)]
        total = sum(p * q for p, q in spans)
        n = max([{"flow": int(math.ceil(math.sqrt(total))), "vertical": 1, "horizontal": sum(q for _, q in spans)}[flow]] + [q for _, q in spans])
        m, at = max(1, -(-total // n)), None
        while at is None:
            # (another row until every one fits)
            t.props["GridSize"] = _colvec([m, n])
            used, at = set(), []
            for p, q in spans:
                k = _first_free(t, used, p, q)
                if k is None:
                    at, m = None, m + 1
                    break
                at.append(k)
                used |= set(_tile_grid(t, k, p, q)[2])
        for a, b in zip(here, at):
            a.tile = (b,) + tuple(a.tile[1:])
            a.grid = _tile_grid(t, *a.tile)
    elif flow and _tile_grid(t, k, r, c) is None:
        # (the axes there are keep their tiles' numbers)
        size = _grown(t, [a.tile for a in here], (k, r, c))
        if size is None:
            raise _m._err("nexttile: a %s layout has no room for %d-by-%d tiles from tile %d." % (flow, r, c, k))
        t.props["GridSize"] = _colvec(size)
        for a in here:
            a.grid = _tile_grid(t, *a.tile)
    if k is None:
        k = _first_free(t, set(q for a in here for q in a.grid[2]), r, c)
        if k is None:
            raise _m._err("nexttile: there is no empty tile left in the layout.")
    grid = _tile_grid(t, k, r, c)
    if grid is None:
        raise _m._err("nexttile: tile %d is outside the layout." % k)
    _select(f)
    # (the axes at that tile, whatever its span, when none is given)
    ax = next((a for a in here if a.tile[0] == k and (len(args) == 1 or a.tile[1:] == (r, c))), None)
    if ax is None:
        # (a new one replaces those it overlaps)
        for a in here:
            if set(a.grid[2]) & set(grid[2]):
                a.delete()
        ax = Axes(t, grid)
        ax.tile = (k, r, c)
        _callback(ax, "CreateFcn")
    f.current_axes = ax
    return ax


@_fn("peaks")
def peaks_(nargout, args):
    """MATLAB's sample function: z = 3(1-x)^2 e^{-x^2-(y+1)^2} - 10(x/5-x^3-y^5) e^{-x^2-y^2} - e^{-(x+1)^2-y^2}/3"""
    out_xy = None
    if len(args) >= 2:
        # (X and Y of compatible sizes: both taken to the common size for Z and the surface, as the formula's implicit
        # expansion gives; the X and Y returned are the inputs as given, Codex final round on #8833)
        out_xy = [args[0], args[1]]
        try:
            X, Y = (np.array(t, dtype=float) for t in np.broadcast_arrays(_m._farr(args[0]), _m._farr(args[1])))
        except ValueError:
            raise _m._err("Arrays have incompatible sizes for this operation.", "MATLAB:sizeDimensionsMustMatch")
    else:
        # (the one input: a vector, or an integer scalar greater than 1; a matrix or a smaller count is refused,
        # Codex train review on #12733)
        if args and _m._numel(args[0]) > 1:
            d = _m._dims(args[0])
            if len(d) > 2 or min(d) != 1:
                raise _m._err("peaks: the input must be a vector or an integer scalar greater than 1.")
            # (a vector: the grid over its values, [X,Y] = meshgrid(v))
            v = np.array(_vec(args[0]))
            n = len(v)
        else:
            if args and (_m._numel(args[0]) != 1 or not (_f(args[0]) > 1 and _f(args[0]) == math.floor(_f(args[0])))):
                raise _m._err("peaks: the input must be a vector or an integer scalar greater than 1.")
            n = int(_f(args[0])) if args else 49
            v = np.linspace(-3.0, 3.0, n) if n > 1 else np.array([-3.0])
        X = np.tile(v.reshape((1, -1)), (n, 1)).T.copy()
        Y = X.T.copy()
    Z = (3 * (1 - X) ** 2 * np.exp(-X ** 2 - (Y + 1) ** 2) - 10 * (X / 5 - X ** 3 - Y ** 5) * np.exp(-X ** 2 - Y ** 2)
         - np.exp(-(X + 1) ** 2 - Y ** 2) / 3)
    if nargout == 0:
        # (no output: the formula, as peaks's page prints it, and the surface drawn)
        _m._write("z =  3*(1-x).^2.*exp(-(x.^2) - (y+1).^2) ... \n   - 10*(x/5 - x.^3 - y.^5).*exp(-x.^2-y.^2) ... \n"
                  "   - 1/3*exp(-(x+1).^2 - y.^2) \n\n")
        _surface([_m._box(np.array(X)), _m._box(np.array(Y)), _m._box(Z)], False)
        return _m.NOVAL
    if nargout <= 1:
        return _m._box(Z)
    if out_xy is not None:
        return [_m.cp(out_xy[0]), _m.cp(out_xy[1]), _m._box(Z)][:nargout]
    return [_m._box(np.array(X)), _m._box(np.array(Y)), _m._box(Z)][:nargout]


@_fn("sphere")
def sphere_(nargout, args):
    ax = None
    if args and isinstance(args[0], Axes):
        ax, args = args[0], args[1:]
    n = int(_f(args[0])) if args else 20
    # ((n+1)-by-(n+1), as documented: rows follow the latitude phi from -pi/2 to
    # pi/2, columns the longitude theta from 0 to 2 pi, as Octave's sphere has
    # them; stored transposed)
    th = np.linspace(0.0, 2 * math.pi, n + 1)
    ph = np.linspace(-math.pi / 2, math.pi / 2, n + 1)
    X = np.array([[math.cos(p) * math.cos(t) for p in ph] for t in th])
    Y = np.array([[math.cos(p) * math.sin(t) for p in ph] for t in th])
    Z = np.array([[math.sin(p) for p in ph] for t in th])
    if nargout == 0:
        return _surface(([ax] if ax is not None else []) + [_m._box(X), _m._box(Y), _m._box(Z)], False)
    return [_m._box(X), _m._box(Y), _m._box(Z)][:max(1, nargout)]


@_fn("cylinder")
def cylinder_(nargout, args):
    ax = None
    if args and isinstance(args[0], Axes):
        ax, args = args[0], args[1:]
    r = _vec(args[0]) if args else [1.0, 1.0]
    if len(r) == 1:
        r = r * 2
    n = int(_f(args[1])) if len(args) > 1 else 20
    th = np.linspace(0, 2 * math.pi, n + 1)
    m = len(r)
    X = np.array([[r[i] * math.cos(t) for i in range(m)] for t in th])
    Y = np.array([[r[i] * math.sin(t) for i in range(m)] for t in th])
    Z = np.array([[i / (m - 1) for i in range(m)] for t in th])
    if nargout == 0:
        return _surface(([ax] if ax is not None else []) + [_m._box(X), _m._box(Y), _m._box(Z)], False)
    return [_m._box(X), _m._box(Y), _m._box(Z)][:max(1, nargout)]
