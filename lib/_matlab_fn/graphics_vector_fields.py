"""Vector fields: streamlines and what is drawn along them, arrows and cones in 3-D (lib/_matlab_fn/__init__.py).

stream2's and stream3's rule. MathWorks' pages give the options (step 0.1, at most 10000 vertices), not the method.
It is read off the pictures published for a step of 3 and for 1000 vertices of step 0.01: every step moves by step grid
cells along the axis where it moves most, straight along the velocity at the step's start (Euler's method), and the
vertex that would leave the grid is left out.

What the pages leave open is Sagebrush's own, and each function's catalog entry says so: how streamslice spaces its
lines, the automatic lengths and widths, the frame a ribbon's twist is measured from, the shape of a cone.
"""

import math
from bisect import bisect_right

import numpy as np

import _matlab as _m
from _matlab import _err, _istext, _text, _numel, _dims
from _matlab_fn import bi

_P = _m._plot_module()


# ------------------------------------------------------------------ arguments

def _axes(args):
    """(the axes given first, or None; the other arguments)"""
    args = list(args)
    if args and isinstance(args[0], _P.Axes):
        args[0].check_valid()
        return args[0], args[1:]
    return None, args


def _numbers(args, fname):
    """(the arguments before the first text, those from it on); each of the first checked real"""
    k = next((i for i, a in enumerate(args) if _istext(a)), len(args))
    for a in args[:k]:
        if type(a) is _m.Cell or isinstance(a, _m.HandleObj):
            continue
        if not _m._isnumlike(a):
            raise _err("%s: the inputs must be numeric." % fname)
        if _m._farr(a).dtype.kind == "c":
            raise _err("%s: complex values are not supported." % fname)
    return list(args[:k]), list(args[k:])


def _pairs(rest, fname):
    """name-value arguments as {name: value}"""
    if len(rest) % 2 or not all(_istext(n) for n in rest[::2]):
        raise _err("%s: the properties must be names, each with its value." % fname)
    return {_text(rest[i]): rest[i + 1] for i in range(0, len(rest), 2)}


def _count(args, allowed, fname):
    if len(args) not in allowed:
        raise _err("Not enough input arguments." if len(args) < min(allowed) else
                   "%s: %d inputs before the options are not one of its forms." % (fname, len(args)))


def _together(vals, fname, what):
    """vectors (Python lists) of the elements of arrays of one size, scalars repeated"""
    sizes = {_dims(v) for v in vals if _numel(v) != 1}
    if len(sizes) > 1:
        raise _err("%s: %s must be scalars or arrays of the same size." % (fname, what))
    n = _numel(vals[[_numel(v) != 1 for v in vals].index(True)]) if sizes else 1
    return [_P._vec(v) * n if _numel(v) == 1 else _P._vec(v) for v in vals]


def _step_options(v, fname):
    """(step, the most vertices) of the options step or [step maxvert]"""
    o = _P._vec(v)
    if len(o) not in (1, 2):
        raise _err("%s: the options must be step or [step maxvert]." % fname)
    step, most = o[0], (o[1] if len(o) == 2 else 10000.0)
    if not 0 < step < math.inf:
        raise _err("%s: the step size must be positive." % fname)
    if not most >= 1:
        raise _err("%s: the number of vertices must be at least 1." % fname)
    return step, most


def _lines_of(cell, fname, width=None):
    """a cell array of vertex arrays as a list of numpy arrays, a row a vertex; width: the columns each must have"""
    if type(cell) is not _m.Cell:
        raise _err("%s: the vertices must be a cell array." % fname)
    out = []
    for v in cell.a:
        if not _m._isnumlike(v) or _istext(v):
            raise _err("%s: each element of the vertices must be a numeric array." % fname)
        if not _numel(v):
            out.append(np.zeros((0, width or 2)))
            continue
        M = _m._mat(v)
        if M.dtype.kind == "c":
            raise _err("%s: complex values are not supported." % fname)
        if M.shape[1] not in ((width,) if width else (2, 3)):
            raise _err("%s: each element of the vertices must have %s columns." % (fname, width or "2 or 3"))
        out.append(np.asarray(M, dtype=float))
    return out


def _cell(rows, dim):
    """a 1-by-n cell array of vertex arrays from lists of points"""
    return _m.Cell([_m._unmat(np.array(r, dtype=float).reshape(len(r), dim)) if len(r) else np.zeros((dim, 0)) for r in rows],
                   (1, len(rows)))


# ------------------------------------------------------------------ a field on a grid, and lines through it

class _Field:
    """components on a grid of 2 or 3 axes, each axis increasing, interpolated linearly in each axis"""

    def __init__(self, axes, comps):
        """axes: x, y(, z); comps: arrays in MATLAB's index order (y, x(, z))"""
        order = (1, 0, 2)[:len(axes)]
        self.axes, comps = [], list(comps)
        for x, k in zip(axes, order):
            x = np.asarray(x, dtype=float)
            if x[0] > x[-1]:
                x = x[::-1]
                comps = [np.flip(c, k) for c in comps]
            self.axes.append(x.tolist())
        self.stride, s = [], 1
        for x in self.axes:
            self.stride.append(s)
            s *= len(x)
        # (x running fastest)
        turn = (0, 1) if len(axes) == 2 else (2, 0, 1)
        self.comps = [np.transpose(np.asarray(c, dtype=float), turn).reshape(-1).tolist() for c in comps]

    def inside(self, p):
        return all(x[0] <= t <= x[-1] for x, t in zip(self.axes, p))

    def at(self, p):
        """(the components at p, the sizes of p's cell); p is inside"""
        w, size = [(0, 1.0)], []
        for x, t, s in zip(self.axes, p, self.stride):
            i = min(bisect_right(x, t) - 1, len(x) - 2)
            h = x[i + 1] - x[i]
            f = (t - x[i]) / h
            size.append(h)
            # (a corner of no weight is left out, so that a NaN there doesn't matter)
            if f == 0:
                w = [(k + i * s, a) for k, a in w]
            elif f == 1:
                w = [(k + (i + 1) * s, a) for k, a in w]
            else:
                w = [(k + i * s, a * (1 - f)) for k, a in w] + [(k + (i + 1) * s, a * f) for k, a in w]
        return [sum([c[k] * a for k, a in w]) for c in self.comps], size


