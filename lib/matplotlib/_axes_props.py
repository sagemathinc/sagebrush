"""The properties an Axes is made with (add_subplot, add_axes, plt.subplot, plt.axes and subplots' subplot_kw), and
Axes.set's: each through its setter, a name matplotlib has and Sagebrush doesn't draw refused, another matplotlib's
AttributeError. Imported when one is given. Ported from Matplotlib 3.11.1's _AxesBase.__init__ and
Artist._update_props (matplotlib License; NOTICE.md)."""
from matplotlib import _names

# (what changes nothing drawn here)
_INERT = frozenset("forward_navigation_events mouseover navigate picker rasterized".split())
# (Axes3D's own properties, beside those of _names.AXES)
_AXES3D = frozenset("autoscalez_on axes_class box_aspect computed_zorder focal_length proj_type shareview top_view xlim3d "
                    "ylim3d zbound zinverted zlim3d zmargin zscale zticklabels".split())
# (the properties without a setter here that are what they are given as: nothing to do)
_DEFAULT = {"agg_filter": (None,), "alpha": (None,), "anchor": ("C",), "animated": (False,), "axes_locator": (None,),
            "box_aspect": (None,), "clip_box": (None,), "clip_on": (True,), "clip_path": (None,), "frame_on": (True,),
            "in_layout": (True,), "navigate_mode": (None,), "path_effects": (None,), "sketch_params": (None,),
            "snap": (None,), "visible": (True,), "zorder": (0,)}


def _margin(ax, a, m):
    if m <= -0.5:
        raise ValueError("margin must be greater than -0.5")
    if not ax._has_data(a) and ax._opts.get("_" + a + "view") is None and not ax._pending(a) \
            and (ax._opts.get(a + "scale") == "log" or ax._opts.get(a + "autoscale_empty")):
        # (a view autoscaled from no data stays as it is, as matplotlib's: a log axis's is made when its scale is set)
        ax._opts["_" + a + "view"] = tuple(sorted(ax._xlim() if a == "x" else ax._ylim()))
    ax._request(a)
    ax._opts[a + "margin"] = float(m)
    ax._opts[a + "autoscale_empty"] = True  # (autoscaled without data too, as matplotlib's)


def _bound(ax, a, v):
    # (one value, the pair; a None keeps the bound there is)
    lo, hi = v if hasattr(v, "__iter__") else (v, None)
    old = sorted(getattr(ax, "get_%slim" % a)())
    pair = sorted((old[0] if lo is None else lo, old[1] if hi is None else hi), reverse=getattr(ax, a + "axis_inverted")())
    getattr(ax, "set_%slim" % a)(*pair, auto=None)


def _inverted(ax, a, v):
    if bool(v) != getattr(ax, a + "axis_inverted")():
        getattr(ax, "invert_%saxis" % a)()


def _shown(ax, a):
    """the view of the a axis before autoscaling was last asked for, not read since: matplotlib's viewLim"""
    was = ax.__dict__.get("_seen", {}).get(a)
    if was is None:
        return (0.0, 1.0)
    by, was = was
    now = [(g, g._prims, g._opts) for g, _, _ in was]
    first = ax._group(a)[0].__dict__
    shared = first.get("_shared_view_" + a)
    try:
        for g, g._prims, g._opts in was:
            pass
        # (the shared view, with the margins of the Axes that read it, unless this one has limits of its own)
        own = by not in ax._group(a) or ax._opts.get(a + "min") is not None or not by._autoscale_on(a)
        r = (ax if own else by)._panel().ranges(500, 400)
    finally:
        first["_shared_view_" + a] = shared
        for g, g._prims, g._opts in now:
            pass
    return r[:2] if a == "x" else r[2:4]


def _autoscale(ax, a, v):
    # (the flag alone, as matplotlib's set_autoscalex_on: the view stays until something asks for autoscaling; None
    # changes nothing)
    # (seen before any is set, which would read the other axis: one with nothing asked for as it is, another as it was)
    asked = [b for b in a if ax._pending(b)]
    r = ax._panel().ranges(500, 400) if v is not None and not v and len(asked) < len(a) else None
    for b in a:
        if v is None or bool(v) == ax._autoscale_on(b):
            continue
        o, pending = ax._opts, b in asked
        if not v:
            # (data not looked at since the view was last read: that view kept, 0 to 1 if none was)
            if pending:
                if o.get("_" + b + "view_auto"):
                    o[b + "autoscale_empty"] = True  # (autoscaled from no data, once it is on again)
                lim = _shown(ax, b)
            else:
                lim = r[:2] if b == "x" else r[2:4]
            o[b + "min"], o[b + "max"] = lim
            o["_" + b + "fixed"] = o["_" + b + "off"] = True
            for k in (b + "invert", "_" + b + "auto_kept", "_" + b + "view", "_" + b + "view_auto"):
                o.pop(k, None)
        elif pending:
            if None not in (o.get(b + "min"), o.get(b + "max")):
                o[b + "invert"] = bool(o[b + "max"] < o[b + "min"])
            for k in (b + "min", b + "max", "_" + b + "fixed", "_" + b + "off", "_" + b + "auto_kept"):
                o.pop(k, None)
        else:
            ax._set_lim(b, None, None, auto=True, emit=False)
            o.pop("_" + b + "off", None)


