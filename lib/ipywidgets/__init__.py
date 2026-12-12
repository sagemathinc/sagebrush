"""A light ipywidgets for sagebrush: interact and the common controls,
drawn natively by the notebook (sagebrush.space).

    from ipywidgets import interact
    @interact(n=(1, 10), kind=['sin', 'cos'])
    def f(n=3, kind='sin'): ...

Abbreviations follow ipywidgets: (a, b) or (a, b, step) is a slider (an
IntSlider when all are ints), a number v is a slider over [-v, 3v], a list a
dropdown, a bool a checkbox, a str a text box.

Widgets also work on their own: a widget (or a VBox/HBox of them) that is
displayed, as a cell's value or with display(), is drawn as controls; moving
one sets its .value, calls the handlers given to .observe() (Button: to
.on_click()) and reruns the functions of interactive_output(), whose output
appears under the controls.

    from ipywidgets import IntSlider, Button, VBox, interactive_output
    n = IntSlider(5, 1, 10, description="n")
    def f(n): print(n * n)
    out = interactive_output(f, {"n": n})
    VBox([n])

Setting a widget's value (or its description, bounds or options) from Python
redraws its control wherever it is shown, as the cell runs: a progress bar
filled in a loop moves as it runs.
"""

import _interact
from _interact import fixed

__version__ = "8.1.0+sagebrush"


def _abbrev(name, default, initial=None):
    if isinstance(default, _Widget):
        return default._control()
    if isinstance(default, (_interact.Control, fixed)):
        return default
    if isinstance(default, bool):
        return _interact.checkbox(default)
    if isinstance(default, (int, float)):
        v = default
        if isinstance(v, int):
            lo, hi = (-v, 3 * v) if v > 0 else (3 * v, -v) if v < 0 else (0, 10)
            return _interact._Slider(lo, hi, 1, v)
        lo, hi = (-v, 3 * v) if v > 0 else (3 * v, -v) if v < 0 else (0.0, 1.0)
        return _interact._Slider(lo, hi, (hi - lo) / 100, v)
    if isinstance(default, dict):
        default = list(default.keys())
    c = _interact._ipy_control(name, default, initial)
    if isinstance(c, _interact._Selector):
        c.buttons = False  # ipywidgets: a list is a Dropdown
    return c


def interact(f=None, **controls):
    if f is None:
        return lambda g: interact(g, **controls)
    # (widgets given for parameters (interact(f, x=slider) or def f(x=slider)): the same widget as the control, both
    # ways: moving the control sets the widget's value; setting it from Python moves the control and runs f again)
    import functools
    import inspect
    given = {}
    try:
        for n, prm in inspect.signature(f).parameters.items():
            if isinstance(prm.default, _Widget):
                given[n] = prm.default
    except (TypeError, ValueError):
        pass
    for n, d in controls.items():
        if isinstance(d, _Widget):
            given[n] = d
    if not given:
        return _interact.interact(f, _abbrev=_abbrev, **controls)
    iid = _interact._next[0] + 1
    last, current, busy = {}, {}, [False]

    @functools.wraps(f)
    def g(*args, **kw):
        busy[0] = True
        try:
            for n, w in given.items():
                if n not in kw:
                    continue
                if not (n in last and kw[n] == last[n]):
                    last[n] = kw[n]
                    old = w.value
                    object.__setattr__(w, "_from_page", True)
                    try:
                        w.value = kw[n]
                    finally:
                        object.__setattr__(w, "_from_page", False)
                    # (moved here: the widget's other views redrawn; and if a handler corrected the value, this
                    # control too, as ipywidgets keeps every view of a widget in step)
                    if w.value != kw[n]:
                        last.pop(n, None)
                        w._push()
                    elif w.value != old:
                        w._push(exclude=(iid, n))
                kw[n] = w.value
        finally:
            busy[0] = False
        current.clear()
        current.update(kw)
        return f(*args, **kw)

    def rerun(change):
        if busy[0] or not current:
            return
        import builtins
        host = getattr(builtins, "__pyjs_host__", None)
        kw = dict(current)
        for n, w in given.items():
            kw[n] = w.value
        current.update(kw)
        if host is not None:
            host("target", iid)
        try:
            result = f(**kw)
            if result is not None:
                print(result)
        except Exception as err:
            import traceback
            traceback.print_exception(err)
        finally:
            if host is not None:
                host("target", None)

    for n, w in given.items():
        w._view(iid, n, last)
        w.observe(rerun, names="value")
    # (f's own parameters and defaults, which g, taking any arguments, doesn't show)
    _interact.interact(g, _abbrev=_abbrev, _sig=f, **controls)
    return f


interact_manual = interact


