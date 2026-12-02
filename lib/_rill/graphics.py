"""Base graphics (design/rill.md A5): plot(), points(), lines() and abline(), drawn with lib/_graphics.py, Sagebrush's
own SVG renderer, as the other modes' figures are.

What R does, observed with the corpus oracle (R 4.5.3) as a black box and read in R's documentation (?plot.default,
?plot.xy, ?points, ?lines, ?abline, ?par):

- plot(x, y) starts a new page; points(), lines() and abline() draw on the current one, and with none R's error is
  "plot.new has not been called yet", from plot.xy (points, lines) or int_abline (abline).
- The axes cover the data's range extended by 4% at each end (par's xaxs = "r"); their ticks are the "pretty"
  values inside that range, labelled as format() writes them.
- plot(x) alone plots x against its index: xlab "Index", ylab x's expression.  Without xlab and ylab the labels are
  the arguments' expressions, deparsed.
- Each of these returns NULL, invisibly.

Where the figure goes: a session shows figures only when its host asked for them (host_shows_figures, which the R
notebook and the Jupyter kernel call when they start a session): the page drawn by a cell is shown once, at the end
of that cell (show_figure), as an SVG in the notebook's display protocol.  Without that, as under Rscript, nothing
is drawn or printed (R writes Rplots.pdf; Rill writes no file).
"""

import _graphics

from . import fmt
from .args import match
from .eval import NotSupported, RError, MISSING
from .values import NULL, RList, RVector, Sym

# the page size, in pixels: R's default device is 7 inches square
_SIZE = 504


def _call(text):
    """The call R names in an error raised inside one of its graphics functions, as R 4.5.3 writes it."""
    from .parse import parse
    return parse(text)[0]


def _error(message, call_text, frames):
    e = RError(message, _call(call_text))
    e.frames = frames
    return e


class Page:
    """The current plot: its window (par("usr")), labels, and what was drawn on it, in order."""

    def __init__(self, usr, xlab, ylab, main):
        self.usr, self.xlab, self.ylab, self.main = usr, xlab, ylab, main
        self.items = []


def _page(sess):
    return getattr(sess, "graphics_page", None)


def _new_page(sess, page):
    """page becomes the current one; one the host hasn't been shown yet is shown first, as R shows each page."""
    show_figure(sess)
    sess.graphics_page = page
    sess.graphics_shown = False


def show_figure(sess):
    """Show the current page to the host, if it shows figures and the page changed since it was last shown."""
    page = _page(sess)
    if page is None or getattr(sess, "graphics_shown", True) or not getattr(sess, "shows_figures", False):
        return
    sess.graphics_shown = True
    _graphics.host_display(_Figure(page))


def end_cell(sess):
    """A notebook cell ended: its page was shown, and the next cell starts with none (as IRkernel's)."""
    show_figure(sess)
    sess.graphics_page = None


# ------------------------------------------------------------------ arguments

_GRAPHICAL = ("col", "pch", "lwd", "lty", "cex", "bg")


def _arg(args, name, default=MISSING):
    for n, v in args:
        if n == name:
            return v
    return default


def _check_dots(args, own, fn):
    for n, _ in args:
        if n not in own and n not in _GRAPHICAL:
            raise NotSupported("%s(%s =)" % (fn, n) if n else "%s() with more unnamed arguments" % fn)


def _numbers(v, what):
    """A numeric (or logical) vector's values as floats, None for NA."""
    from .factors import is_factor
    if not isinstance(v, RVector) or v.type not in ("logical", "integer", "double") or is_factor(v):
        raise NotSupported("%s of this kind of value" % what)
    return [None if e is None else float(e) for e in v.data]


def _string1(v, what):
    if v is MISSING or v is NULL:
        return None
    if isinstance(v, RVector) and v.type == "character" and len(v.data) == 1 and v.data[0] is not None:
        return v.data[0]
    raise NotSupported("%s other than one string" % what)


