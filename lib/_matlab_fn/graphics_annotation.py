"""annotation: lines, arrows, text boxes, rectangles and ellipses placed on the figure, over its axes.

From MathWorks' documentation: the annotation page and the property pages of its seven objects (Line, Arrow,
DoubleEndArrow, TextArrow, TextBox, Rectangle, Ellipse): their properties, defaults and units, and that a text box
given a position keeps it (FitBoxToText 'off').  Those pages show the arrowheads and the place of an arrow's text only
as pictures; the shapes here are ours, drawn to look like them.

The annotations are kept in the figure's AnnotationPane (figure.annotations), which is not among its Children;
lib/_matlab_plot.py calls overlay() for the SVG drawn over the axes.
"""

import math
import re

import numpy as np

import _matlab as _m
import _matlab_plot as _p
import _matlab_tex as _tex
from _matlab import _err
from _matlab_fn import bi

_STYLES = ("-", "--", ":", "-.", "none")
_HEADS = ("plain", "ellipse", "vback1", "vback2", "vback3", "cback1", "cback2", "cback3", "fourstar", "rectangle", "diamond", "rose",
          "hypocycloid", "astroid", "deltoid", "none")
_FONT_UNITS = ("points", "inches", "centimeters", "normalized", "pixels")
# (points in a unit; a pixel is 1/96 inch, as the axes' Units have it)
_POINTS = {"points": 1.0, "inches": 72.0, "centimeters": 72 / 2.54, "pixels": 0.75}


def _c(s):
    return _m.Char(s)


def _black():
    return _p._rgb_value((0, 0, 0))


def _numbers(name, value, n):
    """value's n finite real numbers"""
    ok = _m._isnumlike(value) and not _m._istext(value) and _m._numel(value) == n and _m._farr(value).dtype.kind != "c"
    v = _p._vec(value) if ok else []
    if len(v) != n or not all(math.isfinite(t) for t in v):
        raise _err("%s must be %s." % (name, "a finite real number" if n == 1 else "%d finite real numbers" % n))
    return v


def _number(least=None, open_=False, most=None):
    def f(o, k, value):
        v = _numbers(k, value, 1)[0]
        if least is not None and (v <= least if open_ else v < least):
            raise _err("%s must be %s." % (k, "positive" if open_ else "%g or more" % least))
        if most is not None and v > most:
            raise _err("%s must be from %g to %g." % (k, least, most))
        return v
    return f


def _word(*words):
    def f(o, k, value):
        t = _m._text(value).lower() if _m._istext(value) else ""
        if t not in words:
            raise _err("%s must be one of %s." % (k, ", ".join("'%s'" % w for w in words)))
        return _c(t)
    return f


def _color(o, k, value):
    c = _p._color(value)
    if c != "none" and not all(0 <= t <= 1 for t in c):
        raise _err("%s: an RGB triplet's values are from 0 to 1." % k)
    return _p._rgb_value(c)


def _string(o, k, value):
    """String as it is kept: a character array, or a cell array of lines"""
    t = type(value)
    if t is _m.StrArr:
        return _m.Cell([_c(s) for s in value.a], value.shape) if len(value.a) != 1 else _c(value.a[0])
    if t is _m.Cell:
        if not all(_m._istext(e) for e in value.a):
            raise _err("String: every element of the cell array must be text.")
        return _m.cp(value)
    if _m._istext(value):
        return _m.cp(value) if t is _m.Char else _c(_m._text(value))
    if _m._isnumlike(value) and _m._numel(value) == 1 and _m._farr(value).dtype.kind != "c":
        return _c("%g" % _p._f(value))
    if _m._isnumlike(value) and _m._numel(value) == 0:
        return _c("")
    raise _err("String: text, a string array, a cell array of text or one number is supported in Sagebrush.")


def _interpreter(o, k, value):
    t = _word("tex", "latex", "none")(o, k, value)
    if _m._text(t) == "latex":
        raise _err("The 'latex' interpreter is not supported in Sagebrush: use 'tex' (MATLAB's TeX markup) or 'none'.")
    return t


