"""Sage's plots of functions of two variables, in 2D:

    contour_plot(x^2 - y^2, (x, -2, 2), (y, -2, 2))
    density_plot(sin(x*y), (x, -3, 3), (y, -3, 3), cmap='viridis')
    implicit_plot(x^2 + y^2 == 1, (x, -2, 2), (y, -2, 2))
    region_plot(x^2 + y^2 < 1, (x, -2, 2), (y, -2, 2))
    plot_vector_field((-y, x), (x, -2, 2), (y, -2, 2))
    plot_slope_field(x - y, (x, -3, 3), (y, -3, 3))

Contours come from linear interpolation on triangles (each grid cell
split in two), so filled bands and their boundary lines agree exactly.
"""

import math

from collections.abc import Mapping as _Mapping
from _graphics import Line, Patches, Segments, colormap, mpl_ticks, nice_ticks, to_color
from sage_plot import Graphics, _split, GRAPHICS_OPTIONS as _GRAPHICS_OPTIONS

__all__ = ["complex_plot", "contour_plot", "density_plot", "implicit_plot", "region_plot", "plot_vector_field",
           "plot_slope_field", "colormaps", "matrix_plot"]


def _fn(f, names):
    from sage_plot3d import _fn as fn3
    return fn3(f, names)


def _rng(r, default):
    from sage_plot3d import _rng as r3
    return r3(r, default)


def _ev(F, x, y):
    try:
        v = F(x, y)
    except (ValueError, ZeroDivisionError, OverflowError, ArithmeticError, TypeError):
        return None
    if isinstance(v, complex):
        if abs(v.imag) > 1e-12:
            return None
        v = v.real
    try:
        v = float(v)
    except (TypeError, ValueError, OverflowError):
        return None
    return None if v != v or v in (math.inf, -math.inf) else v


def _sample(F, xa, xb, ya, yb, n, m=None):
    m = n if m is None else m
    xs = [xa + (xb - xa) * i / n for i in range(n + 1)]
    ys = [ya + (yb - ya) * j / m for j in range(m + 1)]
    vals = [[_ev(F, x, y) for x in xs] for y in ys]   # vals[j][i] = F(xs[i], ys[j])
    return xs, ys, vals


def _pp(p, default):
    n = p.pop("plot_points", default)
    if isinstance(n, (list, tuple)):
        n = n[0]
    return max(2, int(n))


def _tris(xs, ys, vals):
    """The two triangles of each grid cell, as ((x, y, v), ...) triples;
    cells with an undefined corner are skipped."""
    n = len(xs) - 1
    for j in range(len(ys) - 1):
        for i in range(n):
            a = (xs[i], ys[j], vals[j][i])
            b = (xs[i + 1], ys[j], vals[j][i + 1])
            c = (xs[i + 1], ys[j + 1], vals[j + 1][i + 1])
            d = (xs[i], ys[j + 1], vals[j + 1][i])
            if a[2] is None or b[2] is None or c[2] is None or d[2] is None:
                continue
            yield i, j, (a, b, c), (a, c, d)


def _clip(poly, lo, hi):
    """The part of a polygon with lo <= v <= hi (v interpolated linearly)."""
    def cut(pts, keep, level):
        out = []
        for k in range(len(pts)):
            p, q = pts[k - 1], pts[k]
            ip, iq = keep(p[2]), keep(q[2])
            if iq:
                if not ip:
                    out.append(_mix(p, q, level))
                out.append(q)
            elif ip:
                out.append(_mix(p, q, level))
        return out
    pts = list(poly)
    if lo is not None:
        pts = cut(pts, lambda v: v >= lo, lo)
    if hi is not None and pts:
        pts = cut(pts, lambda v: v <= hi, hi)
    return pts


def _mix(p, q, level):
    t = (level - p[2]) / (q[2] - p[2]) if q[2] != p[2] else 0.5
    return (p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, level)


def _bands(xs, ys, vals, levels, colors):
    """Filled regions between consecutive levels: cells wholly inside one
    band merge into rectangles along each row; the rest are clipped."""
    edges = [-math.inf] + list(levels) + [math.inf]

    def band(v):
        k = 0
        while k + 1 < len(edges) - 1 and v >= edges[k + 1]:
            k += 1
        return k
    polys, cols = [], []
    n = len(xs) - 1
    for j in range(len(ys) - 1):
        run = None  # (band, i0)
        for i in range(n + 1):
            full = None
            if i < n:
                cs = (vals[j][i], vals[j][i + 1], vals[j + 1][i + 1], vals[j + 1][i])
                if None not in cs:
                    bs = {band(v) for v in cs}
                    if len(bs) == 1:
                        full = bs.pop()
            if run is not None and full != run[0]:
                b, i0 = run
                if colors[b] is not None:
                    polys.append([(xs[i0], ys[j]), (xs[i], ys[j]), (xs[i], ys[j + 1]), (xs[i0], ys[j + 1])])
                    cols.append(colors[b])
                run = None
            if full is not None and run is None:
                run = (full, i)
            if i < n and full is None:
                cs = (vals[j][i], vals[j][i + 1], vals[j + 1][i + 1], vals[j + 1][i])
                if None in cs:
                    continue
                a = (xs[i], ys[j], cs[0])
                b_ = (xs[i + 1], ys[j], cs[1])
                c = (xs[i + 1], ys[j + 1], cs[2])
                d = (xs[i], ys[j + 1], cs[3])
                for tri in ((a, b_, c), (a, c, d)):
                    lo_b, hi_b = band(min(t[2] for t in tri)), band(max(t[2] for t in tri))
                    for k in range(lo_b, hi_b + 1):
                        if colors[k] is None:
                            continue
                        piece = _clip(tri, edges[k] if k > 0 else None, edges[k + 1] if k + 1 < len(edges) - 1 else None)
                        if len(piece) >= 3:
                            polys.append([(q[0], q[1]) for q in piece])
                            cols.append(colors[k])
    return polys, cols


def _cmix(p, q, level):
    # the crossing point computed the same way from either side
    if (p[0], p[1]) > (q[0], q[1]):
        p, q = q, p
    return _mix(p, q, level)


