"""mpl_toolkits.mplot3d.axes3d: Axes3D, Matplotlib 3.11.1's 3-D Axes, which fig.add_subplot(projection='3d'),
plt.subplots(subplot_kw={'projection': '3d'}) and plt.axes(projection='3d') make.  plot_surface, plot_wireframe, plot
and scatter, drawn in a box seen from (elev, azim, roll) through Matplotlib's perspective, with the box's back panes,
grid, axis lines, ticks and labels where Matplotlib puts them (the geometry: _proj.py, ported from Matplotlib,
NOTICE.md).  The 2-D Axes' other plotting methods raise NotImplementedError on a 3-D Axes rather than draw in the
projected plane.

Ported from Matplotlib 3.11.1 (matplotlib License, PSF-based; Copyright (c) 2012- Matplotlib Development Team): NOTICE.md."""

import math

from matplotlib import rcParams
from matplotlib.pyplot import Axes, PT, _minor_kept
from _graphics import Primitive, Text, mpl_ticks, _mpl_labels, _mpl_nonsingular, _fmt
from mpl_toolkits.mplot3d import _proj
from mpl_toolkits.mplot3d.art3d import Poly3DCollection, Line3DCollection, Line3D, Path3DCollection, juggle_axes
try:
    from matplotlib import _names
except ImportError:  # (this file under CPython, loaded by path: matplotlib's own package, without _names)
    class _names:
        AXES = ()
try:
    from _not_yet import hint_known as _hint_known
except ImportError:  # (this file under CPython, loaded by path: no hook, the plain AttributeError)
    def _hint_known(what, label, names):
        return None

_AXES = "xyz"


def _lim_float(v):
    """a limit as a float, as Matplotlib's 3-D set_xlim takes it: text refused with its numpy error, a one-element
    array taken"""
    if isinstance(v, (str, bytes)):
        raise TypeError("ufunc 'isinf' not supported for the input types, and the inputs could not be safely coerced "
                        "to any supported types according to the casting rule ''safe''")
    try:
        return float(v)
    except TypeError:
        import numpy as np
        arr = np.asarray(v, dtype=float)
        if arr.size != 1:
            raise
        return float(arr.reshape(-1)[0])
# (the 2-D view a 3-D Axes projects into, Axes3D.set_top_view's: -0.95 / dist to 0.9 / dist)
_VIEW = (-0.095, 0.09)
# (the margin autoscaling adds on each side, Matplotlib 3.9's automargin, 1/48)
_VIEW_MARGIN = 1 / 48

# (what a 3-D Axes doesn't draw yet: each raises NotImplementedError when called)
_NOT_3D = ("bar", "barh", "bar3d", "hist", "hist2d", "fill", "fill_between", "fill_betweenx",
           "contour", "contourf", "imshow", "pcolor", "pcolormesh", "quiver", "streamplot", "step",
           "stem", "stairs", "axhline", "axvline", "axhspan", "axvspan", "axline", "hlines", "vlines", "pie",
           "boxplot", "violinplot", "hexbin", "stackplot", "semilogx", "semilogy", "loglog", "matshow", "spy",
           "text", "annotate", "arrow", "add_patch", "add_line", "add_collection", "tricontour", "tricontourf",
           "tripcolor", "triplot", "plot_trisurf", "text3D", "contour3D", "contourf3D",
           "voxels", "twinx", "twiny", "set_aspect", "set_box_aspect", "invert_xaxis", "invert_yaxis",
           "invert_zaxis", "set_xscale", "set_yscale", "set_zscale", "set_xticklabels", "set_yticklabels",
           "set_zticklabels", "tick_params", "margins", "autoscale", "set_proj_type", "set_xmargin", "set_ymargin",
           "set_zmargin", "set_autoscale_on", "set_autoscalex_on", "set_autoscaley_on", "set_autoscalez_on",
           "set_xbound", "set_ybound", "set_zbound", "set_xinverted", "set_yinverted", "set_zinverted", "set_anchor",
           "set_axisbelow")


def _view_keys(a):
    """a 2-D Axes' view of its a axis, among its options (pyplot's Axes)"""
    return ["_" + a + k for k in ("view", "auto", "stale")]


class _NotIn3D:
    def __init__(self, name):
        self._name = name

    def __call__(self, *args, **kw):
        raise NotImplementedError("Axes3D.%s: Sagebrush's 3-D Axes draws plot_surface, plot_wireframe, plot and "
                                  "scatter so far" % self._name)


def _gray_css(rgba):
    """a gray (r = g = b) over the page as the page's text color at the opacity that gives it on white (so it
    follows a dark theme); another color as it is.  (CSS color, opacity)"""
    r, g, b, a = rgba
    if r == g == b:
        return "currentColor", a * (1 - r)
    return "#%02x%02x%02x" % tuple(int(round(v * 255)) for v in (r, g, b)), a


class _Scene(Primitive):
    """The 3-D Axes, drawn in its 2-D view: unclipped, as Matplotlib's 3-D labels reach past the box. order: its
    _ordered, if known; alone: its panes, grid and axes without its artists, primitives of their own then (_Solid)."""
    kind = "scene3d"
    _z_line = -math.inf  # (under the titles and the legend, whatever their zorder)

    def __init__(self, ax, order=None, alone=False):
        super().__init__(clip=False)
        self.ax, self._order, self._alone = ax, order, alone

    def svg(self, P):
        return self.ax._svg3d(P, self._order, self._alone)

    def describe(self):
        return self.ax._describe3d()


class _Solid(Primitive):
    """An artist of a 3-D Axes by itself, at the zorder it is drawn at among the titles and the legend."""
    kind = "solid3d"

    def __init__(self, ax, art, z):
        super().__init__(clip=False, zorder=z)
        self.ax, self.art = ax, art

    def svg(self, P):
        return self.art._svg(self.ax, P)


