"""3-D bars and pies, pareto, ribbon, waterfall, feather, and surfaces with a contour, a curtain or a light
(lib/_matlab_fn/__init__.py: a file for each area, loaded at its first call).

From the functions' public documentation pages: the arguments, the order and classes of the objects returned, the
rules (pareto's cut, pie3's normalization, the widths).  What the pages say only by their figures was read off the
figures: bar3's reversed y axis, its limits and proportions, pie3's direction and height, the curtains' lower end,
feather's arrowheads, surfl's color limits.  Sagebrush's own: how each chart's corners are laid out in the XData, YData
and ZData of its surfaces and patches, and surfl's highlight (Phong's, 1975), whose formula the pages don't give: so
the CData of its surface is drawn and not handed out.
"""

import math

import numpy as np

import _matlab as _m
import _matlab_plot as _p
from _matlab import _err
from _matlab_fn import bi

_NAN = math.nan
_VIEW3 = (-37.5, 30.0)


# ------------------------------------------------------------------ arguments


def _need(name, args, least=1):
    if len(args) < least:
        raise _err("Not enough input arguments.", "MATLAB:minrhs")


def _data(name, v, what):
    """v, checked to be a real numeric array of at most two dimensions, as a float matrix"""
    if _m._istext(v) or type(v) is _m.StrArr or not _m._isnumlike(v):
        raise _err("%s: %s must be numeric; %s values are not supported in Sagebrush." % (name, what, _m.class_(v)))
    if len(_m._dims(v)) > 2:
        raise _err("%s: %s must be a vector or a matrix." % (name, what))
    if _m._arr(v).dtype.kind == "c":
        raise _err("%s: %s must be real." % (name, what))
    return np.asarray(_m._mat(v), dtype=float)


def _is_vec(M):
    return M.ndim == 2 and 1 in M.shape


def _flat(M):
    return M.T.reshape(-1).tolist()


def _val(rows):
    """rows of numbers as a MATLAB matrix"""
    return _m._unmat(np.array(rows, dtype=float))


def _no_inf(name, *lists):
    if any(math.isinf(t) for l in lists for t in l):
        raise _err("%s: infinite values can't be drawn." % name)


def _numbers_first(args):
    """(the arguments before the first text, those from it on)"""
    k = next((i for i, a in enumerate(args) if _m._istext(a)), len(args))
    return list(args[:k]), list(args[k:])


def _pairs(name, rest):
    """name-value arguments as [(name, value)]"""
    if len(rest) % 2 or not all(_m._istext(a) for a in rest[::2]):
        raise _err("%s: the last arguments must be pairs of a property name and its value." % name)
    out = []
    for k, v in zip(rest[::2], rest[1::2]):
        k = _m._text(k)
        if k.lower() == "meshstyle":
            if not _m._istext(v) or _m._text(v).lower() != "both":
                raise _err("%s: MeshStyle other than 'both' is not supported in Sagebrush." % name)
            continue
        out.append((k, v))
    return out


def _view3d(ax, was_held):
    if not was_held:
        ax.props["View"] = _p._colvec(_VIEW3)


def _set_all(objs, props):
    for o in objs:
        _p._make(o, dict(props))
    return objs


def _out(nargout, objs):
    """the objects, a column of them, or nothing when no output is asked for"""
    return _p._harr(objs) if nargout else _m.NOVAL


# ------------------------------------------------------------------ the objects


def _brief_blocks(o, keys):
    """an object's display: its class, its name (DisplayName, or else Tag) and the properties its page lists"""
    name = next((_m._text(t) for t in (o.props["DisplayName"], o.props["Tag"]) if _m._istext(t) and _m._text(t)), "")
    w = max(map(len, keys))
    head = "  %s%s with properties:" % (o._mclass.split(".")[-1], " (%s)" % name if name else "")
    lines = ["    %s: %s" % (k.rjust(w), _m._brief(o.props[k], False)) for k in keys]
    return [head], ["\n".join(lines), "  Show all properties"]


class ChartSurface(_p.Surface):
    """a surface of one of these charts"""

    def blocks(self):
        return _brief_blocks(self, ("EdgeColor", "LineStyle", "FaceColor", "FaceLighting", "FaceAlpha", "XData", "YData", "ZData", "CData"))


class ChartPatch(_p.Patch):
    def blocks(self):
        return _brief_blocks(self, ("FaceColor", "FaceAlpha", "EdgeColor", "LineStyle", "Faces", "Vertices"))


class _Piece:
    """some rows of a surface, for _surface_faces"""

    def __init__(self, props):
        self.props = props


_BOX_ROWS = 6


class SeriesSurface(ChartSurface):
    """a surface colored by its place in the series: a bar series, a ribbon, a slice's band"""
    # (one alone in its axes has the colormap's first color)
    first_color = True


class BarSurface(SeriesSurface):
    """a series of 3-D bars: for each bar six rows of four corners, the box's faces unfolded as a cross (its corners
    where there is no face, and the row between two bars, NaN)"""

    def faces3d(self, ax, proj, cmap, clim, shade):
        """bar by bar, those standing farther from the viewer first, so that a bar never covers one before it,
        whatever their heights"""
        size = _m._dims(self.props["ZData"])
        whole = {k: _m._mat(self.props[k]) for k in ("XData", "YData", "ZData")}
        if size[1] != 4 or size[0] % _BOX_ROWS or any(M.shape != size for M in whole.values()):
            return _p._wide(self, _p._surface_faces(self, proj, cmap, clim, shade))
        colors = self.props["CData"]
        if _m._dims(colors) not in (size, size + (3,)):
            return _p._wide(self, _p._surface_faces(self, proj, cmap, clim, shade))
        mid = [(l[0] + l[1]) / 2 for l in proj.lim]
        out = []
        for r in range(0, size[0], _BOX_ROWS):
            part = {k: M[r:r + _BOX_ROWS] for k, M in whole.items()}
            c = [0.0, 0.0, 0.0]
            for i, k in enumerate("XYZ"):
                v = [t for t in part[k + "Data"].reshape(-1).tolist() if t == t]
                if not v:
                    break
                c[i] = (min(v) + max(v)) / 2
            else:
                faces = _p._surface_faces(_Piece(dict(self.props, CData=_m.index(colors, [_p._colvec(range(r + 1, r + _BOX_ROWS + 1))] + [_m.COLON] * (len(_m._dims(colors)) - 1)),
                                                      **{k: _m._unmat(M) for k, M in part.items()})), proj, cmap, clim, shade)
                long_ = self.along
                foot = list(c)
                foot[long_] = mid[long_]
                # (stacked bars stand on one place: then along the bars)
                key = proj(*foot)[2] + 1e-6 * proj(*c)[2]
                out += [(key,) + f[1:] for f in sorted(faces, key=lambda f: f[0])]
        return _p._wide(self, out)

    # (the axis the bars run along: 2 for bar3, 1 for bar3h)
    along = 2


