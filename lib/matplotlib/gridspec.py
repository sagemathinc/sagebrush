"""matplotlib.gridspec: GridSpec and SubplotSpec, positioned as matplotlib does
(subplot parameters left/right/bottom/top, wspace/hspace, width and height
ratios).  fig.add_subplot(gs[i, j]) places axes exactly there."""


_PARAMS = ("left", "bottom", "right", "top", "wspace", "hspace")
_UNSET = object()


class GridSpec:
    def __init__(self, nrows, ncols, figure=None, left=None, bottom=None, right=None, top=None,
                 wspace=None, hspace=None, width_ratios=None, height_ratios=None):
        self.nrows, self.ncols, self.figure = int(nrows), int(ncols), figure
        # (those not given stay None: the figure's subplot parameters when positions are computed, as matplotlib's)
        self.left = None if left is None else float(left)
        self.right = None if right is None else float(right)
        self.bottom = None if bottom is None else float(bottom)
        self.top = None if top is None else float(top)
        self.wspace = None if wspace is None else float(wspace)
        self.hspace = None if hspace is None else float(hspace)
        self.width_ratios = [float(r) for r in width_ratios] if width_ratios is not None else [1.0] * self.ncols
        self.height_ratios = [float(r) for r in height_ratios] if height_ratios is not None else [1.0] * self.nrows

    def get_geometry(self):
        return self.nrows, self.ncols

    def update(self, *, left=_UNSET, bottom=_UNSET, right=_UNSET, top=_UNSET, wspace=_UNSET, hspace=_UNSET):
        """The grid's subplot parameters: those given change (None: the figure's again), the others stay; the
        Axes on this grid, in pyplot's figures, move there, as matplotlib's."""
        for k, v in (("left", left), ("bottom", bottom), ("right", right), ("top", top), ("wspace", wspace),
                     ("hspace", hspace)):
            if v is not _UNSET:
                setattr(self, k, None if v is None else float(v))
        import sys
        plt = sys.modules.get("matplotlib.pyplot")
        for fig in list(getattr(plt, "_figs", ())):
            fig._place_subplotspecs(self)

    def _params(self, fig=None):
        """The subplot parameters the cells are computed from: this grid's own, else the figure's (subplots_adjust's,
        else rcParams' when it was made), else rcParams', as matplotlib's get_subplot_params."""
        if fig is not None:
            pars = dict(getattr(fig, "_subplotpars", None) or fig._subplotpars0)
        else:
            from matplotlib import rcParams
            pars = {k: float(rcParams["figure.subplot." + k]) for k in _PARAMS}
        for k in _PARAMS:
            if getattr(self, k) is not None:
                pars[k] = getattr(self, k)
        if pars["left"] >= pars["right"]:
            raise ValueError("left cannot be >= right")
        if pars["bottom"] >= pars["top"]:
            raise ValueError("bottom cannot be >= top")
        return pars

    def get_grid_positions(self, fig=None):
        """(bottoms, tops, lefts, rights) of the cells, in figure fractions (matplotlib's formulas)."""
        def cells(lo, hi, n, space, ratios, reverse):
            tot = hi - lo
            cell = tot / (n + space * (n - 1))
            sep = space * cell
            norm = cell * n / sum(ratios)
            sizes = [r * norm for r in ratios]
            starts, ends, at = [], [], 0.0
            for i in range(n):
                if i:
                    at += sep
                starts.append(at)
                at += sizes[i]
                ends.append(at)
            if reverse:  # rows: from the top down
                return [hi - e for e in ends], [hi - s for s in starts]
            return [lo + s for s in starts], [lo + e for e in ends]
        p = self._params(fig)
        bottoms, tops = cells(p["bottom"], p["top"], self.nrows, p["hspace"], self.height_ratios, True)
        lefts, rights = cells(p["left"], p["right"], self.ncols, p["wspace"], self.width_ratios, False)
        return bottoms, tops, lefts, rights

    def _span(self, key, n):
        if isinstance(key, slice):
            idx = list(range(n))[key]
            return idx[0], idx[-1]
        k = int(key)
        if k < 0:
            k += n
        if not 0 <= k < n:
            raise IndexError("index %d is out of range for a grid of %d" % (key, n))
        return k, k

    def __getitem__(self, key):
        if isinstance(key, tuple):
            r, c = key
            r0, r1 = self._span(r, self.nrows)
            c0, c1 = self._span(c, self.ncols)
        else:  # a flat index, row by row
            i0, i1 = self._span(key, self.nrows * self.ncols)
            r0, c0 = divmod(i0, self.ncols)
            r1, c1 = divmod(i1, self.ncols)
        return SubplotSpec(self, r0, r1, c0, c1)

    def subplots(self, **kw):
        fig = self.figure
        return [[fig.add_subplot(self[r, c]) for c in range(self.ncols)] for r in range(self.nrows)]


class SubplotSpec:
    def __init__(self, gs, r0, r1, c0, c1):
        self._gs, self.rowspan, self.colspan = gs, range(r0, r1 + 1), range(c0, c1 + 1)

    def get_gridspec(self):
        return self._gs

    def _topmost(self):
        """the GridSpec at the top of the nesting (GridSpecFromSubplotSpec)"""
        gs = self._gs
        while isinstance(gs, GridSpecFromSubplotSpec):
            gs = gs._subplot_spec._gs
        return gs

    def _extents(self, fig=None):
        """(left, bottom, right, top) in figure fractions."""
        bottoms, tops, lefts, rights = self._gs.get_grid_positions(fig)
        # (the span's outer edges, as matplotlib's: overlapping cells, negative spacing, can reach past its end cells)
        rows, cols = self.rowspan, self.colspan
        return (min(lefts[c] for c in cols), min(bottoms[r] for r in rows), max(rights[c] for c in cols),
                max(tops[r] for r in rows))

    def get_position(self, fig=None):
        """(left, top-from-the-top, width, height) in figure fractions."""
        left, bottom, right, top = self._extents(fig)
        return (left, 1 - top, right - left, top - bottom)


class GridSpecFromSubplotSpec(GridSpec):
    def __init__(self, nrows, ncols, subplot_spec, wspace=None, hspace=None, width_ratios=None, height_ratios=None):
        # (its box the cell's as it is when positions are computed, so it moves with the grid, as matplotlib's)
        super().__init__(nrows, ncols, figure=subplot_spec.get_gridspec().figure, wspace=wspace, hspace=hspace,
                         width_ratios=width_ratios, height_ratios=height_ratios)
        self._subplot_spec = subplot_spec

    def _params(self, fig=None):
        pars = GridSpec._params(self, fig)
        pars["left"], pars["bottom"], pars["right"], pars["top"] = self._subplot_spec._extents(fig)
        # (a parent cell turned inside out by negative spacing is refused, as matplotlib's SubplotParams)
        if pars["left"] >= pars["right"]:
            raise ValueError("left cannot be >= right")
        if pars["bottom"] >= pars["top"]:
            raise ValueError("bottom cannot be >= top")
        return pars


try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
