"""Animations: animatedline, addpoints, getpoints, clearpoints, comet, comet3, getframe, frame2im, im2frame and movie
(lib/_matlab_fn/__init__.py: a file for each area, loaded at its first call).

Written from the functions' documentation pages.  Sagebrush shows an animation's last picture only: drawnow leaves a
figure with an animated line, or one that getframe has captured, for the end of the program or cell
(lib/_matlab_plot.py flush), and movie shows the last frame it would play.

A frame is the figure's own drawing as pixels, one for each pixel of its Position.  What the pages leave open and is
Sagebrush's choice: the color of a comet's head, the rounding of getframe's rectangle to whole pixels, and that a frame
is never scaled by movie."""

import math

import numpy as np

import _matlab as _m
import _matlab_plot as _p
from _matlab import _err
from _matlab_fn import bi, bs


# ------------------------------------------------------------------ animated lines

class _Points(dict):
    """an animated line's properties: its points aren't among them (getpoints gives them), but the drawing, which asks
    for a line's XData, YData and ZData, gets them"""
    pts = ()

    def __missing__(self, k):
        if k in ("XData", "YData", "ZData"):
            v = self.pts["XYZ".index(k[0])]
            return _p._colvec(v) if v else np.zeros((0, 0))
        raise KeyError(k)


class AnimatedLine(_p.Line):
    _mclass = "matlab.graphics.animation.AnimatedLine"
    TYPE = "animatedline"

    def __init__(self, parent, **props):
        # (lists that grow: a point at a time costs the same however many there are)
        self.pts = ([], [], [])
        _p.Line.__init__(self, parent, **props)
        self.figure().animated = True

    def defaults(self):
        d = _p.Line.defaults(self)
        for k in ("XData", "YData", "ZData"):
            del d[k]
        d["MaximumNumPoints"] = 1000000.0
        return d

    def reset_props(self):
        if type(self.props) is not _Points:
            self.props = _Points()
            self.props.pts = self.pts
        _p.Line.reset_props(self)

    def copied(self):
        p = _Points(self.props)
        p.pts, self.props = self.pts, p
        self.figure().animated = True

    def mset(self, name, value):
        if name.lower() in ("xdata", "ydata", "zdata"):
            raise _err("Unrecognized property '%s' for class '%s'." % (name, self._mclass), "MATLAB:class:InvalidProperty")
        _p.Line.mset(self, name, value)

    def set_prop(self, k, value):
        if k == "MaximumNumPoints":
            v = _p._f(value) if _m._isnumlike(value) and not _m._istext(value) and _m._numel(value) == 1 else math.nan
            if not v > 0 or v != math.inf and v != math.floor(v):
                raise _err("MaximumNumPoints must be a positive whole number or Inf.")
            self.props[k] = v
            self.trim()
            return
        _p.Line.set_prop(self, k, value)

    def extent(self, axis):
        v = [x for x in self.pts["xyz".index(axis.lower())] if x - x == 0]
        return (min(v), max(v)) if v else None

    def trim(self):
        """only the newest MaximumNumPoints points are kept"""
        most = self.props["MaximumNumPoints"]
        if len(self.pts[0]) > most:
            for v in self.pts:
                if v:
                    del v[:len(v) - int(most)]

    def add(self, xyz):
        x, y, z = self.pts
        if x and xyz[0] and bool(z) != (len(xyz) == 3):
            raise _err("addpoints: points with and without z in one animated line are not supported in Sagebrush.")
        for v, new in zip(self.pts, xyz):
            v.extend(new)
        self.trim()
        self.touch()


def _coords(fname, args):
    """x and y, or x, y and z, as lists of floats of one length"""
    out = []
    for v, k in zip(args, "xyz"):
        if type(v) is float:
            out.append([v])
            continue
        c = _m.class_(v)
        if c in ("datetime", "duration"):
            raise _err("%s: datetime and duration coordinates are not supported in Sagebrush." % fname)
        if not _m._isnumlike(v) or c in ("char", "logical") or _m._arr(v).dtype.kind == "c":
            raise _err("%s: %s must be real numbers." % (fname, k))
        d = _m._dims(v)
        if _m._numel(v) and (len(d) > 2 or min(d) != 1):
            raise _err("%s: %s must be a scalar or a vector." % (fname, k))
        out.append(_p._vec(v))
    if len(set(map(len, out))) > 1:
        raise _err("%s: the coordinates must have the same length." % fname)
    return out