def _number1(v, what, default):
    if v is MISSING or v is NULL:
        return default
    if isinstance(v, RVector) and v.type in ("integer", "double") and len(v.data) == 1 and v.data[0] is not None:
        return float(v.data[0])
    raise NotSupported("%s other than one number" % what)


def _lim(v, what):
    if v is MISSING or v is NULL:
        return None
    xs = _numbers(v, what)
    if len(xs) != 2 or None in xs:
        raise NotSupported("%s other than two numbers" % what)
    return xs[0], xs[1]


# R's palette (?palette: "R4", the default since R 4.0.0), for a number as a colour
_PALETTE = ("black", "#DF536B", "#61D04F", "#2297E6", "#28E2E5", "#CD0BBC", "#F5C710", "gray62")


def _colour(v, fn, call_text, frames):
    """col as a CSS colour (one for every point), or None for R's default (the page's ink)."""
    if v is MISSING or v is NULL:
        return None
    if not isinstance(v, RVector) or len(v.data) != 1 or v.data[0] is None:
        raise NotSupported("%s(col =) other than one colour" % fn)
    c = v.data[0]
    if v.type in ("integer", "double"):
        k = int(c)
        if k != c or k < 0:
            raise NotSupported("%s(col =) other than a whole number" % fn)
        return None if k == 0 else _PALETTE[(k - 1) % 8]
    if v.type != "character":
        raise NotSupported("%s(col =) of this kind of value" % fn)
    s = c.strip()
    if s.startswith("#") and len(s) in (7, 9) and all(ch in "0123456789abcdefABCDEF" for ch in s[1:]):
        return s
    low = s.lower().replace(" ", "")
    for gray in ("gray", "grey"):
        if low.startswith(gray) and low[len(gray):].isdigit() and int(low[len(gray):]) <= 100:
            level = round(int(low[len(gray):]) * 255 / 100)
            return "#%02X%02X%02X" % (level, level, level)
    if low in _CSS_NAMES:
        return _graphics.to_color(low)
    if low in _NOT_R:
        raise NotSupported("%s(col =) of a colour name R may not have" % fn)
    raise _error("invalid color name '%s'" % c, call_text, frames)


# the colour names R and CSS share with the same meaning, that a demo uses (R's colors() has 657; the rest are refused
# until they are checked against the oracle, never drawn in another colour)
_CSS_NAMES = frozenset((
    "black", "white", "red", "green", "blue", "cyan", "magenta", "yellow", "gray", "grey", "orange", "purple",
    "brown", "pink", "darkgreen", "darkblue", "darkred", "darkorange", "lightblue", "lightgreen", "lightgray",
    "lightgrey", "navy", "steelblue", "skyblue", "tomato", "gold", "violet", "salmon", "maroon", "orchid",
    "turquoise", "forestgreen", "firebrick", "darkgray", "darkgrey", "coral", "khaki", "beige", "tan", "wheat"))
# (CSS names whose R meaning differs or that R doesn't have: refused rather than guessed)
_NOT_R = frozenset(("lime", "aqua", "fuchsia", "olive", "silver", "teal", "rebeccapurple"))


# pch: R's plotting symbols (?points) as the renderer's markers, (marker, filled)
_PCH = {0: ("s", False), 1: ("o", False), 2: ("^", False), 3: ("+", True), 4: ("x", True), 15: ("s", True),
        16: ("o", True), 17: ("^", True), 19: ("o", True), 20: (".", True)}


def _pch(v, fn):
    if v is MISSING or v is NULL:
        return 1
    if isinstance(v, RVector) and v.type in ("integer", "double") and len(v.data) == 1 and v.data[0] in _PCH:
        return int(v.data[0])
    raise NotSupported("%s(pch =) other than one of %s" % (fn, ", ".join(str(k) for k in sorted(_PCH))))


