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


class LineCollection(_LineCollection):
    """Segments, each a sequence of (x, y) points, drawn as lines by Axes.add_collection: colors, linewidths,
    linestyles and alpha each one or one per segment in turn; zorder 2 unless given (matplotlib's)."""

    def __init__(self, segments, *, zorder=None, **kw):
        import numpy as np
        from _graphics import Line
        prims = []
        for seg in segments:
            a = np.asarray(seg, dtype=float).reshape(-1, 2)
            pts = [(x, y) for x, y in a.tolist()]
            ok = all(math.isfinite(x) and math.isfinite(y) for x, y in pts)
            prims.append(Line([x for x, _ in pts], [y for _, y in pts], legend_role="none") if ok and pts else Line([], [], legend_role="none"))
        n = len(prims)
        prims = prims or [Line([], [], nodata=True)]
        prims[0].options["legend_role"] = "child"
        super().__init__(prims, n, None)
        self.set_label("")
        # (matplotlib's aliases: colors/color, linewidths/linewidth/lw, linestyles/linestyle/ls/dashes)
        names = {"colors": "color", "c": "color", "linewidths": "linewidth", "lw": "linewidth", "linestyles": "linestyle",
                 "ls": "linestyle", "dashes": "linestyle", "edgecolor": "color", "edgecolors": "color", "ec": "color"}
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

    def __repr__(self):
        return "<matplotlib.collections.LineCollection object at 0x%x>" % (id(self) & 0xffffffffffff)


class PathCollection:
    """What scatter returns, as a class; made here only empty (paths None), an artist that draws nothing."""

    def __init__(self, paths, sizes=None, **kw):
        if paths is not None:
            raise NotImplementedError("PathCollection(paths): Sagebrush's matplotlib makes a PathCollection with scatter")
        self._z, self._label = 1, ""

    def set_zorder(self, z):
        self._z = z

    def get_zorder(self):
        return self._z

    def set_label(self, s):
        self._label = "" if s is None else str(s)

    def get_label(self):
        return self._label

    def get_offsets(self):
        import numpy as np
        return np.zeros((0, 2))

    def __repr__(self):
        return "<matplotlib.collections.PathCollection object at 0x%x>" % (id(self) & 0xffffffffffff)


try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
