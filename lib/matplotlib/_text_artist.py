"""What Axes.text and Axes.annotate return, loaded when the first text is made: the artists that read and set a drawn
text's string, font, color, place and box, and the errors matplotlib raises for one."""

from matplotlib import rcParams
from matplotlib.pyplot import PT, _Artist, _opaque, _text_rotation, _weight_opt, to_color
from matplotlib.text import _Boxed


def _text_draw_errors(prim, rotation, ma_error):
    """what matplotlib raises drawing the text: an unknown multialignment (any format), a NaN rotation (a PNG)"""
    if ma_error is not None and prim.options.get("later") is None:
        prim.options["later"] = ma_error
    if rotation != rotation:
        prim.options["raster_error"] = (ValueError, "cannot convert float NaN to integer")
    return prim


def _text_look(kw):
    """the options of a text's font family and parse_math= (its style, alpha and visible: _text_more)"""
    o = {}
    if not kw.get("parse_math", rcParams.get("text.parse_math", True)):
        o["parse_math"] = False
    family = next((kw[k] for k in ("fontfamily", "fontname", "name", "family") if kw.get(k) is not None), None)
    if family is not None:
        o["family"] = ", ".join(family) if isinstance(family, (list, tuple)) else str(family)
    return o


def _text_more(art, kw, ax):
    """a text's or annotation's color as given, box, alpha, visible, style and backgroundcolor, as matplotlib's Text takes
    them; a keyword it hasn't, its error (nothing drawn then)"""
    o = art._prim.options
    c = kw.get("color", kw.get("c"))
    o["color_set"] = rcParams["text.color"] if c is None else c
    if kw.get("bbox") is not None and o.get("later") is None:
        from matplotlib.text import _own_pad
        art._bbox = _own_pad(kw["bbox"], art.get_fontsize())
    try:
        if kw.get("rotation_mode") is not None:
            from matplotlib.text import _rotation_mode
            _rotation_mode(kw["rotation_mode"])
        if any(k not in _TEXT_USUAL for k in kw) or rcParams._given("font.style") is not None:
            from matplotlib._titles import more
            more(art, kw)
    except Exception:
        ax._prims.remove(art._prim)
        raise
    return art


# (the keywords Axes.text and Axes.annotate read themselves)
_TEXT_USUAL = frozenset("""fontsize size color c ha va horizontalalignment verticalalignment rotation rotation_mode transform bbox
    zorder clip_on in_layout ma multialignment weight fontweight""".split())


def _text_weight(kw):
    """ax.text's or ax.annotate's font weight, as matplotlib's Text takes it (rcParams['font.weight'] by default)"""
    from matplotlib.text import _font_weight, _weight_arg
    given, weight = _weight_arg(None, kw)
    return weight if given else _font_weight(None)