def _style(args, fn, call_text, frames):
    _number1(_arg(args, "cex"), "%s(cex =)" % fn, 1.0)
    if _arg(args, "bg") is not MISSING or _arg(args, "lty") is not MISSING:
        raise NotSupported("%s(bg =, lty =)" % fn)
    return {"col": _colour(_arg(args, "col"), fn, call_text, frames), "pch": _pch(_arg(args, "pch"), fn),
            "lwd": _number1(_arg(args, "lwd"), "%s(lwd =)" % fn, 1.0)}


def _xy(sess, call, args, fn, call_text, frames):
    """(xs, ys, x's expression, whether y was given) for plot(x, y), points(x, y) and lines(x, y): y missing means x
    against its index."""
    x, y = _arg(args, "x"), _arg(args, "y")
    if x is MISSING:
        raise NotSupported("%s() without x" % fn)
    xs = _numbers(x, "%s(x =)" % fn)
    if y is MISSING or y is NULL:
        return [float(i) for i in range(1, len(xs) + 1)], xs, False
    ys = _numbers(y, "%s(y =)" % fn)
    if len(xs) != len(ys):
        if fn == "plot":
            raise _error("'x' and 'y' lengths differ", "xy.coords(x, y, xlabel, ylabel, log)",
                         ["plot", "plot.default", "xy.coords"])
        raise _error("'x' and 'y' lengths differ", "xy.coords(x, y)", frames + ["xy.coords"])
    return xs, ys, True


def _expression(call, formal, sig):
    """The expression the call gave for `formal`, or None (passed through ..., or not given)."""
    plan = match(call, sig, None)
    if plan is None:
        return None
    for j, f in enumerate(plan):
        if f == formal:
            e = call.args[j][1]
            return None if isinstance(e, Sym) and e.name == "..." else e
    return None


def _label(call, formal, sig):
    e = _expression(call, formal, sig)
    if e is None:
        raise NotSupported("plot() of arguments passed through ... without xlab and ylab")
    return fmt.deparse(e)


def _type(args, default, fn, call_text, frames):
    t = _string1(_arg(args, "type"), "%s(type =)" % fn) or default
    if t not in ("p", "l", "b", "o", "n"):
        if t in ("h", "s", "S", "c"):
            raise NotSupported("%s(type = \"%s\")" % (fn, t))
        raise _error("invalid plot type '%s'" % t, call_text, frames)
    return t


def _window(lo_hi, values, which):
    """par("usr") along one axis: the limits given, or the finite values' range, extended by 4% at each end."""
    if lo_hi is None:
        finite = [v for v in values if v is not None and v == v and abs(v) != float("inf")]
        if not finite:
            # (R's error comes with min()'s and max()'s warnings: refused until they are modelled)
            raise NotSupported("plot() without finite %s values" % which)
        lo, hi = min(finite), max(finite)
    else:
        lo, hi = lo_hi
    if lo == hi:
        # (a single value: R widens the window around it; refused until checked against the oracle)
        raise NotSupported("plot() of a single distinct %s value" % which)
    d = (hi - lo) * 0.04
    return lo - d, hi + d


# ------------------------------------------------------------------ the builtins

def _plot_sig():
    from .base import FORMALS
    return FORMALS["plot"]


