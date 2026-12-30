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

import re

import _interact
from _interact import fixed

__version__ = "8.1.0+sagebrush"


def _abbrev(name, default, initial=None):
    if isinstance(default, _Widget):
        return default._page_control()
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
            # (one given another control in this call (n=fixed(5)) is only a default: the argument wins)
            if isinstance(prm.default, _Widget) and n not in controls:
                given[n] = prm.default
    except (TypeError, ValueError):
        pass
    for n, d in controls.items():
        if isinstance(d, _Widget):
            given[n] = d
    if not given:
        return _interact.interact(f, _abbrev=_abbrev, **controls)
    iid = _interact._next[0] + 1
    last, current, busy, first = {}, {}, [False], [True]
    # (the interact's control names in order, known once it is set up; the first run is already in that order)
    order = []
    for n, w in given.items():
        # interactive gives an unlabelled widget the parameter name. Keep it on later redraws too.
        if not w.description:
            w.description = n
        # (the value as the page holds it: a later event with it unchanged is no change, even where the page's form
        # differs from the exact value (a log slider's exponent))
        c = w._control()
        try:
            last[n] = c.convert(c.spec().get("value"))
        except Exception:
            pass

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
                # (the first run: the widgets' own values, nothing from the page)
                if not first[0] and w._stale(iid, n, last):
                    continue
                if not first[0] and not (n in before and kw[n] == before[n]):
                    last[n] = kw[n]
                    old, rev = w._page_get(), w.__dict__.get("_rev")
                    object.__setattr__(w, "_from_page", True)
                    try:
                        w._page_set(kw[n])
                    finally:
                        object.__setattr__(w, "_from_page", False)
                    # (moved here: the widget's other views redrawn; and if a handler corrected the value, this
                    # control too, as ipywidgets keeps every view of a widget in step)
                    if w._page_get() != kw[n] or w.__dict__.get("_rev") != rev:
                        last.pop(n, None)
                        w._push()
                    elif w._page_get() != old:
                        w._push(exclude=(iid, n))
            # (each argument read after the whole event is applied: a widget listed before the one whose observer
            # changes it (a dependent dropdown given first) gets its new value too)
            for n, w in given.items():
                if n in kw or n in current:
                    kw[n] = w.value
            # (in the interact's declared order: a partial update adds the omitted widgets after the edited one, and
            # a function taking **kwargs or reading them in order must see the same order on every run)
            kw = {**{n: kw[n] for n in order if n in kw}, **kw}
        finally:
            busy[0] = False
            first[0] = False
        current.clear()
        current.update(kw)
        return f(*args, **kw)

    def rerun(change):
        if busy[0] or not current:
            return
        import builtins
        kw = dict(current)
        for n, w in given.items():
            kw[n] = w.value
        current.update(kw)
        # (where no controls are drawn (a Jupyter kernel), it has no area of its own: shown below what the cell printed)
        shown = _interact._interacts.get(iid)
        if shown is None or not shown.drawn:
            return _interact._show_call(f, (), kw, own=True)
        host = builtins.__pyjs_host__
        host("target", iid)
        try:
            host("clear_output")  # (as ipywidgets' interactive: each run's output replaces the last's)
            _interact._show_call(f, (), kw, own=True)
        finally:
            host("target", None)

    for n, w in given.items():
        w._view(iid, n, last)
        w.observe(rerun, names="value")
    # (f's own parameters and defaults, which g, taking any arguments, doesn't show)
    g.__sb_params__ = f
    g.__sb_widgets__ = given
    try:
        _interact.interact(g, _abbrev=_abbrev, **controls)
    finally:
        # (never set up (a parameter with no control): its number is the next interact's, whose controls aren't these)
        if getattr(_interact._interacts.get(iid), "f", None) is not g:
            for w in given.values():
                w._unview(last)
                w.unobserve(rerun)
    it = _interact._interacts.get(iid)
    if it is not None and it.f is g:
        order[:] = list(it.controls)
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
_LIVE = {"description", "min", "max", "step", "disabled", "bar_style", "style", "base", "rows", "allowed_tags", "options",
         "allow_duplicates", "ensure_option", "accept", "multiple", "interval", "show_repeat", "format", "width", "height",
         "orientation", "readout", "placeholder", "icon", "button_style", "tooltip", "layout"}


class TraitError(ValueError):
    """A widget's attribute given a value it can't take (as ipywidgets' traitlets.TraitError)."""


def _a(name):
    return ("an " if name[0] in "AEIOU" else "a ") + name


def _default(x, d):
    return d if x is None else x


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
_moving = None  # CPython records the first value of each widget written during one page event.


