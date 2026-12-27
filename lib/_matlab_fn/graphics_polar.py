"""Polar axes and what is plotted in them: polaraxes, polarplot, polarscatter, polarhistogram, compassplot, fpolarplot,
the regions, and the functions of the r- and theta-axis; and the older polar, compass and ezpolar, which draw a circular
grid in Cartesian axes (lib/_matlab_fn/__init__.py: a file for each area, loaded at its first call).

PolarAxes is an Axes (lib/_matlab_plot.py) with the properties of the PolarAxes page. Its objects keep their angles
(radians) and radii in ThetaData and RData, and are projected onto the unit circle when the figure is drawn. A Cartesian
plotting function that meets polar axes goes through around() here.

Written from MathWorks' public documentation of these functions and property pages. What they leave open and is
Sagebrush's choice: the automatic r range (the rule of the other axes, from 0), the step of the angle lines when the
circle is partial, sizes of arrowheads, gaps and margins."""

import math
import re

import numpy as np

import _matlab as _m
import _matlab_plot as _p
import _matlab_tex as _mtex
from _matlab_fn import bi

_TAU = 2 * math.pi
_C, _err, _text, _istext = _m.Char, _m._err, _m._text, _m._istext
_GRAY = (0.5, 0.5, 0.5)
_NONE = np.zeros((0, 0))


# ------------------------------------------------------------------ values

def _reals(v, what):
    """a real numeric argument's elements as floats"""
    if _istext(v) or not _m._isnumlike(v):
        c = _m.class_(v)
        raise _err("%s: %s" % (what, "tables are not supported in Sagebrush." if c in ("table", "timetable") else "the value must be numeric, not %s." % c))
    if _m._farr(v).dtype.kind == "c":
        raise _err("%s: the value must be real." % what)
    return _p._vec(v)


def _word(value, words, what):
    t = _text(value).lower() if _istext(value) else ""
    if t not in words:
        raise _err("%s must be %s." % (what, " or ".join("'%s'" % w for w in words)))
    return t


def _angle(value, what):
    v = _reals(value, what)
    if len(v) != 1 or not math.isfinite(v[0]):
        raise _err("%s must be a finite number." % what)
    return v[0]


def _short(v):
    return _text(_m.num2str_(float(v)))


# ------------------------------------------------------------------ tick label formats

_FORMATS = {"usd": "$%,.2f", "eur": "\\x20AC%,.2f", "gbp": "\\x00A3%,.2f", "jpy": "\\x00A5%,d", "degrees": "%g\\x00B0",
            "percentage": "%g%%", "auto": "%g"}
_CONVERSION = re.compile(r"%([,+\-0#]*)(\d*)(?:\.(\d+))?([a-zA-Z])")


def _format_given(value):
    """a tick label format as it is kept: a predefined one by the format its page calls equivalent"""
    if not _istext(value):
        raise _err("The tick label format must be a character vector or string.")
    t = _text(value)
    t = _FORMATS.get(t.lower(), t)
    _format_parts(t)
    return t


def _format_parts(fmt):
    """(text before, (flags, width, precision, conversion), text after)"""
    code = lambda s: re.sub(r"\\x([0-9A-Fa-f]{4}|[0-9A-Fa-f]{2})", lambda m: chr(int(m.group(1), 16)), s).replace("''", "'")
    out, spec, i = ["", ""], None, 0
    while i < len(fmt):
        if fmt.startswith("%%", i):
            out[spec is not None] += "%"
            i += 2
        elif fmt[i] == "%":
            m = _CONVERSION.match(fmt, i)
            if m is None or m.group(4) not in "difeg" or spec is not None:
                raise _err("Invalid tick label format '%s': give one conversion %%d, %%i, %%f, %%e or %%g, with its flags, width and precision." % fmt)
            spec, i = m.groups(), m.end()
        else:
            out[spec is not None] += fmt[i]
            i += 1
    if spec is None:
        raise _err("Invalid tick label format '%s': it has no conversion such as %%g." % fmt)
    return code(out[0]), spec, code(out[1])


def _formatted(v, parts):
    before, (flags, width, precision, conv), after = parts
    a, tail, n = abs(v), "", None if precision is None else int(precision)
    if conv in "di":
        if v != math.floor(v):
            raise _err("The tick value %s is not an integer, which the label format's %%%s needs: use %%g or %%f." % (_short(v), conv))
        t = str(int(a)).rjust(n or 0, "0")
    elif conv == "f":
        t = "%.*f" % (6 if n is None else n, a)
    elif conv == "e":
        t, e = ("%.*e" % (6 if n is None else n, a)).split("e")
        tail = "\u00d710^{%d}" % int(e)
    elif n is None or a and not 1e-5 <= a < 1e10:
        t = _short(a)
    else:
        # (the page: the precision of %g is its largest number of decimals, without trailing zeros)
        t = "%.*f" % (n, a)
        if "." in t and "#" not in flags:
            t = t.rstrip("0").rstrip(".")
    if "#" in flags and conv in "feg" and "." not in t:
        t += "."
    if "," in flags:
        whole, dot, rest = t.partition(".")
        t = re.sub(r"(?<=\d)(?=(\d{3})+$)", ",", whole) + dot + rest
    sign = "-" if v < 0 else "+" if "+" in flags else ""
    w = int(width or 0)
    if "-" in flags:
        t = (sign + t + tail).ljust(w)
    elif "0" in flags:
        t = sign + t.rjust(w - len(sign), "0") + tail
    else:
        t = (sign + t + tail).rjust(w)
    return before + t + after


def _pi_label(v):
    """an angle in radians as a fraction of pi, when it is one of whole degrees; else the number"""
    d = v * 180 / math.pi
    k = round(d)
    if abs(d - k) > 1e-7:
        return _short(v)
    g = math.gcd(k, 180)
    n, q = k // g, 180 // g
    if n == 0:
        return "0"
    return ("-" if n < 0 else "") + ("" if abs(n) == 1 else str(abs(n))) + "\\pi" + ("" if q == 1 else "/%d" % q)


# ------------------------------------------------------------------ the axes

class _Cartesian(_m.MatlabError):
    """a Cartesian plotting function met polar axes (around, for those it is there for; an error for the others)"""

    def __init__(self):
        _m.MatlabError.__init__(self, "The current axes is polar, and this plot needs Cartesian axes: make them first, with figure, subplot, axes or nexttile.")