def _font(o, k, value):
    t = _m._text(value).strip() if _m._istext(value) else ""
    if not t or len(t) > 64 or not all(ch.isalnum() or ch in " -_" for ch in t):
        raise _err("FontName must be the name of a font.")
    return _c(t)


_LINE = {"Color": _color, "LineStyle": _word(*_STYLES), "LineWidth": _number(0, True)}
_TEXT = {"String": _string, "Interpreter": _interpreter, "FontName": _font, "FontSize": _number(0, True),
         "FontWeight": _word("normal", "bold"), "FontAngle": _word("normal", "italic"), "FontUnits": _word(*_FONT_UNITS)}


class AnnotationPane(_p.GObj):
    """what holds a figure's annotations: its parent is the figure, whose Children don't list it"""
    _mclass = "matlab.graphics.shape.internal.AnnotationPane"
    TYPE = "annotationpane"

    def __init__(self, fig):
        _p.GObj.__init__(self, None, HandleVisibility=_c("off"))
        self.parent = fig
        fig.annotations = self

    def PARENTS(self):
        return ()

    def set_parent(self, new):
        raise _err("Parent: an annotation pane stays in its figure.")

    def delete(self):
        fig = self.parent
        _p.GObj.delete(self)
        if fig.__dict__.get("annotations") is self:
            fig.annotations = None


class Shape(_p.GObj):
    """an annotation.  CHECK: its own properties, each with what checks and converts a value"""
    TYPE = "annotation"
    CHECK = {}
    # (whether its text's markup is checked at each change: not until the call that makes it has set everything)
    made = False
    # (o.Position(1) = v sets Position, lib/_matlab.py: checked, and X and Y with it)
    sets_parts = True

    def get_prop(self, k):
        return _m.cp(self.props[k])

    def common(self):
        return {"Color": _black(), "LineStyle": _c("-"), "LineWidth": 0.5}

    def place(self):
        return {"Position": _p._colvec([0.3, 0.3, 0.1, 0.1]), "Units": _c("normalized")}

    def PARENTS(self):
        return (AnnotationPane,)

    def set_parent(self, new):
        if new is not self.parent:
            raise _err("Parent: moving an annotation to another figure is not supported in Sagebrush.")

    def mset(self, name, value):
        low = name.lower()
        if low not in ("parent", "children", "type") and not any(k.lower() == low for k in self.props):
            self.check_valid()
            raise _err("'%s' is not a property of %s annotation that Sagebrush has." % (name, self.WHAT), "MATLAB:class:InvalidProperty")
        _p.GObj.mset(self, name, value)

    def set_prop(self, k, value):
        if k == "Position":
            self.move(_numbers(k, value, 4))
        elif k == "Units":
            new = _m._text(_p._units_word(value))
            fig, old = self.figure(), _m._text(self.props[k])
            if new != old:
                at = _p._in_units(_p._normalized(_p._vec(self.props["Position"]), old, fig), new, fig)
                self.props[k] = _c(new)
                self.moved(at)
        elif k in self.CHECK:
            self.props[k] = self.CHECK[k](self, k, value)
        else:
            self.props[k] = value

    def move(self, at):
        self.moved(at)

    def moved(self, at):
        self.props["Position"] = _p._colvec(at)

    def pixels(self):
        """(x, y, width, height) in the figure's pixels, y down from its top: y is the lower end's"""
        fig = self.figure()
        w, h = _p._fig_size(fig)
        x, y, dx, dy = _p._normalized(_p._vec(self.props["Position"]), _m._text(self.props["Units"]), fig)
        return x * w, h - y * h, dx * w, dy * h

    def text(self, k):
        return _m._text(self.props[k])

    def stroke(self, k="Color", width="LineWidth", style="LineStyle"):
        """the SVG attributes of its lines, or None when there is nothing to draw"""
        c, ls = _p._hex(_p._rgbof(self.props[k])), self.text(style) if style else "-"
        if c is None or ls == "none":
            return None
        dash = _DASHES[ls]
        return 'stroke="%s" stroke-width="%s"%s' % (c, _n(_p._lw(self.props[width]) * _tex.PT), ' stroke-dasharray="%s"' % dash if dash else "")