class PieFace(ChartPatch):
    """a slice's lower (side -1) or upper (side 1) face: seen from above the upper faces cover all else"""
    in_legend = False
    side = 1

    def faces3d(self, ax, proj, cmap, clim, shade):
        up = 1e3 if proj.T[2][2] * proj.sign[2] >= 0 else -1e3
        return [(f[0] + up * self.side,) + f[1:] for f in _p._patch_faces(self, proj, cmap, clim, shade)]


class LitSurface(ChartSurface):
    """surfl's surface, its CData the reflectance"""

    def get_prop(self, k):
        if k == "CData" and self.computed:
            raise _err("surfl: the values of CData are not available in Sagebrush: MATLAB's formula for them isn't documented. The surface is drawn with Phong's.")
        return ChartSurface.get_prop(self, k)

    def set_prop(self, k, value):
        ChartSurface.set_prop(self, k, value)
        if k == "CData":
            self.computed = False

    computed = True


def _coloring(cmap, clim):
    """a function: a value's color in the colormap, None for a NaN"""
    pal = _p._palette(cmap)
    lo, hi = (clim[0], clim[1]) if len(clim) == 2 else (0.0, 1.0)

    def color(v):
        k = _p._cindex(v, lo, hi, len(pal))
        return pal[k] if k is not None else None
    return color


class SurfaceContour(_p.Contour):
    """the contour surfc and meshc draw below (or above, or at the height ZLocation of) their surface"""

    def defaults(self):
        d = _p.Contour.defaults(self)
        d.update({"ZLocation": _m.Char("zmin"), "EdgeColor": _m.Char("flat")})
        return d

    def get_prop(self, k):
        return _p.contour_matrix(self.lines()) if k == "ContourMatrix" else _p.Contour.get_prop(self, k)

    def set_prop(self, k, value):
        if k == "ZLocation":
            t = _m._text(value).lower() if _m._istext(value) else None
            if t is not None and t not in ("zmin", "zmax") or t is None and not (_m._isnumlike(value) and _m._numel(value) == 1 and math.isfinite(_p._f(value))):
                raise _err("ZLocation must be 'zmin', 'zmax' or a finite number.")
            value = _m.Char(t) if t is not None else float(_p._f(value))
        self.props[k] = value
        # (one property under two names, the older LineColor)
        if k in ("EdgeColor", "LineColor"):
            self.props["LineColor" if k == "EdgeColor" else "EdgeColor"] = value

    def height(self, ax):
        z = self.props["ZLocation"]
        return _p._vec(ax.get_prop("ZLim"))[0 if _m._text(z) == "zmin" else 1] if _m._istext(z) else z

    def extent(self, axis):
        if axis != "z":
            return _p.Contour.extent(self, axis)
        z = self.props["ZLocation"]
        return None if _m._istext(z) else (z, z)

    def drawn(self, ax, cmap, clim):
        """[(color, xs, ys)] of the lines"""
        lc = self.props["EdgeColor"]
        if "none" in [_m._text(v).lower() for v in (lc, self.props["LineStyle"]) if _m._istext(v)]:
            return []
        fixed = _p._hex(_p._rgbof(lc))
        color = _coloring(cmap, clim)
        return [(fixed or color(L), xs, ys) for L, xs, ys in self.lines()]

    def faces3d(self, ax, proj, cmap, clim, shade):
        z = self.height(ax)
        w = 0.1 + _p._f(self.props["LineWidth"])
        out = []
        for col, xs, ys in self.drawn(ax, cmap, clim):
            pts = [proj(x, y, z) for x, y in zip(xs, ys)]
            # (in short pieces, so that each is in front of or behind the surface's faces near it)
            for k in range(0, len(pts) - 1, 4):
                q = pts[k:k + 5]
                out.append((sum(p[2] for p in q) / len(q), [p[:2] for p in q], None, col, True, None, w))
        return out

    def scene3d(self, ax, cmap, clim, objs, budget):
        z = _p._r5(self.height(ax))
        groups = {}
        for col, xs, ys in self.drawn(ax, cmap, clim):
            pts = [(_p._r5(x), _p._r5(y), z) for x, y in zip(xs, ys)]
            groups.setdefault(col, []).extend(t for a, b in zip(pts, pts[1:]) for t in a + b)
        for col, pos in groups.items():
            budget[0] -= len(pos) // 3
            if pos:
                objs.append({"type": "lines", "pos": pos, "color": col, "width": float(_p._f(self.props["LineWidth"]))})
        return budget[0] >= 0


