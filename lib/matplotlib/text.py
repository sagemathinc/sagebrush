"""matplotlib.text for sagebrush: Text, a string's artist.  The texts a
Legend lists (get_texts(), get_title()) are Text objects whose get_text()
and set_text() read and change the legend's entry or title, as matplotlib's.

    import matplotlib.pyplot as plt
    fig, ax = plt.subplots()
    ax.plot([0, 1], label="a")
    print(ax.legend().get_texts()[0].get_text())   # a
"""

from matplotlib import _WEIGHTS

_HA, _VA = ("center", "right", "left"), ("top", "bottom", "center", "baseline", "center_baseline")


# (FontProperties' relative sizes: the factor of rcParams["font.size"], as matplotlib's font_scalings)
_SCALINGS = {"xx-small": 0.579, "x-small": 0.694, "small": 0.833, "medium": 1.0, "large": 1.200, "x-large": 1.440,
             "xx-large": 1.728, "larger": 1.2, "smaller": 0.833, None: 1.0}
_ALIASES = {"ha": "horizontalalignment", "va": "verticalalignment", "size": "fontsize", "c": "color"}


def _font_weight(weight, warn=True):
    """A font weight as matplotlib's FontProperties.set_weight reads it: a name of _WEIGHTS or a whole number from 0
    to 1000, None rcParams["font.weight"]. One matplotlib draws in DejaVu Sans ExtraLight (under 300), which
    Sagebrush doesn't have, warns that it is drawn in the regular weight. Ported from Matplotlib 3.11.1
    (font_manager.FontProperties.set_weight), Matplotlib License (PSF-based)."""
    from matplotlib import rcParams
    if weight is None:
        weight = rcParams["font.weight"]
    if weight not in _WEIGHTS:
        given = weight
        try:
            weight = int(weight)
        except ValueError:
            weight = -1
        if not 0 <= weight <= 1000:
            raise ValueError("weight=%r is invalid" % (given,))
    if warn and _WEIGHTS.get(weight, weight) < 300:
        import warnings
        warnings.warn("Sagebrush's matplotlib has no light font: text of weight %r is drawn in the regular weight."
                      % (weight,), UserWarning, stacklevel=3)
    return weight


def _is_bold(weight):
    """Whether matplotlib draws a weight in DejaVu Sans Bold: the nearer of its two weights, 400 and 700 (550 is bold)."""
    return _WEIGHTS.get(weight, weight) >= 550


_FONT_KEYS = ("fontproperties", "font", "font_properties")


def _font_props(fp, what):
    """a font property ("weight", "size") that font= or fontproperties= gives, as matplotlib's FontProperties of it: None,
    rcParams' default, when it doesn't name one"""
    if isinstance(fp, dict):
        return fp.get(what, fp.get("font" + what))
    get = getattr(fp, "get_" + what, None)
    return None if get is None else get()


def _weight_arg(fontdict, kw, update=True):
    """(given, weight): the font weight a text's properties give, fontdict's and then the keywords', each checked as
    matplotlib's Text sets them one after the other: weight= or its alias fontweight= (both a TypeError), over the one of
    font= or fontproperties=, whose default weight counts too. update=False: the keywords in the order given, as
    matplotlib's set_title and set_ticklabels take them."""
    given, weight = False, None
    for d, sort in ((fontdict, True), (kw, update)):
        if not isinstance(d, dict):
            continue
        if sort:
            _both_weights(d)
        for k in sorted(d, key=lambda k: k not in _FONT_KEYS) if sort else d:
            if k in _FONT_KEYS:
                given, weight = True, _font_weight(_font_props(d[k], "weight"))
            elif k in ("weight", "fontweight"):
                given, weight = True, _font_weight(d[k])
    return given, weight


def _both_weights(kw, names=("weight", "fontweight")):
    seen = [k for k in kw if k in names]
    if len(seen) > 1:
        raise TypeError("Got both %r and %r, which are aliases of one another" % tuple(seen[:2]))


