"""Pictures of graphs (Graph.plot, GraphPlot), read on their first use by _sage_graph."""

import math

from _sage_graph import _circle, _sa, _sorted


_PLOT_OPTIONS = {"layout", "pos", "iterations", "save_pos", "vertex_labels", "vertex_size",
                 "vertex_color", "vertex_colors", "partition", "edge_color", "edge_colors",
                 "edge_style", "edge_thickness", "edge_labels", "color_by_label", "loop_size",
                 "graph_border", "edge_labels_background"}


def _rainbow(n):
    """Sage's rainbow(n): n colours of evenly spaced hue, full saturation and value."""
    import colorsys
    out = []
    for i in range(n):
        r, g, b = colorsys.hsv_to_rgb(i / n, 1.0, 1.0)
        out.append("#%02x%02x%02x" % (round(r * 255), round(g * 255), round(b * 255)))
    return out


def _spring_pos(G, vs, iterations):
    """{vertex: (x, y)} from lib/_graph_spring.py (web/graph/spring.ts's
    layout, bit for bit): vertices as 20-unit boxes, scaled so that an edge
    is about one unit long, y up."""
    import _graph_spring as sp
    ids = {v: "v%d" % i for i, v in enumerate(vs)}
    nodes = [(ids[v], 20, 20, None) for v in vs]
    # (the edges in plot's order, sorted: the canvas view lays them out
    # again in that order, and the layout depends on it)
    edges = [(ids[u], ids[v]) for u, v, _ in G._sorted_edges() if u != v]
    out = sp.spring_layout(nodes, edges, 0, iterations)
    if out is None:
        raise NotImplementedError("a spring layout of a graph this large is not supported in Sagebrush "
                                  "(at most %d vertices and %d edges)" % (sp.MAX_NODES, sp.MAX_EDGES))
    return {v: ((out[ids[v]][0] + 10) / 64, -(out[ids[v]][1] + 10) / 64) for v in vs}


def _bounded(items, budget, what):
    """The items, read one at a time: at most budget of them (repeats and
    ones that name nothing count too), else refused, so that an endless
    iterable is refused rather than read forever (HARD-856-2/3)."""
    import itertools
    out = list(itertools.islice(iter(items), budget + 1))
    if len(out) > budget:
        raise NotImplementedError("Graph.plot: %s of more than %d items is not supported in Sagebrush" % (what, budget))
    return out


def _sa_plot():
    import sage_plot
    return sage_plot