def _rings(xs, ys, vals, t):
    """The boundary of {v >= t} as closed rings (for an even-odd fill):
    the edges of the clipped triangles that no two pieces share."""
    n, m = len(xs) - 1, len(ys) - 1
    count = {}

    def edge(a, b):
        key = (a, b) if a < b else (b, a)
        count[key] = count.get(key, 0) + 1

    def full(i, j):
        if i < 0 or j < 0 or i >= n or j >= m:
            return False
        return vals[j][i] >= t and vals[j][i + 1] >= t and vals[j + 1][i] >= t and vals[j + 1][i + 1] >= t

    for j in range(m):
        for i in range(n):
            c = (vals[j][i], vals[j][i + 1], vals[j + 1][i + 1], vals[j + 1][i])
            k = sum(1 for v in c if v >= t)
            if k == 0:
                continue
            P = [(xs[i], ys[j]), (xs[i + 1], ys[j]), (xs[i + 1], ys[j + 1]), (xs[i], ys[j + 1])]
            if k == 4:
                # a whole cell: only the sides that face a cell that is not whole
                if not full(i, j - 1):
                    edge(P[0], P[1])
                if not full(i + 1, j):
                    edge(P[1], P[2])
                if not full(i, j + 1):
                    edge(P[2], P[3])
                if not full(i - 1, j):
                    edge(P[3], P[0])
                continue
            a, b, cc, d = ((P[q][0], P[q][1], c[q]) for q in range(4))
            for tri in ((a, b, cc), (a, cc, d)):
                pts, L = [], len(tri)
                for q in range(L):
                    u, v = tri[q - 1], tri[q]
                    iu, iv = u[2] >= t, v[2] >= t
                    if iv:
                        if not iu:
                            pts.append(_cmix(u, v, t)[:2])
                        pts.append(v[:2])
                    elif iu:
                        pts.append(_cmix(u, v, t)[:2])
                if len(pts) >= 3:
                    for q in range(len(pts)):
                        if pts[q - 1] != pts[q]:
                            edge(pts[q - 1], pts[q])
    # whole-cell sides were added once, partial pieces' shared sides twice
    adj = {}
    for (a, b), k in count.items():
        if k % 2:
            adj.setdefault(a, []).append(b)
            adj.setdefault(b, []).append(a)
    rings = []
    while adj:
        start = next(iter(adj))
        ring, prev, cur = [start], None, start
        while True:
            nbrs = adj.get(cur)
            if not nbrs:
                break
            nxt = nbrs.pop()
            other = adj.get(nxt)
            if other is not None and cur in other:
                other.remove(cur)
            if not nbrs:
                del adj[cur]
            if other is not None and not other:
                del adj[nxt]
            if nxt == start:
                break
            ring.append(nxt)
            prev, cur = cur, nxt
        if len(ring) >= 3:
            rings.append(ring)
    return rings


def _isolines(xs, ys, vals, level):
    """Polylines where v = level (None-separated, for a Line)."""
    segs = []
    for i, j, t1, t2 in _tris(xs, ys, vals):
        for tri in (t1, t2):
            pts = []
            for k in range(3):
                p, q = tri[k - 1], tri[k]
                if (p[2] <= level) != (q[2] <= level):
                    pts.append(_mix(p, q, level))
            if len(pts) == 2:
                segs.append(((pts[0][0], pts[0][1]), (pts[1][0], pts[1][1])))
    return _chain(segs)


def _chain(segs):
    """Join segments that share endpoints into polylines."""
    key = lambda p: (round(p[0], 9), round(p[1], 9))
    ends = {}
    for k, (a, b) in enumerate(segs):
        ends.setdefault(key(a), []).append(k)
        ends.setdefault(key(b), []).append(k)
    used = [False] * len(segs)
    xs, ys = [], []
    for k in range(len(segs)):
        if used[k]:
            continue
        used[k] = True
        line = [segs[k][0], segs[k][1]]
        for direction in (1, 0):
            while True:
                end = line[-1] if direction else line[0]
                nxt = None
                for m in ends.get(key(end), ()):
                    if not used[m]:
                        nxt = m
                        break
                if nxt is None:
                    break
                used[nxt] = True
                a, b = segs[nxt]
                other = b if key(a) == key(end) else a
                if direction:
                    line.append(other)
                else:
                    line.insert(0, other)
        for p in line:
            xs.append(p[0])
            ys.append(p[1])
        xs.append(None)
        ys.append(None)
    return xs, ys


def _frame_opts(gopts, box=None):
    gopts.setdefault("frame", True)
    gopts.setdefault("aspect_ratio", 1)
    gopts.setdefault("fit_aspect", True)
    if box is not None:
        xa, xb, ya, yb = box
        for k, v in zip(("xmin", "xmax", "ymin", "ymax"), box):
            gopts.setdefault(k, v)
        if "figsize" not in gopts and gopts.get("aspect_ratio") not in (None, "automatic"):
            # the plot area shaped like the data (plus room for tick labels)
            r = (xb - xa) / ((yb - ya) * float(gopts["aspect_ratio"])) if yb > ya else 1.0
            h = 4.6
            w = max(2.5, min(9.0, (h - 0.5) * r + 0.75))
            if w >= 9.0:
                h = (w - 0.75) / r + 0.5
            gopts["figsize"] = (w, h)
    return gopts


def _levels(lo, hi, contours):
    if contours is None:
        ticks, _ = nice_ticks(lo, hi, 8)
        return [t for t in ticks if lo < t < hi] or [(lo + hi) / 2]
    if isinstance(contours, (int,)) and not isinstance(contours, bool):
        from sage_plot import _admit_samples
        intervals = int(contours) + 1
        if intervals < 0:
            raise ValueError("math domain error")
        if intervals == 0:
            raise ZeroDivisionError("float division by zero")
        _admit_samples(intervals + 2)
        return mpl_ticks(lo, hi, intervals, contour=True)
    return sorted(float(c) for c in contours)