def _field(nums, fname):
    """(_Field, its coordinates and components as MATLAB values) of (U, V), (X, Y, U, V), (U, V, W) or
    (X, Y, Z, U, V, W)"""
    from _matlab_data import _field as read
    axes, comps = read(nums, fname)
    return _Field(axes, comps)


def _trace(f, start, step, most):
    """stream2's and stream3's vertices from start; none when it is outside the grid"""
    p = list(start)
    if not f.inside(p):
        return []
    out = [p]
    ends = [(x[0], x[-1]) for x in f.axes]
    while len(out) < most:
        v, size = f.at(p)
        rate = max([abs(a) / h for a, h in zip(v, size)])
        if not 0 < rate < math.inf or any([a != a for a in v]):
            break
        q = []
        for t, a, h, (lo, hi) in zip(p, v, size, ends):
            t += step * (a / rate)
            # (a vertex on the grid's edge but for rounding is on it)
            if lo > t >= lo - 1e-9 * h:
                t = lo
            elif hi < t <= hi + 1e-9 * h:
                t = hi
            q.append(t)
        if not f.inside(q) or q == p:
            break
        out.append(q)
        p = q
    return out


def _stream(nums, dim, fname):
    """the vertices of the lines of stream2's or stream3's arguments, a list for each start"""
    step, most = 0.1, 10000
    if len(nums) in (2 * dim + 1, 3 * dim + 1):
        step, most = _step_options(nums.pop(), fname)
    _count(nums, (2 * dim, 3 * dim), fname)
    f = _field(nums[:-dim], fname)
    starts = _together(nums[-dim:], fname, "the starting positions")
    return [_trace(f, p, step, most) for p in zip(*starts)]


def _stream_fn(dim, args):
    fname = "stream%d" % dim
    nums, rest = _numbers(args, fname)
    if rest:
        raise _err("%s: the inputs must be numeric." % fname)
    return _cell(_stream(nums, dim, fname), dim)


@bi("stream2")
def stream2_(nargout, *args):
    """stream2(X, Y, U, V, startX, startY[, [step maxvert]]), stream2(U, V, startX, startY, ...): the vertices of the
    lines that follow (U, V) from the starts, a cell for each"""
    return _stream_fn(2, args)


@bi("stream3")
def stream3_(nargout, *args):
    """stream3(X, Y, Z, U, V, W, startX, startY, startZ[, [step maxvert]]), stream3(U, V, W, startX, startY, startZ,
    ...): stream2 in space"""
    return _stream_fn(3, args)


# ------------------------------------------------------------------ streamline

def _draw_lines(ax, lines, props):
    """a line for each array of vertices, all of the axes' next color; nothing in the axes is cleared"""
    ax = ax or _P.gca()
    if not lines:
        return []
    color = _P._rgb_value(ax.next_color())
    at, out = ax.color_index - 1, []
    for M in lines:
        M = np.asarray(M, dtype=float)
        ln = _P.Line(ax, XData=_P._colvec(M[:, 0].tolist()), YData=_P._colvec(M[:, 1].tolist()), Color=_m.cp(color))
        if M.shape[1] == 3:
            ln.props["ZData"] = _P._colvec(M[:, 2].tolist())
        ln.color_at = at
        _P._make(ln, props)
        out.append(ln)
    return out


def _handles(nargout, objs):
    return _P._harr(objs) if nargout else _m.NOVAL


@bi("streamline")
def streamline_(nargout, *args):
    """streamline(vertices), or stream2's or stream3's arguments: the lines drawn; name-value pairs are properties of
    the lines"""
    ax, args = _axes(args)
    nums, rest = _numbers(args, "streamline")
    props = _pairs(rest, "streamline")
    if not nums:
        raise _err("Not enough input arguments.")
    if type(nums[0]) is _m.Cell:
        if len(nums) == 2:
            # (the step has no use where the vertices are given)
            _step_options(nums[1], "streamline")
        elif len(nums) > 2:
            raise _err("Too many input arguments.")
        lines = _lines_of(nums[0], "streamline")
    else:
        dim = 3 if len(_dims(nums[0])) == 3 else 2
        lines = [np.array(p, dtype=float).reshape(len(p), dim) for p in _stream(nums, dim, "streamline")]
    return _handles(nargout, _draw_lines(ax, lines, props))


# ------------------------------------------------------------------ interpstreamspeed

def _along(f, M, sf):
    """points along the line M, each sf times the speed at the one before away from it"""
    P = M.tolist()
    if not P or not f.inside(P[0]):
        return []
    out, k, p = [P[0]], 0, P[0]
    while True:
        need = f.at(p)[0][0] * sf
        if not 0 < need < math.inf:
            return out
        while True:
            if k + 1 >= len(P):
                return out
            d = [b - a for a, b in zip(p, P[k + 1])]
            left = math.sqrt(sum([t * t for t in d]))
            if left != left:
                return out
            if left >= need:
                break
            need -= left
            p = P[k + 1]
            k += 1
        q = [a + t * (need / left) for a, t in zip(p, d)]
        # (nor does it go on where the speed is too small to move a point)
        if not f.inside(q) or q == out[-1]:
            return out
        out.append(q)
        p = q


@bi("interpstreamspeed")
def interpstreamspeed_(nargout, *args):
    """interpstreamspeed(X, Y[, Z], U, V[, W], vertices[, sf]), with a speed in place of the components, with or
    without the coordinates: vertices along the same lines, spaced by the speed times sf"""
    fname = "interpstreamspeed"
    nums, rest = _numbers(args, fname)
    k = next((i for i, a in enumerate(nums) if type(a) is _m.Cell), None)
    if k is None or rest or len(nums) > k + 2:
        raise _err("%s: the inputs are the field, a cell array of vertices, and the scale factor." % fname)
    sf = _m._real_scalar(nums[k + 1], "scale factor") if len(nums) == k + 2 else 1.0
    if not sf > 0:
        raise _err("%s: the scale factor must be positive." % fname)
    given = nums[:k]
    _count(given, (1, 2, 3, 4, 6), fname)
    dim = 3 if len(_dims(given[-1])) == 3 else 2
    if len(given) in (1, dim + 1):
        given = given[:-1] + [given[-1]] * dim
        speed = True
    else:
        speed = False
    if len(given) not in (dim, 2 * dim):
        raise _err("%s: the field must be the components or the speed, with or without the coordinates." % fname)
    from _matlab_data import _field as read
    axes, comps = read(given, fname)
    if speed:
        S = np.abs(np.asarray(comps[0], dtype=float))
    else:
        S = np.sqrt(sum([np.asarray(c, dtype=float) ** 2 for c in comps]))
    f = _Field(axes, [S])
    return _cell([_along(f, M, sf) for M in _lines_of(nums[k], fname, dim)], dim)