class interactive:
    """interactive(f, **controls): the controls and f's output, as a widget
    to display (interact(f, ...) shows them at once)."""

    def __init__(self, f, **controls):
        self.f, self.kwargs = f, controls

    def _ipython_display_(self):
        interact(self.f, **self.kwargs)

    def __repr__(self):
        return "interactive(%s)" % getattr(self.f, "__name__", "f")


# (the attributes whose change, from Python, redraws a widget's control where it is shown)
_LIVE = {"description", "min", "max", "step", "disabled", "bar_style", "style",
         "orientation", "readout", "placeholder", "icon", "button_style", "tooltip", "layout"}


class TraitError(ValueError):
    """A widget's attribute given a value it can't take (as ipywidgets' traitlets.TraitError)."""


def _finite(x):
    # (JSON has no inf or nan: such a number is sent as null, the page's control keeping its own bounds)
    import math
    if isinstance(x, float) and not math.isfinite(x):
        return None
    if isinstance(x, dict):
        return {k: _finite(v) for k, v in x.items()}
    if isinstance(x, (list, tuple)):
        return [_finite(v) for v in x]
    return x


_MAX_VIEWS = 16  # (the latest places a widget is shown; older ones, if still there, aren't redrawn)


class _Widget:
    # (a widget the page only shows (a progress bar, a label): its control's value is never taken from the page)
    _display_only = False

    def __init__(self, value=None, description="", **kw):
        object.__setattr__(self, "_views", [])  # where it is shown: [iid, control name, the interact's page values]
        self._value = self._coerce(value)
        self.description, self.kw = description, kw
        self._observers = []
        self._linked = []  # interactive_output()s using this widget

    def _coerce(self, v):
        """The value as this widget keeps it (types, bounds): each kind's own."""
        return v

    def __setattr__(self, name, v):
        object.__setattr__(self, name, v)
        if name in ("min", "max") and "_value" in self.__dict__:
            # (new bounds: the value clipped into them, as ipywidgets does; a change seen as one)
            self.value = self._value
        if name in _LIVE and self.__dict__.get("_views"):
            self._push()

    def _view(self, iid, name, last):
        self._views.append((iid, name, last))
        del self._views[:-_MAX_VIEWS]

    def _push(self, exclude=None):
        """Redraw this widget's control wherever it is shown (but `exclude`, a view), as it is now."""
        import builtins
        import json
        host = getattr(builtins, "__pyjs_host__", None)
        if host is None:
            return
        for iid, name, last in list(self._views):
            if (iid, name) == exclude:
                continue
            c = self._control()
            if c.label is None:
                c.label = self.description or ""
            spec = c.spec()
            spec["name"] = name
            spec["label"] = c.label
            # (the interact converts the page's values with this control from now on: new options, new bounds)
            it = _interact._interacts.get(iid)
            if it is not None and name in it.controls:
                it.controls[name] = c
            # (what the page will now hold for it, so that a later event of its group with the same value is no change)
            try:
                last[name] = c.convert(spec.get("value")) if hasattr(c, "convert") else spec.get("value")
            except Exception:
                last.pop(name, None)
            host("update", json.dumps(_finite({"id": iid, "controls": {name: spec}})))

    @property
    def value(self):
        return self._value

    @value.setter
    def value(self, v):
        old = self._value
        v = self._coerce(v)
        self._value = v
        if old != v or (v != v and old == old):
            # (set from Python, not by its own control on the page: its control redrawn where it is shown)
            if not self.__dict__.get("_from_page"):
                self._push()
            change = {"name": "value", "old": old, "new": v, "owner": self, "type": "change"}
            for handler, names in list(self._observers):
                if names is None or "value" in names:
                    handler(change)

    def observe(self, handler, names=None, type="change"):
        """Call handler(change) when the value changes; change is a dict
        with "name", "old", "new", "owner" and "type", as in ipywidgets."""
        self._observers.append((handler, [names] if isinstance(names, str) else names))

    def unobserve(self, handler, names=None, type="change"):
        self._observers = [(h, n) for h, n in self._observers if h is not handler]

    def _ipython_display_(self):
        _show([self])

    def __format__(self, spec):
        # in an f-string (marimo's mo.md(f"... {slider}")): a marker that
        # mo.md replaces by the control, as marimo's own elements do
        if spec:
            return format(self.value, spec)
        _embedded[id(self)] = self
        return "\u27e6w%d\u27e7" % id(self)

    def __repr__(self):
        return "%s(value=%r, description=%r)" % (type(self).__name__, self.value, self.description)


_embedded = {}


def _leaves(widgets):
    out = []
    for w in widgets:
        if isinstance(w, Box):
            out += _leaves(w.children)
        elif isinstance(w, _Widget) and not isinstance(w, Output):
            out.append(w)
    return out