def _filled(xs, ys, vals, levels, colors, what, bbox, alpha=None):
    """Regions between levels: the rectangle in the lowest band's color, then
    each superlevel set {v >= level} on top (as rings, compactly), or cell by
    cell when some values are undefined."""
    if any(v is None for row in vals for v in row):
        polys, cols = _bands(xs, ys, vals, levels, colors)
        return Patches(polys, cols, what=what, bbox=bbox, alpha=alpha)
    xa, xb, ya, yb = xs[0], xs[-1], ys[0], ys[-1]
    layers = []
    if colors[0] is not None:
        layers.append(([[(xa, ya), (xb, ya), (xb, yb), (xa, yb)]], colors[0]))
    for k, t in enumerate(levels):
        if colors[k + 1] is None:
            continue
        rings = _rings(xs, ys, vals, t)
        if rings:
            layers.append((rings, colors[k + 1]))
    return Layers(layers, what=what, bbox=bbox, alpha=alpha)


class Layers(Patches):
    """Even-odd filled sets of rings, painted in order (one path each)."""

    def __init__(self, layers, **options):
        Patches.__init__(self, [], [], **options)
        self.layers = layers

    def svg(self, P):
        from _graphics import _fmt, _esc
        out = []
        for rings, c in self.layers:
            d = []
            for ring in rings:
                pts = [P.map(x, y) for x, y in ring]
                if any(q is None for q in pts):
                    continue
                d.append("M" + "L".join(_fmt(x) + " " + _fmt(y) for x, y in pts) + "Z")
            if d:
                out.append('<path d="%s" fill="%s" fill-rule="evenodd" stroke="%s" stroke-width="0.4" stroke-linejoin="round"/>' % (
                    "".join(d), _esc(c), _esc(c)))
        a = self.options.get("alpha")
        return "<g%s>%s</g>" % (' opacity="%s"' % _fmt(a) if a is not None else "", "".join(out))


class Colormaps(_Mapping):
    """Sage's colormaps: matplotlib's colormaps by name (colormaps['viridis'],
    colormaps.viridis)."""

    def __init__(self):
        self._made = {}

    def __getitem__(self, name):
        if name not in self._made:
            from _cmap_data import KNOWN
            if name not in KNOWN:
                raise KeyError("no colormap with name '%s'" % (name,))
            from matplotlib.colors import Colormap
            self._made[name] = Colormap(name)
        return self._made[name]

    def __getattr__(self, name):
        if name.startswith("_"):
            raise AttributeError(name)
        try:
            return self[name]
        except KeyError:
            raise AttributeError("'Colormaps' has no attribute or colormap %s" % name) from None

    def __contains__(self, name):
        from _cmap_data import KNOWN
        return name in KNOWN

    def __iter__(self):
        from _cmap_data import NAMES_ALL
        return iter(NAMES_ALL)

    def __len__(self):
        from _cmap_data import NAMES_ALL
        return len(NAMES_ALL)


colormaps = Colormaps()


class _Unknown(Patches):
    """A plot whose colormap's name matplotlib lacks: Sage's error when it is
    drawn (not when it is made)."""

    def __init__(self, cmap, bbox):
        super().__init__([], [], bbox=bbox)
        self.cmap = cmap

    def svg(self, P):
        raise RuntimeError('Color map %s not known (type "import matplotlib; list(matplotlib.colormaps.keys())"'
                           ' for valid names)' % self.cmap)


def _unknown(cmap, box, gopts):
    """None for a colormap's name matplotlib has (or a cmap not a name), or
    the plot that is Sage's error when drawn for a name it lacks"""
    if not isinstance(cmap, str):
        return None
    from _cmap_data import KNOWN
    if cmap not in KNOWN:
        return Graphics([_Unknown(cmap, box)], **_frame_opts(gopts, box))
    return None


def _grid_shape(plot_points, xa, xb, ya, yb):
    from sage_plot import _admit_samples
    if xa == xb or ya == yb:
        raise ValueError("plot start point and end point must be different")
    if isinstance(plot_points, (list, tuple)):
        if len(plot_points) != 2:
            raise ValueError("plot_points must be either an integer or a list of integers, one for each range")
        nx, ny = plot_points
    else:
        nx = ny = plot_points
    nx, ny = max(2, int(nx)), max(2, int(ny))
    _admit_samples(nx * ny)
    return nx, ny


class _ContourPlot(Patches):
    """The bands and all level curves belong to one sampled field."""

    def __init__(self, nx, ny, box, layers):
        super().__init__([], [], bbox=box)
        self._shape = (ny, nx)
        self._layers = layers

    def __repr__(self):
        return "ContourPlot defined by a %d x %d data grid" % self._shape

    def svg(self, P):
        cmap = self.options.get("cmap")
        if isinstance(cmap, (list, tuple)) and any(c is None for c in cmap):
            raise TypeError("'None' must be a Color, list, tuple, or string")
        if self.options.get("fill"):
            # A flat field uses the first entry as a color, even if the
            # original cmap was the name of a palette.
            from sage_plot import _plot_colors
            _plot_colors(cmap)
        return "".join(layer.svg(P) for layer in self._layers)

    def describe(self):
        return ", ".join(layer.describe() for layer in self._layers) or "empty contour plot"


def _numpy():
    # The native wheel can run without NumPy.
    try:
        import numpy
    except ModuleNotFoundError as e:
        if e.name != "numpy":
            raise
        return None
    return numpy


class _RGBGrid:
    """Packed doubles for complex_plot without NumPy. Expose rows, pixels
    (data[y, x]) and channels (data[y, x, c]) in the same order."""

    def __init__(self, ny, nx, rows):
        from array import array
        self.shape = (ny, nx, 3)
        self._data = memoryview(array("d", (t for row in rows for pixel in row for t in pixel)))

    def __len__(self):
        return self.shape[0]

    def __getitem__(self, key):
        ny, nx, _ = self.shape
        if not isinstance(key, tuple):
            y = range(ny)[key]
            return [self[y, x] for x in range(nx)]
        if len(key) == 3:
            y, x, c = key
            return self[y, x][c]
        y, x = key
        start = (range(ny)[y] * nx + range(nx)[x]) * 3
        return self._data[start:start + 3]

    def rgba(self):
        ny, nx, _ = self.shape
        raw = bytearray()
        for i in range(0, len(self._data), 3):
            raw.extend(int(t * 255 + 0.5) for t in self._data[i:i + 3])
            raw.append(255)
        return memoryview(raw).cast("B", (ny, nx, 4))


