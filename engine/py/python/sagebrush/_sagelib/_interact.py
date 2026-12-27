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
import sys

_interacts = {}
_next = [0]


# rewritten from public sources: Sage manual, sage.repl.ipython_kernel.widgets
# and widgets_sagenb, and Sage 10.10 printed answers.
class Control:
    """A control: a start value and how the page's value becomes the function's.

    EXAMPLES::

        sage: __import__('_interact').checkbox(False)  # sagebrush only
        checkbox(False)
    """
    kind = "input"

    def __init__(self, default, label=None):
        self.default, self.label = default, label

    def __repr__(self):
        return "%s(%r)" % (type(self).__name__, self.value)

    @property
    def value(self):
        """The value the control starts with, as Sage's ipywidgets controls give it.

        EXAMPLES::

            sage: __import__('_interact').checkbox(False).value  # sagebrush only
            False
            sage: __import__('_interact').input_box('2+2').value  # sagebrush only
            '2+2'
        """
        return self.default

    def spec(self):
        """The control's description for the page.

        EXAMPLES::

            sage: __import__('_interact').checkbox().spec()  # sagebrush only
            {'kind': 'checkbox', 'value': True}
        """
        return {"kind": self.kind, "value": self.default}

    def convert(self, v):
        """The function's argument for the page's value v.

        EXAMPLES::

            sage: __import__('_interact').text_control('Hi').convert('Hi')  # sagebrush only
            'Hi'
        """
        return v

    def _initial(self):
        return self.convert(self.default)

    def get_interact_value(self):
        """The function's argument before anybody has touched the control.

        EXAMPLES::

            sage: __import__('_interact').input_box('2+2').get_interact_value()  # sagebrush only
            4
            sage: __import__('_interact').color_selector('red').get_interact_value()  # sagebrush only
            RGB color (1.0, 0.0, 0.0)
        """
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
    delta = x - lo
    k = delta // step if isinstance(delta, int) and isinstance(step, int) else int(delta / step)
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
        try:
            if v is target or v == target:
                return i
        except (TypeError, ValueError, ArithmeticError):
            continue
    return None