def _rotation(r):
    """A text's rotation as matplotlib keeps it: degrees in [0, 360) ('horizontal' 0, 'vertical' 90, None 0)."""
    if r is None or r == "horizontal":
        return 0.0
    if r == "vertical":
        return 90.0
    if isinstance(r, str):  # (a number's string too, as matplotlib's)
        raise ValueError("rotation must be 'vertical', 'horizontal' or a number, not %s" % (r,))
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
        size = float(size)
    except ValueError:
        try:
            scale = _SCALINGS[size]
        except KeyError as err:
            raise ValueError("Size is invalid. Valid font size are " + ", ".join(map(str, _SCALINGS))) from err
        size = scale * float(rcParams["font.size"])
    return 1.0 if size < 1.0 else size


def _alpha(alpha):
    # (as matplotlib's Artist.set_alpha)
    from numbers import Real
    if alpha is not None and not isinstance(alpha, Real):
        raise TypeError("alpha must be numeric or None, not %s" % type(alpha))
    if alpha is not None and not 0 <= alpha <= 1:
        raise ValueError("alpha (%s) is outside 0-1 range" % (alpha,))
    return alpha


def _tick_css(c):
    """a tick mark's or label's color c as drawn, checked as matplotlib checks it"""
    from matplotlib.colors import to_rgba
    from matplotlib.pyplot import _css_own_alpha
    _check_color(c)
    return _css_own_alpha(to_rgba(c))


def _check_color(color):
    # (an invalid colour its ValueError, as matplotlib's set_color; one Sagebrush's converter cannot read yet (an
    # xkcd: name) kept as given, as before)
    from matplotlib.colors import to_rgba
    try:
        to_rgba(color)
    except NotImplementedError:
        pass
    except ValueError:
        raise ValueError(
            "%r is not a valid value for color: supported inputs are (r, g, b) and (r, g, b, a) 0-1 float tuples; "
            "'#rrggbb', '#rrggbbaa', '#rgb', '#rgba' strings; named color strings; string reprs of 0-1 floats for "
            "grayscale values; 'C0', 'C1', ... strings for colors of the color cycle; and pairs combining one of the "
            "above with an alpha value" % (color,)) from None


def _check(v, ok, what):
    if v not in ok:
        raise ValueError("%r is not a valid value for %s. Supported values are %s" % (v, what, ", ".join(map(repr, ok))))
    return v


def _font_style(style):
    """a font style as matplotlib's FontProperties.set_style reads it: normal, italic or oblique, None rcParams'"""
    from matplotlib import rcParams
    return _check(rcParams["font.style"] if style is None else style, ("normal", "italic", "oblique"), "style")


# (Text's properties beside the ones _set_props reads, as matplotlib's set() and update() take them)
_PROPS = frozenset("""agg_filter animated antialiased clip_box clip_on clip_path figure family font font_properties fontfamily
    fontfeatures fontname fontproperties fontsize fontstretch fontvariant fontweight gid in_layout label language linespacing
    ma math_fontfamily mouseover multialignment name parse_math path_effects picker rasterized size sketch_params snap stretch
    text transform transform_rotates_text url usetex variant weight wrap zorder""".split())


# (the values of those that change the picture with which it is as drawn here, None beside them; for the others, their
# caller reads them or nothing is drawn differently)
_SANS = ("sans-serif", "sans serif", "sans", "DejaVu Sans")
_DATA = object()  # (a Text given no transform: the data of the Axes it is added to; None is the figure's pixels)
_USUAL = {"agg_filter": (), "antialiased": (True,), "clip_box": (), "clip_on": (False, True), "clip_path": (), "family": _SANS,
          "fontfamily": _SANS, "fontname": _SANS, "name": _SANS, "fontfeatures": (), "fontstretch": ("normal", 500),
          "stretch": ("normal", 500), "fontvariant": ("normal",), "variant": ("normal",), "in_layout": (True,), "language": (),
          "linespacing": (1.2, "normal"), "ma": ("left",), "multialignment": ("left",), "math_fontfamily": ("dejavusans",),
          "parse_math": (True,), "path_effects": (), "sketch_params": (), "snap": (), "transform": (),
          "transform_rotates_text": (False,), "usetex": (False,), "wrap": (False,)}