class WaterfallPatch(ChartPatch):
    """a waterfall's rows, a face each: the lower left corner twice, the row's n points, the lower right corner twice
    and the lower left again. The edge along the bottom, whose color data are NaN, isn't drawn"""

    def sheets(self, cmap, clim):
        """[(points, colors)] of each row: its n + 2 points from the lower left to the lower right, and the color of
        the edge that starts at each; None when the patch is no longer as it was made"""
        F, V = self.fv()
        if F is None or V.shape[1] != 3 or F.shape[1] != self.width or F.shape[0] * F.shape[1] != V.shape[0]:
            return None
        k = self.width
        ec = self.props["EdgeColor"]
        mode = _m._text(ec).lower() if _m._istext(ec) else None
        fixed = _p._hex(_p._rgbof(ec)) if mode is None else None
        if _m._istext(self.props["LineStyle"]) and _m._text(self.props["LineStyle"]) == "none":
            mode, fixed = "none", None
        C = _p._vec(self.props["FaceVertexCData"])
        flat = mode in ("flat", "interp") and len(C) == V.shape[0]
        color = _coloring(cmap, clim)
        out = []
        for r in range(F.shape[0]):
            pts = [tuple(p) for p in V[r * k + 1:(r + 1) * k - 2].tolist()]
            cs = [color(t) for t in C[r * k + 1:(r + 1) * k - 2]] if flat else [fixed] * len(pts)
            out.append((pts, cs))
        return out

    def faces3d(self, ax, proj, cmap, clim, shade):
        rows = self.sheets(cmap, clim)
        if rows is None:
            return _p._patch_faces(self, proj, cmap, clim, shade)
        fc = self.props["FaceColor"]
        rgb = _p._rgbof(fc)
        w = 0.1 + _p._f(self.props["LineWidth"])
        out = []
        for pts, cs in rows:
            fill = _p._hex(rgb)
            if fill is None and _m._istext(fc) and _m._text(fc).lower() in ("flat", "interp"):
                fill = next((c for c in cs if c), None)
            # (row by row, by the place of its foot; in a row the face, then the edges; cut where a value is missing)
            foot = [(p[0], p[1]) for p in pts if p[0] == p[0] and p[1] == p[1]]
            if not foot:
                continue
            base = min((p[2] for p in pts if p[2] == p[2]), default=0.0) if self.base is None else self.base
            key = sum(proj(x, y, base)[2] for x, y in foot) / len(foot)
            for a, b in self.runs(pts):
                q = [proj(*p) for p in pts[a:b]]
                if fill is not None:
                    ends = [proj(pts[b - 1][0], pts[b - 1][1], base), proj(pts[a][0], pts[a][1], base)]
                    out.append((key, [p[:2] for p in q + ends], fill, None))
                out += [(key, [q[i][:2], q[i + 1][:2]], None, cs[a + i], True, None, w) for i in range(len(q) - 1) if cs[a + i]]
        return out

    @staticmethod
    def runs(pts):
        out, a = [], None
        for i, p in enumerate(pts + [None]):
            ok = p is not None and all(math.isfinite(t) for t in p)
            if ok and a is None:
                a = i
            elif not ok and a is not None:
                if i - a > 1:
                    out.append((a, i))
                a = None
        return out

    def scene3d(self, ax, cmap, clim, objs, budget):
        rows = self.sheets(cmap, clim)
        rgb = _p._rgbof(self.props["FaceColor"])
        if rows is None or rgb is None and _m._text(self.props["FaceColor"]).lower() != "none":
            return False
        pos, idx, groups = [], [], {}
        r5 = _p._r5
        for pts, cs in rows:
            for a, b in self.runs(pts):
                n = len(pos) // 3
                for i in range(a, b):
                    x, y, z = pts[i]
                    pos += [r5(x), r5(y), r5(z), r5(x), r5(y), r5(self.base)]
                    if i > a:
                        k = n + 2 * (i - a)
                        idx += [k - 2, k - 1, k + 1, k - 2, k + 1, k]
                        if cs[i - 1]:
                            groups.setdefault(cs[i - 1], []).extend([r5(t) for t in pts[i - 1] + pts[i]])
        if rgb is not None and idx:
            objs.append({"type": "mesh", "pos": pos, "idx": idx, "color": _p._hex(rgb), "lit": False, "opacity": 1.0, "offset": True})
            budget[0] -= len(pos) // 3
        for col, p in groups.items():
            budget[0] -= len(p) // 3
            objs.append({"type": "lines", "pos": p, "color": col, "width": min(float(_p._f(self.props["LineWidth"])), 1.0)})
        return budget[0] >= 0

    # (the vertices of a row, and the height of the curtain's lower end)
    width = 0
    base = None


class ParetoLine(_p.Line):
    """pareto's cumulative line: when it goes, the axes at the right that measures it (right; None for a copy of the line
    alone) goes too"""
    right = None

    def delete(self):
        ax, r = self.parent, self.right
        _p.Line.delete(self)
        if r is not None:
            _p._invalidate(r)
            if getattr(ax, "right_axes", None) is r:
                ax.right_axes = None


class RightAxes(_p.Axes):
    """the second axes of pareto: only its y axis is drawn, at the right of the axes of the bars (host)"""

    def __init__(self, host):
        _p.Axes.__init__(self, host.parent)
        # (part of its host, as a legend is: not another axes of the figure for subplot, nexttile or gca)
        host.parent.children.remove(self)
        self.host = host
        self.props["YAxisLocation"] = _m.Char("right")

    def position(self):
        return self.host.position()

    def draw_right(self, mx):
        if _m._text(self.props["Visible"]) == "off":
            return
        tw = mx.twinx()
        tw._opts["markup"] = mx._opts["markup"]
        lim = _p._vec(self.get_prop("YLim"))
        tw.set_ylim(*lim)
        at = _p._vec(self.get_prop("YTick"))
        labs = _p._cycled(_p._ticklabels(self.get_prop("YTickLabel")), len(at))
        shown = [(t, l) for t, l in zip(at, labs) if lim[0] <= t <= lim[1]]
        tw.set_yticks([t for t, _ in shown], [_p._tex(self, l, "TickLabelInterpreter") for _, l in shown])
        col = _p._rgbof(self.props["YColor"]) if "YColor" in self.props else None
        if col is not None:
            tw.tick_params(axis="y", colors=_p._hex(col))
        if _p._sized(self, 10.0):
            tw.tick_params(axis="y", labelsize=_p._points(self, 10.0))
        t = _p._text_value(self.ylabel.props["String"])
        if t:
            tw.set_ylabel(_p._tex(self.ylabel, t), **_p._sized(self.ylabel, 10.0))


# ------------------------------------------------------------------ bar3 and bar3h