class _Widget:
    # (a widget the page only shows (a progress bar, a label): its control's value is never taken from the page)
    _display_only = False
    _bound = None  # (int or float: what min, max and step are made)
    _ordered = True  # (min above max is an error)

    def __init__(self, value=None, description="", **kw):
        object.__setattr__(self, "_views", [])  # where it is shown: [iid, control name, the interact's page values]
        self._value = self._coerce(value)
        self.disabled = kw.pop("disabled", False)
        self.description, self.kw = description, kw
        self._observers = []
        self._linked = []  # interactive_output()s using this widget

    def _coerce(self, v):
        """The value as this widget keeps it (types, bounds): each kind's own."""
        return v

    def __setattr__(self, name, v):
        if name == "_value" and _moving is not None and "_value" in self.__dict__:
            _moving.setdefault(id(self), (self, self._state()))
        if name == "disabled":
            if not isinstance(v, bool) and not (isinstance(v, int) and v in (0, 1)):
                raise TraitError("The 'disabled' trait of %s instance expected a boolean, not %r" % (_a(type(self).__name__), v))
            v = bool(v)
        elif name in ("min", "max"):
            v = self._as_bound(name, v)
            # (as ipywidgets: made a number first, then never the wrong way round, the bounds staying as they were)
            lo, hi = (v, self.__dict__.get("max")) if name == "min" else (self.__dict__.get("min"), v)
            if self._ordered and lo is not None and hi is not None and lo > hi:
                raise TraitError("setting min > max" if name == "min" else "setting max < min")
        elif name == "step" and not (v is None and self._bound is float):
            v = self._as_bound(name, v)
        had, old = name in self.__dict__, self.__dict__.get(name)
        object.__setattr__(self, name, v)
        if name in ("min", "max") and "_value" in self.__dict__:
            # (new bounds: the value clipped into them, as ipywidgets does; a change seen as one. Bounds the value can't
            # be compared with (a date for a datetime) are refused, and not kept)
            try:
                clipped = self._coerce(self._value)
            except Exception:
                if had:
                    object.__setattr__(self, name, old)
                raise
            self.value = clipped
        if name in _LIVE and self.__dict__.get("_views"):
            self._push()

    def _as_bound(self, name, v):
        if self._bound is None:
            return v
        try:
            return self._bound(v)
        except (ValueError, TypeError, OverflowError):
            raise TraitError("The %r trait of %s instance expected %s, not the %s %r." %
                             (name, _a(type(self).__name__), "an int" if self._bound is int else "a float", type(v).__name__, v)) from None

    def _state(self):
        """What the cells reading this widget may read, that a move on the page changes."""
        return (self._value,)

    def _drawn(self):
        """This widget's control, as the page draws it now."""
        c = self._control()
        if self.disabled:
            spec = c.spec
            c.spec = lambda: dict(spec(), disabled=True)
        return c

    def _page_control(self):
        """The control drawn for this widget, the function's first value being the widget's own (exact) value."""
        c = self._drawn()
        v = self.value
        c._initial = lambda: v
        return c

    def _page_get(self):
        """The value as the page holds it (a selection's: its index)."""
        return self.value

    def _page_set(self, v):
        self.value = v

    def _view(self, iid, name, last):
        self._views.append((iid, name, last))
        del self._views[:-_MAX_VIEWS]

    def _unview(self, last):
        self._views[:] = [v for v in self._views if v[2] is not last]

    def _push(self, exclude=None):
        """Redraw this widget's control wherever it is shown (but `exclude`, a view), as it is now."""
        import builtins
        import json
        host = getattr(builtins, "__pyjs_host__", None)
        if host is None:
            return
        for iid, name, last in list(self._views):
            if (iid, name) != exclude:
                self._redraw(iid, name, last)

    def _stale(self, iid, name, last):
        """Whether the page's change of this control, being handled, is a choice among options replaced since it was
        drawn: not a choice then, and the control redrawn as it is now (its redraw may have been lost to an observer's
        error, or it is an old view)."""
        rev = getattr(_interact._interacts.get(iid), "revs", {}).get(name)
        if rev is None or rev == self.__dict__.get("_rev", rev):
            return False
        self._redraw(iid, name, last)
        return True

    def _redraw(self, iid, name, last):
        import builtins
        import json
        host = getattr(builtins, "__pyjs_host__", None)
        if host is not None:
            c = self._drawn()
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


def _leaves(widgets, path=(), boxes=None):
    """The controls in these widgets, in order, each with the boxes it is in (outermost first: [n, kind, columns],
    n numbering the boxes as met), so that the page lays them out as the boxes do: an HBox's in a row, a VBox's in a
    column, a GridBox's in its grid."""
    boxes = {} if boxes is None else boxes
    out = []
    for w in widgets:
        if isinstance(w, Box):
            n = boxes.setdefault(id(w), len(boxes))
            out += _leaves(w.children, path + ([n, w._kind, w._columns()],), boxes)
        elif isinstance(w, _Widget) and not isinstance(w, Output):
            out.append((w, path))
    return out


def _show(widgets):
    """Draw these widgets as one group of controls (an interact whose
    function sets their values)."""
    # (a widget shown twice: once, where it first is)
    placed = {}
    for w, path in _leaves(widgets):
        placed.setdefault(w, path)
    widgets = list(placed)
    names, controls = [], {}
    for i, w in enumerate(widgets):
        c = w._page_control()
        if c.label is None:
            c.label = w.description or ""
        c.box = [list(b) for b in placed[w]]
        names.append(("_w%d" % i, w, c))
        controls["_w%d" % i] = c
    linked = []
    for w in widgets:
        for o in w._linked:
            if o not in linked:
                linked.append(o)
    first = [True]
    # (the controls' values the page holds, as the function gets them: a full form can include unchanged controls. Only the
    # ones that differ from these were changed on the page; the others may be stale, Python having set them since)
    last = {}
    # (where these are shown: registered before the first run, which may already change them (interactive_output))
    iid = _interact._next[0] + 1
    for name, w, c in names:
        w._view(iid, name, last)
        try:
            last[name] = c.convert(c.spec().get("value"))
        except Exception:
            pass

    def widgets_changed(**values):
        # (regular Python: this event records every widget it writes, as CPython's moved() does, so a link's target
        # is reported too, not only the control moved on the page)
        global _moving
        own = _moving is None and not first[0]
        if own:
            _moving = {}
        try:
            changed = _apply(values)
        finally:
            touched, _moving = (_moving, None) if own else (None, _moving)
        if own:
            _report(changed + [x for x in _moved(touched) if id(x) not in {id(c) for c in changed}])

    def _apply(values):
        changed = []
        # (what the page held when it sent this event: a handler run below may set another control, which isn't a
        # change of the page's)
        before = dict(last)
        for name, w, c in names:
            if name not in values or w._display_only:
                continue
            if first[0]:
                last.setdefault(name, values[name])
                continue
            if w._stale(iid, name, last):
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
                rev = w.__dict__.get("_rev")
                try:
                    w._page_set(values[name])
                finally:
                    object.__setattr__(w, "_from_page", False)
                if w._page_get() != values[name] or w.__dict__.get("_rev") != rev:
                    w._push()
                else:
                    w._push(exclude=(iid, name))
        if first[0]:
            first[0] = False
            for o in linked:
                o._run()
        return changed

    widgets_changed.__sb_widgets__ = controls
    try:
        _interact.interact(widgets_changed, **controls)
    finally:
        if getattr(_interact._interacts.get(iid), "f", None) is not widgets_changed:
            for w in widgets:
                w._unview(last)


