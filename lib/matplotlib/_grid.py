"""The grid lines Axes.grid(which=, axis=, **style), tick_params(grid_*=) and rcParams' axes.grid.* ask for, kept as
matplotlib keeps them: a line for the major and one for the minor ticks of each axis, on or off, which each call changes
in turn. Imported when a grid other than the plain one is asked for."""
import math

from matplotlib import rcParams

_ALIASES = {"aa": "antialiased", "c": "color", "ds": "drawstyle", "ls": "linestyle", "lw": "linewidth", "mec": "markeredgecolor",
            "mew": "markeredgewidth", "mfc": "markerfacecolor", "mfcalt": "markerfacecoloralt", "ms": "markersize"}
# (what matplotlib draws of a grid line and Sagebrush doesn't, unless it is given as nothing)
_UNDRAWN = frozenset("agg_filter clip_path drawstyle gapcolor marker path_effects sketch_params".split())
_INERT = frozenset("animated antialiased clip_box dash_capstyle dash_joinstyle data figure fillstyle gid in_layout label "
                   "markeredgecolor markeredgewidth markerfacecolor markerfacecoloralt markersize markevery mouseover picker "
                   "pickradius rasterized snap solid_capstyle solid_joinstyle transform url xdata ydata zorder".split())
KINDS = [(a, k) for a in "xy" for k in ("major", "minor")]


def _rc_on(a, kind, axis=True):
    return bool(rcParams["axes.grid"]) and rcParams["axes.grid.which"] in (kind, "both") \
        and (not axis or rcParams["axes.grid.axis"] in (a, "both"))


def rc_state():
    """the lines on in a new Axes by rcParams: axes.grid.axis is of the major ticks' lines alone, as matplotlib's
    (Axis.clear turns on those of the minor ticks, whichever the axis)"""
    return {(a, k): _rc_on(a, k, k == "major") for a, k in KINDS}


def state(ax):
    """({(axis, kind): on}, {(axis, kind): its line's own properties}) of an Axes, copies"""
    kept = ax._opts.get("_grid_state")
    if kept is not None:
        return dict(kept[0]), {q: dict(v) for q, v in kept[1].items()}
    on = ax._style.get("_grid_on")
    if on is None:
        shown = bool(ax._opts.get("grid", ax._style.get("grid", False)))
        on = {q: shown and q[1] == "major" for q in KINDS}
    return dict(on), {q: {} for q in KINDS}


def keep(ax, on, lines):
    ax._opts["_grid_state"] = (on, lines)
    # (a line's own visibility, grid_visible=, over the grid's, on or off)
    ax._opts["grid"] = any(lines[q].get("visible", on[q]) for q in KINDS)


def _has_alpha(c):
    if isinstance(c, str):
        return c[:1] == "#" and len(c) in (5, 9)
    return len(c) == 4 or len(c) == 2 and (c[1] is not None or _has_alpha(c[0]))


def changes(kw):
    """the changes Line2D's keywords make to a grid line, checked as matplotlib checks them"""
    from matplotlib.colors import to_rgba
    seen, out = {}, {}
    for k in kw:
        n = _ALIASES.get(k, k)
        if n not in ("alpha", "clip_on", "color", "dashes", "linestyle", "linewidth", "visible") and n not in _UNDRAWN \
                and n not in _INERT:
            raise ValueError("keyword grid_%s is not recognized; valid keywords are grid_color, grid_alpha, grid_linewidth, "
                             "grid_linestyle and the other properties of a line" % k)
        if n in seen:
            raise TypeError("Got both %r and %r, which are aliases of one another" % (seen[n], k))
        seen[n] = k
    for k, v in kw.items():
        n = _ALIASES.get(k, k)
        if n == "color":
            try:
                out["color"] = to_rgba(v)
            except ValueError:
                raise ValueError("%r is not a valid value for color" % (v,)) from None
            # (a color's own alpha is the line's when no alpha is given with it)
            if _has_alpha(v) and "alpha" not in seen:
                out["color"], out["alpha"] = out["color"][:3] + (1.0,), out["color"][3]
            if isinstance(v, str) and v.lower() == "none":
                out["color"] = None
        elif n == "alpha":
            if v is not None and (isinstance(v, (str, bytes)) or not hasattr(v, "__float__")):
                raise TypeError("alpha must be numeric or None, not %s" % type(v))
            if v is not None and not 0 <= v <= 1:
                raise ValueError("alpha (%s) is outside 0-1 range" % (v,))
            out["alpha"] = None if v is None else float(v)
        elif n == "linewidth":
            out["width"] = float(v)
        elif n in ("linestyle", "dashes"):
            from matplotlib.patches import _dash_pattern, _LS_NAMES
            if n == "dashes":
                v = "-" if len(v) == 0 or tuple(v) == (None, None) else (0, tuple(v))
            if isinstance(v, str) and v not in _LS_NAMES:
                raise ValueError("%r is not a valid value for ls." % v)
            pattern = _dash_pattern(v)
            out["dash"] = "off" if v in ("None", "none", " ", "") else pattern
        elif n == "visible":
            out["visible"] = bool(v)
        elif n == "clip_on":
            out["clip"] = bool(v)
        elif n == "marker":
            from matplotlib.pyplot import _not_drawn
            if v is not None and v not in ("None", "none", "", " "):
                from matplotlib.pyplot import _proxy_marker
                try:
                    _proxy_marker(v)
                except NotImplementedError:
                    pass  # (a marker of matplotlib's)
                _not_drawn("grid", k)
        if "dash" in out or "width" in out:
            # (a dash is scaled by the width when either is set, by rcParams as they are then)
            out["scale"] = bool(rcParams["lines.scale_dashes"])
        if n in _UNDRAWN and n != "marker" and v is not None and v != "default":
            from matplotlib.pyplot import _not_drawn
            _not_drawn("grid", k)
    return out