_BAR_COLORS = {"red": "r", "green": "g", "blue": "b", "cyan": "c", "magenta": "m", "yellow": "y", "black": "k", "white": "w"}


def _box(lo, hi):
    """a bar's six rows of (x, y, z): its box unfolded, back, top, front and bottom down the middle, the ends at the
    top's two sides"""
    (x0, y0, z0), (x1, y1, z1) = lo, hi
    no = (_NAN, _NAN, _NAN)
    loop = [(y0, z0), (y0, z1), (y1, z1), (y1, z0), (y0, z0)]
    rows = [[no, (x0,) + p, (x1,) + p, no] for p in loop]
    for r, y in ((1, y0), (2, y1)):
        rows[r][0], rows[r][3] = (x0, y, z0), (x1, y, z0)
    return rows + [[no] * 4]


def _bars3(name, nargout, args, flat):
    ax, args = _p._axes_arg(args)
    _need(name, args)
    nums, style, color = [], "detached", None
    for a in args:
        if not _m._istext(a):
            nums.append(a)
            continue
        t = _m._text(a).lower()
        if t in ("detached", "grouped", "stacked"):
            style = t
        elif t in _BAR_COLORS or t in _BAR_COLORS.values():
            color = t
        else:
            raise _err("%s: '%s' is neither a style ('detached', 'grouped', 'stacked') nor one of the color names." % (name, _m._text(a)))
    _need(name, nums)
    if len(nums) > 3:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    where, width = None, 0.8
    size, at = ("y", "z") if flat else ("z", "y")
    if len(nums) == 3:
        where, Z, width = nums
    elif len(nums) == 2 and _m._numel(nums[1]) == 1:
        if _m._numel(nums[0]) == 1:
            raise _err("%s: two scalars can be a location and a value, or a value and a width: give all three." % name)
        Z, width = nums
    elif len(nums) == 2:
        where, Z = nums
    else:
        Z = nums[0]
    M = _data(name, Z, size)
    if not M.size:
        raise _err("%s: %s must not be empty." % (name, size))
    if _is_vec(M):
        M, style = M.reshape(-1, 1), "detached"
    m, n = M.shape
    if where is None:
        locs = [float(i + 1) for i in range(m)]
    else:
        W = _data(name, where, at)
        locs = _flat(W)
        if not _is_vec(W) or len(locs) != m:
            raise _err("%s: %s must be a vector with a location for each %s." % (name, at, "bar" if n == 1 else "row of " + size))
        if len(set(locs)) != m or not all(math.isfinite(t) for t in locs):
            raise _err("%s: the locations in %s must be finite and different from each other." % (name, at))
    if _m._istext(width) or not _m._isnumlike(width) or _m._numel(width) != 1 or not 0 < _p._f(width) < math.inf:
        raise _err("%s: the width must be a positive number." % name)
    width = _p._f(width)
    vals = M.tolist()
    _no_inf(name, *vals)
    if style == "stacked" and any(min(r) < 0 < max(r) for r in ([t for t in r if t == t] or [0.0] for r in vals)):
        raise _err("%s: stacking positive and negative values in one bar is not supported in Sagebrush: how MATLAB places them isn't documented." % name)
    order = sorted(locs)
    step = min((b - a for a, b in zip(order, order[1:])), default=1.0)
    # (a group of n bars takes n/(n + 1.5) of the room between two groups, at most 0.8, as the figure of four does)
    share = min(0.8, n / (n + 1.5)) / n if style == "grouped" else 1.0
    half = width * share / 2

    held = ax.holding()
    ax.newplot()
    out = []
    below = [0.0] * m
    for k in range(n):
        x = k + 1.0 if style == "detached" else 1.0
        off = (k - (n - 1) / 2) * share if style == "grouped" else 0.0
        rows = []
        for i in range(m):
            v = vals[i][k]
            if v != v:
                # (no bar)
                rows += [[(_NAN, _NAN, _NAN)] * 4] * _BOX_ROWS
                continue
            a = below[i] if style == "stacked" else 0.0
            below[i] += v
            c = locs[i] + off * step
            lo, hi = (x - half, c - half * step), (x + half, c + half * step)
            rows += _box((lo[0], a, lo[1]), (hi[0], a + v, hi[1])) if flat else _box(lo + (a,), hi + (a + v,))
        X, Y, Zs = ([[p[i] for p in r] for r in rows] for i in range(3))
        s = BarSurface(ax, XData=_val(X), YData=_val(Y), ZData=_val(Zs), CData=_val([[k + 1.0] * 4] * len(rows)))
        s.along = 1 if flat else 2
        if color is not None:
            s.props["FaceColor"] = _p._rgb_value(_p._color(_m.Char(color)))
        out.append(s)
    if not held:
        _view3d(ax, held)
        ax.props["YDir"] = _m.Char("reverse")
        A = "Z" if flat else "Y"
        room = step if style == "detached" else step / 2
        ax.set_prop(A + "Lim", _p._colvec([order[0] - room, order[-1] + room]))
        ax.set_prop("XLim", _p._colvec([1 - half, (n if style == "detached" else 1) + half]))
        if m <= 12:
            ax.set_prop(A + "Tick", _p._colvec(order))
        ax.set_prop("XTick", _p._colvec([k + 1.0 for k in range(n)] if style == "detached" and n > 1 else []))
        # (a bar's foot is as wide as deep, and the axis along the bars 0.62 of the longer other one)
        wide = (n if style == "detached" else 1) - 1 + 2 * half
        deep = (order[-1] - order[0] + 2 * room) / step
        up = 0.62 * max(wide, deep)
        ax.props["PlotBoxAspectRatio"] = _p._colvec([wide, up, deep] if flat else [wide, deep, up])
        ax.props["PlotBoxAspectRatioMode"] = _m.Char("manual")
    _set_all(out, [])
    return _out(nargout, out)


@bi("bar3")
def bar3_(nargout, *args):
    """3-D bars: bar3(z), bar3(y, z), then width, style and color; a surface for each column of z"""
    return _bars3("bar3", nargout, args, False)


