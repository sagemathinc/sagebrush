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
from _graphics import _mathdefault_svg, _mpl_log_format, _mpl_nonsingular, _mpl_scalar_format, _raw_float, _rich, _strfmt_labels
from _graphics import Image, Line, Panel, Patches, Primitive, Segments, colormap, mpl_ticks, nice_ticks, to_color
from sage_plot import Graphics, _split, _SHOW_OPTIONS, GRAPHICS_OPTIONS as _GRAPHICS_OPTIONS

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
            try:
                import matplotlib
            except ModuleNotFoundError as e:
                if e.name != "matplotlib":
                    raise
                raise ModuleNotFoundError("colormaps[%r] is a matplotlib object and matplotlib is not installed; "
                                          "give a plot the name instead: cmap=%r" % (name, name), name="matplotlib") from None
            self._made[name] = matplotlib.colormaps[name]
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
    from _parents import _is_expression
    from _sage_expr import _is_symbolic_function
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
    symbolic = _is_expression(f)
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
    """(rows, columns, the entries row by row as floats, None), or for a
    sparse matrix (rows, columns, None, the places of its nonzero entries).
    An entry None, or one that a masked array hides, is NaN."""
    from array import array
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
        if not isinstance(mat, (list, tuple)) or not mat:
            raise TypeError(shape_error)
        try:
            m, n = len(mat), len(mat[0])
        except TypeError:
            raise TypeError(shape_error) from None
    _matrix_space(m * (n + 1), 96)
    data = array("d")
    if matrix:
        data.extend(_raw_float(mat[i, j]) for i in range(m) for j in range(n))
        return m, n, data, None
    if hasattr(mat, "tolist"):
        # (np.matrix too, whose rows are matrices again)
        mat = mat.tolist()
    for row in mat:
        try:
            if len(row) != n:
                raise ValueError
            for v in row:
                if isinstance(v, (list, tuple)):
                    raise TypeError(shape_error)
                if isinstance(v, complex):
                    if v.imag:
                        raise ValueError
                    v = v.real
                data.append(math.nan if v is None else _raw_float(v))
        except (ValueError, TypeError) as e:
            if e.args == (shape_error,):
                raise
            raise ValueError(conversion_error) from None
    return m, n, data, None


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


# rewritten from public sources: matplotlib 3.11's documentation of colormaps,
# norms, colorbars and tickers, and Sage 10.10's printed answers (the pixels
# of cells and colorbars, tick places and labels, error messages).

def _from_matplotlib(value, *names):
    """Whether value is an instance of one of these matplotlib.colors
    classes: matplotlib isn't loaded to find out, nor needed."""
    import sys
    colors = sys.modules.get("matplotlib.colors")
    return any(isinstance(value, getattr(colors, name, ())) for name in names) if colors else False


class _Palette:
    """A colormap as cells read it: the name of one, a list of Sage's
    colors, or a matplotlib Colormap object, asked only through its call and
    its N.  size is the number of its colors."""

    def __init__(self, cmap):
        self._object = None
        if cmap is None:
            cmap = "viridis"
        if isinstance(cmap, str):
            from _graphics import cmap_table
            table = cmap_table(cmap)
            if table is None:
                raise RuntimeError('Color map %s not known (type "import matplotlib; '
                                   'list(matplotlib.colormaps.keys())" for valid names)' % cmap)
        elif isinstance(cmap, (list, tuple)):
            from sage_plot3d import _color_text, _rgb
            _matrix_space(len(cmap), 160)
            table = []
            for c in cmap:
                if isinstance(c, (list, tuple)) and len(c) != 3:
                    raise ValueError("color list or tuple '%s' must have 3 entries, one for each RGB, HSV, HLS, or HSL channel"
                                     % _color_text(c))
                if c is None:
                    raise TypeError("'None' must be a Color, list, tuple, or string")
                table.append(_rgb(c))
        elif _from_matplotlib(cmap, "Colormap"):
            self._object, self.size = cmap, int(cmap.N)
            return
        else:
            raise TypeError("cmap must be the name of a colormap, a list of colors or a matplotlib Colormap, not a %s"
                            % type(cmap).__name__)
        _matrix_space(len(table), 64)
        self.size = len(table)
        self._table = [bytes(int(float(channel) * 255) for channel in color) + b"\xff" for color in table]

    def paint(self, places):
        """RGBA bytes for each place: a float is a position in [0, 1], an
        integer the number of a color, None no value."""
        if self._object is not None:
            return self._ask(places)
        table, n = self._table, self.size
        out = bytearray()
        for t in places:
            if t is None or not n:
                out += b"\0\0\0\0"
                continue
            i = t if isinstance(t, int) else n if t >= 1 else int(t * n) if t > 0 else 0
            out += table[min(max(i, 0), n - 1)]
        return out

    def _ask(self, places):
        import numpy as np
        good = [t for t in places if t is not None]
        colors = np.asarray(self._object(np.array(good), bytes=True), dtype=np.uint8).tobytes() if good else b""
        if len(good) == len(places):
            return bytearray(colors)
        bad = np.asarray(self._object(math.nan, bytes=True), dtype=np.uint8).tobytes()
        out, at = bytearray(), 0
        for t in places:
            if t is None:
                out += bad
            else:
                out += colors[at:at + 4]
                at += 4
        return out