from _graphics import DASHES as _DASHES, _fmt as _n


class _Between(Shape):
    """an annotation from one point to another: X and Y are its ends, and Position [x y dx dy]"""

    def place(self):
        return {"X": _p._colvec([0.3, 0.4]), "Y": _p._colvec([0.3, 0.4]), **Shape.place(self)}

    def set_prop(self, k, value):
        if k in ("X", "Y"):
            v = _numbers(k, value, 2)
            self.props[k] = _p._colvec(v)
            x, y = _p._vec(self.props["X"]), _p._vec(self.props["Y"])
            self.props["Position"] = _p._colvec([x[0], y[0], x[1] - x[0], y[1] - y[0]])
            return
        Shape.set_prop(self, k, value)

    def moved(self, at):
        Shape.moved(self, at)
        self.props["X"] = _p._colvec([at[0], at[0] + at[2]])
        self.props["Y"] = _p._colvec([at[1], at[1] + at[3]])

    # (the names of the properties of the heads at its two ends, before Style, Length and Width; "" is none)
    HEADS = ("", "")

    def draw(self):
        x, y, dx, dy = self.pixels()
        ends = [(x, y), (x + dx, y - dy)]
        far = math.hypot(dx, dy)
        color = _p._hex(_p._rgbof(self.props["Color"]))
        out, cut = [], [0.0, 0.0]
        for i, name in enumerate(self.HEADS):
            if not name or color is None or self.text(name + "Style") == "none":
                continue
            length, width = (_p._f(self.props[name + k]) * _tex.PT for k in ("Length", "Width"))
            points, inset = _head(self.text(name + "Style"))
            cut[i] = inset * length
            # (along the line, out of this end; an arrow of no length points to the right)
            a, b = ends[i], ends[1 - i]
            ux, uy = ((a[0] - b[0]) / far, (a[1] - b[1]) / far) if far else (1.0 if i else -1.0, 0.0)
            out.append('<path d="%s" fill="%s" stroke="none"/>' % (
                _path([(a[0] + p * length * ux - q * width * uy, a[1] + p * length * uy + q * width * ux) for p, q in points]), color))
        stroke = self.stroke()
        if stroke and far > sum(cut):
            (x0, y0), (x1, y1) = ends
            ux, uy = (x1 - x0) / far, (y1 - y0) / far
            out.insert(0, '<path d="%s" fill="none" %s/>' % (
                _path([(x0 + cut[0] * ux, y0 + cut[0] * uy), (x1 - cut[1] * ux, y1 - cut[1] * uy)], False), stroke))
        return "".join(out)


class Line(_Between):
    _mclass = "matlab.graphics.shape.Line"
    TYPE = "lineshape"
    WHAT = "a line"
    CHECK = _LINE

    def defaults(self):
        return {**self.common(), **self.place()}


def _head_props(name):
    return {name + "Style": _c("vback2"), name + "Length": 10.0, name + "Width": 10.0}


def _head_checks(name):
    return {name + "Style": _word(*_HEADS), name + "Length": _number(0), name + "Width": _number(0)}


class Arrow(_Between):
    _mclass = "matlab.graphics.shape.Arrow"
    TYPE = "arrowshape"
    WHAT = "an arrow"
    HEADS = ("", "Head")
    CHECK = {**_LINE, **_head_checks("Head")}

    def defaults(self):
        return {**self.common(), **_head_props("Head"), **self.place()}


class DoubleEndArrow(_Between):
    _mclass = "matlab.graphics.shape.DoubleEndArrow"
    TYPE = "doubleendarrowshape"
    WHAT = "a double arrow"
    HEADS = ("Head1", "Head2")
    CHECK = {**_LINE, **_head_checks("Head1"), **_head_checks("Head2")}

    def defaults(self):
        return {**self.common(), **_head_props("Head1"), **_head_props("Head2"), **self.place()}