def _line(fname, an):
    if not isinstance(an, AnimatedLine):
        raise _err("%s: the first argument must be an animated line." % fname)
    an.check_valid()
    return an


@bi("animatedline")
def animatedline_(nargout, *args):
    """an = animatedline(ax, x, y, z, Name, Value): a line added to the axes, whose points addpoints adds"""
    n = next((i for i, a in enumerate(args) if _m._istext(a)), len(args))
    pairs = args[n:]
    if len(pairs) % 2 or not all(_m._istext(a) for a in pairs[::2]):
        raise _err("animatedline: the properties must be pairs of a name and a value.")
    ax = None
    pos = list(args[:n])
    if pos and isinstance(pos[0], _p.GObj):
        ax = pos.pop(0)
    props = {}
    for k, v in zip(pairs[::2], pairs[1::2]):
        if _m._text(k).lower() == "parent":
            ax = v
        else:
            props[_m._text(k)] = v
    if ax is not None and not isinstance(ax, _p.Axes):
        raise _err("animatedline: the parent must be an axes.")
    if len(pos) not in (0, 2, 3):
        raise _err("animatedline: give x and y, or x, y and z.")
    xyz = _coords("animatedline", pos)
    if ax is None:
        ax = _p.gca()
    ax.check_valid()
    an = AnimatedLine(ax)
    try:
        _p._apply(an, props)
        if xyz:
            an.add(xyz)
    except _m.MatlabError:
        an.delete()
        raise
    if not an.fixed_color:
        an.props["Color"] = _p._rgb_value(ax.next_color())
        an.color_at = ax.color_index - 1
    _p._callback(an, "CreateFcn")
    return an if nargout else _m.NOVAL


@bs("addpoints")
def addpoints_(an, x, y, *z):
    """addpoints(an, x, y, z): the points after those the line has"""
    if len(z) > 1:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    _line("addpoints", an).add(_coords("addpoints", (x, y) + z))


@bi("getpoints")
def getpoints_(nargout, an):
    """[x, y, z] = getpoints(an): the line's points as rows; z is zeros for a line without z"""
    if nargout > 3:
        raise _err("Too many output arguments.", "MATLAB:TooManyOutputs")
    x, y, z = _line("getpoints", an).pts
    out = [_m._box(np.array(v, dtype=np.float64).reshape((len(x), 1))) for v in (x, y, z or [0.0] * len(x))]
    return out[:nargout] if nargout > 1 else out[0]


@bs("clearpoints")
def clearpoints_(an):
    """clearpoints(an): the line keeps its properties and has no points"""
    for v in _line("clearpoints", an).pts:
        del v[:]
    an.touch()


# ------------------------------------------------------------------ comets

def _comet(fname, args, k):
    """the picture a comet ends with: the tail through every point (an animated line) and the head at the last one"""
    args = list(args)
    ax = args.pop(0) if args and isinstance(args[0], _p.Axes) else None
    if ax is not None:
        ax.check_valid()
    if len(args) not in (1, k, k + 1):
        raise _err("%s: give %s, or %s, and then the body's length." % (fname, "xyz"[k - 1], ", ".join("xyz"[:k])))
    if len(args) == k + 1:
        p = args.pop()
        p = _p._f(p) if _m._isnumlike(p) and not _m._istext(p) and _m._numel(p) == 1 else math.nan
        if not 0 <= p < 1:
            raise _err("%s: the body's length must be a scalar of at least 0 and less than 1." % fname)
    xyz = _coords(fname, args)
    n = len(xyz[0])
    if not n:
        raise _err("%s: there are no points." % fname)
    if len(xyz) == 1:
        xyz = [[float(i) for i in range(1, n + 1)]] * (k - 1) + xyz
    ax = ax or _p.gca()
    hold = ax.holding()
    ax.newplot()
    if k == 3 and not hold:
        ax.props["View"] = np.array([[-37.5], [30.0]])
    tail = AnimatedLine(ax, MaximumNumPoints=math.inf, Color=_p._rgb_value(ax.next_color()))
    tail.color_at = ax.color_index - 1
    tail.add(xyz)
    head = _p.Line(ax, Color=_p._rgb_value(ax.next_color()), LineStyle=_m.Char("none"), Marker=_m.Char("o"),
                   **{c + "Data": _p._colvec(v[-1:]) for c, v in zip("XYZ", xyz)})
    head.color_at = ax.color_index - 1