def plot(sess, call, args):
    """plot(x, y, ...) of numbers: plot.default's points, lines or both."""
    frames = ["plot", "plot.default", "plot.xy"]
    own = ("x", "y", "type", "xlim", "ylim", "main", "xlab", "ylab")
    _check_dots(args, own, "plot")
    for n in ("log", "sub", "asp"):
        if _arg(args, n) is not MISSING:
            raise NotSupported("plot(%s =)" % n)
    xs, ys, has_y = _xy(sess, call, args, "plot", "plot.xy(xy, type, ...)", frames)
    t = _type(args, "p", "plot", "plot.xy(xy, type, ...)", frames)
    style = _style(args, "plot", "plot.xy(xy, type, ...)", frames)
    sig = _plot_sig()
    xlab, ylab = _string1(_arg(args, "xlab"), "plot(xlab =)"), _string1(_arg(args, "ylab"), "plot(ylab =)")
    if xlab is None:
        xlab = _label(call, "x", sig) if has_y else "Index"
    if ylab is None:
        ylab = _label(call, "y" if has_y else "x", sig)
    pairs = [(x, y) for x, y in zip(xs, ys)]
    usr = (_window(_lim(_arg(args, "xlim"), "plot(xlim =)"), xs, "x") +
           _window(_lim(_arg(args, "ylim"), "plot(ylim =)"), ys, "y"))
    page = Page(usr, xlab, ylab, _string1(_arg(args, "main"), "plot(main =)"))
    _new_page(sess, page)
    if t != "n":
        page.items.append(("xy", pairs, t, style))
    sess.visible = False
    return NULL


def _low_level(sess, call, args, fn, default_type):
    frames = [fn, fn + ".default", "plot.xy"]
    page = _page(sess)
    _check_dots(args, ("x", "y", "type"), fn)
    xs, ys, _ = _xy(sess, call, args, fn, "plot.xy(xy.coords(x, y), type = type, ...)", frames)
    t = _type(args, default_type, fn, "plot.xy(xy.coords(x, y), type = type, ...)", frames)
    style = _style(args, fn, "plot.xy(xy.coords(x, y), type = type, ...)", frames)
    if page is None:
        raise _error("plot.new has not been called yet", "plot.xy(xy.coords(x, y), type = type, ...)", frames)
    if t != "n":
        page.items.append(("xy", list(zip(xs, ys)), t, style))
        sess.graphics_shown = False
    sess.visible = False
    return NULL


def points(sess, call, args):
    """points(x, y, ...): points on the current plot."""
    return _low_level(sess, call, args, "points", "p")


def lines(sess, call, args):
    """lines(x, y, ...): a line through the points, on the current plot."""
    return _low_level(sess, call, args, "lines", "l")


def abline(sess, call, args):
    """abline(a, b, h, v, reg, coef, ...): straight lines on the current plot; a may be a fitted lm (its intercept
    and slope)."""
    frames = ["abline", "int_abline"]
    where = "int_abline(a = a, b = b, h = h, v = v, untf = untf, ...)"
    _check_dots(args, ("a", "b", "h", "v", "reg", "coef"), "abline")
    for n in ("reg", "coef", "untf"):
        if _arg(args, n) is not MISSING:
            raise NotSupported("abline(%s =)" % n)
    style = _style(args, "abline", where, frames)
    a, b = _arg(args, "a"), _arg(args, "b")
    lines = []
    if isinstance(a, RList):
        a, b = _lm_coef(a)
        lines.append(("ab", a, b))
    elif a is not MISSING and a is not NULL:
        av = _numbers(a, "abline(a =)")
        if len(av) == 2 and b in (MISSING, NULL):
            lines.append(("ab", av[0], av[1]))
        elif len(av) == 1 and b not in (MISSING, NULL):
            bv = _numbers(b, "abline(b =)")
            if len(bv) != 1:
                raise NotSupported("abline(b =) other than one number")
            lines.append(("ab", av[0], bv[0]))
        else:
            raise NotSupported("abline(a =) of this length")
    elif b is not MISSING and b is not NULL:
        raise NotSupported("abline(b =) without a")
    for n, kind in (("h", "h"), ("v", "v")):
        v = _arg(args, n)
        if v is not MISSING and v is not NULL:
            lines.extend((kind, e) for e in _numbers(v, "abline(%s =)" % n) if e is not None)
    page = _page(sess)
    if page is None:
        raise _error("plot.new has not been called yet", where, frames)
    for line in lines:
        page.items.append(("line", line, style))
    if lines:
        sess.graphics_shown = False
    sess.visible = False
    return NULL