def _plot_graph(G, options):
    import _graph_spring as sp
    sa = _sa()
    # (one admission for every layout, given positions too: a primitive per
    # edge, a loop a 49-point line, a text per label, HARD-856-1)
    if G.order() > sp.MAX_NODES or G.size() > sp.MAX_EDGES:
        raise NotImplementedError("a picture of a graph this large is not supported in Sagebrush "
                                  "(at most %d vertices and %d edges)" % (sp.MAX_NODES, sp.MAX_EDGES))
    from sage_plot import GRAPHICS_OPTIONS
    options = dict(options)
    gopts = {k: options.pop(k) for k in list(options) if k in GRAPHICS_OPTIONS}
    for k in options:
        if k not in _PLOT_OPTIONS:
            raise NotImplementedError("Graph.plot option %r is not supported in Sagebrush" % k)
    vs = _sorted(G._adj)
    n = len(vs)
    layout = options.get("layout")
    pos = options.get("pos")
    if layout not in (None, "spring", "circular"):
        raise NotImplementedError("Graph.plot layout %r is not supported in Sagebrush (only 'spring' and 'circular')" % (layout,))
    if pos is None and layout is None:
        pos = G.get_pos()
    pos_from_spring = False
    if pos is None or layout is not None:
        if layout == "circular":
            pos = _circle(vs)
        else:
            pos = _spring_pos(G, vs, options.get("iterations"))
            pos_from_spring = True
    missing = [v for v in vs if v not in pos]
    if missing:
        raise ValueError("vertex %r has no position" % (missing[0],))
    pos = {v: (float(pos[v][0]), float(pos[v][1])) for v in vs}
    if options.get("save_pos"):
        G._pos = dict(pos)
    edge_color = options.get("edge_color", "black")
    thickness = options.get("edge_thickness", 1)
    style = {"solid": "-", "dashed": "--", "dotted": ":", "dashdot": "-."}.get(options.get("edge_style", "solid"))
    if style is None:
        raise ValueError("edge_style must be 'solid', 'dashed', 'dotted' or 'dashdot', not %r" % (options.get("edge_style"),))
    edges = G._sorted_edges()
    # (colours by the edge's index in edges: a label need not be hashable,
    # CORR-896-3)
    colour_of = {}
    cbl = options.get("color_by_label")
    if cbl:
        if isinstance(cbl, dict):
            for i, (_, _, l) in enumerate(edges):
                try:
                    if l in cbl:
                        colour_of[i] = cbl[l]
                except TypeError:
                    pass
        elif callable(cbl):
            # (a function of the label, as Sage's, CORR-896-1)
            for i, (_, _, l) in enumerate(edges):
                colour_of[i] = cbl(l)
        else:
            try:
                distinct = {l for _, _, l in edges}
            except TypeError:
                raise NotImplementedError("Graph.plot color_by_label=True with unhashable edge labels is not supported in Sagebrush "
                                          "(give a dict or a function of the label)")
            # (in the order the labels come up in the edges, as Sage's)
            distinct = dict.fromkeys(l for _, _, l in edges)
            pal = dict(zip(distinct, _rainbow(len(distinct))))
            colour_of = {i: pal[l] for i, (_, _, l) in enumerate(edges)}
    # (the edges indexed once, the parallel ones together; every item read
    # counted, HARD-856-2)
    index = {}
    for i, e in enumerate(edges):
        index.setdefault((e[0], e[1]), []).append(i)
        if not G._directed and e[0] != e[1]:
            index.setdefault((e[1], e[0]), []).append(i)

    def same(a, b):
        try:
            return a is b or bool(a == b)
        except Exception:
            return False
    budget = [sp.MAX_EDGES, 100 * sp.MAX_EDGES]
    # (color_by_label wins over edge_colors, as in Sage)
    for c, es in _bounded(({} if cbl else options.get("edge_colors") or {}).items(), sp.MAX_EDGES, "edge_colors"):
        got = _bounded(es, budget[0], "edge_colors")
        budget[0] -= len(got)
        for e in got:
            # (a pair is every edge between its ends; a triple, among
            # parallel edges, those with its label)
            hits = index.get((e[0], e[1]), ())
            budget[1] -= len(hits)
            if budget[1] < 0:
                raise NotImplementedError("Graph.plot: edge_colors naming this many parallel edges is not supported in Sagebrush")
            for hit in hits:
                if len(hits) == 1 or len(e) < 3 or same(edges[hit][2], e[2]):
                    colour_of[hit] = c
    # (the order they are drawn in, as Sage's: with color_by_label the edges
    # of a label together, with edge_colors those of a colour, then the rest)
    drawn = range(len(edges))
    if cbl:
        together = {}
        for i, (_, _, l) in enumerate(edges):
            try:
                together.setdefault((0, l), []).append(i)
            except TypeError:
                together[1, i] = [i]
        drawn = [i for es in together.values() for i in es]
    elif colour_of:
        together = {c: [] for c in options["edge_colors"]}
        for i in sorted(colour_of):
            together[colour_of[i]].append(i)
        drawn = [i for es in together.values() for i in es] + [i for i in drawn if i not in colour_of]
    size = options.get("vertex_size", 200)
    r = math.sqrt(float(size)) * 0.9
    loop = float(options.get("loop_size", 0.075))
    g = sa.Graphics()
    # (a directed edge whose reverse is an edge too: each drawn a little to
    # its left, so that the two arrows and their labels are apart; by 1.2%
    # of the layout's extent, within a vertex's marker at the default size)
    xs, ys = [p[0] for p in pos.values()] or [0.0], [p[1] for p in pos.values()] or [0.0]
    off = 0.012 * max(max(xs) - min(xs), max(ys) - min(ys), 1e-9)

    # (parallel edges side by side: every edge between two vertices, either
    # way, has a lane, and its curve's middle is bend times the edge's length
    # to the left of the straight edge, the lanes at most 0.2 apart and all
    # within half its length; the curve is straight up to 0.3 of the way and
    # from 0.7 on, and a parabola with those tangents between. A pair of
    # arrows, one each way, stays straight.
    # A vertex's loops have radii growing by half of the first's at most.)
    at = {v: i for i, v in enumerate(vs)}
    between = {}
    for i, (u, v, _) in enumerate(edges):
        between.setdefault((min(at[u], at[v]), max(at[u], at[v])), []).append(i)
    bend = [0.0] * len(edges)
    for (a, b), es in between.items():
        k = len(es)
        if a == b:
            for j, i in enumerate(es):
                bend[i] = j * min(0.5, 5.0 / k)
        elif k > 2 or (k == 2 and at[edges[es[0]][0]] == at[edges[es[1]][0]]):
            for j, i in enumerate(es):
                m = (j - (k - 1) / 2.0) * min(0.2, 1.0 / k)
                bend[i] = m if at[edges[i][0]] == a else 0.0 - m

    def curve(i, t):
        (x0, y0), (x1, y1) = pos[edges[i][0]], pos[edges[i][1]]
        s = min(t, 1 - t)
        h = 2.5 * bend[i] * (s if s <= 0.3 else 0.4 - 2.5 * (0.5 - s) * (0.5 - s))
        return (x0 + (x1 - x0) * t - (y1 - y0) * h, y0 + (y1 - y0) * t + (x1 - x0) * h)

    def ends(u, v):
        if not (G._directed and (v, u) in index and len(index[(u, v)]) == len(index[(v, u)]) == 1):
            return pos[u], pos[v]
        (x0, y0), (x1, y1) = pos[u], pos[v]
        L = math.hypot(x1 - x0, y1 - y0) or 1.0
        nx, ny = -(y1 - y0) / L * off, (x1 - x0) / L * off
        return (x0 + nx, y0 + ny), (x1 + nx, y1 + ny)
    for i in drawn:
        u, v, _ = edges[i]
        c = colour_of.get(i, edge_color)
        if u == v:
            # (a circle of radius loop_size through the vertex, up and to
            # its left, CORR-896-4)
            x, y = pos[u]
            rr = loop * (1 + bend[i])
            cx, cy = x - rr / math.sqrt(2), y + rr / math.sqrt(2)
            g += sa.line([(cx + rr * math.cos(2 * math.pi * k / 48), cy + rr * math.sin(2 * math.pi * k / 48)) for k in range(49)],
                         color=c, thickness=thickness, linestyle=style)
        elif bend[i]:
            # (an arrow's last, straight part has its head; 0.6: an arrow's
            # line is 0.9 points wide at thickness 1, a line's 1.5)
            g += sa.line([curve(i, k / 20.0) for k in range(15 if G._directed else 21)], color=c,
                         thickness=thickness * 0.6 if G._directed else thickness, linestyle=style)
            if G._directed:
                g += sa.arrow(curve(i, 0.7), curve(i, 1.0), color=c, thickness=thickness, _head_clearance=r + 1, linestyle=style)
        elif G._directed:
            a, b = ends(u, v)
            g += sa.arrow(a, b, color=c, thickness=thickness, _head_clearance=r + 1, linestyle=style)
        else:
            g += sa.line([pos[u], pos[v]], color=c, thickness=thickness, linestyle=style)
    # (every member read counted, repeats and others too, HARD-856-3)
    left = [sp.MAX_NODES]

    def members(p, what):
        got = _bounded(p, left[0], what)
        left[0] -= len(got)
        return got
    groups = []
    # (explicit vertex_colors win over partition, as in Sage, CORR-896-2)
    if options.get("vertex_colors") is not None:
        groups = [(c, members(p, "vertex_colors")) for c, p in _bounded(options["vertex_colors"].items(), sp.MAX_NODES, "vertex_colors")]
    elif options.get("partition") is not None:
        parts = [members(p, "partition") for p in _bounded(options["partition"], sp.MAX_NODES, "partition")]
        groups = list(zip(_rainbow(len(parts)), parts))
    coloured = {v for _, p in groups for v in p}
    rest = [v for v in vs if v not in coloured]
    if rest or not groups:
        groups = [(options.get("vertex_color", "#fec7b8"), rest)] + groups
    for c, p in groups:
        if p:
            g += sa.points([pos[v] for v in p], size=size, color=c, zorder=2)
    labels = options.get("vertex_labels", True)
    # (each label found once, a function called once per vertex, and the
    # picture and its data given the same text, CORR-4D6-1)
    vlabel = {}
    if labels:
        for v in vs:
            # (a dict, a function of the vertex, CORR-896-1, or True)
            t = labels.get(v) if isinstance(labels, dict) else labels(v) if callable(labels) else str(v)
            if t is not None:
                vlabel[v] = str(t)
            # (no label is an empty text, as Sage's)
            g += sa.text(vlabel.get(v, ""), pos[v], color="black", zorder=3)
    # (on Sage's white, so that the line under a label does not cross it)
    background = options.get("edge_labels_background", "white")
    if background == "transparent":
        background = None
    elabel = {}
    if options.get("edge_labels"):
        for i in drawn:
            u, v, l = edges[i]
            elabel[i] = str(l)
            if u == v:
                x, y = pos[u]
                rr = loop * (1 + bend[i])
                xy = (x - math.sqrt(2) * rr, y + math.sqrt(2) * rr)
            elif bend[i]:
                xy = curve(i, 0.5)
            else:
                a, b = ends(u, v)
                xy = ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
            g += sa.text(elabel[i], xy, color="black", zorder=3, background_color=background)
    g.axes(False)
    g.set_aspect_ratio(1)
    # (a margin, so that the vertices at the edge are whole)
    mm = g.get_minmax_data()
    pad = 0.1 * max(mm["xmax"] - mm["xmin"], mm["ymax"] - mm["ymin"], 1)
    g.set_axes_range(mm["xmin"] - pad, mm["xmax"] + pad, mm["ymin"] - pad, mm["ymax"] + pad)
    if options.get("graph_border"):
        g._set({"frame": True})
    g._set(gopts)
    # (the same picture as data, for the notebook's canvas view of it,
    # web/graph/view.ts: vertices by index, positions with y up)
    from _graphics import to_color
    colour = {}
    for c, p in groups:
        for v in p:
            colour[v] = to_color(c, "#fec7b8")
    # (a picture with options of its own (a title, a border, a size, ranges)
    # is the SVG only: the canvas draws none of them, CORR-4D6-2)
    if gopts or options.get("graph_border"):
        return g
    data = {
        "format": 1,
        "directed": bool(G._directed),
        "nodes": [{"label": vlabel.get(v), "x": pos[v][0], "y": pos[v][1],
                   "color": colour.get(v, "#fec7b8")} for v in vs],
        "edges": [dict({"s": at[u], "t": at[v], "color": to_color(colour_of.get(i, edge_color), "black"),
                        "label": elabel.get(i)}, **({"bend": bend[i]} if bend[i] else {})) for i, (u, v, l) in enumerate(edges)],
        "radius": r, "thickness": float(thickness), "dash": style, "loop": loop, "offset": off,
        "label_background": to_color(background) if background else None,
        "spring": pos_from_spring,
        # (the layout's options, for the canvas's "Lay out again", CORR-4D6-4)
        "iterations": None if options.get("iterations") is None else float(options["iterations"]),
        "range": [mm["xmin"] - pad, mm["xmax"] + pad, mm["ymin"] - pad, mm["ymax"] + pad],
    }
    return GraphPlot(g, data)


