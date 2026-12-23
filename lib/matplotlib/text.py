"""matplotlib.text for sagebrush: Text, a string's artist.  The texts a
Legend lists (get_texts(), get_title()) are Text objects whose get_text()
and set_text() read and change the legend's entry or title, as matplotlib's.

    import matplotlib.pyplot as plt
    fig, ax = plt.subplots()
    ax.plot([0, 1], label="a")
    print(ax.legend().get_texts()[0].get_text())   # a
"""


_HA, _VA = ("center", "right", "left"), ("top", "bottom", "center", "baseline", "center_baseline")


# (FontProperties' relative sizes: the factor of rcParams["font.size"], as matplotlib's font_scalings)
_SCALINGS = {"xx-small": 0.579, "x-small": 0.694, "small": 0.833, "medium": 1.0, "large": 1.200, "x-large": 1.440,
             "xx-large": 1.728, "larger": 1.2, "smaller": 0.833, None: 1.0}
_ALIASES = {"ha": "horizontalalignment", "va": "verticalalignment", "size": "fontsize", "c": "color"}


def _rotation(r):
    """A text's rotation as matplotlib keeps it: degrees in [0, 360) ('horizontal' 0, 'vertical' 90, None 0)."""
    if r is None or r == "horizontal":
        return 0.0
    if r == "vertical":
        return 90.0
    try:
        return float(r) % 360
    except (TypeError, ValueError):
        raise ValueError("rotation must be 'vertical', 'horizontal' or a number, not %s" % (r,)) from None


_PT = 100 / 72  # (pixels per point at 100 dpi, as pyplot's PT)


def _font_size(size):
    """A font size as matplotlib's FontProperties.set_size reads it: points, a
    name of _SCALINGS times rcParams["font.size"], at least 1.  Ported from
    Matplotlib 3.11.1 (font_manager.FontProperties.set_size), Matplotlib
    License (PSF-based)."""
    from matplotlib import rcParams
    if size is None:
        size = rcParams["font.size"]
    try:
        # (as CPython's float(): a value's own __float__ first; then bytes-like values as their ASCII text, b'9.25'
        # and memoryview(b'9.25') 9.25)
        if isinstance(size, (bytes, bytearray, memoryview)) and not hasattr(type(size), "__float__"):
            size = float(bytes(size).decode("ascii"))
        else:
            size = float(size)
    except ValueError:
        try:
            scale = _SCALINGS[size]
        except KeyError as err:
            raise ValueError("Size is invalid. Valid font size are " + ", ".join(map(str, _SCALINGS))) from err
        size = scale * float(rcParams["font.size"])
    return 1.0 if size < 1.0 else size


def _check_color(color):
    # (an invalid colour its ValueError, as matplotlib's set_color; one Sagebrush's converter cannot read yet (an
    # xkcd: name) kept as given, as before)
    from matplotlib.colors import to_rgba
    try:
        to_rgba(color)
    except NotImplementedError:
        pass


def _check(v, ok, what):
    if v not in ok:
        raise ValueError("%r is not a valid value for %s. Supported values are %s" % (v, what, ", ".join(map(repr, ok))))
    return v