def _lm_coef(fit):
    """A fitted lm's intercept and slope (its first two coefficients), for abline."""
    cls = fit.attrs.get("class") if fit.attrs else None
    if cls is None or "lm" not in cls.data:
        raise NotSupported("abline() of a list other than a fitted lm")
    names = fit.attrs.get("names")
    coef = fit.data[names.data.index("coefficients")] if names is not None and "coefficients" in names.data else None
    if not isinstance(coef, RVector) or len(coef.data) != 2 or None in coef.data:
        raise NotSupported("abline() of an lm fit without exactly an intercept and a slope")
    return float(coef.data[0]), float(coef.data[1])


# ------------------------------------------------------------------ drawing

def _ticks(lo, hi):
    """The axis ticks inside [lo, hi], as R's graphics engine chooses them."""
    # (a stand-in until Rill's pretty() lands, with the graphics engine's settings ?pretty documents)
    eps = (hi - lo) * 1e-10
    return [t for t in _graphics.nice_ticks(lo, hi)[0] if lo - eps <= t <= hi + eps]


def _tick_labels(ticks):
    """The ticks' labels, as format() writes the vector (common decimals), without padding."""
    return [s.strip() for s in fmt.format_real(ticks)]


class _Figure:
    """A page as the host shows it: its SVG, and its description as text."""

    def __init__(self, page):
        self.svg, self.text = _render(page)

    def _repr_mimebundle_(self, include=None, exclude=None):
        return {"image/svg+xml": self.svg, "text/plain": self.text}

    def __repr__(self):
        return self.text


def _render(page):
    G = _graphics
    x0, x1, y0, y1 = page.usr
    prims = []
    for item in page.items:
        if item[0] == "xy":
            _, pairs, t, style = item
            prims.extend(_xy_prims(G, pairs, t, style))
        else:
            _, line, style = item
            prims.append(_line_prim(G, line, style, page.usr))
    xt, yt = _ticks(x0, x1), _ticks(y0, y1)
    opts = dict(xlabel=page.xlab, ylabel=page.ylab, xmin=x0, xmax=x1, ymin=y0, ymax=y1, frame=True, legend=False,
                xticks=xt, xticklabels=_tick_labels(xt), yticks=yt, yticklabels=_tick_labels(yt), margins=0)
    if page.main is not None:
        opts["title"] = page.main
    panel = G.Panel(prims, **opts)
    svg = G.render_svg([(panel, (0, 0, 1, 1))], _SIZE, _SIZE)
    return svg, G.describe_svg(svg)


def _xy_prims(G, pairs, t, style):
    color = style["col"]
    out = []
    if t in ("l", "b", "o"):
        # (a line breaks at a missing point, as R draws it)
        run = []
        for x, y in pairs + [(None, None)]:
            if x is None or y is None:
                if len(run) > 1:
                    out.append(G.Line([p[0] for p in run], [p[1] for p in run], color=color,
                                      thickness=style["lwd"]))
                run = []
            else:
                run.append((x, y))
    if t in ("p", "b", "o"):
        kept = [(x, y) for x, y in pairs if x is not None and y is not None]
        marker, filled = _PCH[style["pch"]]
        ink = color or "currentColor"
        out.append(G.Points([p[0] for p in kept], [p[1] for p in kept], marker=marker,
                            color=ink if filled else "none", edgecolor=ink))
    return out


def _line_prim(G, line, style, usr):
    color, width = style["col"], style["lwd"]
    if line[0] == "h":
        return G.AxLine(line[1], False, color=color, thickness=width)
    if line[0] == "v":
        return G.AxLine(line[1], True, color=color, thickness=width)
    _, a, b = line
    x0, x1 = usr[0], usr[1]
    return G.Line([x0, x1], [a + b * x0, a + b * x1], color=color, thickness=width)


ENTRIES = {"plot": plot, "points": points, "lines": lines, "abline": abline}
