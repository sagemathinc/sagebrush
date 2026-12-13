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
        # (what the page held when it sent this event: a handler run below may change another of these widgets (a
        # dependent dropdown's options), whose value in this event is then stale, not a choice made on the page)
        before = dict(last)
        try:
            for n, w in given.items():
                if n not in kw:
                    continue
                if not (n in before and kw[n] == before[n]):
                    last[n] = kw[n]
                    old = w._page_get()
                    object.__setattr__(w, "_from_page", True)
                    try:
                        w._page_set(kw[n])
                    finally:
                        object.__setattr__(w, "_from_page", False)
                    # (moved here: the widget's other views redrawn; and if a handler corrected the value, this
                    # control too, as ipywidgets keeps every view of a widget in step)
                    if w._page_get() != kw[n]:
                        last.pop(n, None)
                        w._push()
                    elif w._page_get() != old:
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
    g.__sb_params__ = f
    _interact.interact(g, _abbrev=_abbrev, **controls)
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

    def _page_get(self):
        """The value as the page holds it (a selection's: its index)."""
        return self.value

    def _page_set(self, v):
        self.value = v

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
                    w._page_set(values[name])
                finally:
                    object.__setattr__(w, "_from_page", False)
                if w._page_get() != values[name]:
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
        lo, hi = (_clip(self._num(x), self._num(self.min), self._num(self.max)) for x in v)
        return (lo, hi) if lo <= hi else (hi, lo)

    def _control(self):
        return _interact._RangeSlider(self.min, self.max, self.step, self.value, label=self.description or None)


class FloatRangeSlider(IntRangeSlider):
    _num = float

    def __init__(self, value=(25.0, 75.0), min=0.0, max=100.0, step=0.1, description="", **kw):
        super().__init__(value, min, max, step, description, **kw)

    def _control(self):
        return _interact._RangeSlider(float(self.min), float(self.max), float(self.step), self.value, label=self.description or None)


def _same(old, new):
    # (as traitlets decides a change: equal values are none; values that can't be compared are one)
    try:
        return bool(old == new)
    except Exception:
        return False


def _exhaust_iterable(x):
    # ipywidgets 8.1.8's _exhaust_iterable: a non-mapping iterable taken once, as a tuple (BSD-3, Project Jupyter)
    from collections.abc import Iterable, Mapping
    if isinstance(x, Iterable) and not isinstance(x, Mapping):
        return tuple(x)
    return x


def _make_options(x):
    # ipywidgets 8.1.8's _make_options: ((label, value), ...) from (label, value) pairs (tuples or lists of two), a
    # mapping, or values (labelled str(value)) (BSD-3, Project Jupyter)
    from collections.abc import Mapping
    if isinstance(x, Mapping):
        x = x.items()
    xlist = tuple(x)
    if all((isinstance(i, (list, tuple)) and len(i) == 2) for i in xlist):
        return tuple((str(k), v) for k, v in xlist)
    return tuple((str(i), i) for i in xlist)


_NONE = object()