class _Written:
    """what a text arrow and a text box share: their text and its font"""
    font_named = False

    def words(self):
        return {"String": _c(""), "Interpreter": _c("tex"), "FontName": _c("Helvetica"), "FontSize": 10.0, "FontWeight": _c("normal"),
                "FontAngle": _c("normal"), "FontUnits": _c("points")}

    def usual_font(self, k):
        """FontName or FontSize (with its units) at its default again"""
        usual = self.words()
        self.props[k] = usual[k]
        if k == "FontName":
            self.font_named = False
        else:
            self.props["FontUnits"] = usual["FontUnits"]
        self.touch()

    def set_words(self, k, value):
        """a text property set; False when k is another one"""
        if k not in _TEXT:
            return False
        old = self.props[k]
        new = _TEXT[k](self, k, value)
        if k == "FontUnits":
            pt = self.points()
            self.props[k] = new
            self.props["FontSize"] = pt / self.unit()
            return True
        self.props[k] = new
        if k == "FontName":
            self.font_named = True
        if self.made and k in ("String", "Interpreter"):
            try:
                self.check_text()
            except _m.MatlabError:
                self.props[k] = old
                raise
        return True

    def unit(self):
        """the points in one of its FontUnits"""
        u = self.text("FontUnits")
        return _POINTS[u] if u != "normalized" else _p._fig_size(self.figure())[1] * 0.75

    def points(self):
        return _p._f(self.props["FontSize"]) * self.unit()

    def check_text(self):
        self.lines()

    def lines(self, room=None):
        """its lines, each as TeX markup; room: the width in pixels past which a line is broken at a space"""
        s = self.props["String"]
        if type(s) is _m.Cell:
            rows = [r for e in s.a for r in _p._label_list(e)]
        else:
            rows = _p._label_list(s)
        rows = [r for row in rows for r in row.split("\n")]
        if not any(rows):
            return []
        size = self.points() * _tex.PT
        out, before = [], ""
        for r in rows:
            r = _p._tex(self, r)
            _tex.check(before + r)
            for part in _wrapped(before, r, room, size) if room is not None else [r]:
                out.append(before + part)
                before += _lasting(part)
        return out

    def block(self, room=None):
        """(its lines [(markup, width, height)], the block's width and height, in pixels)"""
        size = self.points() * _tex.PT
        rows = [(s,) + _measure(s, size) for s in self.lines(room)]
        return rows, max([r[1] for r in rows] + [0.0]), sum(r[2] for r in rows)

    def written(self, rows, x, y, width, ha, color, turn=""):
        """the SVG of rows, in a block width wide whose upper left corner is at (x, y)"""
        if color is None:
            return ""
        size = self.points() * _tex.PT
        attrs = ' fill="%s"' % color
        if self.text("FontWeight") == "bold":
            attrs += ' font-weight="bold"'
        if self.text("FontAngle") == "italic":
            attrs += ' font-style="italic"'
        if self.font_named:
            f = self.text("FontName")
            attrs += ' font-family="%s"' % ("monospace" if f.lower() == "fixedwidth" else f)
        anchor, at = {"left": ("start", 0.0), "center": ("middle", 0.5), "right": ("end", 1.0)}[ha]
        out = []
        for s, _, h in rows:
            if s:
                out.append('<text x="%s" y="%s" font-size="%s" text-anchor="%s"%s%s>%s</text>' % (
                    _n(x + at * width), _n(y + 0.79 * h), _n(size), anchor, attrs, turn, _tex.svg(_spaced(s), size)))
            y += h
        return "".join(out)


