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
import math
import re

_interacts = {}
_next = [0]


# rewritten from public sources: Sage manual, sage.repl.ipython_kernel.widgets
# and widgets_sagenb, and Sage 10.10 printed answers.
class Control:
    kind = "input"

    def __init__(self, default, label=None):
        self.default, self.label = default, label

    def __repr__(self):
        return "%s(%r)" % (type(self).__name__, self.value)

    @property
    def value(self):
        return self.default

    def spec(self):
        return {"kind": self.kind, "value": self.default}

    def convert(self, v):
        return v

    def _initial(self):
        return self.convert(self.default)

    def get_interact_value(self):
        return self._initial()


def _num(x):
    if isinstance(x, int):
        return int(x)
    v = float(x)
    if not math.isfinite(v):
        raise ValueError("a control needs finite numbers")
    return v


def _wide(n):
    return abs(n) >= 2**53


def _whole(v):
    """The integer nearest to a page number."""
    return int(math.floor(float(v) + 0.5)) if abs(v) < 2**52 else int(float(v))


def _digits(n):
    """The integer a page writes for n's double: its shortest digits, then zeros."""
    m, _, e = repr(float(n)).partition("e")
    if not e:
        return int(float(m))
    a, _, b = m.partition(".")
    return int(a + b) * 10**(int(e) - len(b))


