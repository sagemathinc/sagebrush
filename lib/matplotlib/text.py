"""matplotlib.text for sagebrush: Text, a string's artist.  The texts a
Legend lists (get_texts(), get_title()) are Text objects whose get_text()
and set_text() read and change the legend's entry or title, as matplotlib's.

    import matplotlib.pyplot as plt
    fig, ax = plt.subplots()
    ax.plot([0, 1], label="a")
    print(ax.legend().get_texts()[0].get_text())   # a
"""


class Text:
    """A string at (x, y): get_text() and set_text(s)."""

    def __init__(self, x=0, y=0, text="", **kwargs):
        self._x, self._y = x, y
        self._text = "" if text is None else str(text)
        self._get = self._set = None

    @classmethod
    def _bound(cls, get, set_):
        # (a text another artist owns: get() and set_(s) its string there, as a legend's entry)
        t = cls()
        t._get, t._set = get, set_
        return t

    def get_text(self):
        """The string."""
        return self._get() if self._get is not None else self._text

    def set_text(self, s):
        """Set the string (None is '', anything else str(s), as matplotlib's)."""
        s = "" if s is None else str(s)
        if self._set is not None:
            self._set(s)
        else:
            self._text = s

    def __repr__(self):
        return "Text(%r, %r, %r)" % (self._x, self._y, self.get_text())


try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
