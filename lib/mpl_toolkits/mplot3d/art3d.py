"""mpl_toolkits.mplot3d.art3d: the collections a 3-D Axes draws, as Matplotlib 3.11.1's: Poly3DCollection (a
surface's patches, plot_surface's) and Line3DCollection (a wireframe's lines, plot_wireframe's).  Their colors as
Matplotlib keeps them: shaded by the light (shade=True), or mapped through a colormap (cmap=, a ScalarMappable, so
fig.colorbar(surf) shows it); get_facecolor() in the order they are drawn, far to near.

Ported from Matplotlib 3.11.1 (matplotlib License, PSF-based; Copyright (c) 2012- Matplotlib Development Team): NOTICE.md."""

import math

from matplotlib.cm import ScalarMappable
from mpl_toolkits.mplot3d import _proj

_ZSORT = {"average": lambda zs: sum(zs) / len(zs), "min": min, "max": max}


def _rgba(c, alpha=None):
    from matplotlib.colors import to_rgba
    return tuple(float(v) for v in to_rgba(c, alpha))


def _rgba_rows(c):
    """matplotlib's to_rgba_array: one color or a sequence of them, as RGBA tuples"""
    from matplotlib.pyplot import _rgba_list
    return [tuple(float(v) for v in r) for r in _rgba_list(c)]


def _css(c):
    """an RGBA tuple as a CSS color and its opacity"""
    r, g, b, a = c
    return "#%02x%02x%02x" % tuple(int(round(min(1.0, max(0.0, v)) * 255)) for v in (r, g, b)), a


def _array(rows):
    import numpy as np
    return np.array([list(r) for r in rows], dtype=float).reshape(len(rows), 4)


def _lw_px(v):
    from matplotlib.pyplot import PT
    return float(v) * PT


