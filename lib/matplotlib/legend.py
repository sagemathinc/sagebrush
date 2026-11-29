"""matplotlib.legend for sagebrush: the Legend an Axes' legend() returns
(ax.get_legend() too): its texts and title as Text objects, set_title,
set_visible, remove and legend_handles, as matplotlib's.  Its entries are
what they were when it was made: an artist changed afterwards keeps its
swatch, as matplotlib's legend handles are copies.

    import matplotlib.pyplot as plt
    fig, ax = plt.subplots()
    ax.plot([0, 1], label="a")
    leg = ax.legend(title="T")
    leg.set_title("New")
"""

from matplotlib.text import Text


class Legend:
    """The legend of an Axes."""

    def __init__(self, ax):
        self._ax = ax

    def _entries(self):
        return self._ax._opts.get("legend_entries") or []

    def get_texts(self):
        """The entries' texts, Text objects (set_text changes the legend)."""
        def entry(i):
            def get():
                return str(self._entries()[i][1])

            def set_(s):
                es = list(self._entries())
                es[i] = (es[i][0], s)
                self._ax._opts["legend_entries"] = es
            return Text._bound(get, set_)
        return [entry(i) for i in range(len(self._entries()))]

    def get_title(self):
        """The title, a Text ('' for none)."""
        return Text._bound(lambda: self._ax._opts.get("legend_title") or "", self.set_title)

    def set_title(self, title, prop=None):
        """Set the title ('' or None for none)."""
        if title:
            self._ax._opts["legend_title"] = str(title)
        else:
            self._ax._opts.pop("legend_title", None)

    def get_visible(self):
        return self._ax._opts.get("legend") is not False

    def set_visible(self, b):
        self._ax._opts["legend"] = bool(b)

    def remove(self):
        """Take the legend off its Axes (get_legend() is None after)."""
        for k in ("legend", "legend_entries", "legend_title", "legend_loc", "legend_anchor", "legend_pad"):
            self._ax._opts.pop(k, None)
        self._ax.__dict__.pop("_legend_obj", None)

    @property
    def legend_handles(self):
        """The entries' handles: the artists as they were when the legend was made."""
        from matplotlib.pyplot import _handle_artist
        return [_handle_artist(p) for p, _ in self._entries()]

    def __repr__(self):
        return "Legend"