class PolarAxes(_p.Axes):
    _mclass = "matlab.graphics.axis.PolarAxes"
    TYPE = "polaraxes"
    SUMMARY = ("ThetaLim", "RLim", "ThetaAxisUnits", "ThetaDir", "ThetaZeroLocation")

    def defaults(self):
        on, off, auto = _C("on"), _C("off"), _C("auto")
        d = {"ThetaLim": None, "RLim": None, "ThetaAxisUnits": _C("degrees"), "ThetaDir": _C("counterclockwise"),
             "ThetaZeroLocation": _C("right"), "RDir": _C("normal"), "ThetaTick": None, "RTick": None, "ThetaTickLabel": None,
             "RTickLabel": None, "RAxisLocation": 80.0, "FontSize": 10.0,
             "ThetaLimMode": auto, "RLimMode": auto, "ThetaTickMode": auto, "RTickMode": auto, "ThetaTickLabelMode": auto,
             "RTickLabelMode": auto, "RAxisLocationMode": auto, "RTickLabelRotation": 0.0, "RTickLabelRotationMode": auto,
             "ThetaGrid": on, "RGrid": on, "ThetaColor": _p._rgb_value((0.15, 0.15, 0.15)), "RColor": _p._rgb_value((0.15, 0.15, 0.15)),
             "GridColor": _p._rgb_value((0.15, 0.15, 0.15)), "GridColorMode": auto, "GridAlpha": 0.15, "GridAlphaMode": auto,
             "GridLineStyle": _C("-"), "Layer": _C("bottom"), "LineWidth": 0.5, "Box": off, "Clipping": on, "Color": _p._rgb_value((1, 1, 1)),
             "TickLabelInterpreter": _C("tex"), "RAxis": None, "ThetaAxis": None, "Layout": None}
        base = _p.Axes.defaults(self)
        for k in ("NextPlot", "LineStyleOrder", "LineStyleCyclingMethod", "ColorOrder", "ColorOrderIndex", "CLim", "CLimMode", "Colormap",
                  "Visible", "Position", "InnerPosition", "Units", "Title", "Subtitle", "Legend", "ALim", "ALimMode", "Alphamap"):
            d[k] = base[k]
        return d

    def reset_props(self):
        self.formats = {"R": "%g", "Theta": None}
        _p.Axes.reset_props(self)

    # (no 3-D view, no axes linked to it)
    def is3d(self):
        return False

    def newplot(self):
        raise _Cartesian()

    def start(self):
        _p.Axes.newplot(self)

    def plain(self):
        # (with hold on they stay, and newplot refuses)
        return self if self.holding() else _swap(self, _p.Axes)

    def adopting(self, o):
        for c in [c for c in _p._members([o]) if not (isinstance(c, _p.Text) or hasattr(c, "draw_in"))] or [o] * isinstance(o, _p.Group):
            raise _err("A %s object can't be put in polar axes." % c.TYPE)

    # ---- its properties

    def auto(self, k):
        return _text(self.props[k + "Mode"]) == "auto"

    def degree(self):
        """one degree in the units of the theta-axis"""
        return math.pi / 180 if _text(self.props["ThetaAxisUnits"]) == "radians" else 1.0

    def data_range(self, axis):
        rs = [r for r in (c.rrange() for c in self.children if hasattr(c, "rrange")) if r is not None]
        return (min(r[0] for r in rs), max(r[1] for r in rs)) if rs else None

    def rlim(self):
        r = self.data_range("r")
        if self.auto("RLim"):
            top = max(abs(r[0]), abs(r[1])) if r is not None else 0.0
            return (0.0, float(_p._nice_limits(0.0, top)[1])) if top > 0 else (0.0, 1.0)
        lo, hi = _p._vec(self.props["RLim"])
        if math.isinf(lo):
            # (the data's own end; one below the other end when the data don't reach it)
            lo = r[0] if r is not None else 0.0
            lo = lo if lo < hi else hi - 1
        if math.isinf(hi):
            hi = r[1] if r is not None else 1.0
            hi = hi if hi > lo else lo + 1
        return lo, hi

    def thetalim(self):
        if self.auto("ThetaLim"):
            return 0.0, 360 * self.degree()
        return tuple(_p._vec(self.props["ThetaLim"]))

    def ticks(self, which):
        if not self.auto(which + "Tick"):
            return _p._vec(self.props[which + "Tick"])
        if which == "R":
            return _p._tick_values(*self.rlim())
        lo, hi = (t / self.degree() for t in self.thetalim())
        span = hi - lo
        step = next((s for s, least in ((30, 120), (15, 60), (10, 40), (5, 20), (2, 8), (1, 4)) if span >= least), None)
        if step is None:
            return [t * self.degree() for t in _p._tick_values(lo, hi)]
        k = math.ceil(lo / step - 1e-9)
        return [j * step * self.degree() for j in range(k, math.floor(hi / step + 1e-9) + 1)]

    def labels(self, which):
        if not self.auto(which + "TickLabel"):
            return _p._ticklabels(self.props[which + "TickLabel"])
        fmt = self.formats[which]
        if fmt is None and self.degree() != 1:
            return [_pi_label(t) for t in self.ticks(which)]
        parts = _format_parts(fmt or _FORMATS["degrees"])
        return [_formatted(t, parts) for t in self.ticks(which)]

    def get_prop(self, k):
        if k in ("RLim", "ThetaLim"):
            return _p._colvec(self.rlim() if k == "RLim" else self.thetalim())
        if k in ("RTick", "ThetaTick"):
            t = self.ticks(k[:-4])
            return _p._colvec(t) if t else _NONE
        if k in ("RTickLabel", "ThetaTickLabel"):
            t = self.labels(k[:-9])
            return _m.Cell([_C(s) for s in t], (len(t), 1))
        if k in ("RAxis", "ThetaAxis"):
            if self.__dict__.get(k) is None or not self.__dict__[k].valid:
                self.__dict__[k] = PolarRuler(self, k[:-4])
            return self.__dict__[k]
        if k == "Layout":
            return LayoutOptions(self) if self.in_tiles() else _NONE
        return _p.Axes.get_prop(self, k)

    def set_prop(self, k, value):
        mode = None
        if k in ("RAxis", "ThetaAxis", "Layout"):
            # (pax.ThetaAxis.Color = ...: the same object given back)
            if value is self.__dict__.get(k) or k == "Layout" and isinstance(value, LayoutOptions) and value.parent is self:
                return
            raise _err("%s can't be replaced: set its properties." % k)
        if k in ("RLim", "ThetaLim"):
            v = _reals(value, k)
            if len(v) != 2 or not v[0] < v[1]:
                raise _err("Value must be a 2-element vector of increasing numeric values.")
            if k == "ThetaLim" and not (math.isfinite(v[1] - v[0]) and v[1] - v[0] <= 360 * self.degree() * (1 + 1e-9)):
                raise _err("ThetaLim must be finite and no wider than the full circle.")
            value, mode = _p._colvec(v), "manual"
        elif k in ("RTick", "ThetaTick"):
            v = _reals(value, k)
            if not all(map(math.isfinite, v)) or not all(a < b for a, b in zip(v, v[1:])):
                raise _err("Value must be a vector of increasing numeric values.")
            value, mode = _p._colvec(v) if v else _NONE, "manual"
        elif k in ("RTickLabel", "ThetaTickLabel"):
            t = _p._ticklabels(value) if _istext(value) or type(value) in (_m.Cell, _m.StrArr) or _m._numel(value) else []
            for s in t:
                _p._tex_checked(self, s, "TickLabelInterpreter")
            value, mode = _m.Cell([_C(s) for s in t], (len(t), 1)), "manual"
        elif k in ("RAxisLocation", "RTickLabelRotation"):
            value, mode = _angle(value, k), "manual"
        elif k in ("RLimMode", "ThetaLimMode", "RTickMode", "ThetaTickMode", "RTickLabelMode", "ThetaTickLabelMode"):
            t = _word(value, ("auto", "manual"), k)
            if t == "manual" and self.auto(k[:-4]):
                # (frozen as they are now)
                self.props[k[:-4]] = self.get_prop(k[:-4])
            elif t == "auto":
                self.props[k[:-4]] = None
            value = _C(t)
        elif k in ("RAxisLocationMode", "RTickLabelRotationMode"):
            t = _word(value, ("auto", "manual"), k)
            if t == "auto":
                self.props[k[:-4]] = 80 * self.degree() if k == "RAxisLocationMode" else 0.0
            value = _C(t)
        elif k == "ThetaAxisUnits":
            t = _word(value, ("degrees", "radians"), k)
            if t != _text(self.props[k]):
                if not _istext(self.props["ThetaZeroLocation"]):
                    raise _err("ThetaAxisUnits: changing the units while ThetaZeroLocation is an angle is not supported in Sagebrush.")
                q = 180 / math.pi if t == "degrees" else math.pi / 180
                for name in ("ThetaLim", "ThetaTick"):
                    if not self.auto(name) and _m._numel(self.props[name]):
                        self.props[name] = _p._colvec([a * q for a in _p._vec(self.props[name])])
                self.props["RAxisLocation"] = 80 * (1.0 if t == "degrees" else q) if self.auto("RAxisLocation") else self.props["RAxisLocation"] * q
            value = _C(t)
        elif k == "ThetaDir":
            value = _C(_word(value, ("counterclockwise", "clockwise"), k))
        elif k == "RDir":
            value = _C(_word(value, ("normal", "reverse"), k))
        elif k == "Layer":
            value = _C(_word(value, ("bottom", "top"), k))
        elif k == "ThetaZeroLocation":
            value = _C(_word(value, ("right", "top", "left", "bottom"), k)) if _istext(value) else _angle(value, k)
        elif k == "GridLineStyle":
            value = _C(_word(value, ("-", "--", ":", "-.", "none"), k))
        elif k == "GridAlpha":
            value, mode = _angle(value, k), "manual"
            if not 0 <= value <= 1:
                raise _err("GridAlpha must be from 0 to 1.")
        elif k == "GridColor":
            mode = "manual"
        elif k not in self.defaults() or k in ("Title", "Subtitle", "CLim", "ColorOrder", "ColorOrderIndex", "Position", "InnerPosition", "Units",
                                              "LineStyleOrder", "LineStyleCyclingMethod"):
            _p.Axes.set_prop(self, k, value)
            return
        self.props[k] = value
        if mode is not None:
            self.props[k + "Mode"] = _C(mode)

    # ---- where things are drawn: on the unit circle

    def frame(self):
        self.rmin, self.rmax = self.rlim()
        q = 1.0 if self.degree() != 1 else math.pi / 180
        self.t0, self.t1 = (t * q for t in self.thetalim())
        self.full = self.t1 - self.t0 > _TAU * (1 - 1e-9)
        z = self.props["ThetaZeroLocation"]
        self.zero = {"right": 0.0, "top": math.pi / 2, "left": math.pi, "bottom": -math.pi / 2}[_text(z)] if _istext(z) else float(z) * q
        self.turn = -1.0 if _text(self.props["ThetaDir"]) == "clockwise" else 1.0
        self.outward = _text(self.props["RDir"]) == "normal"
        self.to_radians = q

    def xy(self, theta, r):
        """points on the unit circle's disk; NaN for what isn't shown: a radius below the lower end. From r = 0 or more,
        a negative radius is its size at the angle half a turn on, as polarplot's page says"""
        theta, r = np.array(theta, dtype=float), np.array(r, dtype=float)
        if self.rmin >= 0:
            theta, r = np.where(r < 0, theta + math.pi, theta), np.abs(r)
        with np.errstate(all="ignore"):
            f = (r - self.rmin) / (self.rmax - self.rmin)
            f = np.where(np.isfinite(theta) & np.isfinite(f) & (f >= -1e-12), f, np.nan)
            if not self.outward:
                f = np.where(f <= 1 + 1e-12, 1 - f, np.nan)
            a = self.zero + self.turn * np.where(np.isfinite(theta), theta, 0.0)
        return f * np.cos(a), f * np.sin(a)

    def inside(self, x, y):
        """whether points on the disk are within the limits"""
        with np.errstate(all="ignore"):
            ok = x * x + y * y <= 1 + 1e-9
            if not self.full:
                a = np.mod((np.arctan2(y, x) - self.zero) * self.turn - self.t0 + 1e-9, _TAU)
                ok &= (a <= self.t1 - self.t0 + 2e-9) | (x * x + y * y < 1e-18)
        return ok

    def clipped(self, x, y):
        """the parts of the polyline within the limits, NaN between them"""
        nan, convex = math.nan, self.full or self.t1 - self.t0 <= math.pi
        if len(x) < 2:
            return [], []
        rays = [] if self.full else [self.zero + self.turn * t for t in (self.t0, self.t1)]
        ok = self.inside(x, y)
        a, b = np.stack([x[:-1], y[:-1]]), np.stack([x[1:], y[1:]])
        whole = ok[:-1] & ok[1:] if convex else np.zeros(len(x) - 1, dtype=bool)
        with np.errstate(all="ignore"):
            # (of the others, those that come near the disk)
            d = b - a
            n = (d * d).sum(axis=0)
            t = np.clip(np.where(n > 0, -(a * d).sum(axis=0) / np.where(n > 0, n, 1.0), 0.0), 0.0, 1.0)
            near = ~whole & (((a + t * d) ** 2).sum(axis=0) <= 1 + 1e-9)
        edge = np.nonzero(np.diff(np.concatenate([[False], whole, [False]]).astype(int)))[0].tolist()
        runs = [(p, x[p:q + 1].tolist(), y[p:q + 1].tolist()) for p, q in zip(edge[::2], edge[1::2])]
        for k in np.nonzero(near)[0].tolist():
            runs += [(k, *part) for part in self.crossing(float(x[k]), float(y[k]), float(x[k + 1]), float(y[k + 1]), rays)]
        runs.sort(key=lambda r: r[0])
        xs, ys = [], []
        for _, px, py in runs:
            if xs and xs[-1] == px[0] and ys[-1] == py[0]:
                px, py = px[1:], py[1:]
            elif xs:
                xs.append(nan)
                ys.append(nan)
            xs += px
            ys += py
        return xs, ys

    def crossing(self, ax, ay, bx, by, rays):
        """the parts of one segment within the limits"""
        dx, dy = bx - ax, by - ay
        at = [0.0, 1.0]
        a, b, c = dx * dx + dy * dy, ax * dx + ay * dy, ax * ax + ay * ay - 1
        if a > 0 and b * b > a * c:
            s = math.sqrt(b * b - a * c)
            at += [(-b - s) / a, (-b + s) / a]
        for w in rays:
            d = dx * math.sin(w) - dy * math.cos(w)
            if d:
                at.append((ay * math.cos(w) - ax * math.sin(w)) / d)
        at = sorted(t for t in at if 0 <= t <= 1)
        mid = np.array([(s + t) / 2 for s, t in zip(at, at[1:])])
        seen = self.inside(ax + mid * dx, ay + mid * dy).tolist()
        on = lambda t: (ax, ay) if t == 0 else (bx, by) if t == 1 else (ax + t * dx, ay + t * dy)
        return [tuple(map(list, zip(on(s), on(t)))) for s, t, o in zip(at, at[1:], seen) if o and t > s]

    def arc(self, f, a, b):
        n = max(2, int(math.ceil(abs(b - a) / (math.pi / 90))) + 1)
        w = [self.zero + self.turn * (a + (b - a) * k / (n - 1)) for k in range(n)]
        return [f * math.cos(v) for v in w], [f * math.sin(v) for v in w]

    def pieces(self, a, b):
        """the parts of the angles a to b within the theta limits (each a turn or more away counted too)"""
        a, b = min(a, b), max(a, b)
        if b - a >= _TAU * (1 - 1e-12):
            return [(self.t0, self.t1)]
        k = math.ceil((self.t0 - b) / _TAU - 1e-12)
        out = []
        while a + k * _TAU < self.t1 - 1e-12:
            lo, hi = max(a + k * _TAU, self.t0), min(b + k * _TAU, self.t1)
            if hi > lo + 1e-12:
                out.append((lo, hi))
            k += 1
        return out

    def sector(self, mx, a, b, lo, hi, face, edge, width=0.5, style="-", alpha=None, label=None):
        """the filled area of the angles a to b and the radii lo to hi, within the limits"""
        lo, hi = max(min(lo, hi), self.rmin), min(max(lo, hi), self.rmax)
        if not hi > lo:
            return
        f = [(r - self.rmin) / (self.rmax - self.rmin) for r in (lo, hi)]
        if not self.outward:
            f = [1 - f[1], 1 - f[0]]
        for s, t in self.pieces(a, b):
            ox, oy = self.arc(f[1], s, t)
            ix, iy = self.arc(f[0], t, s) if f[0] > 0 else ([0.0], [0.0])
            whole = t - s >= _TAU * (1 - 1e-9)
            if face is not None:
                mx.fill(ox + (ix if f[0] > 0 or not whole else []), oy + (iy if f[0] > 0 or not whole else []), color=_p._hex(face),
                        alpha=alpha, linewidth=0, **({"label": label} if label else {}))
                label = None
            if edge is not None and style != "none":
                if whole:
                    ex, ey = ox + ([math.nan] + ix if f[0] > 0 else []), oy + ([math.nan] + iy if f[0] > 0 else [])
                else:
                    ex, ey = ox + ix + ox[:1], oy + iy + oy[:1]
                mx.plot(ex, ey, color=_p._hex(edge), linewidth=_p._lw(width), linestyle=style)

    def grid_lines(self, mx):
        style, width = _text(self.props["GridLineStyle"]), _p._lw(self.props["LineWidth"])
        color = lambda k: _p._hex(_p._rgbof(self.props[k if self.auto("GridColor") else "GridColor"]))
        kw = {"alpha": float(self.props["GridAlpha"]), "linewidth": width, "linestyle": style}
        circles, spokes = ([], []), ([], [])
        for t in self.ticks("R"):
            f = (t - self.rmin) / (self.rmax - self.rmin)
            f = f if self.outward else 1 - f
            if -1e-9 <= f <= 1 + 1e-9 and f > 1e-9:
                for o, v in zip(circles, self.arc(f, self.t0, self.t1)):
                    o += v + [math.nan]
        for t in self.shown_angles():
            for o, v in zip(spokes, (math.cos, math.sin)):
                o += [0.0, v(self.zero + self.turn * t[1]), math.nan]
        for name, (x, y) in (("R", circles), ("Theta", spokes)):
            if x and style != "none" and _text(self.props[name + "Grid"]) == "on":
                mx.plot(x, y, color=color(name + "Color"), **kw)
        x, y = self.arc(1.0, self.t0, self.t1)
        if not self.full:
            x, y = x + [0.0, x[0]], y + [0.0, y[0]]
        mx.plot(x, y, color=_p._hex(_p._rgbof(self.props["ThetaColor"])), alpha=0.3, linewidth=width)

    def shown_angles(self):
        """(number of the tick, its angle) for the angle ticks within the limits, one for each direction"""
        out, had = [], set()
        for k, t in enumerate(self.ticks("Theta")):
            t *= self.to_radians
            turn = round(math.fmod(math.fmod(t, _TAU) + _TAU, _TAU) * 1e7) % round(_TAU * 1e7)
            if self.t0 - 1e-9 <= t <= self.t1 + 1e-9 and turn not in had:
                had.add(turn)
                out.append((k, t))
        return out

    def tick_labels(self, mx):
        size = _p._points(self, 10.0)
        tex = lambda s: _p._tex(self, s, "TickLabelInterpreter")
        names = _p._cycled(self.labels("Theta"), len(self.ticks("Theta")))
        for k, t in self.shown_angles():
            w = self.zero + self.turn * t
            c, s = math.cos(w), math.sin(w)
            if names[k]:
                mx.text(1.05 * c, 1.05 * s, tex(names[k]), fontsize=size, color=_p._hex(_p._rgbof(self.props["ThetaColor"])),
                        ha="left" if c > 0.1 else "right" if c < -0.1 else "center", va="bottom" if s > 0.5 else "top" if s < -0.5 else "center")
        at = float(self.props["RAxisLocation"]) * self.to_radians
        if not self.full and self.auto("RAxisLocation"):
            at = self.t0
        w = self.zero + self.turn * at
        # (beside a partial circle, not on its edge)
        aside = 0.05 if not self.full and abs(at - self.t0) < 1e-9 else 0.0
        ox, oy = aside * self.turn * math.sin(w), -aside * self.turn * math.cos(w)
        ticks = self.ticks("R")
        for t, name in zip(ticks, _p._cycled(self.labels("R"), len(ticks))):
            f = (t - self.rmin) / (self.rmax - self.rmin)
            f = f if self.outward else 1 - f
            if name and -1e-9 <= f <= 1 + 1e-9:
                mx.text(f * math.cos(w) + ox, f * math.sin(w) + oy, tex(name), fontsize=size, color=_p._hex(_p._rgbof(self.props["RColor"])),
                        ha="center", va="center", rotation=float(self.props["RTickLabelRotation"]))

    def draw_polar(self, mx, mfig):
        """the axes on the renderer's axes mx (lib/_matlab_plot.py render)"""
        self.frame()
        cmap, clim = _p._MCmap(self.get_prop("Colormap")), _p._vec(self.get_prop("CLim"))
        shown = _text(self.props["Visible"]) == "on"
        labels = _p._legend_labels(self)
        kids = [c for c in self.children if c.valid and _text(c.props["Visible"]) == "on"]
        layer = lambda c: 0 if not isinstance(c, PolarRegion) else 1 if _text(c.props["Layer"]) == "top" else -1
        if shown and _p._rgbof(self.props["Color"]) is not None:
            x, y = self.arc(1.0, self.t0, self.t1)
            mx.fill(x + ([] if self.full else [0.0]), y + ([] if self.full else [0.0]), color=_p._hex(_p._rgbof(self.props["Color"])), linewidth=0)
        top = _text(self.props["Layer"]) == "top"
        if shown and not top:
            self.grid_lines(mx)
        for c in sorted(kids, key=layer):
            if isinstance(c, _p.Text):
                v = _p._vec(c.props["Position"])
                x, y = self.xy([v[0]], [v[1]])
                if x[0] == x[0]:
                    mx.text(float(x[0]), float(y[0]), _p._tex(c, _p._text_value(c.props["String"])), fontsize=_p._text_points(c),
                            color=_p._hex(_p._rgbof(c.props["Color"])), ha=_text(c.props["HorizontalAlignment"]),
                            va=_p._VA.get(_text(c.props["VerticalAlignment"]).lower(), "center"), rotation=_p._f(c.props["Rotation"]))
            elif hasattr(c, "draw_in"):
                c.draw_in(self, mx, labels.get(id(c)), cmap, clim)
            else:
                raise _err("A %s object can't be shown in polar axes." % c.TYPE)
        if shown:
            if top:
                self.grid_lines(mx)
            self.tick_labels(mx)
        _p._set_title(self, mx)
        # (a partial circle fills the axes; room around it for the labels)
        x, y = self.arc(1.0, self.t0, self.t1)
        if not self.full:
            x, y = x + [0.0], y + [0.0]
        room = 0.16 * max(max(x) - min(x), max(y) - min(y)) / 2
        mx.set_xlim(min(x) - 1.6 * room, max(x) + 1.6 * room)
        mx.set_ylim(min(y) - room, max(y) + room)
        mx.set_aspect("equal", adjustable="box")
        mx.axis("off")
        if self.legend is not None and _text(self.legend.props["Visible"]) == "on" and self.legend.shown():
            _p._draw_legend(self.legend, mx)
        if self.colorbar is not None and _text(self.colorbar.props.get("Visible", _C("on"))) == "on":
            if not _p._bar_inside(self.colorbar):
                fx, fy, fw, fh = mx._rect
                mx._rect = (fx, fy, fw * 0.92, fh)
            _p._draw_colorbar(self.colorbar, cmap, clim, mx, mfig)


