"""bubblecloud (lib/_matlab_fn/__init__.py: a file for each area, loaded at its first call).

The chart is an object of its own that stands where an axes would, and has only its own properties.  Its page says that
sizes are proportional to the values and leaves the picture open; Sagebrush's choices: a bubble's area is proportional to its
value, the bubbles are packed from the largest to the smallest around the middle (_pack), the groups' clouds likewise,
groups given as text are in sorted order, and a label too long for its bubble is shortened."""

import math

import numpy as np

import _matlab as _m
import _matlab_plot as _p
import _matlab_tex as _mtex
from _graphics import Primitive as _Primitive, _fmt, _esc
from _matlab import _err, _isnumlike, _istext, _numel, _text
from _matlab_fn import bi
from _matlab_fn.graphics_bubble import Unstated

_PT = 96 / 72  # (pixels, the figure's units, in a point)
_SIZE = 9 * _PT


class _Own(dict):
    """the chart's properties: any other, which an axes has and functions such as hold and xlim set, is an error"""

    def __missing__(self, k):
        raise _err("A bubble cloud is a chart of its own, without axes: it has no %s property, and hold and functions for axes "
                   "can't be used with it." % k, "MATLAB:class:InvalidProperty")

    def __setitem__(self, k, v):
        if k not in self:
            self.__missing__(k)
        dict.__setitem__(self, k, v)


class _Alone(list):
    """the chart's children: nothing can be drawn in it"""

    def append(self, o):
        raise _err("A bubble cloud can't be combined with other graphics objects.")


class BubbleCloud(Unstated, _p.Axes):
    _mclass = "matlab.graphics.chart.BubbleCloud"
    TYPE = "bubblecloud"
    UNSTATED = {"edgecolor": "EdgeColor", "fontsize": "FontSize", "fontcolor": "FontColor"}

    def defaults(self):
        return {"Title": _m.Char(""), "LegendTitle": _m.Char(""), "LegendVisible": _m.Char("off"), "FaceColor": _m.Char("flat"),
                "FaceAlpha": 0.6, "ColorOrder": np.array(_p.COLOR_ORDER).T.copy(), "MaxDisplayBubbles": 1000.0,
                "SizeData": np.zeros((0, 0)), "LabelData": _m.Cell([], (0, 0)), "GroupData": _m.Cell([], (0, 0)),
                "Position": None, "InnerPosition": None, "Units": _m.Char("normalized")}

    def reset_props(self):
        self.props = dict(self.props)
        _p.Axes.reset_props(self)
        self.props = _Own(self.props)

    def mget(self, name):
        if name.lower() == "title":
            self.check_valid()
            return _m.cp(self.title.props["String"])
        return super().mget(name)

    def get_prop(self, k):
        if k not in ("Title", "Position", "InnerPosition"):
            return self.props[k]
        return _p.Axes.get_prop(self, k)

    def set_prop(self, k, value):
        if k in ("LegendTitle", "Title") and not isinstance(value, _p.Text):
            _mtex.check(_p._text_value(value))
        elif k == "SizeData":
            _values(value)
        elif k == "LabelData":
            value = _given(value, "labels")
        elif k == "GroupData":
            _groups(value)
        elif k == "FaceAlpha":
            if not _isnumlike(value) or _numel(value) != 1 or not 0 <= _p._f(value) <= 1:
                raise _err("FaceAlpha must be a number from 0 to 1.")
        elif k in ("FontSize", "MaxDisplayBubbles"):
            if not _isnumlike(value) or _numel(value) != 1 or not _p._f(value) > 0:
                raise _err("%s must be a positive number." % k)
        elif k in ("FaceColor", "EdgeColor") and _istext(value) and _text(value) not in ("flat", "none"):
            raise _err("%s must be a color, 'flat' or 'none'." % k)
        if k in ("Title", "Position", "InnerPosition", "Units", "ColorOrder"):
            _p.Axes.set_prop(self, k, value)
        else:
            self.props[k] = value

    # (what an axes does and the chart doesn't)
    def _no_part(self, part):
        if part is not None:
            raise _err("legend and colorbar can't be used with a bubble cloud: it shows a legend when it has groups.")
    legend = property(lambda self: None, _no_part)
    colorbar = property(lambda self: None, _no_part)

    def holding(self):
        return False

    def is3d(self):
        return False

    def clear_children(self, hidden=False, keep=None):
        raise _err("cla can't be used with a bubble cloud: use clf or delete.")

    def newplot(self):
        """another plot takes the chart's place: an axes again"""
        self.props = dict(self.props)
        self.children = []
        self.__class__ = _p.Axes
        self.legend = self.colorbar = None
        self.reset()
        self.touch()

    def clouds(self):
        """[(name, [(value, label)])] of the groups, one without a name when there are none; the largest MaxDisplayBubbles
        of the positive, finite values"""
        v = _values(self.props["SizeData"])
        labels = _strings(self.props["LabelData"]) or [""] * len(v)
        names, of = _groups(self.props["GroupData"]) if _numel(self.props["GroupData"]) else ([""], [0] * len(v))
        if len(labels) != len(v) or len(of) != len(v):
            raise _err("bubblecloud: the labels and the groups must be as many as the sizes.")
        keep = sorted((i for i in range(len(v)) if 0 < v[i] < math.inf), key=lambda i: -v[i])
        most = _p._f(self.props["MaxDisplayBubbles"])
        keep = keep if len(keep) <= most else keep[:int(most)]
        out = [(name, []) for name in names]
        for i in keep:
            out[of[i]][1].append((v[i], labels[i]))
        return out

    def draw(self, mx, mfig=None):
        mx.axis("off")
        mx.set_xlim(0, 1)
        mx.set_ylim(0, 1)
        _p._set_title(self, mx)
        if _text(self.props["Visible"]) == "off":
            return
        cloud = _Cloud(self)
        if cloud.legend_w:
            x, y, w, h = mx._rect
            fw = _p._vec(self.figure().props["Position"])[2]
            mx._rect = (x, y, w - min(0.6 * w, cloud.legend_w / fw), h)
        mx._add(cloud)