_INVALID = "Invalid vmin or vmax"


class _Scale:
    """How numbers become places in a colormap: linearly from lo to hi."""

    def __init__(self, values, lo, hi, bar):
        if values:
            lo = min(values) if lo is None else lo
            hi = max(values) if hi is None else hi
        if lo is None or hi is None:
            lo = hi = 0.0 if lo is None and hi is None else hi if lo is None else lo
        if lo != lo or hi != hi:
            raise ValueError("vmin and vmax must be numbers, not nan")
        self.lo, self.hi = lo, hi
        self.check(bar)
        if bar:
            # (a colorbar needs a range: about a single value it is widened, and
            # the cells are read on the widened one)
            if not (math.isfinite(lo) and math.isfinite(hi)):
                raise ValueError("Axis limits cannot be NaN or Inf")
            self.lo, self.hi = _mpl_nonsingular(self.lo, self.hi, 0.1)

    def check(self, bar):
        if self.lo > self.hi:
            raise ValueError("minvalue must be less than or equal to maxvalue")

    def places(self, values):
        lo, hi = self.lo, self.hi
        if lo == hi:
            return [0.0] * len(values)
        span = hi - lo
        if math.isfinite(span):
            return [(v - lo) / span for v in values]
        if math.isfinite(lo) and math.isfinite(hi):
            return [(v * 0.5 - lo * 0.5) / (hi * 0.5 - lo * 0.5) for v in values]
        return [0.0 if hi == math.inf else 1.0] * len(values)

    def along(self, values, spacing):
        """Where values stand on a colorbar, 0 to 1."""
        return self.places(values)

    def fields(self, palette, spacing):
        """A colorbar's fields [(start, end, place in the colormap)]."""
        n = palette.size
        return [(i / n, (i + 1) / n, i) for i in range(n)]

    def ends(self):
        """Places beyond the two ends of the colormap."""
        return [-1.0, 2.0]

    def ticks(self, palette, count):
        """The colorbar's ticks, those just outside it too, and its minor ones."""
        return mpl_ticks(self.lo, self.hi, count), []

    def labels(self, ticks):
        return _mpl_scalar_format(ticks, self.lo, self.hi)

    def small_labels(self, ticks):
        return [""] * len(ticks)


def _log_ticks(lo, hi, count):
    """The decades from lo to hi, every k-th so that at most about count
    stay, and between consecutive decades their multiples as minor ticks;
    with fewer than two of those, evenly spaced ones."""
    a, b = math.log10(lo), math.log10(hi)
    stride = max(0, math.floor(b + 1e-12) - math.ceil(a - 1e-12)) // count + 1
    first, last = math.floor(a + 1e-12), math.ceil(b - 1e-12)
    major = [10.0 ** k for k in range(first, last + 1, stride)]
    minor = []
    if stride == 1:
        minor = [m * 10.0 ** k for k in range(first, last + 1) for m in range(2, 10)]
        if sum(lo * (1 - 1e-12) <= v <= hi * (1 + 1e-12) for v in minor) < 2:
            minor = mpl_ticks(lo, hi, 9)
    return major, minor