class TextArrow(_Written, _Between):
    _mclass = "matlab.graphics.shape.TextArrow"
    TYPE = "textarrowshape"
    WHAT = "a text arrow"
    HEADS = ("", "Head")
    CHECK = {**_LINE, **_head_checks("Head"), "TextColor": _color, "TextEdgeColor": _color, "TextBackgroundColor": _color,
             "TextRotation": _number(), "TextLineWidth": _number(0, True), "TextMargin": _number(0),
             "HorizontalAlignment": _word("left", "center", "right"),
             "VerticalAlignment": _word("top", "cap", "middle", "baseline", "bottom")}
    # (the alignments and the text's color that were given; the others follow the arrow)
    given = ()

    def defaults(self):
        return {**self.words(), "TextColor": _black(), "TextRotation": 0.0, "TextEdgeColor": _c("none"), "TextBackgroundColor": _c("none"),
                "TextLineWidth": 0.5, "TextMargin": 2.0, **self.common(), **_head_props("Head"), **self.place(),
                "HorizontalAlignment": _c("left"), "VerticalAlignment": _c("top")}

    def set_prop(self, k, value):
        if self.set_words(k, value):
            return
        _Between.set_prop(self, k, value)
        if k in ("TextColor", "HorizontalAlignment", "VerticalAlignment"):
            self.given = set(self.given) | {k}
        elif k == "Color" and "TextColor" not in self.given:
            self.props["TextColor"] = _m.cp(self.props[k])

    def sides(self):
        """the text's (horizontal, vertical) alignment at the arrow's tail: those given, else away from the arrow.
        The pages' pictures have the text beside the tail for an arrow at 27 degrees, at a corner for 31 and 46, and
        under it for 90: the turns at 30 and 60 are Sagebrush's"""
        x, y, dx, dy = self.pixels()
        turn = math.degrees(math.atan2(abs(dy), abs(dx)))
        ha = "center" if turn > 60 else "right" if dx > 0 else "left"
        va = "middle" if turn < 30 else "top" if dy > 0 else "bottom"
        if "HorizontalAlignment" in self.given:
            ha = self.text("HorizontalAlignment")
        if "VerticalAlignment" in self.given:
            va = {"cap": "top", "baseline": "bottom"}.get(self.text("VerticalAlignment"), self.text("VerticalAlignment"))
        return ha, va

    def draw(self):
        arrow = _Between.draw(self)
        rows, w, h = self.block()
        if not rows:
            return arrow
        ha, va = self.sides()
        x, y, _, _ = self.pixels()
        m, angle = _p._f(self.props["TextMargin"]), _p._f(self.props["TextRotation"])
        w2, h2 = w + 2 * m, h + 2 * m
        x0 = x - {"left": 0.0, "center": 0.5, "right": 1.0}[ha] * w2
        y0 = y - {"top": 0.0, "middle": 0.5, "bottom": 1.0}[va] * h2
        return arrow + _box(x0, y0, w2, h2, angle, (x, y), _p._hex(_p._rgbof(self.props["TextBackgroundColor"])), 1.0,
                            self.stroke("TextEdgeColor", "TextLineWidth", None)) + self.written(
            rows, x0 + m, y0 + m, w, ha, _p._hex(_p._rgbof(self.props["TextColor"])), _turn(angle, x, y))


class _Sized(Shape):
    """an annotation in a box: Position is [x y width height]"""

    def move(self, at):
        if at[2] < 0 or at[3] < 0:
            raise _err("Position: the width and the height must not be negative.")
        self.moved(at)