def _moved(touched):
    """The widgets of `touched` (_moving) not as they were: a selection's index or label may be another, its value the same."""
    return [x for x, old in touched.values() if not all(a is b or _same(a, b) for a, b in zip(old, x._state()))]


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


class link:
    """Keep two (widget, 'value') pairs in sync until unlink() is called."""
    _both = True
    _page_only = False

    def __init__(self, source, target, transform=None):
        self.source, self.target = source, target
        for widget, name in (source, target):
            if not isinstance(widget, _Widget) or name != "value":
                raise NotImplementedError("only widget value links are supported")
        a, b = source[0], target[0]
        forward, reverse = (transform or (None, None)) if self._both else (transform, None)
        self._busy = False
        self._handlers = []

        def bind(x, y, convert):
            def update(change):
                if self._busy or (self._page_only and _moving is None and not x.__dict__.get("_from_page")):
                    return
                self._busy = True
                try:
                    v = change["new"]
                    y.value = convert(v) if convert is not None else v
                finally:
                    self._busy = False
            x.observe(update, names="value")
            self._handlers.append((x, update))

        if not self._page_only:
            b.value = forward(a.value) if forward is not None else a.value
        bind(a, b, forward)
        if self._both:
            bind(b, a, reverse)

    def unlink(self):
        for x, update in self._handlers:
            x.unobserve(update, names="value")
        self._handlers = []


class dlink(link):
    """Link a source value to a target in one direction."""
    _both = False


class jslink(link):
    """Mirror moves on the page in either direction."""
    _page_only = True


def _clip(x, lo, hi):
    # (into [lo, hi]; nan kept, as ipywidgets keeps it)
    if x != x:
        return x
    return lo if x < lo else hi if x > hi else x


class IntSlider(_Widget):
    _num = _bound = int

    def __init__(self, value=0, min=0, max=100, step=1, description="", **kw):
        if self._bound is int:  # (as ipywidgets: None is not given)
            min, max, step = _default(min, 0), _default(max, 100), _default(step, 1)
        self.min, self.max, self.step = min, max, step
        super().__init__(value, description, **kw)

    def _coerce(self, v):
        if self._num is int:
            v = int(v)
        else:
            v = float(v)
        return _clip(v, self._num(self.min), self._num(self.max))

    def _control(self):
        return self._slider(_interact._Slider, self._num(self.value))

    def _slider(self, cls, value):
        # A widget owns its value. Give the page a usable step and handle
        # even when the widget accepts a nonpositive step or NaN.
        step = self.step
        if step is not None and step <= 0:
            step = 1 if self._num is int else None
        if self._num is float:
            if isinstance(value, tuple):
                value = tuple(x if x == x else end for x, end in zip(value, (self.min, self.max)))
            elif value != value:
                value = self.min
        c = cls(self.min, self.max, step, value, label=self.description or None)
        return _respec(c, step="any") if step is None else c


class FloatSlider(IntSlider):
    _num = _bound = float

    def __init__(self, value=0.0, min=0.0, max=100.0, step=0.1, description="", **kw):
        super().__init__(value, min, max, step, description, **kw)


class IntRangeSlider(IntSlider):
    """Two values (lower, upper) on one slider; without a value, a quarter and three quarters of the way."""

    def __init__(self, value=None, min=0, max=100, step=1, description="", **kw):
        if value is None:
            # ipywidgets takes the quartiles before the integer trait truncates the bounds.
            value = (0.75 * min + 0.25 * max, 0.25 * min + 0.75 * max)
        self.min, self.max, self.step = min, max, step
        _Widget.__init__(self, tuple(value), description, **kw)

    def _coerce(self, v):
        if not isinstance(v, (list, tuple)) or len(v) != 2:
            raise TraitError("expected a pair of values")
        try:
            a, b = self._num(v[0]), self._num(v[1])
        except (ValueError, TypeError, OverflowError):
            raise TraitError("invalid range value") from None
        if a > b:
            raise TraitError("setting lower > upper")
        return (_clip(a, self.min, self.max), _clip(b, self.min, self.max))

    @property
    def lower(self):
        return self.value[0]

    @lower.setter
    def lower(self, v):
        self.value = (v, self.value[1])

    @property
    def upper(self):
        return self.value[1]

    @upper.setter
    def upper(self, v):
        self.value = (self.value[0], v)

    def _control(self):
        return self._slider(_interact._RangeSlider, self.value)


class FloatRangeSlider(IntRangeSlider):
    _num = _bound = float

    def __init__(self, value=None, min=0.0, max=100.0, step=0.1, description="", **kw):
        super().__init__(value, min, max, step, description, **kw)


