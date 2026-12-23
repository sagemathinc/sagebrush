"""legend(), matplot() and its kin, plot()'s methods for factors, one-way tables and formulas, and the quantile plots
(ppoints, qqnorm, qqline and qqplot), drawn by graphics.py. A lazy family of its own (scripts/lazy-lib.mjs, rill-plots),
read at the first of these calls."""

import math

from . import fmt, mem
from .eval import MISSING, NotSupported, RError
from .values import Lang, NULL, RList, RVector, Sym, sym
from .graphics import (Page, _BACKGROUND, _FILL_PCH, _KERN, _PAR_FIXED, _TITLE_STYLE, _add, _arg, _box_dots, _boxplot,
                       _check_dots, _colour, _cv, _dbl, _deparsed, _dv, _error, _flag, _formals, _formula_rows,
                       _formula_var, _geometry, _grouped_boxes, _iv, _label, _log_axes, _logged, _lv, _marking, _matrix_size,
                       _method_call, _named_list, _new_page, _number1, _numbers, _only, _open, _page, _pch,
                       _plot_default, _plot_sig, _plot_titles, _plot_window, _ratio, _refuse, _started, _string1, _strings, _style,
                       _type, _under, _windowed, _yes, abline, axis, barplot, box, lines, plot, points, rect, text, title)


# ---------------------------------------------------------------- legend(), matplot(), matlines() and matpoints()

_LINE_TYPES = ("blank", "solid", "dashed", "dotted", "dotdash", "longdash", "twodash")


_MAT_PCH = "1234567890abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ"


def _element(v, i, what):
    if v is MISSING or v is NULL:
        return MISSING
    if not isinstance(v, RVector) or not v.data:
        raise NotSupported(what + " without a nonempty vector")
    if v.type == "logical" and v.data[i % len(v.data)] is not None and what.endswith(("(lty =)", "(col =)")):
        raise NotSupported(what + " of a logical value")
    return RVector(v.type, [v.data[i % len(v.data)]])


def _series_colour(v, i, fn, ink=False):
    """One element of a colour vector; ink: NA is the page's own ink, as for text (R 4.5.3), not nothing."""
    c = _element(v, i, fn + "(col =)")
    if ink and c is not MISSING and c.data[0] is None:
        return None
    if c is not MISSING and c.data[0] in (None, "transparent"):
        return _BACKGROUND
    return _colour(c, fn, fn + "(...)", [fn])


def _line_type(v, i, fn):
    e = _element(v, i, fn + "(lty =)")
    if e is MISSING:
        return 1
    k = e.data[0]
    if k in _LINE_TYPES:
        return _LINE_TYPES.index(k)
    if k is None:
        return 0
    if k in range(len(_LINE_TYPES)):
        return int(k)
    raise NotSupported(fn + "(lty =) with a custom line pattern")


def _series_style(args, i, fn, cex):
    """One column or legend key. Each aesthetic cycles over its own vector."""
    mat = fn != "legend"
    # (?matplot's defaults: col 1:6, lty 1:5)
    col = _arg(args, "col", _iv(1 + i % 6) if mat else MISSING)
    lty = _arg(args, "lty", _iv(1 + i % 5) if mat else MISSING)
    pch = _arg(args, "pch")
    if mat and pch in (MISSING, NULL):
        pch = _cv(_MAT_PCH)
    if isinstance(pch, RVector) and pch.type == "character" and pch.data and len(pch.data[0] or "") > 1:
        # (a first string of several characters gives them all, one each, and the other strings are not used)
        pch = RVector("character", list(pch.data[0]))
    symbol = _element(pch, i, fn + "(pch =)")
    marker, bg = None, None
    if symbol is not MISSING and symbol.data[0] is not None:
        if symbol.type == "character":
            marker = symbol.data[0][:1] or None
        elif symbol.data[0] in _FILL_PCH:
            marker = int(symbol.data[0])
            bg = _series_colour(_arg(args, "bg" if mat else "pt.bg"), i, fn)
        else:
            marker = _pch(symbol, fn)
    width = _number1(_element(_arg(args, "lwd"), i, fn), fn + "(lwd =)", 1)
    size = _number1(_element(_arg(args, "cex" if mat else "pt.cex"), i, fn), fn + "(cex =)", cex)
    if not (math.isfinite(width) and width >= 0 and math.isfinite(size) and size >= 0):
        raise NotSupported(fn + "() with this line width or point size")
    return {"col": _series_colour(col, i, fn), "lty": _line_type(lty, i, fn), "lwd": width,
            "pch": marker, "cex": size, "bg": bg}