class TextBox(_Written, _Sized):
    _mclass = "matlab.graphics.shape.TextBox"
    TYPE = "textboxshape"
    WHAT = "a text box"
    CHECK = {**_LINE, "EdgeColor": _color, "BackgroundColor": _color, "FaceAlpha": _number(0, False, 1), "Margin": _number(0),
             "Rotation": _number(), "HorizontalAlignment": _word("left", "center", "right"),
             "VerticalAlignment": _word("top", "middle", "bottom", "cap", "baseline")}

    def defaults(self):
        return {"String": _c(""), "Color": _black(), **self.words(), "FitBoxToText": _c("on"), "EdgeColor": _black(),
                "BackgroundColor": _c("none"), "FaceAlpha": 1.0, "LineStyle": _c("-"), "LineWidth": 0.5, "Margin": 5.0, **self.place(),
                "Rotation": 0.0, "HorizontalAlignment": _c("left"), "VerticalAlignment": _c("top")}

    def set_prop(self, k, value):
        if not self.set_words(k, value):
            _Sized.set_prop(self, k, value)

    def move(self, at):
        _Sized.move(self, at)
        # (documented: a position given turns the fit off)
        self.props["FitBoxToText"] = _c("off")

    def draw(self):
        x, y, w, h = self.pixels()
        m = _p._f(self.props["Margin"])
        fit = self.text("FitBoxToText") == "on"
        rows, tw, th = self.block(None if fit else max(0.0, w - 2 * m))
        ha = self.text("HorizontalAlignment")
        left = {"left": 0.0, "center": 0.5, "right": 1.0}[ha]
        down = {"top": 0.0, "cap": 0.0, "middle": 0.5}.get(self.text("VerticalAlignment"), 1.0)
        # (where the text stands in the box asked for; a fitted box is trimmed around it there)
        ty = y - h + m + down * (h - 2 * m - th)
        if fit and rows:
            x += left * (w - 2 * m - tw)
            w, h, y = tw + 2 * m, th + 2 * m, ty + th + m
        angle = _p._f(self.props["Rotation"])
        return _box(x, y - h, w, h, angle, (x, y), _p._hex(_p._rgbof(self.props["BackgroundColor"])), _p._f(self.props["FaceAlpha"]),
                    self.stroke("EdgeColor")) + self.written(
            rows, x + m, ty, w - 2 * m, ha, _p._hex(_p._rgbof(self.props["Color"])), _turn(angle, x, y))


class Rectangle(_Sized):
    _mclass = "matlab.graphics.shape.Rectangle"
    TYPE = "rectangleshape"
    WHAT = "a rectangle"
    CHECK = {**_LINE, "FaceColor": _color, "FaceAlpha": _number(0, False, 1), "Rotation": _number()}

    def defaults(self):
        return {"Color": _black(), "FaceColor": _c("none"), "FaceAlpha": 1.0, "LineStyle": _c("-"), "LineWidth": 0.5, **self.place(),
                "Rotation": 0.0}

    def draw(self):
        x, y, w, h = self.pixels()
        return _box(x, y - h, w, h, _p._f(self.props["Rotation"]), (x, y), _p._hex(_p._rgbof(self.props["FaceColor"])),
                    _p._f(self.props["FaceAlpha"]), self.stroke())


class Ellipse(_Sized):
    _mclass = "matlab.graphics.shape.Ellipse"
    TYPE = "ellipseshape"
    WHAT = "an ellipse"
    CHECK = {**_LINE, "FaceColor": _color, "Rotation": _number()}

    def defaults(self):
        return {"Color": _black(), "FaceColor": _c("none"), "LineStyle": _c("-"), "LineWidth": 0.5, **self.place(), "Rotation": 0.0}

    def draw(self):
        x, y, w, h = self.pixels()
        return _box(x, y - h, w, h, _p._f(self.props["Rotation"]), (x, y), _p._hex(_p._rgbof(self.props["FaceColor"])), 1.0,
                    self.stroke(), True)


_LINES = {"line": Line, "arrow": Arrow, "doublearrow": DoubleEndArrow, "textarrow": TextArrow}
_SHAPES = {"rectangle": Rectangle, "ellipse": Ellipse, "textbox": TextBox}


# ---- drawing: the figure's pixels, y down

def _path(points, closed=True):
    return "M" + "L".join("%s %s" % (_n(x), _n(y)) for x, y in points) + ("Z" if closed else "")


def _turned(x, y, angle, at):
    """(x, y) turned counterclockwise by angle degrees about at"""
    c, s = math.cos(math.radians(angle)), math.sin(math.radians(angle))
    dx, dy = x - at[0], y - at[1]
    return at[0] + c * dx + s * dy, at[1] - s * dx + c * dy


def _turn(angle, x, y):
    return ' transform="rotate(%s %s %s)"' % (_n(-angle), _n(x), _n(y)) if angle else ""