def _check_choice(c):
    if c.default is not None:
        v = c.values[c.default]
        if not (v == v):
            raise ValueError("the initial choice must compare equal to itself")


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
            start = self._range_start(default)
        else:
            start = self._coordinate(0 if default is None else default)
        # Small wide grids and bounds beyond binary64 need exact labels.
        # Longer grids with finite bounds keep the exact start in Python; the
        # handle of one with bounds beyond binary64 moves on some of its places.
        if self.ints and any(_wide(x) for x in (a, b, step)) and (
                (b - a) // step < 1000 or any(abs(x) > sys.float_info.max for x in (a, b, step))):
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
        self._indexed_bounds = a, b, step
        last = (b - a) // step
        places = range(0, last + 1, 1 if last <= 100000 else last // 1000)
        _room(len(places) + 3, 128 + max(abs(a), abs(b)).bit_length())
        starts = start if self.kind == "range" else (start,)
        values = sorted({a + k * step for k in places} | {a + last * step} | set(starts))
        self._choices(values, None, label)
        indices = tuple(values.index(x) for x in starts)
        self.default = indices if self.kind == "range" else indices[0]

    def _range_start(self, default):
        if not isinstance(default, str):
            default = tuple(default)
        if len(default) != 2:
            raise TypeError("a range needs a pair of values")
        left, right = default
        pair = tuple(map(int if self.ints else float, (left, right)))
        return tuple(self._coordinate(x) for x in _pair(pair))

    def _coordinate(self, x):
        if self.ints:
            x = int(x)
        else:
            try:
                x = float(x)
                if math.isnan(x):
                    raise ValueError("a slider handle needs a number")
            except OverflowError:
                x = self.vmax if x > 0 else self.vmin
        return min(self.vmax, max(self.vmin, x))

    def spec(self):
        """The slider's description for the page, whose numbers are doubles.

        EXAMPLES::

            sage: __import__('_interact').slider(1, 5, 1, 2).spec()  # sagebrush only
            {'ints': True, 'kind': 'slider', 'max': 5.0, 'min': 1.0, 'step': 1.0, 'value': 2.0}
            sage: __import__('_interact').slider([1/2, 3/4]).spec()['labels']  # sagebrush only
            ['1/2', '3/4']
        """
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
        t, lo, step = map(_digits, (d, self.vmin, self.step))
        k = (2 * (t - lo) + step) // (2 * step)
        if lo + k * step > _digits(self.vmax):
            k -= 1
        return float(d), float(lo + k * step)

    def _page(self, xs):
        """The values of the handles. An integer past 2^53 isn't a page number: its handle gives the exact
        start until it has been moved, and the page's number from then on."""
        out = [self._exact(x) for x in xs]
        if self.values is None and self.ints:
            for i, d in enumerate(self._starts()):
                if i not in self._moved and (_wide(d) or (len(xs) == 2 and (d - self.vmin) % self.step)):
                    if float(xs[i]) in self._drawn(d):
                        out[i] = self.field(d) if self.field is not None else d
                    else:
                        self._moved.add(i)
            if len(out) == 2 and out[0] > out[1]:
                self._moved.update((0, 1))
                out = [self._exact(x) for x in xs]
        return tuple(out)

    def convert(self, v):
        """The slider's value at the page's number, or at the page's index for a slider over a list.

        EXAMPLES::

            sage: __import__('_interact').slider(1, 5).convert(3)  # sagebrush only
            3
            sage: __import__('_interact').slider([1/2, 3/4]).convert(1)  # sagebrush only
            3/4
        """
        return self._page((v,))[0]

    def _initial(self):
        if self.values is not None:
            return self.convert(self.default)
        out = tuple(self.field(x) if self.field is not None else x for x in self._starts())
        return out if self.kind == "range" else out[0]

    @property
    def value(self):
        """The value the slider starts with.

        EXAMPLES::

            sage: __import__('_interact').slider(1, 9, 2, 5).value  # sagebrush only
            5
        """
        return self._initial() if self.values is not None else self.default


class _RangeSlider(_Slider):
    kind = "range"

    def convert(self, v):
        """The two values at the page's pair of numbers.

        EXAMPLES::

            sage: __import__('_interact').range_slider(1, 9).convert([2, 7])  # sagebrush only
            (2, 7)
        """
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
        """The choice the selector starts with.

        EXAMPLES::

            sage: __import__('_interact').selector(['a', 'b'], default='b').value  # sagebrush only
            'b'
        """
        return self._initial()

    def spec(self):
        """The selector's choices and which of them is chosen, by its index.

        EXAMPLES::

            sage: __import__('_interact').selector([1/2, 3/4]).spec()['options']  # sagebrush only
            ['1/2', '3/4']
        """
        s = super().spec()
        labels = self.spec_labels
        s.update(options=labels if labels is not None else list(map(_label, self.values)), buttons=self.buttons)
        return s

    def convert(self, v):
        """The choice with index v.

        EXAMPLES::

            sage: __import__('_interact').selector([1/2, 3/4]).convert(1)  # sagebrush only
            3/4
        """
        return None if v is None else self.values[_index(v, self.values)]


class checkbox(Control):
    """A checkbox; its value is True or False.

    EXAMPLES::

        sage: __import__('_interact').checkbox(False, 'Grid')  # sagebrush only
        checkbox(False)
    """
    kind = "checkbox"

    def __init__(self, default=True, label=None):
        super().__init__(bool(default), label)

    def convert(self, v):
        """The box's state as True or False.

        EXAMPLES::

            sage: __import__('_interact').checkbox().convert(0)  # sagebrush only
            False
        """
        return bool(v)


def _dimension(x):
    return int(x) if isinstance(x, int) and 0 < x < 2**53 else None


class _InputBox(Control):
    kind = "input"

    def __init__(self, default=None, label=None, type=None, width=80, height=1):
        if type is not None and not callable(type):
            raise TypeError("the input transformation must be callable")
        self.type = type
        self.width, self.height = _dimension(width), _dimension(height)
        super().__init__("" if default is None else str(default), label)

    def spec(self):
        """The box's description for the page, with its width and its rows.

        EXAMPLES::

            sage: __import__('_interact').input_box('x', width=20, height=3).spec()  # sagebrush only
            {'kind': 'input', 'rows': 3, 'value': 'x', 'width': 20}
        """
        s = super().spec()
        if self.width is not None:
            s["width"] = self.width
        if self.height is not None and self.height > 1:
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


def _start(initial, fallback, ints):
    if initial is not None:
        try:
            start = int(initial) if ints else float(initial)
            if start != start:
                raise NotImplementedError("interact: a float slider's NaN default %r is not supported in Sagebrush" % (initial,))
            return start
        except OverflowError:
            if not ints:
                return initial  # the slider clamps it against its bounds
        except (TypeError, ValueError, ArithmeticError):
            pass
    return fallback


def _ipy_control(name, default, initial=None):
    c = _ipy_abbreviate(default, initial)
    if initial is not None and isinstance(c, _Selector):
        _select_start(c, initial)
    return c


def _ipy_abbreviate(default, initial=None):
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
        return _Slider(a, b, step, _start(initial, mid, ints))
    if isinstance(default, range):
        vals = list(default)
        return _Slider(vals, default=vals[len(vals) // 2] if vals else None)
    if isinstance(default, list):
        return _Selector(default, buttons=None)  # buttons when there are few options
    return _InputBox(default)


def _si():
    import _sage_interact
    return _sage_interact


def _iterable(value):
    # Number field elements and vectors can expose their coordinates here.
    # As in Sage, they are single mathematical objects in abbreviations.
    if not hasattr(value, "__iter__"):
        return False
    from _sage_matrix import Vector
    nf = sys.modules.get("_sage_nf")
    return not isinstance(value, Vector) and not (nf is not None and isinstance(value, nf.NumberFieldElement))


def _options(values, label_first, slider_default=None):
    if isinstance(values, dict):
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
    """A slider from vmin to vmax, or over the values of a list.

    The step is given as step_size, the start as default.

    EXAMPLES::

        sage: __import__('_interact').slider(1, 10, 1, 4)  # sagebrush only
        slider(4)
    """
    def __init__(self, vmin, vmax=None, step_size=None, default=None, label=None, display_value=True):
        _sage_slider(self, vmin, vmax, step_size, default, label, display_value)


class range_slider(_RangeSlider):
    """A slider with two handles; its value is a pair.

    EXAMPLES::

        sage: __import__('_interact').range_slider(1, 10, 1, (2, 5))  # sagebrush only
        range_slider((2, 5))
    """
    def __init__(self, vmin, vmax=None, step_size=None, default=None, label=None, display_value=True):
        _sage_slider(self, vmin, vmax, step_size, default, label, display_value)


class selector(_Selector):
    """A menu of choices, or buttons with ``buttons=True``, nrows or ncols.

    EXAMPLES::

        sage: __import__('_interact').selector(['red', 'blue'], default='blue')  # sagebrush only
        selector('blue')
    """
    def __init__(self, values, label=None, default=None, nrows=None, ncols=None, width=None, buttons=False):
        self.layout = {k: int(v) for k, v in (("nrows", nrows), ("ncols", ncols), ("width", width))
                       if _dimension(v) is not None}
        values, self.spec_labels = _options(values, False)
        super().__init__(values, label, default, buttons or nrows is not None or ncols is not None)
        _check_choice(self)

    def spec(self):
        """The selector's description for the page, with its rows, columns and width.

        EXAMPLES::

            sage: __import__('_interact').selector([1..4], nrows=2).spec()['nrows']  # sagebrush only
            2
        """
        return dict(super().spec(), **self.layout)


class input_box(_InputBox):
    """A box for an expression, evaluated as Sage; ``type=str`` keeps the text.

    EXAMPLES::

        sage: __import__('_interact').input_box('2+2', 'n')  # sagebrush only
        input_box('2+2')
    """
    def convert(self, v):
        """The value of the text typed.

        EXAMPLES::

            sage: __import__('_interact').input_box().convert('2^10')  # sagebrush only
            1024
            sage: __import__('_interact').input_box(type=str).convert('2^10')  # sagebrush only
            '2^10'
        """
        import __main__
        from sage_all import sage_eval
        if self.type is str:
            return str(v)
        value = sage_eval(str(v).strip(), locals=vars(__main__))
        if self.type in (list, tuple, set, frozenset):
            from sage_all import Rational, CC, parent, real_part, imag_part
            if isinstance(value, Rational):
                value = (value,)
            elif parent(value) is CC:
                value = (real_part(value), imag_part(value))
        return value if self.type is None else self.type(value)


class color_selector(_ColorSelector):
    """A color menu; its value is a Color.

    EXAMPLES::

        sage: __import__('_interact').color_selector('red')  # sagebrush only
        color_selector('#ff0000')
    """
    def __init__(self, default=(0, 0, 1), label=None, widget=None, hide_box=False):
        self.hide_box = bool(hide_box)
        super().__init__(_si().Color(default).html_color(), label)

    def convert(self, v):
        """The page's color as a Color.

        EXAMPLES::

            sage: __import__('_interact').color_selector().convert('#ff0000')  # sagebrush only
            RGB color (1.0, 0.0, 0.0)
        """
        return _si().Color(v)

    def spec(self):
        """The selector's description for the page: the color in hexadecimal.

        EXAMPLES::

            sage: __import__('_interact').color_selector('red').spec()['value']  # sagebrush only
            '#ff0000'
        """
        return dict(super().spec(), hex=True, hide_box=self.hide_box)


class text_control(_TextControl):
    """Text shown among the controls; it isn't passed to the function by Sage's notebook widgets.

    EXAMPLES::

        sage: __import__('_interact').text_control('Hello')  # sagebrush only
        text_control('Hello')
    """
    _passed = True

    def __init__(self, value=""):
        super().__init__("" if value is None else value)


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
    if len(bounds) not in (2, 3) or any(v is None for v in bounds):
        raise ValueError("use two slider bounds and an optional step")
    a, b = bounds[:2]
    step = bounds[2] if len(bounds) == 3 else None
    field = _field(bounds)
    if field is sa.RR and any(sa.parent(v) is sa.SR for v in bounds):
        a, b = float(a), float(b)
        step = None if step is None else float(step)
    if isinstance(a, int) and isinstance(b, int):
        mid = (a + b) // 2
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


def _select_start(c, initial, explicit=False):
    i = _match(c.values, initial)
    if i is not None:
        c.default = i
    elif explicit:
        raise ValueError("the starting choice is absent from the options")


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
    elif getattr(c, "values", None) is not None:
        _select_start(c, initial)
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
    if name == "auto_update" and default is False:
        return fixed(False)
    import sage_all as sa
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
                c = _sage_control(name, second, initial, explicit=explicit)
                if not isinstance(c, (fixed, text_control)):
                    if not isinstance(second, tuple):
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
    if hasattr(default, "nrows") and hasattr(default, "ncols"):
        return input_box("matrix(%r)" % [list(row) for row in default.rows()])
    if _iterable(default):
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
        self.manual = None

    def run(self, values, partial=False):
        """Run the function with the given control values.

        EXAMPLES::

            sage: from _interact import _interacts  # sagebrush only
        """
        if self.manual is not None:
            clicks = int(values.pop(self.manual, self.clicks))
            self.pending.update(values)
            if clicks <= self.clicks:
                return
            self.clicks = clicks
            values = self.pending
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
    if _abbrev is None and controls.get("auto_update", defaults.get("auto_update")) is False:
        it.manual = "auto_update"
        it.pending, it.clicks = {}, 0
        spec["controls"].append(dict(button("Run Interact").spec(), name=it.manual, label="", manual=True))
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