def _show(widgets):
    """Draw these widgets as one group of controls (an interact whose
    function sets their values)."""
    widgets = list(dict.fromkeys(_leaves(widgets)))
    names, controls = [], {}
    for i, w in enumerate(widgets):
        c = w._control()
        if c.label is None:
            c.label = w.description or ""
        names.append(("_w%d" % i, w, c))
        controls["_w%d" % i] = c
    linked = []
    for w in widgets:
        for o in w._linked:
            if o not in linked:
                linked.append(o)
    first = [True]
    # (the controls' values the page holds, as the function gets them: an event carries every control's, and only the
    # ones that differ from these were changed on the page; the others may be stale, Python having set them since)
    last = {}
    # (where these are shown: registered before the first run, which may already change them (interactive_output))
    iid = _interact._next[0] + 1
    for name, w, c in names:
        w._view(iid, name, last)

    def widgets_changed(**values):
        changed = []
        # (what the page held when it sent this event: a handler run below may set another control, which isn't a
        # change of the page's)
        before = dict(last)
        for name, w, c in names:
            if name not in values or w._display_only:
                continue
            if first[0]:
                last[name] = values[name]
                continue
            if name in before and values[name] == before[name]:
                continue
            last[name] = values[name]
            changed.append(w)
            if isinstance(w, Button):
                if values[name] > w._value:
                    w._value = values[name]
                    for handler in list(w._clicks):
                        handler(w)
            else:
                # (moved on the page: its own control already shows it; its other views redrawn; and if a handler
                # corrected the value, the correction drawn here too)
                object.__setattr__(w, "_from_page", True)
                try:
                    w.value = values[name]
                finally:
                    object.__setattr__(w, "_from_page", False)
                if w.value != values[name]:
                    w._push()
                else:
                    w._push(exclude=(iid, name))
        if first[0]:
            first[0] = False
            for o in linked:
                o._run()
        else:
            _report(changed)

    _interact.interact(widgets_changed, **controls)


def _report(widgets):
    """Tell the page which global names hold widgets whose values changed (the
    reactive notebook reruns the cells that read them, as marimo does)."""
    import builtins
    import json
    import sys
    host = getattr(builtins, "__pyjs_host__", None)
    main = sys.modules.get("__main__")
    if host is None or main is None or not widgets:
        return
    ids = {id(w) for w in widgets}
    found = []
    for k, v in list(vars(main).items()):
        if id(v) in ids or (isinstance(v, (list, tuple)) and any(id(x) in ids for x in v)):
            found.append(k)
    if found:
        host("changed_names", json.dumps(found))


def _clip(x, lo, hi):
    # (into [lo, hi]; nan kept, as ipywidgets keeps it)
    if x != x:
        return x
    return lo if x < lo else hi if x > hi else x


class IntSlider(_Widget):
    _num = int

    def __init__(self, value=0, min=0, max=100, step=1, description="", **kw):
        # (as ipywidgets: max is at least min, and the value is clipped to them)
        max = max if max >= min else min
        self.min, self.max, self.step = min, max, step
        super().__init__(value, description, **kw)

    def _coerce(self, v):
        if self._num is int:
            v = int(v)
        else:
            v = float(v)
        return _clip(v, self._num(self.min), self._num(self.max))

    def _control(self):
        return _interact._Slider(self._num(self.min), self._num(self.max), self._num(self.step), self._num(self.value), label=self.description or None)


class FloatSlider(IntSlider):
    _num = float

    def __init__(self, value=0.0, min=0.0, max=100.0, step=0.1, description="", **kw):
        super().__init__(value, min, max, step, description, **kw)


class IntRangeSlider(IntSlider):
    def __init__(self, value=(25, 75), min=0, max=100, step=1, description="", **kw):
        self.min, self.max, self.step = min, max, step
        _Widget.__init__(self, tuple(value), description, **kw)

    def _coerce(self, v):
        a, b = (self._num(x) for x in v)
        if a > b:
            raise TraitError("setting lower > upper")
        return (_clip(a, self._num(self.min), self._num(self.max)), _clip(b, self._num(self.min), self._num(self.max)))

    def _control(self):
        return _interact._RangeSlider(self.min, self.max, self.step, self.value, label=self.description or None)


class FloatRangeSlider(IntRangeSlider):
    _num = float

    def __init__(self, value=(25.0, 75.0), min=0.0, max=100.0, step=0.1, description="", **kw):
        super().__init__(value, min, max, step, description, **kw)

    def _control(self):
        return _interact._RangeSlider(float(self.min), float(self.max), float(self.step), self.value, label=self.description or None)


class FloatLogSlider(_Widget):
    """A slider over powers of base: its value base**x, x stepping from min to max."""

    def __init__(self, value=10.0, base=10.0, min=0.0, max=4.0, step=0.1, description="", **kw):
        self.base = base
        self.min, self.max, self.step = min, max if max >= min else min, step
        super().__init__(value, description, **kw)

    def _coerce(self, v):
        b = float(self.base)
        return _clip(float(v), b ** float(self.min), b ** float(self.max))

    def _control(self):
        import math
        b = float(self.base)
        x = self.value
        e = math.log(x) / math.log(b) if x == x and x > 0 and b > 0 and b != 1 else float(self.min)
        return _Spec({"kind": "slider", "min": float(self.min), "max": float(self.max), "step": float(self.step),
                      "value": e, "base": b}, lambda t: b ** float(t), self.description or None)


