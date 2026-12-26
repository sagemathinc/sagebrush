"""matplotlib.collections for sagebrush: LineCollection, segments drawn as
one artist (Axes.add_collection), and PathCollection, the class of what
scatter returns (here only empty, PathCollection(None), as networkx makes it
for no nodes).

    import matplotlib.pyplot as plt
    from matplotlib.collections import LineCollection
    fig, ax = plt.subplots()
    ax.add_collection(LineCollection([[(0, 0), (1, 1)], [(0, 1), (1, 0)]], colors="k"))
"""

from matplotlib.pyplot import _LineCollection, _LC_PROPS, _LC_INERT


class LineCollection(_LineCollection):
    """Segments, each a sequence of (x, y) points, drawn as lines by Axes.add_collection: colors, linewidths,
    linestyles and alpha each one or one per segment in turn; zorder 2 unless given (matplotlib's)."""

    def __init__(self, segments, *, zorder=None, **kw):
        import numpy as np
        from _graphics import Line
        prims = []
        for seg in segments:
            a = np.asarray(seg, dtype=float)
            if a.ndim != 2 or a.shape[1] != 2:
                raise ValueError("'vertices' must be 2D with shape (N, 2), but your input has shape %s" % (tuple(a.shape),))
            # (a point not finite breaks the line there, as matplotlib's path; the finite ones are drawn)
            pts = a.tolist()
            prims.append(Line([x for x, _ in pts], [y for _, y in pts], legend_role="none"))
        n = len(prims)
        prims = prims or [Line([], [], nodata=True)]
        prims[0].options["legend_role"] = "child"
        super().__init__(prims, n, None)
        self.set_label("")
        # (matplotlib's aliases: colors/color, linewidths/linewidth/lw, linestyles/linestyle/ls/dashes)
        names = {"colors": "color", "c": "color", "linewidths": "linewidth", "lw": "linewidth", "linestyles": "linestyle",
                 "ls": "linestyle", "dashes": "linestyle", "edgecolor": "color", "edgecolors": "color", "ec": "color"}
        values = kw.pop("array", None)
        for k, v in kw.items():
            name = names.get(k, k)
            f = getattr(self, "set_" + name, None)
            if f is not None:
                if v is not None or name == "transform":  # (None: the figure's pixels)
                    f(v)
            elif k not in _LC_PROPS:
                raise AttributeError("LineCollection.set() got an unexpected keyword argument '%s'" % k)
            elif k not in _LC_INERT:
                raise NotImplementedError("LineCollection(%s=): not supported by sagebrush's matplotlib" % k)
        if zorder is not None:
            self.set_zorder(zorder)
        if values is not None:
            self.set_array(values)
        self._paint()  # (drawn with its own defaults, rcParams' lines.color and linewidth, as matplotlib's)

    def set_array(self, A):
        import numpy as np
        from matplotlib.pyplot import get_cmap
        if A is None:
            self._values = self._mask = self._mapped_colors = None
            self._prims[0]._on_draw = None
            self._paint()
            return
        data = np.asarray(A).copy()
        if data.ndim != 1:
            raise ValueError("Collections can only map rank 1 arrays")
        mask = ~np.isfinite(data)
        if hasattr(A, "mask"):
            mask = mask | np.asarray(A.mask, dtype=bool)
        self.set_cmap(get_cmap(self.get_cmap()))
        self._values, self._mask = data, mask
        self.autoscale_None()
        self._prims[0]._on_draw = self._update_colors

    def autoscale(self):
        self._autoscale(None, None)

    def autoscale_None(self):
        self._autoscale(*self.get_clim())

    def _autoscale(self, vmin, vmax):
        import numpy as np
        from matplotlib.pyplot import _norm_for
        if getattr(self, "_values", None) is None:
            raise TypeError("You must first set_array for mappable")
        if vmin is not None and vmax is not None:
            return
        norm = _norm_for(None, vmin, vmax)
        if self._values.size:
            # A wholly masked array sets zero bounds. An empty array leaves them unset.
            valid = self._values[~self._mask]
            norm.autoscale_None(valid if valid.size else np.array([0.]))
        self._set_clim((norm.vmin, norm.vmax))

    def _update_colors(self):
        # A supplied edge color takes precedence over the scalar mapping.
        if getattr(self, "_explicit_color", False):
            return
        import numpy as np
        from matplotlib.pyplot import _norm_for
        norm = _norm_for(None, *self.get_clim())
        values = self._values
        if isinstance(self._alpha, np.ndarray):
            if self._alpha.size != values.size:
                raise ValueError(f"Data array shape, {values.shape} is incompatible with alpha array shape, "
                                 f'{self._alpha.shape}. This can occur with the deprecated behavior of the "flat" '
                                 'shading option, in which a row and/or column of the data array is dropped.')
            self._alpha = self._alpha.reshape(values.shape)
        if values.size:
            # Only set_array masks invalid values. Later writes go through Normalize
            # (including its zero-width range) and the colormap's bad/under/over colors.
            normalized = norm(values)
            normalized[self._mask] = np.nan
            self._mapped_colors = self.get_cmap()(normalized, alpha=self._alpha)
        else:
            self._mapped_colors = np.empty((0, 4))
        self._paint()

    def get_array(self):
        values = getattr(self, "_values", None)
        if values is not None and self._mask.any():
            raise NotImplementedError(
                "LineCollection.get_array() is not supported for masked or non-finite input values "
                "because Sagebrush lacks numpy.ma. set_array(), drawing, get_colors(), colorbars "
                "and set_clim() still work.")
        return values

    def get_segments(self):
        """Each segment's points, those not finite left out, as matplotlib's."""
        import numpy as np
        out = []
        for s in super().get_segments():
            keep = np.all(np.isfinite(s), axis=1)
            out.append(s[keep])
        return out

    def __repr__(self):
        return "<matplotlib.collections.LineCollection object at 0x%x>" % (id(self) & 0xffffffffffff)


class PathCollection:
    """What scatter returns, as a class; made here only empty (paths None), an artist that draws nothing."""

    def __init__(self, paths, sizes=None, **kw):
        if paths is not None:
            raise NotImplementedError("PathCollection(paths): Sagebrush's matplotlib makes a PathCollection with scatter")
        self._z, self._label, self.axes = 1, "", None

    def set_zorder(self, z):
        self._z = 1 if z is None else z

    def get_zorder(self):
        return self._z

    def set_label(self, s):
        self._label = "" if s is None else str(s)

    def get_label(self):
        return self._label

    def get_offsets(self):
        import numpy as np
        return np.zeros((1, 2))  # (matplotlib's default offsets)

    def __repr__(self):
        return "<matplotlib.collections.PathCollection object at 0x%x>" % (id(self) & 0xffffffffffff)


try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