class FloatLogSlider(_Widget):
    """A slider over powers of base: its value base**x, x stepping from min to max."""
    _bound = float

    def __init__(self, value=1.0, base=10.0, min=0.0, max=4.0, step=0.1, description="", **kw):
        self.base = base
        self.min, self.max, self.step = min, max, step
        super().__init__(value, description, **kw)

    def _coerce(self, v):
        # (as ipywidgets: raised to base**min, then lowered to base**max, whichever way the base makes them)
        b = float(self.base)
        return min(max(float(v), b ** float(self.min)), b ** float(self.max))

    def _control(self):
        import math
        b = float(self.base)
        x = self.value
        if x == x and x > 0 and b > 0 and b != 1:
            e = math.log10(x) if b == 10 else math.log2(x) if b == 2 else math.log(x) / math.log(b)
        else:
            e = float(self.min)
        return _Spec({"kind": "slider", "min": float(self.min), "max": float(self.max),
                      "step": "any" if self.step is None else float(self.step), "value": e, "base": b},
                     lambda t: b ** float(t), self.description or None)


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


_NONE = object()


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


class _SelectionBase(_Widget):
    """Shared options, trait notifications and page indices for single and multiple selections."""
    _nonempty = False

    def __init__(self, options=(), value=_NONE, description="", **kw):
        equals = kw.pop("equals", lambda x, y: x == y)
        index, label = kw.pop("index", _NONE), kw.pop("label", _NONE)
        object.__setattr__(self, "equals", equals)
        object.__setattr__(self, "_depth", 0)
        object.__setattr__(self, "_dirty", False)
        object.__setattr__(self, "_rev", 0)
        options = _exhaust_iterable(options)
        full = _make_options(options)
        if self._nonempty and not full:
            raise TraitError("options must be nonempty")
        object.__setattr__(self, "_options", options)
        object.__setattr__(self, "_options_full", full)
        self._read_options()
        _Widget.__init__(self, None, description, **kw)
        self._init_selection(index, value, label)
        object.__setattr__(self, "_dirty", False)

    # ---- as traitlets sets a trait: validated, stored, and if it changed, the widget's own propagation first, then
    # the observers of that name; the control redrawn once, when the outermost change is done
    def _set(self, name, new, propagate):
        attr = name if name.startswith("_") else "_" + name
        old = self.__dict__.get(attr)
        if _moving is not None:
            _moving.setdefault(id(self), (self, self._state()))
        object.__setattr__(self, "_depth", self._depth + 1)
        try:
            object.__setattr__(self, attr, new)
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

    def _state(self):
        return self._index, self.__dict__.get("_label"), self._value

    def _drawn(self):
        c = super()._drawn()
        spec, rev = c.spec, self._rev
        c.spec = lambda: dict(spec(), rev=rev)
        return c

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
        # The options trait allows None, which skips cross-validation. Its notification still resets
        # the selection using the previous options, just as in ipywidgets.
        if options is not None:
            options = _exhaust_iterable(options)
            full = _make_options(options)
            # Validation updates the cached pairs even when the nonempty check then fails.
            object.__setattr__(self, "_options_full", full)
            if self._nonempty and not full:
                raise TraitError("Option list must be nonempty")
        self._set("options", options, self._propagate_options)

    def _read_options(self):
        full = self._options_full
        labels = tuple(i[0] for i in full)
        if "_options_labels" in self.__dict__:
            # (other options: a choice the page made among the earlier ones is none of these)
            object.__setattr__(self, "_rev", self._rev + 1)
            self._set("_options_labels", labels, None)
        else:
            object.__setattr__(self, "_options_labels", labels)
        object.__setattr__(self, "_options_values", tuple(i[1] for i in full))

    @property
    def labels(self):
        return list(self._options_labels)

    @property
    def values(self):
        return list(self._options_values)