def _matplot(sess, call, args, fn):
    from . import mem
    _only(args, ("x", "y", "type", "col", "lty", "lwd", "pch", "cex", "bg", "xlim", "ylim", "log", "add",
                 "xlab", "ylab", "main", "sub") + _TITLE_STYLE, fn)
    if fn != "matplot" and _arg(args, "add") is not MISSING:
        # (R's error: matplot(add = TRUE) is what they call, so theirs is a second one)
        raise NotSupported("%s(add =)" % fn)
    _refuse(args, fn)
    # (evaluated in this order, whatever the call's; the titles last, and not when adding: R 4.5.3)
    args = _force_each(sess, args, ("x", "y", "type", "pch", "log", "xlab", "ylab", "xlim", "ylim", "lty", "lwd", "col",
                                    "bg", "cex", "add"))
    add = fn != "matplot" or _flag(_arg(args, "add", _lv(False)), call_text="matplot(add =)")
    args = _force(sess, args, unused=("main", "sub") + _TITLE_STYLE if add else ())
    _refuse(args, fn, ("col", "lty", "type", "bg"))
    x, y = _arg(args, "x"), _arg(args, "y")
    source = "y"
    if y is MISSING:
        x, y, source = MISSING, x, "x"
    n, ny = _matrix_size(y, fn)
    m, nx = (n, 1) if x is MISSING else _matrix_size(x, fn)
    if m != n:
        msg = "'x' and 'y' must have same number of rows"
        if fn != "matplot":
            raise _error(msg)
        raise RError(msg, call)
    if not n or not nx or not ny:
        raise NotSupported(fn + "() of an empty matrix")
    if add:
        _started(sess)
    count = max(nx, ny)
    with mem.reserve(n * (nx + ny), "double", (4 * n * count, "double")):
        xs = list(range(1, n + 1)) if x is MISSING else _numbers(x, fn)
        ys = _numbers(y, fn)
        page = _page(sess)
        log = page.log if add else _log_axes(args, fn)
        if log and any(v is not None and v <= 0 for axis, vs in (("x", xs), ("y", ys)) if axis in log for v in vs):
            raise NotSupported(fn + "() with nonpositive logarithmic coordinates")
        xs, ys = _logged(xs, "x", log), _logged(ys, "y", log)
        if not add:
            usr = _under([fn], ["plot"], lambda: _windowed(sess, lambda: _plot_window(sess, args, xs, ys, log, fn)))
            xl = _string1(_arg(args, "xlab"), "matplot(xlab =)")
            yl = _string1(_arg(args, "ylab"), "matplot(ylab =)")
            if xl is None:
                # (y alone, by name: R 4.5.3's own label for the row numbers)
                xl = _label(call, "x", _formals(fn)) if x is not MISSING else "" if source == "x" else "x[, 1L]"
            if yl is None:
                yl = _label(call, source, _formals(fn))
            page = Page(usr, xl, yl, _string1(_arg(args, "main"), "matplot(main =)"))
            page.log = log
            _plot_titles(page, args, fn)
            _new_page(sess, page)
        default = "l" if fn == "matlines" else "p"
        types = _arg(args, "type")
        if isinstance(types, RVector) and types.type == "character" and len(types.data) == 1 and len(types.data[0] or "") > 1:
            # (one string of several letters gives the columns' types in turn, R 4.5.3: type = "lp")
            types = RVector("character", list(types.data[0]))
        lty = _arg(args, "lty")
        if isinstance(lty, RVector) and None in lty.data:
            raise NotSupported(fn + "(lty =) with NA")
        for i in range(count):
            typ = _element(types, i, fn + "(type =)")
            t = _type([("type", typ)], default, fn, None, None)
            _series_colour(_arg(args, "bg"), i, fn)  # (checked for every type and symbol, R 4.5.3)
            if t != "n":
                a, b = n * (i % nx), n * (i % ny)
                pairs = list(zip(xs[a:a + n], ys[b:b + n]))
                style = _series_style(args, i, fn, 1)
                _add(sess, page, ("xy", pairs, t, style))
    sess.visible = False
    return NULL


def matplot(sess, call, args):
    return _matplot(sess, call, args, "matplot")


def matlines(sess, call, args):
    return _matplot(sess, call, args, "matlines")


def matpoints(sess, call, args):
    return _matplot(sess, call, args, "matpoints")


# Default PDF device, printable ASCII. Widths and pair adjustments (thousandths of an em) measured
# with R 4.5.3 strwidth(s, units = "inches") for characters and pairs at 12 points.
_WIDTHS = (
    278, 278, 355, 556, 556, 889, 667, 222, 333, 333, 389, 584, 278, 584, 278, 278,
    556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
    1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778,
    667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
    222, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556,
    556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
)


def _text_width(s, scale):
    """The width of s in Helvetica, as a fraction of the 7-inch page, the unit R measures it in."""
    width = 0
    for i, ch in enumerate(s):
        if not 32 <= ord(ch) <= 126:
            raise NotSupported("legend() with non-ASCII or multiline labels")
        width += _WIDTHS[ord(ch) - 32]
        if i:
            width += _KERN.get(s[i - 1:i + 1], 0)
    # (504 points are ?pdf's 7 inches; sizes are whole points: strwidth("M", cex = k) in R 4.5.3 is that of 6, 8, 10, 12,
    # 12, 13 and 14 points for k = 0.5, 0.66, 0.83, 1, 1.03, 1.05 and 1.2)
    return 0.001 * width * math.floor(12 * scale + 0.5) / 504


_POSITIONS = ("bottomright", "bottom", "bottomleft", "left", "topleft", "top", "topright", "right", "center")


def _legend_number(args, name, default):
    v = _number1(_arg(args, name), "legend(%s =)" % name, default)
    if not math.isfinite(v):
        raise NotSupported("legend(%s =) with a nonfinite value" % name)
    return v