class _Spec(_interact.Control):
    """A control described by its spec, its page value converted by `convert`."""

    def __init__(self, spec, convert=None, label=None):
        super().__init__(spec.get("value"), label)
        self._spec, self._convert = spec, convert

    def spec(self):
        return dict(self._spec)

    def convert(self, v):
        return self._convert(v) if self._convert is not None else v


def _respec(c, **extra):
    """A control of _interact's with more for the page (rows, radio, ...)."""
    return _Spec(dict(c.spec(), **extra), c.convert, c.label)


class Dropdown(_Widget):
    _buttons = False
    _extra = {}

    def __init__(self, options=(), value=None, description="", **kw):
        self._set_options(options)
        if "index" in kw and value is None and kw["index"] is not None:
            value = self.values[kw.pop("index")]
        super().__init__(value if value is not None else self._first(), description, **kw)

    def _first(self):
        return self.values[0] if self.values else None

    def _set_options(self, options):
        opts = list(options.items()) if isinstance(options, dict) else list(options)
        object.__setattr__(self, "_options", options)
        object.__setattr__(self, "labels", [o[0] if isinstance(o, tuple) else str(o) for o in opts])
        object.__setattr__(self, "values", [o[1] if isinstance(o, tuple) else o for o in opts])

    @property
    def options(self):
        return self._options

    @options.setter
    def options(self, options):
        # (an iterator, a generator or a map: taken once, as a tuple, as ipywidgets does)
        if not isinstance(options, (dict, list, tuple)):
            options = tuple(options)
        # (as ipywidgets 8.1: options equal to the ones it has are no change; other options select the first of them,
        # or nothing if they are empty, unless nothing was selected, which stays so; the control redrawn)
        try:
            same = list(options.items()) if isinstance(options, dict) else list(options)
            same = same == (list(self._options.items()) if isinstance(self._options, dict) else list(self._options))
        except Exception:
            same = False
        if same:
            object.__setattr__(self, "_options", options)
            return
        selected = self.index is not None
        self._set_options(options)
        self.value = self._first() if selected else None
        if self.__dict__.get("_views"):
            self._push()

    @property
    def label(self):
        return self.labels[self.values.index(self.value)] if self.value in self.values else None

    @property
    def index(self):
        return self.values.index(self.value) if self.value in self.values else None

    def _control(self):
        c = _interact._Selector(self.values, label=self.description or None, default=self.value, buttons=self._buttons)
        c.spec_labels = self.labels
        return _respec(c, **self._extra) if self._extra else c


class RadioButtons(Dropdown):
    _extra = {"radio": True}


class ToggleButtons(Dropdown):
    _buttons = True


class Select(Dropdown):
    """A list box showing `rows` options."""

    def __init__(self, options=(), value=None, description="", rows=5, **kw):
        self.rows = rows
        super().__init__(options, value, description, **kw)

    @property
    def _extra(self):
        return {"rows": max(1, int(self.rows))}


class SelectionSlider(Dropdown):
    """A slider over the options."""

    def _control(self):
        c = _interact._Slider(self.values, default=self.value, label=self.description or None)
        c.spec_labels = self.labels
        return c


class SelectionRangeSlider(Dropdown):
    """Two of the options (a tuple, the first not after the second), on one slider."""

    def __init__(self, options=(), value=None, index=(0, 0), description="", **kw):
        self._set_options(options)
        if value is None and self.values:
            value = tuple(self.values[i] for i in index)
        _Widget.__init__(self, value, description, **kw)

    def _first(self):
        return (self.values[0], self.values[0]) if self.values else None

    def _coerce(self, v):
        if v is None:
            return None
        a, b = v
        return (a, b)

    @property
    def index(self):
        try:
            return tuple(self.values.index(x) for x in self.value)
        except (TypeError, ValueError):
            return None

    @property
    def label(self):
        i = self.index
        return None if i is None else tuple(self.labels[j] for j in i)

    def _control(self):
        values = list(self.values)
        i = self.index or (0, 0)
        return _Spec({"kind": "range", "min": 0, "max": max(0, len(values) - 1), "step": 1, "value": list(i),
                      "labels": list(self.labels), "ints": True},
                     lambda v: (values[int(v[0])], values[int(v[1])]), self.description or None)