class _Selection(_SelectionBase):
    """One of the options: ipywidgets 8.1.8's _Selection (widget_selection.py, BSD-3-Clause, Copyright (c) 2015
    Project Jupyter Contributors), its options, value, index and label kept as its traits keep them, and their
    observers called as traitlets calls them: options a list of values, of (label, value) pairs or a mapping; options
    equal to the ones it has are no change (a list is kept as a tuple, so the same list appended to and given again is
    new options; a mapping is kept as given, so the same dict changed and given again is not); new options select the
    first, or keep nothing selected; value, index and label each select it. The page holds the index, as ipywidgets'
    front end syncs it: a choice on the page sets index."""
    _buttons = False
    _extra = {}

    def _init_selection(self, index, value, label):
        full = self._options_full
        # (a selection that can't be empty starts at index 0 with no label or value yet, as its traits' defaults)
        object.__setattr__(self, "_index", 0 if self._nonempty else None)
        object.__setattr__(self, "_label", "" if self._nonempty else None)
        # (the first selected unless an index, a value or a label is given: all three set at once)
        if index is _NONE and value is _NONE and label is _NONE:
            if self._nonempty and full[0][1] is None:
                # (as ipywidgets: a selection that can't be empty takes no None value, its first option's included)
                raise TraitError("The 'value' trait of a %s instance expected any value, not None" % type(self).__name__)
            object.__setattr__(self, "_index", 0 if full else None)
            object.__setattr__(self, "_label", full[0][0] if full else None)
            self.value = full[0][1] if full else None
        elif self._nonempty and (value is None or label is None):
            # (as ipywidgets: a selection that can't be empty, made with nothing selected, is an error)
            raise TraitError("Invalid selection: index out of bounds")
        else:
            given = [(name, v) for name, v in (("index", index), ("value", value), ("label", label)) if v is not _NONE]
            for name, v in given:
                getattr(self, "_valid_" + name)(v)
            if len(given) > 1:
                # (the option that is all of them. If none is, ipywidgets keeps whichever it happens to propagate last, by
                # the hashes of their names: here always the label, else the value, else the index)
                i = next((i for i, (text, x) in enumerate(full) if (index is _NONE or index == i)
                          and (value is _NONE or (x is None if value is None else x is not None and self.equals(x, value)))
                          and (label is _NONE or label == text)), None)
                if i is None:
                    name, v = given[-1]
                    if v is not None:
                        i = v if name == "index" else next(i for i, (text, x) in enumerate(full)
                                                           if (text == v if name == "label" else x is not None and self.equals(x, v)))
                object.__setattr__(self, "_index", i)
                object.__setattr__(self, "_label", None if i is None else full[i][0])
                self._value = None if i is None else full[i][1]
                return
            # (a trait given to the constructor is always a change, its default never having been set: it propagates)
            name, v = ("label", label) if label is not _NONE else ("value", value) if value is not _NONE else ("index", index)
            object.__setattr__(self, "_" + name, object())
            setattr(self, name, v)

    def _propagate_options(self, options):
        self._read_options()
        full = self._options_full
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

    # ---- index
    @property
    def index(self):
        return self._index

    def _valid_index(self, i):
        if i is None and self._nonempty:
            raise TraitError("Invalid selection: index out of bounds")
        if i is not None and not (isinstance(i, int) and 0 <= i < len(self._options_labels)):
            raise TraitError("Invalid selection: index out of bounds")
        return i

    @index.setter
    def index(self, i):
        self._set("index", self._valid_index(i), self._propagate_index)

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

    def _valid_value(self, v):
        if v is not None:
            try:
                v = next(x for x in self._options_values if self.equals(x, v))
            except StopIteration:
                raise TraitError("Invalid selection: value not found") from None
        return v

    @value.setter
    def value(self, v):
        self._set("value", self._valid_value(v), self._propagate_value)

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

    def _valid_label(self, label):
        if label is not None and label not in self._options_labels:
            raise TraitError("Invalid selection: label not found")
        return label

    @label.setter
    def label(self, label):
        self._set("label", self._valid_label(label), self._propagate_label)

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
    _extra = {"radio": True}


class ToggleButtons(_Selection):
    _buttons = True


class Select(_Selection):
    """A list box showing `rows` options."""

    def __init__(self, options=(), value=_NONE, description="", rows=5, **kw):
        object.__setattr__(self, "rows", rows)
        super().__init__(options, value, description, **kw)

    @property
    def _extra(self):
        return {"rows": max(1, int(self.rows))}


class SelectionSlider(_Selection):
    """A slider over the options (which can't be empty)."""
    _nonempty = True

    def _control(self):
        c = _interact._Slider(list(self._options_values), default=self.value, label=self.description or None)
        c.default = self._index if self._index is not None else 0
        c.spec_labels = list(self._options_labels)
        # (the page's value is the index)
        c.convert = lambda v: int(v)
        return c


class _Undefined:
    # The old value seen by an observer when a tuple is assigned before its default was read.
    def __repr__(self):
        return "traitlets.Undefined"


_UNDEFINED = _Undefined()


def _with_trait_order(init):
    # Save the caller's keyword order before Python binds options, value, description and rows.
    # ipywidgets adds options even when omitted and removes equals before passing traits to HasTraits.
    from functools import wraps

    @wraps(init)
    def wrapped(self, *args, **kw):
        names = dict.fromkeys(("options", "value", "description", "rows")[:len(args)])
        names.update(kw)
        names.pop("equals", None)
        names.pop("model_id", None)
        names.setdefault("options", ())
        self._init_names = names
        init(self, *args, **kw)

    return wrapped