# ------------------------------------------------------------------ streamslice

def _spaced(f, density):
    """evenly spaced lines through a 2-D field, and an arrow for each: (lines, arrows), lists of points.

    Derived here. Distances are measured with the grid's box as the unit square, and sep = 1/(20 density). A line
    starts at a point of a fine lattice (from the edges inward) that is at least sep from every line drawn, and is
    followed both ways by the midpoint rule until it leaves the grid, comes nearer than sep/2 to another line, comes
    back to itself, or the field is zero or NaN. Lines shorter than sep are left out."""
    sep = 1.0 / (20.0 * density)
    near = sep / 2
    lo = [x[0] for x in f.axes]
    span = [x[-1] - x[0] for x in f.axes]
    h = min(sep / 10, 0.5 / max(len(x) - 1 for x in f.axes))
    apart = int(2 * sep / h) + 1  # (this many steps along a line, it may be near itself)
    drawn = {}  # square of side near -> the points of the lines there
    ax0, ax1 = lo
    sx, sy = span

    def way(u, v):
        """the field's direction at (u, v) of the unit square, its larger component 1; None: nowhere to go"""
        if not (0 <= u <= 1 and 0 <= v <= 1):
            return None
        p = [min(ax0 + u * sx, f.axes[0][-1]), min(ax1 + v * sy, f.axes[1][-1])]
        a, b = f.at(p)[0]
        a, b = a / sx, b / sy
        m = max(abs(a), abs(b))
        if a != a or b != b or not 0 < m < math.inf:
            return None
        return a / m, b / m

    def close(u, v, r, squares):
        i, j = int(u / near), int(v / near)
        for a in range(i - squares, i + squares + 1):
            for b in range(j - squares, j + squares + 1):
                for s, t in drawn.get((a, b), ()):
                    if (s - u) ** 2 + (t - v) ** 2 < r * r:
                        return True
        return False

    def follow(u, v, sign, own):
        """the points after (u, v); own: square -> (the point, its place along the line), of both ways"""
        out, n = [], 0
        while True:
            d = way(u, v)
            d = d and way(u + sign * h / 2 * d[0], v + sign * h / 2 * d[1])
            if d is None:
                return out
            u, v = u + sign * h * d[0], v + sign * h * d[1]
            if not (0 <= u <= 1 and 0 <= v <= 1) or close(u, v, near, 1):
                return out
            n += sign
            i, j = int(u / near), int(v / near)
            for a in (i - 1, i, i + 1):
                for b in (j - 1, j, j + 1):
                    for s, t, k in own.get((a, b), ()):
                        if abs(n - k) > apart and (s - u) ** 2 + (t - v) ** 2 < near * near / 4:
                            return out
            own.setdefault((i, j), []).append((u, v, n))
            out.append((u, v))

    n = max(1, int(math.ceil(2 / sep)))
    at = [(k + 0.5) / n for k in range(n)]
    seeds = sorted([(min(i, j, n - 1 - i, n - 1 - j), i, j) for i in range(n) for j in range(n)])
    lines, arrows = [], []
    for _, i, j in seeds:
        u, v = at[i], at[j]
        if close(u, v, sep, 2):
            continue
        own = {(int(u / near), int(v / near)): [(u, v, 0)]}
        ahead = follow(u, v, 1, own)
        L = follow(u, v, -1, own)[::-1] + [(u, v)] + ahead
        if sum([math.hypot(q[0] - p[0], q[1] - p[1]) for p, q in zip(L, L[1:])]) < sep:
            continue
        for s, t in L:
            drawn.setdefault((int(s / near), int(t / near)), []).append((s, t))
        k = len(L) // 2
        (s, t), (a, b) = L[k], L[k - 1]
        r = math.hypot(s - a, t - b)
        a, b = (s - a) / r * near, (t - b) / r * near
        arrow = [(s - a - b / 2, t - b + a / 2), (s, t), (s - a + b / 2, t - b - a / 2)]
        lines.append([(lo[0] + p * span[0], lo[1] + q * span[1]) for p, q in L])
        arrows.append([(lo[0] + p * span[0], lo[1] + q * span[1]) for p, q in arrow])
    return lines, arrows