class Poly3DCollection(ScalarMappable):
    """Polygons in 3-D (each a list of (x, y, z)), drawn far to near by their depth in the view (zsort: the
    average, the min or the max of their vertices'), as Matplotlib's."""

    def __init__(self, verts, *, zsort="average", shade=False, lightsource=None, facecolors=None, facecolor=None,
                 edgecolors=None, edgecolor=None, linewidths=None, linewidth=None, lw=None, alpha=None, cmap=None,
                 norm=None, label=None, axlim_clip=False, **kw):
        ScalarMappable.__init__(self, norm, cmap)
        self._mapped = cmap is not None or norm is not None
        self._faces = [[tuple(float(c) for c in p) for p in face] for face in verts]
        fc = facecolors if facecolors is not None else facecolor
        ec = edgecolors if edgecolors is not None else edgecolor
        if shade:
            if fc is None and ec is None:
                raise ValueError("You must provide facecolors, edgecolors, or both for shade to work.")
            norms = _proj.normals(self._faces)
            d = lightsource.direction if lightsource is not None else _proj.light_direction()
            if fc is not None:
                fc = _proj.shade(_rgba_rows(fc), norms, [float(v) for v in d])
            if ec is not None:
                ec = _proj.shade(_rgba_rows(ec), norms, [float(v) for v in d])
        # (a collection's default face color is the patch color, its edge the face's own: matplotlib's 'face')
        self._fc = _rgba_rows(fc) if fc is not None else [_rgba("C0")]
        self._ec = "face" if ec is None or (isinstance(ec, str) and ec == "face") else _rgba_rows(ec)
        lws = [v for v in (linewidths, linewidth, lw) if v is not None]
        self._lw = float(lws[0] if not hasattr(lws[0], "__len__") else lws[0][0]) if lws else 1.0
        self._alpha = None
        if alpha is not None:
            self.set_alpha(alpha)
        self._zsort = _ZSORT[zsort]
        self._label = "" if label is None else str(label)
        self.axes = None

    # (the colors)
    def _face_colors(self):
        if self._mapped and self._A is not None:
            import numpy as np
            return [tuple(r) for r in np.asarray(self.to_rgba(self._A, self._alpha)).tolist()]
        return self._fc

    def _edge_colors(self):
        return self._face_colors() if self._ec == "face" else self._ec

    def _order(self):
        """the faces' indices far to near in the view the Axes has now, and the depth of the nearest"""
        ax = self.axes
        if ax is None or not self._faces:
            return list(range(len(self._faces))), math.nan
        M = ax._projection()
        z = [[_proj.project(M, *p)[2] for p in face] for face in self._faces]
        depth = [self._zsort(zs) for zs in z]
        # (numpy's argsort, reversed: the farthest first)
        order = sorted(range(len(depth)), key=lambda i: depth[i])[::-1]
        return order, min(v for zs in z for v in zs)

    @staticmethod
    def _each(colors, order):
        if not colors:
            return []
        if len(colors) == 1:
            return [colors[0]] * len(order)
        return [colors[i] for i in order]

    def get_facecolor(self):
        order, _ = self._order()
        return _array(self._each(self._face_colors(), order))

    get_facecolors = get_facecolor

    def get_edgecolor(self):
        order, _ = self._order()
        return _array(self._each(self._edge_colors(), order))

    get_edgecolors = get_edgecolor

    def set_facecolor(self, c):
        self._fc = _rgba_rows(c)
        self._mapped = False
        if self._alpha is not None:
            self._fc = [(r, g, b, self._alpha) for r, g, b, _ in self._fc]

    set_facecolors = set_facecolor

    def set_edgecolor(self, c):
        self._ec = "face" if isinstance(c, str) and c == "face" else _rgba_rows(c)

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
        self._lw = float(lw if not hasattr(lw, "__len__") else lw[0])

    set_linewidths = set_linewidth

    def get_linewidth(self):
        import numpy as np
        return np.array([self._lw])

    def set_label(self, s):
        self._label = "" if s is None else str(s)

    def get_label(self):
        return self._label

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
        fcs, ecs = self._each(self._face_colors(), order), self._each(self._edge_colors(), order)
        lw = _lw_px(self._lw)
        out, run = [], None
        for k, i in enumerate(order):
            pts = []
            for p in self._faces[i]:
                q = _proj.project(M, *p)
                m = P.map(q[0], q[1], clamp=False)
                if m is None:
                    pts = None
                    break
                pts.append(m)
            if not pts or len(pts) < 3:
                continue
            d = "M" + "L".join(_fmt(x) + " " + _fmt(y) for x, y in pts) + "Z"
            style = (_css(fcs[k]), _css(ecs[k]) if lw > 0 else None)
            # (neighbors drawn one after another in the same colors: one path, the order kept)
            if run is not None and run[0] == style:
                run[1].append(d)
            else:
                run = [style, [d]]
                out.append(run)
        parts = []
        for (fill, edge), ds in out:
            attrs = 'fill="%s"' % fill[0] + (' fill-opacity="%s"' % _fmt(fill[1]) if fill[1] < 1 else "")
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
    """Lines in 3-D (each a list of (x, y, z)), in one color unless given several, as Matplotlib's."""

    def __init__(self, lines, *, colors=None, color=None, linewidths=None, linewidth=None, lw=None, linestyles=None,
                 linestyle=None, ls=None, alpha=None, label=None, axlim_clip=False, **kw):
        self._lines = [[tuple(float(c) for c in p) for p in line] for line in lines]
        c = colors if colors is not None else color
        # (a line collection's default color: rcParams['lines.color'], 'C0')
        if c is None:
            from matplotlib import rcParams
            c = rcParams.get("lines.color", "C0")
        self._colors = _rgba_rows(c)
        lws = [v for v in (linewidths, linewidth, lw) if v is not None]
        if lws:
            self._lw = float(lws[0] if not hasattr(lws[0], "__len__") else lws[0][0])
        else:
            from matplotlib import rcParams
            self._lw = float(rcParams.get("lines.linewidth", 1.5))
        styles = [v for v in (linestyles, linestyle, ls) if v is not None]
        self._ls = styles[0] if styles else "-"
        self._alpha = None
        if alpha is not None:
            self.set_alpha(alpha)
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

    def set_color(self, c):
        self._colors = _rgba_rows(c)

    set_colors = set_edgecolor = set_color

    def get_linewidth(self):
        import numpy as np
        return np.array([self._lw])

    def set_linewidth(self, lw):
        self._lw = float(lw if not hasattr(lw, "__len__") else lw[0])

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
        groups = []
        for k, line in enumerate(self._lines):
            c = self._colors[k % len(self._colors)]
            parts, pen = [], False
            for p in line:
                q = _proj.project(M, *p)
                m = P.map(q[0], q[1], clamp=False) if all(math.isfinite(v) for v in q) else None
                if m is None:
                    pen = False
                    continue
                parts.append(("L" if pen else "M") + _fmt(m[0]) + " " + _fmt(m[1]))
                pen = True
            if parts:
                if groups and groups[-1][0] == c:
                    groups[-1][1].append("".join(parts))
                else:
                    groups.append([c, ["".join(parts)]])
        dash = DASHES.get(self._ls)
        out = []
        for c, ds in groups:
            color, a = _css(c)
            out.append('<path d="%s" fill="none" stroke="%s" stroke-width="%s" stroke-linejoin="round" '
                       'stroke-linecap="round"%s%s/>' % ("".join(ds), color, _fmt(_lw_px(self._lw)),
                                                         ' stroke-opacity="%s"' % _fmt(a) if a < 1 else "",
                                                         ' stroke-dasharray="%s"' % dash if dash else ""))
        return "".join(out)

    def _describe(self):
        what = "wireframe of %d lines" % len(self._lines)
        return what + (' "%s"' % self._label if self._label and not self._label.startswith("_") else "")
