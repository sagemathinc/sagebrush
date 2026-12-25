"""matplotlib.gridspec: GridSpec and SubplotSpec, positioned as matplotlib does
(subplot parameters left/right/bottom/top, wspace/hspace, width and height
ratios).  fig.add_subplot(gs[i, j]) places axes exactly there.  Follows
matplotlib 3.11.1's gridspec.py (matplotlib License), its rules and messages."""

import operator

_PARS = ("left", "bottom", "right", "top", "wspace", "hspace")
_UNSET = object()


def _count(n, what):
    try:
        k = operator.index(n)
    except TypeError:
        k = 0
    if k <= 0:
        raise ValueError("Number of %s must be a positive integer, not %r" % (what, n))
    return k


class GridSpecBase:
    def __init__(self, nrows, ncols, height_ratios=None, width_ratios=None):
        self.nrows, self.ncols = _count(nrows, "rows"), _count(ncols, "columns")
        self.set_height_ratios(height_ratios)
        self.set_width_ratios(width_ratios)

    def get_geometry(self):
        return self.nrows, self.ncols

    def set_width_ratios(self, width_ratios):
        if width_ratios is not None and len(width_ratios) != self.ncols:
            raise ValueError("Expected the given number of width ratios to match the number of columns of the grid")
        self.width_ratios = [1] * self.ncols if width_ratios is None else width_ratios

    def get_width_ratios(self):
        return self.width_ratios

    def set_height_ratios(self, height_ratios):
        if height_ratios is not None and len(height_ratios) != self.nrows:
            raise ValueError("Expected the given number of height ratios to match the number of rows of the grid")
        self.height_ratios = [1] * self.nrows if height_ratios is None else height_ratios

    def get_height_ratios(self):
        return self.height_ratios

    def get_grid_positions(self, fig=None):
        """(bottoms, tops, lefts, rights) of the cells, in figure fractions (matplotlib's formulas), by the figure's
        subplot parameters where the grid has none of its own."""
        import numpy as np
        from matplotlib._axes_geometry import _cumsum
        p = self._params(fig)
        ts, bs = _cumsum(self.height_ratios, p["hspace"], p["top"] - p["bottom"])
        ls, rs = _cumsum(self.width_ratios, p["wspace"], p["right"] - p["left"])
        return (np.array([p["top"] - v for v in bs]), np.array([p["top"] - v for v in ts]),
                np.array([p["left"] + v for v in ls]), np.array([p["left"] + v for v in rs]))

    def _span(self, key, n, axis):
        if isinstance(key, slice):
            start, stop, _ = key.indices(n)
            if stop <= start:
                raise IndexError("GridSpec slice would result in no space allocated for subplot")
            return start, stop - 1
        k = key + n if key < 0 else key
        if not 0 <= k < n:
            raise IndexError("index %s is out of bounds for %s with size %d"
                             % (key, "GridSpec" if axis is None else "axis %d" % axis, n))
        return k, k

    def __getitem__(self, key):
        if isinstance(key, tuple):
            try:
                r, c = key
            except ValueError as err:
                raise ValueError("Unrecognized subplot spec") from err
            (r0, r1), (c0, c1) = self._span(r, self.nrows, 0), self._span(c, self.ncols, 1)
            _whole(r0, c0)
            return SubplotSpec(self, r0 * self.ncols + c0, r1 * self.ncols + c1)
        return SubplotSpec(self, *self._span(key, self.nrows * self.ncols, None))

    def new_subplotspec(self, loc, rowspan=1, colspan=1):
        return self[loc[0]:loc[0] + rowspan, loc[1]:loc[1] + colspan]

    def subplots(self, *, sharex=False, sharey=False, squeeze=True, subplot_kw=None):
        if self.figure is None:
            raise ValueError("GridSpec.subplots() only works for GridSpecs created with a parent figure")
        return self.figure._subplots(self, self.nrows, self.ncols, sharex, sharey, squeeze, subplot_kw)


class GridSpec(GridSpecBase):
    def __init__(self, nrows, ncols, figure=None, left=None, bottom=None, right=None, top=None,
                 wspace=None, hspace=None, width_ratios=None, height_ratios=None):
        self.left, self.bottom, self.right, self.top, self.wspace, self.hspace = left, bottom, right, top, wspace, hspace
        self.figure = figure
        super().__init__(nrows, ncols, height_ratios, width_ratios)

    def _params(self, fig):
        """the subplot parameters: the grid's own, then the figure's, then rcParams'"""
        from matplotlib._axes_geometry import subplot_params
        p = dict(subplot_params(fig))
        p.update((k, float(getattr(self, k))) for k in _PARS if getattr(self, k) is not None)
        if p["left"] >= p["right"]:
            raise ValueError("left cannot be >= right")
        if p["bottom"] >= p["top"]:
            raise ValueError("bottom cannot be >= top")
        return p

    def locally_modified_subplot_params(self):
        return [k for k in _PARS if getattr(self, k)]

    def update(self, *, left=_UNSET, bottom=_UNSET, right=_UNSET, top=_UNSET, wspace=_UNSET, hspace=_UNSET):
        """The grid's parameters given change (None: the figure's again), and the Axes on it in pyplot's figures move."""
        for k, v in zip(_PARS, (left, bottom, right, top, wspace, hspace)):
            if v is not _UNSET:
                setattr(self, k, v)
        from matplotlib.pyplot import _figs
        for fig in _figs:
            move_axes(fig, self)