def _snap(x, lo, step, hi):
    x = min(hi, max(lo, x))
    q = (x - lo) / step if isinstance(x - lo, float) or isinstance(step, float) else None
    # (0.1, 0.5, 0.2) starts at 0.1 + 0.2: a quotient of floats a few last
    # places below a whole number is that number.
    k = round(q) if q is not None and math.isfinite(q) and abs(q - round(q)) <= 1e-12 * max(1, abs(q)) else int((x - lo) // step)
    return lo + k * step


def _room(count, size=128):
    import _capacity
    limit = _capacity.heap_figure() // 4
    if count * size > limit:
        from _memguard import memory_guard
        raise memory_guard("The options of a control", count * size, limit, "one control")


def _items(values):
    # Budget for references, positions, captions and the JSON description.
    if hasattr(values, "__len__"):
        _room(len(values))
        return list(values)
    out = []
    for value in values:
        if not len(out) or len(out) & (len(out) - 1) == 0:
            _room(max(1, 2 * len(out)))
        out.append(value)
    return out


def _match(values, target):
    for i, v in enumerate(values):
        if v is target:
            return i
    for i, v in enumerate(values):
        try:
            if v == target:
                return i
        except (TypeError, ValueError, ArithmeticError):
            continue
    return None


def _nearest_index(values, default):
    if default is None:
        return 0
    i = _match(values, default)
    if i is not None:
        return i
    try:
        return min(range(len(values)), key=lambda j: abs(values[j] - default))
    except (TypeError, ValueError, ArithmeticError):
        return 0


def _index(v, values):
    i = int(v)
    if v != i or not 0 <= i < len(values):
        raise ValueError("option index outside this control")
    return i


def _pair(v):
    if not isinstance(v, (list, tuple)) or len(v) != 2:
        raise TypeError("a range needs a pair of values")
    if v[0] > v[1]:
        raise ValueError("the lower handle must come first")
    return v


def _quarter(a, b, ints):
    if not ints:
        return 0.75 * a + 0.25 * b
    total = 3 * a + b
    return total // 4 if total >= 0 else -((-total) // 4)


class _Slider(Control):
    kind = "slider"
    spec_labels = None
    values = None
    field = None

    def __init__(self, vmin, vmax=None, step_size=None, default=None, label=None, display_value=True):
        self.display_value = bool(display_value)
        if vmax is None and hasattr(vmin, "__iter__"):
            if self.kind == "range":
                raise TypeError("a range needs numeric bounds")
            if step_size is not None:
                raise TypeError("a list slider has no numeric step")
            self._choices(_items(vmin), default, label)
            return
        self._moved = set()
        a, b = _num(vmin), _num(100 if vmax is None else vmax)
        self.ints = all(isinstance(x, int) for x in (a, b, step_size) if x is not None)
        step = (1 if self.ints else 0.1) if step_size is None else _num(step_size)
        if a > b or step <= 0:
            raise ValueError("slider bounds must be ordered and the step positive")
        self.vmin, self.vmax, self.step = a, b, step
        if self.kind == "range":
            if default is None:
                # (on a range a few last places wide the rounded quartiles can cross)
                default = tuple(sorted((_quarter(a, b, self.ints), _quarter(b, a, self.ints))))
            start = tuple(self._coordinate(x) for x in _pair(default))
        else:
            start = self._coordinate(0 if default is None else default)
        # Past 2^53 two integers can share a page coordinate. A slider of up
        # to a thousand such values sends their places instead. On a longer
        # one the handle can't be set to single integers anyway: it sends a
        # double, and the start stays exact.
        if self.ints and any(_wide(x) for x in (a, b, step)) and (b - a) // step < 1000:
            self._indexed(a, b, step, start, label)
        else:
            super().__init__(start, label)

    def _choices(self, values, default, label):
        if not values:
            raise ValueError("a slider needs at least one choice")
        self.values = values
        self.ints = True
        self.vmin, self.vmax, self.step = 0, len(values) - 1, 1
        super().__init__(_nearest_index(values, default), label)

    def _indexed(self, a, b, step, start, label):
        # No page coordinate may alias another integer. Off-grid starting
        # positions (including quartiles) also need a round-trip position.
        count = (b - a) // step + 1
        _room(count + 2, 128 + max(abs(a), abs(b)).bit_length())
        values = list(range(a, b + 1, step))
        starts = start if self.kind == "range" else (start,)
        for x in starts:
            if (x - a) % step and x not in values:
                values.append(x)
        values.sort()
        self._choices(values, None, label)
        indices = tuple(values.index(x) for x in starts)
        self.default = indices if self.kind == "range" else indices[0]

    def _coordinate(self, x):
        if self.ints:
            x = int(x)
        else:
            try:
                x = _num(float(x))
            except OverflowError:
                x = self.vmax if x > 0 else self.vmin
        return min(self.vmax, max(self.vmin, x))

    def spec(self):
        s = {"kind": self.kind, "min": self.vmin, "max": self.vmax, "step": self.step, "value": self.default,
             "ints": self.ints}
        if self.values is None:
            try:
                # (the page's numbers are doubles)
                s.update({k: tuple(map(float, s[k])) if isinstance(s[k], tuple) else float(s[k])
                          for k in ("min", "max", "step", "value")})
            except OverflowError:
                pass
        if not self.display_value:
            s["readout"] = False
        if self.values is not None:
            s["labels"] = self.spec_labels if self.spec_labels is not None else list(map(_label, self.values))
        return s

    def _exact(self, v):
        if self.values is not None:
            return self.values[_index(v, self.values)]
        # The page keeps its handles between the bounds, so nothing is held there again.
        x = _whole(v) if self.ints else float(v)
        return self.field(x) if self.field is not None else x

    def _starts(self):
        return self.default if isinstance(self.default, tuple) else (self.default,)

    def _drawn(self, d):
        """What the page sends for the start d of a handle nobody has moved: d's double, or that on the
        slider's steps, as a browser places it (half a step goes up)."""
        t, lo, step = _digits(d), int(self.vmin), int(self.step)
        k = (2 * (t - lo) + step) // (2 * step)
        if lo + k * step > self.vmax:
            k -= 1
        return float(d), float(lo + k * step)

    def _page(self, xs):
        """The values of the handles. An integer past 2^53 isn't a page number: its handle gives the exact
        start until it has been moved, and the page's number from then on."""
        out = [self._exact(x) for x in xs]
        if self.values is None and self.ints:
            for i, d in enumerate(self._starts()):
                if isinstance(d, int) and _wide(d) and i not in self._moved:
                    if float(xs[i]) in self._drawn(d):
                        out[i] = self.field(d) if self.field is not None else d
                    else:
                        self._moved.add(i)
            if len(out) == 2 and out[0] > out[1]:
                self._moved.update((0, 1))
                out = [self._exact(x) for x in xs]
        return tuple(out)

    def convert(self, v):
        return self._page((v,))[0]

    def _initial(self):
        if self.values is not None:
            return self.convert(self.default)
        out = tuple(self.field(x) if self.field is not None else x for x in self._starts())
        return out if self.kind == "range" else out[0]

    @property
    def value(self):
        return self._initial() if self.values is not None else self.default


class _RangeSlider(_Slider):
    kind = "range"

    def convert(self, v):
        return self._page(_pair(v))


class _Selector(Control):
    kind = "selector"
    spec_labels = None

    def __init__(self, values, label=None, default=None, buttons=False):
        self.values = _items(values)
        self.buttons = bool(buttons)
        index = 0 if self.values else None
        if default is not None:
            index = _match(self.values, default)
            if index is None:
                raise ValueError("the initial selection is absent from the options")
        super().__init__(index, label)

    @property
    def value(self):
        return self._initial()

    def spec(self):
        s = super().spec()
        labels = self.spec_labels
        s.update(options=labels if labels is not None else list(map(_label, self.values)), buttons=self.buttons)
        return s

    def convert(self, v):
        return None if v is None else self.values[_index(v, self.values)]


class checkbox(Control):
    kind = "checkbox"

    def __init__(self, default=True, label=None):
        super().__init__(bool(default), label)

    def convert(self, v):
        return bool(v)


def _dimension(x):
    if not isinstance(x, int) or x <= 0:
        raise ValueError("control dimensions must be positive integers")
    return int(x)


class _InputBox(Control):
    kind = "input"

    def __init__(self, default=None, label=None, type=None, width=80, height=1):
        if type is not None and not callable(type):
            raise TypeError("the input transformation must be callable")
        self.type = type
        self.width, self.height = _dimension(width), _dimension(height)
        super().__init__("" if default is None else str(default), label)

    def spec(self):
        s = super().spec()
        s["width"] = self.width
        if self.height > 1:
            s["rows"] = self.height
        return s

    def convert(self, v):
        return str(v) if self.type is None else self.type(v)


class _ColorSelector(Control):
    kind = "color"

    def __init__(self, default="blue", label=None):
        super().__init__(str(default), label)


class _TextControl(Control):
    kind = "text"

    def __init__(self, value=""):
        if not isinstance(value, str):
            raise TypeError("a text control needs a string")
        super().__init__(value, "")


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
        if step is None and not ints and a < b:
            step = (b - a) / 100
        if step is not None and ints and step > 0:
            mid = a + (mid - a) // step * step  # (as ipywidgets: (0, 10, 2) starts at 4, on a step)
        if len(default) == 3 and not ints:
            mid = a + round((mid - a) / step) * step
        return _Slider(a, b, step, mid)
    if isinstance(default, range):
        vals = list(default)
        return _Slider(vals, default=vals[len(vals) // 2] if vals else None)
    if isinstance(default, list):
        return _Selector(default, buttons=None)  # buttons when there are few options
    return _InputBox(default)


def _si():
    import _sage_interact
    return _sage_interact


def _options(values, label_first):
    if isinstance(values, dict):
        return _items(values.values()), list(map(str, values))
    items = _items(values)
    if not items:
        return items, None
    value_first = not label_first and isinstance(items[0], tuple) and len(items[0]) == 2
    if all(isinstance(v, (tuple, list)) and len(v) == 2 for v in items):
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
    if isinstance(vmin, (list, tuple, range, dict)) or hasattr(vmin, "__next__"):
        if c.kind == "range":
            raise NotImplementedError("a range control requires numeric bounds")
        if vmax is not None or step_size is not None:
            raise TypeError("supply either options or numeric bounds and a step")
        # (a dict's keys are the choices here: Sage 10.10 passes 'A' for {'A': 7})
        values, c.spec_labels = (_items(vmin), None) if isinstance(vmin, dict) else _options(vmin, True)
        c._choices(values, default, label)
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
            index = int((sa.QQ(default) - a) // step)
        _room(last + 1)
        c._choices(sa.srange(a, b, step, include_endpoint=True), None, label)
        c.default = index
        return
    if c.field is not None:
        vmin = float(vmin)
        vmax = float(100 if vmax is None else vmax)
        step_size = None if step_size is None else float(step_size)
    _Slider.__init__(c, vmin, vmax, step_size, default, label, display_value)


class slider(_Slider):
    def __init__(self, vmin, vmax=None, step_size=None, default=None, label=None, display_value=True):
        _sage_slider(self, vmin, vmax, step_size, default, label, display_value)


class range_slider(_RangeSlider):
    def __init__(self, vmin, vmax=None, step_size=None, default=None, label=None, display_value=True):
        _sage_slider(self, vmin, vmax, step_size, default, label, display_value)


class selector(_Selector):
    def __init__(self, values, label=None, default=None, nrows=None, ncols=None, width=None, buttons=False):
        self.layout = {k: _dimension(v) for k, v in (("nrows", nrows), ("ncols", ncols), ("width", width))
                       if v is not None}
        values, self.spec_labels = _options(values, False)
        super().__init__(values, label, default, buttons or nrows is not None or ncols is not None)

    def spec(self):
        return dict(super().spec(), **self.layout)


class input_box(_InputBox):
    def convert(self, v):
        import __main__
        from sage_all import sage_eval
        if self.type is str:
            return str(v)
        value = sage_eval(str(v).strip(), locals=vars(__main__))
        return value if self.type is None else self.type(value)


class color_selector(_ColorSelector):
    def __init__(self, default=(0, 0, 1), label=None, widget=None, hide_box=False):
        self.hide_box = bool(hide_box)
        super().__init__(_si().Color(default).html_color(), label)

    def convert(self, v):
        return _si().Color(v)

    def spec(self):
        return dict(super().spec(), hex=True, hide_box=self.hide_box)


class text_control(_TextControl):
    _passed = True


def _rational_control(a, b, step, initial):
    import sage_all as sa
    if step is None:
        step = sa.QQ(1) / 10
    c = slider(a, b, step, initial)
    if c.values[c.default] != initial:
        c.values.append(sa.QQ(initial))
        c.values.sort()
        c.default = c.values.index(initial)
    return c


def _tuple_control(bounds, initial):
    import sage_all as sa
    if len(bounds) not in (2, 3):
        raise ValueError("use two slider bounds and an optional step")
    a, b = bounds[:2]
    step = bounds[2] if len(bounds) == 3 else None
    if isinstance(initial, tuple):
        initial = None  # (def f(x=(0, 10)) with x=(0, 10) given too: the control is no start)
    field = _field(bounds)
    if field is sa.QQ:
        if initial is None:
            initial = (a + b) // 2 if isinstance(a, int) and isinstance(b, int) else (a + b) / 2
            if step is not None and step > 0:
                initial = _snap(initial, a, step, b)
        return _rational_control(a, b, step, initial)
    if field is not None:
        a, b = float(a), float(b)
        step = None if step is None else float(step)
    if initial is None:
        if all(isinstance(v, int) for v in bounds[:2]):
            initial = (bounds[0] + bounds[1]) // 2
        else:
            initial = a / 2 + b / 2
        if step is not None:
            if step <= 0:
                raise ValueError("a tuple slider needs a positive step")
            initial = _snap(initial, a, step, b)
    return _Slider(a, b, step, initial)


def _sage_control(name, default, initial=None):
    import sage_all as sa
    if isinstance(default, (Control, fixed)):
        return default
    if name == "auto_update" and default is False:
        return fixed(False)
    if isinstance(default, bool):
        return checkbox(default)
    if isinstance(default, str):
        return input_box(default, type=str)
    if isinstance(default, tuple) and isinstance(default, _si().Color):
        return color_selector(default)
    if isinstance(default, tuple):
        if len(default) == 2:
            first, second = default
            if isinstance(first, str):
                c = _sage_control(name, second, initial)
                if not isinstance(c, (fixed, text_control)):
                    if isinstance(second, Control):
                        from copy import copy
                        c = copy(c)
                    c.label = first
                return c
            if isinstance(second, (tuple, list, range, dict)) or hasattr(second, "__next__"):
                return _sage_control(name, second, first)
        return _tuple_control(default, initial)
    if isinstance(default, (list, range, dict)):
        values, labels = _options(default, True)
        c = _Selector(values, default=initial)
        c.spec_labels = labels
        return c
    if hasattr(default, "__next__"):
        return slider(default, default=initial)
    if isinstance(default, (int, sa.Rational)) or sa._real_kind(default) is not None:
        v = default
        a, b = (min(-v, 3 * v), max(-v, 3 * v)) if v else (0, 1)
        if isinstance(v, sa.Rational):
            return _rational_control(a, b, None, v)
        if not isinstance(v, int):
            a, b = float(a), float(b)
        return _Slider(a, b, default=v)
    if hasattr(default, "nrows") and hasattr(default, "ncols"):
        return input_box("matrix(%r)" % [list(row) for row in default.rows()])
    return input_box(str(default))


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
    keep, current = (list(pyplot._figs), pyplot._cur[0]) if pyplot is not None else ((), None)
    if pyplot is not None:
        pyplot._cur[0] = None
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
        if current is not None and current in pyplot._figs:
            pyplot._cur[0] = current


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