class SelectMultiple(Dropdown):
    """Any number of the options (a tuple of them), from a list box showing `rows`."""

    def __init__(self, options=(), value=(), description="", rows=5, **kw):
        self.rows = rows
        self._set_options(options)
        _Widget.__init__(self, value, description, **kw)

    def _first(self):
        return ()

    def _coerce(self, v):
        return tuple(v) if v is not None else ()

    @property
    def index(self):
        return tuple(self.values.index(x) for x in self.value if x in self.values)

    @property
    def label(self):
        return tuple(self.labels[i] for i in self.index)

    def _control(self):
        values = list(self.values)
        return _Spec({"kind": "multi", "options": list(self.labels), "value": list(self.index), "rows": max(1, int(self.rows))},
                     lambda v: tuple(values[int(i)] for i in v), self.description or None)


class Checkbox(_Widget):
    def __init__(self, value=False, description="", **kw):
        super().__init__(bool(value), description)

    def _control(self):
        return _interact.checkbox(self.value, label=self.description or None)


class ToggleButton(Checkbox):
    """A button that stays pressed: its value True while it is."""

    def __init__(self, value=False, description="", button_style="", tooltip="", icon="", **kw):
        self.button_style, self.tooltip, self.icon = button_style, tooltip, icon
        super().__init__(value, description, **kw)

    def _coerce(self, v):
        return bool(v)

    def _control(self):
        return _Spec({"kind": "toggle", "value": bool(self.value), "text": self.description or "",
                      "button_style": str(self.button_style or ""), "tooltip": str(self.tooltip or "")}, bool, "")


class Valid(_Widget):
    """A check mark when its value is True, else a cross and its readout."""
    _display_only = True

    def __init__(self, value=False, description="", readout="Invalid", **kw):
        self.readout = readout
        super().__init__(bool(value), description, **kw)

    def _control(self):
        return _Shown({"kind": "valid", "value": bool(self.value), "readout": str(self.readout)}, label=self.description or None)


class Text(_Widget):
    _type = str

    def __init__(self, value="", description="", placeholder="", **kw):
        self.placeholder = placeholder
        super().__init__(value if value is not None else "", description)

    def _parse(self, v):
        """The page's text as this widget's value, or the text itself if it isn't one (so the value is kept)."""
        if self._type is str or not isinstance(v, str):
            return v
        try:
            if self._type is int:
                t = v.strip()
                return int(t) if t.lstrip("+-").isdigit() else int(float(t))
            return float(v)
        except (ValueError, OverflowError):
            return v

    def _coerce(self, v):
        if self._type is str:
            return "" if v is None else str(v)
        try:
            return self._type(self._parse(v))
        except (TypeError, ValueError, OverflowError):
            # (not a number: the value it had, its control redrawn with it)
            return self.__dict__.get("_value", self._type())

    def _page(self):
        return {"placeholder": str(self.placeholder or "")}

    def _control(self):
        v = self.value
        return _Spec(dict({"kind": "input", "value": "" if v is None else str(v)}, **self._page()), self._parse,
                     self.description or None)


class IntText(Text):
    _type = int

    def __init__(self, value=0, description="", **kw):
        super().__init__(value, description, **kw)


class FloatText(Text):
    _type = float

    def __init__(self, value=0.0, description="", **kw):
        super().__init__(value, description, **kw)


class BoundedIntText(IntText):
    """IntText held within [min, max]."""

    def __init__(self, value=0, min=0, max=100, step=1, description="", **kw):
        max = max if max >= min else min
        self.min, self.max, self.step = min, max, step
        super().__init__(value, description, **kw)

    def _coerce(self, v):
        return _clip(super()._coerce(v), self._type(self.min), self._type(self.max))


class BoundedFloatText(BoundedIntText):
    _type = float

    def __init__(self, value=0.0, min=0.0, max=100.0, step=0.1, description="", **kw):
        super().__init__(value, min, max, step, description, **kw)


class Textarea(Text):
    def __init__(self, value="", description="", rows=None, **kw):
        self.rows = rows
        super().__init__(value, description, **kw)

    def _page(self):
        return {"placeholder": str(self.placeholder or ""), "rows": int(self.rows or 3)}


class Password(Text):
    """Text typed hidden (its value is still plain text in Python and in the notebook's state)."""

    def _page(self):
        return {"placeholder": str(self.placeholder or ""), "password": True}


class Combobox(Text):
    """Text with suggestions; with ensure_option, only one of the options is taken."""

    def __init__(self, value="", options=(), description="", ensure_option=False, **kw):
        self.options, self.ensure_option = list(options), ensure_option
        super().__init__(value, description, **kw)

    def _coerce(self, v):
        v = super()._coerce(v)
        if self.ensure_option and v not in self.options:
            return self.__dict__.get("_value", "") if self.__dict__.get("_value", "") in self.options else ""
        return v

    def _page(self):
        return {"placeholder": str(self.placeholder or ""), "options": [str(o) for o in self.options]}