@bi("streamslice")
def streamslice_(nargout, *args):
    """streamslice([X, Y,] U, V), streamslice([X, Y, Z,] U, V, W, xslice, yslice, zslice): evenly spaced lines of the
    field, or of its part in each plane, with arrows; [vertices, arrow vertices] = streamslice(...) draws nothing"""
    import _matlab_numeric as _mn
    fname = "streamslice"
    ax, args = _axes(args)
    nums, rest = _numbers(args, fname)
    heads, method = True, None
    while rest:
        t = _text(rest.pop(0)).lower() if _istext(rest[0]) else ""
        if t in ("arrows", "noarrows"):
            heads = t == "arrows"
        elif t in ("linear", "cubic", "nearest"):
            method = t
        else:
            raise _err("streamslice: the options are 'arrows', 'noarrows', 'linear', 'cubic' and 'nearest'.")
    if not nums:
        raise _err("Not enough input arguments.")
    dim = 3 if len(_dims(nums[0])) == 3 else 2
    forms = (2, 4) if dim == 2 else (6, 9)
    density = 1.0
    if len(nums) - 1 in forms:
        density = _m._real_scalar(nums.pop(), "density")
        if not density > 0:
            raise _err("streamslice: the density must be positive.")
    _count(nums, forms, fname)
    if nargout > 2:
        raise _err("Too many output arguments.")
    lines, arrows = [], []
    if dim == 2:
        if method not in (None, "linear"):
            raise _err("streamslice: the '%s' method is not supported in Sagebrush for a field given in the plane." % method)
        lines, arrows = _spaced(_field(nums, fname), density)
    else:
        from _matlab_data import _field as read
        (x, y, z), F = read(nums[:-3], fname)
        x, y, z = (np.asarray(t, dtype=float) for t in (x, y, z))
        F = [np.asarray(c, dtype=float) for c in F]
        for k, cuts in enumerate(nums[-3:]):
            i, j = [t for t in range(3) if t != k]
            for c in _P._vec(cuts):
                grid = (x, y, z)
                # (the plane's own grid: its second axis down the rows, as _Field takes it)
                B, A = np.meshgrid(grid[j], grid[i], indexing="ij")
                q = [None] * 3
                q[i], q[j], q[k] = A.reshape(-1), B.reshape(-1), np.full(A.size, c)
                part = [_mn.interp_volume(x, y, z, F[t], q[0], q[1], q[2], method or "linear").reshape(A.shape) for t in (i, j)]
                for out, new in zip((lines, arrows), _spaced(_Field((grid[i], grid[j]), part), density)):
                    for L in new:
                        out.append([p[:k] + (c,) + p[k:] for p in L])
    if not heads:
        arrows = []
    if nargout == 2:
        return [_cell(lines, dim), _cell(arrows, dim) if arrows else _m.Cell([], (0, 0))]
    return _handles(nargout, _draw_lines(ax, [np.array(L) for L in lines + arrows], {}))


# ------------------------------------------------------------------ streamparticles

_FACELESS = ("+", "*", ".", "x", "_", "|")


@bi("streamparticles")
def streamparticles_(nargout, *args):
    """streamparticles(vertices[, n]), after the axes or a line to use: a marker at every vertex, at about n of them,
    or at the part n <= 1 of them, all in one line object"""
    fname = "streamparticles"
    args = list(args)
    ax, line = None, None
    if args and isinstance(args[0], _P.Line):
        line = args.pop(0)
        line.check_valid()
    else:
        ax, args = _axes(args)
    nums, rest = _numbers(args, fname)
    props = _pairs(rest, fname)
    if not nums:
        raise _err("Not enough input arguments.")
    if len(nums) > 2:
        raise _err("Too many input arguments.")
    lines = _lines_of(nums[0], fname)
    if len({M.shape[1] for M in lines if len(M)}) > 1:
        raise _err("streamparticles: the lines must be all in the plane or all in space.")
    n = _m._real_scalar(nums[1], "number of particles") if len(nums) == 2 else 1.0
    if not n > 0:
        raise _err("streamparticles: the number of particles must be positive.")
    own = {"animate": 0.0, "framerate": math.inf, "particlealignment": "off"}
    for k in list(props):
        low = k.lower()
        if low == "particlealignment":
            own[low] = _text(_P._converted(_Aligned, "ParticleAlignment", props.pop(k)))
        elif low in own:
            v = _P._vec(props.pop(k))
            if len(v) != 1 or not v[0] >= 0 or v[0] != math.inf and v[0] != math.floor(v[0]):
                raise _err("streamparticles: %s must be a nonnegative integer." % k)
            own[low] = v[0]
    if own["animate"] == math.inf:
        raise _err("streamparticles: an animation without end is not supported in Sagebrush.")
    if own["particlealignment"] == "on":
        longest = max([len(M) for M in lines] + [0])
        gap = max(1.0, longest / n if n > 1 else 1 / n)
        picked = [M[[int(k * gap + 1e-9) for k in range(int(math.ceil(len(M) / gap - 1e-9)))]] for M in lines if len(M)]
    else:
        M = [M for M in lines if len(M)]
        total = sum(map(len, M))
        k = min(total, int(math.floor(n + 0.5)) if n > 1 else max(1, int(math.floor(n * total + 0.5))))
        picked = [np.concatenate(M)[[t * total // k for t in range(k)]]] if total else []
    V = np.concatenate(picked) if picked else np.zeros((0, 2))
    if line is None:
        line = _P.Line(ax or _P.gca())
    given = {k.lower() for k in props}
    data = {"XData": _P._colvec(V[:, 0].tolist()), "YData": _P._colvec(V[:, 1].tolist()),
            "ZData": _P._colvec(V[:, 2].tolist()) if V.shape[1] == 3 else np.zeros((0, 0)),
            "LineStyle": _m.Char("none"), "Marker": _m.Char("o"), "MarkerEdgeColor": _m.Char("none"),
            "MarkerFaceColor": _P._rgb_value((1.0, 0.0, 0.0))}
    for k, v in data.items():
        line.mset(k, v)
    _P._make(line, props)
    if "color" not in given:
        # (a line's markers are drawn in its Color here: the face's, or the edge's of a marker without a face)
        faceless = _text(line.props["Marker"]) in _FACELESS
        for k in ("MarkerEdgeColor", "MarkerFaceColor")[::1 if faceless else -1]:
            if not _istext(line.props[k]):
                line.mset("Color", _m.cp(line.props[k]))
                break
    return line if nargout else _m.NOVAL


class _Aligned:
    """what _converted asks an object for: ParticleAlignment is on or off"""

    @staticmethod
    def defaults():
        return {"ParticleAlignment": _m.Char("off")}


# ------------------------------------------------------------------ streamribbon, streamtube

def _unit(v):
    r = math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2])
    return (v[0] / r, v[1] / r, v[2] / r) if 0 < r < math.inf else None


def _cross(a, b):
    return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])


def _frames(P):
    """for each point of a line, two unit vectors across it, at right angles, that turn about it as little as they can:
    each pair is the one before, projected. The first is level (across z), or along x where the line is vertical"""
    n = len(P)
    T, last = [None] * n, None
    for k in range(n):
        a, b = P[max(k - 1, 0)], P[min(k + 1, n - 1)]
        last = _unit((b[0] - a[0], b[1] - a[1], b[2] - a[2])) or last
        T[k] = last
    first = next((t for t in T if t), (1.0, 0.0, 0.0))
    T = [t or first for t in T]
    # (level to about a millionth of a radian from the vertical)
    e = _cross(first, (0.0, 0.0, 1.0))
    e = _unit(e) if math.hypot(e[0], e[1]) > 1e-6 else (1.0, 0.0, 0.0)
    out = []
    for t in T:
        d = e[0] * t[0] + e[1] * t[1] + e[2] * t[2]
        # (where the line turns by a right angle toward e, any vector across it will do)
        e = _unit((e[0] - d * t[0], e[1] - d * t[1], e[2] - d * t[2])) if abs(d) < 1 - 1e-12 else _unit(
            _cross(t, (0.0, 0.0, 1.0) if abs(t[2]) < 0.9 else (1.0, 0.0, 0.0)))
        out.append((e, _cross(t, e)))
    return out