class _Part(_p.GObj):
    """what makes the figure have something to show: the chart itself has no children"""
    TYPE = "bubblecloudpart"


def _values(v):
    if _istext(v) or not _isnumlike(v):
        raise _err("bubblecloud: the sizes must be a numeric vector.")
    if _m._farr(v).dtype.kind == "c" or not (_m._isvec(v) or _numel(v) == 1):
        raise _err("bubblecloud: the sizes must be a vector of real numbers.")
    v = _p._vec(v)
    if any(t < 0 for t in v):
        raise _err("bubblecloud: the sizes must not be negative.")
    return v


def _given(v, what):
    if type(v) not in (_m.Cell, _m.StrArr) and not _istext(v):
        raise _err("bubblecloud: the %s must be a cell array of character vectors or a string array." % what)
    if any(s is None for s in _strings(v)):
        raise _err("bubblecloud: missing strings are not supported in Sagebrush.")
    return _m.cp(v)


def _strings(v):
    return [_text(e) if _istext(e) else None for e in v.a] if type(v) is _m.Cell else list(v.a) if type(v) is _m.StrArr else [_text(v)]


def _groups(v):
    """(names, the index of each element's name) of a grouping vector"""
    t = [bool(x) for x in _p._vec(v)] if type(v) is bool or type(v) is np.ndarray and v.dtype.kind == "b" else None
    if t is not None:
        names = [b for b in (False, True) if b in t]
        return ["true" if b else "false" for b in names], [names.index(b) for b in t]
    if isinstance(v, _m.ValueObj):
        if v.mclass != "categorical":
            raise _err("bubblecloud: groups that are %s values are not supported in Sagebrush." % v.mclass)
        # (its elements and the order of its categories, as its own functions give them)
        names, t = (_strings(_m._B[f].call(1, [v])) for f in ("categories", "cellstr"))
        if any(s not in names for s in t):
            raise _err("bubblecloud: undefined elements in the groups are not supported in Sagebrush.")
        names = [s for s in names if s in t]
    else:
        t = _strings(_given(v, "groups"))
        names = sorted(set(t))
    at = {s: i for i, s in enumerate(names)}
    return names, [at[s] for s in t]