class _LogScale(_Scale):
    """Places by the logarithm; a number that isn't above 0 has none."""

    def __init__(self, values, lo, hi, bar):
        values = [v for v in values if v > 0]
        self.empty = not values and None in (lo, hi)
        if self.empty and not bar:
            return
        if self.empty or lo is not None and not 0 < lo < math.inf or hi is not None and not 0 < hi < math.inf:
            raise ValueError(_INVALID)
        _Scale.__init__(self, values, lo, hi, bar)

    def check(self, bar):
        if self.lo > self.hi:
            raise ValueError("vmin must be less or equal to vmax")

    def places(self, values):
        if self.empty:
            return [None] * len(values)
        a, b = math.log10(self.lo), math.log10(self.hi)
        return [None if v <= 0 else 0.0 if a == b else (math.log10(v) - a) / (b - a) for v in values]

    def ticks(self, palette, count):
        return _log_ticks(self.lo, self.hi, count)

    def labels(self, ticks):
        return [_mathdefault_svg(s) for s in _mpl_log_format(ticks, self.lo, self.hi)], ""

    def small_labels(self, ticks):
        return self.labels(ticks)[0]


class _NormScale(_Scale):
    """The places a norm object gives, called as matplotlib calls it."""

    def __init__(self, norm, values, bar):
        self.norm = norm
        if values:
            self._first = self.places(values)  # (which sets limits the norm hasn't)
        if not bar:
            return
        for name in ("SymLogNorm", "AsinhNorm"):
            if _from_matplotlib(norm, name):
                raise NotImplementedError("matrix_plot does not support a colorbar for %s" % name)
        lo, hi = getattr(norm, "vmin", None), getattr(norm, "vmax", None)
        log = _from_matplotlib(norm, "LogNorm")
        lo, hi = 0.0 if lo is None else float(lo), 0.0 if hi is None else float(hi)
        if log and not (0 < lo < math.inf and 0 < hi < math.inf):
            raise ValueError(_INVALID)
        if not (math.isfinite(lo) and math.isfinite(hi)):
            raise ValueError("Axis limits cannot be NaN or Inf")
        if lo > hi:
            raise ValueError("minvalue must be less than or equal to maxvalue")
        self.lo, self.hi = _mpl_nonsingular(lo, hi, 0.1)
        if (self.lo, self.hi) != (lo, hi) or getattr(norm, "vmin", None) is None:
            # (on a copy: the norm belongs to the user)
            from copy import copy
            self.norm = copy(norm)
            self.norm.vmin, self.norm.vmax = self.lo, self.hi
        if log:
            self.ticks, self.labels, self.small_labels = (
                getattr(_LogScale, name).__get__(self, _NormScale) for name in ("ticks", "labels", "small_labels"))
        elif not type(norm).__module__.startswith("matplotlib"):
            self._check_rising()

    def along(self, values, spacing):
        """Where values stand on a colorbar.  A norm that clips gives one outside the scale the place of its end: a
        tick 10 of a bar from 12 to 48 isn't to be drawn at 12."""
        norm = self.norm
        if type(norm).__module__.startswith("matplotlib") and getattr(norm, "clip", False):
            from copy import copy
            norm = copy(norm)
            norm.clip = False
        slack = 0.0 if self.ticks.__func__ is _LogScale.ticks else (self.hi - self.lo) * 1e-10
        return [None if t is None else -1.0 if v < self.lo - slack and t >= 0 else 2.0 if v > self.hi + slack and t <= 1 else t
                for v, t in zip(values, self.places(values, norm))]

    def places(self, values, norm=None):
        np = _numpy()
        result = (norm or self.norm)(np.array(values, dtype=float))
        if getattr(result, "mask", None) is None:
            result = np.asarray(result)
        listed = result.ravel().tolist()
        if len(listed) != len(values):
            raise ValueError("the norm must give one number for each entry")
        return [None if t is None or t != t else t if isinstance(t, int) and not isinstance(t, bool) else float(t)
                for t in listed]

    def _check_rising(self):
        """Refuse a bar for a norm that falls or jumps: a place on it would
        stand for no value or for several."""
        grid = [self.lo + (self.hi - self.lo) * i / 256 for i in range(257)]
        at = self.places(grid)
        rises = None not in at and all(u <= v for u, v in zip(at, at[1:])) and abs(at[0]) < 1e-6 and abs(at[-1] - 1) < 1e-6
        if rises:
            jump, i = max((v - u, i) for i, (u, v) in enumerate(zip(at, at[1:])))
            (a, b), (u, v) = grid[i:i + 2], at[i:i + 2]
            while v - u > 1e-3 and a < (mid := a + (b - a) * 0.5) < b:
                w = self.places([mid])[0]
                if w is None or not u <= w <= v:
                    break
                a, b, u, v = (a, mid, u, w) if w - u >= v - w else (mid, b, w, v)
            rises = v - u <= 1e-3
        if not rises:
            raise NotImplementedError("a colorbar needs a norm that rises from 0 to 1 without a jump")