def _size_of(lines):
    """the diagonal of the box around every vertex, 1 if it has no size"""
    M = [M for M in lines if len(M)]
    if not M:
        return 1.0
    V = np.concatenate(M)
    V = V[np.isfinite(V).all(axis=1)]
    r = float(np.sqrt(((V.max(axis=0) - V.min(axis=0)) ** 2).sum())) if len(V) else 0.0
    return r or 1.0


def _sheet(ax, X, Y, Z):
    """a surface through a grid of points, a row for each vertex of the line; the view and the axes stay as they are"""
    s = [_m._unmat(np.array(t, dtype=float).reshape(len(t), -1)) if len(t) else np.zeros((0, 0)) for t in (X, Y, Z)]
    return _P.Surface(ax, XData=s[0], YData=s[1], ZData=s[2], CData=_m.cp(s[2]))


def _each_vertex(cell, lines, fname, what):
    """a cell array of a vector for each line, with a value for each of its vertices"""
    if len(cell.a) != len(lines) or any(not _m._isnumlike(v) or _numel(v) != len(M) for v, M in zip(cell.a, lines)):
        raise _err("%s: %s must have a vector for each line, with a value for each of its vertices." % (fname, what))
    return [_P._vec(v) for v in cell.a]


def _scalars(axes, arrays):
    """a function giving the arrays' values at the vertices of a line: NaN outside the grid"""
    f = _Field(axes, arrays)

    def at(M):
        return [f.at(p)[0] if f.inside(p) else [math.nan] * len(arrays) for p in M.tolist()]
    return at


def _grid_and(nums, k, fname):
    """(axes, arrays) of ([X, Y, Z,] A1, ..., Ak), 3-D arrays of one size"""
    from _matlab_data import _field as read
    axes, _ = read(nums[:-k] + [nums[-1]] * 3, fname)
    out = [np.asarray(np.transpose(_m._farr(a)), dtype=float) for a in nums[-k:]]
    if any(a.shape != out[0].shape for a in out):
        raise _err("%s: the arrays must all be the same size." % fname)
    return axes, out


def _volume_lines(nums, fname):
    """(lines as arrays, axes, components) of ([X, Y, Z,] U, V, W, startx, starty, startz)"""
    from _matlab_data import _field as read
    lines = [np.array(p, dtype=float).reshape(len(p), 3) for p in _stream(list(nums), 3, fname)]
    axes, F = read(nums[:-3], fname)
    return lines, axes, F


def _turned(M, rates):
    """the angle at each vertex: the integral of rate = (angular velocity / speed) along the line (derived here: a
    particle turns by cav dt while it moves by ds = speed dt), by the trapezoidal rule"""
    P, out, a = M.tolist(), [], 0.0
    r = [c / s if s else 0.0 for c, s in rates]
    r = [t if t == t and abs(t) != math.inf else 0.0 for t in r]
    for k in range(len(P)):
        if k:
            a += (r[k] + r[k - 1]) / 2 * math.sqrt(sum([(p - q) ** 2 for p, q in zip(P[k], P[k - 1])]))
        out.append(a)
    return out


@bi("streamribbon")
def streamribbon_(nargout, *args):
    """streamribbon([X, Y, Z,] U, V, W, startx, starty, startz[, width]), streamribbon(vertices, [X, Y, Z,] cav,
    speed[, width]), streamribbon(vertices, twistangle[, width]): a surface along each line, turned about it"""
    fname = "streamribbon"
    ax, args = _axes(args)
    nums, rest = _numbers(args, fname)
    if rest:
        raise _err("streamribbon: the inputs must be numeric.")
    if not nums:
        raise _err("Not enough input arguments.")
    width = None
    given = type(nums[0]) is _m.Cell
    if len(nums) in ((3, 4, 7) if given else (7, 10)) and _numel(nums[-1]) == 1 and type(nums[-1]) is not _m.Cell:
        width = _m._real_scalar(nums.pop(), "width")
        if width < 0:
            raise _err("streamribbon: the width must not be negative.")
    if given:
        lines = _lines_of(nums.pop(0), fname, 3)
        _count(nums, (1, 2, 5), fname)
        if len(nums) == 1:
            if type(nums[0]) is not _m.Cell:
                raise _err("streamribbon: the twist angles must be a cell array.")
            angles = _each_vertex(nums[0], lines, fname, "the twist angles")
        else:
            at = _scalars(*_grid_and(nums, 2, fname))
            angles = [_turned(M, at(M)) for M in lines]
    else:
        _count(nums, (6, 9), fname)
        lines, axes, F = _volume_lines(nums, fname)
        cav = np.asarray(np.transpose(_m._farr(_m._B["curl"].call(1, nums[:-3]))), dtype=float)
        speed = np.sqrt(sum([np.asarray(c, dtype=float) ** 2 for c in F]))
        # (where the field is zero it has no direction to turn about)
        at = _scalars(axes, [np.where(speed > 0, cav, 0.0), speed])
        angles = [_turned(M, at(M)) for M in lines]
    half = (_size_of(lines) / 20 if width is None else width) / 2
    ax = ax or _P.gca()
    out = []
    for M, turn in zip(lines, angles):
        P = M.tolist()
        rows = []
        for p, (e, g), a in zip(P, _frames(P), turn):
            c, s = half * math.cos(a), half * math.sin(a)
            d = [c * e[t] + s * g[t] for t in range(3)]
            rows.append([(p[t] - d[t], p[t] + d[t]) for t in range(3)])
        out.append(_sheet(ax, *[[r[t] for r in rows] for t in range(3)]))
    return _handles(nargout, out)