def _legend_position(page, args, x, y, w, h):
    if x.type == "character":
        key = _string1(x, "legend(x =)")
        matches = [key] if key in _POSITIONS else [p for p in _POSITIONS if p.startswith(key)]
        if len(matches) != 1:
            choices = ", ".join('“%s”' % p for p in _POSITIONS)
            raise _error("'arg' should be one of " + choices)
        key = matches[0]
        inset = _numbers(_arg(args, "inset", _dv(0)), "legend(inset =)")
        if len(inset) not in (1, 2) or any(i is None or not math.isfinite(i) for i in inset):
            raise NotSupported("legend(inset =) other than one or two numbers")
        a, b, c, d = page.usr
        dx, dy = (b - a) * inset[0], (d - c) * inset[-1]
        left = a + dx if "left" in key else b - dx - w if "right" in key else (a + b) / 2 - w / 2
        top = d - dy if "top" in key else c + dy + h if "bottom" in key else (c + d) / 2 + h / 2
    else:
        if len(x.data) not in (1, 2) or (isinstance(y, RVector) and len(y.data) != len(x.data)):
            raise NotSupported("legend() without one or two coordinate pairs")
        xs = _numbers(x, "legend(x =)")
        if y in (NULL, MISSING):
            xs, ys = list(range(1, len(xs) + 1)), xs
        else:
            ys = _numbers(y, "legend(y =)")
        xs, ys = _logged(xs, "x", page.log), _logged(ys, "y", page.log)
        if any(v is None or not math.isfinite(v) for v in xs + ys):
            raise NotSupported("legend() without one or two finite coordinate pairs")
        if len(xs) == 2:
            return min(xs), max(ys), abs(xs[1] - xs[0]), abs(ys[1] - ys[0])
        left = xs[0] - _legend_number(args, "xjust", 0) * w
        top = ys[0] + (1 - _legend_number(args, "yjust", 1)) * h
    return left, top, w, h


def _legend_args(sess, call, args):
    """legend()'s arguments evaluated in R's order, without those R 4.5.3 doesn't read in this call (26 arguments
    recorded, each with and without pch, lty, fill and a title, drawn and with plot = FALSE, at a word, a point and two
    corners; and col with 63 combinations of lty, lwd and pch)."""
    # (one of these that the calling function was itself called without counts as not given: f <- function(p)
    # legend("top", "a", pch = p); f() has no points. Every other one is an error if it is read, R 4.5.3)
    args = _force(sess, [(n, v) for n, v in args if n not in ("fill", "lty", "lwd", "pch")
                         or not _not_passed(sess, v)], ("title",))
    if _arg(args, "legend") is MISSING:
        # (y can hold the labels, but only strings: legend("top", 1:3) has none)
        args = _force(sess, args, () if _not_passed(sess, _arg(args, "y")) else ("y",))
        y = _arg(args, "y")
        if not isinstance(y, RVector) or y.type != "character":
            raise RError('argument "legend" is missing, with no default', call)
        args = _without(args, "y") + [("legend", y)]
    if _arg(args, "x") is MISSING:
        raise RError('argument "x" is missing, with no default', call)
    args = _force_each(sess, args, ("legend", "x"))
    x = _arg(args, "x")
    word = isinstance(x, RVector) and x.type == "character"
    corners = isinstance(x, RVector) and len(x.data) == 2
    args = _force_each(sess, args, (() if word else ("y",)) + ("cex", "x.intersp", "seg.len", "horiz", "ncol", "text.width", "y.intersp", "lty", "pch",
                                    "merge") + (("inset",) if word else ()), ("y" if word else "inset",))
    args = _force_each(sess, args, ("plot",), ("xjust", "yjust") if word or corners else ()) if word or corners else \
        _force_each(sess, args, ("xjust", "yjust", "plot"))
    plot, lty = _arg(args, "plot"), _arg(args, "lty")
    unused = set()
    if isinstance(plot, RVector) and plot.data in ([False], [0]):
        unused |= {"bg", "border", "box.col", "bty", "col", "text.col", "title.col"}
        # (whether fill is given makes room for the boxes, its colours aren't read)
        args = [(n, _iv(1) if n == "fill" else v) for n, v in args]
    else:
        args = _force(sess, args, ("bty",))
        bty = _arg(args, "bty")
        if isinstance(bty, RVector) and bty.data == ["n"]:
            unused |= {"bg", "box.col"}
    if _arg(args, "fill") is MISSING:
        unused.add("border")
    pch = _arg(args, "pch") not in (MISSING, NULL)
    # (lty = 0 alone draws no lines, a name does, also "blank"; lwd at all does)
    if not (pch or _arg(args, "lwd") is not MISSING or isinstance(lty, RVector)
            and (lty.type == "character" or any(k is None or k > 0 for k in lty.data))):
        unused.add("col")
    if not pch:
        unused |= {"pt.bg", "pt.cex"}
    if _arg(args, "title") in (MISSING, NULL):
        unused.add("title.col")
    return _force_each(sess, args, ("bg", "box.col", "fill", "border", "col", "lwd", "pt.bg", "pt.cex", "title.col",
                                    "text.col"), unused)


def legend(sess, call, args):
    """The invisible geometry is also the geometry used to draw the keys, box and labels."""
    from . import mem
    _only(args, ("x", "y", "legend", "fill", "col", "border", "lty", "lwd", "pch", "bty", "bg", "box.col",
                 "cex", "pt.cex", "pt.bg", "xjust", "yjust", "x.intersp", "y.intersp", "text.width", "text.col",
                 "merge", "plot", "ncol", "horiz", "title", "inset", "title.col", "seg.len"), "legend")
    _refuse(args, "legend")
    args = _legend_args(sess, call, args)
    _refuse(args, "legend", ("cex", "pt.cex", "seg.len", "x.intersp", "y.intersp", "ncol"))
    x, y, labels = _arg(args, "x"), _arg(args, "y"), _arg(args, "legend")
    if not isinstance(x, RVector) or not isinstance(labels, RVector):
        raise NotSupported("legend() without position and labels")
    n = len(labels.data)
    if not n:
        raise RError("'legend' is of length 0", call)
    p = _open(sess)
    page = _started(sess)
    with mem.reserve(n, "character", (12 * n, "double")):
        words = _strings(labels, "legend(legend =)", na=None)
        return _legend_keys(sess, call, page, args, x, y, words, p["cex"].data[0])