@bs("comet")
def comet_(*args):
    """comet(ax, x, y, p): the tail and head a comet through the points ends with"""
    _comet("comet", args, 2)


@bs("comet3")
def comet3_(*args):
    """comet3(ax, x, y, z, p): the tail and head a comet through the points in space ends with"""
    _comet("comet3", args, 3)


# ------------------------------------------------------------------ frames

def _numbers(v, n):
    """v's n elements as floats, all finite; None when it isn't that"""
    if not _m._isnumlike(v) or _m._istext(v) or _m._numel(v) != n or _m._arr(v).dtype.kind == "c":
        return None
    out = _p._vec(v)
    return out if all(math.isfinite(t) for t in out) else None


class _Fixed:
    """a drawn figure whose SVG has the figure's size, also with a legend that reaches past it"""

    def __init__(self, mfig):
        self.mfig = mfig

    def _svg(self):
        return self.mfig._svg(grow=False)


def _pixels(fig, ax):
    """the figure's pixels, (height, width, 3), and the box of the axes ax in them, [left bottom width height]"""
    from _graphics import svg_png
    import _sbraster
    w, h = _p._fig_size(fig)
    moved = []
    try:
        if ax is not None:
            # (the axes at the Position they report, so that a rectangle worked out from it fits)
            for a in fig.axes():
                if not getattr(a, "manual_pos", None):
                    moved.append((a, "manual_pos" in a.__dict__, a.__dict__.get("manual_pos"),
                                  _p._normalized(a.position(), _m._text(a.props["Units"]).lower(), fig)))
            for a, _, _, at in moved:
                a.manual_pos = at
        mfig = _p.render(fig)
        svg = _p.figure_svg(fig, _Fixed(mfig))
        box = None
        if ax is not None:
            b = mfig._drawn_for[id(ax)].get_position().bounds
            box = [float(b[0]) * w, float(b[1]) * h, float(b[2]) * w, float(b[3]) * h]
    finally:
        for a, had, old, _ in moved:
            if had:
                a.manual_pos = old
            else:
                a.__dict__.pop("manual_pos", None)
    try:
        width, height, ch, raw = _sbraster.decode(svg_png(svg, strict=True))
    except (NotImplementedError, ValueError) as e:
        raise _err("getframe: this figure is not supported in Sagebrush: %s" % e)
    a = np.frombuffer(raw, dtype=np.float32).reshape((height, width, ch))
    return ((a if ch >= 3 else np.repeat(a[:, :, :1], 3, axis=2))[:, :, :3] * 255 + 0.5).astype(np.uint8), box


def _frame(cdata, cmap):
    return _m.Struct([{"cdata": cdata, "colormap": cmap}], (1, 1), ["cdata", "colormap"])


@bs("getframe")
def getframe_(*args):
    """F = getframe(ax or fig, rect): the pixels of an axes' box, of a figure, or of a rectangle from its corner"""
    args = list(args)
    o = args.pop(0) if args and isinstance(args[0], _m.HandleObj) else None
    if o is not None and not isinstance(o, (_p.Axes, _p.Figure)):
        raise _err("getframe: the first argument must be an axes or a figure.")
    if len(args) > 1:
        raise _err("getframe: give an axes or a figure, and a rectangle.")
    rect = None
    if args:
        rect = _numbers(args[0], 4)
        if rect is None or rect[2] <= 0 or rect[3] <= 0:
            raise _err("getframe: the rectangle must be [left bottom width height] in pixels, with a positive width and height.")
    if o is None:
        o = _p.gca()
    o.check_valid()
    fig = o.figure()
    fig.animated = True
    a, box = _pixels(fig, o if isinstance(o, _p.Axes) else None)
    h, w = a.shape[:2]
    if box is None:
        box = [0.0, 0.0, float(w), float(h)]
    if rect is not None:
        box = [box[0] + rect[0], box[1] + rect[1], rect[2], rect[3]]
    # (whole pixels: the corner and the size rounded)
    l, b, nw, nh = (math.floor(v + 0.5) for v in box)
    if nw < 1 or nh < 1:
        raise _err("getframe: the rectangle has no pixels.")
    if l < 0 or b < 0 or l + nw > w or b + nh > h:
        raise _err("getframe: the rectangle must be inside the figure.")
    a = a[h - b - nh:h - b, l:l + nw]
    return _frame(_m._contig(a.transpose((2, 1, 0))), np.zeros((0, 0)))


