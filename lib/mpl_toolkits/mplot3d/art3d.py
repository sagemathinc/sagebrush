"""mpl_toolkits.mplot3d.art3d: the collections a 3-D Axes draws, as Matplotlib 3.11.1's: Poly3DCollection (a
surface's patches, plot_surface's) and Line3DCollection (a wireframe's lines, plot_wireframe's).  Their colors as
Matplotlib keeps them: shaded by the light (shade=True), or mapped through a colormap (cmap=, a ScalarMappable, so
fig.colorbar(surf) shows it); get_facecolor() in the order they are drawn, far to near.

Ported from Matplotlib 3.11.1 (matplotlib License, PSF-based; Copyright (c) 2012- Matplotlib Development Team): NOTICE.md."""

import math

from matplotlib.cm import ScalarMappable
from mpl_toolkits.mplot3d import _proj
try:
    from _not_yet import hint as _hint
except ImportError:  # (this file under CPython, loaded by path: no hook, the plain AttributeError)
    def _hint(what, *submodules):
        return None

_ZSORT = {"average": lambda zs: sum(zs) / len(zs), "min": min, "max": max}


def _rgba(c, alpha=None):
    from matplotlib.colors import to_rgba
    return tuple(float(v) for v in to_rgba(c, alpha))


def _rgba_rows(c):
    """matplotlib's to_rgba_array: one color or a sequence of them, as RGBA tuples"""
    from matplotlib.pyplot import _rgba_list
    return [tuple(float(v) for v in r) for r in _rgba_list(c)]


def _line_colors(c):
    """a line collection's colors as Matplotlib's to_rgba_array gives them: the string 'none' (in any case) no colors
    at all, not a transparent one"""
    return [] if isinstance(c, str) and c.lower() == "none" else _rgba_rows(c)


def _css(c):
    """an RGBA tuple as a CSS color and its opacity"""
    r, g, b, a = c
    return "#%02x%02x%02x" % tuple(int(round(min(1.0, max(0.0, v)) * 255)) for v in (r, g, b)), a


def _array(rows):
    import numpy as np
    return np.array([list(r) for r in rows], dtype=float).reshape(len(rows), 4)


def _legend_css(rgba):
    """an RGBA tuple as a CSS color (a legend's swatch)"""
    r, g, b, a = rgba
    rgb = "#%02x%02x%02x" % tuple(int(round(v * 255)) for v in (r, g, b))
    return rgb if a >= 1 else "rgba(%d, %d, %d, %s)" % (round(r * 255), round(g * 255), round(b * 255), round(a, 4))


def _lw_px(v):
    from matplotlib.pyplot import PT
    return float(v) * PT


def _widths(lws):
    """a linewidth or a sequence of them, as a list of floats (Matplotlib keeps every one, and cycles them)"""
    if lws is None:
        return None
    if hasattr(lws, "tolist"):
        lws = lws.tolist()
    if isinstance(lws, (list, tuple)):
        return [float(v) for v in lws]
    return [float(lws)]


def _cycled(seq, k):
    return seq[k % len(seq)] if seq else None


def _width(lws, k):
    # (an empty list of widths draws at the renderer's default, 1 point, as Matplotlib's SVG does)
    w = _cycled(lws, k)
    return 1.0 if w is None else w