class Axes3D(Axes):
    """A 3-D Axes, as Matplotlib 3.11.1's: limits autoscaled with a 5% margin on x and y and none on z, then
    1/48 more on each side; the view from elev 30, azim -60, roll 0 (view_init)."""
    name = "3d"
    # (a missing public attribute: those of lib/matplotlib/_names.py with the wording the 2-D Axes' had before, as
    # this class inherited it; another named as Axes3D's)
    __sagebrush_missing__ = _hint_known("mpl_toolkits.mplot3d.axes3d.Axes3D", "matplotlib's Axes", _names.AXES)

    # (no such property of a 3-D Axes, as Matplotlib's)
    get_frame_on = set_frame_on = None

    def __init__(self, fig, rect, elev=30, azim=-60, roll=0):
        super().__init__(fig, rect)
        # (the view, and the one view_init() goes back to: the constructor's)
        self._view0 = (elev, azim, roll)
        self.elev, self.azim, self.roll = elev, azim, roll
        self._dist = 10
        self._focal_length = 1
        self._box = _proj.box_aspect()
        self._margin = {"x": float(rcParams["axes.xmargin"]), "y": float(rcParams["axes.ymargin"]), "z": 0.0}
        self._square = None
        # (the collections' zorder computed far to near when drawn; False keeps each artist's own, as Matplotlib's)
        self.computed_zorder = True
        for n in _NOT_3D:
            setattr(self, n, _NotIn3D(n))
        self._init3d()

    def _init3d(self):
        """what a new (or cleared) 3-D Axes has: no surfaces, labels or ticks set, and the limits autoscaled from
        Matplotlib's first data limits (xy_dataLim and zz_dataLim: 1/22 to 21/22 on x and y, which their 5% margins
        make 0 to 1, and 0 to 1 on z)"""
        for art in getattr(self, "_art3d", ()):
            art.axes = None
        self._art3d = []
        self._labels3 = {a: "" for a in _AXES}
        # (no z margin, as Matplotlib's clear sets it in perspective; a scatter makes it 0.05)
        self._margin["z"] = 0.0
        # (a label's pad in points, and its Text once it is set)
        self._labelpad = {a: float(rcParams.get("axes.labelpad", 4.0)) for a in _AXES}
        self._labeltexts3 = {}
        self._labelweight = {a: rcParams["axes.labelweight"] for a in _AXES}
        # (the tick labels' weights set, by axis and major (True) or minor)
        self._tickweight3 = {}
        self._grid3 = bool(rcParams.get("axes3d.grid", True))
        # (the panes, grid, axes and their labels drawn: set_axis_off, axis('off') hide them until cla, as
        # Matplotlib's)
        self._axis3don = True
        # (each axis's view limits and autoscaling; the Axes sharing that axis, one list for all of them
        # (sharex, sharey, sharez), which a change with emit reaches, as Matplotlib's)
        self._lim = {a: [0.0, 1.0] for a in _AXES}
        self._autos = {a: [True] for a in _AXES}
        if not hasattr(self, "_shared3"):
            self._shared3 = {a: [self] for a in _AXES}
            # (each axis's ticks set: its major and minor locations ("major", "minor") and their labels by value
            # ("major_labels", "minor_labels"); one dict for the Axes sharing that axis, as Matplotlib's shared Ticker
            # (its locators and formatters), which clearing any of them resets; and the Axes it was shared with)
            self._ticker3 = {a: {} for a in _AXES}
            self._sharer3 = {a: None for a in _AXES}
        for t in self._ticker3.values():
            t.clear()
        self._datalim = {"x": [1 / 22, 21 / 22], "y": [1 / 22, 21 / 22], "z": [0.0, 1.0]}
        sharer = self._sharer3
        self.autoscale_view(scalex=sharer["x"] is None, scaley=sharer["y"] is None, scalez=sharer["z"] is None)
        # (an axis shared with another Axes shared again, as Matplotlib's cla does: that Axes' view, autoscaling and
        # ticks as it has them now, when it has since joined another; the view of the Axes sharing it kept)
        for a in _AXES:
            if sharer[a] is not None:
                self._share3(a, sharer[a])

    def cla(self):
        """Everything drawn taken off, and the labels, ticks and limits as a new 3-D Axes has them; the view kept.
        An Axes that joined another's axis keeps that shared view (and the others keep theirs), as Matplotlib's."""
        kept = {a: [(ax, list(ax._lim[a]), ax._autos[a][0]) for ax in self._shared3[a] if ax is not self]
                for a in _AXES if len(self._shared3[a]) > 1 and self.__dict__.get("_lead3", {}).get(a) is not None}
        # (and a 2-D Axes sharing this follower's axis keeps its view: Matplotlib's cla of a follower shares again
        # with its leader, emit=False)
        kept2 = {a: [(ax, {k: ax._opts.get(k) for k in _view_keys(a)})
                     for ax in {id(g): g for ax3 in self._shared3[a] for g in ax3._group(a)}.values()
                     if ax is not self and not isinstance(ax, Axes3D)]
                 for a in ("x", "y") if self.__dict__.get("_lead3", {}).get(a) is not None}
        super().cla()
        self._init3d()
        for a, axes in kept2.items():
            for ax, opts in axes:
                for k, v in opts.items():
                    if v is None:
                        ax._opts.pop(k, None)
                    else:
                        ax._opts[k] = v
        for a, others in kept.items():
            for ax, lim, auto in others:
                ax._lim[a] = lim
                ax._autos[a][0] = auto
            lead = self._lead3[a]
            self._lim[a] = list(lead._lim[a])
            self._autos[a][0] = lead._autos[a][0]

    clear = cla

    @property
    def axison(self):
        """False, as Matplotlib's: its Axes3D turns the 2-D axes off when made (its own panes and axes are
        _axis3don), and set_axis_on/off, axis('on'/'off') and cla leave that so."""
        return False

    def set_axis_off(self):
        """The panes, grid, axis lines, ticks and labels hidden (the surfaces and title still drawn), as
        Matplotlib's Axes3D.set_axis_off; axis('off') too."""
        self._axis3don = False

    def set_axis_on(self):
        """What set_axis_off hid drawn again, as Matplotlib's; axis('on') too."""
        self._axis3don = True

    def __repr__(self):
        return "<Axes3D: >"

    # (Axes.axis takes and returns the limits of these, as Matplotlib's _axis_names)
    _axis_names = ("x", "y", "z")

    def _axis3_auto(self, tight):
        """axis('auto') and axis('tight'): every axis autoscaled again; 'tight' then autoscaled tight and kept, as
        Matplotlib's"""
        for a in self._axis_names:
            self._autos[a][0] = True
        self.autoscale_view(tight=False)
        if tight:
            self.autoscale_view(tight=True)
            for a in self._axis_names:
                self._autos[a][0] = False

    # the view
    def view_init(self, elev=None, azim=None, roll=None, vertical_axis="z", share=False):
        """The view: elevation and azimuth of the camera in degrees, and its roll; each None is the default
        (30, -60, 0), as Matplotlib's."""
        if vertical_axis != "z":
            raise NotImplementedError("view_init(vertical_axis=%r): Sagebrush's 3-D Axes has a vertical z axis only"
                                      % (vertical_axis,))
        self.elev = self._view0[0] if elev is None else elev
        self.azim = self._view0[1] if azim is None else azim
        self.roll = self._view0[2] if roll is None else roll

    def _lims6(self):
        return tuple(v for a in _AXES for v in self._lim[a])

    def _projection(self):
        return _proj.projection(self._lims6(), self._box, self.elev, self.azim, self.roll, self._dist,
                                self._focal_length)

    def get_proj(self):
        """The projection matrix of the view (4 x 4), as Matplotlib's Axes3D.get_proj."""
        import numpy as np
        return np.array(self._projection(), dtype=float)

    @property
    def M(self):
        return self.get_proj()

    # limits
    @staticmethod
    def _margined(lo, hi):
        d = (hi - lo) * _VIEW_MARGIN
        return [lo - d, hi + d]

    def _set_lim3(self, a, lo, hi, emit, auto, view_margin, kmin, kmax):
        if hi is None and lo is not None and not isinstance(lo, (int, float)) and hasattr(lo, "__len__"):
            lo, hi = lo
        if kmin is not None:
            if lo is not None:
                raise TypeError("Cannot pass both 'left' and 'xmin'" if a == "x" else
                                "Cannot pass both 'bottom' and '%smin'" % a)
            lo = kmin
        if kmax is not None:
            if hi is not None:
                raise TypeError("Cannot pass both 'right' and 'xmax'" if a == "x" else
                                "Cannot pass both 'top' and '%smax'" % a)
            hi = kmax
        cur = self._lim[a]
        lo = cur[0] if lo is None else _lim_float(lo)
        hi = cur[1] if hi is None else _lim_float(hi)
        if lo != lo or hi != hi:
            raise ValueError("Axis limits cannot be NaN or Inf")
        if math.isinf(lo) or math.isinf(hi):
            raise ValueError("Axis limits %s, %s cannot be infinite" % (lo, hi))
        if view_margin is None:
            view_margin = _VIEW_MARGIN if rcParams.get("axes3d.automargin") else 0
        if view_margin > 0:
            d = (hi - lo) * view_margin
            lo, hi = lo - d, hi + d
        if lo == hi:
            import warnings
            warnings.warn("Attempting to set identical low and high %slims makes transformation singular; "
                          "automatically expanding." % a, UserWarning, stacklevel=3)
        # (a range too small for the doubles widened, as Matplotlib's locator's nonsingular; its direction kept)
        rev = lo > hi
        lo, hi = sorted(_mpl_nonsingular(lo, hi, 0.05), reverse=rev)
        self._put_lim(a, lo, hi, emit, auto)
        return (lo, hi)

    def _put_lim(self, a, lo, hi, emit=True, auto=None):
        """axis a's limits, and with emit those of the Axes sharing it (with the autoscaling given), as Matplotlib's
        Axis._set_lim"""
        for ax in (self._shared3[a] if emit else [self]):
            ax._lim[a] = [lo, hi]
            if auto is not None:
                ax._autos[a][0] = bool(auto)
        if emit and a in ("x", "y"):
            # (a 2-D Axes sharing this axis (sharex= a 3-D Axes, of any 3-D Axes of the group) takes the limits too,
            # as Matplotlib's shared axis: one group)
            peers = []
            for ax3 in self._shared3[a]:
                for ax in ax3._group(a):
                    if not isinstance(ax, Axes3D) and ax not in peers:
                        peers.append(ax)
            for ax in peers:
                ax._set_lim(a, lo, hi, auto=None if auto is None else bool(auto), emit=False)

    def set_xlim(self, left=None, right=None, *, emit=True, auto=False, view_margin=None, xmin=None, xmax=None):
        return self._set_lim3("x", left, right, emit, auto, view_margin, xmin, xmax)

    def set_ylim(self, bottom=None, top=None, *, emit=True, auto=False, view_margin=None, ymin=None, ymax=None):
        return self._set_lim3("y", bottom, top, emit, auto, view_margin, ymin, ymax)

    def set_zlim(self, bottom=None, top=None, *, emit=True, auto=False, view_margin=None, zmin=None, zmax=None):
        return self._set_lim3("z", bottom, top, emit, auto, view_margin, zmin, zmax)

    set_xlim3d, set_ylim3d, set_zlim3d = set_xlim, set_ylim, set_zlim

    def get_xlim(self):
        return tuple(self._lim["x"])

    def get_ylim(self):
        return tuple(self._lim["y"])

    def get_zlim(self):
        return tuple(self._lim["z"])

    get_xlim3d, get_ylim3d, get_zlim3d = get_xlim, get_ylim, get_zlim

    def get_xbound(self):
        return tuple(sorted(self._lim["x"]))

    def get_ybound(self):
        return tuple(sorted(self._lim["y"]))

    def get_zbound(self):
        return tuple(sorted(self._lim["z"]))

    def get_w_lims(self):
        return self._lims6()

    def _is_inverted(self, a):
        return bool(self._lim[a][1] < self._lim[a][0])

    def _set_inverted(self, a, inverted):
        self._put_lim(a, *sorted(self._lim[a], reverse=bool(inverted)))

    def _invert(self, a):
        self._set_inverted(a, not self._is_inverted(a))

    def xaxis_inverted(self):
        """Whether the x axis is inverted (its left limit above its right)."""
        return self._is_inverted("x")

    def yaxis_inverted(self):
        """Whether the y axis is inverted."""
        return self._is_inverted("y")

    def zaxis_inverted(self):
        """Whether the z axis is inverted."""
        return self._is_inverted("z")

    def has_data(self):
        return bool(self._art3d)

    def _datalim_update(self, a, vals, ignore):
        # (as Bbox.update_from_data_xy: no points leave the limits as they are; points, none finite, empty them when
        # they are replaced)
        if not len(vals):
            return
        fin = [v for v in vals if math.isfinite(v)]
        if not fin:
            if ignore:
                self._datalim[a] = [math.inf, -math.inf]
            return
        lo, hi = min(fin), max(fin)
        if not ignore:
            lo, hi = min(lo, self._datalim[a][0]), max(hi, self._datalim[a][1])
        self._datalim[a] = [lo, hi]

    def auto_scale_xyz(self, X, Y, Z=None, had_data=None):
        """The data limits widened to these points (replaced by them when had_data is false), then the limits
        autoscaled, as Matplotlib's."""
        xs, ys = _flat(X), _flat(Y)
        if len(xs) == len(ys):
            # (x and y share one box of their finite pairs)
            pairs = [(x, y) for x, y in zip(xs, ys) if math.isfinite(x) and math.isfinite(y)]
            nothing = [math.nan] if xs else []
            self._datalim_update("x", [p[0] for p in pairs] or nothing, not had_data)
            self._datalim_update("y", [p[1] for p in pairs] or nothing, not had_data)
        else:
            self._datalim_update("x", xs, not had_data)
            self._datalim_update("y", ys, not had_data)
        if Z is not None:
            self._datalim_update("z", _flat(Z), not had_data)
        self.autoscale_view()

    def _unstale(self):
        # (a 3-D Axes' limits are made at once: nothing asked for waits for a read or a draw; what a 2-D Axes sharing
        # x or y was asked for, it makes when it is read)
        for a in ("x", "y"):
            for g in self._group(a):
                if isinstance(g, Axes3D):
                    g._opts["_" + a + "stale"] = False

    def autoscale_view(self, tight=None, scalex=True, scaley=True, scalez=True):
        for a, on in (("x", scalex), ("y", scaley), ("z", scalez)):
            if not on or not self._autos[a][0]:
                continue
            v0, v1 = self._datalim[a]
            v0, v1 = _mpl_nonsingular(v0, v1, 0.05)
            m = self._margin[a]
            if m > 0:
                d = (v1 - v0) * m
                if not math.isfinite(d):
                    d = 0
                v0, v1 = v0 - d, v1 + d
            if not tight:
                v0, v1 = _mpl_nonsingular(v0, v1, 0.001)
                if rcParams.get("axes.autolimit_mode") == "round_numbers" and self._ticker3[a].get("major") is None:
                    # (out to the outer ticks, as Matplotlib's AutoLocator's view_limits; ticks set (a FixedLocator)
                    # round nothing, as its view_limits)
                    t = mpl_ticks(v0, v1, self._nbins3(), three_d=True, round_numbers=True)
                    v0, v1 = t[0], t[-1]
            lo, hi = self._margined(v0, v1)
            # (a decreasing axis stays decreasing, as Matplotlib's set_xbound keeps it)
            if self._lim[a][0] > self._lim[a][1]:
                lo, hi = hi, lo
            self._put_lim(a, lo, hi)

    def get_autoscalex_on(self):
        return self._autos["x"][0]

    def get_autoscaley_on(self):
        return self._autos["y"][0]

    def get_autoscalez_on(self):
        return self._autos["z"][0]

    def _share3(self, a, other):
        if not isinstance(other, Axes3D):
            raise TypeError("a 3-D Axes shares its %s axis with another 3-D Axes, not %s" % (a, type(other).__name__))
        lead = self.__dict__.get("_lead3", {}).get(a)
        if lead is not None and lead is not other:
            raise ValueError("%s-axis is already shared" % a)
        if self._shared3[a] is other._shared3[a]:
            # (sharing again: the other's view and autoscaling taken again, as Matplotlib's sharex sets them)
            if other is not self:
                self._lim[a] = list(other._lim[a])
                self._autos[a] = [other._autos[a][0]]
                # (and its ticks and tick labels)
                self._ticker3[a] = other._ticker3[a]
                self._sharer3[a] = other
            return
        # (it takes the other's view and autoscaling, as Matplotlib's sharex; the Axes that had joined it come along,
        # one group, as Matplotlib's Grouper joins them)
        self._lim[a] = list(other._lim[a])
        self._autos[a] = [other._autos[a][0]]
        # (and its ticks and tick labels, set or set later on any of them; the Axes already sharing this one join
        # the other's limits, as Matplotlib's grouper joins them, and keep their ticks until cleared)
        self._ticker3[a] = other._ticker3[a]
        self._sharer3[a] = other
        group = other._shared3[a]
        for ax in list(self._shared3[a]):
            if ax not in group:
                group.append(ax)
            ax._shared3[a] = group
        self.__dict__.setdefault("_lead3", {})[a] = other

    def sharex(self, other):
        self._share3("x", other)

    def sharey(self, other):
        self._share3("y", other)

    def sharez(self, other):
        self._share3("z", other)

    def get_xmargin(self):
        return self._margin["x"]

    def get_ymargin(self):
        return self._margin["y"]

    def get_zmargin(self):
        return self._margin["z"]

    def get_box_aspect(self):
        """The lengths of the box's x, y and z sides, as drawn."""
        import numpy as np
        return np.array(self._box, dtype=float)

    # ticks and labels
    def _box_in(self):
        """the Axes' box in inches: square once drawn or its position read (as Matplotlib's apply_aspect makes it), else
        as placed"""
        W, H = self.figure._size
        b = self._square if self._square is not None else self._place()
        return b.width * W, b.height * H

    def _ticks3(self, a):
        fixed = self._ticker3[a].get("major")
        if fixed is not None:
            return list(fixed)
        lo, hi = sorted(self._lim[a])
        return mpl_ticks(lo, hi, self._nbins3(), three_d=True)

    def _nbins3(self):
        # (MaxNLocator's 'auto' bins: the Axes' width in points over 3 tick labels' size, at most 9; an x axis's
        # tick space for all three axes, as Matplotlib's 3-D axes are)
        w_in = self._box_in()[0]
        size = self._style["_sizes"]["tick_size"] / PT
        return min(9, max(1, int(math.floor(w_in * 72 / (size * 3))))) if size > 0 else 9

    def _minor3(self, a):
        """the minor ticks set, but those at a major tick, as Matplotlib's get_minorticklocs: (location, key)"""
        lo, hi = self._lim[a]
        t, major = self._ticker3[a], self._ticks3(a)
        return [(v, k) for v, k in zip(t.get("minor", []), t.get("minor_keys", [])) if _minor_kept([v], major, lo, hi, False)]

    def _get_ticks3(self, a, minor):
        import numpy as np
        if minor:
            return np.array([v for v, _ in self._minor3(a)], dtype=float)
        return np.array(self._ticks3(a), dtype=float)

    def get_xticks(self, *, minor=False):
        return self._get_ticks3("x", minor)

    def get_yticks(self, *, minor=False):
        return self._get_ticks3("y", minor)

    def get_zticks(self, *, minor=False):
        return self._get_ticks3("z", minor)

    def _set_tick_weight(self, a, minor, weight):
        self._tickweight3[a, not minor] = weight

    def _set_ticks3(self, a, ticks, labels, minor, kw=None):
        """fixed ticks (and their labels), major or minor apart, as Matplotlib's set_ticks: the view widened to
        take them in (never narrowed)"""
        raw = ticks.tolist() if hasattr(ticks, "tolist") else list(ticks)
        locs = [float(v) for v in raw]
        # (the locations as Matplotlib's array of them holds them, which the labels are keyed by: integers when all
        # are, exact beyond 2**53, else floats)
        keys = [v.__index__() for v in raw] if all(hasattr(v, "__index__") for v in raw) else locs
        if labels is not None:
            labels = [str(s) for s in labels]
            if len(labels) != len(locs):
                raise ValueError("The number of FixedLocator locations (%d), usually from a call to set_ticks, does "
                                 "not match the number of labels (%d)." % (len(locs), len(labels)))
            from matplotlib.text import _weight_arg
            # (fontdict's properties over the keywords, as Matplotlib's)
            given, weight = _weight_arg(None, {**(kw or {}), **((kw or {}).get("fontdict") or {})}, update=False)
            if given:
                self._set_tick_weight(a, minor, weight)
        t = self._ticker3[a]
        which = "minor" if minor else "major"
        t[which], t[which + "_keys"] = locs, keys
        if labels is not None:
            # (labels by value, the last for a location given twice; kept for the locations set later without labels,
            # the others unlabeled, as Matplotlib 3.11's formatter)
            t[which + "_labels"] = dict(zip(keys, labels))
        if locs:
            # (each Axes sharing the axis, 3-D or 2-D, its own view widened to take the ticks in, as Matplotlib's
            # set_ticks calls set_view_interval on every shared axis: a view that holds them already is kept)
            t0, t1 = min(locs), max(locs)
            peers = [] if a not in ("x", "y") else [
                ax for ax3 in self._shared3[a] for ax in ax3._group(a) if not isinstance(ax, Axes3D)]
            for ax in list(self._shared3[a]) + [p for i, p in enumerate(peers) if p not in peers[:i]]:
                if isinstance(ax, Axes3D):
                    lo, hi = ax._lim[a]
                else:
                    lo, hi = ax._xlim() if a == "x" else ax._ylim()
                new = (min(t0, lo), max(t1, hi)) if lo < hi else (max(t1, lo), min(t0, hi))
                if new == (lo, hi):
                    continue
                if isinstance(ax, Axes3D):
                    ax._lim[a] = list(new)
                else:
                    ax._set_lim(a, *new, auto=None, emit=False)

    def set_xticks(self, ticks, labels=None, *, minor=False, **kw):
        self._set_ticks3("x", ticks, labels, minor, kw)

    def set_yticks(self, ticks, labels=None, *, minor=False, **kw):
        self._set_ticks3("y", ticks, labels, minor, kw)

    def set_zticks(self, ticks, labels=None, *, minor=False, **kw):
        self._set_ticks3("z", ticks, labels, minor, kw)

    def _offset_text(self, a):
        """the offset text of axis a's tick labels, as Matplotlib's ScalarFormatter gives it ('+1e12', '1e\u221210',
        ''); none with labels set"""
        if self._ticker3[a].get("major_labels") is not None:
            return ""
        from _graphics import _mpl_scalar_format
        lo, hi = sorted(self._lim[a])
        return _mpl_scalar_format(self._ticks3(a), lo, hi)[1]

    def _tick_labels(self, a, locs):
        fixed = self._ticker3[a].get("major_labels")
        if fixed is not None:
            return [fixed.get(k, "") for k in self._ticker3[a]["major_keys"]]
        lo, hi = sorted(self._lim[a])
        return _mpl_labels(locs, lo, hi)

    def _set_label3(self, a, label, labelpad, kw, fontdict=None):
        # (None clears it, as Matplotlib's; labelpad in points; the label's Text back, its properties those given)
        from matplotlib.text import Text as Text_, _font_size, _set_props, _weight_arg
        from matplotlib.pyplot import _OWN_TEXT, _label_loc, _text_size_arg
        sized, size = _text_size_arg(fontdict, kw)
        # (x and y take loc, as Axes.set_xlabel and set_ylabel do; z has none)
        place = None if a == "z" else _label_loc(a, kw)
        self._labels3[a] = "" if label is None else str(label)
        if labelpad is not None:
            self._labelpad[a] = float(labelpad)
        t = self._labeltexts3.get(a)
        if t is None:
            names = self._labels3
            t = self._labeltexts3[a] = Text_._bound(lambda: names[a], lambda s: names.__setitem__(a, s), own=_OWN_TEXT)
            t._size, t._ha, t._va = _font_size(rcParams["axes.labelsize"]), "center", "top"
            t._x, t._y, t._weight, t._color = 0.5, 0.5 if a == "y" else 0, self._labelweight[a], rcParams["axes.labelcolor"]
        if sized:
            t._size = _font_size(size)
        given, weight = _weight_arg(fontdict, kw)
        if given:
            self._labelweight[a] = t._weight = weight
        for d in (fontdict, {k: v for k, v in kw.items() if a == "z" or k != "loc"}):
            if isinstance(d, dict):
                _set_props(t, d, "'Text' object has no property %r")
        if place is not None:
            setattr(t, "_" + a, place[0])
            t._ha = place[1]
        return t

    def _visible_ticks(self, a):
        """the ticks drawn on axis a, (location, label, major): the major ticks and the minor ones set (unlabeled
        unless given labels) within the limits, as Matplotlib's _update_ticks"""
        locs = self._ticks3(a)
        lo, hi = sorted(self._lim[a])
        tol = 1e-10 * (hi - lo)
        labels = self._tick_labels(a, locs)
        mlocs, mlabels = self._minor3(a), self._ticker3[a].get("minor_labels", {})
        both = [(v, s, True) for v, s in zip(locs, labels)] + [(v, mlabels.get(k, ""), False) for v, k in mlocs]
        return [t for t in both if lo - tol <= t[0] <= hi + tol]

    def _ticklabels3(self, a, minor):
        from matplotlib._axes_geometry import TickText
        return [TickText(v, s, 0, "x" if a != "y" else "y") for v, s, major in self._visible_ticks(a) if major != minor]

    def get_xticklabels(self, minor=False, which=None):
        return self._ticklabels3("x", minor)

    def get_yticklabels(self, minor=False, which=None):
        return self._ticklabels3("y", minor)

    def get_zticklabels(self, minor=False, which=None):
        return self._ticklabels3("z", minor)

    def set_xlabel(self, xlabel, fontdict=None, labelpad=None, **kw):
        return self._set_label3("x", xlabel, labelpad, kw, fontdict)

    def set_ylabel(self, ylabel, fontdict=None, labelpad=None, **kw):
        return self._set_label3("y", ylabel, labelpad, kw, fontdict)

    def set_zlabel(self, zlabel, fontdict=None, labelpad=None, **kw):
        return self._set_label3("z", zlabel, labelpad, kw, fontdict)

    def get_xlabel(self):
        return self._labels3["x"]

    def get_ylabel(self):
        return self._labels3["y"]

    def get_zlabel(self):
        return self._labels3["z"]

    def grid(self, visible=True, **kw):
        """the box's grid lines shown or not (rcParams['axes3d.grid'], on by default)"""
        self._grid3 = bool(visible)

    # plotting
    def _legend_handles(self):
        """The artists a legend can show, as Matplotlib's 3-D Axes: each surface (a patch of its first face color),
        wireframe and line (a line) and scatter (its points), in the order they were added, but those labelled
        '_nolegend_' (which a legend of labels alone skips too, as Matplotlib's); [(primitive, label)], the label None
        for none."""
        return [(art._prim, art.get_label() or None) for art in self._art3d if art.get_label() != "_nolegend_"]

    def _add3d(self, art):
        art.axes = self
        self._art3d.append(art)
        return art

    def _own_data(self, t):
        # (a 3-D artist is drawn by its Axes' data alone: another transform refused by name, not dropped)
        if self._placing(t) is not None:
            raise NotImplementedError("transform=: Sagebrush's 3-D Axes draws by its own transData only")

    def _moved(self, prims, t):
        self._own_data(t)

    def _take2d(self, prim):
        """a primitive the 2-D Axes' plot or scatter made, taken off the 2-D drawing (a 3-D artist draws it)"""
        if prim in self._prims:
            self._prims.remove(prim)

    def plot(self, xs, ys, *args, zdir="z", axlim_clip=False, **kwargs):
        """Lines through the points (xs, ys, zs), zs one value for all of them or one each (the third positional
        argument, or zs=; 0 by default), zdir the axis zs is along; a format string and the keywords as the 2-D
        plot's, as Matplotlib's.  Returns the list of Line3D made; the limits autoscaled to the points."""
        import numpy as np
        if "transform" in kwargs:
            self._own_data(kwargs["transform"])
        had_data = self.has_data()
        # (zs positional unless the argument is a format string, as Matplotlib's)
        if args and not isinstance(args[0], str):
            zs, *args = args
            if "zs" in kwargs:
                raise TypeError("plot() for multiple values for argument 'zs'")
        else:
            zs = kwargs.pop("zs", 0)
        # (copies: an array changed later doesn't move the line, as Matplotlib's)
        xs, ys, zs = (a.ravel().copy() for a in np.broadcast_arrays(np.asarray(xs), np.asarray(ys), np.asarray(zs)))
        lines = Axes.plot(self, xs, ys, *args, **kwargs)
        for k, line in enumerate(lines):
            self._take2d(line._prim)
            # (its label unless given, '_child<n>', n the artists the Axes holds, as Matplotlib's add_line)
            line._spec()["child_label"] = "_child%d" % len(self._art3d)
            line.__class__ = Line3D
            # (the first line's 2-D data xs and ys, their types kept; a further one's (plot(x, y, z, fmt, x2, y2)),
            # its own, as Matplotlib's)
            line._xy = (xs, ys) if k == 0 else None
            line.set_3d_properties(zs, zdir, axlim_clip)
            if "visible" in kwargs:
                line.set_visible(bool(kwargs["visible"]))
            if "clip_on" in kwargs:
                line.set_clip_on(kwargs["clip_on"])
            self._add3d(line)
        self.auto_scale_xyz(*juggle_axes(xs, ys, zs, zdir), had_data)
        return lines

    plot3D = plot

    def scatter(self, xs, ys, zs=0, zdir="z", s=20, c=None, depthshade=None, *args, depthshade_minalpha=None,
                axlim_clip=False, **kwargs):
        """Points at (xs, ys, zs), zs one value for all of them or one each, zdir the axis zs is along; s their sizes
        (points squared, 20 by default), c their colors or values mapped through cmap (norm, vmin, vmax), and the
        keywords as the 2-D scatter's; a point whose position, size or value isn't finite left out; depthshade (True
        by default) fades the farther points, down to depthshade_minalpha, as Matplotlib's.  Returns its
        Path3DCollection; the limits autoscaled to the points, with a z margin of 5%."""
        import numpy as np
        from matplotlib.pyplot import _in_data, _unfilled
        data = kwargs.pop("data", None)
        if data is not None:
            # (the arguments Matplotlib's 3-D scatter looks up)
            xs, ys, zs, s, c = (_in_data(data, v) for v in (xs, ys, zs, s, c))
            kwargs = {k: _in_data(data, v) if k in ("edgecolors", "facecolor", "facecolors", "color") else v
                      for k, v in kwargs.items()}
        if "transform" in kwargs:
            self._own_data(kwargs["transform"])
        had_data = self.has_data()
        if c is not None and kwargs.get("color") is not None:
            raise ValueError("Supply a 'c' argument or a 'color' kwarg but not both; they differ but their "
                             "functionalities overlap.")
        alpha = kwargs.get("alpha")
        if alpha is not None and np.ndim(alpha) == 0 and not 0 <= float(alpha) <= 1:
            raise ValueError("alpha (%s) is outside 0-1 range" % (alpha,))
        # (copies: an array changed later doesn't move the points, as Matplotlib's)
        xs, ys, zs = (a.ravel().copy() for a in np.broadcast_arrays(np.asarray(xs), np.asarray(ys), np.asarray(zs)))
        s = np.asarray(s).ravel()
        color = kwargs.get("color")
        # (a color per point: names, grey levels ('0.5'), hex strings, or rows of RGB(A); one color is a string or
        # a sequence of 3 or 4 numbers, as Matplotlib's to_rgba_array tells them apart. The points' colors, as
        # Matplotlib's facecolors: the 2-D scatter takes them as c)
        if color is not None and not isinstance(color, str) and np.ndim(color) >= 1 and not (
                np.ndim(color) == 1 and all(isinstance(v, (int, float, np.number)) and not isinstance(v, bool)
                                            for v in list(color))):
            c = kwargs.pop("color")
        xs, ys, zs, s, c, color = _delete_masked(xs, ys, zs, s, c, kwargs.get("color"))
        if kwargs.get("color") is not None:
            kwargs["color"] = color
        if depthshade is None:
            depthshade = rcParams["axes3d.depthshade"]
        if depthshade_minalpha is None:
            depthshade_minalpha = rcParams["axes3d.depthshade_minalpha"]
        # (one size for all the points as a number, its type kept, as the 2-D scatter takes it)
        art = Axes.scatter(self, xs, ys, *args, s=s.tolist()[0] if s.size == 1 else s, c=c, **kwargs)
        self._take2d(art._prim)
        marker = kwargs.get("marker")
        # (the edges given, by any of their names; or color=, beside facecolors, as the 2-D scatter takes them)
        edge = next((kwargs[k] for k in ("edgecolors", "edgecolor", "ec") if kwargs.get(k) is not None), None)
        if edge is None and any(kwargs.get(k) is not None for k in ("facecolors", "facecolor", "fc")):
            edge = kwargs.get("color")
        edge = rcParams["scatter.edgecolors"] if edge is None else edge
        edge_face = (isinstance(edge, str) and edge == "face") or _unfilled(rcParams["scatter.marker"] if marker is None
                                                                            else marker)
        label = kwargs.get("label")
        # (its label unless given, '_child<n>', as Matplotlib's add_collection)
        label = "_child%d" % len(self._art3d) if label is None or str(label) == "" else str(label)
        col = Path3DCollection(art, zs, zdir, depthshade, depthshade_minalpha, axlim_clip, kwargs.get("alpha"),
                               edge_face, label)
        if "zorder" in kwargs:
            col.set_zorder(kwargs["zorder"])
        if "visible" in kwargs:
            col.set_visible(bool(kwargs["visible"]))
        if "clip_on" in kwargs:
            col.set_clip_on(kwargs["clip_on"])
        self._add3d(col)
        if self._margin["z"] < 0.05 and xs.size > 0:
            self._margin["z"] = 0.05
        # (the limits from the points as given, not along zdir, as Matplotlib's)
        self.auto_scale_xyz(xs, ys, zs, had_data)
        return col

    scatter3D = scatter

    def errorbar(self, x, y, z, zerr=None, yerr=None, xerr=None, fmt="", barsabove=False, errorevery=1, ecolor=None,
                 elinewidth=None, capsize=None, capthick=None, xlolims=False, xuplims=False, ylolims=False,
                 yuplims=False, zlolims=False, zuplims=False, axlim_clip=False, *, data=None, **kwargs):
        """Matplotlib 3.11.1's 3-D errorbar signature (z and zerr; a positional fourth argument is zerr, not the 2-D
        xerr), so a call binds as Matplotlib's; not drawn yet, NotImplementedError"""
        raise NotImplementedError("Axes3D.errorbar: Sagebrush's 3-D Axes draws plot_surface and plot_wireframe so far")

    def plot_surface(self, X, Y, Z, *, norm=None, vmin=None, vmax=None, lightsource=None, axlim_clip=False, **kwargs):
        """A surface over the grid X, Y (2-D arrays, or broadcast to Z's shape) of heights Z, as Matplotlib's: at
        most rcount x ccount patches (50 each by default; or every rstride-th row and cstride-th column), each in
        one color shaded by the light, colored by its average height through cmap= (with norm, vmin, vmax), or
        given by facecolors=.  Returns its Poly3DCollection."""
        import numpy as np
        if kwargs.pop("data", None) is not None:
            raise AttributeError("plot_surface() got an unexpected keyword argument 'data'")
        had_data = self.has_data()
        Z = np.asarray(Z, dtype=float)
        if Z.ndim != 2:
            raise ValueError("Argument Z must be 2-dimensional.")
        X, Y, Z = np.broadcast_arrays(np.asarray(X, dtype=float), np.asarray(Y, dtype=float), Z)
        rows, cols = Z.shape
        has_stride = "rstride" in kwargs or "cstride" in kwargs
        has_count = "rcount" in kwargs or "ccount" in kwargs
        if has_stride and has_count:
            raise ValueError("Cannot specify both stride and count arguments")
        rstride = kwargs.pop("rstride", 10)
        cstride = kwargs.pop("cstride", 10)
        rcount = kwargs.pop("rcount", 50)
        ccount = kwargs.pop("ccount", 50)
        # (classic mode: the strides unless counts are given, as Matplotlib's; otherwise the counts unless strides
        # are)
        if (has_count if rcParams.get("_internal.classic_mode") else not has_stride):
            rstride = int(max(math.ceil(rows / rcount), 1))
            cstride = int(max(math.ceil(cols / ccount), 1))
        fcolors = kwargs.pop("facecolors", None)
        cmap = kwargs.get("cmap", None)
        shade = kwargs.pop("shade", cmap is None)
        if shade is None:
            raise ValueError("shade cannot be None.")
        xl, yl, zl = X.tolist(), Y.tolist(), Z.tolist()
        row_inds = list(range(0, rows - 1, rstride)) + [rows - 1]
        col_inds = list(range(0, cols - 1, cstride)) + [cols - 1]
        polys, colset = [], []
        fl = None
        if fcolors is not None:
            fl = fcolors.tolist() if hasattr(fcolors, "tolist") else fcolors
        for r0, r1 in zip(row_inds, row_inds[1:]):
            for c0, c1 in zip(col_inds, col_inds[1:]):
                ps = list(zip(_proj.perimeter(xl, r0, r1, c0, c1), _proj.perimeter(yl, r0, r1, c0, c1),
                              _proj.perimeter(zl, r0, r1, c0, c1)))
                # (a patch's points that aren't finite left out, and a patch with none left out)
                fin = [p for p in ps if all(math.isfinite(v) for v in p)]
                if not fin:
                    continue
                polys.append(fin)
                if fl is not None:
                    colset.append(fl[r0][c0])
        if fl is not None:
            polyc = Poly3DCollection(polys, edgecolors=colset, facecolors=colset, shade=shade,
                                     lightsource=lightsource, axlim_clip=axlim_clip, **kwargs)
        elif cmap:
            polyc = Poly3DCollection(polys, axlim_clip=axlim_clip, **kwargs)
            # (each face's mean height by NumPy's mean, its pairwise sum, as Matplotlib's: a plain sum can differ
            # by an ulp, and move the face's color)
            polyc.set_array(np.array([np.mean(np.array([p[2] for p in ps], dtype=float)) for ps in polys],
                                     dtype=float))
            if vmin is not None or vmax is not None:
                polyc.set_clim(vmin, vmax)
            if norm is not None:
                # (a scale's name, norm="log": its norm, made after the limits set above, so of none, as
                # matplotlib's set_norm makes it)
                if isinstance(norm, str):
                    from matplotlib.pyplot import _norm_for
                    norm = _norm_for(norm, None, None)
                polyc.norm = norm
                polyc.set_array(polyc._A)
        else:
            color = kwargs.pop("color", None)
            if color is None:
                color = self._color()
            polyc = Poly3DCollection(polys, facecolors=color, shade=shade, lightsource=lightsource,
                                     axlim_clip=axlim_clip, **kwargs)
        self._add3d(polyc)
        # (a colorbar's default Axes)
        polyc._ax = self
        self.auto_scale_xyz(X, Y, Z, had_data)
        return polyc

    def plot_wireframe(self, X, Y, Z, *, axlim_clip=False, **kwargs):
        """The lines along the rows and the columns of the grid X, Y, Z (every rstride-th row and cstride-th
        column; at most rcount and ccount of them, 50 by default; a stride or count of 0 leaves that direction's
        lines out), as Matplotlib's.  Returns its Line3DCollection."""
        import numpy as np
        if kwargs.pop("data", None) is not None:
            raise AttributeError("plot_wireframe() got an unexpected keyword argument 'data'")
        had_data = self.has_data()
        Z = np.asarray(Z, dtype=float)
        if Z.ndim != 2:
            raise ValueError("Argument Z must be 2-dimensional.")
        X, Y, Z = np.broadcast_arrays(np.asarray(X, dtype=float), np.asarray(Y, dtype=float), Z)
        rows, cols = Z.shape
        has_stride = "rstride" in kwargs or "cstride" in kwargs
        has_count = "rcount" in kwargs or "ccount" in kwargs
        if has_stride and has_count:
            raise ValueError("Cannot specify both stride and count arguments")
        rstride = kwargs.pop("rstride", 1)
        cstride = kwargs.pop("cstride", 1)
        rcount = kwargs.pop("rcount", 50)
        ccount = kwargs.pop("ccount", 50)
        # (classic mode: the strides unless counts are given, as Matplotlib's)
        if (has_count if rcParams.get("_internal.classic_mode") else not has_stride):
            rstride = int(max(math.ceil(rows / rcount), 1)) if rcount else 0
            cstride = int(max(math.ceil(cols / ccount), 1)) if ccount else 0
        if rstride == 0 and cstride == 0:
            raise ValueError("Either rstride or cstride must be non zero")

        def lines_at(n, stride):
            if stride == 0 or Z.size == 0:
                return []
            if (n - 1) % stride == 0:
                return list(range(0, n, stride))
            return list(range(0, n, stride)) + [n - 1]
        xl, yl, zl = X.tolist(), Y.tolist(), Z.tolist()
        row_lines = [list(zip(xl[r], yl[r], zl[r])) for r in lines_at(rows, rstride)]
        col_lines = [[(xl[r][c], yl[r][c], zl[r][c]) for r in range(rows)] for c in lines_at(cols, cstride)]
        rx = [p[0] for ln in row_lines for p in ln]
        ry = [p[1] for ln in row_lines for p in ln]
        rz = [p[2] for ln in row_lines for p in ln]
        self.auto_scale_xyz(rx, ry, rz, had_data)
        self.auto_scale_xyz([p[0] for ln in col_lines for p in ln], [p[1] for ln in col_lines for p in ln],
                            [p[2] for ln in col_lines for p in ln], had_data=True)
        return self._add3d(Line3DCollection(row_lines + col_lines, axlim_clip=axlim_clip, **kwargs))

    # where it is
    def _place(self):
        from matplotlib._axes_geometry import position
        return position(self, original=True)

    def get_position(self, original=False):
        """Where the Axes is (a Bbox in figure coordinates): the square Matplotlib's apply_aspect makes of its
        place, centered in it (reading it applies it, as Matplotlib's); original=True: its place."""
        if original:
            return self._place()
        self._square = self._square_box()
        return self._square

    def _active_position(self):
        return self.get_position()

    def _square_box(self):
        from matplotlib._axes_geometry import _anchored, _shrunk_to_aspect
        pb = self._place()
        W, H = self.figure._size
        # (anchored at its center, or where a colorbar beside it puts it, the colorbar's panchor, as Matplotlib's)
        cbs = getattr(self, "_cbs", [])
        anchor = cbs[-1]["panchor"] if cbs and cbs[-1]["panchor"] is not False else (0.5, 0.5)
        return _anchored(_shrunk_to_aspect(pb, 1.0, H / W), anchor, pb)

    def _apply_aspect(self):
        # (drawn, or the canvas drawn: the square box, as Matplotlib's apply_aspect makes it)
        super()._apply_aspect()
        self._square = self._square_box()

    def _panel(self, read=True, ticks=("x", "y")):
        self._square = sq = self._square_box()
        p = super()._panel(read=read, ticks=ticks)
        o = p.options
        for k in ("xlabel", "ylabel", "aspect_ratio", "fit_aspect", "grid", "xticks", "yticks", "xticklabels",
                  "yticklabels", "xminor", "yminor", "xscale", "yscale", "xinvert", "yinvert", "xsticky", "ysticky"):
            o.pop(k, None)
        # (a legend placed in the Axes' box as Matplotlib draws it, ax.bbox once drawn: the square the 3-D box is
        # drawn in, which is this panel's; given no bbox_to_anchor, that box, legend.borderaxespad in from its edges)
        if o.get("legend") and o.get("legend_entries") is not None and o.get("legend_anchor") is None:
            o["legend_anchor"] = (0.0, 0.0, 1.0, 1.0)
        o.update({"exact": True, "axes": False, "frame": False, "margins": 0, "autoscale": None,
                  "plot_ranges": False,
                  "xmin": _VIEW[0], "xmax": _VIEW[1], "ymin": _VIEW[0], "ymax": _VIEW[1]})
        # (an artist above a title or the legend: each drawn by itself, those among them by zorder, as Matplotlib's)
        order = self._ordered()
        p.primitives = [_Scene(self, order)]
        others = (o.get("title_z") or [3] if o.get("title") else []) + (
            [o.get("legend_z", 5)] if o.get("legend") is not False else [])
        if others and any(z > min(others) for z, _ in order):
            p.primitives = [_Scene(self, order, True)] + [_Solid(self, art, z) for z, art in order]
        o["undrawn_prims"] = []
        return p

    def _draw_rect(self):
        # (drawn in the square box, as top-down fractions of the figure)
        sq = self._square
        return (sq.x0, 1 - sq.y1, sq.width, sq.height)

    # drawing
    def _svg3d(self, P, order=None, alone=False):
        M = self._projection()
        lims = self._lims6()
        mins, maxs, tc, highs = _proj.coord_info(M, lims)
        centers, deltas = _proj.centers_deltas(mins, maxs)
        st = self._style
        from matplotlib.pyplot import _weight_opt
        out = []

        def path(pts, close=False):
            ms = [P.map(x, y, clamp=False) if math.isfinite(x) and math.isfinite(y) else None for x, y in pts]
            if any(m is None for m in ms):
                return ""
            return "M" + "L".join(_fmt(m[0]) + " " + _fmt(m[1]) for m in ms) + ("Z" if close else "")

        def stroke(color, alpha, width):
            return 'stroke="%s" stroke-width="%s"%s' % (color, _fmt(width), ' stroke-opacity="%s"' % _fmt(alpha)
                                                        if alpha < 1 else "")
        # the back panes
        from matplotlib.colors import to_rgba
        for i, a in enumerate(_AXES):
            c, op = _gray_css(tuple(float(v) for v in to_rgba(rcParams["axes3d.%saxis.panecolor" % a])))
            d = path(_proj.pane(i, tc, highs), True)
            if d and op > 0:
                out.append('<path d="%s" fill="%s" fill-opacity="%s" %s stroke-linejoin="round"/>' % (
                    d, c, _fmt(op), stroke(c, op, float(rcParams.get("patch.linewidth", 1.0)) * PT)))
        ticks = {a: self._visible_ticks(a) for a in _AXES}
        minmax = [maxs[i] if highs[i] else mins[i] for i in range(3)]
        maxmin = [mins[i] if highs[i] else maxs[i] for i in range(3)]
        # the grid
        if self._grid3:
            gc = st.get("grid_color")
            gcol, gop = (gc, float(st.get("grid_alpha", 1.0))) if gc else _gray_css(tuple(float(v) for v in to_rgba(rcParams["grid.color"])))
            gw = float(st["grid_width"]) if "grid_width" in st else float(rcParams.get("grid.linewidth", 0.8)) * PT
            ds = []
            for i, a in enumerate(_AXES):
                for v, _, _ in ticks[a]:
                    mid = list(minmax)
                    mid[i] = v
                    p0, p2 = list(mid), list(mid)
                    p0[i - 2] = maxmin[i - 2]
                    p2[i - 1] = maxmin[i - 1]
                    ds.append(path([_proj.project(M, *q)[:2] for q in (p0, mid, p2)]))
            if any(ds):
                out.append('<path d="%s" fill="none" %s/>' % ("".join(ds), stroke(gcol, gop, gw)))
        # the axis lines, their ticks and tick labels, then the axis labels
        W_in, H_in = self._box_in()
        dpp = 48 / (72 * (W_in + H_in))
        ec = st.get("edgecolor") or "currentColor"
        ts, ls = float(st["_sizes"]["tick_size"]), float(st["_sizes"]["label_size"])
        texts = []
        for i, a in enumerate(_AXES):
            p0, p1 = _proj.axis_line(i, minmax, maxmin)
            q0, q1 = _proj.project(M, *p0), _proj.project(M, *p1)
            out.append('<path d="%s" fill="none" %s stroke-linecap="square"/>' % (
                path([q0[:2], q1[:2]]), stroke(ec, 1.0, float(rcParams.get("axes.linewidth", 0.8)) * PT)))
            td = _proj.TICKDIR[i]
            tdelta = deltas[td] if highs[td] else -deltas[td]
            tick_out, tick_in = 0.1 * tdelta, 0.2 * tdelta
            rc = "y" if a == "y" else "x"
            axmask = [k != i for k in range(3)]
            tcol = st.get("%stick_color" % rc) or "currentColor"
            tds = {True: [], False: []}
            for v, s, major in ticks[a]:
                kind = "major" if major else "minor"
                pad = float(rcParams.get("%stick.%s.pad" % (rc, kind), 3.5 if major else 3.4))
                labeldeltas = [(pad + 8.0) * dpp * d for d in deltas]
                pos = list(p0)
                pos[i] = v
                pos[td] = p0[td] + tick_out
                t1 = _proj.project(M, *pos)
                pos[td] = p0[td] - tick_in
                t2 = _proj.project(M, *pos)
                tds[major].append(path([t1[:2], t2[:2]]))
                pos[td] = p0[td]
                lp = _proj.project(M, *_proj.move_from_center(pos, centers, labeldeltas, axmask))
                texts.append(Text(s, lp[0], lp[1], fontsize=ts, horizontal_alignment="center",
                                  vertical_alignment="top", color=None if tcol == "currentColor" else tcol,
                                  weight=_weight_opt(self._tickweight3.get((a, major), self._style["_tick_weight"]))))
            # the offset text, at the axis's outer end, turned along it (Matplotlib's _draw_offset_text)
            offset = self._offset_text(a)
            if offset:
                j = _proj.JUGGLED[i]
                outer, oi = (p0, 0) if j[2] == 2 else (p1, 1)
                ld = [(self._labelpad[a] + 21.0) * dpp * d for d in deltas]
                op = _proj.project(M, *_proj.move_from_center(outer, centers, ld, axmask))
                angle = _proj.norm_text_angle(math.degrees(math.atan2(q1[1] - q0[1], q1[0] - q0[0])))
                cp = _proj.project(M, *centers)
                pep = (q0, q1)
                tdi = (1, 0, 0)[i]
                even = sum(1 for h in highs if h) % 2 == 0
                if cp[tdi] > pep[oi][tdi]:
                    if cp[i] <= pep[oi][i] and even:
                        align = "left" if list(highs) == [False, True, True] and i in (1, 2) else "right"
                    else:
                        align = "left"
                else:
                    align = ("right" if i == 2 else "left") if cp[i] > pep[oi][i] and even else "right"
                texts.append(Text(offset, op[0], op[1], fontsize=ts, horizontal_alignment=align,
                                  vertical_alignment="center", rotation=angle,
                                  color=None if tcol == "currentColor" else tcol, weight=self._tick_weight("")))
            for major in (True, False):
                if tds[major]:
                    tw = float(rcParams.get("%stick.%s.width" % (rc, "major" if major else "minor"), 0.8 if major else 0.6)) * PT
                    out.append('<path d="%s" fill="none" %s/>' % ("".join(tds[major]), stroke(tcol, 1.0, tw)))
        for i, a in enumerate(_AXES):
            label, lt = self._labels3[a], self._labeltexts3.get(a)
            if not label or lt is not None and not (lt._visible and (lt._alpha != 0 or lt._bbox is not None)):
                continue
            p0, p1 = _proj.axis_line(i, minmax, maxmin)
            q0, q1 = _proj.project(M, *p0), _proj.project(M, *p1)
            labeldeltas = [(self._labelpad[a] + 21.0) * dpp * d for d in deltas]
            mid = [0.5 * (p0[k] + p1[k]) for k in range(3)]
            lp = _proj.project(M, *_proj.move_from_center(mid, centers, labeldeltas, [k != i for k in range(3)]))
            # (turned along its axis when longer than 4 characters, as Matplotlib's get_rotate_label)
            angle = _proj.norm_text_angle(math.degrees(math.atan2(q1[1] - q0[1], q1[0] - q0[0]))) if len(label) > 4 else 0
            own = {} if lt is None else {"fontsize": lt._size * PT, "rotation": angle if len(label) > 4 else lt._rotation,
                                         "alpha": lt._alpha, "slant": lt._slant}
            if lt is not None and lt._bbox is not None:
                from matplotlib._annotations import text_box
                own["box"] = text_box(lt._bbox, lt._size)
            texts.append(Text(label, lp[0], lp[1], **{**dict(
                fontsize=ls, horizontal_alignment="center", vertical_alignment="center", rotation=angle,
                color=lt._drawn_color() if lt is not None and not lt._page_color else st.get("label_color"),
                weight=_weight_opt(self._labelweight[a] if lt is None else lt._weight)), **own}))
        # (set_axis_off: none of these drawn, as Matplotlib's)
        if not self._axis3don:
            out, texts = [], []
        out += [t.svg(P) for t in texts]
        order = self._draw_order(order)
        if not alone:
            out += [art._svg(self, P) for _, art in order]
        return "<g>%s</g>" % "".join(out)

    def _draw_order(self, order=None):
        """_ordered's (order, if known), each collection given its zorder there, as Matplotlib's draw does"""
        order = self._ordered() if order is None else order
        if self.computed_zorder:
            for z, art in order:
                if art.zorder != z:
                    art.zorder = z
        return order

    def _ordered(self):
        """[(zorder, artist)] in the order they are drawn, as Matplotlib's computed_zorder: the collections (surfaces,
        wireframes, scatters) far to near by their nearest point, each at a zorder from one above the axes' (2.5
        by default) up, its own once drawn; then all by zorder, the lines' 2, in the order they were added."""
        # (axisbelow as the Axes was made with it, whatever rcParams is when it is drawn)
        below = self._axisbelow
        z = (0.5 if below is True else 1.5 if below == "line" else 2.5) + 1
        # (the visible collections; a hidden one keeps its zorder, as Matplotlib's)
        keyed = [(art._key(), k, art) for k, art in enumerate(self._art3d) if not isinstance(art, Line3D)
                 and getattr(art, "get_visible", lambda: True)()]
        at = {}
        if self.computed_zorder:
            at = {k: z + i for i, (_, k, _) in enumerate(sorted(keyed, key=lambda e: e[0], reverse=True))}
        order = [(at.get(k, art.zorder), art) for k, art in enumerate(self._art3d)]
        if any(z is None for z, _ in order):
            from _graphics import _none_ordered
            _none_ordered()
        return sorted(order, key=lambda e: e[0])

    def _describe3d(self):
        from _graphics import _short
        parts = [art._describe() for art in self._art3d]
        ranges = ", ".join("%s%s from %s to %s" % (a, " (%s)" % self._labels3[a] if self._labels3[a] else "",
                                                   _short(self._lim[a][0]), _short(self._lim[a][1])) for a in _AXES)
        return "3-D axes" + (": " + ", ".join(parts) if parts else "") + "; " + ranges