class _ComplexPlot(Patches):
    def __init__(self, data, box):
        super().__init__([], [], bbox=box)
        self.rgb_data = data

    def __repr__(self):
        return "ComplexPlot defined by a %d x %d data grid" % self.rgb_data.shape[:2]

    def describe(self):
        return "complex plot colored by phase and magnitude"

    def svg(self, P):
        from _graphics import Image, png_url
        if isinstance(self.rgb_data, _RGBGrid):
            rgba = self.rgb_data.rgba()
        else:
            import numpy as np
            ny, nx, _ = self.rgb_data.shape
            rgba = np.empty((ny, nx, 4), dtype=np.uint8)
            rgba[:, :, :3] = self.rgb_data * 255 + 0.5
            rgba[:, :, 3] = 255
        box = self.bbox()
        return Image(png_url(rgba), *box, first_row_y=box[2]).svg(P)


def complex_plot(f, x_range, y_range, contoured=False, tiled=False, cmap=None,
                 contour_type="logarithmic", contour_base=None, dark_rate=0.5, nphases=10, **options):
    """Color the complex plane by the argument and magnitude of f.
    Positive real values are red, zeros black, and poles white.

    EXAMPLES::

        sage: z = var('z')
        sage: complex_plot(z^2, (-2, 2), (-1, 1), plot_points=(40, 20))[0]
        ComplexPlot defined by a 20 x 40 data grid
    """
    from colorsys import hls_to_rgb
    from _sage_expr import Expression, _is_symbolic_function
    if contoured or tiled or cmap is not None:
        raise NotImplementedError("complex_plot supports the standard color wheel without contours or tiles")
    if len(x_range) != len(y_range):
        raise ValueError("Some variable ranges specify variables while others do not")
    xn, xa, xb = _rng(x_range, "x")
    yn, ya, yb = _rng(y_range, "y")
    if xn == yn:
        raise ValueError("range variables should be distinct, but there are duplicates")
    xa, xb = sorted((xa, xb))
    ya, yb = sorted((ya, yb))
    box = (xa, xb, ya, yb)
    gopts, p = _split(options)
    nx, ny = _grid_shape(p.pop("plot_points", 100), *box)
    if _is_symbolic_function(f):
        f = f._expr
    from _sage_rdf import CDF
    symbolic = isinstance(f, Expression)
    F = f._complex_callable() if symbolic else f
    rate = float(dark_rate)

    def rgb(x, y):
        if symbolic:
            try:
                w = complex(F(complex(x, y)))
            except (ArithmeticError, ValueError):
                return (1.0, 1.0, 1.0)
        else:
            # CDF represents poles by nonfinite values. Exceptions raised
            # by a user callback must reach its caller.
            w = complex(F(CDF(x, y)))
        if not math.isfinite(w.real) or not math.isfinite(w.imag):
            return (1.0, 1.0, 1.0)
        hue = math.atan2(w.imag, w.real) / (2 * math.pi)
        light = (2 / math.pi) * math.atan(math.log1p(abs(w) ** rate))
        return hls_to_rgb(hue, light, 1.0)

    # Row zero is the lower edge. Build one row at a time so only the
    # packed RGB data, not a Python tuple per pixel, remains on the heap.
    xs = [xa + (xb - xa) * i / (nx - 1) for i in range(nx)]

    def row(j):
        y = ya + (yb - ya) * j / (ny - 1)
        return [rgb(x, y) for x in xs]

    np = _numpy()
    if np is None:
        data = _RGBGrid(ny, nx, (row(j) for j in range(ny)))
    else:
        data = np.empty((ny, nx, 3), dtype=float)
        for j in range(ny):
            data[j] = row(j)
    gopts.setdefault("aspect_ratio", "automatic")
    return Graphics([_ComplexPlot(data, box)], **_frame_opts(gopts, box))