class Poly3DCollection(ScalarMappable):
    """Polygons in 3-D (each a list of (x, y, z)), drawn far to near by their depth in the view (zsort: the
    average, the min or the max of their vertices'), as Matplotlib's.  Colors as Matplotlib keeps them: faces in one
    color or one per face (shaded by the light with shade=True), mapped through a colormap once an array is set; no
    edges unless given (edgecolors= are shaded with the faces, edgecolor= is not), a list of other length cycled."""
    __sagebrush_missing__ = _hint("mpl_toolkits.mplot3d.art3d.Poly3DCollection")

    def __init__(self, verts, *, zsort="average", shade=False, lightsource=None, facecolors=None, facecolor=None,
                 edgecolors=None, edgecolor=None, linewidths=None, linewidth=None, lw=None, alpha=None, cmap=None,
                 norm=None, label=None, axlim_clip=False, **kw):
        ScalarMappable.__init__(self, norm, cmap)
        self._faces = [[tuple(float(c) for c in p) for p in face] for face in verts]
        fc = facecolors if facecolors is not None else facecolor
        if shade:
            if fc is None and edgecolors is None:
                raise ValueError("You must provide facecolors, edgecolors, or both for shade to work.")
            norms = _proj.normals(self._faces)
            d = lightsource.direction if lightsource is not None else _proj.light_direction()
            if fc is not None:
                fc = _proj.shade(_rgba_rows(fc), norms, [float(v) for v in d])
            if edgecolors is not None:
                edgecolors = _proj.shade(_rgba_rows(edgecolors), norms, [float(v) for v in d])
        ec = edgecolors if edgecolors is not None else edgecolor
        # (a collection's default face color is the patch color; its edges none)
        self._fc = _rgba_rows(fc) if fc is not None else [_rgba("C0")]
        self._ec = "face" if isinstance(ec, str) and ec == "face" else ([] if ec is None or (isinstance(ec, str) and ec == "none") else _rgba_rows(ec))
        self._ec_given = self._ec  # (the edges as given, before an alpha: what a legend's swatch takes)
        lws = [v for v in (linewidths, linewidth, lw) if v is not None]
        self._lws = _widths(lws[0]) if lws else [1.0]
        self._alpha = None
        if alpha is not None:
            self.set_alpha(alpha)
        self._zsort = _ZSORT[zsort]
        self._clip = bool(axlim_clip)
        self._label = "" if label is None else str(label)
        self.axes = None
        self._2d = None  # (the projected colors, as last drawn or first read: _project)

    # (the colors)
    def _face_colors(self):
        if self._A is not None:
            import numpy as np
            # (the array mapped once and kept until the array, the norm, its limits, the colormap or the alpha
            # change, as Matplotlib's collection keeps its mapped colors from draw to draw)
            key = (self._A, self.norm, self.norm.vmin, self.norm.vmax, self.cmap, self._alpha)
            kept = getattr(self, "_mapped", None)
            if kept is None or not all(x is y or (k in (2, 3, 5) and x == y)
                                       for k, (x, y) in enumerate(zip(kept[0], key))):
                kept = self._mapped = (key, [tuple(r) for r in np.asarray(self.to_rgba(self._A, self._alpha)).tolist()])
            return kept[1]
        return self._fc

    def _edge_colors(self):
        return self._face_colors() if self._ec == "face" else self._ec

    def _shown(self):
        """each face's vertices, with axlim_clip those outside the limits None (masked, as Matplotlib's)"""
        if not self._clip or self.axes is None:
            return self._faces
        b = [sorted(self.axes._lim[a]) for a in "xyz"]
        return [[p if all(b[j][0] <= p[j] <= b[j][1] for j in range(3)) else None for p in face] for face in self._faces]

    @staticmethod
    def _runs(face):
        """the subpaths a face is drawn as, and whether it is one closed polygon: with a masked vertex, the face
        and its closing vertex (its first) broken at each masked one, as Matplotlib's path drops them; each run
        filled as its own polygon, its edges not closed"""
        if all(p is not None for p in face):
            return [list(face)], True
        runs, cur = [], []
        for p in list(face) + [face[0]]:
            if p is None:
                if cur:
                    runs.append(cur)
                cur = []
            else:
                cur.append(p)
        if cur:
            runs.append(cur)
        return runs, False

    def _order(self):
        """the faces' indices far to near in the view the Axes has now, and the depth of the nearest"""
        ax = self.axes
        if ax is None or not self._faces:
            return list(range(len(self._faces))), math.nan
        M = ax._projection()
        # (a face's depth from its vertices drawn; one with none sorts as NumPy's masked average, 0)
        z = [[_proj.project(M, *p)[2] for p in face if p is not None] or [0.0] for face in self._shown()]
        depth = [self._zsort(zs) for zs in z]
        # (numpy's argsort, reversed: the farthest first)
        order = sorted(range(len(depth)), key=lambda i: depth[i])[::-1]
        return order, min(v for zs in z for v in zs)

    def _per_face(self, colors, order):
        """colors as Matplotlib's 2-D collection holds them after the projection: one per face, in the drawing
        order, when there is one per face (or one for all); else as given (drawn cycled)"""
        n = len(self._faces)
        if len(colors) == 1:
            return [colors[0]] * len(order)
        if len(colors) == n:
            return [colors[i] for i in order]
        return list(colors)

    def _project(self, order=None, keep=True):
        """the face and edge colors as Matplotlib's 2-D collection holds them after the projection, kept (in an
        Axes, unless keep is false) until the next draw: as Matplotlib's, the first read projects them, and
        set_facecolor, set_alpha, a new array or view change what is read only once drawn"""
        if order is None:
            order, _ = self._order()
        fc = self._per_face(self._face_colors(), order)
        ec = self._edge_colors()
        ec = ec if self._ec != "face" and len(ec) == 1 else (self._per_face(ec, order) if ec else [])
        if keep and self.axes is not None:
            self._2d = (fc, ec)
        return fc, ec

    def get_facecolor(self):
        return _array((self._2d if self._2d is not None and self.axes is not None else self._project())[0])

    get_facecolors = get_facecolor

    def get_edgecolor(self):
        return _array((self._2d if self._2d is not None and self.axes is not None else self._project())[1])

    get_edgecolors = get_edgecolor

    def set_facecolor(self, c):
        # (a mapped collection stays mapped, as Matplotlib's: its array's colors replace these when drawn)
        self._fc = _rgba_rows(c)
        if self._alpha is not None:
            self._fc = [(r, g, b, self._alpha) for r, g, b, _ in self._fc]

    set_facecolors = set_facecolor

    def set_edgecolor(self, c):
        self._ec = "face" if isinstance(c, str) and c == "face" else _rgba_rows(c)
        self._ec_given = self._ec

    set_edgecolors = set_edgecolor

    def set_alpha(self, alpha):
        self._alpha = None if alpha is None else float(alpha)
        if self._alpha is not None:
            self._fc = [(r, g, b, self._alpha) for r, g, b, _ in self._fc]
            if self._ec != "face":
                self._ec = [(r, g, b, self._alpha) for r, g, b, _ in self._ec]

    def get_alpha(self):
        return self._alpha

    def set_linewidth(self, lw):
        self._lws = _widths(lw)

    set_linewidths = set_linewidth

    def get_linewidth(self):
        import numpy as np
        return np.array(self._lws)

    get_linewidths = get_linewidth

    def set_label(self, s):
        self._label = "" if s is None else str(s)

    def get_label(self):
        return self._label

    @property
    def _prim(self):
        """what a legend draws for it, as Matplotlib's handler of a PolyCollection: a patch of its first face color
        (shaded, as drawn), its first edge color given (none for 'face' or none given) and its width; the handle's
        own label empty, as Matplotlib's (entry_label: the text a legend of explicit handles gives it)"""
        from _graphics import Polygon
        # (read without keeping the colors: a legend makes this for every surface, those it leaves out too)
        fc = _array((self._2d if self._2d is not None and self.axes is not None else self._project(keep=False))[0])
        face = tuple(float(v) for v in fc[0]) if len(fc) else (0.0, 0.0, 0.0, 0.0)
        # (the edge of the face drawn first, as Matplotlib's handler reads it once drawn, as given: the collection's
        # alpha not applied to it, an alpha of its own kept)
        given = self._ec_given
        ec = (self._per_face(given, self._order()[0]) or given) if given != "face" and given else []
        edge = tuple(float(v) for v in ec[0]) if len(ec) else (0.0, 0.0, 0.0, 0.0)
        lw = float(self._lws[0]) if self._lws else 1.0
        return Polygon([], [], color=_legend_css(face), face_given=face, edge_given=edge,
                       edgecolor=_legend_css(edge) if edge[3] > 0 else None, linewidth=lw, thickness=_lw_px(lw),
                       label_given="", entry_label=self._label)

    def set_zsort(self, zsort):
        self._zsort = _ZSORT[zsort]

    def remove(self):
        if self.axes is not None and self in self.axes._art3d:
            self.axes._art3d.remove(self)
        self.axes = None

    def _key(self):
        return self._order()[1]

    def _svg(self, ax, P):
        from _graphics import _fmt
        M = ax._projection()
        order, _ = self._order()
        shown = self._shown()
        # (the colors drawn are the ones kept: one evaluation of the colormap and norm, as Matplotlib's)
        fcs, ecs = self._project(order)
        out, run = [], None
        for k, i in enumerate(order):
            runs, closed = self._runs(shown[i])
            subs = []
            for run in runs:
                pts = []
                for p in run:
                    q = _proj.project(M, *p)
                    m = P.map(q[0], q[1], clamp=False) if all(math.isfinite(v) for v in q) else None
                    if m is None:
                        pts = None
                        break
                    pts.append(m)
                if pts:
                    subs.append("M" + "L".join(_fmt(x) + " " + _fmt(y) for x, y in pts) + ("Z" if closed else ""))
            # (each color list cycled over the faces drawn, as a collection's)
            lw = _lw_px(_width(self._lws, k))
            ec = _cycled(ecs, k)
            if not subs or (closed and len(runs[0]) < 3 and not (ec is not None and lw > 0)):
                continue
            d = "".join(subs)
            style = (_css(_cycled(fcs, k)) if fcs else None, _css(ec) if ec is not None and lw > 0 else None, lw)
            # (neighbors drawn one after another in the same colors: one path, the order kept)
            if run is not None and run[0] == style:
                run[1].append(d)
            else:
                run = [style, [d]]
                out.append(run)
        parts = []
        for (fill, edge, lw), ds in out:
            attrs = ('fill="%s"' % fill[0] + (' fill-opacity="%s"' % _fmt(fill[1]) if fill[1] < 1 else "")) if fill else 'fill="none"'
            if edge is not None and edge[1] > 0:
                attrs += ' stroke="%s" stroke-width="%s" stroke-linejoin="round"' % (edge[0], _fmt(lw))
                if edge[1] < 1:
                    attrs += ' stroke-opacity="%s"' % _fmt(edge[1])
            parts.append('<path d="%s" %s/>' % ("".join(ds), attrs))
        return "".join(parts)

    def _describe(self):
        what = "surface of %d patches" % len(self._faces)
        return what + (' "%s"' % self._label if self._label and not self._label.startswith("_") else "")


