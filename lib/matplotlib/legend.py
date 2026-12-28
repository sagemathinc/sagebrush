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

from matplotlib._zorder import OwnZorder
from matplotlib.text import Text


# (the places matplotlib's "outside <place>" puts a figure's legend)
_OUTSIDE_LOCS = ("upper left", "upper center", "upper right", "right upper", "right center", "right lower",
                 "lower right", "lower center", "lower left", "left lower", "left center", "left upper")


def _title_size(prop, default):
    """The title's size in points from font properties prop (a dict; only
    its 'size' is in Sagebrush), default (a size, or None for
    rcParams["font.size"]) where prop has none."""
    from matplotlib.text import _font_size
    if not isinstance(prop, dict):
        raise NotImplementedError("a legend title's font properties other than a dict are not in Sagebrush yet")
    if set(prop) - {"size", "weight"}:
        # (font properties other than the size and the weight: refused, rather than drawn without them)
        raise NotImplementedError("a legend title's font properties %s are not in Sagebrush yet"
                                  % ", ".join(sorted(map(str, set(prop) - {"size", "weight"}))))
    return _font_size(prop["size"] if "size" in prop else default)


class Legend(OwnZorder):
    """The legend of an Axes."""

    _class_zorder = 5

    def __init__(self, parent, handles, labels, *, loc=None, title=None, fontsize=None, title_fontsize=None):
        """Legend(parent, handles, labels), as matplotlib's: an entry for each handle (what plot, bar... returned)
        with its label, each artist as it is now; parent an Axes or a Figure.  As matplotlib's, it isn't the
        parent's legend (get_legend()), and remove() refuses it."""
        from matplotlib.pyplot import Axes, Figure, _handle_prim, _snapshot, _legend_loc, rcParams
        from matplotlib.text import _font_size
        if not isinstance(parent, (Axes, Figure)):
            raise TypeError("Legend needs either Axes or FigureBase as parent")
        # (a label None: an empty text, as matplotlib's)
        entries = [(_snapshot(_handle_prim(h)), "" if s is None else str(s)) for h, s in zip(handles, labels)]
        if loc is None:
            loc = rcParams.get("legend.loc", "best")
            if isinstance(loc, bool):
                loc = int(loc)
            if isinstance(parent, Figure) and loc in ("best", 0):
                loc = "upper right"
        if isinstance(parent, Figure):
            # (a figure's legend: not "best", which places it by the data; "outside ..." names, as matplotlib's)
            if loc in ("best", 0) and not isinstance(loc, bool):
                raise ValueError("Automatic legend placement (loc='best') not implemented for figure legend")
            if isinstance(loc, str) and loc.startswith("outside "):
                if loc[8:] not in _OUTSIDE_LOCS:
                    raise ValueError("%r is not a valid value for loc." % loc)
            else:
                loc = _legend_loc(loc)
        else:
            loc = _legend_loc(loc)
        size = _font_size(fontsize if fontsize is not None else rcParams.get("legend.fontsize", "medium"))
        # (the title's size: title_fontsize, else rcParams["legend.title_fontsize"] (None: rcParams["font.size"]))
        tsize = _font_size(title_fontsize if title_fontsize is not None else rcParams.get("legend.title_fontsize"))
        self._init(parent, entries, None if title is None else str(title), loc, None, None, size, tsize)
        self._attached = False

    @classmethod
    def _make(cls, ax, entries, title=None, loc=None, anchor=None, pad=None, fontsize=None, title_fontsize=None):
        # (the Legend Axes.legend makes, from (primitive, label) pairs it has checked)
        leg = cls.__new__(cls)
        leg._init(ax, entries, title, loc, anchor, pad, fontsize, title_fontsize)
        leg._attached = True
        return leg

    def _init(self, ax, entries, title, loc, anchor, pad, fontsize, title_fontsize):
        self._ax = ax
        # (its owner, as matplotlib's: an Axes' legend has that Axes and its figure; a figure's legend (Figure.legend,
        # made on an overlay Axes of its own, or Legend(fig, ...) made directly) the figure and no Axes.  parent is the
        # one, isaxes says which)
        from matplotlib.pyplot import Figure
        fig = ax if isinstance(ax, Figure) else ax.__dict__.get("_legend_figure")
        self.parent, self.isaxes = (ax, True) if fig is None else (fig, False)
        self._axes, self._figure = (ax, ax.figure) if fig is None else (None, fig)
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
        # (the title's size its own: set_title(prop=...) or get_title().set_fontsize(), drawn at it)
        self._title_text = Text._bound(lambda: self._title or "", self.set_title, own=("fontsize",))
        if title_fontsize is not None:
            self._title_text._size = float(title_fontsize)
        from matplotlib.pyplot import _handle_artist
        self._handles = [_handle_artist(p) for p, _ in self._entries]

    def get_texts(self):
        """The entries' texts, Text objects (set_text changes the legend)."""
        return list(self._texts)

    def get_title(self):
        """The title, a Text ('' for none)."""
        return self._title_text

    def set_title(self, title, prop=None):
        """Set the title ('' or None for none); prop, a dict of its font
        properties ({'size': ...}: points or a named size; a prop without one
        the default size, as matplotlib's FontProperties)."""
        # (the title set before prop is read: a prop refused leaves the new title at the size it had, as matplotlib's)
        self._title = None if title is None or title == "" else str(title)
        if prop is not None:
            self._title_text._size = _title_size(prop, None)
            self._title_text.set_fontweight(prop.get("weight"))

    @property
    def axes(self):
        """The Axes the legend is in: None for a figure's legend, and after remove()."""
        return self._axes

    @axes.setter
    def axes(self, ax):
        # (as matplotlib's Artist: set once, then only to itself or None)
        if ax is not None and self._axes is not None and ax is not self._axes:
            raise ValueError("Can not reset the Axes. You are probably trying to reuse an artist in more than one "
                             "Axes which is not supported")
        self._axes = ax

    @property
    def figure(self):
        """The figure the legend is in (None after remove())."""
        return self._figure

    @figure.setter
    def figure(self, fig):
        # (as matplotlib's Artist: set once, then only to itself)
        if self._figure is fig:
            return
        if self._figure is not None:
            raise RuntimeError("Can not put single artist in more than one figure")
        self._figure = fig

    def get_figure(self, root=False):
        """The figure the legend is in (None after remove()); root as matplotlib's, the same figure here (Sagebrush
        has no subfigures)."""
        return self._figure

    def get_visible(self):
        return self._visible

    def set_visible(self, b):
        self._visible = bool(b)

    def remove(self):
        """Take the legend off its Axes (get_legend() is None after).  As matplotlib's, this clears the Axes'
        legend, even if another has replaced this one since; a Legend made directly, never added, can't be removed."""
        if not self._attached:
            raise NotImplementedError("cannot remove artist")
        # (a figure's legend (Figure.legend): out of the figure's legends list too, as matplotlib's, whose
        # list.remove raises ValueError for one removed already (an Axes' legend's second remove() is silent))
        legends = self._ax.__dict__.get("_figure_legends")
        if legends is not None:
            legends.remove(self)
        self._ax.__dict__.pop("_legend_obj", None)
        # (no longer in an Axes or a figure, as matplotlib's Artist.remove; parent stays)
        self._axes = self._figure = None

    @property
    def legend_handles(self):
        """The entries' handles: the artists as they were when the legend was made."""
        return list(self._handles)

    def _options(self):
        # (the panel options the Axes draws this legend with)
        o = {"legend": self._visible, "legend_entries": [tuple(e) for e in self._entries], "legend_z": self.zorder}
        for k, v in (("legend_title", self._title), ("legend_loc", self._loc), ("legend_anchor", self._anchor),
                     ("legend_pad", self._pad), ("legend_fontsize", self._fontsize),
                     ("legend_title_fontsize", self._title_text.get_fontsize()),
                     ("legend_weights", [t._bold() for t in self._texts] if any(t._bold() for t in self._texts) else None),
                     ("legend_title_weight", "bold" if self._title_text._bold() else None),
                     ("legend_ncols", int(getattr(self, "_ncols", 1)) if getattr(self, "_ncols", 1) != 1 else None)):
            if v is not None:
                o[k] = v
        return o

    def __repr__(self):
        return "Legend"


try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