def _prop_cycle(ax, cyc):
    from matplotlib import rcParams
    from matplotlib.pyplot import to_color
    if cyc is None:
        cyc = rcParams["axes.prop_cycle"]
    if not hasattr(cyc, "by_key"):
        raise TypeError("If only one positional argument given, it must be a Cycler instance.")
    keys = cyc.by_key()
    if set(keys) != {"color"}:
        raise NotImplementedError("a prop_cycle of %s is not supported by sagebrush's matplotlib (one of colors is)"
                                  % ", ".join(sorted(keys)))
    ax._style["_cycle"], ax._style["_cycle_specs"] = [to_color(c) for c in keys["color"]], list(keys["color"])
    ax._ci = ax._pi = 0


_SETTERS = {"xmargin": (_margin, "x"), "ymargin": (_margin, "y"), "xbound": (_bound, "x"), "ybound": (_bound, "y"),
            "xinverted": (_inverted, "x"), "yinverted": (_inverted, "y"), "autoscale_on": (_autoscale, "xy"),
            "autoscalex_on": (_autoscale, "x"), "autoscaley_on": (_autoscale, "y")}


def update(ax, props):
    """each property set in turn, in the order given (Artist._update_props)"""
    flat = len(ax._axis_names) == 2
    for k, v in props.items():
        f = getattr(ax, "set_" + k, None)
        if flat and k in ("xscale", "yscale") and v in ("symlog", "asinh", "logit", "function", "functionlog"):
            raise NotImplementedError("a %r %s is not supported by sagebrush's matplotlib ('linear' and 'log' are)" % (v, k))
        if callable(f):
            f(v)
        elif flat and k in _SETTERS:
            f, a = _SETTERS[k]
            f(ax, a, v)
        elif flat and k == "prop_cycle":
            _prop_cycle(ax, v)
        elif k in _INERT or k in _DEFAULT and any(v is d or type(v) is type(d) and v == d for d in _DEFAULT[k]):
            pass
        elif "set_" + k in _names.AXES or not flat and k in _AXES3D:
            raise NotImplementedError("the Axes property %s=%r is not supported by sagebrush's matplotlib" % (k, v))
        else:
            raise AttributeError("%s.set() got an unexpected keyword argument %r" % (type(ax).__name__, k))


def set_props(ax, kw):
    """Axes.set: fc is facecolor's alias, one of the two"""
    if "fc" in kw and "facecolor" in kw:
        raise TypeError("Got both %r and %r, which are aliases of one another" % tuple(k for k in kw if k in ("fc", "facecolor")))
    update(ax, kw)


def make(ax, kw):
    """a new Axes given the keywords it is made with, as _AxesBase.__init__ takes them: the axes shared first, then the
    scales, then the other properties in the order given. A 3-D Axes' elev, azim and roll are its view, the one
    view_init() goes back to."""
    kw = dict(kw)
    for k, args in (("figure", "an Axes made in a figure takes no figure="),
                    ("rect", "'rect' cannot be used together with positional arguments")):
        if k in kw:
            raise TypeError(args)
    if kw.pop("axes_class", None) is not None:
        raise NotImplementedError("axes_class= is not supported by sagebrush's matplotlib")
    for a in ax._axis_names:
        other = kw.pop("share" + a, None)
        if other is not None:
            getattr(ax, "share" + a)(other)
    if len(ax._axis_names) == 3:
        view = [kw.pop(k, None) for k in ("elev", "azim", "roll")]
        if any(v is not None for v in view):
            ax._view0 = tuple(d if v is None else v for v, d in zip(view, ax._view0))
            ax.view_init()
    first = {}
    if kw.get("facecolor") is not None:
        first["facecolor"] = kw["facecolor"]
    if not kw.pop("frameon", True):
        if callable(getattr(ax, "set_frame_on", None)):
            first["frame_on"] = False
        else:
            ax._opts["_frameless"] = True
    for k in ("box_aspect", "xscale", "yscale"):
        if kw.get(k) is not None:
            first[k] = kw[k]
    for k in ("facecolor", "box_aspect", "xscale", "yscale"):
        kw.pop(k, None)
    update(ax, {**first, **kw})
