"""Sage's @interact: controls for a function's arguments, re-running it
on every change.

    @interact
    def f(n=slider(1, 20, 1, 5), color=selector(['red', 'blue']), grid=True):
        show(plot(sin(n*x), (x, 0, 2*pi), color=color, gridlines=grid))

Controls are inferred from defaults as in Sage: a bool is a checkbox, (a, b)
or (a, b, step) a slider starting in the middle, a list, a dict or a range
a dropdown, anything else an input box.  The controls' values are Sage's:
an input box's text is evaluated as Sage evaluates it, sliders keep their
endpoints' parents (exact integers, RR, QQ), and a color selector passes a
Color.  (ipywidgets' own controls, in lib/ipywidgets, are the underscored
classes here, with ipywidgets' rules.)  A host that can show controls (the
browser notebook) implements __pyjs_host__("interact", spec): it draws them,
and sends each change back through _update().  Without such a host the
function simply runs once with the defaults, as in Sage's text mode.
"""

import builtins
import json

_interacts = {}
_next = [0]


class Control:
    """The base class of interact controls.

    EXAMPLES::

        sage: from _interact import Control  # sagebrush only
        sage: Control(3).spec()  # sagebrush only
        {'kind': 'input', 'value': 3}
    """
    kind = "input"

    def __init__(self, default=None, label=None):
        self.default, self.label = default, label

    def __repr__(self):
        return "%s(%s)" % (type(self).__name__, ", ".join("%s=%r" % kv for kv in sorted(self.spec().items()) if kv[0] != "kind"))

    def spec(self):
        """The control's description sent to the page (kind, value, ...).

        EXAMPLES::

            sage: __import__('_interact')._Slider(0, 10).spec()  # sagebrush only
            {'ints': True, 'kind': 'slider', 'max': 10.0, 'min': 0.0, 'step': 1.0, 'value': 0.0}
        """
        return {"kind": self.kind, "value": self.default}

    def convert(self, v):
        """The argument value for a value from the page.

        EXAMPLES::

            sage: __import__('_interact')._Slider(0, 10).convert(3)  # sagebrush only
            3
        """
        return v

    def _initial(self):
        """The argument value before any change.  (Sage's controls give
        their own default, exact, not through the page's numbers.)

        EXAMPLES::

            sage: slider(2^53 + 1, 2^53 + 2)._initial()  # sagebrush only
            9007199254740993
        """
        return self.convert(self.spec()["value"])


class _Slider(Control):
    """A slider as ipywidgets' IntSlider, FloatSlider or SelectionSlider
    (the base of Sage's slider).

    EXAMPLES::

        sage: from _interact import _Slider  # sagebrush only
        sage: s = _Slider(0, 10, 1, 5); s  # sagebrush only
        _Slider(ints=True, max=10.0, min=0.0, step=1.0, value=5.0)
        sage: s.default  # sagebrush only
        5
        sage: _Slider([1, 2, 4, 8]).spec()  # sagebrush only
        {'kind': 'slider', 'labels': ['1', '2', '4', '8'], 'max': 3, 'min': 0, 'step': 1, 'value': 0}
    """
    kind = "slider"

    def __init__(self, vmin, vmax=None, step_size=None, default=None, label=None, display_value=True):
        super().__init__(default, label)
        if vmax is None:  # a list of values
            self.values = list(vmin)
            self.default = self.values.index(default) if default in self.values else 0
            return
        self.values = None
        self.vmin, self.vmax = vmin, vmax
        ints = all(isinstance(v, int) for v in (vmin, vmax)) and (step_size is None or isinstance(step_size, int))
        self.step = step_size if step_size is not None else (1 if ints else (float(vmax) - float(vmin)) / 100)
        self.ints = ints
        self.default = vmin if default is None else default

    def spec(self):
        """The control's description for the page.

        EXAMPLES::

            sage: __import__('_interact')._Slider(0, 10, 2).spec()  # sagebrush only
            {'ints': True, 'kind': 'slider', 'max': 10.0, 'min': 0.0, 'step': 2.0, 'value': 0.0}
        """
        if self.values is not None:
            return {"kind": "slider", "min": 0, "max": len(self.values) - 1, "step": 1, "value": self.default,
                    "labels": [_label(v) for v in self.values]}
        return {"kind": "slider", "min": float(self.vmin), "max": float(self.vmax), "step": float(self.step),
                "value": float(self.default), "ints": self.ints}

    def convert(self, v):
        """The argument value for a value from the page.

        EXAMPLES::

            sage: __import__('_interact')._Slider(0, 10, 2).convert(4)  # sagebrush only
            4
        """
        if self.values is not None:
            return self.values[int(v)]
        if self.ints:
            return int(round(float(v)))
        return float(v)


