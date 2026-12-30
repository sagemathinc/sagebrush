# rewritten from public sources: Sage's manual (sage.plot.colors), Sage 10.10 printed answers,
# CSS Color Module Level 4 §6; Python's colorsys converts between RGB, HSV and HLS.
import colorsys
import math
import re
import sys

from _graphics import CSS_COLORS
from _interact import (Control, _ColorSelector, _InputBox, _RangeSlider, _Selector, _Slider, _items, _match, _num,
                       _select_start, _start, checkbox, color_selector, fixed, input_box, slider, text_control)


def _channel(x):
    x = float(x)
    if not math.isfinite(x):
        raise ValueError("a color channel must be finite")
    if x == 1:
        return x
    fraction = math.modf(x)[0]
    return fraction + 1 if fraction < 0 else fraction


class Color(tuple):
    """A color, from a name, a hexadecimal string or three numbers.

    EXAMPLES::

        sage: __import__('_sage_interact').Color('red')  # sagebrush only
        RGB color (1.0, 0.0, 0.0)
        sage: __import__('_sage_interact').Color('#00ff00')  # sagebrush only
        RGB color (0.0, 1.0, 0.0)
        sage: __import__('_sage_interact').Color(1/2, 1, 1, space='hsv')  # sagebrush only
        RGB color (0.0, 1.0, 1.0)
    """
    def __new__(cls, r="blue", g=None, b=None, space="rgb"):
        if g is not None or b is not None:
            r = (r, g, b)
        if space != "rgb":
            # (Sage takes a triple given as one argument for RGB here, whatever the space)
            if g is None or b is None:
                raise ValueError("give the three numbers of a color space other than RGB one by one")
            if space == "hsv":
                r = colorsys.hsv_to_rgb(*map(_channel, r))
            elif space == "hls":
                r = colorsys.hls_to_rgb(*map(_channel, r))
            elif space == "hsl":
                h, s, l = map(_channel, r)
                r = colorsys.hls_to_rgb(h, l, s)
            else:
                raise ValueError("the space of a color is 'rgb', 'hsv', 'hls' or 'hsl'")
        if isinstance(r, str):
            if not r.startswith("#"):
                if r == "automatic":
                    r = "lightblue"
                if r == "rebeccapurple" or r not in CSS_COLORS:
                    raise ValueError("unknown color %r" % r)
                r = CSS_COLORS[r]
            digits = r[1:]
            if len(digits) == 3:
                digits = "".join(c * 2 for c in digits)
            if len(digits) != 6 or any(c not in "0123456789abcdefABCDEF" for c in digits):
                raise ValueError("expected three or six hex digits after #")
            r = tuple(int(digits[i:i+2], 16) / 255.0 for i in (0, 2, 4))
        if not isinstance(r, (tuple, list)):
            raise TypeError("give a color name, hex string or RGB triple")
        if len(r) != 3:
            raise ValueError("RGB needs three channels")
        return tuple.__new__(cls, tuple(map(_channel, r)))

    def __repr__(self):
        return "RGB color " + repr(tuple(self))

    def __eq__(self, other):
        return isinstance(other, Color) and tuple.__eq__(self, other)

    def __ne__(self, other):
        return not self == other

    __hash__ = tuple.__hash__

    def rgb(self):
        """Red, green and blue, each from 0 to 1.

        EXAMPLES::

            sage: __import__('_sage_interact').Color('blue').rgb()  # sagebrush only
            (0.0, 0.0, 1.0)
        """
        return tuple(self)

    def hsv(self):
        """Hue, saturation and value.

        EXAMPLES::

            sage: __import__('_sage_interact').Color('blue').hsv()  # sagebrush only
            (0.6666666666666666, 1.0, 1.0)
        """
        return colorsys.rgb_to_hsv(*self)

    def hls(self):
        """Hue, lightness and saturation.

        EXAMPLES::

            sage: __import__('_sage_interact').Color(1, 1/2, 1/2).hls()  # sagebrush only
            (0.0, 0.75, 1.0)
        """
        return colorsys.rgb_to_hls(*self)

    def hsl(self):
        """Hue, saturation and lightness.

        EXAMPLES::

            sage: __import__('_sage_interact').Color(1, 1/2, 1/2).hsl()  # sagebrush only
            (0.0, 1.0, 0.75)
        """
        h, l, s = self.hls()
        return h, s, l

    def blend(self, color, fraction=0.5):
        """The color between this one and another: fraction 0 is this one, 1 the other.

        EXAMPLES::

            sage: __import__('_sage_interact').Color('red').blend(__import__('_sage_interact').Color('blue'))  # sagebrush only
            RGB color (0.5, 0.0, 0.5)
            sage: __import__('_sage_interact').Color('red').blend(__import__('_sage_interact').Color('blue'), 0.25)  # sagebrush only
            RGB color (0.75, 0.0, 0.25)
        """
        if not isinstance(color, Color):
            raise TypeError("a color blends with another Color")
        t = float(fraction)
        return Color(tuple((1 - t) * x + t * y for x, y in zip(self, color)))

    def lighter(self, fraction=1 / 3):
        """This color blended with white.

        EXAMPLES::

            sage: __import__('_sage_interact').Color(0, 0, 0).lighter(0.5)  # sagebrush only
            RGB color (0.5, 0.5, 0.5)
        """
        return self.blend(Color((1, 1, 1)), fraction)

    def darker(self, fraction=1 / 3):
        """This color blended with black.

        EXAMPLES::

            sage: __import__('_sage_interact').Color('red').darker(0.5)  # sagebrush only
            RGB color (0.5, 0.0, 0.0)
        """
        return self * (1 - float(fraction))

    def __add__(self, other):
        return self.blend(other) if isinstance(other, Color) else NotImplemented

    __radd__ = __add__

    def __mul__(self, factor):
        t = float(factor)
        return Color(tuple(x * t for x in self))

    __rmul__ = __mul__

    def __truediv__(self, divisor):
        return self * (1 / float(divisor))

    def html_color(self):
        """The color in hexadecimal, for a web page.

        EXAMPLES::

            sage: __import__('_sage_interact').Color('red').html_color()  # sagebrush only
            '#ff0000'
        """
        return "#" + "".join("%02x" % int(x * 255) for x in self)