def _delete_masked(*args):
    """cbook.delete_masked_points of scatter's arguments: the points where an argument as long as the first (not a
    string) has a value that isn't finite left out of each such argument; the others as they are"""
    import numpy as np
    n = len(args[0])
    seq = [not isinstance(x, str) and x is not None and np.ndim(x) >= 1 and len(x) == n for x in args]
    # (a list of strings, colors, kept a list: its items are colors (a grey level '0.5' too), never numbers)
    strs = [q and isinstance(x, (list, tuple)) and all(isinstance(v, str) for v in x) for x, q in zip(args, seq)]
    margs = [list(x) if t else np.asarray(x) if q else x for x, q, t in zip(args, seq, strs)]
    good = None
    for x, q, t in zip(margs, seq, strs):
        if not q or t or x.ndim > 1:
            continue
        try:
            m = np.isfinite(x)
        except Exception:
            continue
        if isinstance(m, np.ndarray):
            good = m if good is None else good & m
    if good is not None and not bool(np.all(good)):
        keep = np.nonzero(good)[0]
        kept = keep.tolist()
        margs = [[x[i] for i in kept] if t else x[keep] if q else x for x, q, t in zip(margs, seq, strs)]
    return margs


def _flat(v):
    import numpy as np
    return [float(t) for t in np.asarray(v, dtype=float).ravel().tolist()]


try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