class ColorPicker(_Widget):
    def __init__(self, value="#1f77b4", description="", **kw):
        super().__init__(value, description)

    def _control(self):
        return _interact._ColorSelector(self.value, label=self.description or None)


class _Shown(_interact.Control):
    """A control the page only shows: its spec, as given."""

    def __init__(self, spec, label=None):
        super().__init__(spec.get("value"), label)
        self._spec = spec

    def spec(self):
        return dict(self._spec)


class Label(_Widget):
    _display_only = True

    def __init__(self, value="", description="", **kw):
        super().__init__(value, description, **kw)

    def _control(self):
        return _interact._TextControl(self.value)


class HTML(Label):
    """HTML, drawn as the page draws a cell's HTML output (sanitized)."""

    def _control(self):
        return _Shown({"kind": "html", "value": str(self.value)}, label=self.description or None)


HTMLMath = HTML


class _Style:
    """A widget's style (style.bar_color, style.description_width, ...): attributes, or a dict given whole; a change
    redraws the widget's control."""

    def __init__(self, owner, values=None):
        object.__setattr__(self, "_owner", owner)
        object.__setattr__(self, "_values", dict(values or {}))

    def __getattr__(self, name):
        try:
            return self.__dict__["_values"][name]
        except KeyError:
            raise AttributeError(name) from None

    def __setattr__(self, name, v):
        self._values[name] = v
        if self._owner.__dict__.get("_views"):
            self._owner._push()

    def get(self, name, default=None):
        return self._values.get(name, default)

    def keys(self):
        return self._values.keys()

    def __repr__(self):
        return "%s(%s)" % (type(self).__name__, ", ".join("%s=%r" % kv for kv in self._values.items()))


ProgressStyle = SliderStyle = DescriptionStyle = ButtonStyle = _Style


_BAR_STYLES = ("success", "info", "warning", "danger", "")


class IntProgress(_Widget):
    """A progress bar: setting .value from Python (in a loop, as the cell runs) moves it."""
    _display_only = True
    _num = int

    def __init__(self, value=0, min=0, max=100, description="", bar_style="", orientation="horizontal", style=None, **kw):
        if min > max:
            raise TraitError("setting min > max")
        self.min, self.max = min, max
        self.bar_style, self.orientation = bar_style, orientation
        self.style = style
        super().__init__(value, description, **kw)

    def __setattr__(self, name, v):
        # (as ipywidgets: bar_style and orientation are their own words, any case; style a dict or a style object)
        if name == "bar_style":
            v = "" if v is None else str(v).lower()
            if v not in _BAR_STYLES:
                raise TraitError("bar_style must be one of %r, not %r" % (_BAR_STYLES, v))
        elif name == "orientation":
            v = str(v).lower()
            if v not in ("horizontal", "vertical"):
                raise TraitError("orientation must be 'horizontal' or 'vertical', not %r" % v)
        elif name == "style" and not isinstance(v, _Style):
            v = _Style(self, v if isinstance(v, dict) else getattr(v, "_values", {}))
        elif name in ("min", "max") and "min" in self.__dict__ and "max" in self.__dict__:
            lo, hi = (v, self.max) if name == "min" else (self.min, v)
            if lo > hi:
                raise TraitError("setting min > max")
        _Widget.__setattr__(self, name, v)

    def _coerce(self, v):
        return _clip(self._num(v), self._num(self.min), self._num(self.max))

    def _control(self):
        color = self.style.get("bar_color")
        return _Shown({"kind": "progress", "value": float(self.value), "min": float(self.min), "max": float(self.max),
                       "bar_style": self.bar_style, "color": str(color) if color else "",
                       "vertical": self.orientation == "vertical"}, label=self.description or None)


class FloatProgress(IntProgress):
    _num = float

    def __init__(self, value=0.0, min=0.0, max=100.0, description="", **kw):
        super().__init__(value, min, max, description, **kw)