@bi("bar3h")
def bar3h_(nargout, *args):
    """horizontal 3-D bars: bar3h(y), bar3h(z, y), then width, style and color; a surface for each column of y"""
    return _bars3("bar3h", nargout, args, True)


# ------------------------------------------------------------------ pie3


@bi("pie3")
def pie3_(nargout, *args):
    """a 3-D pie of X's elements: pie3(X), then explode and labels; four objects a slice: the lower face, the band, the
    upper face and the label"""
    ax, args = _p._axes_arg(args)
    _need("pie3", args)
    if len(args) > 3:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    X = _flat(_data("pie3", args[0], "X"))
    rest = args[1:]
    labels = None
    if rest and (type(rest[-1]) in (_m.Cell, _m.StrArr) or _m._istext(rest[-1])):
        v = rest.pop()
        if type(v) is _m.Cell and not all(_m._istext(e) for e in v.a):
            raise _err("pie3: the labels must be a string array or a cell array of character vectors.")
        labels = [t or "" for t in _p._label_list(v)]
        if len(labels) != len(X):
            raise _err("pie3: there must be a label for each element of X.")
    explode = [0.0] * len(X)
    if rest:
        if len(rest) > 1:
            raise _err("pie3: the labels must be a string array or a cell array of character vectors.")
        E = _data("pie3", rest[0], "explode")
        if _m._dims(rest[0]) != _m._dims(args[0]):
            raise _err("pie3: explode must have the size of X.")
        explode = _flat(E)
    if not X:
        raise _err("pie3: X must not be empty.")
    if not all(t >= 0 and math.isfinite(t) for t in X):
        raise _err("pie3: negative, infinite and NaN values are not supported in Sagebrush: what MATLAB draws for them isn't documented.")
    total = math.fsum(X)
    if total == 0:
        raise _err("pie3: at least one element of X must be positive.")
    # (values adding up to 1 or less are the slices' shares, so less than 1 is a part of a pie)
    share = [t / total for t in X] if total > 1 + 1e-12 else X
    held = ax.holding()
    ax.newplot()
    out = []
    a = math.pi / 2
    h = 0.35
    black = _p._rgb_value((0, 0, 0))
    for k, f in enumerate(share):
        b = a + 2 * math.pi * f
        mid = (a + b) / 2
        dx, dy = (0.1 * math.cos(mid), 0.1 * math.sin(mid)) if explode[k] else (0.0, 0.0)
        n = max(1, math.ceil(100 * f))
        arc = [a + (b - a) * j / n for j in range(n + 1)]
        ring = [(dx, dy)] + [(dx + math.cos(t), dy + math.sin(t)) for t in arc] + [(dx, dy)]
        text = labels[k] if labels is not None else "%d%%" % math.floor(100 * f + 0.5)
        value = k + 1.0
        for z, side in ((0.0, -1), (h, 1)):
            p = PieFace(ax, FaceColor=_m.Char("flat"), EdgeColor=black)
            p.side = side
            p.props["XData"] = _val([[q[0]] for q in ring])
            p.props["YData"] = _val([[q[1]] for q in ring])
            p.set_prop("ZData", _val([[z]] * len(ring)))
            p.props["CData"] = p.props["FaceVertexCData"] = value
            out.append(p)
            if side < 0:
                w = SeriesSurface(ax, XData=_val([[q[0] for q in ring]] * 2), YData=_val([[q[1] for q in ring]] * 2),
                            ZData=_val([[0.0] * len(ring), [h] * len(ring)]), CData=_val([[value] * len(ring)] * 2))
                if labels is not None:
                    w.props["DisplayName"] = _m.Char(text)
                out.append(w)
        out.append(_p.Text(ax, String=_m.Char(text), HorizontalAlignment=_m.Char("center"),
                           Position=_p._colvec([dx + 1.25 * math.cos(mid), dy + 1.25 * math.sin(mid), h / 2])))
        a = b
    if not held:
        _view3d(ax, held)
        for A, l in (("X", (-1.2, 1.2)), ("Y", (-1.2, 1.2)), ("Z", (0.0, h))):
            ax.set_prop(A + "Lim", _p._colvec(l))
        ax.props["DataAspectRatio"] = _p._colvec([1.0, 1.0, 1.0])
        ax.props["DataAspectRatioMode"] = _m.Char("manual")
        ax.props["Visible"] = _m.Char("off")
    _set_all(out, [])
    return _m.HandleArr(out, (1, len(out))) if nargout else _m.NOVAL


# ------------------------------------------------------------------ pareto


def _pareto_labels(x, n):
    """the bars' labels, in the order of y"""
    if type(x) in (_m.Cell, _m.StrArr) or _m._istext(x):
        labs = _p._label_list(x)
    elif isinstance(x, _m.ValueObj) and not isinstance(x, _m.Missing):
        s = _m.string_(x)
        labs = list(s.a) if type(s) is _m.StrArr else [s.s]
    else:
        v = _flat(_data("pareto", x, "x"))
        if not all(t >= 0 and math.isfinite(t) for t in v):
            raise _err("pareto: numeric labels must be finite and not negative.")
        labs = [_m._text(_m.num2str_(t)) for t in v]
    if len(labs) != n or len(_m._dims(x)) == 2 and 1 not in _m._dims(x):
        raise _err("pareto: x must be a vector with a label for each element of y.")
    return ["<missing>" if t is None else t for t in labs]


