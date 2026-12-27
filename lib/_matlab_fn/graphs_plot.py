"""plot(G), a picture of a graph, and what changes it: layout, highlight, labelnode and labeledge
(lib/_matlab_fn/__init__.py: a file for each area).

graphs_graph.py hands plot(G) over to plot_graph here.  A GraphPlot is one of lib/_matlab_plot.py's objects; that file's
axes draw it with draw_in.  Its places are _graphs_layout.py's: MATLAB's documentation names the layouts and what they are
for, not the coordinates, so XData and YData are the coordinates of this picture, not the numbers MATLAB would show.  How
much larger highlight makes nodes and edges isn't documented either: LARGER is Sagebrush's choice.
"""

import math

import _matlab as _m
import _matlab_plot as _p
from _matlab import Cell, Char, Str, StrArr, _err, np
from _matlab_fn import bs
from _matlab_fn import _graphs_layout as _lay
from _matlab_fn.graphs_graph import Graph, _edge_ids, _edges_of, _pairs, _ranges, _texts, ids

# (points added by highlight without options)
LARGER = {"MarkerSize": 2.0, "LineWidth": 1.5}
_MARKER_NAMES = {"s": "square", "d": "diamond", "p": "pentagram", "h": "hexagram"}
_DASHES = {"-": "", "--": "7 4", ":": "1.5 3", "-.": "7 3 1.5 3", "none": None}
# the options of highlight, and of its nodes and edges, one value each; what one element of a property may be
_COLOR, _SIZE, _PART, _FONT, _MARK, _LINE, _WEIGHT, _ANGLE = "color", "size", "part", "font", "marker", "line", "weight", "angle"
_NODES = {"NodeColor": _COLOR, "Marker": _MARK, "MarkerSize": _SIZE, "NodeLabelColor": _COLOR, "NodeFontName": _FONT, "NodeFontSize": _SIZE,
          "NodeFontWeight": _WEIGHT, "NodeFontAngle": _ANGLE}
_EDGES = {"EdgeColor": _COLOR, "LineStyle": _LINE, "LineWidth": _SIZE, "ArrowSize": _SIZE, "ArrowPosition": _PART, "EdgeLabelColor": _COLOR,
          "EdgeFontName": _FONT, "EdgeFontSize": _SIZE, "EdgeFontWeight": _WEIGHT, "EdgeFontAngle": _ANGLE}
_OPTIONS = {k.lower(): k for k in list(_NODES) + list(_EDGES) + ["Edges"]}
_WORDS = {_WEIGHT: ("normal", "bold"), _ANGLE: ("normal", "italic"), _LINE: tuple(_DASHES)}
# the layouts, with their options
_FORCE = ("Iterations", "WeightEffect", "UseGravity", "XStart", "YStart")
_METHODS = {"auto": (), "circle": ("Center",), "force": _FORCE, "layered": ("Direction", "Sources", "Sinks", "AssignLayers"),
            "subspace": ("Dimension",), "force3": _FORCE + ("ZStart",), "subspace3": ("Dimension",)}
_LAYOUT = {k.lower(): k for v in _METHODS.values() for k in v}


def _row(values):
    a = np.array(values, dtype=np.float64)
    return a.reshape((a.size, 1)) if a.size else np.zeros((0, 1))


def _cellrow(texts):
    return Cell([Char(x) for x in texts], (1, len(texts)))


def _number_text(x):
    return _m._text(_m.num2str_(float(x)))


def _reals(v, what):
    """a real numeric or logical vector's elements"""
    if type(v) is Char or not _m._isnumlike(v) or _m._arr(v).dtype.kind == "c" or not (_m._numel(v) < 2 or _m._isvec(v)):
        raise _err("%s must be a real vector." % what)
    return _p._vec(v)


def _one_of(kind, v, what):
    """one element of a property, checked"""
    if kind is _COLOR:
        c = _p._color(v)
        if c == "none" or not all(0 <= x <= 1 for x in c):
            raise _err("%s must be an RGB triplet of values from 0 to 1, a hexadecimal color code or a color name." % what)
        return c
    if kind in (_SIZE, _PART):
        x = _reals(v, what)
        if len(x) != 1 or not (0 < x[0] < math.inf if kind is _SIZE else 0 <= x[0] <= 1):
            raise _err("%s must be %s." % (what, "a positive number" if kind is _SIZE else "a number from 0 to 1"))
        return x[0]
    if not _m._istext(v):
        raise _err("%s must be text." % what)
    t = _m._text(v)
    if kind is _FONT:
        return t
    t = t.lower()
    if kind is _MARK:
        t = _MARKER_NAMES.get(t, t)
        ok = t in _p._MARKERS
    else:
        ok = t in _WORDS[kind]
    if not ok:
        raise _err("%s can't be '%s'." % (what, t))
    return t


def _stored(kind, values):
    """a property of these elements, one for each node or edge"""
    if kind is _COLOR:
        return np.array(values, dtype=np.float64).reshape((len(values), 3)).T.copy()
    return _row(values) if kind in (_SIZE, _PART) else _cellrow(values)