@bi("streamtube")
def streamtube_(nargout, *args):
    """streamtube([X, Y, Z,] U, V, W, startx, starty, startz), streamtube(vertices, [X, Y, Z,] divergence),
    streamtube(vertices[, width]), then [scale n]: a tube along each line, its width a number, a number at each
    vertex, or from the divergence"""
    fname = "streamtube"
    ax, args = _axes(args)
    nums, rest = _numbers(args, fname)
    if rest:
        raise _err("streamtube: the inputs must be numeric.")
    if not nums:
        raise _err("Not enough input arguments.")
    given = type(nums[0]) is _m.Cell
    scale, n = 1.0, 20
    # (streamtube(vertices, v): v is a width unless it has two elements)
    if type(nums[-1]) is not _m.Cell and _numel(nums[-1]) in (1, 2) and len(nums) in (
            ((3, 6) if _numel(nums[-1]) == 1 else (2, 3, 6)) if given else (7, 10)):
        o = _P._vec(nums.pop())
        scale = o[0]
        if not 0 <= scale < math.inf:
            raise _err("streamtube: the scale must not be negative.")
        if len(o) == 2:
            if not (3 <= o[1] < math.inf and o[1] == math.floor(o[1])):
                raise _err("streamtube: the number of points around the tube must be an integer, at least 3.")
            n = int(o[1])
    div = None
    if given:
        lines = _lines_of(nums.pop(0), fname, 3)
        _count(nums, (0, 1, 4), fname)
        if len(nums) == 1 and type(nums[0]) is _m.Cell:
            widths = _each_vertex(nums[0], lines, fname, "the widths")
        elif len(nums) == 1 and _numel(nums[0]) == 1:
            w = _m._real_scalar(nums[0], "width")
            widths = [[w] * len(M) for M in lines]
        elif not nums:
            widths = [[_size_of(lines) / 30] * len(M) for M in lines]
        else:
            div = _scalars(*_grid_and(nums, 1, fname))
        if div is None and any(w < 0 for v in widths for w in v):
            raise _err("streamtube: the widths must not be negative.")
    else:
        _count(nums, (6, 9), fname)
        lines, axes, _ = _volume_lines(nums, fname)
        div = _scalars(axes, [np.asarray(np.transpose(_m._farr(_m._B["divergence"].call(1, nums[:-3]))), dtype=float)])
    if div is not None:
        if scale == 0:
            raise _err("streamtube: the scale 0, which takes the divergence itself as the width, is not supported in Sagebrush: "
                       "give the widths, streamtube(vertices, width).")
        d = [[v[0] for v in div(M)] for M in lines]
        big = max([abs(t) for v in d for t in v if t == t and abs(t) != math.inf] + [0.0])
        base = _size_of(lines) / 30
        # (the largest divergence there makes a tube half as wide again, and its opposite half as wide)
        widths = [[base * (1 + t / big / 2) if big and abs(t) <= big else base for t in v] for v in d]
    ax = ax or _P.gca()
    turn = [(math.cos(2 * math.pi * k / n), math.sin(2 * math.pi * k / n)) for k in range(n)]
    turn.append(turn[0])
    out = []
    for M, W in zip(lines, widths):
        P = M.tolist()
        rows = []
        for p, (e, g), w in zip(P, _frames(P), W):
            r = scale * w / 2
            rows.append([[p[t] + r * (c * e[t] + s * g[t]) for c, s in turn] for t in range(3)])
        out.append(_sheet(ax, *[[r[t] for r in rows] for t in range(3)]))
    return _handles(nargout, out)


# ------------------------------------------------------------------ quiver3, coneplot

def _fit(xyz, uvw, dim):
    """the scale that makes the longest vector as long as the points' spacing: the diagonal of the box around them over
    the dim-th root of their number (Sagebrush's rule; MATLAB documents only that they don't overlap). 1 for points
    all at one place"""
    n, longest, box = 0, 0.0, [[math.inf, -math.inf] for _ in range(3)]
    for p, v in zip(zip(*xyz), zip(*uvw)):
        r = math.sqrt(sum([t * t for t in v]))
        if not all([math.isfinite(t) for t in p]) or not r < math.inf:
            continue
        n += 1
        longest = max(longest, r)
        for b, t in zip(box, p):
            b[0], b[1] = min(b[0], t), max(b[1], t)
    if not longest:
        return 1.0
    across = math.sqrt(sum([(b[1] - b[0]) ** 2 for b in box]))
    return across / n ** (1 / dim) / longest if across else 1.0