def _snap(x, lo, step, hi):
    x = min(hi, max(lo, x))
    delta = x - lo
    k = delta // step if isinstance(delta, int) and isinstance(step, int) else int(delta / step)
    return lo + k * step


def _check_choice(c):
    if c.default is not None:
        v = c.values[c.default]
        if not (v == v):
            raise ValueError("the initial choice must compare equal to itself")


# The library's classes with elements of their own that are one value to interact, not a list of choices, as Sage 10.10
# takes them. Its other classes with __iter__ are choices there too: a polynomial's coefficients, a point's coordinates.
_SINGLE = {
    "_parents.FactorizationOrder", "_graphics.InlineFigure", "_sage_additive_groups._AdditiveElement",
    "_sage_families._AlternatingSignMatrix", "_sage_ff.FiniteFieldHomset", "sage.symbolic.expression.Expression",
    "_sage_nf.NumberFieldElement", "_sage_nf_relative._NumberFieldHomset", "_sage_polyhedra._HRep",
    "_sage_polyhedra._VRep", "sage_plot.Animation", "sage_plot3d.Graphics3d",
}


def _iterable(value):
    # (every class of vectors has the dot product: _sage_matrix's, _sage_ffmat's and those made from them)
    if not hasattr(value, "__iter__") or hasattr(type(value), "dot_product"):
        return False
    return not any("%s.%s" % (k.__module__, k.__name__) in _SINGLE for k in type(value).__mro__)


def _is_tuple(value):
    # (a finite continued fraction is a tuple of ours, and a list of choices to Sage)
    return isinstance(value, tuple) and type(value).__name__ != "_ContinuedFraction"


def _options(values, label_first, slider_default=None):
    from collections.abc import Mapping
    if isinstance(values, (dict, Mapping)):
        return _items(values.values()), list(map(str, values))
    items = _items(values)
    if not items:
        return items, None
    value_first = not label_first and isinstance(items[0], tuple) and len(items[0]) == 2
    if all(type(v) in (tuple, list) and len(v) == 2 for v in items):
        if slider_default is not None:
            error = TypeError if isinstance(items[0], tuple) else ValueError
            raise error("a slider of caption pairs cannot take a separate default")
        k = 1 if value_first else 0
        return [v[1 - k] for v in items], [str(v[k]) for v in items]
    if value_first:
        raise ValueError("give every choice a pair of a value and a caption")
    return items, None


