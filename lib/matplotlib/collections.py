"""matplotlib.collections for sagebrush: LineCollection, segments drawn as
one artist (Axes.add_collection), and PathCollection, the class of what
scatter returns (here only empty, PathCollection(None), as networkx makes it
for no nodes).

    import matplotlib.pyplot as plt
    from matplotlib.collections import LineCollection
    fig, ax = plt.subplots()
    ax.add_collection(LineCollection([[(0, 0), (1, 1)], [(0, 1), (1, 0)]], colors="k"))
"""

import math

from matplotlib.pyplot import _LineCollection, _LC_PROPS, _LC_INERT


class _Masked:
    def __repr__(self):
        return "masked"


_masked = _Masked()


class _MaskedValues:
    """A collection's live data and mask. Basic slices share both arrays."""

    def __init__(self, data, mask):
        self.data, self.mask = data, mask
        self.dtype, self.shape = data.dtype, data.shape
        self.ndim, self.size = data.ndim, data.size

    def __len__(self):
        return len(self.data)

    def __iter__(self):
        for i in range(len(self)):
            yield self[i]

    def __array__(self, dtype=None, copy=None):
        import numpy as np
        return np.asarray(self.data, dtype=dtype, copy=copy)

    def __getitem__(self, key):
        import numpy as np
        data, mask = self.data[key], self.mask[key]
        if isinstance(data, np.ndarray):
            return _MaskedValues(data, mask)
        return _masked if mask else data

    def __setitem__(self, key, value):
        self.data[key] = value
        self.mask[key] = False

    def tolist(self):
        out = self.data.astype(object)
        out[self.mask] = None
        return out.tolist()

    def filled(self, fill_value=None):
        if not self.mask.any():
            return self.data
        if fill_value is None:
            fill_value = 999999 if self.dtype.kind in "iu" else 1e20
        out = self.data.copy()
        out[self.mask] = fill_value
        return out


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
                if v is not None:
                    f(v)
            elif k not in _LC_PROPS:
                raise AttributeError("LineCollection.set() got an unexpected keyword argument '%s'" % k)
            elif k not in _LC_INERT:
                raise NotImplementedError("LineCollection(%s=): not supported by sagebrush's matplotlib" % k)
        if zorder is not None:
            self.set_zorder(zorder)
        if values is not None:
            from matplotlib.pyplot import get_cmap, _norm_for
            self._values = np.asarray(values).copy()
            if self._values.ndim != 1:
                raise ValueError("Collections can only map rank 1 arrays")
            self.set_cmap(get_cmap(self.get_cmap()))
            norm = _norm_for(None, *self.get_clim())
            self._mask = ~np.isfinite(self._values)
            if hasattr(values, "mask"):
                self._mask = self._mask | np.asarray(values.mask, dtype=bool)
            finite = self._values[~self._mask]
            if self._values.size:
                norm.autoscale_None(finite if finite.size else np.array([0.]))
            self._clim = (norm.vmin, norm.vmax)
            self._prims[0]._on_draw = self._update_colors
        self._paint()  # (drawn with its own defaults, rcParams' lines.color and linewidth, as matplotlib's)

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
            # In-place writes can introduce nonfinite values without changing the explicit mask.
            normalized = norm(values)
            normalized[self._mask | ~np.isfinite(values)] = np.nan
            self._mapped_colors = self.get_cmap()(normalized, alpha=self._alpha)
        else:
            self._mapped_colors = np.empty((0, 4))
        self._paint()

    def get_array(self):
        values = getattr(self, "_values", None)
        if values is None or not self._mask.any():
            return values
        return _MaskedValues(values, self._mask)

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