class _BandScale(_NormScale):
    """A BoundaryNorm: a colorbar has a field for each of its bands."""

    def __init__(self, norm, values, bar):
        self.norm = norm
        self.edges = [float(b) for b in norm.boundaries]
        self.lo, self.hi = self.edges[0], self.edges[-1]
        if bar and any(a >= b for a, b in zip(self.edges, self.edges[1:])):
            raise NotImplementedError("a colorbar needs a BoundaryNorm whose boundaries increase")

    def along(self, values, spacing):
        edges = self.edges
        if spacing == "proportional":
            return [(v - self.lo) / (self.hi - self.lo) for v in values]
        out = []
        for v in values:
            i = min(max(sum(1 for e in edges if e <= v) - 1, 0), len(edges) - 2)
            out.append((i + (v - edges[i]) / (edges[i + 1] - edges[i])) / (len(edges) - 1))
        return out

    def fields(self, palette, spacing):
        at = self.along(self.edges, spacing)
        middles = self.places([a + (b - a) * 0.5 for a, b in zip(self.edges, self.edges[1:])])
        return list(zip(at, at[1:], middles))

    def ends(self):
        return self.places([self.lo - 1, self.hi + 1])

    def ticks(self, palette, count):
        # (at most ten of the boundaries, among them the one nearest to 0)
        step = max(1, -(-len(self.edges) // 10))
        start = min(range(step), key=lambda i: min(map(abs, self.edges[i::step])))
        return self.edges[start::step], [e for i, e in enumerate(self.edges) if (i - start) % step]


class _PlainScale(_Scale):
    """No norm at all (norm='value', NoNorm): the entries are the places."""

    def __init__(self):
        pass

    def places(self, values):
        return list(values)

    def along(self, values, spacing):
        return [(v - self.lo) / (self.hi - self.lo) for v in values]

    def ticks(self, palette, count):
        return [float(i) for i in range(0, palette.size, 1 + palette.size // 10)], []

    def fields(self, palette, spacing):
        self.lo, self.hi = -0.5, palette.size - 0.5
        return _Scale.fields(self, palette, spacing)


_NORM_NAMES = "linear", "log", "symlog", "asinh", "logit", "function", "functionlog"


def _scale(options, data):
    """The _Scale for a matrix's options, whose finite entries are data."""
    norm, bar = options["norm"], bool(options["colorbar"])
    lo, hi = (None if options[k] is None else float(options[k]) for k in ("vmin", "vmax"))
    if norm is None or norm == "linear":
        return _Scale(data, lo, hi, bar)
    known = callable(norm) and hasattr(norm, "autoscale_None")
    if isinstance(norm, str):
        if norm == "log":
            return _LogScale(data, lo, hi, bar)
        if norm not in _NORM_NAMES and norm != "value":
            raise ValueError("Invalid norm str name; the following values are supported: " + ", ".join(_NORM_NAMES))
        if norm != "value":
            raise NotImplementedError("matrix_plot does not support norm=%r: give 'linear', 'log' or 'value', "
                                      "or a matplotlib norm object" % norm)
    elif not known:
        raise TypeError("'norm' must be an instance of matplotlib.colors.Normalize, str or None, not a %s"
                        % type(norm).__name__)
    if lo is not None or hi is not None:
        raise ValueError("Passing a Normalize instance simultaneously with vmin/vmax is not supported.  "
                         "Please pass vmin/vmax directly to the norm when creating it.")
    if norm == "value" or _from_matplotlib(norm, "NoNorm"):
        return _PlainScale()
    if _numpy() is None:
        raise NotImplementedError("a matrix normalizer requires NumPy")
    return (_BandScale if _from_matplotlib(norm, "BoundaryNorm") else _NormScale)(norm, data, bar)


def _painted(palette, scale, data):
    """RGBA bytes of the entries; one that isn't finite has the "bad" color."""
    finite = [v for v in data if math.isfinite(v)]
    places = scale.places(finite) if finite else []
    if len(finite) < len(data):
        at = iter(places)
        places = [next(at) if math.isfinite(v) else None for v in data]
    return palette.paint(places)


def _matrix_rgba(rows, cmap, lo, hi):
    m, n = len(rows), len(rows[0])
    _matrix_space(m * n, 16)
    data = [float(v) for row in rows for v in row]
    return _Pixels(m, n, _painted(_Palette(cmap), _Scale([], lo, hi, False), data))


class _Cells(Image):
    """The matrix's picture, its colors read from the options as they are
    when it is drawn: a norm object may have changed since."""

    def __init__(self, m, n, data, options, box):
        self._shape, self._data, self._read = (m, n), data, options
        Image.__init__(self, None, *box, pixelated=True, first_row_y=box[2], first_col_x=box[0])

    def scale(self):
        return _scale(self._read, [v for v in self._data if math.isfinite(v)])

    @property
    def href(self):
        from _graphics import png_url
        m, n = self._shape
        palette = _Palette(self._read["cmap"])
        _matrix_space(m * n, 16)
        scale = self.scale()
        return png_url(_Pixels(m, n, _painted(palette, scale, self._data))) if m and n else None

    @href.setter
    def href(self, value):
        pass

    def svg(self, P):
        return Image(self.href, self.x0, self.x1, self.y0, self.y1, **self.options).svg(P)


def _hex_and_alpha(rgba):
    return "#%02x%02x%02x" % tuple(rgba[:3]), ' fill-opacity="%.4g"' % (rgba[3] / 255) if rgba[3] < 255 else ""


class _Fields(Primitive):
    """A colorbar's colors, with the tips that stand for numbers beyond its
    ends."""
    kind = "colorbar"

    def __init__(self, bar):
        super().__init__(clip=False)
        self.bar = bar

    def bbox(self):
        return 0.0, 1.0, 0.0, 1.0

    def legend(self):
        return None

    def describe(self):
        return "colorbar from %.6g to %.6g" % (self.bar.scale.lo, self.bar.scale.hi)

    def svg(self, P):
        from _graphics import _fmt, png_url
        bar = self.bar
        colors = bar.palette.paint([place for _, _, place in bar.fields])
        n = len(bar.fields)
        even = all(abs(a - i / n) < 1e-9 for i, (a, _, _) in enumerate(bar.fields))
        runs = [(0.0, 1.0, colors)] if even else [(a, b, colors[4 * i:4 * i + 4]) for i, (a, b, _) in enumerate(bar.fields)]
        out = []
        for a, b, part in runs if n else []:
            count = len(part) // 4
            if bar.horizontal:
                picture = Image(png_url(_Pixels(1, count, part)), a, b, 0, 1, first_col_x=a, pixelated=True)
            else:
                down = b"".join(part[4 * i:4 * i + 4] for i in reversed(range(count)))
                picture = Image(png_url(_Pixels(count, 1, down)), 0, 1, a, b, first_row_y=b, pixelated=True)
            out.append(picture.svg(P))
        tips = bar.palette.paint(bar.scale.ends()) if bar.extend != "neither" else b""
        for i, (end, base, tip) in enumerate((("min", 0.0, -0.05), ("max", 1.0, 1.05))):
            if bar.extend not in ("both", end):
                continue
            corners = [(base, 0.0), (tip, 0.5), (base, 1.0)]
            if bar.horizontal:
                xy = [(P.left + t * P.w, P.top + s * P.h) for t, s in corners]
            else:
                xy = [(P.left + s * P.w, P.top + (1 - t) * P.h) for t, s in corners]
            color, alpha = _hex_and_alpha(tips[4 * i:4 * i + 4])
            out.append('<path d="M%sZ" fill="%s"%s stroke="currentColor" stroke-width="0.8"/>' % (
                "L".join(_fmt(x) + " " + _fmt(y) for x, y in xy), color, alpha))
        out.append('<rect x="%s" y="%s" width="%s" height="%s" fill="none" stroke="currentColor" stroke-width="0.8"/>' % (
            _fmt(P.left), _fmt(P.top), _fmt(P.w), _fmt(P.h)))
        return "".join(out)


_BAR_OPTIONS = {"orientation", "format", "shrink", "ticks", "extend", "spacing", "label"}
# (what else matplotlib's Figure.colorbar documents)
_OTHER_BAR_OPTIONS = {"alpha", "anchor", "aspect", "ax", "boundaries", "cax", "cmap", "drawedges", "extendfrac", "extendrect",
                      "fraction", "location", "norm", "pad", "panchor", "ticklocation", "use_gridspec", "values"}


def _one_of(name, value, allowed):
    if value not in allowed:
        raise ValueError("%r is not a valid value for %s; supported values are %s"
                         % (value, name, ", ".join(map(repr, allowed))))
    return value


class _MatrixPanel(Panel):
    """A matrix picture's axes: the column numbers stand above it.  (The plain
    panel draws them there, but gives them no room.)"""

    def _numbers_room(self):
        return 1.73 * self._font("x", "tick")

    def _turned_margins(self, guess, base, top, bottom, w, h):
        o = self.options
        if self.ticks(guess[0], guess[1], guess[4], o.get("xticks"), o.get("xticklabels"), 5):
            self._top_room = self._numbers_room()
        return bottom, guess

    def _title_lift(self, P, xt):
        return self._numbers_room() - 0.3 * self._font("x", "tick") if xt else 0


class _Bar(Panel):
    """A colorbar: 0 to 1 along its length, each number where the scale puts
    it."""

    def __init__(self, cmap, scale, norm, options):
        for name in options:
            if name not in _BAR_OPTIONS:
                if name in _OTHER_BAR_OPTIONS:
                    raise NotImplementedError("colorbar_options=dict(%s=...) is not supported" % name)
                raise TypeError("Colorbar.__init__() got an unexpected keyword argument %r" % (name,))
        self.palette, self.scale = _Palette(cmap), scale
        self.horizontal = _one_of("orientation", options.get("orientation"), (None, "vertical", "horizontal")) == "horizontal"
        spacing = _one_of("spacing", options.get("spacing", "uniform"), ("uniform", "proportional"))
        extend = options.get("extend")
        if extend is None:
            extend = getattr(norm, "extend", None) or getattr(cmap, "colorbar_extend", None) or "neither"
        self.extend = _one_of("extend", extend, ("neither", "both", "min", "max"))
        self.shrink = float(options.get("shrink", 1))
        if not 0 < self.shrink < math.inf:
            raise ValueError("colorbar_options: shrink must be a positive number, not %s" % self.shrink)
        self._wanted = options.get("ticks")
        if self._wanted is not None:
            try:
                self._wanted = [float(v) for v in self._wanted]
            except TypeError:
                raise NotImplementedError("colorbar_options: ticks must be a list of numbers") from None
        self._format, self._spacing = options.get("format"), spacing
        self.fields = scale.fields(self.palette, spacing)
        _matrix_space(len(self.fields), 512)
        self._along = "x" if self.horizontal else "y"
        label = options.get("label") or None
        super().__init__([_Fields(self)], xmin=0.0, xmax=1.0, ymin=0.0, ymax=1.0, margins=0, frame=True, exact=True,
                         clip_exact=True, **({"xlabel": label} if self.horizontal else
                                             {"ylabel": label, "yaxis_side": "right"}))
        self.marks, self.small, self.offset = [], [], ""

    def prepare(self, length):
        """Choose the ticks for a bar of that many pixels."""
        size = self._font(self._along, "tick")
        count = max(2, min(9, int(length / (size * (3 if self.horizontal else 2)))))
        ticks, small = self.scale.ticks(self.palette, count) if self._wanted is None else (self._wanted, [])
        self.offset = ""
        if self._format is None:
            labels, self.offset = self.scale.labels(ticks)
        else:
            labels, self.offset = self._formatted(ticks)
        shown = lambda values, texts: [(min(max(t, 0.0), 1.0), s) for t, s in zip(self.scale.along(values, self._spacing), texts)
                                       if t is not None and -1e-9 <= t <= 1 + 1e-9] if values else []
        self.marks = shown(ticks, labels)
        self.small = shown(small, self.scale.small_labels(small))
        at = {round(t, 9) for t, _ in self.marks}
        self.small = [(t, s) for t, s in self.small if round(t, 9) not in at]

    def _formatted(self, ticks):
        fmt = self._format
        if isinstance(fmt, str):
            return [_rich(s) for s in _strfmt_labels(fmt, ticks)], ""
        if hasattr(fmt, "create_dummy_axis") and hasattr(fmt, "format_ticks"):
            # (a matplotlib.ticker.Formatter)
            if getattr(fmt, "axis", None) is None:
                fmt.create_dummy_axis()
            fmt.axis.set_view_interval(self.scale.lo, self.scale.hi)
            return [_rich(str(s)) for s in fmt.format_ticks(ticks)], _rich(str(fmt.get_offset()))
        if callable(fmt):
            return [_rich(str(fmt(v, i))) for i, v in enumerate(ticks)], ""
        raise TypeError("'formatter' must be an instance of matplotlib.ticker.Formatter, not a %s" % type(fmt).__name__)

    def room(self):
        """How many pixels the bar takes across its length."""
        size = self._font(self._along, "tick")
        label = self._font(self._along, "label") + 10 if self.options.get(self._along + "label") else 0
        if self.horizontal:
            return 36 + size * (3.2 if self.offset else 1.9) + label
        return 42 + max((self._label_width(s, size) for _, s in self.marks + self.small if s), default=0) + label

    def ticks(self, lo, hi, log, positions, labels, target, axis="x"):
        return list(self.marks) if axis == self._along else []

    @staticmethod
    def _label_width(s, size):
        # (estimated, as the plain panel does: 0.6 of the size a character)
        from _graphics import _strip_tags
        return 0.6 * size * len(_strip_tags(s))

    def _more_ticks(self, P, xt, yt, frame, ax_x, ax_y, out, tick, ytick, labels, ylabels):
        """Beside the plain panel's ticks: the small ones, 2 points long to the
        others' 3.5, with their labels, and the offset text at the bar's end."""
        from _graphics import _fmt
        size = self._font(self._along, "tick")
        bottom, right = P.top + P.h, P.left + P.w
        text = '<text x="%s" y="%s" text-anchor="%s"%s>%s</text>'
        for t, label in self.small:
            if self.horizontal:
                x = _fmt(P.left + t * P.w)
                tick.append("M%s %sv2.3" % (x, _fmt(bottom)))
                if label:
                    labels.append(text % (x, _fmt(bottom + 1.43 * size), "middle", "", label))
            else:
                y = _fmt(P.top + (1 - t) * P.h)
                ytick.append("M%s %sh2.3" % (_fmt(right), y))
                if label:
                    ylabels.append(text % (_fmt(right + 6), y, "start", ' dominant-baseline="middle"', label))
        if self.offset and self.horizontal:
            labels.append(text % (_fmt(right), _fmt(bottom + 2.9 * size), "end", "", self.offset))
        elif self.offset:
            ylabels.append(text % (_fmt(right), _fmt(P.top - 0.4 * size), "end", "", self.offset))
        return False

    def describe(self, *ranges):
        return self.primitives[0].describe()


def _bar_layout(bars, size, grow):
    """The places of a picture and of its colorbars, each to the right of or
    below what is left of the figure, and the figure's size: larger than the
    picture's with grow, else the same."""
    w, h = size
    if grow:
        # (a flat or narrow picture still gets a bar that can be read)
        w = max(w, 340.0) if any(bar.horizontal for bar in bars) else w
        h = max(h, 300.0) if not all(bar.horizontal for bar in bars) else h
    rooms = []
    for bar in bars:
        bar.prepare(0.85 * bar.shrink * (w if bar.horizontal else h))
        rooms.append(bar.room())
    across = sum(r for bar, r in zip(bars, rooms) if not bar.horizontal)
    down = sum(r for bar, r in zip(bars, rooms) if bar.horizontal)
    W, H = (w + across, h + down) if grow else (w, h)
    squeeze = min(1.0, 0.6 * W / across if across else 1.0, 0.6 * H / down if down else 1.0)
    left_w, left_h, places = float(W), float(H), []
    for bar, room in zip(bars, rooms):
        room *= squeeze
        k = bar.shrink
        tips = [0.05 if bar.extend in ("both", end) else 0.0 for end in ("min", "max")]
        if bar.horizontal:
            left_h -= room
            length = (left_w - 40) * k / (1 + sum(tips))
            x = left_w / 2 - (left_w - 40) * k / 2 + tips[0] * length
            places.append((x, left_h + 14 + 9 * (1 - k), length, 18 * k))
        else:
            left_w -= room
            top = max(12.0, bar._font("y", "tick") * 1.8 if bar.offset else 0.0)
            full = left_h - top - 12
            length = full * k / (1 + sum(tips))
            y = top + full * (1 - k) / 2 + tips[1] * length
            places.append((left_w + 14 + 9 * (1 - k), y, 18 * k, length))
    places.insert(0, (0.0, 0.0, left_w, left_h))
    return [(x / W, y / H, a / W, b / H) for x, y, a, b in places], (W, H)


class _MatrixPrimitive(MatrixPlot):
    def get_minmax_data(self):
        return dict(zip(("xmin", "xmax", "ymin", "ymax"), self.bbox()))

    def svg(self, P):
        return super().svg(P) + "".join(line.svg(P) for line in self.dividers)

    def colorbar(self):
        """The colorbars to draw beside the picture."""
        o = self.options
        if not o["colorbar"] or not isinstance(self._inner, _Cells):
            return []
        return [_Bar(o["cmap"], self._inner.scale(), o["norm"], o["colorbar_options"])]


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


def matrix_plot(mat, xrange=None, yrange=None, **options):
    """A picture of a matrix, a cell for each entry, colored by its value.

    mat is a matrix, a 2-dimensional NumPy array or a list of rows. cmap is
    the name of a colormap, a list of colors or a matplotlib Colormap; vmin
    and vmax are the values of its first and last color (default: the least
    and the greatest entry), or norm says how values become colors: 'log', a
    matplotlib norm, or 'value' for entries that are already between 0 and
    1. colorbar=True draws the scale, with colorbar_orientation= and
    colorbar_format=. subdivisions=True draws the matrix's subdivisions,
    flip_y=False puts the first row at the bottom. Entries None, NaN and
    infinity have no color.

    EXAMPLES::

        sage: matrix_plot(matrix(ZZ, 2, 2, [1, 2, 3, 4]))
        Graphics object consisting of 1 graphics primitive
        sage: P = matrix_plot([[1, 10], [100, 1000]], norm='log', cmap='viridis', colorbar=True); P[0]
        MatrixPlot defined by a 2 x 2 data grid

    A signed matrix about a white middle, its colorbar below and with two
    decimals::

        sage: M = matrix(3, 3, lambda i, j: (i - j)/2)
        sage: P = matrix_plot(M, cmap=['blue', 'white', 'red'], vmin=-1, vmax=1, colorbar=True,
        ....:                 colorbar_orientation='horizontal', colorbar_format='%.2f')
        sage: P.show()  # random

    Nothing is hidden behind a picture drawn over it::

        sage: matrix_plot(identity_matrix(3), colorbar=True) + point((1, 1), color='red', size=50)
        Graphics object consisting of 2 graphics primitives
    """
    from _graphics import Points
    m, n, data, sparse = _matrix_rows(mat)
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
        for option in [k for k in p if k.startswith(name + "_")]:
            values[option[len(name) + 1:]] = p.pop(option)
        p[name + "_options"] = values
    for name in [k for k in p if k in _SHOW_OPTIONS and k != "flip_y"]:
        g[name] = p.pop(name)
    ignored = {k: p.pop(k) for k in options if k in p and k not in _MATRIX_PLOT_OPTIONS}
    if p["subdivisions"] and sub["boundaries"] is None:
        sub["boundaries"] = mat.get_subdivisions()

    def extent(pair, count):
        if sparse is not None or pair is None:
            return -0.5, count - 0.5
        return float(min(pair)), float(max(pair))

    box = extent(xrange, n) + extent(yrange, m)
    if sparse is not None:
        inner = Points([j for i, j in sparse], [i for i, j in sparse],
                       marker=p["marker"], size=p.get("markersize", 3), color="black")
    else:
        inner = _Cells(m, n, data, p, box)
    primitive = _MatrixPrimitive(m, n, box, inner, p)
    if ignored:
        primitive._sage_ignored = ignored, _MATRIX_PLOT_OPTIONS
    primitive.dividers = list(_dividers(box, m, n, sub)) if p["subdivisions"] else []
    return Graphics([primitive], **g)