class _MultipleSelection(_SelectionBase):
    """ipywidgets 8.1.8's _MultipleSelection (widget_selection.py, BSD-3-Clause, Project Jupyter Contributors).
    The three tuples are traits in their own right: a change to one may propagate back to it through another."""
    _default_index = ()

    def _init_selection(self, index, value, label):
        # Set the defaults together, without propagating them. In particular a range starts at (0, 0) with
        # empty value and label. Explicit traits are validated together and always propagate, even (0, 0).
        # The unsynced tuples acquire their empty defaults on first read. Before that even assigning () is a change.
        self._index, self._value, self._label = self._default_index, _UNDEFINED, _UNDEFINED
        # traitlets 5.16.1 HasTraits.__init__: first type-check in keyword order, then cross-validate
        # and finally notify in the same set order. Even options affects that order on equal values.
        names = self.__dict__.pop("_init_names")
        supplied = {"index": index, "value": value, "label": label}
        given = {}
        for name in names:
            if name in supplied:
                given[name] = self._tuple(name, supplied[name])
                setattr(self, "_" + name, given[name])
        traits = {"index", "value", "label", "options", "description", "description_allow_html",
                  "disabled", "layout", "style", "tabbable", "tooltip"}
        if self._nonempty:
            traits.update(("behavior", "continuous_update", "orientation", "readout"))
        else:
            traits.add("rows")
        changed = set(names) & traits
        for name in changed:
            if name in given:
                given[name] = getattr(self, "_validate_" + name)(given[name])
                setattr(self, "_" + name, given[name])
        for name in changed:
            if name in given:
                getattr(self, "_propagate_" + name)(given[name])

    def _propagate_options(self, options):
        self._read_options()
        self.index = self._default_index

    def _tuple(self, name, items):
        if not isinstance(items, (tuple, list)):
            raise TraitError("The '%s' trait of a %s instance expected a tuple, not the %s %r." %
                             (name, type(self).__name__, type(items).__name__, items))
        if not self._nonempty:  # SelectMultiple's typed tuples, as opposed to the range's untyped Tuple
            if name == "index":
                return tuple(self._integer(i) for i in items)
            if name == "label":
                return tuple(self._unicode(item) for item in items)
        return tuple(items)

    def _typed_item(self, name, item, expected):
        raise TraitError("The '%s' trait of a %s instance contains an %s, not the %s %r." %
                         (name, type(self).__name__, expected, type(item).__name__, item))

    @property
    def index(self):
        return self._index

    def _integer(self, i):
        if isinstance(i, int):
            return i
        from numbers import Number
        if isinstance(i, Number):
            try:
                integer = int(i)
                if integer == i:
                    return integer
            except (ValueError, OverflowError, TypeError):
                pass
        self._typed_item("index", i, "Int of a TypedTuple which expected an int")

    def _validate_index(self, indices):
        if not all(0 <= i < len(self._options_labels) for i in indices):
            raise TraitError("Invalid selection: index out of bounds")
        return indices

    @index.setter
    def index(self, index):
        self._set("index", self._validate_index(self._tuple("index", index)), self._propagate_index)

    def _propagate_index(self, index):
        label = tuple(self._options_labels[i] for i in index)
        value = tuple(self._options_values[i] for i in index)
        if self.label != label:
            self.label = label
        if self.value != value:
            self.value = value

    @property
    def value(self):
        if self._value is _UNDEFINED:
            self._value = ()
        return self._value

    def _find_value(self, v):
        try:
            return next(x for x in self._options_values if self.equals(x, v))
        except StopIteration:
            # As in ipywidgets' findvalue, a missing tuple supplies the format arguments.
            # Zero or several entries raise TypeError before the normal selection error.
            raise ValueError("%r not in array" % v) from None

    def _validate_value(self, value):
        try:
            return tuple(self._find_value(v) for v in value)
        except ValueError:
            raise TraitError("Invalid selection: value not found") from None

    @value.setter
    def value(self, value):
        self._set("value", self._validate_value(self._tuple("value", value)), self._propagate_value)

    def _propagate_value(self, value):
        index = tuple(self._options_values.index(v) for v in value)
        if self._index != index:
            self.index = index

    @property
    def label(self):
        if self._label is _UNDEFINED:
            self._label = ()
        return self._label

    def _validate_label(self, labels):
        if any(item not in self._options_labels for item in labels):
            raise TraitError("Invalid selection: label not found")
        return labels

    def _unicode(self, item):
        if isinstance(item, str):
            return item
        if isinstance(item, bytes):
            try:
                return item.decode("ascii")
            except UnicodeDecodeError as e:
                cls = type(self).__name__
                msg = "Could not decode %r for unicode trait 'None' of a %s instance." % (item, cls)
                raise TraitError("The 'label' trait of a %s instance contains  which expected "
                                 "<ipywidgets.widgets.trait_types.TypedTuple object at 0x%x>, not the str %r."
                                 % (cls, id(type(self).label), msg)) from e
        self._typed_item("label", item, "Unicode of a TypedTuple which expected a unicode string")

    @label.setter
    def label(self, label):
        self._set("label", self._validate_label(self._tuple("label", label)), self._propagate_label)

    def _propagate_label(self, label):
        index = tuple(self._options_labels.index(item) for item in label)
        if self._index != index:
            self.index = index


class _MultipleSelectionNonempty(_MultipleSelection):
    _nonempty = True

    @_with_trait_order
    def __init__(self, options=(), value=_NONE, description="", **kw):
        if len(options) == 0:
            raise TraitError("options must be nonempty")
        super().__init__(options, value, description, **kw)


class SelectionRangeSlider(_MultipleSelectionNonempty):
    """Two of the options (a tuple), on one slider; index and label are pairs too."""
    _default_index = (0, 0)

    def _validate_index(self, index):
        if len(index) != 2:
            raise TraitError("Invalid selection: index must have two values, but is %r" % (index,))
        if not all(0 <= i < len(self._options_labels) for i in index):
            raise TraitError("Invalid selection: index out of bounds: %s" % (index,))
        return index

    def _control(self):
        return _Spec({"kind": "range", "min": 0, "max": len(self._options_labels) - 1, "step": 1,
                      "value": [int(i) for i in self.index], "labels": self.labels, "ints": True},
                     lambda v: tuple(int(i) for i in v), self.description or None)


class SelectMultiple(_MultipleSelection):
    """Any number of the options (a tuple of them), from a list box showing `rows`; index and label are tuples."""

    @_with_trait_order
    def __init__(self, options=(), value=_NONE, description="", rows=5, **kw):
        self.rows = rows
        super().__init__(options, value, description, **kw)

    def _control(self):
        return _Spec({"kind": "multi", "options": self.labels, "value": [int(i) for i in self.index], "rows": max(1, int(self.rows))},
                     lambda v: tuple(int(i) for i in v), self.description or None)


class Checkbox(_Widget):
    def __init__(self, value=False, description="", **kw):
        super().__init__(bool(value), description, **kw)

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
        super().__init__(value, description, **kw)

    def _coerce(self, v):
        if isinstance(v, bool):
            return v
        if isinstance(v, int) and v in (0, 1):
            return bool(v)
        raise TraitError("The 'value' trait of a Valid instance expected a boolean, not %r" % (v,))

    def _control(self):
        return _Shown({"kind": "valid", "value": bool(self.value), "readout": str(self.readout)}, label=self.description or None)