_STYLE = ("grid_color", "grid_width", "grid_alpha", "_grid_dash", "_grid_scale")


def rc_style():
    """the grid line's style rcParams give, where they aren't the defaults: an Axes keeps it from when it is made"""
    from matplotlib.colors import to_rgba
    from matplotlib.patches import _dash_pattern
    from matplotlib.pyplot import PT, to_color
    g, st = rcParams._given, {}
    if g("grid.linewidth") is not None:
        st["grid_width"] = float(g("grid.linewidth")) * PT  # (points, drawn in pixels)
    if g("grid.alpha") is not None:
        st["grid_alpha"] = float(g("grid.alpha"))
    c = g("grid.color")
    if c is not None:
        st["grid_color"] = to_color(c)
        if _has_alpha(c):
            # (a color's own alpha is the line's, over grid.alpha)
            c = to_rgba(c)
            st["grid_color"], st["grid_alpha"] = to_color(c[:3]), c[3]
    ls = g("grid.linestyle")
    if ls is not None:
        st["_grid_dash"] = "off" if ls in ("None", "none", " ", "") else _dash_pattern(ls)
        st["_grid_scale"] = bool(rcParams["lines.scale_dashes"])
    return st


def grid(ax, visible, which, axis, kw):
    if axis not in ("x", "y", "both"):
        raise ValueError("%r is not a valid value for axis. Supported values are 'x', 'y', 'both'" % (axis,))
    warns = bool(kw) and visible is not None and not visible
    if kw:
        visible = True
    which = which.lower()
    if which not in ("major", "minor", "both"):
        raise ValueError("%r is not a valid value for which. Supported values are 'major', 'minor', 'both'" % (which,))
    new = changes(kw)
    on, lines = state(ax)
    for a, k in KINDS:
        if warns and k == "major" and axis in (a, "both"):
            import warnings
            warnings.warn("First parameter to grid() is false, but line properties are supplied. The grid will be "
                          "enabled.", UserWarning, stacklevel=3)
        if axis in (a, "both") and which in (k, "both"):
            on[a, k] = not on[a, k] if visible is None else bool(visible)
            # (the line's visibility is the grid's, which grid_visible= may have changed since)
            lines[a, k].pop("visible", None)
            lines[a, k].update(new)
    keep(ax, on, lines)


def tick_params(ax, axis, which, new, reset):
    """tick_params(grid_*=, reset=): the lines changed (new, from changes()), after reset=True has made them rcParams'"""
    on, lines = state(ax)
    for a, k in KINDS:
        if axis in (a, "both") and which in (k, "both"):
            if reset:
                # (the lines made anew by rcParams as they are now, which may not be those the Axes was made with)
                now = rc_style()
                same = all(now.get(o) == ax._style.get(o) for o in _STYLE)
                on[a, k], lines[a, k] = _rc_on(a, k, False), {} if same else {"rc": now}
            lines[a, k].update(new)
    keep(ax, on, lines)