@bi("pareto")
def pareto_(nargout, *args):
    """a Pareto chart: y's elements as bars in descending order, and their cumulative sum as a line; as many of the
    highest as pass 95% of the sum, or the threshold given, and at most 10"""
    ax, args = _p._axes_arg(args)
    _need("pareto", args)
    if len(args) > 3:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    Y = _data("pareto", args[0], "y")
    y = _flat(Y)
    if not y or not _is_vec(Y) or not all(t >= 0 and math.isfinite(t) for t in y):
        raise _err("pareto: y must be a vector of finite numbers that aren't negative.")
    x, threshold = None, None
    number = lambda v: not _m._istext(v) and _m._isnumlike(v) and _m._numel(v) == 1
    if len(args) == 3:
        x, threshold = args[1:]
    elif len(args) == 2 and number(args[1]):
        if len(y) == 1:
            raise _err("pareto: with one bar, a second number can be its label or the threshold: give all three.")
        threshold = args[1]
    elif len(args) == 2:
        x = args[1]
    if threshold is None:
        threshold = 0.95
    elif not number(threshold) or not 0 <= _p._f(threshold) <= 1:
        raise _err("pareto: the threshold must be a number from 0 to 1.")
    else:
        threshold = _p._f(threshold)
    labels = _pareto_labels(x, len(y)) if x is not None else ["%d" % (i + 1) for i in range(len(y))]
    total = math.fsum(y)
    if not 0 < total < math.inf:
        raise _err("pareto: y must have a positive, finite sum.")
    order = sorted(range(len(y)), key=lambda i: -y[i])[:10]
    cum, s = [], 0.0
    for i in order:
        s += y[i]
        cum.append(s)
    # (the bars that reach the threshold and no more, compared up to the rounding of the sum, and the one after them)
    n = min(len(order), sum(c <= threshold * total * (1 + 1e-14) for c in cum) + 1)

    for c in list(ax.children):
        if isinstance(c, ParetoLine) and not ax.holding():
            c.delete()
    bar = _p._bar([ax, _p._colvec([k + 1.0 for k in range(n)]), _p._colvec([y[i] for i in order[:n]])], False)
    line = ParetoLine(ax, XData=_p._colvec([k + 1.0 for k in range(len(order))]), YData=_p._colvec(cum),
                      Color=_p._rgb_value(ax.next_color()))
    line.color_at = ax.color_index - 1
    _p._make(line, {})
    ax.set_prop("XLim", _p._colvec([0.5, n + 0.5]))
    ax.set_prop("XTick", _p._colvec([k + 1.0 for k in range(n)]))
    ax.set_prop("XTickLabel", _m.Cell([_m.Char(labels[i]) for i in order[:n]], (n, 1)))
    ax.set_prop("YLim", _p._colvec([0.0, total]))
    # (the axes at the right: the ticks of the left one, as percentages of the sum)
    right = RightAxes(ax)
    at = _p._vec(ax.get_prop("YTick"))
    for k, v in (("XLim", [0.5, n + 0.5]), ("YLim", [0.0, total]), ("YTick", at), ("XTick", [])):
        right.set_prop(k, _p._colvec(v))
    right.set_prop("YTickLabel", _m.Cell([_m.Char("%d%%" % math.floor(100 * t / total + 0.5)) for t in at], (len(at), 1)))
    ax.right_axes = line.right = right
    ax.touch()
    if not nargout:
        return _m.NOVAL
    charts = _p._harr([bar, line])
    return [charts, _p._harr([ax, right])] if nargout > 1 else charts


# ------------------------------------------------------------------ feather


@bi("feather")
def feather_(nargout, *args):
    """arrows from the points 1, 2, 3, ... of the x-axis: feather(U, V), feather(Z) of complex Z, then a LineSpec and
    properties; a line for each arrow, and one along the x-axis"""
    ax, args = _p._axes_arg(args)
    nums, rest = _numbers_first(args)
    _need("feather", nums)
    if len(nums) > 2:
        raise _err("feather: the arguments are U and V, or Z, then a LineSpec and properties.")
    if not all(_m._isnumlike(v) and not isinstance(v, _m.Sparse) for v in nums):
        raise _err("feather: the components must be numeric.")
    if len(nums) == 1:
        z = _m._farr(nums[0]).reshape(-1).tolist()
        uv = [(complex(t).real, complex(t).imag) for t in z]
    else:
        if _m._dims(nums[0]) != _m._dims(nums[1]) and not (_m._isvec(nums[0]) and _m._isvec(nums[1]) and _m._numel(nums[0]) == _m._numel(nums[1])):
            raise _err("feather: U and V must have the same size.")
        if any(_m._arr(v).dtype.kind == "c" for v in nums):
            raise _err("feather: U and V must be real; feather(Z) takes complex numbers.")
        uv = list(zip(_p._vec(nums[0]), _p._vec(nums[1])))
    _no_inf("feather", *uv)
    color = ls = marker = None
    if rest and _p._islinespec(rest[0]):
        color, ls, marker = _p._linespec(_m._text(rest.pop(0)))
    props = _pairs("feather", rest)
    ax.newplot()
    if color is None:
        color = ax.next_color()
    spec = {"Color": _p._rgb_value(color), "LineStyle": _m.Char(ls or ("none" if marker else "-")), "Marker": _m.Char(marker or "none")}
    out = []
    for k, (u, v) in enumerate(uv):
        # (the shaft, and a head of two strokes, each back a fifth of the arrow and aside 0.4 of that)
        x = k + 1.0
        out.append(_p.Line(ax, XData=_p._colvec([x, x + u, x + 0.8 * u - 0.08 * v, x + u, x + 0.8 * u + 0.08 * v]),
                           YData=_p._colvec([0.0, v, 0.8 * v + 0.08 * u, v, 0.8 * v - 0.08 * u]), **spec))
    out.append(_p.Line(ax, XData=_p._colvec([1.0, max(1.0, float(len(uv)))]), YData=_p._colvec([0.0, 0.0]), **spec))
    return _out(nargout, _set_all(out, props))


# ------------------------------------------------------------------ surfaces


