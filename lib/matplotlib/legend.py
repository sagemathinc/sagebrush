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


def _title_size(prop, default):
    """The title's size in points from font properties prop (a dict, only
    its 'size' in Sagebrush, or a FontProperties: its size), default (a size,
    or None for rcParams["font.size"]) where a dict has none."""
    from matplotlib.text import _font_size
    from matplotlib.font_manager import FontProperties
    if isinstance(prop, FontProperties):
        # (its own size, rcParams["font.size"] as it was made when none was given, never default: as matplotlib's)
        return FontProperties.get_size(prop)  # (not a subclass's get_size: as matplotlib's)
    if not isinstance(prop, dict):
        raise NotImplementedError("a legend title's font properties other than a dict or FontProperties are not in "
                                  "Sagebrush yet")
    if set(prop) - {"size"}:
        # (font properties other than the size: refused, rather than drawn without them)
        raise NotImplementedError("a legend title's font properties %s are not in Sagebrush yet"
                                  % ", ".join(sorted(map(str, set(prop) - {"size"}))))
    return _font_size(prop["size"] if "size" in prop else default)


class Legend:
    """The legend of an Axes."""

    def __init__(self, ax, entries=(), title=None, loc=None, anchor=None, pad=None, fontsize=None, title_fontsize=None):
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
        """Set the title ('' or None for none); prop, its font properties: a
        dict ({'size': ...}: points or a named size; a prop without one the
        default size, as matplotlib's FontProperties) or a FontProperties."""
        # (the title set before prop is read: a prop refused leaves the new title at the size it had, as matplotlib's)
        self._title = None if title is None or title == "" else str(title)
        if prop is not None:
            self._title_text._size = _title_size(prop, None)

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
                     ("legend_pad", self._pad), ("legend_fontsize", self._fontsize),
                     ("legend_title_fontsize", self._title_text.get_fontsize())):
            if v is not None:
                o[k] = v
        return o

    def __repr__(self):
        return "Legend"


try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
