"""Sage's interact controls (slider, range_slider, selector, input_box,
color_selector, text_control) and abbreviations, with Sage's rules: the
values Sage 10.10's callbacks receive.  The generic controls they build on
are lib/_interact.py's (ipywidgets' rules); this module is loaded at the
first Sage interact or control, so the start doesn't carry it.
"""

from _interact import (Control, _Slider, _RangeSlider, _num, _InputBox, checkbox, fixed, _label,
                       slider, selector, input_box)


# the error of a control given a value it cannot hold: traitlets', as Sage's
# controls raise it through ipywidgets (its module given as the class is
# made, so a traceback names it as Sage's does)
TraitError = type("TraitError", (Exception,), {"__module__": "traitlets.traitlets",
                                                "__doc__": "A control given a value it cannot hold (traitlets' TraitError)."})


def _is_rational(v):
    # (an element of QQ, Integer excluded: Sage's exact slider)
    from fractions import Fraction
    return isinstance(v, Fraction) and not isinstance(v, int)


def _field_of(ends):
    """The field a slider's values are in, as Sage's: ("field", F) when an
    end is a real of RR or RealField(p) (a decimal literal too) or a
    symbolic constant such as e, F that real's field or RR; ("float", None)
    for a Python float; ("rational", None) for a rational; else ("int",
    None)."""
    import sys
    import _sage_lang
    # (of several reals, the lowest precision's field, as Sage's: RR(1) and
    # RealField(100)(2) give RR; a Python float, a subclass's too, beats a
    # real of more than 53 bits, slider(RealField(100)(1), float(2)) passing
    # 1.0, but not RR or a constant such as e, which give RR)
    rdf = sys.modules.get("_sage_rdf")
    rdf = rdf.RealDoubleElement if rdf is not None else ()
    precs = []
    for t in ends:
        if type(t).__name__ in ("RealNumberMP", "_RealLiteralMP"):
            precs.append((t.parent().precision(), t.parent()))
        elif isinstance(t, _sage_lang.RealNumber) or type(t).__name__ == "Expression":
            precs.append((53, None))
    floats = [t for t in ends if isinstance(t, float) and not isinstance(t, (_sage_lang.RealNumber, rdf))]
    if floats:
        # (a Python float is 53 bits: a field below it wins, slider(F(1),
        # RealField(24)(2)) passing 24-bit reals; one above loses; at 53, RR
        # or a constant wins over a float itself but a float subclass wins
        # over them, as Sage's)
        low = min((p for p, _ in precs), default=None)
        if low is None or low > 53 or (low == 53 and any(type(t) is not float for t in floats)):
            return "float", None
    if precs:
        p, F = min(precs, key=lambda pf: pf[0])
        return "field", _sage_lang._RealField() if p == 53 else F
    if any(isinstance(t, float) for t in ends):
        return "float", None
    if any(_is_rational(t) for t in ends):
        return "rational", None
    return "int", None


def _rr(v):
    from _sage_lang import _RealField
    return _RealField()(v)


def _nearest(values, default):
    """The index of default in values, else of the value nearest it (the
    first of two as near), else 0: Sage's slider over a list."""
    if default is None or not values:
        return 0
    if default in values:
        return values.index(default)
    try:
        return min(range(len(values)), key=lambda i: abs(values[i] - default))
    except TypeError:
        return 0


def _admit_values(n):
    """Admit a slider's n values, each a rational and its label (about 200
    bytes), against a quarter of the memory figure."""
    import _capacity
    import _memguard
    need, limit = 200 * n, _capacity.heap_figure() // 4
    if need > limit:
        raise _memguard.memory_guard("A slider of %d values" % n, need, limit, "one control's values")