class _Part(_p.GObj):
    """what belongs to polar axes without being among their children, and is gone with them"""

    @property
    def valid(self):
        return self.alive and (self.parent is None or self.parent.valid)

    @valid.setter
    def valid(self, v):
        self.alive = v

    def __init__(self, ax):
        _p.GObj.__init__(self, None)
        self.parent = ax

    def PARENTS(self):
        return ()

    def set_parent(self, new):
        raise _err("Parent: the %s stays with its axes." % self.TYPE)


class PolarRuler(_Part):
    """RAxis, ThetaAxis: the axis' properties under a ruler's names"""
    _mclass = "matlab.graphics.axis.decoration.NumericRuler"
    TYPE = "numericruler"
    NAMES = {"Color": "Color", "Limits": "Lim", "LimitsMode": "LimMode", "TickValues": "Tick", "TickValuesMode": "TickMode",
             "TickLabels": "TickLabel", "TickLabelsMode": "TickLabelMode", "TickLabelFormat": None}

    def __init__(self, ax, which):
        self.which = which
        _Part.__init__(self, ax)

    def defaults(self):
        # (the format last, past what a display shows: in radians the default one can't be returned)
        d = dict.fromkeys(k for k in self.NAMES if k != "TickLabelFormat")
        d.update({k: _C(v) for k, v in (("HandleVisibility", "on"), ("Tag", ""), ("Visible", "on"), ("CreateFcn", ""), ("DeleteFcn", ""))})
        d["TickLabelFormat"] = None
        return d

    def get_prop(self, k):
        if k == "TickLabelFormat":
            return _format_now(self.parent, self.which)
        return self.parent.get_prop(self.which + self.NAMES[k]) if k in self.NAMES else self.props[k]

    def set_prop(self, k, value):
        if k == "TickLabelFormat":
            self.parent.formats[self.which] = _format_given(value)
        elif k in self.NAMES:
            self.parent.mset(self.which + self.NAMES[k], value)
        else:
            self.props[k] = value


def _format_now(ax, which):
    fmt = ax.formats[which]
    if fmt is None and ax.degree() != 1:
        raise _err("The default format of the theta-axis in radians, multiples of pi, has no text in Sagebrush: set one first.")
    return _C(fmt or _FORMATS["degrees"])


class LayoutOptions(_Part):
    """pax.Layout in a tiled layout: Tile and TileSpan"""
    _mclass = "matlab.graphics.layout.TiledChartLayoutOptions"
    TYPE = "layoutoptions"

    def defaults(self):
        return {"Tile": None, "TileSpan": None}

    def get_prop(self, k):
        if k not in ("Tile", "TileSpan"):
            return self.props[k]
        t = self.parent.tile
        return float(t[0]) if k == "Tile" else _p._colvec(t[1:])

    def set_prop(self, k, value):
        if k not in ("Tile", "TileSpan"):
            raise _err("Unrecognized property '%s' for class '%s'." % (k, self._mclass), "MATLAB:class:InvalidProperty")
        if _istext(value):
            raise _err("Layout.Tile: the tiles around the grid ('%s') are not supported in Sagebrush." % _text(value))
        v = _reals(value, k)
        if len(v) != (1 if k == "Tile" else 2) or not all(math.isfinite(x) and x == math.floor(x) and x >= 1 for x in v):
            raise _err("Layout.%s must be %s." % (k, "a positive integer" if k == "Tile" else "two positive integers"))
        ax, v = self.parent, tuple(int(x) for x in v)
        new = v + tuple(ax.tile[1:]) if k == "Tile" else (ax.tile[0],) + v
        lay = ax.parent
        if _p._tile_grid(lay, *new) is None:
            others = [a for a in lay.children if a is not ax and isinstance(a, _p.Axes) and getattr(a, "tile", None)]
            size = _p._grown(lay, [a.tile for a in others], new) if lay.flow else None
            if size is None:
                raise _err("Layout.%s: the layout has no such tiles." % k)
            lay.props["GridSize"] = _p._colvec(size)
            for a in others:
                a.grid = _p._tile_grid(lay, *a.tile)
        ax.tile, ax.grid, ax.manual_pos = new, _p._tile_grid(lay, *new), None
        ax.touch()


# ------------------------------------------------------------------ what is plotted

class _Polar:
    """the data of an object in polar axes, in the place of its Cartesian ones"""

    def PARENTS(self):
        return (PolarAxes,)

    def polar_defaults(self, d):
        for k in ("XData", "YData", "ZData"):
            d.pop(k, None)
        d.update({"ThetaData": np.zeros((0, 1)), "RData": np.zeros((0, 1)), "SeriesIndex": None})
        return d

    def set_prop(self, k, value):
        if k in ("ThetaData", "RData"):
            value = _p._colvec(_reals(value, k))
        elif k == "SeriesIndex":
            self.set_series(value)
            return
        super().set_prop(k, value)

    def get_prop(self, k):
        if k == "SeriesIndex":
            n = self.__dict__.get("series_given")
            return float(self.series + 1) if n is None else n
        return super().get_prop(k)

    def set_series(self, value):
        if _istext(value):
            n = _C(_word(value, ("none",), "SeriesIndex"))
        else:
            n = _angle(value, "SeriesIndex")
            if n < 1 or n != math.floor(n):
                raise _err("SeriesIndex must be a positive whole number or 'none'.")
        self.series_given = n
        if not self.fixed_color and self.PAINT:
            rows = self.parent.color_rows()
            self.color_at = None if _istext(n) else int(n) - 1
            self.props[self.PAINT] = _p._rgb_value(_GRAY if _istext(n) else rows[self.parent.slots(int(n) - 1)[0]])
    PAINT = "Color"

    def rrange(self):
        v = _m._farr(self.props["RData"]).reshape(-1)
        v = v[np.isfinite(v)] if v.size else v
        return (float(v.min()), float(v.max())) if v.size else None

    def extent(self, axis):
        return None

    def points(self, ax):
        t, r = _p._vec(self.props["ThetaData"]), _p._vec(self.props["RData"])
        if len(t) != len(r):
            raise _err("ThetaData and RData must have the same length.")
        return ax.xy(t, r)

    def clips(self, ax):
        return _text(ax.props["Clipping"]) == "on"


