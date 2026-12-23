"""matplotlib.gridspec: GridSpec and SubplotSpec, positioned as matplotlib does
(subplot parameters left/right/bottom/top, wspace/hspace, width and height
ratios).  fig.add_subplot(gs[i, j]) places axes exactly there."""


def _count(what, n):
    # (numbers.Integral, without its import: an int's or numpy integer's __index__; a float has none)
    if not hasattr(n, "__index__") or n <= 0:
        raise ValueError("Number of %s must be a positive integer, not %r" % (what, n))
    return int(n)


def _ratios(what, count, ratios, n):
    if ratios is None:
        return [1] * n
    if len(ratios) != n:
        raise ValueError("Expected the given number of %s ratios to match the number of %s of the grid" % (what, count))
    return ratios


_PARAMS = ("left", "bottom", "right", "top", "wspace", "hspace")


def _checked(pars):
    # (SubplotParams.update's own errors)
    if pars["left"] >= pars["right"]:
        raise ValueError("left cannot be >= right")
    if pars["bottom"] >= pars["top"]:
        raise ValueError("bottom cannot be >= top")
    return pars


class _Grid:
    """What a GridSpec and a GridSpecFromSubplotSpec share: the shape, the ratios, the cells."""

    def _shape(self, nrows, ncols, width_ratios, height_ratios):
        self.nrows, self.ncols = _count("rows", nrows), _count("columns", ncols)
        self.height_ratios = _ratios("height", "rows", height_ratios, self.nrows)
        self.width_ratios = _ratios("width", "columns", width_ratios, self.ncols)

    def get_geometry(self):
        return self.nrows, self.ncols

    def get_grid_positions(self, fig=None):
        """(bottoms, tops, lefts, rights) of the cells, arrays, in fractions of the figure fig (None: rcParams' subplot
        parameters)."""
        import numpy as np
        return tuple(np.array(v) for v in self._edges(fig))

    def _edges(self, fig):
        """get_grid_positions as lists, by matplotlib's sums"""
        from matplotlib._axes_geometry import _cumsum
        p = self._pars(fig)
        t0, t1 = _cumsum(self.height_ratios, p["hspace"], p["top"] - p["bottom"])
        l0, l1 = _cumsum(self.width_ratios, p["wspace"], p["right"] - p["left"])
        return ([p["top"] - v for v in t1], [p["top"] - v for v in t0],
                [p["left"] + v for v in l0], [p["left"] + v for v in l1])

    def __getitem__(self, key):
        def span(key, n, axis):
            if isinstance(key, slice):
                start, stop, _ = key.indices(n)
                if stop > start:
                    return start, stop - 1
                raise IndexError("GridSpec slice would result in no space allocated for subplot")
            k = key + n if key < 0 else key
            if 0 <= k < n:
                return k, k
            raise IndexError("index %s is out of bounds for %s with size %d" % (key, axis, n))
        if isinstance(key, tuple):
            if len(key) != 2:
                raise ValueError("Unrecognized subplot spec")
            (r0, r1), (c0, c1) = span(key[0], self.nrows, "axis 0"), span(key[1], self.ncols, "axis 1")
            return SubplotSpec(self, r0 * self.ncols + c0, r1 * self.ncols + c1)
        # (a flat index, row by row)
        return SubplotSpec(self, *span(key, self.nrows * self.ncols, "GridSpec"))

    def subplots(self, **kw):
        """An Axes on every cell of the grid, added to its figure: as Figure.subplots returns them (sharex=, sharey=,
        squeeze= and subplot_kw= too)."""
        for k in kw:
            if k not in ("sharex", "sharey", "squeeze", "subplot_kw"):
                raise TypeError("GridSpecBase.subplots() got an unexpected keyword argument %r" % k)
        if self.figure is None:
            raise ValueError("GridSpec.subplots() only works for GridSpecs created with a parent figure")
        from matplotlib.pyplot import _subplots_on
        return _subplots_on(self.figure, self.nrows, self.ncols, kw.get("sharex", False), kw.get("sharey", False),
                            kw.get("squeeze", True), kw.get("subplot_kw"), self)