def contour_plot(f, xrange, yrange, plot_points=100, fill=True, contours=None, cmap=None,
                 linewidths=None, linestyles=None, labels=False, colorbar=False, **options):
    """Level curves of f(x, y), filled between levels by default (Sage's
    gray colormap; cmap='viridis', 'coolwarm', ...)."""
    gopts, p = _split(options)
    xn, xa, xb = _rng(xrange, "x")
    yn, ya, yb = _rng(yrange, "y")
    xa, xb = sorted((xa, xb))
    ya, yb = sorted((ya, yb))
    bad = _unknown(cmap, (xa, xb, ya, yb), gopts)
    if bad is not None:
        return bad
    F = _fn(f, [xn, yn])
    box = (xa, xb, ya, yb)
    nx, ny = _grid_shape(plot_points, *box)
    xs, ys, vals = _sample(F, *box, nx - 1, ny - 1)
    fin = [v for row in vals for v in row if v is not None]
    if not fin:
        return Graphics([_ContourPlot(nx, ny, box, [])], **_frame_opts(gopts, box))
    lo, hi = min(fin), max(fin)
    levels = _levels(lo, hi, contours)
    # A single level tangent to the sampled surface need not separate
    # any two vertices. Sage moves it a quarter grid step into the
    # surface and refines a scalar resolution, keeping explicit grids.
    if not fill and len(levels) == 1 and isinstance(contours, (tuple, list)):
        step = max(abs(xs[1] - xs[0]), abs(ys[1] - ys[0])) / 4
        level = levels[0]
        # If every sample is within that step, moving the level would
        # leave no crossings. Sage fills the original grid in one color.
        if level - step <= lo and hi <= level + step:
            color = cmap[0] if isinstance(cmap, (list, tuple)) else cmap or "gray"
            layer = _filled(xs, ys, vals, [], [to_color(color)], "filled contour", box)
            prim = _ContourPlot(nx, ny, box, [layer])
            prim.options.update(fill=True, contours=(contours[0] - 1, contours[0]), cmap=["white", color])
            return Graphics([prim], **_frame_opts(gopts, box))
        negate = hi <= level
        near, far = (-hi, -lo) if negate else (lo, hi)
        if level <= near < level + step < far:
            levels = [level + step]
            if not isinstance(plot_points, (list, tuple)):
                nx, ny = _grid_shape(4 * nx, *box)
                xs, ys, vals = _sample(F, *box, nx - 1, ny - 1)
        if negate:
            for row in vals:
                for i, v in enumerate(row):
                    if v is not None:
                        row[i] = -v
    prims = []
    what = "contour plot of %s with %d levels" % (f, len(levels)) if hasattr(f, "_names") else "contour plot with %d levels" % len(levels)
    nb = len(levels) + 1
    if fill:
        colors = [colormap(k / max(1, nb - 1), cmap or "gray") for k in range(nb)]
        prims.append(_filled(xs, ys, vals, levels, colors, what, (xa, xb, ya, yb)))
    for lev in levels:
        lx, ly = _isolines(xs, ys, vals, lev)
        if not lx or linewidths == 0:
            continue
        if fill:
            color, th = "#000000", 0.6
        else:
            t = (lev - levels[0]) / (levels[-1] - levels[0]) if levels[-1] > levels[0] else 0.0
            if cmap is None and contours is not None:
                # The default palette has one shade per requested level,
                # even when the locator returns more levels than requested.
                n = int(contours) if isinstance(contours, int) else len(levels)
                shade = min(int(t * n), n - 1) / max(1, n)
                color = p.get("color") or to_color((shade,) * 3)
            elif isinstance(cmap, (list, tuple)):
                color = cmap[min(int(t * len(cmap)), len(cmap) - 1)]
            else:
                color = p.get("color") or colormap(t, cmap or "gray")
            th = 1.2
        prims.append(Line(lx, ly, color=color, thickness=float(th if linewidths is None else linewidths), alpha=0.6 if fill else None,
                          linestyle=linestyles or "-"))
    return Graphics([_ContourPlot(nx, ny, box, prims)], **_frame_opts(gopts, box))


def density_plot(f, xrange, yrange, plot_points=25, cmap="gray", **options):
    """Colors f(x, y) on a grid (Sage's gray colormap by default)."""
    gopts, p = _split(options)
    xn, xa, xb = _rng(xrange, "x")
    yn, ya, yb = _rng(yrange, "y")
    bad = _unknown(cmap, (xa, xb, ya, yb), gopts)
    if bad is not None:
        return bad
    F = _fn(f, [xn, yn])
    n = max(2, int(plot_points if not isinstance(plot_points, (list, tuple)) else plot_points[0]))
    dx, dy = (xb - xa) / n, (yb - ya) / n
    cells = [[_ev(F, xa + (i + 0.5) * dx, ya + (j + 0.5) * dy) for i in range(n)] for j in range(n)]
    fin = [v for row in cells for v in row if v is not None]
    lo, hi = (min(fin), max(fin)) if fin else (0, 1)
    polys, cols = [], []
    for j in range(n):
        i = 0
        while i < n:
            v = cells[j][i]
            if v is None:
                i += 1
                continue
            c = colormap((v - lo) / (hi - lo) if hi > lo else 0.5, cmap)
            k = i + 1
            while k < n and cells[j][k] is not None and colormap((cells[j][k] - lo) / (hi - lo) if hi > lo else 0.5, cmap) == c:
                k += 1
            x0, x1, y0, y1 = xa + i * dx, xa + k * dx, ya + j * dy, ya + (j + 1) * dy
            polys.append([(x0, y0), (x1, y0), (x1, y1), (x0, y1)])
            cols.append(c)
            i = k
    what = "density plot of %s, from %s to %s" % (f if hasattr(f, "_names") else "f", "%.4g" % lo, "%.4g" % hi)
    return Graphics([Patches(polys, cols, what=what, bbox=(xa, xb, ya, yb))], **_frame_opts(gopts, (xa, xb, ya, yb)))


_DEFAULT_COLOR = object()


def implicit_plot(f, xrange, yrange, plot_points=150, contours=(0,), color=_DEFAULT_COLOR, linewidth=None, fill=False, **options):
    """The curve f(x, y) = 0 (or lhs == rhs): implicit_plot(x^2 + y^2 == 1, (x, -2, 2), (y, -2, 2))."""
    gopts, p = _split(options)
    if isinstance(f, (list, tuple)):
        raise TypeError("unable to convert %s to a symbolic expression" % (f,))
    if hasattr(f, "is_relational") and f.is_relational():
        f = f.lhs() - f.rhs()
    width = linewidth if linewidth is not None else p.pop("thickness", 1)
    style = p.pop("linestyle", "-")
    # An explicit None takes precedence over cmap and fails at draw time.
    cmap = p.get("cmap", ["blue"]) if color is _DEFAULT_COLOR else [color]
    if color is _DEFAULT_COLOR:
        color = "blue"
    if not fill:
        gopts.setdefault("axes", False)
        g = contour_plot(f, xrange, yrange, plot_points=plot_points, fill=False, contours=contours,
                         cmap=cmap, linewidths=float(width) * 1.5, linestyles=style, **gopts)
        g[0].options.setdefault("contours", contours)
        g[0].options.setdefault("cmap", cmap)
        g[0].options["linewidths"] = linewidth
        if p.get("legend_label"):
            g[0].options.update(legend_label=p["legend_label"], color=color or "blue")
        return g
    xn, xa, xb = _rng(xrange, "x")
    yn, ya, yb = _rng(yrange, "y")
    F = _fn(f, [xn, yn])
    return _region(lambda x, y: -F(x, y), (xa, xb, ya, yb), plot_points, gopts, "region f < 0",
                   p.get("fillcolor", color or "blue"), None, color or "blue", width, style, p.get("alpha", 1))