class PolarLine(_Polar, _p.Line):

    def defaults(self):
        return self.polar_defaults(_p.Line.defaults(self))

    def draw_in(self, ax, mx, label, cmap, clim):
        x, y = self.points(ax)
        style, marker = _text(self.props["LineStyle"]), _p._mpl_marker(_text(self.props["Marker"]))
        col = _p._hex(_p._rgbof(self.props["Color"]))
        if col is None:
            return
        back = _p._behind(ax) or "none"
        paint = lambda k, auto: auto if _istext(self.props[k]) and _text(self.props[k]) == "auto" else _p._hex(_p._rgbof(self.props[k])) or "none"
        edge = paint("MarkerEdgeColor", col)
        look = {"marker": marker, "markersize": float(_p._f(self.props["MarkerSize"])), "markeredgecolor": edge,
                "markerfacecolor": edge if marker == "." else paint("MarkerFaceColor", back)} if marker else {}
        kw = {"color": col, "linewidth": _p._lw(self.props["LineWidth"])}
        name = {"label": label} if label else {}
        ok = ax.inside(x, y) | np.isnan(x)
        if not self.clips(ax) or (ax.full or not x.size) and bool(ok.all()):
            mx.plot(x.tolist(), y.tolist(), linestyle=style, **kw, **look, **name)
            return
        if style != "none":
            cx, cy = ax.clipped(x, y)
            mx.plot(cx, cy, linestyle=style, **kw)
        if marker:
            mx.plot(x[ok].tolist(), y[ok].tolist(), linestyle="none", **kw, **look)
        if label:
            mx.plot([math.nan], [math.nan], linestyle=style, **kw, **look, **name)


class FunctionLine(PolarLine):
    """fpolarplot's curve: its data are Function's over the interval (over) it was plotted for"""
    _mclass = "matlab.graphics.function.FunctionLine"
    TYPE = "functionline"

    def defaults(self):
        d = {"Function": None}
        d.update(PolarLine.defaults(self))
        return d
    over = (0.0, _TAU)

    def set_prop(self, k, value):
        if k in ("ThetaData", "RData"):
            raise _err("%s of a function's curve is read-only: set Function." % k, "MATLAB:class:SetProhibited")
        if k == "Function":
            if not _m._iscallable(value):
                raise _err("Function must be a function handle.")
            t, r = _curve(value, *self.over, "Function")
            if _text(self.props["DisplayName"]) == _function_label(self.props[k]):
                self.props["DisplayName"] = _C(_function_label(value))
            self.props.update({k: value, "ThetaData": _p._colvec(t), "RData": _p._colvec(r)})
            return
        super().set_prop(k, value)


class CompassPlot(PolarLine):
    _mclass = "matlab.graphics.chart.primitive.PolarCompassPlot"
    TYPE = "compassplot"

    def defaults(self):
        d = PolarLine.defaults(self)
        for k in ("Marker", "MarkerSize", "MarkerFaceColor", "MarkerEdgeColor"):
            d.pop(k)
        return d

    def draw_in(self, ax, mx, label, cmap, clim):
        # (the origin: the disk's center, where the smallest radius is)
        x, y = self.points(ax)
        kw = {"color": _p._hex(_p._rgbof(self.props["Color"])), "linewidth": _p._lw(self.props["LineWidth"])}
        style = _text(self.props["LineStyle"])
        sx, sy, hx, hy = [], [], [], []
        for a, b in zip(x.tolist(), y.tolist()):
            if a != a:
                continue
            sx += [0.0, a, math.nan]
            sy += [0.0, b, math.nan]
            if a * a + b * b > 1e-18:
                w = math.atan2(b, a) + math.pi
                hx += [a + 0.09 * math.cos(w - 0.4), a, a + 0.09 * math.cos(w + 0.4), math.nan]
                hy += [b + 0.09 * math.sin(w - 0.4), b, b + 0.09 * math.sin(w + 0.4), math.nan]
        if self.clips(ax):
            sx, sy = ax.clipped(np.array(sx), np.array(sy))
            hx, hy = ax.clipped(np.array(hx), np.array(hy))
        if style != "none" and sx:
            mx.plot(sx, sy, linestyle=style, **kw)
        if hx:
            mx.plot(hx, hy, linestyle="-", **kw)
        if label:
            mx.plot([math.nan], [math.nan], linestyle=style, label=label, **kw)


class PolarScatter(_Polar, _p.Scatter):
    PAINT = "CData"
    series = 0

    def defaults(self):
        d = {"Marker": None, "MarkerEdgeColor": None, "MarkerFaceColor": None, "LineWidth": None}
        d.update(self.polar_defaults(_p.Scatter.defaults(self)))
        d["MarkerEdgeAlpha"] = 1.0
        return d

    def set_prop(self, k, value):
        if k == "CData":
            self.fixed_color = True
            value = _p._rgb_value(_p._color(value)) if _istext(value) else _m.cp(value)
        super().set_prop(k, value)

    def kind(self):
        """CData: 'one' color, a value for each point to 'map', or a color for each ('rows')"""
        c, n = self.props["CData"], _m._numel(self.props["RData"])
        d = _m._dims(c)
        if d == (1, 3):
            return "one"
        if 1 in d and _m._numel(c) == n:
            return "map"
        if d == (n, 3):
            return "rows"
        raise _err("The marker colors must be one color, a vector with a value for each point, or a matrix with a row for each point.")

    def crange(self):
        if self.kind() != "map":
            return None
        v = [t for t in _p._vec(self.props["CData"]) if math.isfinite(t)]
        return (min(v), max(v)) if v else None

    def draw_in(self, ax, mx, label, cmap, clim):
        x, y = self.points(ax)
        ok = np.isfinite(x) & (ax.inside(x, y) if self.clips(ax) else True)
        kind, c = self.kind(), self.props["CData"]
        if kind == "one":
            cols = [_p._hex(_p._rgbof(c))] * len(ok)
        elif kind == "rows":
            cols = [_p._hex(tuple(r)) for r in _m._mat(c).tolist()]
        else:
            w = (clim[1] - clim[0]) or 1.0
            v = _p._vec(c)
            ok &= np.isfinite(np.array(v))
            cols = [cmap._color((t - clim[0]) / w) if t == t and not math.isinf(t) else None for t in v]
        s = _p._vec(self.props["SizeData"])
        if len(s) not in (1, len(ok)):
            raise _err("SizeData must be a scalar or have a value for each point.")
        s = s * len(ok) if len(s) == 1 else s
        ok &= np.array(s) > 0
        at = np.nonzero(ok)[0].tolist()
        marker = _p._mpl_marker(_text(self.props["Marker"])) or "o"
        face, edge = self.props["MarkerFaceColor"], self.props["MarkerEdgeColor"]
        pick = lambda v: None if _istext(v) and _text(v) == "none" else [cols[k] for k in at] if _istext(v) and _text(v) in ("flat", "auto") else \
            [_p._hex(_p._rgbof(v))] * len(at)
        if marker in ("+", "*", ".", "x", "_", "|"):
            # (these have no inside: a dot is drawn in the edge's color)
            face = edge if marker == "." else _C("none")
        elif _istext(face) and _text(face) == "auto":
            back = _p._behind(ax)
            face = _C("none") if back is None else _p._rgb_value(_p._color(_C(back)))
        kw = {"marker": marker, "linewidths": _p._lw(self.props["LineWidth"])}
        xs, ys, sz = [float(x[k]) for k in at], [float(y[k]) for k in at], [s[k] for k in at]
        name = {"label": label} if label else {}
        for paint, alpha, filled in ((pick(face), "MarkerFaceAlpha", True), (pick(edge), "MarkerEdgeAlpha", False)):
            if paint is None or not at:
                continue
            look = {"facecolors": paint, "edgecolors": "none"} if filled else {"facecolors": "none", "edgecolors": paint}
            if marker in ("+", "*", ".", "x", "_", "|"):
                look = {"c": paint}
            o = _p._marker_alphas(self, alpha, len(ok))
            o = [o[k] for k in at]
            mx.scatter(xs, ys, s=sz, alpha=float(o[0]) if len(set(o)) == 1 else o, **look, **kw, **name)
            name = {}


class PolarHistogram(_p.Histogram):
    """bars around the center: BinEdges are angles in radians"""

    def PARENTS(self):
        return (PolarAxes,)

    def defaults(self):
        d = {k: None for k in ("Data", "Values", "NumBins", "BinEdges", "BinWidth", "BinLimits", "Normalization", "FaceColor", "EdgeColor")}
        have = _p.Histogram.defaults(self)
        for k in ("XData", "YData", "XEndPoints", "YEndPoints", "BarWidth", "Horizontal", "BaseValue", "GroupIndex", "GroupCount", "Labels", "Interpreter"):
            have.pop(k)
        d.update(have)
        d.update({"BinCounts": np.zeros((0, 1)), "DisplayStyle": _C("bar"), "LineWidth": 0.5, "LineStyle": _C("-")})
        return d

    def get_prop(self, k):
        if k == "BinLimits":
            e = _p._vec(self.props["BinEdges"])
            return _p._colvec([e[0], e[-1]])
        return self.props[k]

    def set_prop(self, k, value):
        if k in ("NumBins", "BinWidth", "BinLimits", "BinCounts", "Values", "Data"):
            raise _err("%s of a polar histogram can't be changed in Sagebrush: call polarhistogram again, or set BinEdges." % k)
        if k == "DisplayStyle":
            value = _C(_word(value, ("bar", "stairs"), k))
        if k == "BinEdges":
            if not _m._numel(self.props["Data"]):
                raise _err("BinEdges: this histogram was made from bin counts, without data.")
            self.bins(_edges_checked(value), None)
            return
        if k == "Normalization":
            _word(value, _NORMS, k)
            self.props[k] = _C(_text(value).lower())
            self.normalize()
            return
        self.props[k] = value

    def bins(self, edges, counts, limits=None):
        self.props["BinEdges"], self.props["NumBins"] = _p._colvec(edges), float(len(edges) - 1)
        w = [b - a for a, b in zip(edges, edges[1:])]
        self.props["BinWidth"] = w[0] if max(w) - min(w) < 1e-9 else _C("nonuniform")
        self.total = sum(counts) if counts is not None else _m._numel(self.props["Data"])
        self.props["BinCounts"] = _p._colvec(counts if counts is not None else _angle_counts(_p._vec(self.props["Data"]), edges, limits))
        self.normalize()

    def normalize(self):
        c, e, n = _p._vec(self.props["BinCounts"]), _p._vec(self.props["BinEdges"]), self.total or 1
        how = _text(self.props["Normalization"])
        if how in ("cumcount", "cdf"):
            s = 0.0
            for k in range(len(c)):
                s = c[k] = s + c[k]
        if how in ("probability", "cdf"):
            c = [v / n for v in c]
        elif how in ("countdensity", "pdf"):
            c = [v / (b - a) / (n if how == "pdf" else 1) for v, a, b in zip(c, e, e[1:])]
        self.props["Values"] = _p._colvec(c)

    def rrange(self):
        v = _p._vec(self.props["Values"])
        return (0.0, max(v)) if v else None

    def draw_in(self, ax, mx, label, cmap, clim):
        e, v = _p._vec(self.props["BinEdges"]), _p._vec(self.props["Values"])
        face, edge = (_p._rgbof(self.props[k]) for k in ("FaceColor", "EdgeColor"))
        width, style = self.props["LineWidth"], _text(self.props["LineStyle"])
        if _text(self.props["DisplayStyle"]) == "bar":
            for a, b, h in zip(e, e[1:], v):
                n = label
                ax.sector(mx, a, b, 0.0, h, face, edge, width, style, float(_p._f(self.props["FaceAlpha"])), n)
                label = None if h > 0 else label
            return
        # (the outline: an arc over each bin, the radii between them; the bars' color)
        t, r = [], []
        whole = e[-1] - e[0] >= _TAU * (1 - 1e-9)
        for a, b, h in zip(e, e[1:], v):
            n = max(2, int(math.ceil((b - a) / (math.pi / 90))) + 1)
            t += [a + (b - a) * k / (n - 1) for k in range(n)]
            r += [h] * n
        t, r = (t + t[:1], r + r[:1]) if whole else ([e[0]] + t + [e[-1]], [0.0] + r + [0.0])
        x, y = ax.clipped(*ax.xy(t, np.maximum(np.array(r), ax.rmin)))
        mx.plot(x, y, color=_p._hex(face or edge), linewidth=_p._lw(width), linestyle=style, **({"label": label} if label else {}))