class Text(_Widget):
    _type = str

    def __init__(self, value="", description="", placeholder="", **kw):
        self.placeholder = placeholder
        super().__init__(value if value is not None else "", description, **kw)

    def _parse(self, v):
        """The page's text as this widget's value, or the text itself if it isn't one (so the value is kept)."""
        if self._type is str or not isinstance(v, str):
            return v
        try:
            # (as ipywidgets: an integer's text only, never 1.9 as 1)
            return int(v.strip()) if self._type is int else float(v)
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
    _type = _bound = int

    def __init__(self, value=0, description="", step=1, **kw):
        self.step = step
        super().__init__(value, description, **kw)


class FloatText(Text):
    _type = _bound = float

    def __init__(self, value=0.0, description="", step=None, **kw):
        self.step = step
        super().__init__(value, description, **kw)


class BoundedIntText(IntText):
    """IntText held within [min, max]."""

    def __init__(self, value=0, min=0, max=100, step=1, description="", **kw):
        if self._bound is int:
            min, max, step = _default(min, 0), _default(max, 100), _default(step, 1)
        self.min, self.max = min, max
        super().__init__(value, description, step, **kw)

    def _coerce(self, v):
        return _clip(super()._coerce(v), self._type(self.min), self._type(self.max))


class BoundedFloatText(BoundedIntText):
    _type = _bound = float

    def __init__(self, value=0.0, min=0.0, max=100.0, step=None, description="", **kw):
        super().__init__(value, min, max, step, description, **kw)


class Textarea(Text):
    def __init__(self, value="", description="", rows=None, **kw):
        self.rows = rows
        super().__init__(value, description, **kw)

    def _page(self):
        return {"placeholder": str(self.placeholder or ""), "rows": int(self.rows or 3)}


class Password(Text):
    """Text typed hidden (its value is still plain text in Python and in the notebook's state); never in its repr."""

    def _page(self):
        return {"placeholder": str(self.placeholder or ""), "password": True}

    def __repr__(self):
        return "Password(description=%r)" % self.description if self.description else "Password()"


class Combobox(Text):
    """Text with suggestions; with ensure_option, the page takes only one of the options (Python may set any)."""

    def __init__(self, value="", options=(), description="", ensure_option=False, **kw):
        self.options, self.ensure_option = list(options), ensure_option
        super().__init__(value, description, **kw)

    def _page(self):
        return {"placeholder": str(self.placeholder or ""), "options": [str(o) for o in self.options],
                "ensure": bool(self.ensure_option)}

    def _page_set(self, v):
        # (checked again here: the options may have been replaced since the page checked; not taken, and the caller
        # draws the control again as it is)
        if not self.ensure_option or v == self._page_get() or v in [str(o) for o in self.options]:
            super()._page_set(v)


class ColorPicker(_Widget):
    def __init__(self, value="#1f77b4", description="", **kw):
        super().__init__(value, description, **kw)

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
        if self.description:
            return _Shown({"kind": "html", "plain": True, "value": str(self.value)}, label=self.description)
        return _interact._TextControl(self.value)


class HTML(Label):
    """HTML, drawn as the page draws a cell's HTML output (sanitized)."""

    def _control(self):
        return _Shown({"kind": "html", "value": str(self.value)}, label=self.description or None)


class HTMLMath(HTML):
    """HTML whose $...$, $$...$$, \\(...\\) and \\[...\\] are typeset as math (KaTeX), as Jupyter's HTMLMath does with MathJax."""

    def _control(self):
        return _Shown({"kind": "html", "value": str(self.value), "math": True}, label=self.description or None)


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
    _num = _bound = int

    def __init__(self, value=0, min=0, max=100, description="", bar_style="", orientation="horizontal", style=None, **kw):
        if self._bound is int:
            min, max = _default(min, 0), _default(max, 100)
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
        _Widget.__setattr__(self, name, v)

    def _coerce(self, v):
        return _clip(self._num(v), self._num(self.min), self._num(self.max))

    def _control(self):
        color = self.style.get("bar_color")
        return _Shown({"kind": "progress", "value": float(self.value), "min": float(self.min), "max": float(self.max),
                       "bar_style": self.bar_style, "color": str(color) if color else "",
                       "vertical": self.orientation == "vertical"}, label=self.description or None)