def _condition(c, names):
    """A function that is positive exactly where the relation c holds."""
    import operator as op
    if isinstance(c, (list, tuple)):
        parts = [_condition(t, names) for t in c]
        return lambda x, y: min(g(x, y) for g in parts)
    if hasattr(c, "is_relational") and c.is_relational():
        o = c.operator()
        L, R = _fn(c.lhs(), names), _fn(c.rhs(), names)
        if o in (op.lt, op.le):
            return lambda x, y: R(x, y) - L(x, y)
        if o in (op.gt, op.ge):
            return lambda x, y: L(x, y) - R(x, y)
        raise ValueError("region_plot needs inequalities (<, <=, >, >=)")
    if callable(c):
        g = c
        return lambda x, y: 1.0 if g(x, y) else -1.0
    raise ValueError("region_plot needs an inequality")


def region_plot(f, xrange, yrange, plot_points=100, incol="blue", outcol=None, bordercol=None,
                borderwidth=None, alpha=1, **options):
    """Where an inequality (or a list of them, all true) holds:
    region_plot([x^2 + y^2 < 1, y > 0], (x, -1.5, 1.5), (y, -1.5, 1.5))."""
    gopts, p = _split(options)
    xn, xa, xb = _rng(xrange, "x")
    yn, ya, yb = _rng(yrange, "y")
    G = _condition(f, [xn, yn])
    return _region(G, (xa, xb, ya, yb), plot_points, gopts, "region where %s" % (f,),
                   incol, outcol, bordercol, borderwidth, p.get("borderstyle"), alpha)


def _region(G, box, plot_points, gopts, what, incol, outcol, bordercol, borderwidth, borderstyle, alpha):
    # Fill and optional boundary are separate contour primitives on the same grid,
    # even when the boundary misses the window.
    nx, ny = _grid_shape(plot_points, *box)
    xs, ys, vals = _sample(G, *box, nx - 1, ny - 1)
    layer = _filled(xs, ys, vals, [0.0], [to_color(outcol) if outcol else None, to_color(incol, "blue")],
                    what, box, alpha if alpha != 1 else None)
    prims = [_ContourPlot(nx, ny, box, [layer])]
    if bordercol or borderwidth or borderstyle:
        lx, ly = _isolines(xs, ys, vals, 0.0)
        layers = [Line(lx, ly, color=to_color(bordercol, "black"), thickness=float(borderwidth or 1) * 1.5,
                       linestyle=borderstyle or "-")] if lx else []
        border = _ContourPlot(nx, ny, box, layers)
        border.options["cmap"] = [bordercol]
        prims.append(border)
    gopts.setdefault("frame", False)
    gopts.setdefault("axes", True)
    return Graphics(prims, **_frame_opts(gopts, box))


def plot_vector_field(f_g, xrange, yrange, plot_points=20, color="blue", **options):
    """Arrows of the field (f, g) on a grid: plot_vector_field((-y, x), (x, -2, 2), (y, -2, 2))."""
    gopts, p = _split(options)
    xn, xa, xb = _rng(xrange, "x")
    yn, ya, yb = _rng(yrange, "y")
    F, G = (_fn(c, [xn, yn]) for c in f_g)
    n = max(2, int(plot_points if not isinstance(plot_points, (list, tuple)) else plot_points[0]))
    pts = []
    for i in range(n):
        for j in range(n):
            x = xa + (xb - xa) * i / (n - 1)
            y = ya + (yb - ya) * j / (n - 1)
            u, v = _ev(F, x, y), _ev(G, x, y)
            if u is not None and v is not None:
                pts.append((x, y, u, v))
    big = max([math.hypot(u, v) for _, _, u, v in pts] + [0]) or 1.0
    cell = min((xb - xa), (yb - ya)) / (n - 1)
    s = 0.9 * cell / big
    segs = [((x - u * s / 2, y - v * s / 2), (x + u * s / 2, y + v * s / 2)) for x, y, u, v in pts]
    what = "vector field (%s, %s) at %d points" % (f_g[0], f_g[1], len(segs))
    for k, v in zip(("xmin", "xmax", "ymin", "ymax"), (xa, xb, ya, yb)):
        gopts.setdefault(k, v)
    return Graphics([Segments(segs, heads=True, color=to_color(color, "blue"), thickness=1.0, what=what,
                              bbox=(xa, xb, ya, yb))], **gopts)


def plot_slope_field(f, xrange, yrange, plot_points=20, color="blue", headlength=0, **options):
    """Segments of slope f(x, y), for y' = f(x, y): plot_slope_field(x - y, (x, -3, 3), (y, -3, 3))."""
    gopts, p = _split(options)
    xn, xa, xb = _rng(xrange, "x")
    yn, ya, yb = _rng(yrange, "y")
    F = _fn(f, [xn, yn])
    n = max(2, int(plot_points if not isinstance(plot_points, (list, tuple)) else plot_points[0]))
    cx, cy = (xb - xa) / (n - 1), (yb - ya) / (n - 1)
    segs = []
    for i in range(n):
        for j in range(n):
            x = xa + cx * i
            y = ya + cy * j
            m = _ev(F, x, y)
            if m is None:
                continue
            # a segment of slope m, as long as 70% of a cell on screen
            dx, dy = cx, m * cx
            L = math.hypot(dx / cx, dy / cy) or 1.0
            dx, dy = dx / L * 0.35, dy / L * 0.35
            segs.append(((x - dx, y - dy), (x + dx, y + dy)))
    what = "slope field of y' = %s at %d points" % (f, len(segs))
    return Graphics([Segments(segs, heads=bool(headlength), color=to_color(color, "blue"), thickness=1.2, what=what,
                              bbox=(xa, xb, ya, yb))], **gopts)


# --- matrix_plot

