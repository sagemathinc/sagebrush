"""The Axes properties a plain plot doesn't set: margins, bounds, autoscale flags, box aspect, anchor, frame,
axisbelow and the color cycle. Each is imported by its method when first called."""

import math

from matplotlib.pyplot import _ANCHORS


def _prop_cycle(args, kwargs):
    """set_prop_cycle's colors, read and checked as matplotlib's rcsetup.cycler: a Cycler, (property, values) or
    property=values"""
    from matplotlib import Cycler, _v_cycle
    if not args and not kwargs:
        raise TypeError("cycler() must have positional OR keyword arguments")
    if len(args) > 2:
        raise TypeError("cycler() takes 0-2 positional arguments but %d were given" % len(args))
    if len(args) == 1:
        cyc = args[0]
        if not isinstance(cyc, Cycler):
            raise TypeError("If only one positional argument given, it must be a Cycler instance.")
    else:
        colors = None
        for prop, vals in ([args] if args else kwargs.items()):
            if prop not in ("color", "c"):
                if prop in _CYCLED:
                    raise NotImplementedError("set_prop_cycle(%s=...): Sagebrush cycles colors only" % prop)
                raise TypeError("Unknown artist property: %s" % (prop,))
            colors = vals
        cyc = Cycler("color", colors)
    try:
        return list(_v_cycle("axes.prop_cycle", cyc).by_key()["color"])
    except ValueError as e:
        raise ValueError(str(e).removeprefix("Key axes.prop_cycle: ")) from None


# (the other properties matplotlib cycles)
_CYCLED = ("linewidth", "linestyle", "facecolor", "edgecolor", "joinstyle", "capstyle", "fillstyle", "markerfacecolor",
           "markersize", "markeredgewidth", "markeredgecolor", "markevery", "alpha", "marker", "hatch", "hatchcolor",
           "dashes", "lw", "ls", "fc", "ec", "mfc", "mec", "mew", "ms")


def set_alpha(self, alpha):
    # (kept, and nothing drawn with it, as matplotlib's: neither the Axes' patch nor what is plotted reads it)
    from numbers import Real
    if alpha is not None and not isinstance(alpha, Real):
        raise TypeError("alpha must be numeric or None, not %s" % type(alpha))
    if alpha is not None and not 0 <= alpha <= 1:
        raise ValueError("alpha (%s) is outside 0-1 range" % alpha)
    self._artist_alpha = alpha


def set_anchor(self, anchor, share=False):
    if anchor not in _ANCHORS and not (isinstance(anchor, (tuple, list)) and len(anchor) == 2):
        raise ValueError("argument must be among %s" % ", ".join(_ANCHORS))
    axes = {id(ax): ax for a in ("x", "y") for ax in self._group(a)} if share else {0: self}
    for ax in axes.values():
        ax._anchor = anchor


def set_box_aspect(self, aspect=None):
    if aspect is not None:
        aspect = float(aspect)
        if not (math.isfinite(aspect) and aspect > 0):
            raise NotImplementedError("Axes.set_box_aspect(%r): Sagebrush's matplotlib takes a positive number"
                                      % (aspect,))
        for ax in self._twins():
            ax.set_adjustable("datalim")  # (as matplotlib's: an aspect of the data moves the limits)
    for ax in self._twins():
        ax._box_aspect = aspect


def set_frame_on(self, b):
    self._frameon = b
    if b and self._opts.pop("_frame_off", False):
        # (a pie's frame drawn again, without ticks, as matplotlib's pie takes them away)
        if not self._opts.get("_axis_off"):
            self._opts.pop("axes", None)
        for a in ("x", "y"):
            if self._opts.get(a + "ticks") is None:
                self._opts[a + "ticks"] = []


def set_axisbelow(self, b):
    if not isinstance(b, str) and b in (True, False):
        b = bool(b)
    elif b != "line":
        v = {"t": True, "y": True, "yes": True, "on": True, "true": True, "1": True, "f": False, "n": False,
             "no": False, "off": False, "false": False, "0": False}.get(b.lower()) if isinstance(b, str) else None
        if v is None:
            raise ValueError("%r cannot be interpreted as True, False, or \"line\"" % (b,))
        b = v
    self._axisbelow = b
    self._style["grid_above"], self._style["grid_z"] = b is False, 1.5 if b == "line" else None
    self._style["grid_level"] = 1.5 if b == "line" else 0.5 if b else 2.5


def _set_autoscale(self, a, on):
    if on is None or bool(on) == self._autoscale_on(a):
        return  # (None: as it is, as matplotlib's)
    pending = self._pending(a)
    if on and pending:
        self.autoscale(True, axis=a)
    elif on:
        self._set_lim(a, *self._view_now(a), auto=True, emit=False)
    else:
        lo, hi = self.__dict__.get("_viewat_" + a, (0.0, 1.0)) if pending else self._view_now(a)
        o = self._opts
        for k in ("_%sview", "_%sview_auto", "_%sview_rev", "_%sauto_kept", "_%sstale", "%sinvert"):
            o.pop(k % a, None)
        o[a + "min"], o[a + "max"], o["_" + a + "fixed"], o["_" + a + "off"] = lo, hi, True, True


def _set_margin(self, a, m):
    if m <= -0.5:
        raise ValueError("margin must be greater than -0.5")
    if len(self._group(a)) > 1:
        # (which of the Axes sharing the axis reads it first decides whose margin it is)
        raise NotImplementedError("Axes.set_%smargin on a shared axis is not in Sagebrush's matplotlib yet: set the "
                                  "margin before the axis is shared" % a)
    self._keep_view(a)
    self._request(a)
    self._opts[a + "margin"] = m
    if not self._autoscale_on(a):
        return
    if self._has_data(a) or self._opts.get("_" + a + "view_auto") or \
            tuple(self.__dict__["_viewat_" + a]) == (0.0, 1.0):
        self.autoscale(True, axis=a)
    else:
        # (no data: a view set, or a log axis' own, stays, as matplotlib's mutated viewLim)
        lo, hi = self.__dict__["_viewat_" + a]
        self._opts["_" + a + "view"], self._opts[a + "invert"] = (min(lo, hi), max(lo, hi)), bool(hi < lo)


def _set_bound(self, a, lower, upper):
    if upper is None and hasattr(lower, "__iter__"):
        lower, upper = lower
    lo, hi = getattr(self, "get_%sbound" % a)()
    lower, upper = lo if lower is None else lower, hi if upper is None else upper
    getattr(self, "set_%slim" % a)(*sorted((lower, upper), reverse=self._is_inverted(a)), auto=None)