def _parts(fname, e):
    """(cdata, colormap) of a frame, a struct element: truecolor with an empty colormap, or indexed with one"""
    if "cdata" not in e or "colormap" not in e:
        raise _err("%s: a frame must have the fields cdata and colormap." % fname)
    c, cmap = e["cdata"], e["colormap"]
    if _m.class_(c) != "uint8" or not _m._numel(c):
        raise _err("%s: a frame's cdata must be a uint8 image." % fname)
    d = _m._dims(c)
    if _m._numel(cmap):
        if len(d) != 2:
            raise _err("%s: a frame with a colormap must have a matrix as its cdata." % fname)
        _check_map(fname, cmap)
    elif len(d) != 3 or d[2] != 3:
        raise _err("%s: a frame without a colormap must have an m-by-n-by-3 cdata." % fname)
    return c, cmap


def _check_map(fname, cmap):
    d = _m._dims(cmap)
    if _m.class_(cmap) != "double" or len(d) != 2 or d[1] != 3 or not d[0] or _m._arr(cmap).dtype.kind == "c" \
            or not all(0 <= v <= 1 for v in _p._vec(cmap)):
        raise _err("%s: the colormap must have three columns of values from 0 to 1." % fname)


@bi("frame2im")
def frame2im_(nargout, F):
    """RGB = frame2im(F), [X, map] = frame2im(F): a frame's image, and its colormap"""
    if type(F) is not _m.Struct or len(F.a) != 1:
        raise _err("frame2im: the argument must be one frame, as getframe or im2frame gives it.")
    if nargout > 2:
        raise _err("Too many output arguments.", "MATLAB:TooManyOutputs")
    c, cmap = _parts("frame2im", F.a[0])
    if nargout < 2 and _m._numel(cmap):
        raise _err("frame2im: one output for a frame with a colormap is not supported in Sagebrush: use [X, map] = frame2im(F).")
    return [_m.cp(c), _m.cp(cmap)] if nargout > 1 else _m.cp(c)


@bs("im2frame")
def im2frame_(X, *cmap):
    """F = im2frame(RGB), F = im2frame(X, map): an image as a movie's frame; without map, the current colormap"""
    if len(cmap) > 1:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    c = _m.class_(X)
    d = _m._dims(X) if c in ("double", "uint8") else ()
    if type(X) is _m.Sparse or not d or not _m._numel(X) or _m._arr(X).dtype.kind == "c" or not (len(d) == 2 or len(d) == 3 and d[2] == 3):
        raise _err("im2frame: the image must be an m-by-n-by-3 or an m-by-n array of class double or uint8.")
    if len(d) == 3:
        if cmap:
            raise _err("im2frame: a truecolor image takes no colormap.")
        if c == "double":
            a = _m._arr(X)
            if not bool(np.all((a >= 0) & (a <= 1))):
                raise _err("im2frame: the values of a double truecolor image must be from 0 to 1.")
            # (as the pages on image types convert one to uint8)
            return _frame(_m._contig(np.floor(a * 255 + 0.5).astype(np.uint8)), np.zeros((0, 0)))
        return _frame(_m.cp(X), np.zeros((0, 0)))
    if c == "double":
        raise _err("im2frame: an indexed image of class double is not supported in Sagebrush: use uint8, whose 0 is the colormap's first row.")
    m = cmap[0] if cmap else _p.call("colormap", 1, [])
    _check_map("im2frame", m)
    if int(np.max(_m._arr(X))) >= _m._dims(m)[0]:
        raise _err("im2frame: the image has an index beyond the colormap's last row.")
    return _frame(_m.cp(X), _m.cp(m))