class FloatProgress(IntProgress):
    _num = _bound = float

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
        kw.pop("description", None)  # (taken and not kept, as ipywidgets' media have none)
        super().__init__(value, "", **kw)

    def _coerce(self, v):
        # (a memoryview of the bytes, as ipywidgets keeps them)
        if isinstance(v, str):
            v = v.encode()
        return memoryview(bytes(v or b""))

    @classmethod
    def from_file(cls, filename, **kw):
        """From a path, or a file object open for reading bytes."""
        if hasattr(filename, "read"):
            data = filename.read()
            name = str(getattr(filename, "name", ""))
        else:
            with open(filename, "rb") as f:
                data = f.read()
            name = str(filename)
        if "format" not in kw and "." in name:
            kw["format"] = name.rsplit(".", 1)[1].lower()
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
        return _Shown({"kind": "media", "tag": self._tag, "format": fmt, "value": base64.b64encode(bytes(self.value)).decode(),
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

    def __init__(self, value=0, min=0, max=100, step=1, interval=100, repeat=False, description="", playing=False,
                 show_repeat=True, **kw):
        self.interval, self.repeat, self.playing, self.show_repeat = interval, repeat, playing, show_repeat
        super().__init__(value, min, max, step, description, **kw)

    def _control(self):
        return _Spec({"kind": "play", "value": int(self.value), "min": int(self.min), "max": int(self.max),
                      "step": int(self.step), "interval": max(10, int(self.interval)), "repeat": bool(self.repeat),
                      "show_repeat": bool(self.show_repeat)},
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

    def _as_bound(self, name, v):
        if name != "step" and v is not None:
            self._check(v)
        return v

    def _iso(self, v):
        # (to the millisecond, as the page's inputs take it)
        if v is None:
            return ""
        t = v.isoformat()
        return re.sub(r"(\.\d{3})\d+", r"\1", t) if hasattr(v, "microsecond") else t

    def _control(self):
        step = getattr(self, "step", None)
        return _Spec({"kind": "date", "type": self._type, "value": self._iso(self.value), "min": self._iso(self.min),
                      "max": self._iso(self.max), "step": "" if step is None else step,
                      "tz": isinstance(self, DatetimePicker)},
                     lambda s: self._parse(s) if s else None, self.description or None)


class DatePicker(_Picker):
    def __init__(self, value=None, description="", min=None, max=None, step=1, **kw):
        self.step = step
        super().__init__(value, description, min, max, **kw)

    @staticmethod
    def _parse(s):
        import datetime
        return datetime.date.fromisoformat(s)

    def _iso(self, v):
        return "" if v is None else v.isoformat()[:10]

    def _check(self, v):
        import datetime
        # (a datetime is a date, and is kept as given; the page shows its day)
        if not isinstance(v, datetime.date):
            raise TraitError("DatePicker's value must be a datetime.date or None, not %r" % (v,))


class TimePicker(_Picker):
    _type = "time"

    def __init__(self, value=None, description="", min=None, max=None, step=60.0, **kw):
        self.step = step
        super().__init__(value, description, min, max, **kw)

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
            raise TraitError("DatetimePicker values needs to be timezone aware, not %r" % (v,))


class FileUpload(_Widget):
    """Files chosen on the page: value a tuple of dicts (name, type, size, last_modified, content: a memoryview)."""

    def __init__(self, accept="", multiple=False, description="Upload", value=(), **kw):
        self.accept, self.multiple = accept, multiple
        super().__init__(value, description, **kw)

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


_COLOR_NAMES = frozenset("""aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet
brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod
darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen
darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue
firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink
indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan
lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray
lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid
mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream
mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise
palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown
salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal
thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen transparent""".split())


def _is_color(c):
    c = str(c).strip()
    return (c.lower() in _COLOR_NAMES or re.fullmatch(r"#([0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})", c) is not None
            or re.fullmatch(r"(rgb|rgba|hsl|hsla)\([0-9.,%\s]+\)", c, re.I) is not None)


class TagsInput(_Widget):
    """A list of tags, added on the page by typing (Enter) and removed with their ×; allowed_tags, if given, the only
    ones (another, from Python, is a TraitError); allow_duplicates applies to the page's additions, as ipywidgets'."""
    _type = "text"
    _ordered = False

    def __init__(self, value=None, allowed_tags=None, allow_duplicates=True, description="", **kw):
        self.allowed_tags, self.allow_duplicates = list(allowed_tags or ()), allow_duplicates
        self.min, self.max = kw.pop("min", None), kw.pop("max", None)
        super().__init__(list(value or ()), description, **kw)

    def _one(self, t):
        return str(t)

    def _coerce(self, v):
        out = [self._one(t) for t in (v or ())]
        allowed = self.__dict__.get("allowed_tags")
        for t in out:
            if allowed and t not in allowed:
                raise TraitError("Tag value %s is not allowed, allowed tags are %r" % (t, allowed))
        return out

    def _shown(self, t):
        # (a float's nan or inf as text: JSON has neither)
        return repr(t) if isinstance(t, float) and t != t or t in (float("inf"), float("-inf")) else t

    def _control(self):
        return _Spec({"kind": "tags", "type": self._type, "value": [self._shown(t) for t in self.value],
                      "allowed": [self._shown(self._one(t)) for t in self.allowed_tags], "dups": bool(self.allow_duplicates),
                      "min": self.min, "max": self.max},
                     # (the page's tags as given: a value Python then changes is redrawn)
                     lambda v: list(v) if isinstance(v, list) else [], self.description or None)


class ColorsInput(TagsInput):
    _type = "color"

    def _one(self, t):
        if not _is_color(t):
            raise TraitError("The 'value' trait of a ColorsInput instance contains a Color of a List which expected a "
                             "valid HTML color, not %r" % (t,))
        return str(t)


class IntsInput(TagsInput):
    _type = "int"

    def _one(self, t):
        return int(t) if not isinstance(t, str) else int(t.strip())


class FloatsInput(IntsInput):
    _type = "float"

    def _one(self, t):
        return float(t)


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
    """Widgets drawn together (one group of controls): a Box and an HBox in a row, a VBox in a column, a GridBox in
    the grid its layout's grid_template_columns says."""
    _kind = "h"

    def __init__(self, children=(), **kw):
        super().__init__(None, "", **kw)
        self.children = tuple(children)

    def _columns(self):
        # (a GridBox's columns, as CSS grid-template-columns; only its plain forms: numbers, units, repeat(), minmax(),
        # fr, auto, and nothing that could be anything else on the page)
        cols = getattr(self.kw.get("layout"), "grid_template_columns", None)
        if self._kind != "grid" or not isinstance(cols, str):
            return None
        cols = cols.strip()
        ok = len(cols) <= 200 and re.fullmatch(r"[0-9a-z.%(), -]*", cols) and not re.search(r"[a-z]+\(", re.sub(r"\b(?:repeat|minmax|fit-content)\(", "", cols))
        return cols if ok else None

    def __repr__(self):
        return "%s(children=%r)" % (type(self).__name__, self.children)


class HBox(Box):
    _kind = "h"


class VBox(Box):
    _kind = "v"


class GridBox(Box):
    _kind = "grid"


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