class PolarRegion(_p.Patch):
    _mclass = "matlab.graphics.chart.decoration.PolarRegion"
    TYPE = "polarregion"

    def PARENTS(self):
        return (PolarAxes,)

    def defaults(self):
        return {"ThetaSpan": None, "RadiusSpan": None, "FaceColor": None, "EdgeColor": _C("none"), "FaceAlpha": 0.3, "LineWidth": 0.5,
                "LineStyle": _C("-"), "Layer": _C("bottom"), "SeriesIndex": _C("none"), "FaceColorMode": _C("auto"), "DisplayName": _C("")}

    def get_prop(self, k):
        if k == "FaceColor" and _text(self.props["FaceColorMode"]) == "auto":
            n = self.props["SeriesIndex"]
            return _p._rgb_value(_GRAY if _istext(n) else self.parent.color_rows()[self.parent.slots(int(n) - 1)[0]])
        return self.props[k]

    def set_prop(self, k, value):
        if k in ("ThetaSpan", "RadiusSpan"):
            v = _reals(value, k)
            if len(v) != 2:
                raise _err("%s must be a two-element vector." % k)
            value = _p._colvec(v)
        elif k == "Layer":
            value = _C(_word(value, ("bottom", "top"), k))
        elif k == "FaceColor":
            self.props["FaceColorMode"] = _C("manual")
        elif k == "FaceColorMode":
            t = _word(value, ("auto", "manual"), k)
            if t == "manual":
                self.props["FaceColor"] = self.get_prop("FaceColor")
            value = _C(t)
        elif k == "FaceAlpha":
            value = _angle(value, k)
            if not 0 <= value <= 1:
                raise _err("FaceAlpha must be from 0 to 1.")
        elif k == "SeriesIndex":
            if _istext(value):
                value = _C(_word(value, ("none",), k))
            else:
                value = _angle(value, k)
                if value < 1 or value != math.floor(value):
                    raise _err("SeriesIndex must be a positive whole number or 'none'.")
        self.props[k] = value

    def extent(self, axis):
        return None

    def crange(self):
        return None

    def rrange(self):
        v = [r for r in _p._vec(self.props["RadiusSpan"]) if math.isfinite(r)]
        return (min(v), max(v)) if v and not any(map(math.isnan, _p._vec(self.props["ThetaSpan"]))) else None

    def draw_in(self, ax, mx, label, cmap, clim):
        t, r = _p._vec(self.props["ThetaSpan"]), _p._vec(self.props["RadiusSpan"])
        if any(map(math.isnan, t + r)):
            return
        if any(map(math.isinf, t)):
            t = [0.0, _TAU]
        ax.sector(mx, t[0], t[1], r[0], r[1], _p._rgbof(self.get_prop("FaceColor")), _p._rgbof(self.props["EdgeColor"]), self.props["LineWidth"],
                  _text(self.props["LineStyle"]), float(self.props["FaceAlpha"]), label)


# ------------------------------------------------------------------ the axes a function draws in

def _explicit(args, name, polar=True):
    """(the axes given first or as Parent, or None; the other arguments)"""
    args, ax = list(args), None
    if args and isinstance(args[0], _p.Axes):
        ax = args.pop(0)
    else:
        for i in range(len(args) - 1):
            if isinstance(args[i + 1], _p.Axes) and _istext(args[i]) and _text(args[i]).lower() == "parent":
                ax = args[i + 1]
                del args[i:i + 2]
                break
    if ax is not None:
        ax.check_valid()
        if isinstance(ax, PolarAxes) != polar:
            raise _err("%s: the axes given must be %s axes." % (name, "polar" if polar else "Cartesian"))
    return ax, args


def _swap(old, cls):
    """new axes of the other kind in the place of old, which goes"""
    parent, f = old.parent, old.figure()
    new = cls(parent, old.grid)
    for k in ("tile", "manual_pos"):
        if k in old.__dict__:
            setattr(new, k, old.__dict__[k])
    new.props["Units"] = old.props["Units"]
    parent.children.remove(new)
    parent.children.insert(parent.children.index(old), new)
    old.delete()
    f.current_axes = new
    _p._callback(new, "CreateFcn")
    return new


def _ready(ax, name, polar=True, keep=False):
    """the axes to draw in: ax, or the current ones, made or replaced when they are of the other kind. With hold on, or
    keep (a function that only adds) when there is something in them, that is refused"""
    if ax is not None:
        return ax
    f = _p.gcf()
    ax = _p._current_axes(f)
    if ax is None:
        ax = f.current_axes = (PolarAxes if polar else _p.Axes)(f)
        _p._callback(ax, "CreateFcn")
    elif isinstance(ax, PolarAxes) != polar:
        if ax.holding() or keep and ax.children:
            raise _err("%s: the current axes are %s, and what they hold can't be shown together with this plot. Use hold off, or a new figure."
                       % (name, "Cartesian" if polar else "polar"))
        ax = _swap(ax, PolarAxes if polar else _p.Axes)
    return ax


# (Cartesian functions that use the axes as they are; those that begin a plot are found by PolarAxes.newplot)
_ONLY_CARTESIAN = frozenset("line patch xline yline xlabel ylabel zlabel xlim ylim zlim xticks yticks zticks xticklabels yticklabels zticklabels "
                            "view light camlight lighting material shading zoom pan rotate3d linkaxes daspect pbaspect isosurface isocaps contourslice "
                            "surface xscale yscale zscale xtickangle ytickangle ztickangle xtickformat ytickformat ztickformat xsecondarylabel "
                            "ysecondarylabel zsecondarylabel datetick animatedline rectangle xregion yregion constantplane hggroup "
                            "hgtransform tightPosition".split())


def around(f, name, nargout, args):
    """every graphics function's call once polar axes are in use (_matlab_plot.call)"""
    given = [a for v in args for a in (_m._handles(v) if type(v) is _m.HandleArr else [v]) if isinstance(v, (_p.Axes, _m.HandleArr))]
    for g in args:
        if isinstance(g, _p.Group):
            # (a group stands for its axes)
            while g is not None and not isinstance(g, _p.Axes):
                g = g.parent
            given += [g] * (g is not None)
    explicit = any(isinstance(a, PolarAxes) for a in given)
    ax = next((a for a in given if isinstance(a, PolarAxes)), None)
    if ax is None and not any(isinstance(a, _p.Axes) for a in given):
        fig = _p._current_figure()
        ax = _p._current_axes(fig) if fig is not None else None
    if not isinstance(ax, PolarAxes):
        return f(nargout, args)
    if name in _ONLY_CARTESIAN and not (nargout and name in ("isosurface", "isocaps")):
        raise _err("%s needs Cartesian axes; the axes are polar." % name)
    if name in ("axis", "grid", "box"):
        return _switch(name, ax, [a for a in args if not isinstance(a, _p.Axes)])
    try:
        return f(nargout, args)
    except _Cartesian:
        pass
    if explicit or ax.holding():
        raise _err("%s needs Cartesian axes, and can't add to polar ones. Use hold off, or a new figure." % name)
    _swap(ax, _p.Axes)
    return f(nargout, args)


def _switch(name, ax, args):
    """grid, box and axis on or off in polar axes"""
    names = {"axis": ["Visible"], "grid": ["ThetaGrid", "RGrid"], "box": ["Box"]}[name]
    if len(args) > 1 or not args and name == "axis" or args and not (_istext(args[0]) and _text(args[0]).lower() in ("on", "off")):
        raise _err("%s: in polar axes only 'on' and 'off' are supported in Sagebrush." % name)
    v = _text(args[0]).lower() if args else "off" if _text(ax.props[names[-1]]) == "on" else "on"
    for k in names:
        ax.props[k] = _C(v)
    ax.touch()


_p._around = around


def _out(nargout, r):
    return r if nargout else _m.NOVAL


def _handles_out(nargout, objs):
    return _out(nargout, _p._harr(objs))


def _props_from(args, k, name):
    """{Name: value} of the arguments from k on"""
    rest = args[k:]
    if len(rest) % 2 or not all(_istext(a) for a in rest[::2]):
        raise _err("%s: properties are given as pairs of a name and a value." % name)
    return {_text(a): v for a, v in zip(rest[::2], rest[1::2])}


def _numbers_first(args):
    """how many arguments come before the first text"""
    return next((k for k, a in enumerate(args) if _istext(a)), len(args))


def _made(objs, props):
    """the properties given, on every object made; none of them stays when one is refused"""
    try:
        for o in objs:
            _p._make(o, props)
    except BaseException:
        for o in objs:
            if o.valid:
                o.delete()
        raise
    return objs


def _numeric(v, name):
    if _istext(v) or not _m._isnumlike(v):
        _reals(v, name)
    return _m._farr(v).dtype.kind == "c"


def _pairs(theta, rho, name):
    """[(angles, radii)] for each set: theta and rho, or for theta None rho alone (complex numbers, or radii at angles
    evenly from 0 to 2*pi)"""
    if _numeric(rho, name) and theta is None:
        z = _m._farr(rho)
        theta, rho = _m._box(np.angle(z)), _m._box(np.abs(z))
    elif _m._farr(rho).dtype.kind == "c" or theta is not None and _numeric(theta, name):
        raise _err("%s: the angles and radii must be real." % name)
    if theta is None:
        M = [_p._vec(rho)] if _m._isvec(rho) else [c.tolist() for c in _m._mat(rho).T]
        # (evenly from 0 to 2*pi, both ends included; the one point of a scalar is at the end)
        return [([_TAU * k / (len(c) - 1) for k in range(len(c))] if len(c) > 1 else [_TAU] * len(c), c) for c in M]
    dt, dr = _m._dims(theta), _m._dims(rho)
    if len(dt) > 2 or len(dr) > 2:
        raise _err("%s: the angles and radii must be vectors or matrices." % name)
    vt, vr = 1 in dt, 1 in dr
    if not (vt and vr and _m._numel(theta) == _m._numel(rho) or vt and not vr and _m._numel(theta) in dr or vr and not vt and _m._numel(rho) in dt
            or dt == dr):
        raise _err("%s: the angles and radii must be vectors of the same length, matrices of the same size, or a vector as long as one dimension of the matrix." % name)
    return _p._columns(theta, rho)


# ------------------------------------------------------------------ the functions