# ------------------------------------------------------------------ movies

def _last_played(n, count):
    """the number of the frame that movie's n ends with, of count frames"""
    v = _numbers(n, _m._numel(n)) if _m._isnumlike(n) else None
    if not v or v[0] == 0 or any(t != math.floor(t) for t in v):
        raise _err("movie: n must be a whole number of times other than 0, and then the numbers of the frames to play.")
    order = [int(t) for t in v[1:]] or list(range(1, count + 1))
    if min(order) < 1 or max(order) > count:
        raise _err("movie: n has the number of a frame that is not there: the movie has %d." % count)
    # (played forward, and with a negative n each time backward after that)
    return order[0 if v[0] < 0 else -1], order


class _LastFrame:
    """the frame a movie ended with, over its figure when that is next shown (lib/_matlab_plot.py flush): no object of
    the figure's"""

    def __init__(self, h, cdata, cmap, loc):
        self.h, self.cdata, self.cmap, self.loc = h, cdata, cmap, loc

    def view(self, fig):
        """the figure as it is shown, with the frame"""
        h = self.h
        W, H = _p._fig_size(fig)
        # (the box of h, from the figure's lower left corner)
        at = _p._normalized(h.position(), _m._text(h.props["Units"]).lower(), fig) if h is not fig else [0.0, 0.0, 1.0, 1.0]
        x, y, w, t = at[0] * W, at[1] * H, at[2] * W, at[3] * H
        n, m = _m._dims(self.cdata)[:2]
        if self.loc is not None:
            x, y = x + self.loc[0], y + self.loc[1]
        else:
            x, y = x + (w - m) / 2, y + (t - n) / 2
        current = fig.current_axes
        over = _p.Axes(fig)
        try:
            over.props.update(HandleVisibility=_m.Char("off"), Visible=_m.Char("off"), YDir=_m.Char("reverse"))
            over.manual_pos = [x / W, y / H, m / W, n / H]
            if _m._numel(self.cmap):
                over.props["Colormap"] = self.cmap
            _p.Image(over, CData=self.cdata, XData=np.array([[1.0], [float(m)]]), YData=np.array([[1.0], [float(n)]]))
            return _p.FigureView(fig)
        finally:
            over.delete()
            fig.current_axes = current
            fig.dirty = False


@bs("movie")
def movie_(*args):
    """movie(h, M, n, fps, loc): the frame a movie ends with, shown over the axes or figure h; the drawing stays as it is"""
    args = list(args)
    h = args.pop(0) if args and isinstance(args[0], _m.HandleObj) else None
    if h is not None and not isinstance(h, (_p.Axes, _p.Figure)):
        raise _err("movie: the first argument must be an axes, a figure or the frames.")
    if not args:
        raise _err("Not enough input arguments.", "MATLAB:minrhs")
    if len(args) > (3 if h is None else 4):
        raise _err("movie: a location needs the axes or figure first: movie(h, M, n, fps, loc)." if h is None and len(args) == 4 else "Too many input arguments.")
    M = args[0]
    if type(M) is not _m.Struct or not M.a:
        raise _err("movie: the frames must be a struct array, as getframe gives them.")
    last, order = _last_played(args[1] if len(args) > 1 else 1.0, len(M.a))
    if len(args) > 2:
        fps = _numbers(args[2], 1)
        if fps is None or fps[0] <= 0:
            raise _err("movie: the frames per second must be a positive number.")
    loc = None
    if len(args) > 3:
        loc = _numbers(args[3], 4)
        if loc is None:
            raise _err("movie: the location must be [x y 0 0], in pixels.")
    for k in sorted(set(order)):
        _parts("movie", M.a[k - 1])
    if h is None:
        h = _p.gca()
    h.check_valid()
    # (in place of True: whatever changes the figure before it is shown again puts True there, and the frame is gone)
    h.figure().dirty = _LastFrame(h, *_parts("movie", M.a[last - 1]), loc)