def _grid(name, nums, color=True):
    """(X, Y, Z, C) as m-by-n float matrices from Z; Z, C; X, Y, Z; or X, Y, Z, C"""
    _need(name, nums)
    if len(nums) > (4 if color else 3):
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    if len(nums) >= 3:
        X, Y, nums = nums[0], nums[1], nums[2:]
    else:
        X = Y = None
    Z = _data(name, nums[0], "Z")
    m, n = Z.shape
    if m < 2 or n < 2:
        raise _err("%s: Z must be a matrix with at least 2 rows and 2 columns." % name)
    C = Z
    if len(nums) > 1:
        if not color:
            raise _err("%s: the arguments are Z, or X, Y and Z." % name)
        if len(_m._dims(nums[1])) == 3:
            raise _err("%s: colors given as RGB triplets are not supported in Sagebrush: give a matrix of values for the colormap." % name)
        C = _data(name, nums[1], "C")
        if C.shape != Z.shape:
            raise _err("%s: C must have the size of Z." % name)

    def coord(v, what, length, along):
        if v is None:
            t = np.arange(1.0, length + 1)
        else:
            M = _data(name, v, what)
            if M.shape == (m, n) and not _is_vec(M):
                return M
            if not _is_vec(M) or M.size != length:
                raise _err("%s: %s must have the size of Z, or be a vector with an element for each %s of Z." % (name, what, "column" if along else "row"))
            t = M.reshape(-1)
        return np.array([t.tolist()] * m) if along else np.array([[u] * n for u in t.tolist()])
    return coord(X, "X", n, True), coord(Y, "Y", m, False), Z, C


def _new_surface(ax, cls, X, Y, Z, C, mesh, **more):
    s = cls(ax, XData=_m._unmat(X), YData=_m._unmat(Y), ZData=_m._unmat(Z), CData=_m._unmat(C), **more)
    if mesh:
        s.props.update({"FaceColor": _p._rgb_value((1, 1, 1)), "EdgeColor": _m.Char("flat"), "FaceLighting": _m.Char("none")})
    return s


def _with_contour(name, nargout, args, mesh):
    ax, args = _p._axes_arg(args)
    nums, rest = _numbers_first(args)
    X, Y, Z, C = _grid(name, nums)
    props = _pairs(name, rest)
    held = ax.holding()
    ax.newplot()
    s = _new_surface(ax, ChartSurface, X, Y, Z, C, mesh, CDataMode=_m.Char("auto" if C is Z else "manual"))
    c = SurfaceContour(ax, XData=_m._unmat(X), YData=_m._unmat(Y), ZData=_m._unmat(Z),
                       LevelList=_p._colvec(_p._levels(_m._unmat(np.where(np.isfinite(Z), Z, _NAN)), None)))
    _view3d(ax, held)
    _set_all([s], props)
    _set_all([c], [])
    return _out(nargout, [s, c])


@bi("surfc")
def surfc_(nargout, *args):
    """a surface with a contour plot below it; the surface and the contour are returned"""
    return _with_contour("surfc", nargout, args, False)


@bi("meshc")
def meshc_(nargout, *args):
    """a mesh with a contour plot below it; the surface and the contour are returned"""
    return _with_contour("meshc", nargout, args, True)


def _lowest(name, Z):
    z = [t for t in Z.reshape(-1).tolist() if math.isfinite(t)]
    if not z:
        raise _err("%s: Z must have a finite element." % name)
    return min(z)


@bi("meshz")
def meshz_(nargout, *args):
    """a mesh with a curtain around it, down to the lowest value of Z"""
    ax, args = _p._axes_arg(args)
    nums, rest = _numbers_first(args)
    X, Y, Z, C = _grid("meshz", nums)
    props = _pairs("meshz", rest)
    low = _lowest("meshz", Z)
    # (two more rows and columns on each side, at the edge's place and with its color: the curtain's lower end, twice)
    m, n = Z.shape
    r = [0, 0] + list(range(m)) + [m - 1, m - 1]
    c = [0, 0] + list(range(n)) + [n - 1, n - 1]
    X, Y, C, Z = (M[r][:, c] for M in (X, Y, C, Z))
    for k in (0, 1, -2, -1):
        Z[k, :] = low
        Z[:, k] = low
    held = ax.holding()
    ax.newplot()
    s = _new_surface(ax, ChartSurface, X, Y, Z, C, True, Tag=_m.Char("meshz"))
    _view3d(ax, held)
    return _out(nargout, _set_all([s], props))


@bi("waterfall")
def waterfall_(nargout, *args):
    """the rows of Z as lines, each with a curtain down to the lowest value of Z: a patch with a face for each row"""
    ax, args = _p._axes_arg(args)
    nums, rest = _numbers_first(args)
    X, Y, Z, C = _grid("waterfall", nums)
    props = _pairs("waterfall", rest)
    low = _lowest("waterfall", Z)
    m, n = Z.shape
    verts, cols = [], []
    for x, y, z, c in zip(X.tolist(), Y.tolist(), Z.tolist(), C.tolist()):
        left, right = (x[0], y[0], low), (x[-1], y[-1], low)
        verts += [left, left] + list(zip(x, y, z)) + [right, right, left]
        cols += [_NAN, c[0]] + c + [_NAN] * 3
    held = ax.holding()
    ax.newplot()
    p = WaterfallPatch(ax, FaceColor=_p._rgb_value((1, 1, 1)), EdgeColor=_m.Char("flat"), FaceLighting=_m.Char("none"))
    p.width, p.base = n + 5, low
    p.props["Vertices"] = _val(verts)
    p.set_prop("Faces", _val([[i * (n + 5) + j + 1.0 for j in range(n + 5)] for i in range(m)]))
    p.props["FaceVertexCData"] = _val([[t] for t in cols])
    p.props["CData"] = _val([[cols[i * (n + 5) + j] for i in range(m)] for j in range(n + 5)])
    _view3d(ax, held)
    return _out(nargout, _set_all([p], props))