class _Media(_Widget):
    """Image, Video, Audio: bytes shown in their format (png, jpeg, gif, webp, svg+xml; mp4, webm, ogg; mp3, wav)."""
    _display_only = True
    _tag = "img"
    _formats = ()
    _default = "png"

    def __init__(self, value=b"", format=None, width="", height="", **kw):
        self.format = format or self._default
        self.width, self.height = width, height
        self.autoplay, self.loop, self.controls = kw.pop("autoplay", True), kw.pop("loop", True), kw.pop("controls", True)
        super().__init__(value, "", **kw)

    def _coerce(self, v):
        if isinstance(v, str):
            v = v.encode()
        return bytes(v or b"")

    @classmethod
    def from_file(cls, filename, **kw):
        with open(filename, "rb") as f:
            data = f.read()
        if "format" not in kw and "." in str(filename):
            kw["format"] = str(filename).rsplit(".", 1)[1].lower()
        return cls(data, **kw)

    @classmethod
    def from_url(cls, url, **kw):
        raise NotImplementedError("%s.from_url: a page in Sagebrush loads no other site's media; "
                                  "use %s(value=bytes) or %s.from_file(path)" % (cls.__name__, cls.__name__, cls.__name__))

    def _control(self):
        import base64
        fmt = {"jpg": "jpeg", "svg": "svg+xml", "mp3": "mpeg", "wave": "wav"}.get(str(self.format).lower(), str(self.format).lower())
        if fmt not in self._formats:
            raise TraitError("%s: format %r is not one of %s" % (type(self).__name__, self.format, ", ".join(self._formats)))
        return _Shown({"kind": "media", "tag": self._tag, "format": fmt, "value": base64.b64encode(self.value).decode(),
                       "width": str(self.width or ""), "height": str(self.height or ""), "autoplay": bool(self.autoplay),
                       "loop": bool(self.loop), "controls": bool(self.controls)}, label=self.description or None)

    def __repr__(self):
        return "%s(value=<%d bytes>, format=%r)" % (type(self).__name__, len(self.value), self.format)


class Image(_Media):
    _formats = ("png", "jpeg", "gif", "webp", "svg+xml", "bmp")


class Video(_Media):
    _tag, _default = "video", "mp4"
    _formats = ("mp4", "webm", "ogg")


class Audio(_Media):
    _tag, _default = "audio", "mp3"
    _formats = ("mpeg", "wav", "ogg", "webm")


class Play(IntSlider):
    """Counts from min to max (by step, every interval ms) while playing: link it to a slider, or use its value."""

    def __init__(self, value=0, min=0, max=100, step=1, interval=100, repeat=False, description="", **kw):
        self.interval, self.repeat = interval, repeat
        super().__init__(value, min, max, step, description, **kw)

    def _control(self):
        return _Spec({"kind": "play", "value": int(self.value), "min": int(self.min), "max": int(self.max),
                      "step": int(self.step), "interval": max(10, int(self.interval)), "repeat": bool(self.repeat)},
                     lambda v: int(round(float(v))), self.description or None)


class _Picker(_Widget):
    _type = "date"

    def __init__(self, value=None, description="", min=None, max=None, **kw):
        self.min, self.max = min, max
        super().__init__(value, description, **kw)

    def _coerce(self, v):
        if v is None or v == "":
            return None
        if isinstance(v, str):
            v = self._parse(v)
        self._check(v)
        if self.__dict__.get("min") is not None and v < self.min:
            return self.min
        if self.__dict__.get("max") is not None and v > self.max:
            return self.max
        return v

    def _check(self, v):
        pass

    def _iso(self, v):
        return "" if v is None else v.isoformat()

    def _control(self):
        return _Spec({"kind": "date", "type": self._type, "value": self._iso(self.value), "min": self._iso(self.min),
                      "max": self._iso(self.max), "tz": self._type == "datetime-local" and isinstance(self, DatetimePicker)},
                     lambda s: self._parse(s) if s else None, self.description or None)


class DatePicker(_Picker):
    @staticmethod
    def _parse(s):
        import datetime
        return datetime.date.fromisoformat(s)

    def _check(self, v):
        import datetime
        if not isinstance(v, datetime.date) or isinstance(v, datetime.datetime):
            raise TraitError("DatePicker's value must be a datetime.date or None, not %r" % (v,))


class TimePicker(_Picker):
    _type = "time"

    @staticmethod
    def _parse(s):
        import datetime
        return datetime.time.fromisoformat(s)

    def _check(self, v):
        import datetime
        if not isinstance(v, datetime.time):
            raise TraitError("TimePicker's value must be a datetime.time or None, not %r" % (v,))


class NaiveDatetimePicker(_Picker):
    _type = "datetime-local"

    @staticmethod
    def _parse(s):
        import datetime
        return datetime.datetime.fromisoformat(s)

    def _check(self, v):
        import datetime
        if not isinstance(v, datetime.datetime) or v.tzinfo is not None:
            raise TraitError("NaiveDatetimePicker's value must be a naive datetime.datetime or None, not %r" % (v,))


class DatetimePicker(NaiveDatetimePicker):
    """A date and time in the page's time zone: the value a timezone-aware datetime, as ipywidgets'."""

    def _check(self, v):
        import datetime
        if not isinstance(v, datetime.datetime) or v.tzinfo is None:
            raise TraitError("DatetimePicker's value must be a timezone-aware datetime.datetime or None, not %r" % (v,))