def _box(x, y, w, h, angle, at, fill, alpha, stroke, ellipse=False):
    """a rectangle, or the ellipse in it, from its upper left corner, turned about at"""
    if fill is None and stroke is None:
        return ""
    if ellipse:
        # (four cubic arcs, their handles 4/3 tan(pi/8) of the half axes)
        k = 4 / 3 * math.tan(math.pi / 8)
        unit = [(1, 0)] + [p for a in range(4) for p in (
            _quarter(1, k, a), _quarter(k, 1, a), _quarter(0, 1, a))]
        q = ["%s %s" % tuple(map(_n, _turned(x + w / 2 * (1 + u), y + h / 2 * (1 + v), angle, at))) for u, v in unit]
        d = "M" + q[0] + "".join("C" + " ".join(q[i:i + 3]) for i in range(1, 13, 3)) + "Z"
    else:
        d = _path([_turned(u, v, angle, at) for u, v in ((x, y), (x + w, y), (x + w, y + h), (x, y + h))])
    return '<path d="%s" fill="%s"%s %s/>' % (d, fill or "none", ' fill-opacity="%s"' % _n(alpha) if fill and alpha < 1 else "", stroke or 'stroke="none"')


def _quarter(u, v, turns):
    for _ in range(turns):
        u, v = -v, u
    return u, v


def _head(style):
    """an arrowhead of length and width 1 with its point at (0, 0), as (points, how far behind the point the line ends)"""
    round_ = [2 * math.pi * i / 72 for i in range(72)]
    if style == "ellipse":
        return [(-0.5 + math.cos(t) / 2, math.sin(t) / 2) for t in round_], 0.5
    if style == "rectangle":
        return [(0, -0.5), (0, 0.5), (-1, 0.5), (-1, -0.5)], 0.5
    if style == "diamond":
        return [(0, 0), (-0.5, 0.5), (-1, 0), (-0.5, -0.5)], 0.5
    if style == "fourstar":
        r = 0.18
        return [(0, 0), (-0.5 + r, r), (-0.5, 0.5), (-0.5 - r, r), (-1, 0), (-0.5 - r, -r), (-0.5, -0.5), (-0.5 + r, -r)], 0.5
    if style == "astroid":
        return [(-0.5 + math.cos(t) ** 3 / 2, math.sin(t) ** 3 / 2) for t in round_], 0.5
    if style == "rose":
        # (r = |cos 2t|, four petals)
        return [(-0.5 + abs(math.cos(2 * t)) * math.cos(t) / 2, abs(math.cos(2 * t)) * math.sin(t) / 2) for t in round_], 0.5
    if style in ("deltoid", "hypocycloid"):
        # (the hypocycloid of three cusps; the page's pictures of the two are alike)
        return [(-0.5 + (2 * math.cos(t) + math.cos(2 * t)) / 6, (2 * math.sin(t) - math.sin(2 * t)) / 6) for t in round_], 0.5
    # (triangles: with a straight back, one notched by a V, or a curved one)
    notch = {"plain": 0.0, "vback1": 0.15, "vback2": 0.35, "vback3": 0.75, "cback1": 0.1, "cback2": 0.25, "cback3": 0.5}[style]
    if style.startswith("cback"):
        back = [(-1 + notch * (1 - t * t), t / 2) for t in (i / 8 for i in range(8, -9, -1))]
    else:
        back = [(-1, 0.5)] + [(-1 + notch, 0)] * (notch > 0) + [(-1, -0.5)]
    return [(0, 0)] + back, 1 - notch


# ---- text: its size is estimated (an SVG can't measure its text where it is made)

def _measure(s, size):
    """(width, height) in pixels of a line of TeX markup in a font of size pixels"""
    w, tall = [0.0], [size]

    def run(t, st):
        w[0] += sum(_tex._char_em(ch) for ch in t) * st["size"]
        tall[0] = max(tall[0], st["size"])
    _tex.walk(s, run, size)
    return w[0], 1.2 * tall[0]