@bi("ribbon")
def ribbon_(nargout, *args):
    """the columns of Z as ribbons: ribbon(Z), ribbon(Y, Z), ribbon(Y, Z, width); a surface for each column"""
    ax, args = _p._axes_arg(args)
    nums, rest = _numbers_first(args)
    _need("ribbon", nums)
    if len(nums) > 3:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    props = _pairs("ribbon", rest)
    Z = _data("ribbon", nums[0 if len(nums) == 1 else 1], "Z")
    if not Z.size:
        raise _err("ribbon: Z must not be empty.")
    if _is_vec(Z):
        Z = Z.reshape(-1, 1)
    m, n = Z.shape
    if len(nums) == 1:
        Y = [[i + 1.0] * n for i in range(m)]
    else:
        Y = _data("ribbon", nums[0], "Y")
        if _is_vec(Y) and Y.size == m:
            Y = [[t] * n for t in Y.reshape(-1).tolist()]
        elif Y.shape == (m, n):
            Y = Y.tolist()
        else:
            raise _err("ribbon: Y must have the size of Z, or be a vector with an element for each row of Z.")
    width = 0.75
    if len(nums) == 3:
        if not _m._isnumlike(nums[2]) or _m._numel(nums[2]) != 1 or not 0 < _p._f(nums[2]) < math.inf:
            raise _err("ribbon: the width must be a positive number.")
        width = _p._f(nums[2])
    held = ax.holding()
    ax.newplot()
    Z = Z.tolist()
    out = [SeriesSurface(ax, XData=_val([[k + 1 - width / 2, k + 1 + width / 2]] * m), YData=_val([[r[k]] * 2 for r in Y]),
                        ZData=_val([[r[k]] * 2 for r in Z]), CData=_val([[k + 1.0] * 2] * m)) for k in range(n)]
    _view3d(ax, held)
    return _out(nargout, _set_all(out, props))


def _direction(v):
    """a light's direction, [x y z] or [azimuth elevation] in degrees (as view's), as a unit vector"""
    if len(v) == 2:
        a, e = math.radians(v[0]), math.radians(v[1])
        v = [math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e)]
    r = math.sqrt(sum(t * t for t in v))
    return [t / r for t in v] if r else None


def _normals(P):
    """the unit normals at the points P[i][j] of a grid: the cross product of the differences along the rows and down
    the columns, central inside and one-sided at the edges; None where one is missing"""
    m, n = len(P), len(P[0])
    out = []
    for i in range(m):
        row = []
        for j in range(n):
            u = [a - b for a, b in zip(P[i][min(j + 1, n - 1)], P[i][max(j - 1, 0)])]
            v = [a - b for a, b in zip(P[min(i + 1, m - 1)][j], P[max(i - 1, 0)][j])]
            c = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
            r = math.sqrt(sum(t * t for t in c))
            row.append([t / r for t in c] if r > 0 and math.isfinite(r) else None)
        out.append(row)
    return out


@bi("surfl")
def surfl_(nargout, *args):
    """a surface colored by the light it reflects: surfl(Z), surfl(X, Y, Z), then the light's direction s and the
    reflection's constants k; with 'light', a surface and a light object"""
    ax, args = _p._axes_arg(args)
    nums, rest = _numbers_first(args)
    lamp = False
    if rest and _m._text(rest[0]).lower() in ("light", "cdata"):
        lamp = _m._text(rest.pop(0)).lower() == "light"
        # (s and k may follow it)
        more, rest = _numbers_first(rest)
        nums += more
    props = _pairs("surfl", rest)
    _need("surfl", nums)
    # (three matrices are X, Y and Z; a Z alone is followed by the vectors s and k)
    d = [_m._dims(v) for v in nums]
    three = len(nums) >= 3 and (len(nums) > 3 or 1 not in d[2])
    k0 = 3 if three else 1
    X, Y, Z, _ = _grid("surfl", nums[:k0], False)
    m, n = Z.shape
    if m < 3 or n < 3:
        raise _err("surfl: Z must be a matrix with at least 3 rows and 3 columns.")
    more = nums[k0:]
    if len(more) > 2:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    more = [_flat(_data("surfl", v, "s and k")) for v in more]
    held = ax.holding()
    view = _VIEW3 if not held else tuple(_p._vec(ax.props["View"]))
    s = more[0] if more and more[0] else [view[0] + 45.0, view[1]]
    k = more[1] if len(more) > 1 and more[1] else [0.55, 0.6, 0.4, 10.0]
    light = _direction(s) if len(s) in (2, 3) and all(map(math.isfinite, s)) else None
    if light is None:
        raise _err("surfl: s must be a direction, [x y z] or [azimuth elevation].")
    if len(k) != 4 or not all(math.isfinite(t) and t >= 0 for t in k) or not sum(k[:3]) > 0:
        raise _err("surfl: k must be [ka kd ks shine], numbers that aren't negative.")
    ax.newplot()
    ka, kd, ks, shine = k
    if lamp:
        f = _new_surface(ax, ChartSurface, X, Y, Z, Z, False, CDataMode=_m.Char("auto"))
        f.props.update({"AmbientStrength": ka, "DiffuseStrength": kd, "SpecularStrength": ks, "SpecularExponent": shine})
        out = [f, _p.Light(ax, Position=np.array([[t] for t in light]))]
    else:
        # (each axis measured by its range, as the axes shows the surface: the published figure's dark and lit sides
        # are those of the slopes as drawn)
        span = []
        for M in (X, Y, Z):
            v = [t for t in M.reshape(-1).tolist() if math.isfinite(t)]
            span.append((max(v) - min(v) if v else 0.0) or 1.0)
        P = [[(a / span[0], b / span[1], c / span[2]) for a, b, c in zip(*r)] for r in zip(X.tolist(), Y.tolist(), Z.tolist())]
        eye = _direction(list(view))
        full = ka + kd + ks

        def shade(N):
            if N is None:
                return _NAN
            nl = sum(a * b for a, b in zip(N, light))
            nv = sum(a * b for a, b in zip(N, eye))
            # (Lambert's cosine; Phong's highlight, the mirrored light against the direction to the viewer)
            mirror = 2 * nl * nv - sum(a * b for a, b in zip(light, eye))
            return (ka + (kd * nl + ks * max(0.0, mirror) ** shine if nl > 0 else 0.0)) / full
        C = np.array([[shade(N) for N in r] for r in _normals(P)])
        f = _new_surface(ax, LitSurface, X, Y, Z, C, False)
        out = [f]
        if not held:
            # (none to all of the light)
            ax.set_prop("CLim", _p._colvec([0.0, 1.0]))
    _view3d(ax, held)
    _set_all(out[:1], props)
    _set_all(out[1:], [])
    return _out(nargout, out)