class Text:
    """A string at (x, y): get_text() and set_text(s); its alignments,
    font size, color and visibility (a table cell's text draws with them)."""

    def __init__(self, x=0, y=0, text="", *, horizontalalignment="left", verticalalignment="baseline", fontsize=None,
                 color=None, visible=True, **kwargs):
        from matplotlib import rcParams
        for a, k in _ALIASES.items():
            if a in kwargs:
                if k in kwargs or (k == "horizontalalignment" and horizontalalignment != "left") or \
                        (k == "verticalalignment" and verticalalignment != "baseline") or \
                        (k == "fontsize" and fontsize is not None) or (k == "color" and color is not None):
                    raise TypeError("Got both %r and %r, which are aliases of one another" % (a, k))
                v = kwargs.pop(a)
                if k == "horizontalalignment":
                    horizontalalignment = v
                elif k == "verticalalignment":
                    verticalalignment = v
                elif k == "fontsize":
                    fontsize = v
                else:
                    color = v
        self._x, self._y = x, y
        self._text = "" if text is None else str(text)
        self._get = self._set = None
        self._ha, self._va = _check(horizontalalignment, _HA, "align"), _check(verticalalignment, _VA, "align")
        self._size = _font_size(fontsize)
        if color is not None:
            _check_color(color)
        self._color = rcParams["text.color"] if color is None else color
        self._visible = bool(visible)
        # (what an Axes draws it with, Axes.add_artist: its rotation in degrees, box, zorder (3), clipping, alpha and
        # coordinates (transData, or transAxes))
        self._rotation = _rotation(kwargs.pop("rotation", 0))
        self._bbox = kwargs.pop("bbox", None)
        self._zorder = kwargs.pop("zorder", 3)
        self._clip_on = kwargs.pop("clip_on", False)
        self._alpha = kwargs.pop("alpha", None)
        self._transform = kwargs.pop("transform", None)
        self._prim, self.axes = None, None

    @classmethod
    def _bound(cls, get, set_, own=()):
        # (a text another artist owns: get() and set_(s) its string there, as a legend's entry; own, the properties
        # it keeps itself, which the owner draws it with: a legend title's fontsize)
        t = cls()
        t._get, t._set, t._owns = get, set_, frozenset(own)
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

    def _own(self, what):
        if self._get is not None and what not in self.__dict__.get("_owns", ()):
            raise NotImplementedError("set_%s of a legend's, a title's or an axis label's text is not in Sagebrush yet"
                                      % what)

    def get_horizontalalignment(self):
        return self._ha

    def set_horizontalalignment(self, align):
        self._own("horizontalalignment")
        self._ha = _check(align, _HA, "align")

    def get_verticalalignment(self):
        return self._va

    def set_verticalalignment(self, align):
        self._own("verticalalignment")
        self._va = _check(align, _VA, "align")

    get_ha, set_ha, get_va, set_va = get_horizontalalignment, set_horizontalalignment, get_verticalalignment, set_verticalalignment

    def get_fontsize(self):
        return self._size

    def set_fontsize(self, size):
        self._own("fontsize")
        self._size = _font_size(size)

    def get_color(self):
        return self._color

    def set_color(self, color):
        self._own("color")
        _check_color(color)
        self._color = color

    def get_visible(self):
        return self._visible

    def set_visible(self, b):
        self._own("visible")
        self._visible = bool(b)

    def get_position(self):
        return (self._x, self._y)

    def set_position(self, xy):
        self._own("position")
        self._x, self._y = xy

    def get_rotation(self):
        return self._rotation

    def set_rotation(self, s):
        self._rotation = _rotation(s)

    def get_zorder(self):
        return self._zorder

    def set_zorder(self, z):
        self._zorder = z
        if self._prim is not None:
            self._prim.options["zorder"] = z

    def get_transform(self):
        return self._transform

    def set_transform(self, t):
        self._transform = t

    def draw(self, renderer):
        """As matplotlib's, when its Axes is drawn (Figure._predraw): what it draws, its string, position and
        rotation as they are now; a subclass may place it first."""
        if self._prim is not None:
            from _graphics import to_color
            o = self._prim.options
            self._prim.x, self._prim.y = float(self._x), float(self._y)
            self._prim.string = self.get_text()
            o["rotation"] = self._rotation
            # (its color, alpha, visibility, size and alignment as they are now: set_color, set_visible, set_alpha
            # after it was added are drawn, as matplotlib's)
            o["color"] = to_color(self._color)
            o["alpha"] = None if self._alpha is None else float(self._alpha)
            o["hidden"] = not self._visible
            o["fontsize"] = float(self._size) * _PT
            o["horizontal_alignment"], o["vertical_alignment"] = self._ha, self._va

    def get_alpha(self):
        return self._alpha

    def set_alpha(self, alpha):
        self._alpha = None if alpha is None else float(alpha)

    def __repr__(self):
        return "Text(%r, %r, %r)" % (self._x, self._y, self.get_text())


try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