class FileUpload(_Widget):
    """Files chosen on the page: value a tuple of dicts (name, type, size, last_modified, content: a memoryview)."""

    def __init__(self, accept="", multiple=False, description="Upload", **kw):
        self.accept, self.multiple = accept, multiple
        super().__init__((), description, **kw)

    def _coerce(self, v):
        return tuple(v or ())

    @staticmethod
    def _files(v):
        import base64
        import datetime
        out = []
        for f in v or ():
            if not isinstance(f, dict):
                continue
            ms = f.get("last_modified")
            out.append({"name": str(f.get("name", "")), "type": str(f.get("type", "")), "size": int(f.get("size", 0)),
                        "last_modified": datetime.datetime.fromtimestamp(ms / 1000, datetime.timezone.utc) if isinstance(ms, (int, float)) else None,
                        "content": memoryview(base64.b64decode(f.get("content", "")))})
        return tuple(out)

    def clear(self):
        self.value = ()

    def _control(self):
        return _Spec({"kind": "upload", "value": [], "accept": str(self.accept or ""), "multiple": bool(self.multiple),
                      "text": self.description or "Upload", "count": len(self.value)}, self._files, "")


class TagsInput(_Widget):
    """A list of tags, added by typing (Enter) and removed with their ×; allowed_tags, if given, the only ones."""
    _type = "text"

    def __init__(self, value=None, allowed_tags=None, allow_duplicates=True, description="", **kw):
        self.allowed_tags, self.allow_duplicates = list(allowed_tags or ()), allow_duplicates
        self.min, self.max = kw.pop("min", None), kw.pop("max", None)
        super().__init__(list(value or ()), description, **kw)

    def _one(self, t):
        return str(t)

    def _coerce(self, v):
        out = []
        for t in v or ():
            try:
                t = self._one(t)
            except (TypeError, ValueError, OverflowError):
                continue
            if self.__dict__.get("allowed_tags") and t not in self.allowed_tags:
                continue
            if not self.__dict__.get("allow_duplicates", True) and t in out:
                continue
            out.append(t)
        return out

    def _control(self):
        return _Spec({"kind": "tags", "type": self._type, "value": list(self.value),
                      "allowed": [self._one(t) for t in self.allowed_tags], "dups": bool(self.allow_duplicates)},
                     # (the page's tags as given: a value Python then changes (clipped, not allowed) is redrawn)
                     lambda v: list(v) if isinstance(v, list) else [], self.description or None)


class ColorsInput(TagsInput):
    _type = "color"


class IntsInput(TagsInput):
    _type = "int"

    def _one(self, t):
        x = int(t) if not isinstance(t, str) else int(float(t)) if not t.strip().lstrip("+-").isdigit() else int(t)
        if self.__dict__.get("min") is not None:
            x = x if x >= self.min else self.min
        if self.__dict__.get("max") is not None:
            x = x if x <= self.max else self.max
        return x


class FloatsInput(IntsInput):
    _type = "float"

    def _one(self, t):
        x = float(t)
        if self.__dict__.get("min") is not None:
            x = x if x >= self.min else float(self.min)
        if self.__dict__.get("max") is not None:
            x = x if x <= self.max else float(self.max)
        return x


class Button(_Widget):
    """A button: on_click(f) calls f(button) on each click."""

    def __init__(self, description="", **kw):
        super().__init__(0, description, **kw)
        self._clicks = []

    def on_click(self, f, remove=False):
        if remove:
            self._clicks = [g for g in self._clicks if g is not f]
        else:
            self._clicks.append(f)

    def _control(self):
        # (the clicks so far: a redraw keeps counting from them, so no click is lost)
        c = _interact.button(self.description or "Button")
        c.default = self._value
        return c

    def __repr__(self):
        return "Button(description=%r)" % self.description


class Box(_Widget):
    """VBox, HBox: widgets drawn together (one group of controls)."""

    def __init__(self, children=(), **kw):
        super().__init__(None, "", **kw)
        self.children = tuple(children)

    def __repr__(self):
        return "%s(children=%r)" % (type(self).__name__, self.children)


VBox = HBox = GridBox = Box


class Output(_Widget):
    """Where interactive_output's function prints: under the controls of its
    widgets, when they are displayed (`with out:` and display(out) are
    accepted and change nothing)."""

    def __init__(self, **kw):
        super().__init__(None, "", **kw)

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def clear_output(self, wait=False):
        import builtins
        builtins.__pyjs_host__("clear_output")

    def _ipython_display_(self):
        pass

    def __repr__(self):
        return "Output()"


class _Linked:
    def __init__(self, f, controls):
        self.f, self.controls = f, controls

    def _run(self):
        try:
            self.f(**{name: w.value for name, w in self.controls.items()})
        except Exception as err:
            import traceback
            traceback.print_exception(err)


def interactive_output(f, controls):
    """Rerun f(**{name: widget.value}) when one of the widgets changes; its
    output appears under the widgets' controls (and once when they are
    displayed)."""
    link = _Linked(f, dict(controls))
    for w in controls.values():
        w._linked.append(link)
        w.observe(lambda change: link._run(), "value")
    return Output()


class Layout:
    def __init__(self, **kw):
        self.__dict__.update(kw)