class _Selection(_Widget):
    """One of the options: ipywidgets 8.1.8's _Selection (widget_selection.py, BSD-3-Clause, Copyright (c) 2015
    Project Jupyter Contributors), its options, value, index and label kept as its traits keep them, and their
    observers called as traitlets calls them: options a list of values, of (label, value) pairs or a mapping; options
    equal to the ones it has are no change (a list is kept as a tuple, so the same list appended to and given again is
    new options; a mapping is kept as given, so the same dict changed and given again is not); new options select the
    first, or keep nothing selected; value, index and label each select it. The page holds the index, as ipywidgets'
    front end syncs it: a choice on the page sets index."""
    _buttons = False
    _extra = {}
    _nonempty = False

    def __init__(self, options=(), value=_NONE, description="", **kw):
        equals = kw.pop("equals", None)
        index, label = kw.pop("index", _NONE), kw.pop("label", _NONE)
        object.__setattr__(self, "equals", equals or (lambda x, y: x == y))
        object.__setattr__(self, "_depth", 0)
        object.__setattr__(self, "_dirty", False)
        options = _exhaust_iterable(options)
        full = _make_options(options)
        if self._nonempty and not full:
            raise TraitError("options must be nonempty")
        object.__setattr__(self, "_options", options)
        object.__setattr__(self, "_options_full", full)
        object.__setattr__(self, "_options_labels", tuple(i[0] for i in full))
        object.__setattr__(self, "_options_values", tuple(i[1] for i in full))
        # (a selection that can't be empty starts at index 0 with no label or value yet, as its traits' defaults)
        object.__setattr__(self, "_index", 0 if self._nonempty else None)
        object.__setattr__(self, "_label", "" if self._nonempty else None)
        _Widget.__init__(self, None, description, **kw)
        # (the first selected unless an index, a value or a label is given: all three set at once)
        if index is _NONE and value is _NONE and label is _NONE:
            if self._nonempty and full[0][1] is None:
                # (as ipywidgets: a selection that can't be empty takes no None value, its first option's included)
                raise TraitError("The 'value' trait of a %s instance expected any value, not None" % type(self).__name__)
            object.__setattr__(self, "_index", 0 if full else None)
            object.__setattr__(self, "_label", full[0][0] if full else None)
            self._value = full[0][1] if full else None
        elif self._nonempty and value is None and index is _NONE:
            # (as ipywidgets: a selection that can't be empty, made with nothing selected, is an error)
            raise TraitError("Invalid selection: index out of bounds")
        # (a trait given to the constructor is always a change, its default never having been set: it propagates)
        elif index is not _NONE:
            object.__setattr__(self, "_index", object())
            self.index = index
        elif value is not _NONE:
            self._value = object()
            self.value = value
        else:
            object.__setattr__(self, "_label", object())
            self.label = label
        object.__setattr__(self, "_dirty", False)

    # ---- as traitlets sets a trait: validated, stored, and if it changed, the widget's own propagation first, then
    # the observers of that name; the control redrawn once, when the outermost change is done
    def _set(self, name, new, propagate):
        old = self.__dict__.get("_" + name)
        object.__setattr__(self, "_depth", self._depth + 1)
        try:
            object.__setattr__(self, "_" + name, new)
            if _same(old, new):
                return
            object.__setattr__(self, "_dirty", True)
            if propagate is not None:
                propagate(new)
            change = {"name": name, "old": old, "new": new, "owner": self, "type": "change"}
            for handler, names in list(self._observers):
                if names is None or name in names:
                    handler(change)
        finally:
            object.__setattr__(self, "_depth", self._depth - 1)
            if self._depth == 0 and self._dirty:
                object.__setattr__(self, "_dirty", False)
                if not self.__dict__.get("_from_page") and self.__dict__.get("_views"):
                    self._push()

    def _page_get(self):
        return self._index

    def _page_set(self, i):
        self.index = i

    # ---- options
    @property
    def options(self):
        return self._options

    @options.setter
    def options(self, options):
        options = _exhaust_iterable(options)
        full = _make_options(options)
        if self._nonempty and not full:
            raise TraitError("Option list must be nonempty")
        object.__setattr__(self, "_options_full", full)
        self._set("options", options, self._propagate_options)

    def _propagate_options(self, options):
        full = self._options_full
        object.__setattr__(self, "_options_labels", tuple(i[0] for i in full))
        object.__setattr__(self, "_options_values", tuple(i[1] for i in full))
        if self._index is None:
            return
        if full:
            if self._index == 0:
                # (index 0 still: its observers called again, its label and value now the new first option's)
                self._propagate_index(0)
                change = {"name": "index", "old": 0, "new": 0, "owner": self, "type": "change"}
                for handler, names in list(self._observers):
                    if names is None or "index" in names:
                        handler(change)
            else:
                self.index = 0
        else:
            self.index = None

    @property
    def labels(self):
        return list(self._options_labels)

    @property
    def values(self):
        return list(self._options_values)

    # ---- index
    @property
    def index(self):
        return self._index

    @index.setter
    def index(self, i):
        if i is None and self._nonempty:
            raise TraitError("Invalid selection: index out of bounds")
        if i is not None and not (isinstance(i, int) and 0 <= i < len(self._options_labels)):
            raise TraitError("Invalid selection: index out of bounds")
        self._set("index", i, self._propagate_index)

    def _propagate_index(self, i):
        label = self._options_labels[i] if i is not None else None
        value = self._options_values[i] if i is not None else None
        if self._label is not label:
            self.label = label
        if self._value is not value:
            self.value = value

    # ---- value
    @property
    def value(self):
        return self._value

    @value.setter
    def value(self, v):
        if v is not None:
            try:
                v = next(x for x in self._options_values if self.equals(x, v))
            except StopIteration:
                raise TraitError("Invalid selection: value not found") from None
        self._set("value", v, self._propagate_value)

    def _propagate_value(self, v):
        if v is None:
            index = None
        elif self._index is not None and self.equals(self._options_values[self._index], v):
            index = self._index
        else:
            index = self._options_values.index(v)
        if self._index != index:
            self.index = index

    # ---- label
    @property
    def label(self):
        return self._label

    @label.setter
    def label(self, label):
        if label is not None and label not in self._options_labels:
            raise TraitError("Invalid selection: label not found")
        self._set("label", label, self._propagate_label)

    def _propagate_label(self, label):
        if label is None:
            index = None
        elif self._index is not None and self._options_labels[self._index] == label:
            index = self._index
        else:
            index = self._options_labels.index(label)
        if self._index != index:
            self.index = index

    def _control(self):
        c = _interact._Selector(list(self._options_values), label=self.description or None, buttons=self._buttons)
        c.default = self._index
        c.spec_labels = list(self._options_labels)
        # (the page's value is the index, None for nothing selected)
        c.convert = lambda v: None if v is None else int(v)
        return _respec(c, **self._extra) if self._extra else c

    def __repr__(self):
        return "%s(options=%r, value=%r, description=%r)" % (type(self).__name__, self._options, self._value, self.description)


class Dropdown(_Selection):
    pass


class RadioButtons(_Selection):
    _buttons = True


ToggleButtons = Select = RadioButtons


class Checkbox(_Widget):
    def __init__(self, value=False, description="", **kw):
        super().__init__(bool(value), description)

    def _control(self):
        return _interact.checkbox(self.value, label=self.description or None)


ToggleButton = Checkbox


class Text(_Widget):
    _type = str

    def __init__(self, value="", description="", **kw):
        super().__init__(value, description)

    def _control(self):
        return _interact._InputBox(self.value, label=self.description or None, type=self._type)


class IntText(Text):
    _type = int


class FloatText(Text):
    _type = float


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
Textarea = Text
BoundedIntText = IntText
BoundedFloatText = FloatText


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