# ------------------------------------------------------------------ the picture

def _beside(a, b, r):
    """the centre of a circle of radius r that touches a and b, circles [x, y, r], on the right of the way from a to b.
    Derived here: with d the distance of a and b, p = a.r + r and q = b.r + r, it is (d^2 + p^2 - q^2)/(2d) along that way"""
    dx, dy = b[0] - a[0], b[1] - a[1]
    d = math.hypot(dx, dy)
    p, q = a[2] + r, b[2] + r
    u = (d + (p - q) * ((p + q) / d)) / 2
    h = math.sqrt(max(0.0, p * p - u * u))
    return a[0] + (dx * u + dy * h) / d, a[1] + (dy * u - dx * h) / d


def _pack(radii):
    """centres of circles of the given radii that touch and don't overlap, the largest in the middle.

    The outermost circles are kept as a ring, counterclockwise.  A circle goes outside, against the two neighbours of the
    ring nearest to the middle; if it would meet another of the ring there, those between are inside from then on, and it
    is tried against that one instead.  The ring gets shorter each time, so this ends."""
    order = sorted(range(len(radii)), key=lambda i: -radii[i])
    out = [(0.0, 0.0)] * len(radii)
    ring = []
    for n, i in enumerate(order):
        r = radii[i]
        if n == 0:
            c = [0.0, 0.0, r]
            ring.append(c)
        elif n == 1:
            c = [ring[0][2] + r, 0.0, r]
            ring.append(c)
        else:
            # (the pair whose touching point is nearest to the middle, turned to the ring's ends: b first, a last)
            m = len(ring)

            def far(k):
                a, b = ring[k], ring[(k + 1) % m]
                w = a[2] + b[2]
                return math.hypot((a[0] * b[2] + b[0] * a[2]) / w, (a[1] * b[2] + b[1] * a[2]) / w)
            k = min(range(m), key=far) if m > 2 else 1
            ring = ring[k + 1:] + ring[:k + 1]
            while True:
                x, y = _beside(ring[-1], ring[0], r)
                hit = None
                # (the others, the nearest along the ring first, from both ends)
                for j in range(1, (len(ring) + 1) // 2):
                    for e in (j, len(ring) - 1 - j):
                        o = ring[e]
                        if math.hypot(o[0] - x, o[1] - y) < (o[2] + r) * (1 - 1e-9):
                            hit = (e, e == j)
                            break
                    if hit:
                        break
                if hit is None:
                    break
                ring = ring[hit[0]:] if hit[1] else ring[:hit[0] + 1]
            c = [x, y, r]
            ring.append(c)
        out[i] = (c[0], c[1])
    return out


def _around(at, radii):
    """(x, y, R): a circle around all of them"""
    w = sum(r * r for r in radii)
    x = sum(p[0] * r * r for p, r in zip(at, radii)) / w
    y = sum(p[1] * r * r for p, r in zip(at, radii)) / w
    return x, y, max(math.hypot(p[0] - x, p[1] - y) + r for p, r in zip(at, radii))


def layout(groups):
    """[[(x, y, r)] for each group] for the groups' lists of positive values, a circle's area proportional to its value"""
    top = max([max(g) for g in groups if g] or [1.0])
    radii = [[max(math.sqrt(v / top), 1e-6) for v in g] for g in groups]
    packed = [_pack(r) for r in radii]
    rings = [_around(p, r) if r else (0.0, 0.0, 0.0) for p, r in zip(packed, radii)]
    full = [i for i, r in enumerate(radii) if r]
    places = dict(zip(full, _pack([rings[i][2] * 1.05 for i in full])))
    return [[(p[0] - rings[i][0] + places[i][0], p[1] - rings[i][1] + places[i][1], r) for p, r in zip(packed[i], radii[i])]
            for i in range(len(groups))]


class _Cloud(_Primitive):
    kind = "points"

    def __init__(self, chart):
        _Primitive.__init__(self, clip=False)
        p = chart.props
        groups = chart.clouds()
        self.count = sum(len(g) for _, g in groups)
        self.at = layout([[v for v, _ in g] for _, g in groups])
        self.labels = [[s for _, s in g] for _, g in groups]
        self.alpha = _p._f(p["FaceAlpha"])
        self.size = _p._f(p["FontSize"]) * _PT if "FontSize" in p else _SIZE
        self.ink = _p._hex(_p._rgbof(p["FontColor"])) if "FontColor" in p else "#000000"
        rows = chart.color_rows()

        def paint(v):
            t = _text(v).lower() if _istext(v) else None
            if v is None or t == "flat":
                return [_p._hex(rows[k % len(rows)]) for k in range(len(groups))]
            return [None if t == "none" else _p._hex(_p._rgbof(v))] * len(groups)
        self.face, self.edge = paint(p["FaceColor"]), paint(p.get("EdgeColor"))
        self.names, self.title, self.legend_w = [], [], 0.0
        if _text(p["LegendVisible"]) == "on" and _numel(p["GroupData"]):
            self.names = [_mtex.literal(n) for n, _ in groups]
            self.title = [t for t in _p._text_value(p["LegendTitle"]).split("\n") if t]
            self.legend_w = 36 + 0.6 * self.size * max(len(_mtex.plain(s)) for s in self.names + self.title)

    def svg(self, P):
        every = [c for g in self.at for c in g]
        out = ['<g class="sb-bubblecloud">']
        if every:
            x0, x1 = min(c[0] - c[2] for c in every), max(c[0] + c[2] for c in every)
            y0, y1 = min(c[1] - c[2] for c in every), max(c[1] + c[2] for c in every)
            s = min(P.w / (x1 - x0), P.h / (y1 - y0))
            left, top = P.left + (P.w - s * (x1 - x0)) / 2, P.top + (P.h - s * (y1 - y0)) / 2
            for g, labels, face, edge in zip(self.at, self.labels, self.face, self.edge):
                for (x, y, r), t in zip(g, labels):
                    cx, cy, r = left + s * (x - x0), top + s * (y1 - y), s * r
                    out.append('<circle cx="%s" cy="%s" r="%s" fill="%s" fill-opacity="%s"%s/>' % (
                        _fmt(cx), _fmt(cy), _fmt(r), _esc(face or "none"), _fmt(self.alpha), ' stroke="%s"' % _esc(edge) if edge else ""))
                    room = int(2 * r * 0.95 / (0.6 * self.size))
                    if len(t) > room:
                        t = t[:room - 1] + "\u2026" if room > 2 else ""
                    if t:
                        out.append(self.text(cx, cy, _mtex.literal(t), "middle"))
        if self.names:
            line = 1.5 * self.size
            x, y = P.left + P.w + 14, P.top + 8 + line / 2
            for t in self.title:
                out.append(self.text(x, y, t, "start", ' font-weight="bold"'))
                y += line
            for t, face, edge in zip(self.names, self.face, self.edge):
                out.append('<circle cx="%s" cy="%s" r="%s" fill="%s" fill-opacity="%s"%s/>' % (
                    _fmt(x + 6), _fmt(y), _fmt(0.4 * self.size), _esc(face or "none"), _fmt(self.alpha), ' stroke="%s"' % _esc(edge) if edge else ""))
                out.append(self.text(x + 18, y, t, "start"))
                y += line
        return "".join(out) + "</g>"

    def text(self, x, y, s, anchor, more=""):
        return '<text x="%s" y="%s" text-anchor="%s" dominant-baseline="middle" font-size="%s" fill="%s"%s>%s</text>' % (
            _fmt(x), _fmt(y), anchor, _fmt(self.size), _esc(self.ink or "none"), more, _mtex.MARKUP.svg(s, self.size))

    def describe(self):
        return "bubble cloud of %d bubble%s" % (self.count, "" if self.count == 1 else "s")


@bi("bubblecloud")
def bubblecloud_(nargout, *args):
    """bubblecloud(sz, labels, groups) with name-value properties: a chart of packed circles, one for each value"""
    args = list(args)
    f = None
    if args and isinstance(args[0], _m.HandleObj):
        f = args.pop(0)
    for i in range(1, len(args) - 1):
        if isinstance(args[i + 1], _m.HandleObj) and _istext(args[i]) and _text(args[i]).lower() == "parent":
            f = args[i + 1]
            args = args[:i] + args[i + 2:]
            break
    if f is not None and not isinstance(f, _p.Figure):
        raise _err("bubblecloud: only a figure is supported as the parent in Sagebrush; in a tiled layout, call nexttile first.")
    if f is not None:
        f.check_valid()
    if not args:
        raise _err("Not enough input arguments.", "MATLAB:minrhs")
    if getattr(args[0], "mclass", None) in ("table", "timetable"):
        raise _err("bubblecloud: a table of data is not supported in Sagebrush yet: give the variables, as in bubblecloud(t.sz, t.label).")
    sz, rest = args[0], args[1:]
    n = len(_values(sz))
    known = [k.lower() for k in BubbleCloud.defaults(None)] + list(BubbleCloud.UNSTATED)
    k = 0
    # (a single bubble's label may be a string by itself: text that names no property)
    while k < min(2, len(rest)) and (not _istext(rest[k]) or n == 1 and _text(rest[k]).lower() not in known):
        k += 1
    data = {"SizeData": sz}
    if k > 0:
        data["LabelData"] = _given(rest[0], "labels")
        if _numel(rest[0]) != n and not _istext(rest[0]):
            raise _err("bubblecloud: the labels must be as many as the sizes.")
    if k > 1:
        if len(_groups(rest[1])[1]) != n:
            raise _err("bubblecloud: the groups must be as many as the sizes.")
        data.update(GroupData=rest[1], LegendVisible=_m.Char("on"))
    rest = rest[k:]
    if len(rest) % 2 or any(not _istext(t) for t in rest[::2]):
        raise _err("bubblecloud: properties are given as pairs of a name and a value.")
    props = {_text(t): v for t, v in zip(rest[::2], rest[1::2])}
    f = f if f is not None else _p.gcf()
    old = _p._current_axes(f)
    if old is not None and old.holding():
        raise _err("bubblecloud: hold is on, and a bubble cloud can't be combined with other plots: use hold off or another figure.")
    # (the chart takes the place of the axes there, once its arguments are found good)
    b = BubbleCloud(None, None if old is None else old.grid)
    b.parent = f if old is None else old.parent
    b.reset_props()
    _Part(b, HandleVisibility=_m.Char("off"))
    b.children = _Alone(b.children)
    for name, v in list(data.items()) + list(props.items()):
        b.mset(name, _m.cp(v))
    b.clouds()
    if old is not None:
        for name in ("tile", "manual_pos"):
            if name in old.__dict__ and name not in b.__dict__:
                setattr(b, name, getattr(old, name))
        old.delete()
    b.parent.children.append(b)
    f.current_axes = b
    b.touch()
    _p._callback(b, "CreateFcn")
    return b if nargout else _m.NOVAL