# (MatrixPlot's options as Sage lists them, each with its description)
_MATRIX_PLOT_OPTIONS = {
    "cmap": "the name of a predefined colormap,\n                        a list of colors, or an instance of a\n                        matplotlib Colormap. Type: import matplotlib.cm; matplotlib.cm.datad.keys()\n                        for available colormap names.",
    "colorbar": "Include a colorbar indicating the levels (dense matrices only)",
    "colorbar_options": "a dictionary of options for colorbars",
    "flip_y": "If False, draw the matrix with the first row on the bottom of the graph",
    "marker": "The marker for sparse plots",
    "markersize": "The marker size for sparse plots",
    "norm": "The normalization function",
    "subdivision_options": "Options (boundaries and style) of the subdivisions",
    "subdivisions": "If True, draw subdivisions of the matrix",
    "vmax": "The maximum value",
    "vmin": "The minimum value",
    "zorder": "The layer level in which to draw",
}


class _MatrixOptions(dict):
    """MatrixPlot's options: Sage's, callable as its options() method is."""

    def __call__(self):
        return dict(self)


class MatrixPlot:
    """matrix_plot's primitive: the matrix's cells over the box [x0, x1] x [y0, y1],
    drawn as one picture (imshow's)."""

    def __init__(self, nrows, ncols, box, inner, options):
        self._nrows, self._ncols, self._box, self._inner = nrows, ncols, box, inner
        self.kind = inner.kind
        self.options = _MatrixOptions(options)

    def bbox(self):
        x0, x1, y0, y1 = self._box
        return (min(x0, x1), max(x0, x1), min(y0, y1), max(y0, y1))

    def legend(self):
        return None

    def svg(self, P):
        return self._inner.svg(P)

    def describe(self):
        return "matrix plot of a %d by %d matrix" % (self._nrows, self._ncols)

    def __repr__(self):
        return "MatrixPlot defined by a %d x %d data grid" % (self._nrows, self._ncols)


def _matrix_space(count, size):
    import _capacity
    limit = _capacity.heap_figure() // 4
    need = int(count) * size
    if need > limit:
        import _memguard
        raise _memguard.memory_guard("matrix plot", need, limit, "one list")


def _matrix_rows(mat):
    shape_error = "mat must be a Matrix or a two dimensional array"
    conversion_error = "cannot convert entries to floating point numbers"
    matrix = hasattr(mat, "nrows") and hasattr(mat, "ncols")
    if matrix:
        m, n = int(mat.nrows()), int(mat.ncols())
        if getattr(mat, "is_sparse", lambda: False)():
            entries = mat.dict()
            _matrix_space(len(entries), 192)
            return m, n, None, [(i, j) for (i, j), v in entries.items() if float(v)]
    elif hasattr(mat, "shape"):
        if len(mat.shape) != 2:
            raise TypeError(shape_error)
        m, n = map(int, mat.shape)
        if hasattr(mat, "tocoo"):
            _matrix_space(mat.nnz, 192)
            coo = mat.tocoo()
            return m, n, None, [(i, j) for i, j, v in zip(coo.row, coo.col, coo.data) if float(v)]
        if getattr(getattr(mat, "dtype", None), "kind", None) == "c":
            mat = mat.real
    else:
        if not isinstance(mat, (list, tuple)) or not mat or isinstance(mat[0], str):
            raise TypeError(shape_error)
        try:
            m, n = len(mat), len(mat[0])
        except TypeError:
            raise TypeError(shape_error) from None
    _matrix_space(m * (n + 1), 96)
    rows = []
    for i in range(m):
        if matrix:
            rows.append([float(mat[i, j]) for j in range(n)])
        else:
            try:
                row = mat[i]
                if len(row) != n:
                    raise ValueError(conversion_error)
                rows.append([float(v) for v in row])
            except (ValueError, TypeError, OverflowError):
                raise ValueError(conversion_error) from None
    return m, n, rows, None


def _int_ticks(lo, hi):
    """Integer tick positions over [lo, hi], about six of them (Sage's ticks_integer)."""
    if not hi > lo:
        return [float(round(lo))]
    _, step = nice_ticks(lo, hi)
    step = max(1, int(math.ceil(step)))
    return [float(k * step) for k in range(int(math.ceil(lo / step)), int(math.floor(hi / step)) + 1)]


class _Pixels:
    def __init__(self, m, n, data):
        self.shape = (m, n, 4)
        self.data = data

    def tobytes(self):
        return bytes(self.data)


def _matrix_rgba(rows, cmap, lo, hi):
    from _graphics import cmap_table
    if hi < lo:
        raise ValueError("minvalue must be less than or equal to maxvalue")
    m, n = len(rows), len(rows[0])
    _matrix_space(m * n, 16)
    if isinstance(cmap, (list, tuple)):
        from matplotlib.colors import ListedColormap
        _matrix_space(len(cmap), 160)
        cmap = ListedColormap(cmap)
    if isinstance(cmap, str):
        table = cmap_table(cmap)
    else:
        table = cmap._exact()
        if table is None:
            table = cmap._table()
    if table is None or not len(table):
        raise ValueError("matrix_plot needs a nonempty colormap")
    _matrix_space(len(table), 64)
    palette = [bytes(int(float(channel) * 255) for channel in color)
               + (b"\xff" if len(color) == 3 else b"") for color in table]
    data = bytearray()
    for row in rows:
        for v in row:
            if not math.isfinite(v):
                data.extend(b"\0\0\0\0")
            elif v <= lo or hi == lo:
                data.extend(palette[0])
            elif v >= hi:
                data.extend(palette[-1])
            else:
                span = hi - lo
                if math.isfinite(span):
                    t = (v - lo) / span
                else:
                    t = (v * 0.5 - lo * 0.5) / (hi * 0.5 - lo * 0.5)
                data.extend(palette[min(len(palette) - 1, int(t * len(palette)))])
    return _Pixels(m, n, data)


class _MatrixPrimitive(MatrixPlot):
    def get_minmax_data(self):
        return dict(zip(("xmin", "xmax", "ymin", "ymax"), self.bbox()))

    def svg(self, P):
        return super().svg(P) + "".join(line.svg(P) for line in self.dividers)