def _each(kind, v, n):
    """a property's elements, one for each of n nodes or edges"""
    if kind is _COLOR:
        c = _m._mat(v).tolist()
        return [tuple(r) for r in c] if len(c) == n and n != 1 else [tuple(c[0])] * n
    if kind in (_SIZE, _PART):
        x = _p._vec(v)
    else:
        x = [_m._text(e) for e in v.a] if type(v) is Cell else [_m._text(v)]
    return x if len(x) == n else x * n


def _checked(kind, v, n, what):
    """a property's new value: one element, or one for each of n nodes or edges"""
    if kind is _COLOR:
        if _m._istext(v) or _m._numel(v) == 3 and _m._dims(v)[0] == 1:
            return _p._rgb_value(_one_of(kind, v, what))
        if not _m._isnumlike(v) or _m._dims(v) != (n, 3) or not all(0 <= x <= 1 for x in _p._vec(v)):
            raise _err("%s must be one color, or a matrix with 3 columns and %d rows of values from 0 to 1." % (what, n))
        return _m.cp(v)
    if kind in (_SIZE, _PART):
        x = _reals(v, what)
        if len(x) == 1:
            return _one_of(kind, v, what)
    else:
        if type(v) not in (Cell, StrArr):
            return Char(_one_of(kind, v, what))
        x = [Str(e) for e in v.a] if type(v) is StrArr else list(v.a)
    if len(x) != n:
        raise _err("%s must have one element, or %d." % (what, n))
    return _stored(kind, [_one_of(kind, e, what) for e in x])