@bi("polaraxes")
def polaraxes_(nargout, *args):
    """polar axes in the current figure or the parent given, with properties; polaraxes(pax) makes pax current"""
    args = list(args)
    if args and isinstance(args[0], _p.Axes):
        ax, rest = _explicit(args, "polaraxes")
        if rest:
            raise _err("polaraxes: too many arguments after the axes.")
        return _out(nargout, _p.axes_(1, [ax]))
    parent = None
    if args and isinstance(args[0], (_p.Figure, _p.TiledLayout)):
        parent = args.pop(0)
    props = _props_from(args, 0, "polaraxes")
    for k in [k for k in props if k.lower() == "parent"]:
        parent = props.pop(k)
        if not isinstance(parent, (_p.Figure, _p.TiledLayout)):
            raise _err("polaraxes: the parent must be a figure or a tiled layout.")
    if parent is not None:
        parent.check_valid()
        _p._select(parent.figure())
    parent = parent or _p.gcf()
    tiled = isinstance(parent, _p.TiledLayout)
    ax = PolarAxes(parent, _p._tile_grid(parent, 1, 1, 1) if tiled else None)
    if tiled:
        ax.tile = (1, 1, 1)
    before = parent.figure().current_axes
    parent.figure().current_axes = ax
    try:
        _p._apply(ax, props)
    except BaseException:
        ax.delete()
        parent.figure().current_axes = before
        raise
    _p._callback(ax, "CreateFcn")
    return _out(nargout, ax)


@bi("polarplot")
def polarplot_(nargout, *args):
    """lines in polar axes: polarplot(theta, rho), (rho), (Z), each with a LineSpec, several of them, and properties"""
    ax, args = _explicit(args, "polarplot")
    pos, props = _p._split_props(args)
    groups, i = [], 0
    while i < len(pos):
        if _istext(pos[i]):
            raise _err("polarplot: '%s' is not a line specification or the name of a property with a value." % _text(pos[i]))
        theta, rho = None, pos[i]
        i += 1
        if i < len(pos) and not _istext(pos[i]):
            theta, rho = rho, pos[i]
            i += 1
        spec = None
        if i < len(pos) and _istext(pos[i]):
            spec = _text(pos[i])
            _p._linespec(spec)
            i += 1
        groups.append((_pairs(theta, rho, "polarplot"), spec))
    if not groups:
        raise _err("Not enough input arguments.", "MATLAB:minrhs")
    ax = _ready(ax, "polarplot")
    ax.start()
    lines = [_p._new_line(ax, PolarLine, spec, {}, ThetaData=_p._colvec(t), RData=_p._colvec(r)) for sets, spec in groups for t, r in sets]
    return _handles_out(nargout, _made(lines, props))


@bi("compassplot")
def compassplot_(nargout, *args):
    """arrows from the center of polar axes: compassplot(theta, rho) and (Z), a color for each column, and properties"""
    ax, args = _explicit(args, "compassplot")
    n = _numbers_first(args)
    if not 1 <= n <= 2:
        raise _err("Not enough input arguments." if n == 0 else "Too many input arguments.")
    props = _props_from(args, n, "compassplot")
    if n == 1:
        # (complex numbers, real ones among them)
        _numeric(args[0], "compassplot")
        z = _m._farr(args[0])
        sets = _pairs(_m._box(np.angle(z)), _m._box(np.abs(z)), "compassplot")
    else:
        sets = _pairs(args[0], args[1], "compassplot")
    ax = _ready(ax, "compassplot")
    ax.start()
    out = []
    for t, r in sets:
        c = CompassPlot(ax, ThetaData=_p._colvec(t), RData=_p._colvec(r), Color=_p._rgb_value(ax.next_color()))
        c.color_at, c.series = ax.color_index - 1, ax.series_index
        ax.series_index += 1
        out.append(c)
    return _handles_out(nargout, _made(out, props))


def _curve(f, a, b, name):
    """angles and radii of r = f(theta) from a to b: 401 even angles, and more between them where the curve bends"""
    t = np.linspace(a, b, 401)
    r = _values(f, t, name)
    for _ in range(5):
        x, y = r * np.cos(t), r * np.sin(t)
        good = np.isfinite(x) & np.isfinite(y)
        if not good.any():
            break
        size = max(float(np.ptp(x[good])), float(np.ptp(y[good])))
        with np.errstate(all="ignore"):
            # (a point off the line between its neighbours by a thousandth of the curve's size, or beside a gap)
            off = np.hypot(x[1:-1] - (x[:-2] + x[2:]) / 2, y[1:-1] - (y[:-2] + y[2:]) / 2) > size / 1000
        bend = np.zeros(len(t), dtype=bool)
        bend[1:-1] = off | (good[1:-1] & ~(good[:-2] & good[2:])) & (abs(t[2:] - t[:-2]) > (b - a) * 1e-5)
        cut = np.nonzero(bend[:-1] | bend[1:])[0]
        if not cut.size:
            break
        mid = (t[cut] + t[cut + 1]) / 2
        t, r = np.concatenate([t, mid]), np.concatenate([r, _values(f, mid, name)])
        order = np.argsort(t, kind="stable")
        t, r = t[order], r[order]
    return t.tolist(), r.tolist()


def _values(f, t, name):
    """f at the angles t, called with all of them at once, or if that fails one by one; NaN where it isn't real"""
    def real(v, n):
        if _istext(v) or not _m._isnumlike(v) or _m._numel(v) not in (1, n):
            raise _err("%s: the function must return a number for each angle." % name)
        v = _m._farr(v).reshape(-1)
        v = np.where(v.imag == 0, v.real, np.nan) if v.dtype.kind == "c" else np.array(v, dtype=float)
        return v if len(v) == n else np.full(n, float(v[0]))
    try:
        return real(_m._call(f, [_m._box(np.array(t).reshape((-1, 1)))], 1), len(t))
    except _m.MatlabError:
        return np.array([real(_m._call(f, [float(a)], 1), 1)[0] for a in t])


def _interval(v, name):
    lim = _reals(v, name)
    if len(lim) != 2 or not (math.isfinite(lim[1] - lim[0]) and lim[0] < lim[1]):
        raise _err("%s: the interval must be two increasing finite angles." % name)
    return lim


def _function_text(f):
    return re.sub(r"^@\([^)]*\)", "", _text(_m._B["func2str"].call(1, [f]))).strip()


def _function_label(f):
    """the legend's default label, made from the function"""
    return _mtex.literal(_function_text(f))


@bi("fpolarplot")
def fpolarplot_(nargout, *args):
    """the curve r = f(theta) in polar axes, over [0 2*pi] or the interval given, with a LineSpec and properties"""
    ax, args = _explicit(args, "fpolarplot")
    if not args:
        raise _err("Not enough input arguments.", "MATLAB:minrhs")
    f = args.pop(0)
    if not _m._iscallable(f):
        raise _err("fpolarplot: the first argument must be a function handle.")
    lim = [0.0, _TAU]
    if args and not _istext(args[0]):
        lim = _interval(args.pop(0), "fpolarplot")
    spec = None
    if args and (len(args) % 2 or _p._islinespec(args[0])):
        spec = _text(args.pop(0)) if _istext(args[0]) else ""
        _p._linespec(spec)
    props = _props_from(args, 0, "fpolarplot")
    t, r = _curve(f, lim[0], lim[1], "fpolarplot")
    ax = _ready(ax, "fpolarplot")
    ax.start()
    ln = _p._new_line(ax, FunctionLine, spec, {}, Function=f, ThetaData=_p._colvec(t), RData=_p._colvec(r), DisplayName=_C(_function_label(f)))
    ln.over = tuple(lim)
    return _handles_out(nargout, _made([ln], props))


@bi("polarscatter")
def polarscatter_(nargout, *args):
    """markers in polar axes: polarscatter(theta, rho, sz, c, mkr, 'filled'), and properties"""
    ax, args = _explicit(args, "polarscatter")
    if len(args) < 2 or _istext(args[0]) or _istext(args[1]):
        raise _err("Not enough input arguments.", "MATLAB:minrhs")
    theta, rho, rest = args[0], args[1], args[2:]
    sz = c = marker = None
    filled = False
    k = 0
    while k < len(rest) and not _istext(rest[k]):
        if k == 2:
            raise _err("Too many input arguments.")
        sz, c = (rest[k], c) if k == 0 else (sz, rest[k])
        k += 1
    while k < len(rest):
        w = _text(rest[k]).lower() if _istext(rest[k]) else ""
        if w == "filled":
            filled = True
        elif k == 1 and c is None and (w in _p._NAMED or w.startswith("#") or w == "none"):
            c = _p._rgb_value(_p._color(rest[k]))
        elif w in _p._MARKERS and w != "none" and marker is None:
            marker = w
        else:
            break
        k += 1
    props = _props_from(rest, k, "polarscatter")
    sets = _pairs(theta, rho, "polarscatter")
    n = len(sets[0][1]) if sets else 0
    sizes = [36.0] * len(sets)
    if sz is not None and _m._numel(sz):
        v = _reals(sz, "polarscatter")
        shapes = [_m._dims(a) for a in (theta, rho) if not _m._isvec(a)]
        if len(v) == 1 or _m._isvec(sz) and len(v) == n:
            sizes = [v[0] if len(v) == 1 else _p._colvec(v)] * len(sets)
        elif _m._dims(sz) in shapes:
            M = _m._mat(sz)
            M = M if M.shape == (n, len(sets)) else M.T
            sizes = [_p._colvec(M[:, j].tolist()) for j in range(len(sets))]
        else:
            raise _err("polarscatter: the marker sizes must be a scalar, a vector as long as the sets of points, or a matrix of the size of theta or rho.")
    if c is not None:
        _reals(c, "polarscatter")
        if _m._numel(c) and _m._dims(c) != (1, 3) and len(sets) > 1:
            raise _err("polarscatter: with several sets of points only one color for all of them is supported in Sagebrush.")
        if _m._dims(c) == (1, 3) and not all(0 <= v <= 1 for v in _p._vec(c)):
            raise _err("polarscatter: a row of three numbers is a color, with values from 0 to 1; pass the values of three points as a column.")
        c = _m.cp(c) if _m._numel(c) else None
    ax = _ready(ax, "polarscatter")
    ax.start()
    out = []
    for (t, r), s in zip(sets, sizes):
        o = PolarScatter(ax, ThetaData=_p._colvec(t), RData=_p._colvec(r), SizeData=_m.cp(s), CData=c if c is not None else _p._rgb_value(ax.next_color()),
                         Marker=_C(marker or "o"), LineWidth=0.5, MarkerFaceColor=_C("flat" if filled else "none"), MarkerEdgeColor=_C("none" if filled else "flat"))
        o.fixed_color = o.fixed_color or c is not None
        o.color_at = None if c is not None else ax.color_index - 1
        o.series = ax.series_index
        ax.series_index += 1
        out.append(o)
    _made(out, props)
    try:
        for o in out:
            o.kind()
    except BaseException:
        for o in out:
            o.delete()
        raise
    return _handles_out(nargout, out)


_NORMS = ("count", "probability", "countdensity", "pdf", "cumcount", "cdf")


def _edges_checked(v):
    e = _reals(v, "polarhistogram")
    if len(e) < 2 or not all(map(math.isfinite, e)) or not all(a < b for a, b in zip(e, e[1:])):
        raise _err("polarhistogram: the bin edges must be at least two increasing finite angles.")
    if e[-1] - e[0] > _TAU * (1 + 1e-12):
        raise _err("polarhistogram: the bin edges must not span more than 2*pi.")
    return e


def _moved(e, t):
    """(the edges e moved back by t whole turns, the error of each at most): 0 is moved exactly"""
    by = t * _TAU
    at = e - by
    # (what the subtraction rounded off, by Knuth's sum of two numbers; 3, 5, ... turns are themselves rounded)
    b = at - e
    off = np.abs((e - (at - b)) + (-by - b))
    return at, off + (0.0 if t in (-2, -1, 0, 1, 2) else np.spacing(abs(by)) / 2)