_TOKEN = re.compile(r"\\(?:bf|it|sl|rm)(?![A-Za-z])|\\(?:fontname|fontsize|color(?:\[rgb\])?)\{[^}]*\}|\\[A-Za-z]+|\\.|[{} ]")


def _lasting(s):
    """the modifiers of a line of TeX markup that go on after it: those outside braces"""
    depth, out = 0, []
    for m in _TOKEN.finditer(s):
        t = m.group()
        if t in "{}":
            depth += 1 if t == "{" else -1
        elif depth == 0 and re.match(r"\\(?:bf|it|sl|rm)$|\\(?:fontname|fontsize|color)[\[{]", t):
            out.append(t)
    # (the empty group ends the last one's name)
    return "".join(out) + "{}" if out else ""


def _wrapped(before, s, room, size):
    """the line s of TeX markup, after the modifiers before, broken at spaces outside braces to fit in room pixels; a
    word that is longer stays whole"""
    depth, cuts = 0, []
    for m in _TOKEN.finditer(s):
        t = m.group()
        if t in "{}":
            depth += 1 if t == "{" else -1
        elif t == " " and depth == 0 and m.start():
            cuts.append(m.start())
    out, start = [], 0
    for i, end in enumerate(cuts + [len(s)]):
        if i and cuts[i - 1] >= start and _measure(before + s[start:end], size)[0] > room:
            out.append(s[start:cuts[i - 1]])
            before += _lasting(out[-1])
            start = cuts[i - 1] + 1
    return out + [s[start:]]


def _spaced(s):
    """s with the spaces that SVG would drop (at the ends, and all but one of several) as no-break spaces"""
    s = re.sub(r"  +", lambda m: "\u00a0" * len(m.group()), s)
    return re.sub(r"^ | $", "\u00a0", s)


def overlay(fig):
    """the SVG of fig's annotations, the first made at the bottom"""
    return "".join(o.draw() for o in fig.annotations.children if o.valid and _m._text(o.props["Visible"]) != "off")


@bi("annotation")
def annotation_(nargout, *args):
    """annotation(lineType, x, y), annotation(shapeType, [x y w h]), with an optional figure first and Name, Value last"""
    args = list(args)
    fig = None
    if args and not _m._istext(args[0]):
        fig = args.pop(0)
        if not isinstance(fig, _p.Figure):
            raise _err("annotation: the container must be a figure (panels and tabs are not supported in Sagebrush).")
        fig.check_valid()
    if not args:
        raise _err("Not enough input arguments.", "MATLAB:minrhs")
    kind = _m._text(args.pop(0)).lower() if _m._istext(args[0]) else ""
    cls = _LINES.get(kind) or _SHAPES.get(kind)
    if cls is None:
        raise _err("annotation: the type must be one of %s." % ", ".join("'%s'" % k for k in [*_LINES, *_SHAPES]))
    first = []
    n = 2 if kind in _LINES else 1
    if args and not _m._istext(args[0]):
        if len(args) < n or n == 2 and _m._istext(args[1]):
            raise _err("annotation: a line or an arrow needs both x and y.")
        names = ("X", "Y") if n == 2 else ("Position",)
        first = [(k, _p._colvec(_numbers(k, args.pop(0), 2 if n == 2 else 4))) for k in names]
    if len(args) % 2 or not all(_m._istext(k) for k in args[::2]):
        raise _err("annotation: properties are given as pairs of a name and a value.")
    fig = fig if fig is not None else _p.gcf()
    pane = fig.__dict__.get("annotations") or AnnotationPane(fig)
    o = cls(pane)
    try:
        for k, v in first + [(_m._text(args[i]), args[i + 1]) for i in range(0, len(args), 2)]:
            o.mset(k, v)
        if isinstance(o, _Written):
            o.check_text()
    except BaseException:
        # (a refused annotation is not left in the figure)
        o.delete()
        raise
    o.made = True
    _p._callback(o, "CreateFcn")
    return o if nargout else _m.NOVAL