def _undrawn(t, k, v, title):
    """a warning for a property that would change the picture and isn't drawn here (nothing for one line's linespacing or
    alignment of lines, nor for what ax.text reads itself)"""
    if v is None or not title and k in ("clip_on", "in_layout", "ma", "multialignment", "transform") \
            or k in ("linespacing", "ma", "multialignment") and "\n" not in t.get_text():
        return
    v = v[0] if isinstance(v, (list, tuple)) and v and k in ("family", "fontfamily", "fontname", "name") else v
    if not any(v is u or type(v) in (str, bool, int, float) and v == u for u in _USUAL[k]) and not (k == "path_effects" and not v):
        import warnings
        warnings.warn("Text: %s is not drawn by Sagebrush's matplotlib yet" % k, UserWarning, stacklevel=4)


_NAMES = {"ha": "horizontalalignment", "va": "verticalalignment", "c": "color", "fontstyle": "style"}


def _set_props(t, kw, error, title=False, new=False):
    """a title's or label's Text given the properties in kw (its size and weight set by its caller), as matplotlib's
    Text.update: font properties first, the box last, a name and its alias both given its TypeError; error % the name for
    one it hasn't. title: a title's own keywords, set in the order given, aliases too. new: a Text being made, whose
    color None is the default"""
    if not title:
        for name in _NAMES:
            _both_weights(kw, (_NAMES[name], name))
        kw = {k: kw[k] for k in sorted(kw, key=lambda k: 0 if k in _FONT_KEYS else 2 if k == "bbox" else 1)}
    for k, v in kw.items():
        k = _NAMES.get(k, k)
        if k in ("x", "y"):
            if v is not None:
                setattr(t, "_" + k, v)
        elif k == "position":
            t._x, t._y = v
        elif k in _FONT_KEYS:
            t._slant = _font_style(_font_props(v, "style"))
        elif k == "horizontalalignment":
            t._ha = _check(v, _HA, "align")
        elif k == "verticalalignment":
            t._va, t._va_given = _check(v, _VA, "align"), True
        elif k == "color":
            if v is not None or not new:
                _check_color(v)
                t._color, t._page_color = v, False
        elif k == "style":
            t._slant = _font_style(v)
        elif k == "alpha":
            t._alpha = _alpha(v)
        elif k == "visible":
            t._visible = bool(v)
        elif k == "rotation":
            t._rotation = _rotation(v)
        elif k == "rotation_mode":
            t._mode = _rotation_mode(v)
        elif k == "bbox":
            _Boxed.set_bbox(t, v)
        elif k == "backgroundcolor":
            _Boxed.set_backgroundcolor(t, v)
        elif k == "text" and not new:
            t.set_text(v)
        elif k in _USUAL:
            if k == "clip_on":
                t._clip_on = v
            _undrawn(t, k, v, title or not hasattr(t, "_prim"))
        elif k not in _PROPS:
            raise AttributeError(error % (k,))


def _rotation_mode(mode):
    return None if mode is None else _check(mode, ("anchor", "default", "xtick", "ytick"), "rotation_mode")


def _own_pad(props, size):
    """a box's properties, a copy; without a boxstyle the pad (4 points) as the fraction of the font size it is now, which
    matplotlib keeps when the size changes later"""
    props = dict(props)
    if props.get("boxstyle") is None:
        pad = props.pop("pad", None)
        props["boxstyle"] = "square,pad=%0.2f" % ((4 if pad is None else pad) / size)
    return props


class _Boxed:
    """a text's box, as matplotlib's Text has it: its properties kept (a copy, checked), read when it is drawn"""
    _bbox = _box_patch = None

    def set_bbox(self, props):
        """Draw a box behind the text: a dict of its boxstyle, pad and patch properties, None for none."""
        if props is not None:
            from matplotlib._annotations import _Later, text_box
            props = _own_pad(props, self.get_fontsize())
            try:
                text_box(props, self.get_fontsize())
            except _Later as e:  # (matplotlib's error when it is drawn)
                pass
        self._bbox, self._box_patch = props, None
        self._box_changed()

    def _box_changed(self):
        pass

    def get_bbox_patch(self):
        """The box's patch, None when the text has none."""
        if self._bbox is not None and self._box_patch is None:
            self._box_patch = _BoxPatch(self, self._bbox)
        return self._box_patch

    def set_backgroundcolor(self, color):
        """The box's color: a square box with that face and edge when the text has none, else its face."""
        if self._bbox is None:
            _Boxed.set_bbox(self, {"facecolor": color, "edgecolor": color})
        else:
            self.get_bbox_patch().set_facecolor(color)