class _RangeSlider(_Slider):
    """Two values, as ipywidgets' IntRangeSlider (the base of Sage's
    range_slider).

    EXAMPLES::

        sage: from _interact import _RangeSlider  # sagebrush only
        sage: _RangeSlider(0, 10, 1, (2, 5))  # sagebrush only
        _RangeSlider(ints=True, max=10.0, min=0.0, step=1.0, value=[2.0, 5.0])
    """
    kind = "range"

    def __init__(self, vmin, vmax, step_size=None, default=None, label=None):
        super().__init__(vmin, vmax, step_size, None, label)
        self.default = tuple(default) if default is not None else (vmin, vmax)

    def spec(self):
        """The control's description for the page.

        EXAMPLES::

            sage: __import__('_interact')._RangeSlider(0, 10, 1, (2, 5)).spec()  # sagebrush only
            {'ints': True, 'kind': 'range', 'max': 10.0, 'min': 0.0, 'step': 1.0, 'value': [2.0, 5.0]}
        """
        return {"kind": "range", "min": float(self.vmin), "max": float(self.vmax), "step": float(self.step),
                "value": [float(v) for v in self.default], "ints": self.ints}

    def convert(self, v):
        """The argument value for a value from the page.

        EXAMPLES::

            sage: __import__('_interact')._RangeSlider(0, 10, 1, (2, 5)).convert([2, 6])  # sagebrush only
            (2, 6)
        """
        conv = (lambda t: int(round(float(t)))) if self.ints else float
        return (conv(v[0]), conv(v[1]))


class _Selector(Control):
    """A choice among values, as ipywidgets' Dropdown (the base of Sage's
    selector).

    EXAMPLES::

        sage: from _interact import _Selector  # sagebrush only
        sage: _Selector(['red', 'green', 'blue'])  # sagebrush only
        _Selector(buttons=False, options=['red', 'green', 'blue'], value=0)
    """
    kind = "selector"

    def __init__(self, values, label=None, default=None, buttons=False, nrows=None, ncols=None, width=None):
        self.values = list(values)
        super().__init__(self.values.index(default) if default in self.values else 0, label)
        self.buttons = buttons

    def spec(self):
        """The control's description for the page.

        EXAMPLES::

            sage: __import__('_interact')._Selector(['a', 'b']).spec()  # sagebrush only
            {'buttons': False, 'kind': 'selector', 'options': ['a', 'b'], 'value': 0}
        """
        labels = getattr(self, "spec_labels", None) or [_label(v) for v in self.values]
        return {"kind": "selector", "options": labels, "value": self.default,
                "buttons": bool(self.buttons) if self.buttons is not None else len(self.values) <= 4}

    def convert(self, v):
        """The argument value for a value from the page.

        EXAMPLES::

            sage: __import__('_interact')._Selector(['a', 'b']).convert(1)  # sagebrush only
            'b'
        """
        return self.values[int(v)]