def _angle_counts(data, edges, limits=None):
    """how many of the angles are in each bin. An angle outside the edges counts at the same direction inside them, unless
    bin limits were given: then only those from one limit to the other count. Around the full circle the last edge is
    the direction of the first one, whose bin has it.

    (derived here) The full turns are taken off without rounding an angle just below one up to it: the remainder r,
    with a's sign, is exact, and is compared with the edges moved by whole turns. An angle outside the edges stands for
    the numbers that round to it (6*pi for a direction 0), so one that is at an edge up to that rounding is at the edge"""
    a = np.array([v for v in data if math.isfinite(v)], dtype=float)
    e, n = np.array(edges, dtype=float), len(edges) - 1
    full = e[-1] - e[0] >= _TAU * (1 - 1e-12)
    if limits is not None:
        a = a[(a >= limits[0]) & (a <= limits[1])]
    there = (a >= e[0]) & (a <= e[-1])
    # (at an edge up to the rounding of both: 11*2*pi/36 is at the edge linspace(0, 2*pi, 37) has for it, as a turn later)
    # (edges are computed from the ends, so their rounding is that of the largest, twice; 0 is exact)
    x, near = a[there], np.where(e == 0, 0.0, 2 * np.spacing(np.abs(e).max()))
    k = np.searchsorted(e, x, side="right")
    up = np.minimum(k, n)
    # (but an angle just below the full circle's end is not at it)
    k = np.where((e[up] - x <= np.spacing(np.abs(x)) + near[up]) & ~(full & (up == n)), np.maximum(k, up + 1), k) - 1
    k[k == n] = 0 if full else n - 1
    if full:
        # (a whole turn from the first edge, where the last one is rounded up)
        k[x >= e[0] + _TAU] = 0
    count = np.bincount(k, minlength=n)
    a = a[~there] if limits is None else a[:0]
    # (half: from half a last place of the angle to less than one)
    r, half = np.where(a < 0, -1.0, 1.0) * np.mod(np.abs(a), _TAU), np.minimum(np.abs(a) * 2.0 ** -53, 1e-6)
    turns = np.ceil((e[0] - r) / _TAU)
    turns = turns - (r >= e[0] - (turns - 1) * _TAU)
    turns = turns + (r < e[0] - turns * _TAU)
    # (r is less than a turn from 0: at most three values)
    for t in range(int(turns.min()), int(turns.max()) + 1) if a.size else ():
        x, h = r[turns == t], half[turns == t]
        at, off = _moved(e, t)
        # (the edges' own rounding too, but for the end of the full circle, which is exact)
        slack = near + off
        if full:
            slack[-1] = 0.0
        k = np.searchsorted(at, x, side="right")
        up = np.minimum(k, n)
        k = np.where((k <= n) & (at[up] - x <= h + slack[up]), up + 1, k) - 1
        if full:
            k = np.where(k >= n, 0, k)
        else:
            # (past the last edge: on it, or a turn before the first, or in no bin)
            k = np.where((k == n) & (x - at[n] <= h + slack[n]), n - 1, k)
            first, off = _moved(e[:1], t - 1)
            k = np.where((k == n) & (first[0] - x <= h + np.spacing(abs(e[0])) / 2 + off[0]), 0, k)
        count = count + np.bincount(k[k < n], minlength=n)
    return [float(c) for c in count.tolist()]


@bi("polarhistogram")
def polarhistogram_(nargout, *args):
    """a histogram of angles in polar axes: polarhistogram(theta, nbins), (theta, edges), BinEdges with BinCounts, and
    properties"""
    ax, args = _explicit(args, "polarhistogram")
    n = _numbers_first(args)
    if n > 2:
        raise _err("Too many input arguments.")
    given = {k.lower(): (k, v) for k, v in _props_from(args, n, "polarhistogram").items()}
    take = lambda k: given.pop(k, (None, None))[1]
    data = args[0] if n else _NONE
    if n:
        _reals(data, "polarhistogram")
    edges, bins, counts, limits, width = (take(k) for k in ("binedges", "numbins", "bincounts", "binlimits", "binwidth"))
    if n == 2:
        if _m._numel(args[1]) == 1:
            bins = args[1]
        else:
            edges = args[1]
    bins = _p._num_bins(bins, "polarhistogram") if bins is not None else None
    if limits is not None:
        limits = _interval(limits, "polarhistogram")
        if limits[1] - limits[0] > _TAU * (1 + 1e-12):
            raise _err("polarhistogram: the bin limits must not span more than 2*pi.")
    if edges is not None:
        edges, limits = _edges_checked(edges), None
    elif counts is None and bins is not None and limits is None and width is None:
        v = [t for t in _p._vec(data) if math.isfinite(t)]
        lo = min(v, default=0.0)
        hi = max(v, default=0.0)
        # (a full circle: from 0 for angles from 0 to 2*pi, from -pi for those from -pi to pi)
        if lo >= 0 and hi <= _TAU:
            edges = [_TAU * k / bins for k in range(bins)] + [_TAU]
        elif lo >= -math.pi and hi <= math.pi:
            edges = [math.pi * (2 * k - bins) / bins for k in range(bins)] + [math.pi]
        else:
            raise _err("polarhistogram: where the bins start is not documented for angles outside both [0, 2*pi] and [-pi, pi]; pass the bin edges, or reduce the angles with mod(theta, 2*pi).")
    elif counts is None:
        edges = _p._hist_edges([], bins, limits=limits, width=_angle(width, "polarhistogram") if width is not None else None, name="polarhistogram")
        if width is not None and bins is not None:
            raise _err("polarhistogram: give the number of bins or their width, not both.")
    if counts is not None:
        counts = _reals(counts, "polarhistogram")
        if edges is None or n or len(counts) != len(edges) - 1 or not all(0 <= c < math.inf for c in counts):
            raise _err("polarhistogram: bin counts come without data, with BinEdges one longer than they are, and aren't negative.")
    elif not n:
        raise _err("Not enough input arguments.", "MATLAB:minrhs")
    if "normalization" in given:
        _word(given["normalization"][1], _NORMS, "Normalization")
    ax = _ready(ax, "polarhistogram")
    ax.start()
    h = PolarHistogram(ax, Data=_m.cp(data), FaceColor=_p._rgb_value(ax.next_color()), EdgeColor=_p._rgb_value((0.15, 0.15, 0.15)))
    h.bins(edges, counts, limits)
    return _handles_out(nargout, _made([h], dict(given.values())))


# ------------------------------------------------------------------ regions

def _spans(v, name):
    """the pairs of bounds of a two-element vector, or of a 2-by-n (each column) or n-by-2 matrix (each row)"""
    _reals(v, name)
    d = _m._dims(v)
    if len(d) > 2 or 2 not in d:
        raise _err("%s: the bounds must be a two-element vector, or a matrix with two rows or two columns." % name)
    M = _m._mat(v)
    return [tuple(c) for c in (M.T if d[0] == 2 else M).tolist()]


def _regions(nargout, args, name, spans):
    ax, args = _explicit(args, name)
    n = _numbers_first(args)
    if n == 0:
        raise _err("Not enough input arguments.", "MATLAB:minrhs")
    if n > 2:
        raise _err("Too many input arguments.")
    props = _props_from(args, n, name)
    pairs = spans(args[:n])
    ax = _ready(ax, name, keep=True)
    out = [PolarRegion(ax, ThetaSpan=_p._colvec(t), RadiusSpan=_p._colvec(r)) for t, r in pairs]
    return _handles_out(nargout, _made(out, props))


def _bounds(args, name):
    """thetaregion's and radiusregion's: two scalars or vectors of the same length, or a matrix"""
    if len(args) == 1:
        return _spans(args[0], name)
    a, b = (_reals(v, name) for v in args)
    if len(a) != len(b) or not all(_m._isvec(v) for v in args):
        raise _err("%s: the two bounds must be scalars, or vectors of the same length." % name)
    return list(zip(a, b))


@bi("thetaregion")
def thetaregion_(nargout, *args):
    """filled wedges between angles: thetaregion(theta1, theta2), (T), and properties"""
    return _regions(nargout, args, "thetaregion", lambda a: [(t, (-math.inf, math.inf)) for t in _bounds(a, "thetaregion")])


@bi("radiusregion")
def radiusregion_(nargout, *args):
    """filled rings between radii: radiusregion(r1, r2), (R), and properties"""
    return _regions(nargout, args, "radiusregion", lambda a: [((0.0, _TAU), r) for r in _bounds(a, "radiusregion")])