def _log_minor(ax, a, lo, hi):
    """a log axis's minor ticks: matplotlib's LogLocator with the scale's subs, 2 to 9 by default. Ported from
    Matplotlib 3.11.1 (ticker.LogLocator.tick_values), Matplotlib License (PSF-based)."""
    from matplotlib._axes_geometry import _log_decades, _tick_space
    subs = ax._opts.get("_" + a + "subs")
    emin, emax = math.ceil(math.log10(lo)), math.floor(math.log10(hi))
    n = emax - emin + 1
    if subs is None or isinstance(subs, str):
        if n >= 10:
            return [] if subs in (None, "auto") else [10.0 ** e for e in range(emin, emax + 1)]
        subs = [float(v) for v in range(2 if subs in (None, "auto") else 1, 10)]
    else:
        subs = [float(v) for v in subs]
    decades = _log_decades(lo, hi, _tick_space(ax, a))
    stride = decades[1] - decades[0]
    if len(subs) > 1 or len(subs) == 1 and subs[0] != 1.0:
        at = [s * 10.0 ** e for e in range(emin - 1, emax + 1) for s in subs] if stride == 1 or n <= 1 else []
    else:
        at = [10.0 ** e for e in decades]
    if len(subs) > 1 and stride == 1 and len(decades) - 2 + sum(lo <= v <= hi for v in at) <= 1:
        from _graphics import mpl_ticks
        return mpl_ticks(lo, hi, 9)
    return at


def _minor(ax, a, both=False):
    """where the minor ticks of an axis are when none are set, a function of its view and major ticks: a log axis's;
    both, none where Sagebrush draws a major line"""
    if ax._opts.get("_" + a + "minor") is not None or (ax.get_xscale() if a == "x" else ax.get_yscale()) != "log":
        return None
    from matplotlib.pyplot import _minor_kept
    from matplotlib._axes_geometry import _log_decades, _tick_space

    def places(lo, hi, major):
        if not 0 < lo <= hi < math.inf:
            return []
        if ax._opts.get(a + "ticks") is None:
            # (matplotlib's own major ticks, the decades: Sagebrush ticks other values where a view has none)
            major = (major if both else []) + [10.0 ** e for e in _log_decades(lo, hi, _tick_space(ax, a)) if abs(e) < 308]
        return _minor_kept(_log_minor(ax, a, lo, hi), major, lo, hi, True)
    return places


def drawn(ax):
    """the panel's "gridlines": for each axis and kind of tick with lines drawn, their color, alpha, width, dash (pixels),
    clipping and, for minor ticks not set, their places ("at", _minor); what isn't there is the panel's own. None: the plain grid"""
    from matplotlib.colors import to_rgba
    from matplotlib.pyplot import PT, to_color
    from matplotlib.patches import _dash_px
    on, lines = state(ax)
    if all(on[a, "major"] and not on[a, "minor"] and not lines[a, "major"] for a in "xy") and "_grid_dash" not in ax._style:
        return None
    out = {}
    for q in KINDS:
        ln, st = lines[q], {}
        if not ln.get("visible", on[q]):
            continue
        style = ln.get("rc", ax._style)
        if "rc" in ln:
            # (made anew by other rcParams than the panel's: all of its style its own, plain lines as faint as ever)
            st["color"], st["width"] = style.get("grid_color") or "currentColor", style.get("grid_width", 1)
            st["alpha"] = style.get("grid_alpha", None if "grid_color" in style else 0.15)
        width = ln.get("width", style["grid_width"] / PT if "grid_width" in style else float(rcParams["grid.linewidth"]))
        dash = ln["dash"] if "dash" in ln else style.get("_grid_dash")
        if dash == "off" or width <= 0 or "color" in ln and ln["color"] is None:
            continue
        if "width" in ln:
            st["width"] = width * PT
        if dash is not None and dash[1]:
            f = width if ln.get("scale", style.get("_grid_scale", True)) else 1.0
            st["dash"], st["offset"] = _dash_px((dash[0] * f, [v * f for v in dash[1]]))
        if "color" in ln or "alpha" in ln:
            # (an alpha given alone is over the rc color, matplotlib's own, not over the page's faint one)
            # (and over the color's own alpha)
            c = ln.get("color") or to_rgba(style.get("grid_color") or rcParams["grid.color"])
            alpha = ln["alpha"] if "alpha" in ln else style.get("grid_alpha", 1.0)
            st["color"], st["alpha"] = to_color(c[:3]), c[3] if alpha is None else alpha
        if not ln.get("clip", True):
            st["clip"] = False
        if q[1] == "minor":
            st["at"] = _minor(ax, q[0], (q[0], "major") in out)
        out[q] = st
    return out