GRAPH_MIME = "application/vnd.sagebrush.graph+json"


class GraphPlot(_sa_plot().Graphics):
    """A graph's picture (Graph.plot): Graphics, and the graph as data, which
    the notebook draws on a canvas whose vertices can be dragged and laid
    out again (web/graph/view.ts); the SVG stays for saving and agents.
    Added to other graphics, it is plain Graphics.

    EXAMPLES::

        sage: P = graphs.CycleGraph(3).plot(); type(P).__name__, len(P._graph["nodes"])
        ('GraphPlot', 3)
    """

    def __init__(self, g, data):
        super().__init__(g._primitives)
        self._options = dict(g._options)
        self._getters = dict(g._getters)
        # (the margin's range, set_axes_range: kept apart from the options)
        self._axes_range = dict(g.__dict__.get("_axes_range", {}))
        self._graph = data
        self._drawn = (dict(g._options), dict(self._axes_range))

    def _repr_mimebundle_(self, include=None, exclude=None):
        import json
        out = {"image/svg+xml": self._svg(), "text/plain": repr(self)}
        # (options or the range changed since it was drawn, set_axes_range,
        # xmin(v) or axes(): the SVG only, CORR-4D6-2)
        if (self._options, self._axes_range) == self._drawn:
            out[GRAPH_MIME] = json.dumps(self._graph, separators=(",", ":"))
        return out