class _slider:
    # (the methods of _interact.slider)
    """slider(vmin, vmax=None, step_size=None, default=None, label=None) or
    slider(list_of_values), as Sage's: integer endpoints give exact
    integers; a real (RR, RealField(p), a decimal literal, a constant such
    as e) gives elements of its field; a Python float gives floats (step 0.1
    when none is given); a rational, the values from vmin by step_size,
    exact.  The default is clamped to the range (an integer slider truncates
    it); slider(n) runs from n to 100.  A list's pairs are (label, value).

    EXAMPLES::

        sage: s = slider(0, 10, 1, 5); s  # sagebrush only
        slider(ints=True, max=10.0, min=0.0, step=1.0, value=5.0)
        sage: s.default, slider(0, 1, 1, 2)._initial(), slider(0, 2, 1, 1.5)._initial()  # sagebrush only
        (5, 1, 1)
        sage: slider(0.0, 1.0)._initial().parent(), slider(0, 1, 1/4)._initial(), slider(0, 1, 1/10, float(1))._initial()  # sagebrush only
        (Real Field with 53 bits of precision, 1/2, 1)
        sage: slider([1, 2, 4, 8], default=3)._initial(), slider([("A", 7), ("B", 8)])._initial()  # sagebrush only
        (2, 7)
        sage: slider(1, 0)  # sagebrush only
        Traceback (most recent call last):
        ...
        traitlets.traitlets.TraitError: setting min > max
    """

    def __init__(self, vmin, vmax=None, step_size=None, default=None, label=None, display_value=True):
        from fractions import Fraction
        Control.__init__(self, default, label)
        self._field = None
        self.ints = False
        if isinstance(vmin, (dict, list)) and vmax is not None:
            raise TypeError("unexpected argument 'vmax' for a selection slider")
        if isinstance(vmin, dict):
            # (a dict's keys are the values, as Sage's slider({'A': 7})
            # passes 'A'; a tuple key is a value too, never a pair)
            self.values, self.spec_labels = list(vmin), [_label(k) for k in vmin]
            if not self.values:
                raise TraitError("options must be nonempty")
            self.default = _nearest(self.values, default)
            return
        if vmax is None and not isinstance(vmin, (int, float, Fraction)):
            # (a list of values, pairs (label, value): the default's index,
            # or the nearest one's)
            self.values, self.spec_labels = _options(vmin, True)
            if not self.values:
                raise TraitError("options must be nonempty")
            self.default = _nearest(self.values, default)
            return
        if vmax is None:
            vmax = 100
        mode, F = _field_of((vmin, vmax, step_size))
        if mode == "rational":
            if not step_size:
                raise ValueError("step argument must not be zero")
            from _sage_poly import QQ
            lo, hi, st = QQ(vmin), QQ(vmax), QQ(step_size)
            n = int((hi - lo) // st) + 1 if st > 0 and hi >= lo else 0
            if n <= 0:
                raise TraitError("options must be nonempty")
            _admit_values(n)
            self.values = [lo + k * st for k in range(n)]
            if default is None:
                self.default = (n - 1) // 2
            elif not lo <= default <= hi:
                raise ValueError("value must be between min and max (min=%s, value=%s, max=%s)" % (vmin, default, vmax))
            else:
                # (the last value at or below the default, exactly: a float
                # default is its exact binary value, so 1.0 reaches 1)
                d = QQ(Fraction(float(default))) if isinstance(default, float) else QQ(default)
                self.default = int((d - lo) // st)
            return
        if vmin > vmax:
            raise TraitError("setting min > max")
        self.values = None
        self.vmin, self.vmax = vmin, vmax
        if mode == "int":
            self.ints = True
            self.step = 1 if step_size is None else int(step_size)
            d = int(vmin) if default is None else int(default)
            self.default = min(max(d, int(vmin)), int(vmax))
        else:
            self._field = F
            self.step = 0.1 if step_size is None else float(step_size)
            d = float(vmin) if default is None else float(default)
            self.default = min(max(d, float(vmin)), float(vmax))

    def _initial(self):
        if self.values is not None:
            return self.values[self.default] if self.values else None
        return self._field(self.default) if self._field is not None else self.default

    def convert(self, v):
        """The argument value for a value from the page (an integer slider's
        unchanged value its exact default, which the page's numbers can't
        hold past 2^53).

        EXAMPLES::

            sage: slider(0, 10, 2).convert(4), slider(RR(0), 1).convert(0.5)  # sagebrush only
            (4, 0.500000000000000)
            sage: slider(2^53 + 1, 2^53 + 4).convert(float(2^53 + 1))  # sagebrush only
            9007199254740993
        """
        if self.values is None and self._field is not None:
            return self._field(float(v))
        if self.values is None and self.ints and _num(v) == _num(self.default):
            return self.default
        return _Slider.convert(self, v)


def _quartiles(a, b):
    # (ipywidgets' default range, as Sage's: (0.75 a + 0.25 b, 0.25 a + 0.75 b)
    # in floats, an integer range's truncated toward zero, range_slider(-3, 0)
    # starting at (-2, 0) and range_slider(2^53, 2^53 + 4) at (2^53, 2^53 + 4))
    # (an integer past the floats' range is infinite there, as Sage's float of
    # one, and an infinite or NaN end of an integer range is ipywidgets' error)
    if not isinstance(a, int):
        return 0.75 * a + 0.25 * b, 0.25 * a + 0.75 * b
    a, b = _float_of(a), _float_of(b)
    ends = (0.75 * a + 0.25 * b, 0.25 * a + 0.75 * b)
    for x in ends:
        if x != x or x in (float("inf"), float("-inf")):
            raise TraitError("The 'value' trait of an IntRangeSlider instance contains a CInt of a Tuple which expected an int, not the float %r." % x)
    return tuple(int(x) for x in ends)


def _float_of(n):
    try:
        return float(n)
    except OverflowError:
        return float("inf") if n > 0 else float("-inf")


class _range_slider:
    # (the methods of _interact.range_slider)
    """range_slider(vmin, vmax, step_size=None, default=None, label=None),
    as Sage's: two values, by default the quartiles of the range computed in
    floats (an integer range's truncated toward zero), a default clamped to
    the range; the values' parents as slider's.

    EXAMPLES::

        sage: range_slider(0, 4)._initial(), range_slider(-3, 0)._initial(), range_slider(0.0, 1.0)._initial()  # sagebrush only
        ((1, 3), (-2, 0), (0.250000000000000, 0.750000000000000))
        sage: range_slider(0, 10, default=(-2, 12))._initial()  # sagebrush only
        (0, 10)
        sage: range_slider(2^53, 2^53 + 4)._initial()  # sagebrush only
        (9007199254740992, 9007199254740996)
        sage: range_slider(0, 10, 1, (2, 5))  # sagebrush only
        range_slider(ints=True, max=10.0, min=0.0, step=1.0, value=[2.0, 5.0])
    """

    def __init__(self, vmin, vmax, step_size=None, default=None, label=None):
        Control.__init__(self, None, label)
        mode, F = _field_of((vmin, vmax, step_size))
        if mode == "rational":
            raise NotImplementedError("range_slider does not support rational numbers")
        if vmin > vmax:
            raise TraitError("setting min > max")
        self.values = None
        self.vmin, self.vmax = vmin, vmax
        self.ints = mode == "int"
        self._field = F
        if default is not None:
            d = tuple(default)
            if len(d) != 2:
                raise TraitError("The 'value' trait of a%s instance requires 2 elements, but a value of %r %r was specified."
                                 % ("n IntRangeSlider" if self.ints else " FloatRangeSlider", default, type(default)))
        if self.ints:
            self.step = 1 if step_size is None else int(step_size)
            a, b = int(vmin), int(vmax)
            lo, hi = _quartiles(a, b) if default is None else (int(d[0]), int(d[1]))
        else:
            self.step = 0.1 if step_size is None else float(step_size)
            a, b = float(vmin), float(vmax)
            lo, hi = _quartiles(a, b) if default is None else (float(d[0]), float(d[1]))
        if lo > hi:
            raise TraitError("setting lower > upper")
        self.default = (min(max(lo, a), b), min(max(hi, a), b))

    def _initial(self):
        return tuple(self._field(v) for v in self.default) if self._field is not None else self.default

    def convert(self, v):
        if self._field is not None:
            return (self._field(float(v[0])), self._field(float(v[1])))
        if self.ints:
            # (an unchanged end is its exact default)
            return tuple(d if _num(x) == _num(d) else int(round(float(x))) for x, d in zip(v, self.default))
        return _RangeSlider.convert(self, v)


def _options(values, label_first):
    """(values, labels) of a selector's options: a dict maps each label to
    its value; a pair is (label, value) when label_first (an abbreviation,
    as ipywidgets reads it) or when it is a list, else (value, label), as
    Sage's selector reads a tuple."""
    if isinstance(values, dict):
        return list(values.values()), [_label(k) for k in values]
    vals, labels = [], []
    for o in values:
        if isinstance(o, (tuple, list)) and len(o) == 2:
            lab, val = (o[0], o[1]) if label_first or isinstance(o, list) else (o[1], o[0])
            vals.append(val)
            labels.append(_label(lab))
        else:
            vals.append(o)
            labels.append(_label(o))
    return vals, labels


class _selector:
    # (the methods of _interact.selector)
    """selector(values, label=None, default=None, buttons=False), as Sage's:
    a dict maps labels to values, a pair (value, label) labels a value, and
    the argument is the value itself; the first by default, None when there
    is none.

    EXAMPLES::

        sage: selector(['red', 'green', 'blue'])  # sagebrush only
        selector(buttons=False, options=['red', 'green', 'blue'], value=0)
        sage: selector([(7, 'A')])._initial(), selector({'A': 7})._initial(), selector([])._initial()  # sagebrush only
        (7, 7, None)
        sage: selector([1], default=2)  # sagebrush only
        Traceback (most recent call last):
        ...
        traitlets.traitlets.TraitError: Invalid selection: value not found
    """

    def __init__(self, values, label=None, default=None, buttons=False, nrows=None, ncols=None, width=None, _label_first=False):
        self.values, self.spec_labels = _options(values, _label_first)
        if default is None:
            index = 0 if self.values else None
        elif default in self.values:
            index = self.values.index(default)
        else:
            raise TraitError("Invalid selection: value not found")
        Control.__init__(self, index, label)
        self.buttons = buttons

    def _initial(self):
        return None if self.default is None else self.values[self.default]

    def convert(self, v):
        return None if v is None or not self.values else self.values[int(v)]


class _input_box:
    # (the methods of _interact.input_box)
    """input_box(default=None, label=None, type=None), as Sage's: the text is
    evaluated as Sage evaluates it (2^3 is 8, 1/3 is exact), then given to
    `type` when there is one (type=int: int(1/3), 0); type=str, or a text
    default, passes the text itself.

    EXAMPLES::

        sage: b = input_box(3); b._initial(), b.convert('2^3'), b.convert('1/3')  # sagebrush only
        (3, 8, 1/3)
        sage: input_box(3, type=int).convert('1/3'), input_box(3, type=str).convert('1/3')  # sagebrush only
        (0, '1/3')
    """

    def convert(self, v):
        if self.type is str or (self.type is None and isinstance(self.default, str)):
            return v
        # (the text without the blanks around it, as Sage evaluates it:
        # ' [2..4] ' is [2, 3, 4]; an empty box is Sage's SyntaxError, and
        # the callback is not run)
        v = v.strip()
        if v == "":
            raise SyntaxError("invalid syntax")
        import sys
        import sage_all
        # (a copy of the session's names: in Sage mode a session too, so a Sage name not used yet loads, _sage_lazy)
        from _sage_lazy import session_copy
        main = sys.modules.get("__main__")
        val = sage_all.sage_eval(v, session_copy(main.__dict__) if main is not None and hasattr(main, "__dict__") else {})
        return val if self.type is None else self.type(val)


class Color(tuple):
    """A color, as Sage's color_selector passes it: its (r, g, b) floats in
    [0, 1], printed as Sage's Color; a tuple, so a plot takes it as a color.

    EXAMPLES::

        sage: from _sage_interact import Color  # sagebrush only
        sage: Color('red'), Color('#19334c').html_color(), Color(0.1, 0.2, 0.3).html_color()  # sagebrush only
        (RGB color (1.0, 0.0, 0.0), '#19334c', '#19334c')
    """

    def __new__(cls, r, g=None, b=None):
        if g is not None:
            rgb = (r, g, b)
        elif isinstance(r, Color):
            rgb = tuple(r)
        elif isinstance(r, str):
            from _graphics import CSS_COLORS
            h = r if r.startswith("#") else CSS_COLORS.get(r.lower())
            if h is not None and len(h) == 4:
                # (#f00 is #ff0000)
                h = "#" + "".join(ch * 2 for ch in h[1:])
            if h is None or len(h) != 7:
                raise ValueError("unknown color %r" % (r,))
            rgb = tuple(int(h[i:i + 2], 16) / 255 for i in (1, 3, 5))
        else:
            rgb = tuple(r)[:3]
        return tuple.__new__(cls, (float(c) for c in rgb))

    def __repr__(self):
        return "RGB color (%r, %r, %r)" % tuple(self)

    def rgb(self):
        return tuple(self)

    def hsv(self):
        """(hue, saturation, value), as Sage's Color.hsv().

        EXAMPLES::

            sage: from _sage_interact import Color  # sagebrush only
            sage: Color('#f00').hsv(), Color(1, 0.5, 0).hsv()  # sagebrush only
            ((0.0, 1.0, 1.0), (0.08333333333333333, 1.0, 1.0))
        """
        import colorsys
        return colorsys.rgb_to_hsv(*self)

    def hls(self):
        """(hue, lightness, saturation), as Sage's Color.hls()."""
        import colorsys
        return colorsys.rgb_to_hls(*self)

    def html_color(self):
        # (each channel truncated to 0..255, as Sage's)
        return "#%02x%02x%02x" % tuple(max(0, min(255, int(c * 255))) for c in self)


class _color_selector:
    # (the methods of _interact.color_selector)
    """color_selector(default=(0, 0, 1), label=None), as Sage's: the
    chooser shows the color's HTML form, and the argument is a Color.

    EXAMPLES::

        sage: c = color_selector('red'); c, c._initial()  # sagebrush only
        (color_selector(value='#ff0000'), RGB color (1.0, 0.0, 0.0))
        sage: color_selector()._initial()  # sagebrush only
        RGB color (0.0, 0.0, 1.0)
    """

    def __init__(self, default=(0, 0, 1), label=None, widget=None, hide_box=False):
        Control.__init__(self, Color(default).html_color(), label)

    def convert(self, v):
        return Color(v)


def _control(name, default, initial=None):
    """Sage's abbreviations; `initial` is the parameter's own default when a
    control was given separately (interact(f, n=(0, 10)) with def f(n=3)).
    A slider starts there only if it is a number: a parameter whose default is
    the abbreviation itself (def f(n=(0, 10))) starts in the middle."""
    c = _abbreviate(default)
    if isinstance(default, (Control, fixed)):
        # (an explicit control keeps its own default, as Sage's: slider(0,
        # 10, 2) with def f(x=9) starts at 0)
        return c
    from fractions import Fraction
    if isinstance(initial, (int, float, Fraction)) and not isinstance(initial, bool) and isinstance(c, slider) and c.values is None:
        # (clamped to the slider's range, as Sage's: def f(x=20) with
        # (0, 10, 2) starts at 10)
        # (clamped exactly, then converted: a rational default past the
        # floats, QQ(10)^400, is the end)
        v = c.vmin if initial < c.vmin else c.vmax if initial > c.vmax else initial
        c.default = int(v) if c.ints else float(v)
    elif initial is not None and isinstance(c, selector) and initial in c.values:
        c.default = c.values.index(initial)
    return c


def _abbreviate(default):
    """Sage's control for a default (through ipywidgets' rules, as Sage's
    interact): (a, b) or (a, b, step) a slider starting at the middle (with
    a step, the step at or below it; floats when any end is not an integer);
    a list, dict or range a dropdown of its values (a pair in a list is
    (label, value)).

    EXAMPLES::

        sage: from _sage_interact import _abbreviate  # sagebrush only
        sage: _abbreviate((0, 10, 2))._initial(), _abbreviate((1/2, 3/2))._initial(), _abbreviate(range(3))._initial()  # sagebrush only
        (4, 1.0, 0)
        sage: [_abbreviate(t)._initial() for t in [(0.1, 3.0), (0.1, 3.0, 0.1), (0, 1, 0.3), (1, 2, 0.4), (-5, 5, 0.25), (0, 10, 3), (1/3, 2)]]  # sagebrush only
        [1.55, 1.5000000000000002, 0.0, 1.0, 0.0, 3, 1.1666666666666667]
        sage: _abbreviate([('A', 7)])._initial(), _abbreviate({'A': 7})._initial()  # sagebrush only
        (7, 7)
        sage: _abbreviate((1,))  # sagebrush only
        Traceback (most recent call last):
        ...
        ValueError: (1,) cannot be transformed to a widget
    """
    from fractions import Fraction
    if isinstance(default, (Control, fixed)):
        return default
    if isinstance(default, bool):
        return checkbox(default)
    if isinstance(default, tuple) and not default:
        raise ValueError("() cannot be transformed to a widget")
    if isinstance(default, tuple) and len(default) == 2 and isinstance(default[0], str):
        # (label, abbreviation), as Sage's: ('number', (0, 10)) is a slider
        # labelled 'number', ('a', 'b') a text box 'b' labelled 'a'
        c = _abbreviate(default[1])
        if isinstance(c, Control):
            c.label = default[0]
        return c
    if isinstance(default, tuple) and default and all(isinstance(v, (int, float, Fraction)) and not isinstance(v, bool) for v in default):
        if len(default) not in (2, 3):
            raise ValueError("%r cannot be transformed to a widget" % (default,))
        ints = all(isinstance(v, int) for v in default)
        a, b = default[0], default[1]
        step = default[2] if len(default) == 3 else (1 if ints else 0.1)
        if step <= 0:
            raise ValueError("step must be >= 0, not %r" % (step,))
        # (the middle comes from the ends alone, halved as integers when both
        # are; only a step given moves it down onto the step's grid, as
        # Sage's: (0.1, 3.0) starts at 1.55, (0, 1, 0.3) at 0.0)
        # (all on the ends as given, floats only at the end: rationals exactly,
        # so (1/10, 1/2, 1/5) starts at 0.3, as Sage's; each end halved only
        # when their difference overflows a float, so (-1e308, 1e308) starts
        # at 0.0 and a subnormal range keeps its exact middle)
        whole = isinstance(a, int) and isinstance(b, int)
        if whole:
            mid = a + (b - a) // 2
        else:
            half = (b - a) / 2
            if isinstance(half, float) and not __import__("math").isfinite(half):
                half = b / 2 - a / 2
            mid = a + half
        if len(default) == 3:
            mid = a + ((mid - a) // step if ints else int((mid - a) / step)) * step
        if b < a:
            raise ValueError("value must be between min and max (min=%r, value=%r, max=%r)" % (a, mid, b))
        if ints:
            return slider(int(a), int(b), int(step), int(mid))
        return slider(float(a), float(b), float(step), float(mid))
    if isinstance(default, range):
        return selector(list(default))
    if isinstance(default, (list, dict)):
        return selector(default, _label_first=True)
    return input_box(default)