class _TextArtist(_Artist, _Boxed):
    """What ax.text returns: its string, font, color, place and box read and set, as matplotlib's Text"""

    def _box_changed(self):
        from matplotlib._annotations import _Later, text_box
        try:
            self._prim.options["box"] = None if self._bbox is None else text_box(self._bbox, self.get_fontsize())
        except _Later as e:  # (matplotlib's error when it is drawn)
            self._prim.options["later"] = e.args

    def set_text(self, s):
        _Artist.set_text(self, "" if s is None else s)

    def get_position(self):
        return (self._prim.x, self._prim.y)

    def set_transform(self, t):
        """What the position's coordinates are: its Axes' transData, transAxes, get_xaxis_transform()..., as matplotlib's."""
        self._prim._drawn_in._moved([self._prim], t)
        self._prim.options.pop("coords", None)  # (the place moved to says it)

    def get_visible(self):
        return not self._prim.options.get("hidden")

    def get_fontsize(self):
        return round(self._prim.options["fontsize"] / PT, 12)

    def set_fontsize(self, size):
        from matplotlib._annotations import set_size
        from matplotlib.text import _font_size
        set_size(self._prim, _font_size(size))
        if self._bbox is not None:
            self._box_changed()

    get_size, set_size = get_fontsize, set_fontsize

    def get_rotation(self):
        return float(self._prim.options.get("rotation") or 0)

    def set_rotation(self, r):
        self._prim.options["rotation"] = _text_rotation(r)

    def get_horizontalalignment(self):
        return self._prim.options["horizontal_alignment"]

    def set_horizontalalignment(self, align):
        from matplotlib.text import _check, _HA
        self._prim.options["horizontal_alignment"] = _check(align, _HA, "align")

    def get_verticalalignment(self):
        return self._prim.options["vertical_alignment"]

    def set_verticalalignment(self, align):
        from matplotlib.text import _check, _VA
        self._prim.options["vertical_alignment"] = _check(align, _VA, "align")

    get_ha, set_ha, get_va, set_va = get_horizontalalignment, set_horizontalalignment, get_verticalalignment, set_verticalalignment

    def _weighted(self, weight):
        self._weight = weight
        return self

    def get_fontweight(self):
        return self._weight

    def set_fontweight(self, weight):
        from matplotlib.text import _font_weight
        self._weight = _font_weight(weight)
        self._prim.options["weight"] = _weight_opt(self._weight)

    get_weight, set_weight = get_fontweight, set_fontweight

    def get_alpha(self):
        return self._prim.options.get("alpha")

    def set_alpha(self, a):
        # (in place of the color's own, as matplotlib's; the color as given kept for set_alpha(None))
        from matplotlib.text import _alpha
        o, a = self._prim.options, _alpha(a)
        given = o.setdefault("color_given", o.get("color"))
        o["alpha"], o["color"] = a, given if a is None or given is None else _opaque(given)

    def get_color(self):
        o = self._prim.options
        c = o.get("color_set", o.get("color_given") or o.get("color"))
        return rcParams["text.color"] if c is None else c

    def set_color(self, c):
        from matplotlib.text import _check_color
        if c is None:
            c = rcParams["text.color"]
        _check_color(c)
        o = self._prim.options
        o["color_set"], o["color_given"] = c, to_color(c)
        o["color"] = o["color_given"] if o.get("alpha") is None else _opaque(o["color_given"])

    def set_fontstyle(self, style):
        from matplotlib.text import _font_style
        self._prim.options["slant"] = _font_style(style)

    def get_fontstyle(self):
        return self._prim.options.get("slant") or "normal"

    get_style, set_style = get_fontstyle, set_fontstyle


class _Annotation(_TextArtist):
    """What ax.annotate returns: xy, the point annotated, read when drawn (set it to move the annotation)."""

    @property
    def xy(self):
        return self._prim.options["_xy"][0]

    @xy.setter
    def xy(self, v):
        from matplotlib._annotations import set_xy
        set_xy(self._prim, v)

    def set_position(self, xy):
        from matplotlib._annotations import set_text_position
        set_text_position(self._prim, xy)

    def set_transform(self, t):
        """Changes nothing drawn: xycoords and textcoords say where the text is, as matplotlib's, which sets the transform
        from them each time it draws."""
        from matplotlib.transforms import _parts
        if _parts(t) is None:
            raise NotImplementedError("Annotation.set_transform: not by %s in Sagebrush's matplotlib" % type(t).__name__)

    def get_clip_on(self):
        return self.__dict__.get("_clip_on", True)

    def set_clip_on(self, b):
        """Whether the text and its box are cut at the Axes' edges: only of one made with clip_on=True, as matplotlib's (no
        other has a clip box)."""
        o = self._prim.options
        self._clip_on = bool(b)
        if o.get("clip_axes") is not None:
            o["clip_axes"] = self._clip_on

    def get_position(self):
        # (in textcoords' units, as given)
        o = self._prim.options
        x, y = o.get("offset") or (self._prim.x, self._prim.y)
        return (x / o.get("_tk", 1), y / o.get("_tk", 1))
