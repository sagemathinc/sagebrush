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
import re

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
        return "%s(%s)" % (type(self).__name__, ", ".join("%s=%r" % kv for kv in sorted(self.spec().items()) if kv[0] not in ("kind", "hex")))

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


def _num(x):
    """x as the page's number: its float, or the largest float of its sign past a float's range (the page draws
    such a slider at its end; the function gets the exact value).

    EXAMPLES::

        sage: from _interact import _num  # sagebrush only
        sage: _num(3), _num(10^400), _num(-10^400)  # sagebrush only
        (3.0, 1.7976931348623157e+308, -1.7976931348623157e+308)
    """
    try:
        return float(x)
    except OverflowError:
        return 1.7976931348623157e308 if x > 0 else -1.7976931348623157e308


def _wide(n):
    """Whether the integer n is past 2^53, where a float, and so the page's number, no longer stands for it digit for
    digit (2^60 is a float, but JavaScript writes it 1152921504606847000).

    EXAMPLES::

        sage: from _interact import _wide  # sagebrush only
        sage: _wide(2^53), _wide(2^53 + 1), _wide(2^60), _wide(-2^60), _wide(10^400)  # sagebrush only
        (False, True, True, True, True)
    """
    return abs(int(n)) > 2**53


def _snap(x, lo, step, hi):
    """The number a page's range input shows for the number x: within [lo, hi], on the nearest step from lo (of two,
    the greater), as the HTML standard sanitizes a range input's value; computed exactly on the decimals the page
    writes for these floats (JavaScript's shortest, as repr's: 2^56 - 32 is 72057594037927900), then made a float.

    EXAMPLES::

        sage: from _interact import _snap  # sagebrush only
        sage: _snap(5.0, 0.0, 2.0, 10.0), _snap(float(2^53 + 3), 0.0, 8.0, float(2^54)), _snap(11.0, 0.0, 3.0, 10.0)  # sagebrush only
        (6.0, 9007199254741000.0, 9.0)
        sage: _snap(float(2^56 - 31), 0.0, 64.0, float(2^57)) == 2^56 - 64  # sagebrush only
        True
    """
    import math
    from fractions import Fraction
    if not (step > 0 and all(math.isfinite(t) for t in (x, lo, step, hi))):
        return x
    x, lo, step, hi = (Fraction(repr(float(t))) for t in (x, lo, step, hi))
    y = lo + math.floor((min(max(x, lo), hi) - lo) / step + Fraction(1, 2)) * step
    return float(y - step if y > hi and y - step >= lo else y)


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
                    "labels": getattr(self, "spec_labels", None) or [_label(v) for v in self.values]}
        return {"kind": "slider", "min": _num(self.vmin), "max": _num(self.vmax), "step": _num(self.step),
                "value": _num(self.default), "ints": self.ints}

    def convert(self, v):
        """The argument value for a value from the page.

        EXAMPLES::

            sage: __import__('_interact')._Slider(0, 10, 2).convert(4)  # sagebrush only
            4
        """
        if self.values is not None:
            return self.values[int(v)]
        if self.ints:
            return self._exact(0, v, self.default)
        return float(v)

    def _exact(self, i, v, default):
        """An integer slider's value (end i of a range) for the page's number v: its exact default while it was never
        moved and v is the page's drawing of it (its number, or that on the slider's steps: an unchanged slider,
        which the page's numbers can't hold past 2^53), else v rounded to an integer.

        EXAMPLES::

            sage: from _interact import _Slider  # sagebrush only
            sage: s = _Slider(0, 2^54, 8, 2^53 + 3)  # sagebrush only
            sage: s.convert(float(2^53 + 3)), s.convert(2^53 + 8), s.convert(2^53 + 16), s.convert(2^53 + 8)  # sagebrush only
            (9007199254740995, 9007199254740995, 9007199254741008, 9007199254741000)
        """
        moved = self.__dict__.setdefault("_moved", set())
        if i not in moved and isinstance(default, int) and not isinstance(default, bool):
            x = _num(default)
            if _num(v) in (x, _snap(x, _num(self.vmin), _num(self.step), _num(self.vmax))):
                return int(default)
        moved.add(i)
        return int(round(float(v)))

    def _initial(self):
        """The argument value before any change: an integer slider's exact default.

        EXAMPLES::

            sage: __import__('_interact')._Slider(0, 2^54, 1, 2^53 + 1)._initial()  # sagebrush only
            9007199254740993
        """
        if self.values is None and self.ints:
            return self._exact(0, _num(self.default), self.default)
        return super()._initial()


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
        return {"kind": "range", "min": _num(self.vmin), "max": _num(self.vmax), "step": _num(self.step),
                "value": [_num(v) for v in self.default], "ints": self.ints}

    def convert(self, v):
        """The argument value for a value from the page.

        EXAMPLES::

            sage: __import__('_interact')._RangeSlider(0, 10, 1, (2, 5)).convert([2, 6])  # sagebrush only
            (2, 6)
        """
        if self.ints:
            out = (self._exact(0, v[0], self.default[0]), self._exact(1, v[1], self.default[1]))
            if out[0] > out[1]:
                # (an end kept at its exact default past the other end, which the page drew at the same place (a step
                # of 4: 5 drawn at 4, the other end moved to 4): the page's numbers, both ends then moved)
                self._moved.update((0, 1))
                out = (int(round(float(v[0]))), int(round(float(v[1]))))
            return out
        return (float(v[0]), float(v[1]))

    def _initial(self):
        """The argument value before any change: an integer range's exact default.

        EXAMPLES::

            sage: __import__('_interact')._RangeSlider(0, 2^54, 1, (2^53 + 1, 2^53 + 3))._initial()  # sagebrush only
            (9007199254740993, 9007199254740995)
        """
        if self.ints:
            return self.convert([_num(d) for d in self.default])
        return super()._initial()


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
        # (a CSS color as given, a name as well as hex: the page draws any (web/color-picker.ts); else the default)
        c = to_color(default)
        css = isinstance(c, str) and (re.fullmatch(r"#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})|[a-zA-Z]+|(?:rgba?|hsla?)\([^()]*\)", c.strip()) is not None)
        super().__init__(c.strip() if css else "#1f77b4", label)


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
        # (its clicks so far: 0 when drawn, the widget's count when lib/ipywidgets redraws it, so none is lost)
        return {"kind": "button", "value": self.default if isinstance(self.default, int) else 0, "text": self.text}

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
    import numbers
    from decimal import Decimal
    c = _ipy_abbreviate(default)
    # (as ipywidgets: a parameter's own default sets the slider's value only when it is a number, held within
    # the slider's range; any other default, a tuple or a string, leaves the slider at its own starting value)
    number = isinstance(initial, (int, float)) and not isinstance(initial, bool)
    # (another kind of real number, a Decimal or a Fraction: made the slider's type first, as ipywidgets' CInt and
    # CFloat, int() truncating; one int() can't take, NaN or an infinity, leaves an int slider at its start)
    other = not number and not isinstance(initial, bool) and isinstance(initial, (numbers.Real, Decimal))
    if other and isinstance(c, _Slider) and c.values is None:
        if c.ints:
            try:
                initial = int(initial)
            except (ValueError, OverflowError):
                return c
        else:
            if float(initial) != float(initial):
                raise NotImplementedError("interact: a float slider's NaN default %r is not supported in Sagebrush" % (initial,))
            initial = float(initial)
        number = True
    if number and isinstance(c, _Slider) and c.values is None:
        c.default = min(max(initial, c.vmin), c.vmax)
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
        if step is not None and ints and step > 0:
            mid = a + (mid - a) // step * step  # (as ipywidgets: (0, 10, 2) starts at 4, on a step)
        if step is not None and not ints:
            mid = a + round((mid - a) / step) * step
        return _Slider(a, b, step, mid)
    if isinstance(default, range):
        vals = list(default)
        return _Slider(vals, default=vals[len(vals) // 2] if vals else None)
    if isinstance(default, list):
        return _Selector(default, buttons=None)  # buttons when there are few options
    return _InputBox(default)


# Sage's controls: their rules are lib/_sage_interact.py's, a module loaded at
# their first use (so the start doesn't carry it); these classes are their
# names, signatures and types
def _si():
    import _sage_interact
    return _sage_interact


class slider(_Slider):
    """slider(vmin, vmax=None, step_size=None, default=None, label=None) or
    slider(list_of_values), as Sage's (lib/_sage_interact.py).

    EXAMPLES::

        sage: slider(0, 10, 1, 5), slider(2^53 + 1, 2^53 + 2)._initial()  # sagebrush only
        (slider(ints=True, max=10.0, min=0.0, step=1.0, value=5.0), 9007199254740993)
    """

    def __init__(self, vmin, vmax=None, step_size=None, default=None, label=None, display_value=True):
        _si()._slider.__init__(self, vmin, vmax, step_size, default, label, display_value)

    def _initial(self):
        return _si()._slider._initial(self)

    def convert(self, v):
        return _si()._slider.convert(self, v)


class range_slider(_RangeSlider):
    """range_slider(vmin, vmax, step_size=None, default=None, label=None), as
    Sage's (lib/_sage_interact.py).

    EXAMPLES::

        sage: range_slider(0, 4)._initial()  # sagebrush only
        (1, 3)
    """

    def __init__(self, vmin, vmax, step_size=None, default=None, label=None):
        _si()._range_slider.__init__(self, vmin, vmax, step_size, default, label)

    def _initial(self):
        return _si()._range_slider._initial(self)

    def convert(self, v):
        return _si()._range_slider.convert(self, v)


class selector(_Selector):
    """selector(values, label=None, default=None, buttons=False), as Sage's
    (lib/_sage_interact.py): the argument is the value itself.

    EXAMPLES::

        sage: selector([(7, 'A')])._initial()  # sagebrush only
        7
    """

    def __init__(self, values, label=None, default=None, buttons=False, nrows=None, ncols=None, width=None, _label_first=False):
        _si()._selector.__init__(self, values, label, default, buttons, nrows, ncols, width, _label_first)

    def _initial(self):
        return _si()._selector._initial(self)

    def convert(self, v):
        return _si()._selector.convert(self, v)


class input_box(_InputBox):
    """input_box(default=None, label=None, type=None), as Sage's
    (lib/_sage_interact.py): the text evaluated as Sage evaluates it.

    EXAMPLES::

        sage: input_box(3).convert('2^3')  # sagebrush only
        8
    """

    def convert(self, v):
        return _si()._input_box.convert(self, v)


class color_selector(_ColorSelector):
    """color_selector(default=(0, 0, 1), label=None), as Sage's
    (lib/_sage_interact.py): the argument is a Color.

    EXAMPLES::

        sage: color_selector('red')._initial()  # sagebrush only
        RGB color (1.0, 0.0, 0.0)
    """

    def __init__(self, default=(0, 0, 1), label=None, widget=None, hide_box=False):
        _si()._color_selector.__init__(self, default, label, widget, hide_box)

    def convert(self, v):
        return _si()._color_selector.convert(self, v)

    def spec(self):
        # (Sage's Color takes hex and names, not rgb() or hsl(): the page sends what is typed as #rrggbb)
        return {**super().spec(), "hex": True}


class text_control(_TextControl):
    """Static text among the controls, as Sage's: its argument is the text.

    EXAMPLES::

        sage: text_control('Choose n'), text_control('hello')._initial()  # sagebrush only
        (text_control(value='Choose n'), 'hello')
    """
    _passed = True


def _sage_control(name, default, initial=None):
    # (Sage's controls: a module of their own, loaded at the first Sage
    # interact, so the start doesn't carry them)
    import _sage_interact
    return _sage_interact._control(name, default, initial)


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


def _show_call(f, args, kwargs, own=False):
    # f called: what it returns and the figures it leaves open shown, or its error, as ipywidgets' interact. (own: called
    # amid a cell's code: only the figures f opened, and the cell's stay open, the current one current)
    import sys
    pyplot = sys.modules.get("matplotlib.pyplot") if own else None
    if not hasattr(pyplot, "_flush_figures"):
        pyplot = None
    keep = list(pyplot._figs) if pyplot is not None else ()
    if keep:
        aside, pyplot._aside[0] = pyplot._aside[0], True
    try:
        result = f(*args, **kwargs)
        if result is not None:
            from _graphics import host_display
            if not host_display(result):
                print(result)
        plt = sys.modules.get("matplotlib.pyplot")
        if plt is not None and hasattr(plt, "_flush_figures"):
            plt._flush_figures(keep)
    except Exception as err:
        import traceback
        traceback.print_exception(err)
    finally:
        if keep:
            if not aside and keep[-1] in pyplot._figs:
                pyplot._activate(keep[-1])
            pyplot._aside[0] = aside and bool(pyplot._figs)


class _Interact:
    drawn = False  # (the host draws its controls, and so has an area for its output)

    def __init__(self, f, controls, positional=()):
        self.f, self.controls, self.positional = f, controls, list(positional)

    def run(self, values, partial=False):
        """Run the function with the given control values.

        EXAMPLES::

            sage: from _interact import _interacts  # sagebrush only
        """
        # The fallback sends just the edit. A widget owns its live value, so leave
        # omitted widgets out of the update. Abbreviations have no widget of
        # their own: keep their last input here for the function's other arguments.
        widgets = getattr(self.f, "__sb_widgets__", ()) if partial else ()
        if partial:
            previous = getattr(self, "_inputs", {})
            values = {**previous, **values}
        # (a text control is an argument when it is Sage's text_control;
        # before any change, each control's own default)
        try:
            kwargs = {name: c.convert(values[name]) if name in values else c._initial()
                      for name, c in self.controls.items() if name in values or name not in widgets
                      if c.kind != "text" or isinstance(c, fixed) or getattr(c, "_passed", False)}
            if partial:
                self._inputs = {n: values[n] for n in kwargs if n in values and n not in widgets}
        except Exception as err:
            # (a control's value that can't be made, as an empty input box:
            # its error shown, and the function not run, as in Sage)
            import traceback
            traceback.print_exception(err)
            return
        args = [kwargs.pop(name) for name in self.positional if name in kwargs]
        _show_call(self.f, args, kwargs)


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
    make = _abbrev or _sage_control
    # (the function whose parameters these are, when f wraps it: lib/ipywidgets' interact of a widget sets
    # __sb_params__ on its wrapper; an attribute, not a parameter, so every name stays a control's)
    sig = getattr(f, "__sb_params__", None) or f
    names, defaults = _signature_defaults(sig)
    positional, required = _binding(sig)
    if _abbrev is not None and positional:
        # (as ipywidgets: a positional-only parameter gets no control and is not passed, so the function runs with
        # its own default; a control given for one is passed by keyword only to a function taking **kwargs)
        import inspect
        try:
            varkw = any(p.kind == inspect.Parameter.VAR_KEYWORD for p in inspect.signature(sig).parameters.values())
        except (TypeError, ValueError):
            varkw = False
        names = [n for n in names if n not in positional]
        defaults = {n: d for n, d in defaults.items() if n not in positional}
        if not varkw:
            controls = {n: d for n, d in controls.items() if n not in positional}
        required = [n for n in required if n not in positional]
        positional = []
    ctrls = {}
    for name in names:
        if name in controls:
            ctrls[name] = make(name, controls[name], defaults.get(name))
        elif name in defaults:
            ctrls[name] = make(name, defaults[name], None)
    # (a control given to interact first, with the parameter's own default as
    # its start, a keyword-only one too; then the remaining defaults)
    for name, d in controls.items():
        if name not in ctrls:
            ctrls[name] = make(name, d, defaults.get(name))
    for name, d in defaults.items():
        if name not in ctrls:
            ctrls[name] = make(name, d, None)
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
        # (the boxes it is in (ipywidgets' HBox, VBox, GridBox): how the page lays it out with the others)
        if getattr(c, "box", None):
            s["box"] = c.box
        # (an integer slider's default past 2^53: its exact digits too, as the function gets it, for the Jupyter
        # kernel's note; the page's numbers stay floats. Only this module's sliders are asked their value here: another
        # Control's conversion runs once, when the function runs)
        if s.get("ints") and isinstance(c, _Slider):
            v = c._initial()
            vs = v if isinstance(v, tuple) else (v,)
            if all(isinstance(x, int) for x in vs) and any(_wide(x) for x in vs):
                s["exact"] = [str(int(x)) for x in vs] if isinstance(v, tuple) else str(int(v))
        spec["controls"].append(s)
    # without a host that draws controls (CPython), run once with the
    # defaults, as Sage does on the command line
    host = getattr(builtins, "__pyjs_host__", None)
    if host is not None and host("interact", json.dumps(spec)):
        it.drawn = True
        builtins.__pyjs_host__("target", iid)
        try:
            it.run({})
        finally:
            builtins.__pyjs_host__("target", None)
    else:
        it.run({})
    return f


def _update(iid, values_json, partial=False):
    """Called by the host when a control changes."""
    it = _interacts.get(iid)
    if it is None:
        print("This interact is gone (the interpreter restarted): run its cell again.")
        return
    builtins.__pyjs_host__("target", iid)
    try:
        values = json.loads(values_json)
        # (which options each selection was drawn with: ipywidgets drops a choice made among options since replaced)
        it.revs = values.pop("$rev", None) or {}
        it.run(values, partial)
    finally:
        builtins.__pyjs_host__("target", None)