class GraphPlot(_p.GObj):
    _mclass = "matlab.graphics.chart.primitive.GraphPlot"
    TYPE = "graphplot"
    FIRST = 11
    # (the graph; the points an edge goes through between its ends, of the layered layout, or None; the color given by
    # the axes; the shapes of the edges, made when needed)
    graph = bends = base = shapes = None

    def defaults(self):
        G = self.graph
        small = G is None or G.n <= 100
        n = 0 if G is None else G.n
        blue = _p._rgb_value(self.base or _p.COLOR_ORDER[0])
        black = _p._rgb_value((0.0, 0.0, 0.0))
        d = {"NodeColor": blue, "MarkerSize": 4.0 if small else 2.0, "Marker": Char("o"), "EdgeColor": blue, "LineWidth": 0.5,
             "LineStyle": Char("-"), "NodeLabel": self.node_ids() if G is not None and small else _none(), "EdgeLabel": _none(),
             "XData": _row([0.0] * n), "YData": _row([0.0] * n), "ZData": _row([0.0] * n),
             "NodeColorMode": Char("auto"), "EdgeColorMode": Char("auto"), "NodeCData": np.zeros((0, 0)), "EdgeCData": np.zeros((0, 0)),
             "EdgeAlpha": 0.5, "ArrowSize": 7.0 if small else 4.0, "ArrowPosition": 0.5,
             "ShowArrows": Char("on" if G is not None and G.directed else "off"),
             "NodeLabelMode": Char("auto" if small else "manual"), "EdgeLabelMode": Char("manual"),
             "NodeLabelColor": black, "EdgeLabelColor": black, "Interpreter": Char("tex"), "DisplayName": Char("")}
        for k in ("Node", "Edge"):
            d.update({k + "FontName": Char("Helvetica"), k + "FontSize": 8.0, k + "FontWeight": Char("normal"), k + "FontAngle": Char("normal")})
        for k in ("ButtonDownFcn", "SelectionHighlight", "Selected", "HitTest", "Interruptible", "BusyAction", "PickableParts"):
            d[k] = Char({"ButtonDownFcn": "", "Selected": "off", "BusyAction": "queue", "PickableParts": "visible"}.get(k, "on"))
        return d

    def node_ids(self):
        return _cellrow(self.graph.names() or ["%d" % (k + 1) for k in range(self.graph.n)])

    def edge_ids(self):
        w = self.graph.col("Weight")
        return _row(_p._vec(w) if w is not None else [k + 1.0 for k in range(len(self.graph.s))])

    def mset(self, name, value):
        low = name.lower()
        if low not in ("parent", "children", "type") and not low.startswith("default"):
            # (other objects keep a property that isn't modeled; here a mistyped option must not pass)
            name = self._key(name)
        _p.GObj.mset(self, name, value)

    def set_prop(self, k, value):
        G = self.graph
        if G is None:
            # (a default set for all graph plots, before this one has its graph: checked when it has)
            self.props[k] = value
            return
        kind = _NODES.get(k) or _EDGES.get(k)
        n = G.n if k in _NODES or k.startswith("Node") or k in ("XData", "YData", "ZData") else len(G.s)
        if k in ("NodeColor", "EdgeColor"):
            word = _m._text(value).lower() if _m._istext(value) else ""
            if word == "flat" and _m._numel(self.props[k[:4] + "CData"]) != n:
                raise _err("%s 'flat' needs %sCData first, a value for each %s." % (k, k[:4], k[:4].lower()))
            self.props[k] = value if word in ("flat", "none") else _checked(kind, value, n, k)
            self.props[k + "Mode"] = Char("manual")
        elif kind:
            self.props[k] = _checked(kind, value, n, k)
        elif k in ("NodeCData", "EdgeCData"):
            x = _reals(value, k)
            if len(x) != n:
                raise _err("%s must have %d elements, one for each %s." % (k, n, k[:4].lower()))
            self.props[k] = _row(x)
            self.props[k[:4] + "Color"] = Char("flat")
            self.props[k[:4] + "ColorMode"] = Char("manual")
        elif k in ("XData", "YData", "ZData"):
            x = _coords(value, n, k)
            self.props[k] = _row(x)
            self.bends = self.shapes = None
        elif k in ("NodeLabel", "EdgeLabel"):
            v = self.labels_of(value, n, k)
            self.check_labels(v)
            self.props[k] = v
            self.props[k + "Mode"] = Char("manual")
        elif k in ("NodeColorMode", "EdgeColorMode", "NodeLabelMode", "EdgeLabelMode"):
            t = _m._text(value).lower() if _m._istext(value) else ""
            if t not in ("auto", "manual"):
                raise _err("%s must be 'auto' or 'manual'." % k)
            if t == "auto":
                v = _p._rgb_value(self.base) if "Color" in k else self.node_ids() if k == "NodeLabelMode" else self.edge_ids()
                if "Label" in k:
                    self.check_labels(v)
                self.props[k[:-4]] = v
            self.props[k] = Char(t)
        elif k == "EdgeAlpha":
            self.props[k] = _one_of(_PART, value, k)
        elif k == "ShowArrows":
            self.props[k] = value if G.directed else Char("off")
        elif k == "Interpreter":
            was, self.props[k] = self.props[k], value
            try:
                self.check_labels(self.props["NodeLabel"])
                self.check_labels(self.props["EdgeLabel"])
                _p._tex(self, "")
            except _m.MatlabError:
                self.props[k] = was
                raise
        else:
            self.props[k] = value

    # ---- labels

    def labels_of(self, v, n, what):
        """labels as they are kept: the numbers given, or a cell array of character vectors, in a row"""
        if _m._numel(v) == 0 and type(v) is not Char:
            return _none()
        if type(v) is Cell:
            if not all(_m._istext(x) for x in v.a):
                raise _err("%s must be a numeric vector, a cell array of character vectors or a string array." % what)
            out = [_m._text(x) for x in v.a]
        elif type(v) in (Str, StrArr):
            out = [v.s] if type(v) is Str else list(v.a)
            if any(x is None for x in out):
                raise _err("%s: a missing string is no label." % what)
        elif type(v) is Char:
            raise _err("%s must be a numeric vector, a cell array of character vectors or a string array." % what)
        else:
            out = _reals(v, what)
        if len(out) != n:
            raise _err("%s must have %d elements, one for each %s." % (what, n, what[:4].lower()))
        return _row(out) if out and type(out[0]) is float else _cellrow(out)

    def label_texts(self, k):
        """the labels as text, one for each node or edge; [] for none"""
        v = self.props[k]
        return [_m._text(x) for x in v.a] if type(v) is Cell else [_number_text(x) for x in _p._vec(v)]

    def check_labels(self, v):
        """an error now for markup that can't be drawn"""
        if type(v) is Cell:
            for x in v.a:
                _p._tex_checked(self, _m._text(x))

    def relabel(self, k, at, texts):
        n = self.graph.n if k == "NodeLabel" else len(self.graph.s)
        have = self.label_texts(k) or [""] * n
        for i, x in zip(at, texts):
            have[i] = x
        v = _cellrow(have)
        self.check_labels(v)
        self.props[k] = v
        self.props[k + "Mode"] = Char("manual")
        self.touch()

    # ---- places

    def place(self, P, bends=None):
        for j, k in enumerate(("XData", "YData", "ZData")):
            self.props[k] = _row(P[:, j]) if j < P.shape[1] else _row([0.0] * self.graph.n)
        self.bends, self.shapes = bends, None
        self.touch()

    def lines(self):
        """each edge as points (x, y, z) from its source to its target: straight, or through the layout's bends; edges
        between the same two nodes, either way, as arcs beside each other; a self-loop as a small ring away from the
        middle of the picture"""
        if self.shapes is not None:
            return self.shapes
        G = self.graph
        xyz = list(zip(*(_p._vec(self.props[k]) for k in ("XData", "YData", "ZData"))))
        s, t = G.s.tolist(), G.t.tolist()
        same = {}
        for e, (a, b) in enumerate(zip(s, t)):
            same.setdefault((min(a, b), max(a, b)), []).append(e)
        out = [None] * len(s)
        far = sorted(d for d in (math.dist(xyz[a], xyz[b]) for a, b in same if a != b) if d > 0)
        ring = 0.15 * far[len(far) // 2] if far else 0.15
        mid = [sum(p[j] for p in xyz) / len(xyz) for j in (0, 1)] if xyz else None
        for (a, b), es in same.items():
            p, q = xyz[a], xyz[b]
            if a == b:
                dx, dy = p[0] - mid[0], p[1] - mid[1]
                r = math.hypot(dx, dy)
                ang = math.atan2(dy, dx) if r > 1e-9 * (abs(p[0]) + abs(p[1]) + ring) else math.pi / 2
                for k, e in enumerate(es):
                    r = ring * (1 + 0.5 * k)
                    c = (p[0] + r * math.cos(ang), p[1] + r * math.sin(ang))
                    out[e] = [p] + [(c[0] + r * math.cos(ang + math.pi + i * math.pi / 12), c[1] + r * math.sin(ang + math.pi + i * math.pi / 12), p[2])
                                    for i in range(1, 24)] + [p]
                continue
            # (across the line from a to b, in the x-y plane; along x for an upright one)
            dx, dy = q[0] - p[0], q[1] - p[1]
            across = (-dy, dx) if dx or dy else (abs(q[2] - p[2]), 0.0)
            for k, e in enumerate(es):
                bow = 0.25 * (k - (len(es) - 1) / 2) if len(es) < 5 else 0.8 * (k / (len(es) - 1) - 0.5)
                via = [(x, y, 0.0) for x, y in self.bends[e]] if self.bends else []
                if s[e] != a:
                    via = via[::-1]
                way = [p] + via + [q]
                if bow and not via:
                    way = [tuple(p[j] + f * (q[j] - p[j]) for j in range(3)) for f in (i / 16 for i in range(17))]
                if bow:
                    # (a parabola's height over the way)
                    m = len(way) - 1
                    way = [(x + across[0] * bow * 4 * i * (m - i) / m ** 2, y + across[1] * bow * 4 * i * (m - i) / m ** 2, z)
                           for i, (x, y, z) in enumerate(way)]
                out[e] = way if s[e] == a else way[::-1]
        self.shapes = out
        return out

    def extent(self, axis):
        j = "xyz".index(axis)
        v = [p[j] for way in self.lines() for p in way] + _p._vec(self.props[axis.upper() + "Data"])
        return (min(v), max(v)) if v else None

    def crange(self):
        v = []
        for k in ("Node", "Edge"):
            c = self.props[k + "Color"]
            if _m._istext(c) and _m._text(c) == "flat":
                v += [x for x in _p._vec(self.props[k + "CData"]) if math.isfinite(x)]
        return (min(v), max(v)) if v else None

    # ---- drawing

    def colors(self, k, n, cmap, clim):
        """each node's or edge's color as text, None for none"""
        c = self.props[k + "Color"]
        if _m._istext(c):
            if _m._text(c) == "none":
                return [None] * n
            pal = _p._palette(cmap)
            at = [_p._cindex(x, clim[0], clim[1], len(pal)) if math.isfinite(x) else None for x in _p._vec(self.props[k + "CData"])]
            return [None if i is None else pal[i] for i in at]
        return [_p._hex(x) for x in _each(_COLOR, c, n)]

    def draw_graph(self, mx, cmap, clim, proj):
        """draws the graph in the matplotlib axes mx; proj, a point's place there"""
        G, get = self.graph, self.props.get
        n, m = G.n, len(G.s)

        def every(k):
            return _each(_NODES.get(k) or _EDGES[k], get(k), n if k in _NODES else m)
        nodes = [proj(*p)[:2] for p in zip(*(_p._vec(get(k)) for k in ("XData", "YData", "ZData")))]
        ways = [[proj(*p)[:2] for p in way] for way in self.lines()]
        edges = list(zip(ways, self.colors("Edge", m, cmap, clim), [_p._lw(x) * 100 / 72 for x in every("LineWidth")], every("LineStyle"),
                         [x * 100 / 72 for x in every("ArrowSize")] if _m._text(get("ShowArrows")) == "on" else [None] * m,
                         every("ArrowPosition")))
        sizes = every("MarkerSize")
        marks = list(zip(nodes, self.colors("Node", n, cmap, clim), [_p._mpl_marker(x) for x in every("Marker")], [x * 50 / 72 for x in sizes]))
        texts = []
        for k, at in (("Edge", None), ("Node", sizes)):
            labels = self.label_texts(k + "Label")
            if not labels:
                continue
            font = [every(k + x) for x in ("LabelColor", "FontName", "FontSize", "FontWeight", "FontAngle")]
            for i, x in enumerate(labels):
                if x:
                    texts.append((_p._tex(self, x), nodes[i] if at else ways[i], at[i] * 50 / 72 if at else None,
                                  _p._hex(font[0][i]), font[1][i], font[2][i] * 100 / 72, font[3][i], font[4][i]))
        mx._add(_Drawing(edges, marks, texts, _p._f(get("EdgeAlpha")), G.directed))


def _none():
    return Cell([], (0, 0))


def _coords(v, n, what):
    x = _reals(v, what)
    if len(x) != n:
        raise _err("%s must have %d elements, one for each node." % (what, n))
    if not all(map(math.isfinite, x)):
        raise _err("%s with NaN or Inf is not supported in Sagebrush." % what)
    return x


def _along(way, f):
    """the point a fraction f along a way of pixels, and the direction there"""
    steps = [math.dist(p, q) for p, q in zip(way, way[1:])]
    left = f * sum(steps)
    for p, q, d in zip(way, way[1:], steps):
        if d and left <= d * (1 + 1e-9):
            break
        left -= d
    else:
        return way[-1], None
    return (p[0] + (q[0] - p[0]) * left / d, p[1] + (q[1] - p[1]) * left / d), ((q[0] - p[0]) / d, (q[1] - p[1]) / d)


class _Drawing(_p._Primitive):
    """a graph: its edges, over them the nodes, over both the labels; sizes in pixels"""
    kind = "graph"

    def __init__(self, edges, marks, texts, alpha, directed):
        _p._Primitive.__init__(self)
        self.edges, self.marks, self.texts, self.alpha, self.directed = edges, marks, texts, alpha, directed

    def bbox(self):
        pts = [m[0] for m in self.marks] + [p for e in self.edges for p in e[0]]
        return (min(p[0] for p in pts), max(p[0] for p in pts), min(p[1] for p in pts), max(p[1] for p in pts)) if pts else None

    def svg(self, P):
        from _graphics import Text, _marker
        f, out = _p._gfmt, []
        for way, color, width, style, arrow, where in self.edges:
            q = [P.map(*p) for p in way]
            if color is None or None in q:
                continue
            if style != "none":
                dash = _DASHES[style]
                out.append('<path d="M%s" fill="none" stroke="%s" stroke-width="%s"%s/>' % (
                    "L".join(f(x) + " " + f(y) for x, y in q), color, f(width), ' stroke-dasharray="%s"' % dash if dash else ""))
            if arrow:
                (x, y), d = _along(q, where)
                if d:
                    # (its middle at the place asked for)
                    u, v = d[0] * arrow / 2, d[1] * arrow / 2
                    out.append('<path d="M%sZ" fill="%s"/>' % ("L".join(f(a) + " " + f(b) for a, b in (
                        (x + u, y + v), (x - u - 0.7 * v, y - v + 0.7 * u), (x - u + 0.7 * v, y - v - 0.7 * u))), color))
        out = ['<g opacity="%s">%s</g>' % (f(self.alpha), "".join(out)) if self.alpha < 1 else "".join(out)] if out else []
        for p, color, marker, r in self.marks:
            q = P.map(*p)
            if q is not None and color is not None and marker is not None:
                out.append(_marker(marker, q[0], q[1], r, color))
        for text, at, r, color, font, size, weight, angle in self.texts:
            if r is not None:
                (x, y), off, side = at, (r + 2, -r - 2), {"horizontal_alignment": "left", "vertical_alignment": "top"}
            else:
                # (an edge's label: at its middle)
                q = [P.map(*p) for p in at]
                if None in q:
                    continue
                (x, y), ((u, v), _) = at[0], _along(q, 0.5)
                off, side = (u - q[0][0] + 2, q[0][1] - v + 2), {"horizontal_alignment": "left", "vertical_alignment": "bottom"}
            family = {} if font.lower() == "helvetica" else {"family": "monospace" if font.lower() == "fixedwidth" else font}
            out.append(Text(text, x, y, fontsize=size, color=color, offset=off, weight=weight, slant=angle, **side, **family).svg(P))
        return "".join(out)

    def describe(self):
        a, b = len(self.marks), len(self.edges)
        return "%s graph with %d node%s and %d edge%s" % ("directed" if self.directed else "undirected", a, "" if a == 1 else "s", b, "" if b == 1 else "s")


# ------------------------------------------------------------------ layouts

def _word(v, what, words):
    t = _m._text(v).lower() if _m._istext(v) else ""
    if t not in words:
        raise _err("%s must be %s." % (what, ", ".join("'%s'" % w for w in words)))
    return t


def _whole(v, what):
    x = _reals(v, what)
    if len(x) != 1 or not (1 <= x[0] < 2.0 ** 53 and x[0] == int(x[0])):
        raise _err("%s must be a positive integer." % what)
    return int(x[0])


def _lengths(G, effect):
    """how long the edges should be, 1 in the mean: all the same, or as their weights say, those of parallel edges added"""
    m = len(G.s)
    if effect == "none" or not m:
        return np.ones(m)
    w = G.col("Weight")
    if w is None:
        raise _err("'WeightEffect' '%s' needs a graph with edge weights." % effect)
    w = np.array(_p._vec(w))
    lo, count = _ranges(G, G.s, G.t)
    total = np.concatenate([np.zeros(1), np.cumsum(w)])
    if bool(np.any(~((w > 0) & (w < math.inf)))):
        raise _err("'WeightEffect' '%s' of weights that aren't positive and finite is not supported in Sagebrush." % effect)
    w = np.where(count > 1, total[lo + count] - total[lo], w)
    if effect == "inverse":
        w = 1.0 / w
    return w / w.mean()


def _place(h, method, opts):
    """h laid out by a method with its options, {Name: value}"""
    G = h.graph
    n, s, t = G.n, G.s, G.t
    for k in opts:
        if k not in _METHODS[method]:
            raise _err("The option '%s' goes with the layout %s, not with '%s'." % (
                k, " or ".join("'%s'" % x for x in _METHODS if k in _METHODS[x]), method))
    if method == "auto":
        method = "subspace" if n > 100 else "layered" if _lay.acyclic(n, s, t, G.directed) else "force"
    dim = 3 if method.endswith("3") else 2
    bends = None
    if method == "circle":
        c = ids(G, opts["Center"]) if "Center" in opts else None
        if c is not None and c.size != 1:
            raise _err("'Center' must be one node.")
        P = _lay.circle(n, None if c is None else int(c[0]))
    elif method == "layered":
        ends = [_nodes(h, opts[k]) if k in opts else [] for k in ("Sources", "Sinks")]
        both = set(ends[0]) & set(ends[1])
        if both:
            raise _err("Node %d can't be in both 'Sources' and 'Sinks'." % (min(both) + 1))
        P, bends = _lay.layered(n, s, t, G.directed, _word(opts.get("Direction", Char("down")), "'Direction'", ("down", "up", "left", "right")),
                                ends[0], ends[1], _word(opts.get("AssignLayers", Char("auto")), "'AssignLayers'", ("auto", "asap", "alap")))
        if not any(bends):
            bends = None
    elif method.startswith("subspace"):
        size = min(100, n)
        if "Dimension" in opts:
            size = _whole(opts["Dimension"], "'Dimension'")
            if not dim <= size < n:
                raise _err("'Dimension' must be at least %d and less than the number of nodes, %d." % (dim, n))
        P = _lay.subspace(n, s, t, size, dim)
    else:
        turns = _whole(opts["Iterations"], "'Iterations'") if "Iterations" in opts else 100
        lengths = _lengths(G, _word(opts.get("WeightEffect", Char("none")), "'WeightEffect'", ("none", "direct", "inverse")))
        g = opts.get("UseGravity", False)
        if type(g) is not bool:
            g = _m._isnumlike(g) and type(g) is not Char and _reals(g, "'UseGravity'") == [1.0] or \
                not (_m._isnumlike(g) and type(g) is not Char and _reals(g, "'UseGravity'") == [0.0]) and _word(g, "'UseGravity'", ("on", "off")) == "on"
        starts = [k for k in ("XStart", "YStart", "ZStart")[:dim] if k in opts]
        if starts and len(starts) < dim:
            raise _err("%s must be given together." % " and ".join("'%s'" % k for k in ("XStart", "YStart", "ZStart")[:dim]))
        start = np.array([_coords(opts[k], n, "'%s'" % k) for k in starts]).T if starts else None
        P = _lay.force(n, s, t, lengths, turns, g, start, dim)
    h.place(P.reshape((n, dim)), bends)
    return dim


def _pairs_of(args, name):
    """name-value arguments: [(name, value)]"""
    if len(args) % 2 or not all(_m._istext(a) for a in args[::2]):
        raise _err("%s: the options are pairs of a name and a value." % name)
    return [(_m._text(k), v) for k, v in zip(args[::2], args[1::2])]


def _method(v):
    t = _m._text(v).lower() if _m._istext(v) else ""
    if t not in _METHODS:
        raise _err("The layout must be one of %s." % ", ".join("'%s'" % k for k in _METHODS))
    return t


def _turn(ax, dim):
    """an axes that shows a graph from above is turned for a 3-D layout, and back for a 2-D one"""
    if ax.is3d() != (dim == 3):
        ax.props["View"] = _row([-37.5, 30.0] if dim == 3 else [0.0, 90.0])


# ------------------------------------------------------------------ the functions

def plot_graph(nargout, args):
    """plot(G), plot(G, LineSpec), plot(..., Name, Value) and plot(ax, ...), for a graph or digraph G"""
    ax, args = _p._axes_arg(args)
    if not args or not isinstance(args[0], Graph):
        raise _err("plot: a graph is the first argument, or the second after an axes.")
    G, rest = args[0], args[1:]
    spec = None
    if len(rest) % 2:
        if not _p._islinespec(rest[0]):
            raise _err("plot: after a graph come a line specification, such as '-or', and pairs of a name and a value.")
        spec, rest = _p._linespec(_m._text(rest[0])), rest[1:]
    method, opts, data, props = None, {}, {}, []
    for k, v in _pairs_of(rest, "plot"):
        low = k.lower()
        if low == "layout":
            method = _method(v)
        elif low in _LAYOUT:
            opts[_LAYOUT[low]] = v
        elif low in ("xdata", "ydata", "zdata"):
            data[low[0].upper() + "Data"] = v
        else:
            props.append((k, v))
    if data and ("XData" not in data or "YData" not in data):
        raise _err("plot: 'XData' and 'YData' must be given together.")
    if data and (method or opts):
        raise _err("plot: a layout together with the nodes' coordinates is not supported in Sagebrush.")

    def make(h, first=None):
        """h as asked for (its layout that of first, made before): whether it is 3-D"""
        h.graph, h.valid = G, True
        h.reset_props()
        h.check_labels(h.props["NodeLabel"]) if not any(k.lower() in ("nodelabel", "interpreter") for k, _ in props) else None
        if spec is not None:
            color, line, marker = spec
            for k, v in (("NodeColor", color), ("EdgeColor", color), ("LineStyle", line), ("Marker", marker)):
                if v is not None:
                    h.set_prop(k, _p._rgb_value(v) if k.endswith("Color") else Char(v))
        # (colors by data first, the interpreter before the labels it reads)
        for k, v in sorted(props, key=lambda p: {"nodecdata": 0, "edgecdata": 0, "interpreter": 1}.get(p[0].lower(), 2)):
            if k.lower() == "interpreter":
                h.props["Interpreter"] = Char(_word(v, "Interpreter", ("tex", "none", "latex")))
                _p._tex(h, "")
                if not any(p[0].lower() == "nodelabel" for p in props):
                    h.check_labels(h.props["NodeLabel"])
            else:
                h.mset(k, v)
        if first is not None:
            h.props.update((k, first.props[k]) for k in ("XData", "YData", "ZData"))
            h.bends = first.bends
            return deep
        if not data:
            return _place(h, method or "auto", opts) == 3
        for k, v in data.items():
            h.set_prop(k, v)
        return "ZData" in data

    # (tried without the axes first: an error leaves the picture as it was)
    first = GraphPlot(None)
    deep = make(first)
    fresh = not ax.holding()
    ax.newplot()
    h = GraphPlot(ax)
    h.base = ax.next_color()
    h.fixed_color = True
    make(h, first)
    if fresh:
        if deep:
            _turn(ax, 3)
        elif not data:
            # (documented: no tick marks, unless the coordinates are given)
            ax.mset("XTick", np.zeros((0, 0)))
            ax.mset("YTick", np.zeros((0, 0)))
            # (a margin, so that no node is cut at the border: Sagebrush's choice)
            ax.props["XLimitMethod"], ax.props["YLimitMethod"] = Char("padded"), Char("padded")
    h.touch()
    _p._callback(h, "CreateFcn")
    return h if nargout else _m.NOVAL


def _handle(name, h):
    if not isinstance(h, GraphPlot):
        raise _err("%s: the first argument must be a GraphPlot object, which h = plot(G) gives for a graph G." % name)
    h.check_valid()
    return h


@bs("layout")
def layout_(H, method=None, *options):
    """layout(H), layout(H, method, Name, Value): places the nodes of a graph's plot again"""
    _handle("layout", H)
    opts = {}
    for k, v in _pairs_of(options, "layout"):
        if k.lower() not in _LAYOUT:
            raise _err("layout: '%s' is no option." % k)
        opts[_LAYOUT[k.lower()]] = v
    dim = _place(H, "auto" if method is None else _method(method), opts)
    if H.parent is not None and not any(c is not H for c in H.parent.children):
        _turn(H.parent, dim)


def _nodes(h, v):
    """nodes given as numbers, names or a logical vector with an element for each: a list"""
    if type(v) is bool or not isinstance(v, (Char, Str, StrArr, Cell)) and _m._isnumlike(v) and _m._arr(v).dtype.kind == "b":
        return _marked(v, h.graph.n, "node")
    return ids(h.graph, v).tolist()


def _marked(v, n, what):
    x = _p._vec(v)
    if len(x) != n:
        raise _err("A logical vector must have an element for each %s, %d." % (what, n))
    return [k for k, b in enumerate(x) if b]


def _edges(h, v):
    if type(v) is bool or type(v) is not Char and _m._isnumlike(v) and _m._arr(v).dtype.kind == "b":
        return _marked(v, len(h.graph.s), "edge")
    return _edge_ids(h.graph, v).tolist()


def _between(h, s, t):
    """the edges between pairs of nodes: [edges], and the pair of each"""
    G = h.graph
    s, t = _pairs(ids(G, s), ids(G, t))
    lo, count = _ranges(G, s, t)
    if bool(np.any(count == 0)):
        k = int(np.nonzero(count == 0)[0][0])
        raise _err("The graph has no edge between nodes %d and %d." % (int(s[k]) + 1, int(t[k]) + 1))
    e, pair = _edges_of(lo, count)
    return e.tolist(), pair.tolist()


def _path(h, nodes):
    """the edges along a path of nodes"""
    G = h.graph
    v = np.array(nodes, dtype=np.int64)
    lo, count = _ranges(G, v[:-1], v[1:])
    e = _edges_of(lo, count)[0].tolist()
    if bool(np.any(count == 0)):
        # (no path: which edges are meant is not documented, unless there is nothing to choose)
        there = set(nodes)
        if any(a in there and b in there for a, b in zip(G.s.tolist(), G.t.tolist())):
            raise _err("highlight: edge options for nodes that aren't a path in their order are not supported in Sagebrush: give the edges, "
                       "highlight(H,s,t) or 'Edges'.")
    return e


def _part(h, G):
    """the nodes and edges of a graph with the same nodes and some of the edges"""
    have = h.graph
    if G.n != have.n or G.names() is not None and have.names() is not None and G.names() != have.names():
        raise _err("highlight: the graph must have the same nodes as the one plotted.")
    if have.directed and not G.directed and len(G.s):
        raise _err("highlight: an undirected graph on the plot of a directed one is not supported in Sagebrush.")
    return sorted(set(G.s.tolist()) | set(G.t.tolist())), _between(h, G.s + 1.0, G.t + 1.0)[0] if len(G.s) else []


@bs("highlight")
def highlight_(H, *args):
    """highlight(H, nodes), highlight(H, G), highlight(H, s, t) and highlight(..., Name, Value): nodes and edges of a
    graph's plot made larger, or given the options' looks"""
    _handle("highlight", H)
    args = list(args)
    what = []
    while args and len(what) < 2 and not (_m._istext(args[0]) and _m._text(args[0]).lower() in _OPTIONS) and not (what and isinstance(what[0], Graph)):
        what.append(args.pop(0))
    looks = {}
    for k, v in _pairs_of(args, "highlight"):
        if k.lower() not in _OPTIONS:
            raise _err("highlight: '%s' is no option." % k)
        looks[_OPTIONS[k.lower()]] = v
    given = _edges(H, looks.pop("Edges")) if "Edges" in looks else None
    looks = {k: _one_of(_NODES.get(k) or _EDGES[k], v, k) for k, v in looks.items()}
    on_nodes, on_edges = any(k in _NODES for k in looks), any(k in _EDGES for k in looks)
    if not what and given is None:
        raise _err("highlight: which nodes or edges? Give nodes, a graph, source and target nodes, or 'Edges'.")
    s, t = H.graph.s, H.graph.t
    nodes, edges = None, given
    if what and (len(what) == 2 or isinstance(what[0], Graph)):
        if given is not None:
            raise _err("highlight: 'Edges' together with a graph or with source and target nodes is not supported in Sagebrush.")
        if len(what) == 2:
            edges = _between(H, *what)[0]
        else:
            nodes, edges = _part(H, what[0])
    elif what:
        nodes = _nodes(H, what[0])
        if given is None:
            edges = _path(H, nodes) if on_edges else []
        elif on_nodes and not set(s[given].tolist() + t[given].tolist()) <= set(nodes):
            raise _err("highlight: node options with 'Edges' that end at other nodes than those given are not supported in Sagebrush: "
                       "highlight the nodes and the edges in two calls.")
    if nodes is None:
        # (edges alone: the options of nodes are for their ends)
        nodes = sorted(set(s[edges].tolist() + t[edges].tolist())) if on_nodes and edges else []
    # (without options, larger: documented; with one, that instead)
    new = {}
    for k, v in looks.items() if looks else LARGER.items():
        kind, at, n = (_NODES[k], nodes, H.graph.n) if k in _NODES else (_EDGES[k], edges, len(s))
        if not at:
            continue
        have = H.props[k]
        if kind is _COLOR and _m._istext(have):
            raise _err("highlight: %s where the plot's is '%s' is not supported in Sagebrush: set a color for all first." % (k, _m._text(have)))
        have = _each(kind, have, n)
        for i in set(at):
            have[i] = v if looks else have[i] + v
        new[k] = _stored(kind, have) if n > 1 else _checked(kind, _stored(kind, have), n, k)
    for k, v in new.items():
        H.props[k] = v
        if k in ("NodeColor", "EdgeColor"):
            H.props[k + "Mode"] = Char("manual")
    H.touch()


def _labels(v, n, name):
    """n labels: one for all, or one each"""
    if type(v) is Char:
        out = [_m._text(v)]
    elif type(v) in (Str, StrArr, Cell):
        out = [v.s] if type(v) is Str else list(v.a) if type(v) is StrArr else [_m._text(x) if _m._istext(x) else None for x in v.a]
    else:
        out = [_number_text(x) for x in _reals(v, "%s: the labels" % name)]
    if None in out:
        raise _err("%s: the labels must be text or numbers." % name)
    if len(out) != n:
        if len(out) != 1:
            raise _err("%s: there must be one label, or as many as nodes or edges are given, %d." % (name, n))
        out = out * n
    return out


@bs("labelnode")
def labelnode_(H, nodes, labels):
    """labelnode(H, nodes, labels): labels for nodes of a graph's plot"""
    _handle("labelnode", H)
    at = _nodes(H, nodes)
    H.relabel("NodeLabel", at, _labels(labels, len(at), "labelnode"))


@bs("labeledge")
def labeledge_(H, *args):
    """labeledge(H, s, t, labels), labeledge(H, idx, labels): labels for edges of a graph's plot"""
    _handle("labeledge", H)
    if len(args) not in (2, 3):
        raise _err("Not enough input arguments." if len(args) < 2 else "Too many input arguments.", "MATLAB:minrhs" if len(args) < 2 else "MATLAB:maxrhs")
    if len(args) == 2:
        at = _edges(H, args[0])
        texts = _labels(args[1], len(at), "labeledge")
    else:
        s, t = _pairs(ids(H.graph, args[0]), ids(H.graph, args[1]))
        at, pair = _between(H, args[0], args[1])
        texts = _labels(args[2], len(s), "labeledge")
        texts = [texts[k] for k in pair]
    H.relabel("EdgeLabel", at, texts)