class GridSpec(_Grid):
    """A grid of nrows x ncols cells in a figure. left, bottom, right, top, wspace and hspace set here are the grid's
    own; those left None are the figure's subplot parameters, as subplots_adjust or tight_layout set them."""

    def __init__(self, nrows, ncols, figure=None, left=None, bottom=None, right=None, top=None,
                 wspace=None, hspace=None, width_ratios=None, height_ratios=None):
        self.left, self.bottom, self.right, self.top, self.wspace, self.hspace = left, bottom, right, top, wspace, hspace
        self.figure = figure
        self._shape(nrows, ncols, width_ratios, height_ratios)

    def update(self, **kw):
        """Some of the grid's own parameters set (None: the figure's again), and its Axes moved."""
        for k in kw:
            if k not in _PARAMS:
                raise TypeError("GridSpec.update() got an unexpected keyword argument %r" % k)
        for k, v in kw.items():
            setattr(self, k, v)
        from matplotlib import pyplot
        from matplotlib._axes_geometry import back_to_cell
        # (those of pyplot's figures, as matplotlib's: one closed, or made without pyplot, stays as it is)
        for fig in list(pyplot._figs):
            for ax in fig.axes:
                ss = ax.__dict__.get("_ss")
                if ss is not None and ss.get_topmost_subplotspec().get_gridspec() is self:
                    back_to_cell(ax)

    def _pars(self, fig):
        from matplotlib._axes_geometry import subplot_params
        pars = dict(subplot_params(fig))
        for k in _PARAMS:
            if getattr(self, k) is not None:
                pars[k] = getattr(self, k)
        return _checked(pars)

    def _own(self):
        """whether it has parameters of its own, which tight_layout leaves alone (locally_modified_subplot_params)"""
        return any(getattr(self, k) for k in _PARAMS)


def _top_down(b):
    """a Bbox as (left, distance from the top, width, height), as the panels are placed"""
    return (b.x0, 1 - b.y1, b.x1 - b.x0, b.y1 - b.y0)


class SubplotSpec:
    """The cells num1 to num2 (counted row by row) of a grid, what fig.add_subplot(gs[i, j]) places an Axes on."""

    def __init__(self, gridspec, num1, num2=None):
        self._gs, self.num1, self.num2 = gridspec, num1, num1 if num2 is None else num2

    @property
    def rowspan(self):
        n = self._gs.ncols
        return range(self.num1 // n, self.num2 // n + 1)

    @property
    def colspan(self):
        n = self._gs.ncols
        a, b = sorted((self.num1 % n, self.num2 % n))
        return range(a, b + 1)

    def __eq__(self, other):
        return isinstance(other, SubplotSpec) and (self._gs, self.num1, self.num2) == (other._gs, other.num1, other.num2)

    def __hash__(self):
        return hash((self._gs, self.num1, self.num2))

    def get_gridspec(self):
        return self._gs

    def get_topmost_subplotspec(self):
        """The place in the outermost grid: this one, or for a grid inside a subplot's place, that place's."""
        inside = getattr(self._gs, "_subplot_spec", None)
        return self if inside is None else inside.get_topmost_subplotspec()

    def get_position(self, fig=None, *, figure=None):
        """Its box in the figure, a Bbox in figure coordinates (figure= matplotlib's name of the argument)."""
        from matplotlib._axes_geometry import Bbox
        bottoms, tops, lefts, rights = self._gs._edges(fig if figure is None else figure)
        n = self._gs.ncols
        rows, cols = (self.num1 // n, self.num2 // n), (self.num1 % n, self.num2 % n)
        return Bbox.from_extents(min(lefts[c] for c in cols), min(bottoms[r] for r in rows),
                                 max(rights[c] for c in cols), max(tops[r] for r in rows))

    def subgridspec(self, nrows, ncols, **kwargs):
        """A grid inside this place: GridSpecFromSubplotSpec(nrows, ncols, self, ...)."""
        return GridSpecFromSubplotSpec(nrows, ncols, self, **kwargs)

    def _place(self, ax):
        """ax put in its box as the grid is now. It stays there, whatever the grid's ratios or parameters become, until
        something places it again, as matplotlib's Axes do."""
        b = self.get_position(ax.figure)
        ax._ss, ax._ss_box = self, b
        if not getattr(ax, "_cbs", None):  # (less the room colorbars took, otherwise)
            ax._rect = _top_down(b)


class GridSpecFromSubplotSpec(_Grid):
    """A grid of nrows x ncols cells inside a subplot's place (gs[i, j]), wherever its own grid puts that."""

    def __init__(self, nrows, ncols, subplot_spec, wspace=None, hspace=None, height_ratios=None, width_ratios=None):
        if not isinstance(subplot_spec, SubplotSpec):
            raise TypeError("subplot_spec must be type SubplotSpec, usually from GridSpec, or axes.get_subplotspec.")
        self._wspace, self._hspace, self._subplot_spec = wspace, hspace, subplot_spec
        self.figure = subplot_spec.get_gridspec().figure
        self._shape(nrows, ncols, width_ratios, height_ratios)

    def update(self, **kw):
        # (matplotlib's has no update: its error)
        raise AttributeError("'GridSpecFromSubplotSpec' object has no attribute 'update'")

    def get_topmost_subplotspec(self):
        return self._subplot_spec.get_topmost_subplotspec()

    def _pars(self, fig):
        from matplotlib._axes_geometry import subplot_params
        sp, b = subplot_params(fig), self._subplot_spec.get_position(fig)
        return _checked({"left": b.x0, "bottom": b.y0, "right": b.x1, "top": b.y1,
                         "wspace": sp["wspace"] if self._wspace is None else self._wspace,
                         "hspace": sp["hspace"] if self._hspace is None else self._hspace})


try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