class checkbox(Control):
    """A checkbox for a boolean argument.

    EXAMPLES::

        sage: checkbox(True, label='grid')  # sagebrush only
        checkbox(value=True)
    """
    kind = "checkbox"

    def __init__(self, default=True, label=None):
        super().__init__(bool(default), label)

    def convert(self, v):
        """The argument value for a value from the page.

        EXAMPLES::

            sage: checkbox(True).convert(False)  # sagebrush only
            False
        """
        return bool(v)


class _InputBox(Control):
    """A text box, as ipywidgets' Text (the base of Sage's input_box): the
    text is converted to `type`, or evaluated as Python.

    EXAMPLES::

        sage: from _interact import _InputBox  # sagebrush only
        sage: _InputBox(3, label='n')  # sagebrush only
        _InputBox(value='3')
    """
    kind = "input"

    def __init__(self, default=None, label=None, type=None, width=None, height=1):
        super().__init__(default, label)
        self.type = type

    def spec(self):
        """The control's description for the page.

        EXAMPLES::

            sage: __import__('_interact')._InputBox(3).spec()  # sagebrush only
            {'kind': 'input', 'value': '3'}
        """
        return {"kind": "input", "value": "" if self.default is None else str(self.default)}

    def convert(self, v):
        """The argument value for a value from the page.

        EXAMPLES::

            sage: __import__('_interact')._InputBox(3).convert('2 + 3')  # sagebrush only
            5
        """
        if self.type is not None:
            return self.type(v)
        if isinstance(self.default, str):
            return v
        if v.strip() == "":
            return None
        import sys
        # (a copy of the session's names: in Sage mode a session too, so a Sage name not used yet loads, _sage_lazy)
        from _sage_lazy import session_copy
        main = sys.modules.get("__main__")
        return eval(v, session_copy(main.__dict__) if main is not None and hasattr(main, "__dict__") else {})


class _ColorSelector(Control):
    """A color chooser, as ipywidgets' ColorPicker (the base of Sage's
    color_selector): its value is the CSS color.

    EXAMPLES::

        sage: from _interact import _ColorSelector  # sagebrush only
        sage: _ColorSelector('#00ff00')  # sagebrush only
        _ColorSelector(value='#00ff00')
    """
    kind = "color"

    def __init__(self, default="#1f77b4", label=None, widget=None, hide_box=False):
        from _graphics import to_color
        c = to_color(default)
        super().__init__(c if c.startswith("#") and len(c) == 7 else "#1f77b4", label)


class _TextControl(Control):
    """Static text among the controls, as ipywidgets' Label (the base of
    Sage's text_control): not an argument.

    EXAMPLES::

        sage: from _interact import _TextControl  # sagebrush only
        sage: _TextControl('Choose n')  # sagebrush only
        _TextControl(value='Choose n')
    """
    kind = "text"

    def __init__(self, value=""):
        super().__init__(str(value), None)


class button(Control):
    """A button; its value is the number of clicks (ipywidgets' Button).

    EXAMPLES::

        sage: from _interact import button  # sagebrush only
        sage: button('Go').spec()  # sagebrush only
        {'kind': 'button', 'text': 'Go', 'value': 0}
    """
    kind = "button"

    def __init__(self, text="Button", label=""):
        super().__init__(0, label)
        self.text = text

    def spec(self):
        """The control's description for the page.

        EXAMPLES::

            sage: __import__('_interact').button('Go').spec()['text']  # sagebrush only
            'Go'
        """
        return {"kind": "button", "value": 0, "text": self.text}

    def convert(self, v):
        """The number of clicks.

        EXAMPLES::

            sage: __import__('_interact').button().convert(2)  # sagebrush only
            2
        """
        return int(v)


def _label(v):
    return v if isinstance(v, str) else repr(v)