class _BoxPatch:
    """what get_bbox_patch() returns: the colors, line width and alpha of a text's box, read and set"""

    def __init__(self, text, props):
        self._text, self._props = text, props

    def _get(self, *names):
        for n in names:
            if n in self._props:
                return self._props[n]
        return None

    def _color(self, rc, *names):
        # (its own, else color=, else rcParams' of a patch)
        from matplotlib import rcParams
        c = self._get(*names, "color")
        return rcParams[rc] if c is None else c

    def _put(self, names, v):
        for n in names:
            self._props.pop(n, None)
        self._props[names[0]] = v
        if self._text._bbox is self._props:
            self._text._box_changed()

    def _rgba(self, c, default):
        from matplotlib.colors import to_rgba
        return to_rgba(default if c is None else c, self._props.get("alpha"))

    def get_facecolor(self):
        c = self._rgba(self._color("patch.facecolor", "facecolor", "fc"), "C0")
        return c if self._props.get("fill", True) is not False else c[:3] + (0,)

    def get_edgecolor(self):
        return self._rgba(self._color("patch.edgecolor", "edgecolor", "ec"), "black")

    def set_facecolor(self, color):
        self._rgba(color, "C0")  # (an invalid one its error)
        self._put(("facecolor", "fc"), color)

    def set_edgecolor(self, color):
        self._rgba(color, "k")
        self._put(("edgecolor", "ec"), color)

    def get_linewidth(self):
        from matplotlib import rcParams
        w = self._get("linewidth", "lw")
        return float(rcParams["patch.linewidth"] if w is None else w)

    def set_linewidth(self, w):
        self._put(("linewidth", "lw"), w)

    def get_alpha(self):
        return self._props.get("alpha")

    def set_alpha(self, alpha):
        self._put(("alpha",), _alpha(alpha))

    get_fc, set_fc, get_ec, set_ec, get_lw, set_lw = (
        get_facecolor, set_facecolor, get_edgecolor, set_edgecolor, get_linewidth, set_linewidth)