def _dividers(box, m, n, opts):
    from sage_plot import line2d
    x0, x1, y0, y1 = box
    bounds, styles = opts["boundaries"], opts["style"]
    if not isinstance(styles, (tuple, list)):
        styles = (styles, styles)
    _matrix_space(sum(map(len, bounds)), 1024)
    for i in bounds[0]:
        y = y0 + (y1 - y0) * float(i) / m
        yield line2d([(x0, y), (x1, y)], **(styles[0] or {}))[0]
    for j in bounds[1]:
        x = x0 + (x1 - x0) * float(j) / n
        yield line2d([(x, y0), (x, y1)], **(styles[1] or {}))[0]


def _matrix_scale(rows, options):
    norm = options["norm"]
    if norm == "value":
        return rows, 0.0, 1.0
    lo = min((x for row in rows for x in row if math.isfinite(x)), default=0.0)
    hi = max((x for row in rows for x in row if math.isfinite(x)), default=1.0)
    if options["vmin"] is not None:
        lo = float(options["vmin"])
    if options["vmax"] is not None:
        hi = float(options["vmax"])
    if norm is None:
        return rows, lo, hi
    if not callable(norm):
        raise NotImplementedError("matrix_plot supports norm='value' or a Normalize object")
    if options["vmin"] is not None or options["vmax"] is not None:
        raise ValueError("give the bounds on the normalizer itself")
    np = _numpy()
    if np is None:
        raise NotImplementedError("a matrix normalizer requires NumPy")
    grid = np.asarray(rows, dtype=float)
    valid = np.isfinite(grid)
    if valid.any():
        grid[valid] = norm(grid[valid])
    return grid, 0.0, 1.0


class _MatrixPicture(Graphics):
    def _matrix_panels(self, **options):
        from _graphics import Image, Panel, png_url
        if options.get("figsize") is None:
            options.pop("figsize", None)
        panel, size = self._panel(**options)
        if panel.options.get("yinvert"):
            panel.options.update(xaxis_side="top", xtick_labels_top=True)
            panel.options["margins_at_least"] = panel.margins(0, 0, *size)
        q = self[0]
        if not q._colorbar:
            return [(panel, (0, 0, 1, 1))], size
        cmap, lo, hi = q._colorbar
        opts = q.options["colorbar_options"]
        if not hi > lo:
            lo, hi = lo - 0.5, hi + 0.5
        if opts["orientation"] not in ("horizontal", "vertical"):
            raise ValueError("choose a horizontal or vertical colorbar")
        horizontal = opts["orientation"] == "horizontal"
        scale = [lo + (hi - lo) * i / 255 for i in range(256)]
        values = [scale] if horizontal else [[v] for v in reversed(scale)]
        url = png_url(_matrix_rgba(values, cmap, lo, hi))
        if horizontal:
            box = (lo, hi, 0, 1)
            layout = (0, 0, 1, 0.8), (0.05, 0.84, 0.9, 0.06)
            ticks = dict(yticks=[])
        else:
            box = (0, 1, lo, hi)
            layout = (0, 0, 0.82, 1), (0.85, 0.05, 0.04, 0.9)
            ticks = dict(xticks=[], yaxis_side="right")
        norm = q.options["norm"]
        if opts.get("format") or hasattr(norm, "inverse"):
            axis = "x" if horizontal else "y"
            marks = [v for v in nice_ticks(lo, hi)[0] if lo <= v <= hi]
            ticks[axis + "ticks"] = marks
            labels = norm.inverse(marks) if hasattr(norm, "inverse") else marks
            fmt = opts.get("format") or "%g"
            ticks[axis + "ticklabels"] = [fmt % v for v in labels]
        bar = Panel([Image(url, *box, what="colorbar")], xmin=box[0], xmax=box[1],
                    ymin=box[2], ymax=box[3], margins=0, frame=True, **ticks)
        return [(panel, layout[0]), (bar, layout[1])], size

    def _svg(self, **options):
        from _graphics import render_svg
        panels, size = self._matrix_panels(**options)
        return render_svg(panels, *size)


def matrix_plot(mat, xrange=None, yrange=None, **options):
    from _graphics import Image, Points, png_url
    m, n, rows, sparse = _matrix_rows(mat)
    g, p = _split(options)
    g.setdefault("axes", False)
    g.setdefault("frame", True)
    g.setdefault("aspect_ratio", 1)
    g["ticks_integer"] = p.pop("ticks_integer", True)
    g["flip_y"] = p.setdefault("flip_y", True)
    if g["flip_y"] or "title_pos" in p:
        g["title_pos"] = p.pop("title_pos", (0.5, 1.05))
    for key, value in dict(cmap="Greys", colorbar=False, marker=".", norm=None,
                           subdivisions=False, vmin=None, vmax=None).items():
        p.setdefault(key, value)
    cb = dict(orientation="vertical", format=None)
    sub = dict(boundaries=None, style=None)
    for name, values in (("colorbar", cb), ("subdivision", sub)):
        values.update(p.pop(name + "_options", {}))
        for key in list(values):
            option = name + "_" + key
            if option in p:
                values[key] = p.pop(option)
        p[name + "_options"] = values
    if p["subdivisions"] and sub["boundaries"] is None:
        sub["boundaries"] = mat.get_subdivisions()

    def extent(pair, count):
        if sparse is not None or pair is None:
            return -0.5, count - 0.5
        return float(min(pair)), float(max(pair))

    box = extent(xrange, n) + extent(yrange, m)
    bar = None
    if sparse is not None:
        inner = Points([j for i, j in sparse], [i for i, j in sparse],
                       marker=p["marker"], size=p.get("markersize", 3), color="black")
    else:
        scaled, lo, hi = _matrix_scale(rows, p)
        url = png_url(_matrix_rgba(scaled, p["cmap"], lo, hi)) if m and n else None
        inner = Image(url, *box, pixelated=True, first_row_y=box[2], first_col_x=box[0])
        if p["colorbar"]:
            bar = p["cmap"], lo, hi
    primitive = _MatrixPrimitive(m, n, box, inner, p)
    primitive.dividers = list(_dividers(box, m, n, sub)) if p["subdivisions"] else []
    primitive._colorbar = bar
    return _MatrixPicture([primitive], **g)