class Quiver3(_P.Quiver):
    """arrows in space. The arrays keep the shape given; ScaleFactor, the scale drawn, follows from the others"""
    # (the argument 'filled': the markers' faces have their edges' color.  The page doesn't say what MarkerFaceColor is then)
    filled = False

    def defaults(self):
        d = _P.Quiver.defaults(self)
        d.update({"ZData": np.zeros((0, 0)), "WData": np.zeros((0, 0)), "ShowArrowHead": _m.Char("on"), "AutoScale": _m.Char("on"),
                  "AutoScaleFactor": 0.9, "ScaleFactor": 1.0, "Alignment": _m.Char("tail"), "Marker": _m.Char("none"),
                  "MarkerSize": 6.0, "MarkerEdgeColor": _m.Char("auto"), "MarkerFaceColor": _m.Char("none")})
        return d

    def data(self):
        return [_P._vec(self.props[k + "Data"]) for k in "XYZ"], [_P._vec(self.props[k + "Data"]) for k in "UVW"]

    @property
    def scale(self):
        if _text(self.props["AutoScale"]) != "on":
            return 1.0
        d = _dims(self.props["UData"])
        return _P._f(self.props["AutoScaleFactor"]) * _fit(*self.data(), self.__dict__.get("dim") or (
            3 if len(d) > 2 else 2))

    def get_prop(self, k):
        if k == "MarkerFaceColor" and self.filled:
            raise _err("quiver3: MATLAB's documentation doesn't say what MarkerFaceColor is with 'filled': set it to read it.")
        return self.scale if k == "ScaleFactor" else self.props[k]

    def set_prop(self, k, value):
        if k == "MarkerFaceColor":
            self.filled = False
        if k == "ScaleFactor":
            raise _err("The 'ScaleFactor' property is read-only.", "MATLAB:class:SetProhibited")
        if k == "Alignment":
            t = _text(value).lower() if _istext(value) else ""
            if t not in ("tail", "center", "head"):
                raise _err("Alignment must be 'tail', 'center' or 'head'.")
            value = _m.Char(t)
        self.props[k] = value

    def arrows(self):
        """[(tail, tip)] of the arrows drawn, in data units"""
        s, (xyz, uvw) = self.scale, self.data()
        back = {"tail": 0.0, "center": 0.5, "head": 1.0}[_text(self.props["Alignment"])]
        out = []
        for p, v in zip(zip(*xyz), zip(*uvw)):
            if all([math.isfinite(t) for t in p + v]):
                a = [t - back * s * d for t, d in zip(p, v)]
                out.append((a, [t + s * d for t, d in zip(a, v)]))
        return out

    def extent(self, axis):
        k = "xyz".index(axis)
        v = [p[k] for a in self.arrows() for p in a]
        return (min(v), max(v)) if v else None

    def draw3d(self, mx, proj, cmap, clim, label):
        """drawn through proj, data to (screen x, screen y, depth): shafts, then heads of two strokes, then markers"""
        size = _P._f(self.props["MaxHeadSize"]) if _text(self.props["ShowArrowHead"]) == "on" else 0.0
        color, width = _P._hex(_P._rgbof(self.props["Color"])), _P._lw(self.props["LineWidth"])
        ls = _text(self.props["LineStyle"])
        shafts, heads = ([], []), ([], [])
        for a, b in self.arrows():
            (x, y), (s, t) = proj(*a)[:2], proj(*b)[:2]
            shafts[0].extend((x, s, math.nan))
            shafts[1].extend((y, t, math.nan))
            u, v = size * (x - s), size * (y - t)
            if u or v:
                heads[0].extend((s + 0.94 * u - 0.34 * v, s, s + 0.94 * u + 0.34 * v, math.nan))
                heads[1].extend((t + 0.94 * v + 0.34 * u, t, t + 0.94 * v - 0.34 * u, math.nan))
        if color and ls != "none" and shafts[0]:
            mx.plot(*shafts, color=color, linestyle=ls, linewidth=width, **({"label": label} if label else {}))
            if heads[0]:
                mx.plot(*heads, color=color, linestyle="-", linewidth=width)
        mk = _P._mpl_marker(_text(self.props["Marker"]))
        P = [proj(*p) for p in zip(*self.data()[0]) if all([math.isfinite(t) for t in p])]
        if mk and P:
            edge, face = self.props["MarkerEdgeColor"], self.props["MarkerFaceColor"]
            edge = color if _istext(edge) else _P._hex(_P._rgbof(edge))
            if self.filled:
                face = edge
            elif _istext(face) and _text(face) == "auto":
                # (the figure's color, the page of the properties says)
                face = _P._hex(_P._rgbof(self.figure().props["Color"])) or "none"
            else:
                face = "none" if _istext(face) else _P._hex(_P._rgbof(face)) or "none"
            mx.plot([p[0] for p in P], [p[1] for p in P], linestyle="none", marker=mk, color=edge or "none", markerfacecolor=face,
                    markersize=_P._f(self.props["MarkerSize"]))


def _add_quiver(ax, xyz, uvw, **props):
    q = Quiver3(ax, **{k + "Data": v for k, v in zip("XYZUVW", list(xyz) + list(uvw))})
    q.props.update(props)
    return q


@bi("quiver3")
def quiver3_(nargout, *args):
    """quiver3([X, Y,] Z, U, V, W[, scale][, LineSpec[, 'filled']], Name, Value, ...): an arrow (U, V, W) at each
    (X, Y, Z), scaled to the points' spacing unless scale is 0 or 'off'"""
    fname = "quiver3"
    ax, args = _axes(args)
    nums, rest = _numbers(args, fname)
    scale, spec, filled = None, None, False
    if rest and _text(rest[0]).lower() == "off":
        rest.pop(0)
        scale = 0.0
    elif len(nums) in (5, 7):
        scale = _m._real_scalar(nums.pop(), "scale")
        if scale < 0:
            raise _err("quiver3: the scale must not be negative.")
    _count(nums, (4, 6), fname)
    if rest and _P._islinespec(rest[0]):
        spec = _text(rest.pop(0))
    if rest and _istext(rest[0]) and _text(rest[0]).lower() == "filled":
        rest.pop(0)
        filled = True
    props = _pairs(rest, fname)
    Z, U, V, W = nums[-4:]
    d = _dims(U)
    if any(_dims(a) != d for a in (V, W)):
        raise _err("quiver3: U, V and W must be the same size.")
    vector = _m._isvec(U) or _numel(U) == 1
    if len(nums) == 4:
        if _dims(Z) != d:
            raise _err("quiver3: Z, U, V and W must be the same size.")
        if len(d) > 2:
            raise _err("quiver3: Z must be a vector or a matrix.")
        if vector:
            X, Y = _like(np.arange(1.0, _numel(Z) + 1), Z), _like(np.ones(_numel(Z)), Z)
        else:
            X, Y = _grid(np.arange(1.0, d[1] + 1), np.arange(1.0, d[0] + 1))
    else:
        X, Y = nums[:2]
        if vector:
            # (vectors: a row and a column go together, element by element)
            if any(_numel(a) != _numel(U) or not (_m._isvec(a) or _numel(a) == 1) for a in (X, Y, Z)):
                raise _err("quiver3: X, Y, Z, U, V and W must be the same size.")
        else:
            if _m._isvec(X) and _m._isvec(Y) and len(d) == 2 and d == (_numel(Y), _numel(X)):
                X, Y = _grid(np.array(_P._vec(X)), np.array(_P._vec(Y)))
            if any(_dims(a) != d for a in (X, Y, Z)):
                raise _err("quiver3: the arrays must be the same size, or X and Y vectors of as many elements as the others have "
                           "columns and rows.")
    ax = ax or _P.gca()
    view3 = not ax.holding()
    ax.newplot()
    if view3:
        ax.props["View"] = np.array([[-37.5], [30.0]])
    color, ls, marker = _P._linespec(spec) if spec else (None, None, None)
    q = _add_quiver(ax, [_m.cp(a) for a in (X, Y, Z)], [_m.cp(a) for a in (U, V, W)],
                    Color=_P._rgb_value(color or ax.next_color()), LineStyle=_m.Char(ls or "-"))
    if marker:
        # (a LineSpec's marker takes the heads' place)
        q.props["Marker"], q.props["ShowArrowHead"] = _m.Char(marker), _m.Char("off")
        q.filled = filled
    if scale is not None:
        if scale:
            q.props["AutoScaleFactor"] = scale
        else:
            q.props["AutoScale"] = _m.Char("off")
    _P._make(q, props)
    return q if nargout else _m.NOVAL