def _field(numbers):
    import sage_all as sa
    field = None
    rank = None
    for x in numbers:
        if x is None or isinstance(x, int):
            continue
        p = sa.parent(x)
        if isinstance(p, type) and issubclass(p, float):
            p = float
        if p is sa.QQ:
            if field is None:
                field = p
            continue
        if p is sa.SR:
            _num(x)
            p = sa.RR
        elif sa._real_kind(x) is None:
            raise TypeError("a slider needs real numeric bounds and step")
        # Prefer the lower precision, then a field over a bare float.
        candidate = (53, 1) if p is float else (p.precision(), 0)
        if rank is None or candidate < rank:
            rank, field = candidate, p
    return field


def _sage_slider(c, vmin, vmax, step_size, default, label, display_value):
    import sage_all as sa
    c.display_value = bool(display_value)
    if _iterable(vmin):
        if c.kind == "range":
            raise NotImplementedError("a range control requires numeric bounds")
        if vmax is not None or step_size is not None:
            raise TypeError("supply either options or numeric bounds and a step")
        # (a dict's keys are the choices here: Sage 10.10 passes 'A' for {'A': 7})
        if isinstance(vmin, dict):
            values = _items(vmin)
        else:
            values, c.spec_labels = _options(vmin, True, slider_default=default)
        c._choices(values, default, label)
        _check_choice(c)
        return
    c.field = _field((vmin, vmax, step_size))
    if c.field is sa.QQ:
        if c.kind == "range":
            raise NotImplementedError("a rational range needs two separate sliders")
        if vmax is None or step_size is None:
            raise ValueError("give both bounds and a step for rational choices")
        a, b, step = map(sa.QQ, (vmin, vmax, step_size))
        if b < a or step <= 0:
            raise ValueError("rational choices need increasing bounds and a positive step")
        last = int((b - a) // step)
        if default is None:
            index = last // 2
        else:
            if not a <= default <= b:
                raise ValueError("the rational default is outside the slider")
            index = int((default - a) / step)
        if last < _LISTED:
            c._choices(sa.srange(a, b, step, include_endpoint=True), None, label)
            c.default = index
        else:
            _steps(c, a, step, last, a + last * step, a + index * step, label)
        return
    if c.field is not None:
        vmin = float(vmin)
        vmax = float(100 if vmax is None else vmax)
        step_size = None if step_size is None else float(step_size)
    _Slider.__init__(c, vmin, vmax, step_size, default, label, display_value)


def _input_value(c, v):
    import __main__
    from sage_all import sage_eval
    if c.type is str:
        return str(v)
    value = sage_eval(str(v).strip(), locals=vars(__main__))
    if c.type in (list, tuple, set, frozenset):
        from sage_all import Rational, CC, parent, real_part, imag_part
        if isinstance(value, Rational):
            value = (value,)
        elif parent(value) is CC:
            value = (real_part(value), imag_part(value))
    return value if c.type is None else c.type(value)


# A slider of exact rationals with at most this many steps gives the page the rationals as labels. A longer one gives it
# numbers, and only the value asked for is made: its description doesn't grow with its steps.
_LISTED = 1000


class _Steps:
    """The exact value for a page's number x on the steps a, a + step, ..., a + last*step: the start and the two ends
    where x is their double, else the nearest step.

    EXAMPLES::

        sage: from _sage_interact import _Steps  # sagebrush only
        sage: f = _Steps(1/3, 1/10, 10^6, 10^5 + 1/3, 1/2)  # sagebrush only
        sage: f(0.5), f(0.74), f(float(1/3)), f(99999.0)  # sagebrush only
        (1/2, 11/15, 1/3, 299999/3)
    """
    def __init__(self, a, step, last, end, start):
        self.a, self.step, self.last, self.end, self.start = a, step, last, end, start

    def __call__(self, x):
        import sage_all as sa
        if not isinstance(x, float):
            return sa.QQ(x)
        for y in (self.start, self.a, self.end):
            if x == float(y):
                return y
        n, d = x.as_integer_ratio()
        k = ((sa.QQ(n) / d - self.a) / self.step + sa.QQ(1) / 2).floor()
        return min(self.a + min(max(k, 0), self.last) * self.step, self.end)

    def find(self, x):
        """The value here that x is equal to (2.5 to 5/2, as in a list of them), or None."""
        import sage_all as sa
        if isinstance(x, (int, sa.Rational)):
            k = (sa.QQ(x) - self.a) / self.step
            return sa.QQ(x) if x in (self.start, self.end) or (k.denominator() == 1 and 0 <= k <= self.last) else None
        if sa._real_kind(x) is None or not math.isfinite(float(x)):
            return None
        y = self(float(x))
        return y if y == x else None


def _steps(c, a, step, last, end, start, label):
    try:
        drawn = all(map(math.isfinite, map(float, (a, end)))) and 0 < float(step) < math.inf
    except OverflowError:
        drawn = False
    if not drawn:
        # (beyond the doubles the page's handle takes some of the steps, by their place)
        c._choices(sorted({*(a + k * step for k in range(0, last + 1, last // _LISTED)), start, end}), None, label)
        c.default = c.values.index(start)
        return
    c.ints, c._moved = False, set()
    c.vmin, c.vmax, c.step = a, end, step
    c.field = _Steps(a, step, last, end, start)
    Control.__init__(c, start, label)


def _rational_control(a, b, step, initial):
    import sage_all as sa
    a, b, step = sa.QQ(a), sa.QQ(b), sa.QQ(1) / 10 if step is None else step
    last = int((b - a) // step)
    if last >= _LISTED:
        c = slider(0)
        c.values = None
        _steps(c, a, step, last, b, initial, None)
        return c
    c = slider(a, b, step, initial)
    # (the start and the right end are choices, on a step or not)
    c.values = sorted({*c.values, initial, b})
    c.vmax = len(c.values) - 1
    c.default = c.values.index(initial)
    return c


class _MatrixBox(input_box):
    # A matrix as the list of its rows' entries; what is typed goes into the matrix's own ring, entry by entry.
    def __init__(self, m):
        self.ring, self.shape = m.base_ring(), (int(m.nrows()), int(m.ncols()))
        if 0 in self.shape:
            raise ValueError("a matrix without entries (%d by %d) has no box to type in" % self.shape)
        super().__init__("[%s]" % ", ".join("[%s]" % ", ".join(map(str, row)) for row in m.rows()))

    def convert(self, v):
        import sage_all as sa
        rows = super().convert(v)
        if hasattr(rows, "nrows") and hasattr(rows, "rows"):
            rows = rows.rows()
        rows = [list(row) if isinstance(row, (list, tuple)) or (hasattr(row, "__iter__") and not _iterable(row)) else None
                for row in (rows if isinstance(rows, (list, tuple)) else [None])]
        if len(rows) != self.shape[0] or any(row is None or len(row) != self.shape[1] for row in rows):
            raise ValueError("this control needs a %d by %d matrix: a list of its rows, each a list of its entries" % self.shape)
        entries = [x for row in rows for x in row]
        # (QQ's matrices take any entry as it is, so QQ is asked for each)
        make = self.ring if self.ring is sa.QQ else lambda x: sa.matrix(self.ring, 1, 1, [x])
        try:
            return sa.matrix(self.ring, *self.shape, list(map(make, entries)) if self.ring is sa.QQ else entries)
        except (TypeError, ValueError, ArithmeticError):
            for k, x in enumerate(entries):
                try:
                    make(x)
                except (TypeError, ValueError, ArithmeticError) as err:
                    raise type(err)("the entry %s in row %d and column %d is not in the %s: %s" % (x, *divmod(k, self.shape[1]), self.ring, err)) from None
            raise


def _tuple_control(bounds, initial):
    import sage_all as sa
    if len(bounds) not in (2, 3) or any(v is None for v in bounds):
        raise ValueError("use two slider bounds and an optional step")
    a, b = bounds[:2]
    step = bounds[2] if len(bounds) == 3 else None
    field = _field(bounds)
    if field is sa.RR and any(sa.parent(v) is sa.SR for v in bounds) and not (isinstance(a, int) and isinstance(b, int)):
        a, b = float(a), float(b)
        step = None if step is None else float(step)
    if isinstance(a, int) and isinstance(b, int):
        mid = (a + b) // 2  # (rounded down whatever the step is)
        if step is not None and not isinstance(step, int) and sa.parent(step) is sa.SR:
            step = float(step)
    else:
        half = (b - a) / 2
        if not isinstance(half, (int, sa.Rational)) and math.isinf(half):
            half = b / 2 - a / 2  # (a range wider than the largest double)
        mid = a + half
    if step is not None:
        if step <= 0:
            raise ValueError("a tuple slider needs a positive step")
        mid = _snap(mid, a, step, b)
    if field is not None:
        a, b = float(a), float(b)
        step = None if step is None else float(step)
    return _Slider(a, b, step, _start(initial, mid, field is None))


def _color_start(text, start):
    # The start of a labelled color control whose parameter has a text as its default: that color, or `start` where the
    # text is none. A color of CSS that Color doesn't take (Blue, #f008) stays, and is refused when the function runs.
    known = text.lower() in CSS_COLORS or text.lower() == "transparent" or re.fullmatch(
        r"#(?:[0-9a-fA-F]{3,4}|(?:[0-9a-fA-F]{2}){3,4})|(?:rgb|hsl)a?\([^()]*\)", text)
    if not known:
        return start
    try:
        return Color(text).html_color()
    except ValueError:
        return text


def _labeled_control(control, initial):
    from copy import copy
    c = copy(control)
    if hasattr(c, "_moved"):
        c._moved = set()
    if initial is None:
        return c
    if hasattr(c, "_indexed_bounds"):
        # A new starting handle may add an off-step position to the grid.
        try:
            _Slider.__init__(c, *c._indexed_bounds, default=initial, display_value=c.display_value)
        except (TypeError, ValueError, ArithmeticError):
            return copy(control)
    elif isinstance(c, checkbox) and isinstance(initial, bool):
        c.default = initial
    elif isinstance(c, _InputBox) and isinstance(initial, str):
        c.default = initial
    elif isinstance(c, _ColorSelector) and isinstance(initial, str):
        c.default = _color_start(initial, c.default)
    elif getattr(c, "values", None) is not None:
        _select_start(c, initial)
    elif isinstance(c.__dict__.get("field"), _Steps):
        f = c.field
        start = f.find(initial)
        if start is not None:
            c.default = start
            c.field = _Steps(f.a, f.step, f.last, f.end, c.default)
    elif isinstance(c, _RangeSlider):
        try:
            c.default = c._range_start(initial)
        except (TypeError, ValueError, ArithmeticError):
            pass
    elif isinstance(c, _Slider):
        c.default = c._coordinate(_start(initial, c.default, c.ints))
    return c


def _sage_control(name, default, initial=None, *, explicit=False):
    if isinstance(default, (Control, fixed)):
        return default
    import sage_all as sa
    if isinstance(default, bool):
        return checkbox(default)
    if isinstance(default, str):
        return input_box(default, type=str)
    if isinstance(default, tuple) and isinstance(default, Color):
        return color_selector(default)
    if _is_tuple(default):
        if len(default) == 2:
            first, second = default
            if isinstance(first, str):
                c = _sage_control(name, second, initial, explicit=explicit)
                if not isinstance(c, (fixed, text_control)):
                    if not isinstance(second, tuple) or isinstance(second, Color):
                        c = _labeled_control(c, initial)
                    c.label = first
                return c
            if not isinstance(second, str) and _iterable(second):
                # The start in the abbreviation, then the function's own default where it fits.
                return _labeled_control(_sage_control(name, second, first, explicit=True), initial)
        return _tuple_control(default, initial)
    if isinstance(default, (int, sa.Rational)) or sa._real_kind(default) is not None:
        v = default
        a, b = (min(-v, 3 * v), max(-v, 3 * v)) if v else (0, 1)
        if isinstance(v, sa.Rational):
            return _rational_control(a, b, None, v)
        if not isinstance(v, int):
            a, b = float(a), float(b)
        return _Slider(a, b, default=v)
    if hasattr(default, "nrows") and hasattr(default, "rows"):
        return _MatrixBox(default)
    if _iterable(default):
        finite = getattr(type(default), "is_finite", None)
        if finite is not None and finite(default) is False:
            raise NotImplementedError("the choices of a control must be finitely many")
        if hasattr(default, "__next__"):
            c = slider(default)
        else:
            values, labels = _options(default, True)
            c = _Selector(values)
            c.spec_labels = labels
        if initial is not None:
            _select_start(c, initial, explicit)
        _check_choice(c)
        return c
    name = getattr(default, "__name__", None)
    if isinstance(name, str) and callable(default) and vars(sa).get(name) is default:
        return input_box(name)  # (sin: its name, which is evaluated to it again)
    return input_box(str(default))


def _auto_update(f, names, controls, defaults):
    # A parameter auto_update has no control: its own default is passed, and False there makes the interact wait for its
    # button. One given to interact() instead is dropped, except for a function taking any keyword.
    import inspect
    if "auto_update" in defaults:
        defaults = {**defaults, "auto_update": fixed(defaults["auto_update"])}
    elif "auto_update" not in names:
        try:
            if any(p.kind == inspect.Parameter.VAR_KEYWORD for p in inspect.signature(f).parameters.values()):
                return controls, defaults
        except (TypeError, ValueError):
            pass
    return {n: c for n, c in controls.items() if n != "auto_update"}, defaults