@bi("polarregion")
def polarregion_(nargout, *args):
    """filled areas between angles and radii: polarregion(thetas, radii), and properties"""
    def spans(a):
        if len(a) < 2:
            raise _err("Not enough input arguments.", "MATLAB:minrhs")
        t, r = (_spans(v, "polarregion") for v in a)
        d = [_m._dims(v) for v in a]
        if len(t) != len(r) and {len(t), len(r)} == {1, 2}:
            t, r = t * (2 // len(t)), r * (2 // len(r))
        elif len(t) != len(r) or len(t) > 1 and d[0] != d[1]:
            raise _err("polarregion: the angles and radii must be matrices of the same size, or two-element vectors.")
        return list(zip(t, r))
    return _regions(nargout, args, "polarregion", spans)


# ------------------------------------------------------------------ the r- and theta-axis

def _targets(args, name):
    """(the polar axes given, one or an array, or the current ones; the other arguments)"""
    args = list(args)
    if args and (isinstance(args[0], _p.GObj) or type(args[0]) is _m.HandleArr):
        axes = _m._handles(args.pop(0))
        for a in axes:
            if not isinstance(a, PolarAxes):
                raise _err("%s: the axes given must be polar axes." % name)
            a.check_valid()
        return axes, args
    f = _p._current_figure()
    ax = _p._current_axes(f) if f is not None else None
    if not isinstance(ax, PolarAxes):
        raise _err("%s: the current axes must be polar axes." % name)
    return [ax], args


def _axis_fn(nargout, args, name, prop):
    """name(value), name('auto'), name('manual'), name('mode') and name alone, for a property of the axes with a mode"""
    axes, args = _targets(args, name)
    if len(args) > 1:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    w = _text(args[0]).lower() if args and _istext(args[0]) and _m._dims(args[0])[0] <= 1 else None
    if not args or w == "mode":
        if len(axes) != 1:
            raise _err("%s: the values of several axes at once are not supported in Sagebrush." % name)
        return axes[0].props[prop + "Mode"] if args else axes[0].mget(prop)
    if nargout:
        raise _err("Too many output arguments.", "MATLAB:TooManyOutputs")
    for ax in axes:
        if w in ("auto", "manual"):
            ax.mset(prop + "Mode", _C(w))
            continue
        if prop.endswith("Label"):
            # (the ticks stay where they are; those past the labels given have none, as the functions' pages say)
            ticks = ax.ticks(prop[:-9])
            v = args[0]
            t = _p._ticklabels(v) if _istext(v) or type(v) in (_m.Cell, _m.StrArr) else [] if not _m._numel(v) else None
            if t is None:
                raise _err("%s: the labels must be a cell array of character vectors or a string array." % name)
            ax.mset(prop, _m.Cell([_C(s) for s in t + [""] * (len(ticks) - len(t) if t else 0)], (max(len(t), len(ticks)) if t else 0, 1)))
            ax.mset(prop[:-5] + "Mode", _C("manual"))
            continue
        ax.mset(prop, args[0])
    return _m.NOVAL


@bi("rlim")
def rlim_(nargout, *args):
    """the ends of the r-axis: set, 'auto', 'manual', 'mode', or returned"""
    return _axis_fn(nargout, args, "rlim", "RLim")


@bi("thetalim")
def thetalim_(nargout, *args):
    """the ends of the theta-axis, in its units: set, 'auto', 'manual', 'mode', or returned"""
    return _axis_fn(nargout, args, "thetalim", "ThetaLim")


@bi("rticks")
def rticks_(nargout, *args):
    """the radii of the circles: set, 'auto', 'manual', 'mode', or returned"""
    return _axis_fn(nargout, args, "rticks", "RTick")


@bi("thetaticks")
def thetaticks_(nargout, *args):
    """the angles of the lines, in the axis' units: set, 'auto', 'manual', 'mode', or returned"""
    return _axis_fn(nargout, args, "thetaticks", "ThetaTick")


@bi("rticklabels")
def rticklabels_(nargout, *args):
    """the labels of the circles: set, 'auto', 'manual', 'mode', or returned"""
    return _axis_fn(nargout, args, "rticklabels", "RTickLabel")


@bi("thetaticklabels")
def thetaticklabels_(nargout, *args):
    """the labels of the angle lines: set, 'auto', 'manual', 'mode', or returned"""
    return _axis_fn(nargout, args, "thetaticklabels", "ThetaTickLabel")


@bi("rtickangle")
def rtickangle_(nargout, *args):
    """the rotation of the r-axis' labels in degrees: set, or returned"""
    axes, args = _targets(args, "rtickangle")
    if not args and len(axes) == 1:
        return axes[0].props["RTickLabelRotation"]
    if len(args) != 1 or nargout:
        raise _err("rtickangle: give one angle, or one polar axes to ask for its angle.")
    v = _angle(args[0], "rtickangle")
    for ax in axes:
        ax.mset("RTickLabelRotation", v)
    return _m.NOVAL


def _format_fn(nargout, args, name, which):
    axes, args = _targets(args, name)
    if not args and len(axes) == 1:
        return _format_now(axes[0], which)
    if len(args) != 1 or nargout:
        raise _err("%s: give one format, or one polar axes to ask for its format." % name)
    fmt = _format_given(args[0])
    for ax in axes:
        ax.formats[which] = fmt
        ax.touch()
    return _m.NOVAL


@bi("rtickformat")
def rtickformat_(nargout, *args):
    """the number format of the r-axis' labels: set, or returned"""
    return _format_fn(nargout, args, "rtickformat", "R")


@bi("thetatickformat")
def thetatickformat_(nargout, *args):
    """the number format of the theta-axis' labels: set, or returned"""
    return _format_fn(nargout, args, "thetatickformat", "Theta")


# ------------------------------------------------------------------ the older functions: a circular grid in Cartesian axes

def _circles(ax, radius, below=None):
    """the grid, labels and square limits for radii up to radius under what is in ax, with handles that are hidden; a
    grid there already that is large enough stays (hold on)"""
    size, old = ax.__dict__.get("polar_grid", (0.0, ()))
    old = [o for o in old if o.valid]
    R = float(_p._nice_limits(0.0, radius)[1]) if radius > 0 else 1.0
    if old and size >= R and below is None:
        return
    for o in old:
        o.delete()
    R = max(R, size) if old else R
    n = len(ax.children)
    hidden = {"HandleVisibility": _C("off")}
    line = lambda x, y: _p.Line(ax, XData=_p._colvec(x), YData=_p._colvec(y), Color=_p._rgb_value((0.85, 0.85, 0.85)), **hidden)
    text = lambda x, y, s, ha="center": _p.Text(ax, String=_C(s), Position=np.array([[x], [y], [0.0]]), HorizontalAlignment=_C(ha), **hidden)
    turn = [_TAU * k / 180 for k in range(181)]
    ticks = [t for t in _p._tick_values(0.0, R) if t > 0]
    for t in ticks:
        line([t * math.cos(a) for a in turn], [t * math.sin(a) for a in turn])
    for d in range(0, 360, 30):
        c, s = math.cos(math.radians(d)), math.sin(math.radians(d))
        line([0.0, R * c], [0.0, R * s])
        text(1.1 * R * c, 1.1 * R * s, "%d" % d)
    for t in ticks:
        text(t * math.cos(math.radians(80)), t * math.sin(math.radians(80)), _short(t))
    if below is not None:
        text(0.0, -1.28 * R, below)
    made = ax.children[n:]
    ax.children[:] = made + ax.children[:n]
    ax.polar_grid = (R, made)
    for k, v in (("X", (-1.2, 1.2)), ("Y", (-1.35 if below is not None else -1.2, 1.2))):
        ax.props[k + "Lim"], ax.props[k + "LimMode"] = _p._colvec([R * t for t in v]), _C("manual")
    ax.props["DataAspectRatioMode"], ax.props["Visible"] = _C("manual"), _C("off")
    ax.touch()


def _farthest(sets):
    v = np.array([math.hypot(a, b) for x, y in sets for a, b in zip(x, y)])
    v = v[np.isfinite(v)]
    return float(v.max()) if v.size else 0.0


def _gaps(x, y):
    """points with a coordinate that isn't finite as gaps"""
    ok = [math.isfinite(a) and math.isfinite(b) for a, b in zip(x, y)]
    return [a if o else math.nan for a, o in zip(x, ok)], [b if o else math.nan for b, o in zip(y, ok)]


def _old_plot(ax, name, sets, spec, title=None):
    ax = _ready(ax, name, polar=False)
    ax.newplot()
    sets = [_gaps(x, y) for x, y in sets]
    _circles(ax, _farthest(sets), title)
    return ax, [_p._new_line(ax, _p.Line, spec, {}, XData=_p._colvec(x), YData=_p._colvec(y)) for x, y in sets]


def _old_spec(args, least, most, name):
    """the numeric arguments and the LineSpec after them"""
    n = _numbers_first(args)
    if n < least:
        raise _err("Not enough input arguments.", "MATLAB:minrhs")
    if n > most or len(args) > n + 1:
        raise _err("%s: too many arguments: only a line specification may follow the data." % name)
    spec = _text(args[n]) if len(args) > n else None
    if spec is not None:
        _p._linespec(spec)
    return args[:n], spec


@bi("polar")
def polar_(nargout, *args):
    """the older polar plot: polar(theta, rho, LineSpec), lines on a circular grid in Cartesian axes"""
    ax, args = _explicit(args, "polar", polar=False)
    (theta, rho), spec = _old_spec(args, 2, 2, "polar")
    if _numeric(theta, "polar") or _numeric(rho, "polar"):
        raise _err("polar: the angles and radii must be real.")
    if _m._dims(theta) != _m._dims(rho):
        raise _err("polar: theta and rho must be the same size.")
    with np.errstate(all="ignore"):
        sets = [((np.array(r) * np.cos(np.array(t))).tolist(), (np.array(r) * np.sin(np.array(t))).tolist()) for t, r in _pairs(theta, rho, "polar")]
    return _handles_out(nargout, _old_plot(ax, "polar", sets, spec)[1])


@bi("compass")
def compass_(nargout, *args):
    """the older compass plot: compass(U, V) and compass(Z) with a LineSpec, an arrow for each element on a circular grid"""
    ax, args = _explicit(args, "compass", polar=False)
    data, spec = _old_spec(args, 1, 2, "compass")
    cplx = [_numeric(v, "compass") for v in data]
    if len(data) == 2:
        if any(cplx):
            raise _err("compass: U and V must be real.")
        if _m._dims(data[0]) != _m._dims(data[1]):
            raise _err("compass: U and V must be the same size.")
        u, v = (_p._vec(a) for a in data)
    else:
        z = _m._farr(data[0]).reshape(-1)
        u, v = np.real(z).tolist(), (np.imag(z) if cplx[0] else np.zeros(len(z))).tolist()
    ax = _ready(ax, "compass", polar=False)
    ax.newplot()
    _circles(ax, _farthest([(u, v)]))
    color, style, marker = _p._linespec(spec) if spec else (None, None, None)
    # (every arrow in one color)
    shared = _p._rgb_value(color if color is not None else ax.next_color())
    out = []
    for a, b in zip(u, v):
        x, y = [], []
        if math.isfinite(a) and math.isfinite(b):
            n, w = 0.2 * math.hypot(a, b), math.atan2(b, a) + math.pi
            x = [0.0, a, a + n * math.cos(w - 0.38), a, a + n * math.cos(w + 0.38)]
            y = [0.0, b, b + n * math.sin(w - 0.38), b, b + n * math.sin(w + 0.38)]
        ln = _p.Line(ax, XData=_p._colvec(x), YData=_p._colvec(y), Color=shared, LineStyle=_C(style or ("none" if marker else "-")), Marker=_C(marker or "none"))
        ln.fixed_color = True
        _p._make(ln, {})
        out.append(ln)
    return _handles_out(nargout, out)


# ---- a function given as text (ezpolar): one variable, + - * / ^ element by element, and calls of functions

_TOKEN = re.compile(r"\s*(?:(\d+\.?\d*(?:[eE][-+]?\d+)?|\.\d+(?:[eE][-+]?\d+)?)(?![\w.]*[A-Za-z_])|([A-Za-z]\w*)|(\.?[*/^]|[-+(),]))")
_CONSTANTS = ("pi", "Inf", "NaN", "eps", "inf", "nan")
_OPS = {"+": "plus", "-": "minus", "*": "times", "/": "rdivide", "^": "power"}


def _expression(text):
    """a function of one angle array from a formula's text"""
    bad = lambda: _err("ezpolar: '%s' can't be read as a formula of one variable with + - * / ^ and functions." % text)
    toks, i = [], 0
    while text[i:].strip():
        m = _TOKEN.match(text, i)
        if m is None:
            raise bad()
        toks.append(("n", float(m.group(1))) if m.group(1) else ("v", m.group(2)) if m.group(2) else ("o", m.group(3).lstrip(".")))
        i = m.end()
    toks.append(("o", ""))
    at, names = [0], set()
    call = lambda f, *a: lambda t: _m._B[f].call(1, [g(t) for g in a])

    def take(*ops):
        k, v = toks[at[0]]
        if k == "o" and v and v in ops:
            at[0] += 1
            return v

    def atom():
        k, v = toks[at[0]]
        at[0] += 1
        if k == "n":
            return lambda t: v
        if k == "v":
            if take("("):
                if v not in _m._B:
                    raise _err("Unrecognized function or variable '%s'." % v, "MATLAB:UndefinedFunction")
                a = [total()]
                while take(","):
                    a.append(total())
                if not take(")"):
                    raise bad()
                return call(v, *a)
            if v in _CONSTANTS:
                return call(v)
            names.add(v)
            return lambda t: t
        if v == "(":
            e = total()
            if take(")"):
                return e
        raise bad()

    def power():
        e = atom()
        while take("^"):
            # (left to right; a sign may stand before the exponent)
            signs = []
            while True:
                s = take("+", "-")
                if not s:
                    break
                signs.append(s)
            x = atom()
            if signs.count("-") % 2:
                x = call("uminus", x)
            e = call("power", e, x)
        return e

    def signed():
        if take("-"):
            return call("uminus", signed())
        return signed() if take("+") else power()

    def product():
        e = signed()
        while True:
            o = take("*", "/")
            if not o:
                return e
            e = call(_OPS[o], e, signed())

    def total():
        e = product()
        while True:
            o = take("+", "-")
            if not o:
                return e
            e = call(_OPS[o], e, product())
    e = total()
    if at[0] != len(toks) - 1 or len(names) > 1:
        raise bad()
    return _m.Builtin(lambda nargout, t: e(t), "ezpolar")


@bi("ezpolar")
def ezpolar_(nargout, *args):
    """the older plot of rho = f(theta): f a formula's text or a function handle, over [0 2*pi] or the interval given,
    with the formula under the plot"""
    ax, args = _explicit(args, "ezpolar", polar=False)
    if not 1 <= len(args) <= 2:
        raise _err("Not enough input arguments." if not args else "Too many input arguments.")
    f = args[0]
    if _istext(f):
        text = _text(f)
        f = _expression(text)
    elif _m._iscallable(f):
        text = _function_text(f)
    else:
        raise _err("ezpolar: the function must be text or a function handle.")
    lim = _interval(args[1], "ezpolar") if len(args) > 1 else [0.0, _TAU]
    t = np.linspace(lim[0], lim[1], 361)
    r = _values(f, t, "ezpolar")
    with np.errstate(all="ignore"):
        sets = [((r * np.cos(t)).tolist(), (r * np.sin(t)).tolist())]
    return _handles_out(nargout, _old_plot(ax, "ezpolar", sets, None, _mtex.literal("r = " + text))[1])