class Text(_Boxed):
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
        given, weight = _weight_arg(None, kwargs)
        self._weight = weight if given else _font_weight(None)
        if color is not None:
            _check_color(color)
        self._color = rcParams["text.color"] if color is None else color
        # (none given and rcParams' text.color at its default: drawn in the page's text color, as ax.text's)
        self._page_color = color is None and rcParams._given("text.color") is None
        self._visible = bool(visible)
        # (what an Axes draws it with, Axes.add_artist: its rotation in degrees, box, zorder (3), clipping, alpha and
        # coordinates (transData, or transAxes))
        self._rotation = _rotation(kwargs.pop("rotation", 0))
        box = kwargs.pop("bbox", None)
        self._zorder = kwargs.pop("zorder", 3)
        self._clip_on = kwargs.pop("clip_on", True)
        self._alpha = _alpha(kwargs.pop("alpha", None))
        self._transform = kwargs.pop("transform", _DATA)
        # (its style, and rotation_mode as given)
        self._slant, self._mode = _font_style(kwargs.pop("style", kwargs.pop("fontstyle", None))), None
        self._va_given = False  # (an axis label's va given, not the one of its side)
        self._prim, self.axes = None, None
        if box is not None:
            _Boxed.set_bbox(self, box)

    @classmethod
    def _bound(cls, get, set_, own=()):
        # (a text another artist owns: get() and set_(s) its string there, as a legend's entry; own, the properties
        # it keeps itself, which the owner draws it with: a legend title's fontsize)
        t = cls()
        t._get, t._set, t._owns = get, set_, frozenset(own)
        return t

    def _release(self):
        # (its owner lets it go (a figure cleared): it keeps its string, and changes nothing there any more)
        self._text, self._get, self._set = self.get_text(), None, None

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

    def get_fontstyle(self):
        return self._slant

    def set_fontstyle(self, style):
        self._own("fontstyle")
        self._slant = _font_style(style)

    get_style, set_style = get_fontstyle, set_fontstyle

    def set_bbox(self, props):
        self._own("bbox")
        _Boxed.set_bbox(self, props)

    def set_backgroundcolor(self, color):
        self._own("bbox")
        _Boxed.set_backgroundcolor(self, color)

    set_bbox.__doc__, set_backgroundcolor.__doc__ = _Boxed.set_bbox.__doc__, _Boxed.set_backgroundcolor.__doc__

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
        self._va, self._va_given = _check(align, _VA, "align"), True

    get_ha, set_ha, get_va, set_va = get_horizontalalignment, set_horizontalalignment, get_verticalalignment, set_verticalalignment

    def get_fontsize(self):
        return self._size

    def set_fontsize(self, size):
        self._own("fontsize")
        self._size = _font_size(size)

    get_size, set_size = get_fontsize, set_fontsize

    def get_fontweight(self):
        return self._weight

    def set_fontweight(self, weight):
        self._weight = _font_weight(weight)

    get_weight, set_weight = get_fontweight, set_fontweight

    def _bold(self):
        return _is_bold(self._weight)

    def get_color(self):
        return self._color

    def set_color(self, color):
        self._own("color")
        _check_color(color)
        self._color, self._page_color = color, False

    def _drawn_color(self):
        if self._page_color:
            return None
        from matplotlib.pyplot import _opaque, to_color
        c = self._color
        try:
            c = to_color(c.tolist() if hasattr(c, "tolist") else c)
        except NotImplementedError:
            from _graphics import to_color as css
            c = css(c)
        # (its alpha in place of the color's own, as matplotlib's)
        return c if self._alpha is None else _opaque(c)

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

    def set_x(self, x):
        self.set_position((x, self._y))

    def set_y(self, y):
        self.set_position((self._x, y))

    def get_rotation(self):
        return self._rotation

    def set_rotation(self, s):
        self._own("rotation")
        self._rotation = _rotation(s)

    def get_zorder(self):
        return self._zorder

    def set_zorder(self, z):
        self._zorder = z = 3 if z is None else z  # (None: matplotlib's texts', 3)
        if self._prim is not None:
            self._prim.options["zorder"] = z

    def get_transform(self):
        if self._transform is _DATA:
            return None if self.axes is None else self.axes.transData
        from matplotlib.transforms import IdentityTransform
        return IdentityTransform() if self._transform is None else self._transform

    def get_clip_on(self):
        return self._clip_on

    def set_clip_on(self, b):
        self._clip_on = bool(b)
        if self._prim is not None and self.axes is not None:
            self._prim.options["clip"], self._prim.options["free"] = self._clip_on, not self._clip_on

    def set_transform(self, t):
        if self._prim is not None and self.axes is not None:
            self.axes._moved([self._prim], t)
            self._prim.options.pop("coords", None)  # (the place moved to says it)
        self._transform = t

    def draw(self, renderer):
        """As matplotlib's, when its Axes is drawn (Figure._predraw): what it draws, its string, position and
        rotation as they are now; a subclass may place it first."""
        if self._prim is not None:
            o = self._prim.options
            self._prim.x, self._prim.y = float(self._x), float(self._y)
            self._prim.string = self.get_text()
            o["rotation"] = self._rotation
            # (its color, alpha, visibility, size and alignment as they are now: set_color, set_visible, set_alpha
            # after it was added are drawn, as matplotlib's)
            o["color"] = self._drawn_color()
            o["alpha"] = None if self._alpha is None else float(self._alpha)
            # (a text of '' draws nothing, as matplotlib's)
            o["hidden"] = not self._visible or not self.get_text()
            o["fontsize"] = float(self._size) * _PT
            o["weight"] = "bold" if self._bold() else None
            o["horizontal_alignment"], o["vertical_alignment"] = self._ha, self._va
            if self._bbox is not None or o.get("box"):
                from matplotlib._annotations import text_box
                o["box"] = None if self._bbox is None else text_box(self._bbox, self._size)

    def get_alpha(self):
        return self._alpha

    def set_alpha(self, alpha):
        self._alpha = _alpha(alpha)

    def __repr__(self):
        return "Text(%r, %r, %r)" % (self._x, self._y, self.get_text())


try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