class GridSpecFromSubplotSpec(GridSpecBase):
    def __init__(self, nrows, ncols, subplot_spec, wspace=None, hspace=None, height_ratios=None, width_ratios=None):
        if not isinstance(subplot_spec, SubplotSpec):
            raise TypeError("subplot_spec must be type SubplotSpec, usually from GridSpec, or axes.get_subplotspec.")
        self._wspace, self._hspace, self._subplot_spec = wspace, hspace, subplot_spec
        self.figure = subplot_spec.get_gridspec().figure
        super().__init__(nrows, ncols, height_ratios, width_ratios)

    def _params(self, fig):
        from matplotlib._axes_geometry import subplot_params
        p, b = dict(subplot_params(fig)), self._subplot_spec.get_position(fig)
        p.update(left=b.x0, bottom=b.y0, right=b.x1, top=b.y1)
        p.update((k, float(v)) for k, v in (("wspace", self._wspace), ("hspace", self._hspace)) if v is not None)
        return p

    def get_topmost_subplotspec(self):
        return self._subplot_spec.get_topmost_subplotspec()

    def update(self, **kw):
        # (matplotlib has it on GridSpec only; the name stays on this class for the Core API's record of its members)
        raise AttributeError("'GridSpecFromSubplotSpec' object has no attribute 'update'")


def _whole(*index):
    for k in index:
        if not hasattr(k, "__index__"):
            raise TypeError("only int indices permitted")


class SubplotSpec:
    """The cells num1 to num2 (inclusive, counted row by row) of a grid."""

    def __init__(self, gridspec, num1, num2=None):
        self._gridspec, self.num1, self.num2 = gridspec, num1, num1 if num2 is None else num2

    def get_gridspec(self):
        return self._gridspec

    def get_geometry(self):
        return self._gridspec.nrows, self._gridspec.ncols, self.num1, self.num2

    @property
    def rowspan(self):
        n = self._gridspec.ncols
        return range(self.num1 // n, self.num2 // n + 1)

    @property
    def colspan(self):
        n = self._gridspec.ncols
        c0, c1 = sorted([self.num1 % n, self.num2 % n])
        return range(c0, c1 + 1)

    def get_position(self, figure):
        """The cells' box, a Bbox in figure fractions."""
        from matplotlib.transforms import Bbox
        bottoms, tops, lefts, rights = self._gridspec.get_grid_positions(figure)
        _whole(self.num1, self.num2)
        rows, cols = [self.rowspan[0], self.rowspan[-1]], [self.colspan[0], self.colspan[-1]]
        return Bbox.from_extents(float(lefts[cols].min()), float(bottoms[rows].min()),
                                 float(rights[cols].max()), float(tops[rows].max()))

    def get_topmost_subplotspec(self):
        g = self._gridspec
        return g.get_topmost_subplotspec() if hasattr(g, "get_topmost_subplotspec") else self

    def subgridspec(self, nrows, ncols, **kwargs):
        return GridSpecFromSubplotSpec(nrows, ncols, self, **kwargs)

    def __eq__(self, other):
        return isinstance(other, SubplotSpec) and (self._gridspec is other._gridspec) and \
            (self.num1, self.num2) == (other.num1, other.num2)

    def __hash__(self):
        return hash((id(self._gridspec), self.num1, self.num2))


def _even_grid(fig, nrows, ncols):
    """a new grid of a figure with nothing of its own: a single cell of it is placed by the subplot parameters alone"""
    g = GridSpec(nrows, ncols, figure=fig)
    g._even = True
    return g


def top_grid(ax):
    """the figure's grid an Axes made on one is on (the outermost, for a nested one), or None"""
    spec = getattr(ax, "_subplot_at", None)
    return None if spec is None else spec.get_topmost_subplotspec().get_gridspec()


def move_axes(fig, grid=None):
    """each of the figure's Axes made from a SubplotSpec (of that grid) put where its spec says now, a position set on
    it dropped, as matplotlib's subplots_adjust and GridSpec.update put them"""
    boxes = [(ax, ax._spec.get_position(fig)) for ax in fig.axes
             if getattr(ax, "_spec", None) is not None and (grid is None or top_grid(ax) is grid)]
    from matplotlib._axes_geometry import moved
    for ax, b in boxes:
        _put(ax, b)
        moved(ax)


def _put(ax, b):
    """an Axes made from a SubplotSpec in the box b, less the room its colorbars took"""
    new = (b.x0, 1 - b.y1, b.width, b.height)
    ax._bounds, ax._grid_cell, ax._spec_box = None, None, b
    ax.__dict__.pop("_applied", None)  # (its aspect to be applied again)
    old = getattr(ax, "_cb_rect", None)
    if old is None:
        ax._rect = new
    else:
        ax._cb_rect, (x, y, w, h), sx, sy = new, ax._rect, new[2] / old[2], new[3] / old[3]
        ax._rect = (new[0] + (x - old[0]) * sx, new[1] + (y - old[1]) * sy, w * sx, h * sy)


try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