def _ipy_control(name, default, initial=None):
    """ipywidgets' abbreviations (lib/ipywidgets); `initial` is the parameter's own default when a
    control was given separately (interact(f, n=(0, 10)) with def f(n=3)).
    A slider starts there only if it is a number: a parameter whose default is
    the abbreviation itself (def f(n=(0, 10))) starts in the middle."""
    c = _ipy_abbreviate(default)
    if isinstance(initial, (int, float)) and not isinstance(initial, bool) and isinstance(c, _Slider) and c.values is None:
        c.default = initial
    elif initial is not None and isinstance(c, _Selector) and initial in c.values:
        c.default = c.values.index(initial)
    return c


def _ipy_abbreviate(default):
    if isinstance(default, (Control, fixed)):
        return default
    if isinstance(default, bool):
        return checkbox(default)
    if isinstance(default, tuple) and len(default) in (2, 3) and all(isinstance(v, (int, float)) for v in default):
        a, b = default[0], default[1]
        step = default[2] if len(default) == 3 else None
        ints = all(isinstance(v, int) for v in default)
        mid = (a + b) // 2 if ints else (a + b) / 2
        if step is not None and not ints:
            mid = a + round((mid - a) / step) * step
        return _Slider(a, b, step, mid)
    if isinstance(default, range):
        vals = list(default)
        return _Slider(vals, default=vals[len(vals) // 2] if vals else None)
    if isinstance(default, list):
        return _Selector(default, buttons=None)  # buttons when there are few options
    return _InputBox(default)


# the error of a control given a value it cannot hold: traitlets', as Sage's
# controls raise it through ipywidgets (its module given as the class is
# made, so a traceback names it as Sage's does)
TraitError = type("TraitError", (Exception,), {"__module__": "traitlets.traitlets",
                                                "__doc__": "A control given a value it cannot hold (traitlets' TraitError)."})


def _is_rational(v):
    # (an element of QQ, Integer excluded: Sage's exact slider)
    from fractions import Fraction
    return isinstance(v, Fraction) and not isinstance(v, int)


def _is_rr(v):
    # (an element of RR made by a computation, RR(0) or sqrt(2.0): its
    # values stay in RR; a literal such as 0.1 is a float, as in Sage)
    import _sage_lang
    return isinstance(v, _sage_lang.RealNumber) and not isinstance(v, _sage_lang._RealLiteral)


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


class slider(_Slider):
    """slider(vmin, vmax=None, step_size=None, default=None, label=None) or
    slider(list_of_values), as Sage's: integer endpoints give exact
    integers; an element of RR gives elements of RR; a decimal literal or a
    float gives floats (step 0.1 when none is given); a rational, the
    values from vmin by step_size, exact.  The default is clamped to the
    range (an integer slider truncates it); slider(n) runs from n to 100.

    EXAMPLES::

        sage: s = slider(0, 10, 1, 5); s  # sagebrush only
        slider(ints=True, max=10.0, min=0.0, step=1.0, value=5.0)
        sage: s.default, slider(0, 1, 1, 2)._initial(), slider(0, 2, 1, 1.5)._initial()  # sagebrush only
        (5, 1, 1)
        sage: slider(RR(0), RR(1))._initial().parent(), slider(0, 1, 1/4)._initial()  # sagebrush only
        (Real Field with 53 bits of precision, 1/2)
        sage: slider([1, 2, 4, 8], default=3)._initial()  # sagebrush only
        2
        sage: slider(1, 0)  # sagebrush only
        Traceback (most recent call last):
        ...
        traitlets.traitlets.TraitError: setting min > max
    """

    def __init__(self, vmin, vmax=None, step_size=None, default=None, label=None, display_value=True):
        from fractions import Fraction
        Control.__init__(self, default, label)
        self._rr = False
        self.ints = False
        if vmax is None and not isinstance(vmin, (int, float, Fraction)):
            # (a list of values: the default's index, or the nearest one's)
            self.values = list(vmin)
            self.default = _nearest(self.values, default)
            return
        if vmax is None:
            vmax = 100
        ends = (vmin, vmax, step_size)
        if any(_is_rr(t) for t in ends):
            mode = "rr"
        elif any(isinstance(t, float) for t in ends):
            mode = "float"
        elif any(_is_rational(t) for t in ends):
            mode = "rational"
        else:
            mode = "int"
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
                # (the last value at or below the default)
                self.default = int((QQ(default) - lo) // st) if not isinstance(default, float) else int((float(default) - float(lo)) // float(st))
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
            self._rr = mode == "rr"
            self.step = 0.1 if step_size is None else float(step_size)
            d = float(vmin) if default is None else float(default)
            self.default = min(max(d, float(vmin)), float(vmax))

    def _initial(self):
        if self.values is not None:
            return self.values[self.default] if self.values else None
        return _rr(self.default) if self._rr else self.default

    def convert(self, v):
        """The argument value for a value from the page.

        EXAMPLES::

            sage: slider(0, 10, 2).convert(4), slider(RR(0), 1).convert(0.5)  # sagebrush only
            (4, 0.500000000000000)
        """
        if self.values is None and self._rr:
            return _rr(float(v))
        return _Slider.convert(self, v)


class range_slider(_RangeSlider):
    """range_slider(vmin, vmax, step_size=None, default=None, label=None),
    as Sage's: two values, by default the quartiles of the range; the
    values' parents as slider's (exact integers, RR or floats).

    EXAMPLES::

        sage: range_slider(0, 4)._initial(), range_slider(0, 10)._initial(), range_slider(0.0, 1.0)._initial()  # sagebrush only
        ((1, 3), (2, 7), (0.25, 0.75))
        sage: range_slider(0, 10, 1, (2, 5))  # sagebrush only
        range_slider(ints=True, max=10.0, min=0.0, step=1.0, value=[2.0, 5.0])
    """

    def __init__(self, vmin, vmax, step_size=None, default=None, label=None):
        Control.__init__(self, None, label)
        ends = (vmin, vmax, step_size)
        rr = any(_is_rr(t) for t in ends)
        fl = rr or any(isinstance(t, float) for t in ends)
        if not fl and any(_is_rational(t) for t in ends):
            raise NotImplementedError("range_slider does not support rational numbers")
        if vmin > vmax:
            raise TraitError("setting min > max")
        self.values = None
        self.vmin, self.vmax = vmin, vmax
        self.ints, self._rr = not fl, rr
        if default is not None:
            d = tuple(default)
            if len(d) != 2:
                raise TraitError("The 'value' trait of a%s instance requires 2 elements, but a value of %r %r was specified."
                                 % ("n IntRangeSlider" if self.ints else " FloatRangeSlider", default, type(default)))
        if self.ints:
            self.step = 1 if step_size is None else int(step_size)
            a, b = int(vmin), int(vmax)
            self.default = (a + (b - a) // 4, a + 3 * (b - a) // 4) if default is None else (int(d[0]), int(d[1]))
        else:
            self.step = 0.1 if step_size is None else float(step_size)
            a, b = float(vmin), float(vmax)
            self.default = (a + (b - a) / 4, a + 3 * (b - a) / 4) if default is None else (float(d[0]), float(d[1]))

    def _initial(self):
        return tuple(_rr(v) for v in self.default) if self._rr else self.default

    def convert(self, v):
        if self._rr:
            return (_rr(float(v[0])), _rr(float(v[1])))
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


class selector(_Selector):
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


class input_box(_InputBox):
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
        if v.strip() == "":
            return None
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

        sage: from _interact import Color  # sagebrush only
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

    def html_color(self):
        # (each channel truncated to 0..255, as Sage's)
        return "#%02x%02x%02x" % tuple(max(0, min(255, int(c * 255))) for c in self)


class color_selector(_ColorSelector):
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


class text_control(_TextControl):
    """Static text among the controls, as Sage's: its argument is the text.

    EXAMPLES::

        sage: text_control('Choose n'), text_control('hello')._initial()  # sagebrush only
        (text_control(value='Choose n'), 'hello')
    """
    _passed = True


def _control(name, default, initial=None):
    """Sage's abbreviations; `initial` is the parameter's own default when a
    control was given separately (interact(f, n=(0, 10)) with def f(n=3)).
    A slider starts there only if it is a number: a parameter whose default is
    the abbreviation itself (def f(n=(0, 10))) starts in the middle."""
    c = _abbreviate(default)
    if isinstance(initial, (int, float)) and not isinstance(initial, bool) and isinstance(c, slider) and c.values is None:
        c.default = initial
    elif initial is not None and isinstance(c, selector) and initial in c.values:
        c.default = c.values.index(initial)
    return c


def _abbreviate(default):
    """Sage's control for a default (through ipywidgets' rules, as Sage's
    interact): (a, b) or (a, b, step) a slider starting at the middle, at a
    step from a (floats when any end is not an integer); a list, dict or
    range a dropdown of its values (a pair in a list is (label, value)).

    EXAMPLES::

        sage: from _interact import _abbreviate  # sagebrush only
        sage: _abbreviate((0, 10, 2))._initial(), _abbreviate((1/2, 3/2))._initial(), _abbreviate(range(3))._initial()  # sagebrush only
        (4, 1.0, 0)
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
    if isinstance(default, tuple) and default and all(isinstance(v, (int, float, Fraction)) and not isinstance(v, bool) for v in default):
        if len(default) not in (2, 3):
            raise ValueError("%r cannot be transformed to a widget" % (default,))
        ints = all(isinstance(v, int) for v in default)
        a, b = default[0], default[1]
        step = default[2] if len(default) == 3 else (1 if ints else 0.1)
        if step <= 0:
            raise ValueError("step must be >= 0, not %r" % (step,))
        if ints:
            a, b, step = int(a), int(b), int(step)
            mid = a + (b - a) // 2 // step * step if b >= a else (a + b) // 2
        else:
            a, b, step = float(a), float(b), float(step)
            mid = a + int((b - a) / 2 / step) * step if b >= a else (a + b) / 2
        if b < a:
            raise ValueError("value must be between min and max (min=%r, value=%r, max=%r)" % (a, mid, b))
        return slider(a, b, step, mid)
    if isinstance(default, range):
        return selector(list(default))
    if isinstance(default, (list, dict)):
        return selector(default, _label_first=True)
    return input_box(default)


def _signature_defaults(f):
    code = getattr(f, "__code__", None)
    defaults = getattr(f, "__defaults__", None) or ()
    names = list(code.co_varnames[:code.co_argcount]) if code is not None else []
    out = {}
    for name, d in zip(names[len(names) - len(defaults):], defaults):
        out[name] = d
    kw = getattr(f, "__kwdefaults__", None) or {}
    out.update(kw)
    return names, out


def _binding(f):
    """(positional-only names, required names) of f's parameters: the
    first are passed by position, as Sage's interact passes them."""
    import inspect
    try:
        ps = inspect.signature(f).parameters.values()
    except (TypeError, ValueError):
        return [], []
    kinds = (inspect.Parameter.POSITIONAL_ONLY, inspect.Parameter.POSITIONAL_OR_KEYWORD, inspect.Parameter.KEYWORD_ONLY)
    return ([p.name for p in ps if p.kind == inspect.Parameter.POSITIONAL_ONLY],
            [p.name for p in ps if p.kind in kinds and p.default is inspect.Parameter.empty])


class _Interact:
    def __init__(self, f, controls, positional=()):
        self.f, self.controls, self.positional = f, controls, list(positional)

    def run(self, values):
        """Run the function with the given control values.

        EXAMPLES::

            sage: from _interact import _interacts  # sagebrush only
        """
        # (a text control is an argument when it is Sage's text_control;
        # before any change, each control's own default)
        kwargs = {name: c.convert(values[name]) if name in values else c._initial()
                  for name, c in self.controls.items() if c.kind != "text" or isinstance(c, fixed) or getattr(c, "_passed", False)}
        args = [kwargs.pop(name) for name in self.positional if name in kwargs]
        try:
            result = self.f(*args, **kwargs)
            if result is not None:  # as ipywidgets' interact: show what it returns
                from _graphics import host_display
                if not host_display(result):
                    print(result)
            import sys
            pyplot = sys.modules.get("matplotlib.pyplot")
            if pyplot is not None and hasattr(pyplot, "_flush_figures"):
                pyplot._flush_figures()
        except Exception as err:
            import traceback
            traceback.print_exception(err)


class fixed:
    """A value passed to the function as is, without a control.

    EXAMPLES::

        sage: from _interact import fixed  # sagebrush only
        sage: fixed(5).spec()  # sagebrush only
        {'kind': 'text', 'value': ''}
    """
    kind = "fixed"

    def __init__(self, value):
        self.value = value

    def spec(self):
        """The control's description for the page.

        EXAMPLES::

            sage: __import__('_interact').fixed(5).spec()  # sagebrush only
            {'kind': 'text', 'value': ''}
        """
        return {"kind": "text", "value": ""}

    def convert(self, v):
        """The argument value for a value from the page.

        EXAMPLES::

            sage: __import__('_interact').fixed(5).convert(0)  # sagebrush only
            5
        """
        return self.value

    def _initial(self):
        return self.value


def interact(f=None, layout=None, _abbrev=None, **controls):
    """Decorator: @interact or @interact(n=(0, 10)) or interact(f, n=(0, 10)).

    EXAMPLES::

        sage: @interact  # sagebrush only (Sage's text mode also lists the widgets)
        ....: def f(n=slider(1, 5, 1, 2), grid=True):
        ....:     print(n, grid)
        2 True
    """
    if f is None:
        return lambda g: interact(g, layout=layout, _abbrev=_abbrev, **controls)
    make = _abbrev or _control
    names, defaults = _signature_defaults(f)
    ctrls = {}
    for name in names:
        if name in controls:
            ctrls[name] = make(name, controls[name], defaults.get(name))
        elif name in defaults:
            ctrls[name] = make(name, defaults[name], None)
    for name, d in list(defaults.items()) + list(controls.items()):
        if name not in ctrls:
            ctrls[name] = make(name, d, None)
    positional, required = _binding(f)
    for name in required:
        # (as Sage's, at setup: an argument with neither a default nor a control)
        if name not in ctrls:
            raise ValueError("cannot find widget or abbreviation for argument: %r" % (name,))
    _next[0] += 1
    iid = _next[0]
    it = _Interact(f, ctrls, positional)
    _interacts[iid] = it
    spec = {"id": iid, "name": getattr(f, "__name__", "f"), "controls": []}
    for name, c in ctrls.items():
        if isinstance(c, fixed):
            continue
        s = c.spec()
        s["name"] = name
        s["label"] = c.label if c.label is not None else name
        spec["controls"].append(s)
    # without a host that draws controls (CPython), run once with the
    # defaults, as Sage does on the command line
    host = getattr(builtins, "__pyjs_host__", None)
    if host is not None and host("interact", json.dumps(spec)):
        builtins.__pyjs_host__("target", iid)
        try:
            it.run({})
        finally:
            builtins.__pyjs_host__("target", None)
    else:
        it.run({})
    return f


def _update(iid, values_json):
    """Called by the host when a control changes."""
    it = _interacts.get(iid)
    if it is None:
        print("This interact is gone (the interpreter restarted): run its cell again.")
        return
    builtins.__pyjs_host__("target", iid)
    try:
        it.run(json.loads(values_json))
    finally:
        builtins.__pyjs_host__("target", None)