def _like(v, shape_of):
    """the vector v as a row or a column, as shape_of is"""
    return _m._unmat(v.reshape(1, -1) if _dims(shape_of)[0] == 1 else v.reshape(-1, 1))


def _grid(x, y):
    X, Y = np.meshgrid(x, y)
    return _m._unmat(X), _m._unmat(Y)


_SIDES = 12


def _cones(xyz, uvw):
    """(faces, vertices) of cones with their bases' centers at xyz and their tips at xyz + uvw: a ring of 12 points, the
    base's center and the tip each, the ring's radius 0.15 of the length"""
    F, V = [], []
    ring = [(math.cos(2 * math.pi * k / _SIDES), math.sin(2 * math.pi * k / _SIDES)) for k in range(_SIDES)]
    for p, v in zip(zip(*xyz), zip(*uvw)):
        t = _unit(v)
        r = 0.15 * math.sqrt(sum([c * c for c in v]))
        e = _unit(_cross(t, (0.0, 0.0, 1.0) if abs(t[2]) < 0.9 else (1.0, 0.0, 0.0)))
        g = _cross(t, e)
        k0 = len(V) + 1
        V.extend([[p[i] + r * (c * e[i] + s * g[i]) for i in range(3)] for c, s in ring])
        V.append(list(p))
        V.append([a + b for a, b in zip(p, v)])
        for k in range(_SIDES):
            a, b = k0 + k, k0 + (k + 1) % _SIDES
            # (each wound so that its normal points out of the cone)
            F.append([a, b, k0 + _SIDES + 1])
            F.append([b, a, k0 + _SIDES])
    return F, V


@bi("coneplot")
def coneplot_(nargout, *args):
    """coneplot([X, Y, Z,] U, V, W, Cx, Cy, Cz[, s][, colors][, 'quiver'][, method]), coneplot(X, Y, Z, U, V, W[, s]
    [, colors], 'nointerp'): a cone (or an arrow) along the field at each point, its base there; one patch"""
    import _matlab_numeric as _mn
    fname = "coneplot"
    ax, args = _axes(args)
    nums, rest = _numbers([a for a in args if not _istext(a)], fname)
    arrows = plain = False
    method = "linear"
    for a in args:
        if _istext(a):
            t = _text(a).lower()
            if t == "quiver":
                arrows = True
            elif t == "nointerp":
                plain = True
            else:
                method = _mn.interp_method(a, fname)
    base = 6 if plain or len(nums) < 9 else 9
    if len(nums) < base:
        raise _err("Not enough input arguments.")
    s, colors = None, None
    for a in nums[base:]:
        if _numel(a) == 1 and s is None:
            s = _m._real_scalar(a, "scale factor")
            if s < 0:
                raise _err("coneplot: the scale factor must not be negative.")
        elif _numel(a) != 1 and colors is None:
            colors = a
        else:
            raise _err("Too many input arguments.")
    nums = nums[:base]
    F = nums[-3:] if plain else nums[-6:-3]
    if any(_dims(a) != _dims(F[0]) for a in F):
        raise _err("coneplot: U, V and W must be the same size.")
    if colors is not None:
        if arrows:
            raise _err("coneplot: 'quiver' draws arrows of one color and takes no color array.")
        if _dims(colors) != _dims(F[0]):
            raise _err("coneplot: the color array must be the same size as U, V and W.")
    if plain:
        if any(_dims(a) != _dims(F[0]) for a in nums[:3]):
            raise _err("coneplot: X, Y, Z, U, V and W must be the same size.")
        C = [_P._vec(a) for a in nums[:3]]
        D = [_P._vec(a) for a in F]
        col = None if colors is None else _P._vec(colors)
    else:
        if len(_dims(F[0])) != 3:
            raise _err("coneplot: U, V and W must be 3-D arrays.")
        C = _together(nums[-3:], fname, "the cones' positions")
        q = [np.array(c, dtype=float) for c in C]

        def at(A):
            x, y, z, V, _ = _mn.volume_args(nums[:-6] + [A, 0.0, 0.0, 0.0], fname)
            return _mn.interp_volume(x, y, z, V, q[0], q[1], q[2], method).tolist()
        D = [at(a) for a in F]
        col = None if colors is None else at(colors)
    keep = [k for k in range(len(C[0])) if all([math.isfinite(t[k]) for t in C + D]) and any([t[k] for t in D])]
    C, D = [[t[k] for k in keep] for t in C], [[t[k] for k in keep] for t in D]
    ax = ax or _P.gca()
    if arrows:
        q = _add_quiver(ax, map(_P._colvec, C), map(_P._colvec, D), Color=_P._rgb_value(ax.next_color()))
        q.dim = 3
        if s == 0:
            q.props["AutoScale"] = _m.Char("off")
        else:
            q.props["AutoScaleFactor"] = 1.0 if s is None else s
        q.touch()
        return q if nargout else _m.NOVAL
    if s != 0:
        k = (1.0 if s is None else s) * _fit(C, D, 3)
        D = [[k * t for t in v] for v in D]
    p = _P.Patch(ax)
    if keep:
        F, V = _cones(C, D)
        p.mset("Faces", _m._unmat(np.array(F, dtype=float)))
        p.mset("Vertices", _m._unmat(np.array(V, dtype=float)))
        if col is not None:
            p.props["FaceVertexCData"] = _m._unmat(np.array([[col[k]] for k in keep for _ in range(_SIDES + 2)], dtype=float))
            p.props["FaceColor"] = _m.Char("flat")
    return p if nargout else _m.NOVAL