def _legend_keys(sess, call, page, args, x, y, words, base):
    n = len(words)
    nc = _legend_number(args, "ncol", 1)
    if nc != int(nc):
        raise NotSupported("legend(ncol =) other than a whole number")
    nc = int(nc)
    if _flag(_arg(args, "horiz", _lv(False)), call_text="legend(horiz =)"):
        if nc != 1:
            sess.warn("horizontal specification overrides: Number of columns := %d" % n, call)
        nc = n
    if not 1 <= nc <= n:
        raise NotSupported("legend() with this column count")
    nr = (n + nc - 1) // nc
    title = _string1(_arg(args, "title"), "legend(title =)")
    cex = _legend_number(args, "cex", 1)
    scale = cex * base
    pin = _geometry(sess, "pin").data
    if not min(pin) > 0 or scale <= 0 or not math.isfinite(12 * scale):
        raise NotSupported("legend() without positive text size and plot region")
    a, b, c, d = page.usr
    # dx and dy are a character's width and height, par("cin") inches, in the units of the axes. The lengths (each fixed
    # by recorded cases that fail with a little more and with a little less, graphics/test_9.R, or by R's drawing in
    # test/rill-graphics.test.ts): fill adds a box 0.8 dx wide and 0.5 dy high, lines add seg.len dx, an empty legend is 2.5 dx wider than its labels and one line higher.
    # merge moves line and text left by 0.7 dx per column and centres the point on the line; without it the point is at
    # the line's right end (found from drawn legends alone: widths, and 52 in pdf(), for seg.len 0 to 10, cex 0.5 to
    # 1.7, x.intersp 0 to 3 and 1 to 3 columns). A width is summed in the order that gives R 4.5.3's 15 digits in
    # legend-width-to-the-last-bit; heights and positions are summed plainly, across from the
    # box's left edge and up and down from its middle, and can differ from R's in the last bits (design/rill.md, "Drawn positions").
    if not math.isfinite(b - a):
        raise NotSupported("legend() in a window this wide")
    wide, high = _PAR_FIXED["cin"].data
    dx, dy = wide * scale / (pin[0] / (b - a)), high * scale * ((d - c) / pin[1])

    def across(s):
        # (an NA label takes no room and isn't drawn, R 4.5.3)
        return 0.0 if s is None else _text_width(s, scale) * 7 / pin[0] * (b - a)

    fill = _arg(args, "fill")
    for name in ("fill", "col"):
        if _arg(args, name) is NULL:
            # (R 4.5.3: fill = NULL still takes a box's room; col = NULL is an error where keys are drawn)
            raise NotSupported("legend(%s = NULL)" % name)
    filled = fill not in (MISSING, NULL)
    lty = _arg(args, "lty")
    # (lwd given at all draws lines, also lwd = NULL and with lty = 0, which only takes their room, R 4.5.3)
    thick = lines = _arg(args, "lwd") is not MISSING
    if lty not in (MISSING, NULL):
        if not isinstance(lty, RVector):
            raise NotSupported("legend(lty =) without a vector")
        if None in lty.data and not any(_line_type(lty, i, "legend") for i, k in enumerate(lty.data) if k is not None):
            raise _error("missing value where TRUE/FALSE needed")
        if thick and None in lty.data:
            raise NotSupported("legend(lty =) with NA and lwd")
        lines = thick or lty.type == "character" or any(_line_type(lty, i, "legend") for i in range(len(lty.data)))
    points = _arg(args, "pch") not in (MISSING, NULL)
    unmerged = "'merge = TRUE' has no effect when no line segments are drawn"
    merge = _flag(_arg(args, "merge", _lv(lines and points)), call_text="legend(merge =)")
    if merge and not lines:
        sess.warn(unmerged, call)
        merge = False
    # (seg.len 2, x.intersp 1, y.intersp 1: ?legend's defaults)
    seg = _legend_number(args, "seg.len", 2) if lines else 0
    gap = _legend_number(args, "x.intersp", 1)
    step = _legend_number(args, "y.intersp", 1) * dy
    keys = ([0.8 * dx] if filled else []) + ([(seg - (0.7 if merge else 0)) * dx] if lines else [])
    width = _legend_number(args, "text.width", max(across(s) for s in words))
    if width < 0:
        raise RError("'text.width' must be numeric, >= 0, or a scalar NA", call)
    stride = width + (gap + 1) * dx
    for part in keys:
        stride += part
    title_width = across(title) if title else 0
    extra = max(0, title_width - nc * stride)
    w = (title_width if extra else nc * stride) + dx / 2
    head = step if title is not None else 0
    tall = h = head + nr * step + dy
    left, top, w, h = _legend_position(page, args, x, y, w, h)
    if x.type != "character" and len(x.data) == 2:
        # (between two corners the columns share the box's width, R 4.5.3)
        if nc > 2:
            raise NotSupported("legend() between two corners with more than two columns")
        extra, stride = 0, w / nc
    xs = []
    for i in range(n):
        # (from the box's left edge to the right: half the room a wide title adds, the columns before, a margin of one
        # character, the keys, the gap)
        tx = left + extra / 2 + (i // nr) * stride + dx
        for part in keys + [gap * dx]:
            tx += part
        xs.append(tx)
    # (the rows, a title's among them, stand evenly about the box's middle: an odd one out is exactly on it. A box given
    # by two corners may be taller than its rows need: they stand at its top)
    middle = (top - tall / 2) - head / 2
    ys = [middle + ((nr - 1) / 2 - i % nr) * step for i in range(n)]
    pch = _arg(args, "pch")
    if points and isinstance(pch, RVector) and pch.type == "character" and len(pch.data) > 1 and len(pch.data[0] or "") > 1:
        sess.warn("not using pch[2..] since pch[1L] has multiple chars", call)
    plot = _arg(args, "plot", _lv(True))
    if isinstance(plot, RVector) and len(plot.data) != 1:
        if plot.data:
            raise _error("'length = %d' in coercion to 'logical(1)'" % len(plot.data))
        plot = _lv(None)
    if _flag(plot, call_text="legend(plot =)"):
        bty = _string1(_arg(args, "bty", _cv("o")), "legend(bty =)")
        if bty == "o":
            bg = _series_colour(_arg(args, "bg"), 0, "legend")
            border = _series_colour(_arg(args, "box.col"), 0, "legend")
            _add(sess, page, ("rect", [(left, top - h, left + w, top)], bg, border))
        elif bty != "n":
            raise NotSupported("legend(bty =) other than o or n")
        if title:
            col = _series_colour(_arg(args, "title.col", _arg(args, "text.col")), 0, "legend", ink=True)
            _add(sess, page, ("text", [(left + w / 2, top - (dy + step) / 2, title)], 0.5, scale, col))
        for i, (tx, ty, word) in enumerate(zip(xs, ys, words)):
            style = _series_style(args, i, "legend", cex)
            style["cex"] *= base
            end = tx - gap * dx
            if filled:
                start = tx - sum(keys) - gap * dx
                box = [(start, ty - 0.25 * dy, start + 0.8 * dx, ty + 0.25 * dy)]
                border = _series_colour(_arg(args, "border"), i, "legend")
                # (an NA fill leaves the box empty, its border drawn)
                empty = _element(fill, i, "legend(fill =)").data[0] is None
                _add(sess, page, ("rect", box, None if empty else _series_colour(fill, i, "legend"), border))
            if lines:
                _add(sess, page, ("xy", [(end - seg * dx, ty), (end, ty)], "l", style))
            if points:
                px = end - seg * dx / 2 if merge else end
                _add(sess, page, ("xy", [(px, ty)], "p", style))
            col = _series_colour(_arg(args, "text.col"), i, "legend", ink=True)
            if word is not None:
                _add(sess, page, ("text", [(tx, ty, word)], 0, scale, col))
    rect = _named_list([("w", _dv(w)), ("h", _dv(h)), ("left", _dv(left)), ("top", _dv(top))])
    text = _named_list([("x", _dbl(xs)), ("y", _dbl(ys))])
    sess.visible = False
    return _named_list([("rect", rect), ("text", text)])


# ---------------------------------------------------------------- plot methods

def _force(sess, args, names=None, unused=()):
    """The arguments in names (all for None) evaluated, in the call's order; the ones unused left out: R never
    evaluates an argument its function doesn't read."""
    from .eval import force_arg
    return [(n, force_arg(sess, v) if names is None or n in names else v) for n, v in args if n not in unused]


def _not_passed(sess, v):
    """Whether v is a formal of the calling function (through promises too) that its own call didn't give."""
    from .eval import LazyArg, _Promise
    if not isinstance(v, LazyArg):
        return False
    expr, frame = (v.expr.expr, v.expr.env) if isinstance(v.expr, _Promise) else (v.expr, sess.frame)
    return isinstance(expr, Sym) and hasattr(frame, "missing") and sess._leads_to_missing(expr.name, frame)


def _force_each(sess, args, names, unused=()):
    """The arguments in names evaluated one after the other, in the order of names; the ones unused left out."""
    args = [(n, v) for n, v in args if n not in unused]
    for name in names:
        args = _force(sess, args, (name,))
    return args


def _without(args, *names):
    return [(n, v) for n, v in args if n not in names]


def _plot_factor(sess, call, args):
    """A factor alone gives bars for table(x), with a numeric response it gives one box per level."""
    x, y = _arg(args, "x"), _arg(args, "y")
    dots = _without(args, "x", "y")
    if y is MISSING:
        from .tables import table
        counts = table(sess, Lang(sym("table"), [(None, sym("x"))]), [(None, x)])
        # The positions, edges, rectangle coordinates and labels of the bars, one per level.
        with mem.reserve(len(counts.data), "double", (10 * len(counts.data), "double")):
            return _under(["plot", "plot.factor"], ["barplot"], lambda: barplot(
                sess, call, [("height", counts)] + dots))
    return _factor_boxes(sess, call, x, y, dots, "x", "y")


def _factor_boxes(sess, call, x, y, args, xname, yname, formula=False):
    """The axes' names go with their variables: horizontal = TRUE swaps them. So do a formula's xlab and ylab; those
    of plot(x, y) stay with their axes. NULL is no label (all R 4.5.3)."""
    args = _box_dots(sess, call, args)
    _refuse(args, "plot")
    horiz = _yes(args, "horizontal", "plot", False)
    names = {"xlab": xname, "ylab": yname}
    given = {n: _string1(_arg(args, n), "plot(%s =)" % n) or "" for n in names if _arg(args, n) is not MISSING}
    if formula:
        names.update(given)
    if horiz:
        names = {"xlab": names["ylab"], "ylab": names["xlab"]}
    if not formula:
        names.update(given)
    args = _without(args, "xlab", "ylab") + [(n, _cv(v)) for n, v in names.items()]
    _only(args, ("xlab", "ylab", "ylim", "main", "col", "border", "horizontal", "range", "outline", "names",
                 "subset"), "plot.factor")
    if not isinstance(y, RVector) or y.type not in ("integer", "double") or (y.attrs and set(y.attrs) - {"names"}):
        raise NotSupported("plot() of a factor with this response")
    with mem.reserve(len(x.data), "double", (len(x.data), "integer"), (len(x.attrs["levels"].data) * 12, "double")):
        return _under(["plot", "plot.factor", "boxplot", "boxplot.formula"], ["boxplot", "boxplot.default"],
                      lambda: _boxplot(sess, call, args, _grouped_boxes(y, x, args)))


def _plot_formula(sess, call, args):
    """Resolve y ~ x in data first, preserving the individual axes' missing values (R 4.5.3)."""
    from .factors import is_factor
    from .mkfactor import factor
    f, data = _arg(args, "x"), _arg(args, "data")
    if len(f.args) != 2:
        raise NotSupported("plot() of this formula or data")
    lhs, rhs = f.args[0][1], f.args[1][1]
    grouped = (isinstance(rhs, Lang) and isinstance(rhs.fn, Sym) and rhs.fn.name == "factor"
               and len(rhs.args) == 1 and rhs.args[0][0] is None)
    predictor = rhs.args[0][1] if grouped else rhs
    if not isinstance(lhs, Sym) or not isinstance(predictor, Sym):
        raise NotSupported("plot() of this formula")

    y, x = (_formula_var(sess, call, f, data, v.name, "plot") for v in (lhs, predictor))
    if grouped:
        x = factor(sess, rhs, [("x", x)])
    if not all(isinstance(v, RVector) for v in (x, y)) or len(x.data) != len(y.data):
        raise NotSupported("plot() of a formula without two vectors of the same length")
    dots = _without(args, "x", "data")
    if is_factor(x):
        if _arg(args, "subset") is NULL:
            raise NotSupported("plot() of a factor with subset = NULL")
        _factor_boxes(sess, call, x, y, dots, fmt.deparse(rhs), lhs.name, True)
    else:
        if any(v.attrs and set(v.attrs) - {"names"} for v in (x, y)):
            raise NotSupported("plot() of a formula with these attributes")
        subset = _arg(args, "subset")
        size = max(len(x.data), len(subset.data) if isinstance(subset, RVector) else 0)
        with mem.reserve(size, "integer", (5 * size, "double")):
            if subset is not MISSING:
                # (subset = NULL keeps no row, R 4.5.3)
                rows = [] if subset is NULL else _formula_rows(len(x.data), args)
                x, y = (RVector(v.type, [v.data[i] for i in rows]) for v in (x, y))
            alone = predictor.name == lhs.name
            # (y ~ y is one variable: drawn against its index, R 4.5.3)
            if alone:
                sess.warn("the formula '%s ~ %s' is treated as '%s ~ 1'" % ((fmt.deparse(lhs),) * 3),
                          _method_call("plot.formula", call))
            labels = [("xlab", x, fmt.deparse(rhs)), ("ylab", y, lhs.name)]
            for axis, v, name in labels[1:] if alone else labels:
                if _arg(dots, axis) is MISSING:
                    dots.append((axis, _cv(name)))
                elif _arg(dots, axis) is NULL:
                    # (the values themselves are the label then, R 4.5.3)
                    dots = _without(dots, axis) + [(axis, _cv(_deparsed(v)))]
            _plot_default(sess, call, ([("x", y)] if alone else [("x", x), ("y", y)]) + _without(dots, "subset"))
    sess.visible = False
    return NULL


def _plot_table(sess, call, args):
    """A one-way table: spikes at the numeric levels in increasing order, else at 1, 2, ..."""
    from .access import _parse_number
    x = _arg(args, "x")
    _refuse(args, "plot", ("xlab", "ylab", "type"))
    if _arg(args, "log") not in (MISSING, NULL) and _arg(args, "log").data != [""]:
        raise NotSupported("plot() of a table on a logarithmic axis")
    if "dim" not in x.attrs or len(x.attrs["dim"].data) != 1:
        raise NotSupported("plot() of a multi-way table (mosaic plot)")
    dn = x.attrs.get("dimnames")
    if not x.data or not isinstance(dn, RList) or not dn.data or not isinstance(dn.data[0], RVector):
        raise NotSupported("plot() of an empty or unlabelled table")
    if any(v is None or not math.isfinite(v) or v < 0 for v in x.data):
        raise NotSupported("plot() of a table with negative or non-finite entries")
    with mem.reserve(len(x.data), "double", (len(x.data), "integer"), (4 * len(x.data), "double")):
        labels = dn.data[0].data
        numeric = True
        positions = [_parse_number(s) for s in labels]
        if any(p is None or p is False or math.isnan(p) for p in positions):
            positions = [float(i + 1) for i in range(len(labels))]
            numeric = False
        if not all(math.isfinite(p) for p in positions):
            raise NotSupported("plot() of a table with infinite positions")
        order = sorted(range(len(positions)), key=lambda i: positions[i])
        xs = _dbl(positions[i] for i in order)
        ys = _dbl(x.data[i] for i in order)
        xlab = dn.attrs["names"].data[0] if dn.attrs and "names" in dn.attrs else ""
        dots = _without(args, "x", "type")
        kind = _string1(_arg(args, "type"), "plot.table(type =)")
        kind = "h" if kind is None else kind
        if _arg(dots, "lwd") is MISSING:
            # (R 4.5.3's pdf() draws plot(table(x))'s spikes 1.50 wide, lwd 1 being 0.75)
            dots.append(("lwd", _dv(2)))
        defaults = [("xlab", _cv(xlab)), ("ylab", _cv(_label(call, "x", _plot_sig()))),
                    ("ylim", _dv(0, max(ys.data)))]
        _plot_default(sess, call, [("x", xs), ("y", ys), ("type", _cv("n" if kind == "h" else kind))] +
                      dots + defaults)
        page = _page(sess)
        page.frame = numeric  # (names that aren't numbers: no box around the plot, R 4.5.3)
        page.xaxis = (xs.data, ["" if labels[i] is None else labels[i] for i in order])
        if kind == "h":
            style = _style(dots, "plot.table", None, None)
            quads = [(p, 0, p, h) for p, h in zip(xs.data, ys.data)]
            page.items.append(("segments", quads, style["col"], 0, style["lwd"], 0.0, 0.0))
        return xs


# ---------------------------------------------------------------- quantile plots

def _ppoints(n, a):
    """Plotting positions for n order statistics, ?ppoints' (1:m - a)/(m + (1-a)-a). The page also says they are symmetric
    about 1/2: with the denominator taken as n + 1 - 2a, twice the middle numerator, rounding keeps the middle one
    exactly 1/2, as R 4.5.3's is (graphics/test_9 ppoints-middle)."""
    if a is None:
        # (?ppoints, Usage: a is 3/8 for n <= 10, else 1/2)
        a = 0.375 if n <= 10 else 0.5
    return (_ratio(i - a, n + 1 - 2 * a) for i in range(1, n + 1))


def ppoints(sess, call, args):
    args = _force(sess, args, ("n",))
    v = _arg(args, "n")
    if not isinstance(v, (RVector, RList)) or not v.data:
        raise NotSupported("ppoints(n =) of this kind of value")
    n = len(v.data)
    if n == 1:
        size = _number1(v, "ppoints(n =)", None)
        if not math.isfinite(size) or not size.is_integer() or (v.attrs and "class" in v.attrs):
            raise NotSupported("ppoints(n =) other than a finite integer")
        n = max(0, int(size))
    if not n:
        return _dbl([])  # (a isn't read, R 4.5.3)
    args = _force(sess, args)
    if _arg(args, "a") is NULL:
        return _dbl([])
    a = _number1(_arg(args, "a"), "ppoints(a =)", None)
    # (one position keeps the name of a count given with one: ppoints(c(n = 1)))
    names = v.attrs.get("names") if n == 1 and len(v.data) == 1 and v.attrs else None
    with mem.reserve(n, "double"):
        return _dbl(_ppoints(n, a), {"names": names} if names is not None else None)


def _sample(v, fn):
    if not (isinstance(v, RVector) and v.type in ("logical", "integer", "double")
            and not (v.attrs and set(v.attrs) - {"names"})):
        raise NotSupported("%s() of this kind of sample" % fn)
    return v


def _qq_flag(args, name, fn):
    v = _arg(args, name)
    if v is MISSING:
        return name == "plot.it"
    if not isinstance(v, RVector) or len(v.data) != 1 or v.data[0] is None or v.data[0] != v.data[0]:
        raise NotSupported("%s(%s =) other than one truth value" % (fn, name))
    return _flag(v, call_text="%s(%s =)" % (fn, name))


def _qq_result(sess, x, y):
    sess.visible = False
    return _named_list([("x", x), ("y", y)])


def qqnorm(sess, call, args):
    """Assign qnorm(ppoints(n)) in stable rank order, leaving missing positions in the original sample."""
    from .dist import qnorm
    _refuse(args, "qqnorm")
    args = _force(sess, args, ("y",))
    y = _sample(_arg(args, "y"), "qqnorm")
    size = len(y.data)
    with mem.reserve(size, "double", (size, "integer"), (4 * size, "double")):
        order = [i for i, v in enumerate(y.data) if v is not None and v == v]
        n = len(order)
        if not n:
            err = RError("y is empty or has only NAs", _method_call("qqnorm.default", call))
            err.frames = ["qqnorm", "qqnorm.default"]
            raise err
        args = _force_each(sess, args, ("plot.it", "datax"))
        draw, swap = _qq_flag(args, "plot.it", "qqnorm"), _qq_flag(args, "datax", "qqnorm")
        if draw:
            args = _force(sess, _force_each(sess, args, ("ylab", "xlab", "ylim") if swap else ("xlab", "ylab", "ylim")))
            _refuse(args, "qqnorm", ("xlab", "ylab"))
        order.sort(key=lambda i: y.data[i])
        scores = [None] * size
        for i, p in zip(order, _ppoints(n, None)):
            scores[i] = qnorm(p, 0.0, 1.0, True, False)
        x = RVector("double", scores)
        if draw:
            dots = _without(args, "y", "plot.it", "datax", "ylim", "xlab", "ylab")
            xl = _arg(args, "xlab", _cv("Theoretical Quantiles"))
            yl = _arg(args, "ylab", _cv("Sample Quantiles"))
            lim = _arg(args, "ylim", _dv(y.data[order[0]], y.data[order[-1]]))
            if swap:
                if _arg(args, "xlim") is not MISSING:
                    raise NotSupported("qqnorm(datax = TRUE) with xlim")
                xl, yl = yl, xl
            plot_args = [("x", y if swap else x), ("y", x if swap else y), ("xlab", xl), ("ylab", yl),
                         ("xlim" if swap else "ylim", lim)] + dots + [("main", _cv("Normal Q-Q Plot"))]
            try:
                _plot_default(sess, call, plot_args)
            except RError as err:
                err.frames = ["qqnorm", "qqnorm.default"] + list(err.frames or [])
                raise
        return _qq_result(sess, y, x) if swap else _qq_result(sess, x, y)


def qqline(sess, call, args):
    """The line through two sample quantiles and their matching normal quantiles, on the current page."""
    from .dist import qnorm
    from .stats import _quantile1
    from .values import RBuiltin
    y = _sample(_arg(args, "y"), "qqline")
    _refuse(args, "qqline", ("qtype", "col"))
    dist = _arg(args, "distribution")
    if dist is not MISSING and not (isinstance(dist, RBuiltin) and dist.name == "qnorm"):
        raise NotSupported("qqline(distribution =) other than qnorm")
    # (probs c(0.25, 0.75) and qtype 7: ?qqline's defaults)
    probs = _numbers(_arg(args, "probs", _dv(0.25, 0.75)), "qqline(probs =)")
    if len(probs) != 2:
        err = RError("length(probs) == 2 is not TRUE", call)
        err.frames = ["qqline", "stopifnot"]
        raise err
    if any(p is None or not 0 <= p <= 1 for p in probs):
        raise NotSupported("qqline(probs =) outside [0, 1]")
    t = _number1(_arg(args, "qtype"), "qqline(qtype =)", 7)
    if t not in range(1, 10):
        raise NotSupported("qqline(qtype =) outside 1 to 9")
    with mem.reserve(len(y.data), "double"):
        values = sorted(float(v) for v in y.data if v is not None and v == v)
        ys = [_quantile1(values, p, int(t)) if values else math.nan for p in probs]
    xs = [qnorm(p, 0.0, 1.0, True, False) for p in probs]
    if _qq_flag(args, "datax", "qqline"):
        xs, ys = ys, xs
    slope = (ys[1] - ys[0]) / (xs[1] - xs[0]) if xs[0] != xs[1] else math.nan
    intercept = ys[0] - slope * xs[0]
    lty = _arg(args, "lty", _iv(1))
    if not isinstance(lty, RVector) or lty.data not in ([1], [2], ["solid"], ["dashed"]):
        raise NotSupported("qqline(lty =) other than solid or dashed")
    dashed = lty.data in ([2], ["dashed"])
    dots = _without(args, "y", "distribution", "datax", "probs", "qtype", "lty")
    _only(dots, ("col", "lwd"), "qqline")
    try:
        return abline(sess, call, [("a", _dv(intercept)), ("b", _dv(slope))] + dots, dashed=dashed)
    except RError as err:
        err.frames = ["qqline"] + list(err.frames or [])
        raise


def _interpolate(v, n):
    """The longer sorted vector read at n equally spaced places, the first and the last value included: on the
    straight line between the two neighbours of each place, whose distance from the lower one is a whole number of
    (n - 1)ths. The last bits can differ from R's (design/rill.md, "Drawn positions")."""
    if not n:
        raise _error("'approx' requires n >= 1")
    if n == 1:
        return _dv(v.data[0])
    out = [float(v.data[0])]
    for i in range(1, n - 1):
        j, part = divmod(i * (len(v.data) - 1), n - 1)
        lo, hi = v.data[j], v.data[j + 1]
        out.append(float(lo) if not part else lo + (hi - lo) * (part / (n - 1)))
    out.append(float(v.data[-1]))
    return RVector("double", out)


def qqplot(sess, call, args):
    """Two sorted samples, reducing the longer to the shorter one's length after removing missing values."""
    from .vecops import sort
    _refuse(args, "qqplot")
    # (R 4.5.3 evaluates xlab and ylab even with plot.it = FALSE, the arguments in ... only to draw)
    args = _force_each(sess, args, ("xlab", "ylab", "x", "y", "plot.it"))
    draw = _qq_flag(args, "plot.it", "qqplot")
    if draw:
        args = _force(sess, _force_each(sess, args, ("xlim", "ylim")))
        _refuse(args, "qqplot", ("xlab", "ylab"))
    x, y = (_sample(_arg(args, name), "qqplot") for name in ("x", "y"))
    dots = _without(args, "x", "y", "plot.it")
    _check_dots(dots, ("xlab", "ylab", "xlim", "ylim", "main", "type"), "qqplot")
    with mem.reserve(len(x.data) + len(y.data), "double", (5 * min(len(x.data), len(y.data)), "double")):
        x, y = (sort(sess, call, [("x", v)]) for v in (x, y))
        if len(x.data) > len(y.data):
            x = _interpolate(x, len(y.data))
        elif len(y.data) > len(x.data):
            y = _interpolate(y, len(x.data))
        if draw:
            for axis in ("x", "y"):
                if _arg(dots, axis + "lab") is MISSING:
                    dots.append((axis + "lab", _cv(_label(call, axis, _formals("qqplot")))))
            _plot_default(sess, call, [("x", x), ("y", y)] + dots)
        return _qq_result(sess, x, y)


ENTRIES = {"legend": _marking(legend), "matplot": _marking(matplot), "matpoints": _marking(matpoints),
           "matlines": _marking(matlines), "ppoints": ppoints, "qqnorm": _marking(qqnorm), "qqplot": _marking(qqplot),
           "qqline": _marking(qqline)}
