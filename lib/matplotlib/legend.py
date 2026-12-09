"""matplotlib.legend for sagebrush: the Legend an Axes' legend() returns
(ax.get_legend() too): its texts and title as Text objects, set_title,
set_visible, remove and legend_handles, as matplotlib's.  A Legend keeps
its own entries, title and visibility: the Axes draws the one legend()
made last, and a Legend replaced since changes only itself.  Its entries
are what they were when it was made: an artist changed afterwards keeps
its swatch, as matplotlib's legend handles are copies.

    import matplotlib.pyplot as plt
    fig, ax = plt.subplots()
    ax.plot([0, 1], label="a")
    leg = ax.legend(title="T")
    leg.set_title("New")
"""

from matplotlib.text import Text


class Legend:
    """The legend of an Axes."""

    def __init__(self, parent, handles, labels, *, loc=None, title=None, fontsize=None):
        """Legend(parent, handles, labels), as matplotlib's: an entry for each handle (what plot, bar... returned)
        with its label, each artist as it is now.  As matplotlib's, it isn't the Axes' legend (get_legend())."""
        from matplotlib.pyplot import _handle_prim, _snapshot, _LEGEND_LOCS, rcParams
        from matplotlib.text import _font_size
        entries = [(_snapshot(_handle_prim(h)), str(s)) for h, s in zip(handles, labels)]
        if loc is None:
            loc = rcParams.get("legend.loc", "best")
        if isinstance(loc, str) and loc not in _LEGEND_LOCS:
            raise ValueError("%r is not a valid value for loc." % loc)
        size = _font_size(fontsize if fontsize is not None else rcParams.get("legend.fontsize", "medium"))
        self._init(parent, entries, None if title is None else str(title), loc, None, None, size)

    @classmethod
    def _make(cls, ax, entries, title=None, loc=None, anchor=None, pad=None, fontsize=None):
        # (the Legend Axes.legend makes, from (primitive, label) pairs it has checked)
        leg = cls.__new__(cls)
        leg._init(ax, entries, title, loc, anchor, pad, fontsize)
        return leg

    def _init(self, ax, entries, title, loc, anchor, pad, fontsize):
        self._ax = ax
        self._fontsize = fontsize  # (the entries' size in points; None the default)
        self._entries = [list(e) for e in entries]
        self._title, self._visible = title, True
        self._loc, self._anchor, self._pad = loc, anchor, pad

        def entry(i):
            def set_(s):
                self._entries[i][1] = s
            return Text._bound(lambda: str(self._entries[i][1]), set_)
        # (the same Text objects each time, as matplotlib's)
        self._texts = [entry(i) for i in range(len(self._entries))]
        if fontsize is not None:
            for t in self._texts:
                t._size = float(fontsize)
        self._title_text = Text._bound(lambda: self._title or "", self.set_title)
        from matplotlib.pyplot import _handle_artist
        self._handles = [_handle_artist(p) for p, _ in self._entries]

    def get_texts(self):
        """The entries' texts, Text objects (set_text changes the legend)."""
        return list(self._texts)

    def get_title(self):
        """The title, a Text ('' for none)."""
        return self._title_text

    def set_title(self, title, prop=None):
        """Set the title ('' or None for none)."""
        self._title = None if title is None or title == "" else str(title)

    def get_visible(self):
        return self._visible

    def set_visible(self, b):
        self._visible = bool(b)

    def remove(self):
        """Take the legend off its Axes (get_legend() is None after).  As matplotlib's, this clears the Axes'
        legend, even if another has replaced this one since."""
        self._ax.__dict__.pop("_legend_obj", None)
        # (a figure's legend (Figure.legend): out of fig.legends too, as matplotlib's)
        fig = self._ax.__dict__.get("_legend_figure")
        if fig is not None:
            fig.legends[:] = [g for g in fig.legends if g is not self]

    @property
    def legend_handles(self):
        """The entries' handles: the artists as they were when the legend was made."""
        return list(self._handles)

    def _options(self):
        # (the panel options the Axes draws this legend with)
        o = {"legend": self._visible, "legend_entries": [tuple(e) for e in self._entries]}
        for k, v in (("legend_title", self._title), ("legend_loc", self._loc), ("legend_anchor", self._anchor),
                     ("legend_pad", self._pad), ("legend_fontsize", self._fontsize)):
            if v is not None:
                o[k] = v
        return o

    def __repr__(self):
        return "Legend"


try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