class Line3DCollection:
    """Lines in 3-D (each a list of (x, y, z)), as Matplotlib's: colors, widths and styles each one or several,
    cycled over the lines; with axlim_clip, the points outside the limits left out."""
    __sagebrush_missing__ = _hint("mpl_toolkits.mplot3d.art3d.Line3DCollection")

    def __init__(self, lines, *, linewidths=None, linestyles=None, alpha=None, label=None, axlim_clip=False, **kw):
        self._lines = [[tuple(float(c) for c in p) for p in line] for line in lines]
        # (as Matplotlib's Collection: linewidths= and linestyles= set first, then the other keywords in the order
        # given, each setter's, the last of colors= and color= (or of linewidth= and lw=) the one kept; None resets)
        c, lws, styles = None, linewidths, [linestyles]
        for k in [k for k in kw if k in ("colors", "color", "linewidth", "lw", "linestyle", "ls")]:
            v = kw.pop(k)
            if k in ("colors", "color"):
                c = v
            elif k in ("linewidth", "lw"):
                lws = v
            else:
                styles.append(v)
        # (a line collection's default color: rcParams['lines.color'], 'C0')
        if c is None:
            from matplotlib import rcParams
            c = rcParams.get("lines.color", "C0")
        self._colors = [] if isinstance(c, (list, tuple)) and len(c) == 0 else _line_colors(c)
        self.set_linewidth(lws)
        styles = [v for v in styles if v is not None]
        st = styles[-1] if styles else "-"
        # (an (offset, on-off sequence) dash pattern is one style, not a list of them)
        dash = isinstance(st, tuple) and len(st) == 2 and isinstance(st[0], (int, float)) and \
            (st[1] is None or (hasattr(st[1], "__len__") and not isinstance(st[1], str)))
        self._ls = list(st) if isinstance(st, (list, tuple)) and not dash else [st]
        self._alpha = None
        if alpha is not None:
            self.set_alpha(alpha)
        self._clip = bool(axlim_clip)
        self._label = "" if label is None else str(label)
        self.axes = None

    def set_alpha(self, alpha):
        self._alpha = None if alpha is None else float(alpha)
        if self._alpha is not None:
            self._colors = [(r, g, b, self._alpha) for r, g, b, _ in self._colors]

    def get_alpha(self):
        return self._alpha

    def get_color(self):
        return _array(self._colors)

    get_colors = get_edgecolor = get_edgecolors = get_color

    @property
    def _prim(self):
        """what a legend draws for it, as Matplotlib's handler of a LineCollection: a line of its first color and
        width; with no width or no color (linewidths=[], colors=[], color='none') the IndexError Matplotlib's handler
        raises indexing them, kept for the legend that shows it (_legend_error) and not raised for one that doesn't"""
        from _graphics import Line
        import numpy as np
        err = None
        try:
            # (Matplotlib's handler reads the width first, a list, then the color, an array: their own IndexErrors)
            lw = float(list(self._lws)[0])
            c = tuple(float(v) for v in self.get_color()[0])
        except IndexError as e:
            err, c, lw = e, (0.0, 0.0, 0.0, 0.0), 1.0
        ls = self._ls[0] if self._ls else "-"
        # (its dashes as Matplotlib draws the swatch: rcParams' pattern for a named style, or the (offset, on-off)
        # given (a list, tuple or array), in points scaled by the width (lines.scale_dashes); the offset taken
        # within the pattern's length, as Matplotlib's; an empty one solid)
        from matplotlib import rcParams
        from _graphics import _fmt
        named = {"--": "dashed", "dashed": "dashed", ":": "dotted", "dotted": "dotted", "-.": "dashdot",
                 "dashdot": "dashdot"}
        off, seq = 0.0, []
        if isinstance(ls, str):
            if ls in named:
                seq = [float(v) for v in rcParams["lines.%s_pattern" % named[ls]]]
        elif isinstance(ls, tuple) and len(ls) == 2 and ls[1] is not None:
            off, seq = float(ls[0] or 0), [float(v) for v in ls[1]]
        k = (lw if rcParams.get("lines.scale_dashes", True) else 1.0) * _lw_px(1.0)
        # (none to draw: an empty pattern, or one of no length, as a width of 0 scales it to)
        solid = not seq or sum(seq) * k <= 0
        # (the line's own style "-": its dashes are in dash, a style not a name never looked up as one)
        line = Line([], [], color=_legend_css(c), thickness=_lw_px(lw), linestyle="-",
                    label_given="", entry_label=self._label)
        if not solid:
            line.options["dash"] = ",".join(_fmt(v * k) for v in seq)
            off = (off * k) % (sum(seq) * k)
            if off:
                line.options["dash_offset"] = off
        # (its color, width and style as its legend handle, a Line2D, reads them back: an RGBA array, points, and
        # '--' whatever its style, solid too, as Matplotlib's handler gives its line the collection's dashes; drawn in
        # its own style)
        line._style_spec = {"color": np.array(c), "linewidth": lw, "linestyle": "--"}
        if err is not None:
            line._legend_error = err
        return line

    def set_color(self, c):
        self._colors = _line_colors(c)

    set_colors = set_edgecolor = set_color

    def get_linewidth(self):
        import numpy as np
        return np.array(self._lws)

    get_linewidths = get_linewidth

    def set_linewidth(self, lw):
        # (None: the default, rcParams['lines.linewidth'], as Matplotlib's line collection resets it)
        if lw is None:
            from matplotlib import rcParams
            lw = rcParams.get("lines.linewidth", 1.5)
        self._lws = _widths(lw)

    set_linewidths = set_linewidth

    def set_label(self, s):
        self._label = "" if s is None else str(s)

    def get_label(self):
        return self._label

    def remove(self):
        if self.axes is not None and self in self.axes._art3d:
            self.axes._art3d.remove(self)
        self.axes = None

    def _key(self):
        ax = self.axes
        if ax is None or not any(self._lines):
            return math.nan
        M = ax._projection()
        return min(_proj.project(M, *p)[2] for line in self._lines for p in line)

    def _svg(self, ax, P):
        from _graphics import _fmt, DASHES
        M = ax._projection()
        b = [sorted(ax._lim[a]) for a in "xyz"] if self._clip else None
        groups = []
        for k, line in enumerate(self._lines):
            if not self._colors:
                break
            style = (self._colors[k % len(self._colors)], _width(self._lws, k), _cycled(self._ls, k))
            parts, pen = [], False
            for p in line:
                inside = b is None or all(b[j][0] <= p[j] <= b[j][1] for j in range(3))
                q = _proj.project(M, *p)
                m = P.map(q[0], q[1], clamp=False) if inside and all(math.isfinite(v) for v in q) else None
                if m is None:
                    pen = False
                    continue
                parts.append(("L" if pen else "M") + _fmt(m[0]) + " " + _fmt(m[1]))
                pen = True
            if parts:
                if groups and groups[-1][0] == style:
                    groups[-1][1].append("".join(parts))
                else:
                    groups.append([style, ["".join(parts)]])
        out = []
        for (c, lw, ls), ds in groups:
            color, a = _css(c)
            dash = DASHES.get(ls) if isinstance(ls, str) else None
            out.append('<path d="%s" fill="none" stroke="%s" stroke-width="%s" stroke-linejoin="round" '
                       'stroke-linecap="round"%s%s/>' % ("".join(ds), color, _fmt(_lw_px(lw)),
                                                         ' stroke-opacity="%s"' % _fmt(a) if a < 1 else "",
                                                         ' stroke-dasharray="%s"' % dash if dash else ""))
        return "".join(out)

    def _describe(self):
        what = "wireframe of %d lines" % len(self._lines)
        return what + (' "%s"' % self._label if self._label and not self._label.startswith("_") else "")


try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
