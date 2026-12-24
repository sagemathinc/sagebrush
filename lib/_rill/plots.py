"""barplot(), legend(), matplot() and its kin, plot()'s methods for factors, one-way tables and formulas, and the quantile
plots (ppoints, qqnorm, qqline and qqplot), drawn by graphics.py. A lazy family of its own (scripts/lazy-lib.mjs,
rill-plots), read at the first of these calls."""

import itertools
import math

from . import fmt, mem
from .eval import MISSING, NotSupported, PLAIN, RError, plain_error
from .values import Lang, NULL, RList, RVector, Sym, has_class, sym
from .graphics import (Page, _BACKGROUND, _CAP_EM, _FILL_PCH, _KERN, _PAR_FIXED, _TEXT_PX, _TITLE_STYLE, _add, _arg,
                       _blank_page, _border, _boxplot, _check_dots, _check_limits, _colour, _cv, _dbl, _deparsed, _dv,
                       _error, _fills, _flag, _formals, _formula_rows, _formula_var, _geometry, _grouped_boxes, _is_flat,
                       _iv, _label, _limits, _LOGS, _log_axes, _logged, _lv, _marking, _matrix_size, _method_call, _named_list,
                       _names_in_figure, _number1, _numbers, _only, _open, _page, _pch, _plot_default,
                       _plot_sig, _plot_titles, _plot_window, _ratio, _read, _read_given, _refuse, _refuse_own,
                       _refuse_own_inside, _set_main, _shown_names, _started, _still_current,
                       _still_on, _string1, _strings, _title_checks, _type, _under,
                       _warn_empty, _whole_or_none, _window, _windowed, _without_first, _xy, abline, axis, box)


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
    """One element of a colour vector; ink: NA and "NA" are the page's own ink, as for text (R 4.5.3), not nothing."""
    if fn == "legend" and isinstance(v, RVector) and v.type == "logical" and v.data and v.data[i % len(v.data)] is not None:
        # (TRUE is colour 1, black, and FALSE colour 0, nothing, in all of legend()'s colours: R 4.5.3's pdf())
        return "#000000" if v.data[i % len(v.data)] else _BACKGROUND
    c = _element(v, i, fn + "(col =)")
    if ink and c is not MISSING and c.data[0] in (None, "NA"):
        return None
    if c is not MISSING and c.data[0] in (None, "transparent"):
        return _BACKGROUND
    # (legend()'s error names its call, those of matplot(), matlines() and matpoints() have none: matplot-bad-colour)
    return _colour(c, fn, fn + "(...)" if fn == "legend" else None, [fn] if fn == "legend" else None)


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


def _add_flag(v, fn):
    """add = of matplot() and barplot(): true or false, or R 4.5.3's error for each kind of value (graphics/test_14
    matplot-add-kinds, test_18 barplot-flags)."""
    if v is MISSING:
        return False
    if v is not NULL and not (isinstance(v, RList) or isinstance(v, RVector) and v.type in
                              ("logical", "integer", "double", "complex", "raw", "character")):
        raise NotSupported(fn + "(add =) of this kind")
    if v is not NULL and v.attrs and "class" in v.attrs:
        raise NotSupported(fn + "(add =) of a classed value")
    kind = v is NULL or isinstance(v, RList) or v.type == "character"
    if v is not NULL and not v.data:
        raise _error("argument is of length zero")
    if kind:
        raise _error("invalid argument type")
    if len(v.data) > 1:
        raise _error("the condition has length > 1")
    one = v.data[0]
    if one is None or one != one:
        raise _error("missing value where TRUE/FALSE needed")
    return bool(one)


class _Reader:
    """The arguments of one call, read one after the other where the function comes to them, and what stands in the way of
    drawing it. R's errors come in the order of the reading and of the checks between, so an argument that isn't
    implemented is read in its turn too, and refused only when nothing is left that could be R's error: finish()."""

    def __init__(self, sess, args, fn):
        self.sess, self.args, self.fn, self.refused = sess, list(args), fn, None

    def __call__(self, *names):
        """Reads the arguments in names, those the call has; the value of the first."""
        _read(self.sess, self.args, *names)
        return _arg(self.args, names[0])

    def given(self, name):
        return _arg(self.args, name) is not MISSING

    def rest(self, known):
        """Reads the arguments of ..., in the call's order: those not among the names in known."""
        _read(self.sess, self.args, *[n for n, _ in self.args if n not in known])

    def only(self, name, *defaults):
        """Reads an argument that is implemented for these values only (Python's; None is NULL, [None] NA). Another plain number, text
        or logical value is refused at the end; one that could be an error of its own in R, at once."""
        v = self(name)
        if v is MISSING:
            return
        for want in defaults:
            if v is NULL if want is None else (
                    isinstance(v, RVector) and not v.attrs and v.data == (want if isinstance(want, list) else [want])
                    and (v.type == "character") == isinstance(want, str)
                    and (want == [None] or (v.type == "logical") == isinstance(want, bool))):
                return
        why = "%s(%s =)" % (self.fn, name)
        if defaults and isinstance(defaults[0], bool):
            why += " other than TRUE or FALSE" if len(defaults) == 2 else " other than " + str(defaults[0]).upper()
        if not (isinstance(v, RVector) and v.type in ("logical", "integer", "double") and v.data
                and all(e is not None and math.isfinite(e) and e >= 0 for e in v.data)):
            raise NotSupported(why)
        self.refuse(why)

    def refuse(self, why):
        self.refused = self.refused or why

    def finish(self):
        if self.refused:
            raise NotSupported(self.refused)


_MATPLOT_ARGS = ("x", "y", "type", "col", "lty", "lwd", "pch", "cex", "bg", "xlim", "ylim", "log", "add", "xlab", "ylab",
                 "main", "sub", "lend", "verbose") + _TITLE_STYLE


def _matplot(sess, call, args, fn):
    """matplot(), matlines() and matpoints(). What is read and checked when, in R 4.5.3 (graphics/test_18 matplot-order,
    matplot-first-error): x, y; the rows' number; type, pch, verbose, log, xlab, ylab, xlim, ylim, lty, lend; the device is
    opened; lwd, col, bg, cex, add; add is looked at; without it the new page, the titles' styles as the call has them,
    limits, log and the styles, the window; the first column's type and colours; main and sub; the other columns."""
    from . import mem
    _only(args, _MATPLOT_ARGS, fn)
    if fn != "matplot" and _arg(args, "add") is not MISSING:
        # (they always add, ?matplot, and R 4.5.3 has an error for a second add =)
        raise NotSupported("%s(add =)" % fn)
    _refuse(args, fn)
    # (x or y that the caller of a function around this one left out is as not given: matplot-not-given)
    read = _Reader(sess, _without_unpassed(sess, args, "x", "y"), fn)
    x, y = read("x", "y"), read("y")
    source = "y"
    if y is MISSING:
        if x is MISSING:
            # (graphics/test_18 matplot-not-given)
            msg = "must specify at least one of 'x' and 'y'"
            raise RError(msg, call) if fn == "matplot" else _error(msg)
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
    for v in (x, y):
        if isinstance(v, RVector) and v.type not in ("logical", "integer", "double"):
            raise NotSupported(fn + "() of this kind of value")  # (R 4.5.3 warns of text here: "NAs introduced by coercion")
    read("type", "pch")
    read.only("verbose", False)
    read("log", "xlab", "ylab", "xlim", "ylim", "lty")
    read.only("lend", 0, "round")  # (?par, lend: "0" and "round" are its default)
    _open(sess)
    read("lwd", "col", "bg", "cex", "add")
    args = read.args
    # (add is looked at after the rows, on an open device: matplot-add-kinds)
    add = fn != "matplot" or _add_flag(_arg(args, "add"), fn)
    _refuse(args, fn, ("col", "lty", "type", "bg"))
    args = _without(args, *(("main", "sub") + _TITLE_STYLE)) if add else args
    default = "l" if fn == "matlines" else "p"
    types = _arg(args, "type")
    if isinstance(types, RVector) and types.type == "character" and types.data and len(types.data[0] or "") > 1:
        # (a first string of several letters gives the columns' types in turn, and the other strings aren't used, R 4.5.3:
        # "lp" and c("lp", "b") draw lines, points, lines)
        types = RVector("character", list(types.data[0]))

    def type_of(i):
        return _type([("type", _element(types, i, fn + "(type =)"))], default, fn, None, None)

    if add:
        type_of(0)  # (its error before the one for no plot, its colours' errors after it: matplot-add-type)
        _started(sess)
    read.finish()
    count = max(nx, ny)
    # (the first column of a new plot by plot(), the others by lines(), points too: R 4.5.3 calls a lines.numeric of the
    # program's for them)
    for generic in ["plot"] * (not add) + ["lines"] * (add or count > 1):
        _refuse_own_inside(sess, generic, _iv(1) if x is MISSING else x)
    with mem.reserve(n * (nx + ny), "double", (4 * n * count, "double")):
        xs = list(range(1, n + 1)) if x is MISSING else _numbers(x, fn)
        ys = _numbers(y, fn)
        page = _page(sess)
        log = page.log if add else _log_axes(args, fn)
        good = log if log in _LOGS else ""
        if good and any(v is not None and v <= 0 for axis, vs in (("x", xs), ("y", ys)) if axis in good for v in vs):
            raise NotSupported(fn + "() with nonpositive logarithmic coordinates")
        xs, ys = _logged(xs, "x", good), _logged(ys, "y", good)
        if not add:
            logged = [""]

            def window():
                _read_given(sess, args, _TITLE_STYLE)
                _check_limits(args)
                _still_current(sess, page)
                logged[0] = good  # (graphics/test_17 failed-log-window-matplot)
                if log not in _LOGS:
                    raise _error('invalid "log=%s" specification' % log)
                # (after limits that aren't two, before ones that aren't finite: matplot-order-stops)
                _title_checks(sess, args, fn, None)
                return _plot_window(sess, args, xs, ys, log, fn)

            page = _blank_page(sess)
            _under([fn], ["plot"], lambda: _windowed(sess, window, log=logged, page=page))
            xl = _string1(_arg(args, "xlab"), "matplot(xlab =)")
            yl = _string1(_arg(args, "ylab"), "matplot(ylab =)")
            if xl is None:
                # (y alone, by name: R 4.5.3's own label for the row numbers)
                xl = _label(call, "x", _formals(fn)) if x is not MISSING else "" if source == "x" else "x[, 1L]"
            if yl is None:
                yl = _label(call, source, _formals(fn))
        lty = _arg(args, "lty")
        if isinstance(lty, RVector) and None in lty.data:
            raise NotSupported(fn + "(lty =) with NA")
        drawn, failed = [], None
        for i in range(count):
            try:
                t = type_of(i)
                # (checked for every column, type "n" too, first col, then bg; colours past the last column aren't:
                # matplot-bad-colour)
                _series_colour(_arg(args, "col"), i, fn)
                _series_colour(_arg(args, "bg"), i, fn)
            except RError as e:
                failed = e
                break
            if t != "n":
                a, b = n * (i % nx), n * (i % ny)
                pairs = list(zip(xs[a:a + n], ys[b:b + n]))
                drawn.append(("xy", pairs, t, _series_style(args, i, fn, 1)))
        if not add:
            # (R draws the first column with the axes and titles, then the others: an error in the first leaves a blank page
            # of the new window, one in main or sub that column with axes and no titles, one in a later column the
            # columns before it: R 4.5.3's pdf())
            if failed is not None and i == 0:
                raise failed
            page.bare = False
            if drawn and type_of(0) != "n":
                _add(sess, page, drawn.pop(0))
            _read(sess, args, "main", "sub")  # (in the new window: graphics/test_17 plot-usr-in-arguments)
            _still_on(sess, page, False)
            page.xlab, page.ylab = xl, yl
            _set_main(page, args, "matplot")
            _plot_titles(page, args, fn)
        for item in drawn:
            _add(sess, page, item)
        if failed is not None:
            raise failed
    sess.visible = False
    return NULL


def matplot(sess, call, args):
    with _whole_or_none(sess):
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
    if math.isinf(12 * scale):
        # (past the largest double; an empty text stays 0 wide: graphics/test_15 legend-huge, test_16 legend-huge-empty)
        return math.inf if s else 0.0
    return 0.001 * width * math.floor(12 * scale + 0.5) / 504


_POSITIONS = ("bottomright", "bottom", "bottomleft", "left", "topleft", "top", "topright", "right", "center")


# (sizes in characters, par("cin") times cex, measured in R 4.5.3 in a window whose units are characters: the returned
# rect and text for the gaps, the coordinates in pdf(compress = FALSE) for what is drawn)
_LEG_EDGE = 1.0        # from the box's left edge to the first fill box, line or symbol (at the default gaps 1 wide)


_LEG_END = 0.5         # after the last column (at every x.intersp, ncol and cex), and above and below the rows


_LEG_FILL = (0.8, 0.5)  # a fill box: 8.64 by 7.2 points at cex 1


# (the bytes one drawn key takes on the page: its label, its fill box, its style, its line and its symbol. The peak by
# tracemalloc for 20000 keys was 249 for the label alone, and with it 579 for a box, 920 for a line, 844 for a symbol,
# 1156 for a line and a symbol, and 1507 for all)
_LEG_BYTES = (300, 400, 400, 350, 300)
_LEG_MERGED = 0.7      # how much further left a merged line starts: 3.24 points from the edge, not 10.8


def _legend_labels(v, what):
    """The labels as text, None for NA. A factor gives its levels' names (R 4.5.3: factor(c("zz", "y")) is as wide as
    "zz")."""
    from .factors import is_factor
    if is_factor(v):
        levels = v.attrs["levels"].data
        return [None if k is None else levels[k - 1] for k in v.data]
    if isinstance(v, RVector) and v.type == "double" and set(v.attrs or ()) <= {"names"}:
        # (15 digits, as as.character(): legend = 1/3 is as wide as "0.333333333333333", R 4.5.3)
        from .access import as_character
        return list(as_character(None, None, [("x", RVector("double", v.data))]).data)
    return _strings(v, what, na=None)


def _legend_number(args, name, default):
    """One finite number, or the default when the argument isn't given. NULL and longer vectors do different things by
    argument in R 4.5.3 (an error, a warning, the first element, several positions), so they are refused."""
    v = _arg(args, name)
    if v is NULL:
        raise NotSupported("legend(%s = NULL)" % name)
    k = _number1(v, "legend(%s =)" % name, default)
    if not math.isfinite(k):
        raise NotSupported("legend(%s =) other than a finite number" % name)
    return k


def _legend_keyword(sess, v):
    """The keyword x names, whole or by a beginning only one of them has (?legend, "Partial argument matching is used").
    R 4.5.3: "c" and "topl" are read, "t" and "bo" are not; nor are "", NA and "Top"."""
    if len(v.data) != 1:
        raise _error("'arg' must be of length 1", None, ["legend"])
    word = v.data[0]
    hits = [k for k in _POSITIONS if k == word] or [k for k in _POSITIONS if word and k.startswith(word)]
    if len(hits) != 1:
        left, right = ("\u201c", "\u201d") if sess.options["useFancyQuotes"] else ('"', '"')
        raise _error("'arg' should be one of " + ", ".join(left + k + right for k in _POSITIONS), None, ["legend"])
    return hits[0]


def _legend_text_width(v, call):
    """text.width's values; None for the widest label (not given, or empty), "columns" for each column's own (NA)."""
    if v is MISSING or v is NULL:
        return None
    if isinstance(v, RVector) and len(v.data) == 1 and (v.data[0] is None or v.data[0] != v.data[0]):
        return "columns"
    # (R 4.5.3's error for -1, "3", TRUE, list(1), c(-1, 1), c(3, NA) and c(NA, NA); 0 is a width)
    if not isinstance(v, RVector) or v.type not in ("integer", "double") or any(e is None or not e >= 0 for e in v.data):
        raise RError("'text.width' must be numeric, >= 0, or a scalar NA", call)
    if any(math.isinf(e) for e in v.data):
        raise NotSupported("legend(text.width =) other than finite numbers")
    return [float(e) for e in v.data] or None


def _legend_has_lines(v, lwd_given):
    """Whether the keys have room for lines. ?legend: one of lty and lwd must be specified. In R 4.5.3 lwd makes room
    whatever its value, also NULL and NA; lty if one is above 0, or a name, also "blank" or NA beside strings
    (graphics/test_15 legend-lty-na); a number's NA alone is an error."""
    kinds = []
    if v is not MISSING and v is not NULL:
        if not isinstance(v, RVector) or v.type not in ("logical", "integer", "double", "character"):
            raise NotSupported("legend(lty =) of this kind of value")
        for e in v.data:
            if v.type == "character" and e is not None and e not in _LINE_TYPES or v.type == "logical" and e is not None:
                raise NotSupported("legend(lty =) other than line type numbers or names")
            kinds.append(True if v.type == "character" else None if e is None or e != e else e > 0)
    if lwd_given or True in kinds:
        return True
    return _flag(_lv(None)) if None in kinds else False


def _legend_not_one(v):
    """Whether ncol, given with horiz = TRUE, is other than 1: R 4.5.3 warns for any other value, also 0, -1, 2.5, Inf and
    "2", and stops for NA, NULL and more than one value."""
    if v is not NULL and not (isinstance(v, RVector) and v.type in ("logical", "integer", "double", "character")
                              and not v.attrs):
        raise NotSupported("legend(ncol =) of this kind of value")
    data = [] if v is NULL else [None if e is None or e != e else e != ("1" if v.type == "character" else 1) for e in v.data]
    return _flag(_lv(*data), call_text="legend(ncol =)")


def _legend_window(sess, page):
    """The width and height of a character, and of an inch, in the window's units."""
    width, height = _geometry(sess, "pin").data
    if not (width > 0 and height > 0):
        raise NotSupported("legend() in a plot region of no size")
    u0, u1, v0, v1 = page.usr
    if u1 < u0 or v1 < v0:
        # (R 4.5.3 has other sizes when par(usr =) reversed the axis than when plot(xlim =) did)
        raise NotSupported("legend() on a reversed axis")
    size = sess.graphics_par["cex"].data[0]
    wide, high = _PAR_FIXED["cin"].data
    # (a window taller or wider than the largest double: R 4.5.3 returns NaN for all that is counted in characters)
    across, up = ((b - a) / inches if math.isfinite(b - a) else math.nan for a, b, inches in
                  ((u0, u1, width), (v0, v1, height)))
    return wide * size * across, high * size * up, across, up


def _legend_colour(read, *args, **named):
    """read (_series_colour, _border or _series_style, on values already evaluated), its error without a call and under
    legend() alone: which call R names there isn't known, and it isn't the one the user wrote."""
    try:
        return read(*args, **named)
    except RError as e:
        raise _error(e.message, None, ["legend"])


def _legend_first(v):
    """The first element of a colour vector (R 4.5.3 uses it for the box's fill); NULL is not given."""
    return MISSING if v is MISSING or v is NULL or isinstance(v, RVector) and not v.data else _element(v, 0, "legend(bg =)")


def _legend_edges(args, name, call, n):
    """Border colours for n boxes, recycled. NA, FALSE and 0 draw no border, and NULL is the default (R 4.5.3's pdf()).
    The default, black, is the page's ink."""
    v = _arg(args, name)
    if v is NULL or isinstance(v, RVector) and not v.data:
        v = MISSING
    # (every colour given is looked at, also those of no box: graphics/test_14 legend-colours-all-checked)
    count = max(n, len(v.data)) if isinstance(v, RVector) else n
    return [_legend_colour(_border, [("border", _element(v, i, "legend(%s =)" % name))], "legend", call)
            for i in range(count)][:n]


def _legend_inks(v, n):
    """The colours of n texts, recycled. Every one given is looked at (graphics/test_14 legend-colours-all-checked); a
    factor, whose codes are the other colours of legend(), is no colour here (text-colour-factor)."""
    from .factors import is_factor
    if is_factor(v):
        raise _error("invalid color specification", None, ["legend"])
    count = max(n, len(v.data)) if isinstance(v, RVector) else n
    return [_legend_colour(_series_colour, v, i, "legend", ink=True) for i in range(count)][:n]


def _legend_fills(v, n):
    """The fill boxes' colours, recycled; None, only the border, for NA and for fill = NULL (R 4.5.3's pdf())."""
    if v in (MISSING, NULL) or isinstance(v, RVector) and not v.data:
        return [None] * n
    out = []
    for i in range(n):
        e = _element(v, i, "legend(fill =)")
        out.append(None if e.data[0] is None else _legend_colour(_series_colour, e, 0, "legend"))
    return out


def _legend_add(sess, page, item, numbers):
    """item drawn, unless one of its coordinates is missing or infinite: R draws nothing there."""
    if all(e is not None and math.isfinite(e) for e in numbers):
        _add(sess, page, item)


def legend(sess, call, args):
    """legend(x, y, legend, ...). What is read and checked when, in R 4.5.3 (graphics/test_18 legend-order,
    legend-first-error; test_9 legend-reading-order): y, when legend isn't given; xpd, text.font, title, legend; x, and y
    unless x is a keyword; cex, x.intersp, seg.len, trace, horiz (an NA is an error), ncol, text.width (a number below 0
    is one); the plot is looked for; y.intersp (no columns are an error now), title.cex, title.font, lty, pch, merge; inset for
    a keyword, xjust and yjust for one point; plot. Without drawing then lwd with lty, lwd or pch, and pt.bg, pt.cex and
    pt.lwd with pch. Drawing: bty (after which plot's NA is an error), and unless it is "n" bg, box.col, box.lty, box.lwd,
    the box's colours; fill, density (then angle), border, the fill boxes' colours; with lty, lwd or pch col and lwd; with
    pch pt.bg, pt.cex, pt.lwd; the keys' colours; with a title title.adj and title.col (without it text.col); adj, text.col."""
    from .base import FORMALS
    _only(args, FORMALS["legend"].formals, "legend")
    # (a parameter its own call didn't give is, for these, the same as not giving the argument; density only without fill,
    # with which it is read: legend-not-passed, test_18 legend-not-given)
    args = [(n, v) for n, v in args if v is not MISSING
            and not (n in ("fill", "lty", "lwd", "pch", "xpd") and _not_passed(sess, v))]
    if _arg(args, "fill") is MISSING and _not_passed(sess, _arg(args, "density")):
        args = _without(args, "density")
    read = _Reader(sess, args, "legend")
    args = read.args  # (read in place: shared with the functions below)

    # (?legend: "If legend is missing and y is not numeric, it is assumed that the second argument is intended to be
    # legend". R 4.5.3 does so for strings only: TRUE, NULL, a list and a factor leave legend missing; legend-missing)
    given = _arg(args, "legend")
    if (given is MISSING or _not_passed(sess, given)) and _arg(args, "y") is not MISSING and not _not_passed(sess, _arg(args, "y")):
        y = read("y")
        if isinstance(y, RVector) and y.type == "character":
            args[:] = _without(args, "legend", "y") + [("legend", y)]
        elif not isinstance(y, (RVector, RList)) and y is not NULL:
            raise NotSupported("legend() with labels of this kind")
    read.only("xpd")
    read.only("text.font", None)
    heading = read("title")
    if heading is not MISSING and heading is not NULL:
        if not isinstance(heading, RVector) or not heading.data:
            raise NotSupported("legend(title =) of this kind of value")
        if len(heading.data) > 1:
            raise RError("invalid 'title'", call)
        heading = _legend_labels(heading, "legend(title =)")
    else:
        heading = None
    if _arg(args, "legend") is MISSING:
        raise RError('argument "legend" is missing, with no default', call)
    labels = read("legend")
    if labels is NULL or isinstance(labels, (RVector, RList)) and not labels.data:
        raise RError("'legend' is of length 0", call)
    if not isinstance(labels, RVector):
        raise NotSupported("legend() with labels of this kind")
    n = len(labels.data)
    # (the labels as text, the returned coordinates, and the lists they are made from: 230 bytes a key with the
    # coordinates, by tracemalloc; what is drawn is reserved by itself, in _legend)
    with mem.reserve(2 * n, "double", (n, "character"), (4 * n, "double")):
        return _legend(sess, call, args, read, heading, _legend_labels(labels, "legend(legend =)"))


def _legend(sess, call, args, read, heading, labels):
    n = len(labels)
    if _arg(args, "x") is MISSING:
        raise RError('argument "x" is missing, with no default', call)
    x = read("x")
    place = _legend_keyword(sess, x) if isinstance(x, RVector) and x.type == "character" else None
    xs = ys = ()
    if place is None:
        # (y isn't read for a keyword: unread-legend)
        y = read("y")
        if x is NULL:
            raise NotSupported("legend(x = NULL)")
        xs, ys, _ = _xy(sess, call, [("x", x), ("y", y)], "legend", None, ["legend"])
        if len(xs) not in (1, 2):
            # (?legend: one point or two; none, or three, is this error in R 4.5.3)
            raise RError("invalid coordinate lengths", call)
    read("cex", "x.intersp", "seg.len")
    read.only("trace", False)
    # (horiz is checked where it is read, ncol after it is read even when horiz = TRUE overrides it, ?legend)
    across = _flag(read("horiz"), call_text="legend(horiz =)") if _arg(args, "horiz") is not MISSING else False
    ncol = read("ncol")
    if across and ncol is not MISSING and _legend_not_one(ncol):
        # (as soon as ncol is read, before any later argument or error: legend-horiz-overrides-ncol,
        # legend-horiz-warned-before-errors)
        sess.warn("horizontal specification overrides: Number of columns := %d" % n, call)
    given = _legend_text_width(read("text.width"), call)
    page = _started(sess, call, ["legend"])
    read("y.intersp")
    cex = _legend_number(args, "cex", 1.0)
    if cex <= 0:
        raise NotSupported("legend(cex =) other than a positive number")
    x_gap, seg_len = _legend_number(args, "x.intersp", 1.0), _legend_number(args, "seg.len", 2.0)
    ncol = n if across else _legend_number(args, "ncol", 1.0) if ncol is not MISSING else 1
    if ncol == 0:
        raise _error("invalid 'times' argument", None, ["legend"])  # (legend-no-columns)
    if ncol < 1 or ncol != int(ncol):
        raise NotSupported("legend(ncol =) other than a positive whole number")
    if ncol > n + 1000:
        # (Rill's own limit, not R's: empty columns take memory, and no page shows a thousand of them)
        raise NotSupported("legend(ncol =) with over a thousand empty columns")
    ncol = int(ncol)
    y_gap = _arg(args, "y.intersp")
    y_gap = [1.0] if y_gap is MISSING else [] if y_gap is NULL else _numbers(y_gap, "legend(y.intersp =)")
    if not y_gap or any(e is None or not math.isfinite(e) for e in y_gap):
        raise NotSupported("legend(y.intersp =) other than finite numbers")

    read.only("title.cex")
    read.only("title.font")
    read("lty")
    pch = read("pch")
    symbols = isinstance(pch, RVector) and bool(pch.data)
    if pch not in (MISSING, NULL) and not isinstance(pch, RVector):
        raise NotSupported("legend(pch =) of this kind of value")
    has_lines = _legend_has_lines(_arg(args, "lty"), _arg(args, "lwd") is not MISSING)
    # (?legend, Usage: merge = do.lines && has.pch. pch = NA counts as symbols, pch = NULL and character(0) don't)
    merge = _flag(read("merge"), call_text="legend(merge =)") if _arg(args, "merge") is not MISSING else has_lines and symbols
    if merge and not has_lines:
        # (for a merge given as TRUE, as the default is FALSE then; before inset and what follows, and not after the
        # errors of lty or merge being NA: legend-merge-without-lines, legend-merge-warned-before-errors)
        sess.warn("'merge = TRUE' has no effect when no line segments are drawn", call)
    if symbols and pch.type == "character" and len(pch.data) > 1 and len(pch.data[0] or "") > 1:
        # (after merge is read and its warning: legend-three-warnings)
        sess.warn("not using pch[2..] since pch[1L] has multiple chars", call)
    if place is not None:
        read("inset")
    elif len(xs) == 1:
        read("xjust", "yjust")

    # Sizes, counted in characters. The keys: a fill box takes 0.8, a line seg.len, 0.7 less when merged (also with
    # merge = TRUE and no symbols); symbols take nothing (legend-sizes-plain, legend-sizes-seg-len).
    # (density makes room for them too, also NULL: legend-density-null)
    has_fill = _arg(args, "fill") is not MISSING or _arg(args, "density") is not MISSING
    char_w, char_h, across_in, up_in = _legend_window(sess, page)
    char_w, char_h = char_w * cex, char_h * cex
    # (the page's own size, 0.83 or 0.66 in a layout: ?par on mfrow; the box and the labels' widths go with it, and with
    # its product with cex: legend-sizes-shrinking-layouts, legend-sizes-other-layouts)
    size = sess.graphics_par["cex"].data[0]
    scale = cex * size
    if math.isinf(12 * scale) and any(s is not None for s in labels + (heading or [])):
        # (a height past the largest double, though the character's width, not measured in points, isn't:
        # graphics/test_15 legend-huge; with only NA for labels and title it isn't either: test_16 legend-huge-empty)
        char_h = math.inf
    to_line = _LEG_EDGE + (_LEG_FILL[0] if has_fill else 0) - (_LEG_MERGED if merge and has_lines else 0)
    to_text = to_line + (seg_len if has_lines else 0) + x_gap
    # (an NA label is as wide as an empty one: legend-na-label)
    widths = [0.0 if s is None else _text_width(s, scale) * 7 * across_in for s in labels]
    rows = -(-n // ncol)
    columns = [i // rows for i in range(n)]
    if given is None:
        texts = [max(widths)] * ncol
    elif given == "columns":
        # (a column without labels takes no room at all then, only with text.width = NA: R 4.5.3)
        texts = [max(widths[k:k + rows]) for k in range(0, n, rows)]
    else:
        # (?legend: one for each column; recycled)
        texts = [given[k % len(given)] for k in range(ncol)]
    # (a column of width 0, its labels all empty or NA or its text.width 0, is as wide as the widest one: R 4.5.3,
    # c("ccc", NA, "a") with horiz = TRUE and text.width = NA, and text.width = c(0, 3) with two columns; when all are 0 they stay 0: legend-zero-width-column)
    widest = max(texts)
    texts = [t or widest for t in texts]
    # (each column: the keys, x.intersp, the text; half a character after the last: legend-sizes-columns)
    steps = [to_text * char_w + t for t in texts]
    # (added from left to right: Python's sum() rounds floats differently from one version to another)
    *starts, across_all = itertools.accumulate(steps, initial=0.0)
    w = across_all + _LEG_END * char_w
    # Rows: each y.intersp lines high, its own element of a vector, the text in the middle of it; half a line above and
    # below them all (legend-sizes-interspace). A title moves the rows down by y.intersp's first element (R 4.5.3's
    # returned h and y with 0.5, 3, c(3, 1) and c(1, 3)).
    gaps = [y_gap[r % len(y_gap)] for r in range(rows)]
    above = _LEG_END + (gaps[0] if heading is not None else 0)
    *ends, below = itertools.accumulate(gaps, initial=above)
    downs = [end + gap / 2 for end, gap in zip(ends, gaps)]
    h = (below + _LEG_END) * char_h
    shift = 0.0
    if heading is not None:
        # (a title wider than the rest, with half a character: the box as wide as both, the keys moved right by half of
        # what it grew; legend-sizes-title)
        title_w = (0.0 if heading[0] is None else _text_width(heading[0], scale) * 7 * across_in) + _LEG_END * char_w
        if abs(title_w) > abs(w) and len(xs) != 2:
            shift = (title_w - w) / 2
            w = title_w

    if len(xs) == 2:
        left, top, w, h, starts = _legend_corners(xs, ys, page, len(texts))
    elif place is None:
        # (?legend: xjust 0 left justified, 0.5 centred, 1 right justified; yjust the same, 1 the top)
        (px,), (py,) = _logged(xs, "x", page.log), _logged(ys, "y", page.log)
        if px is None or py is None or not (math.isfinite(px) and math.isfinite(py)):
            raise NotSupported("legend() at a missing, infinite or nonpositive logarithmic position")
        left = px - _legend_number(args, "xjust", 0.0) * w
        top = py + (1 - _legend_number(args, "yjust", 1.0)) * h
    else:
        left, top = _legend_place(args, place, page.usr, w, h)

    text_x = [None if starts[k] is None else left + starts[k] + to_text * char_w + shift for k in columns]
    text_y = [top - downs[i % rows] * char_h for i in range(n)]
    # (R 4.5.3's rules and errors for plot = are barplot()'s, for 13 values: graphics/test_15 legend-plot-values)
    shown = _legend_colour(_bar_plotted, read("plot"), "legend")
    if shown is None:
        read("bty")
        raise _error(_NOT_KNOWN, None, ["legend"])
    if shown and math.isinf(12 * scale):
        raise NotSupported("legend(cex =) this large, drawn")
    if shown:
        parts = (True, has_fill, has_lines or symbols, has_lines, symbols)
        with mem.reserve(n, "double", extra_bytes=n * sum(b for b, there in zip(_LEG_BYTES, parts) if there)):
            _legend_draw(sess, call, read, page, dict(
                left=left, top=top, w=w, h=h, text_x=text_x, text_y=text_y, labels=labels, heading=heading, cex=cex,
                size=size, scale=scale, char_w=char_w, char_h=char_h, up_in=up_in, to_text=to_text, to_line=to_line,
                seg_len=seg_len, merge=merge, has_lines=has_lines, has_fill=has_fill, symbols=symbols))
    else:
        # (what R 4.5.3 still reads: legend-reading-order)
        read("lwd")
        if symbols:
            read("pt.bg", "pt.cex")
            read.only("pt.lwd")
            _legend_not_null(read, "pt.bg", "pt.cex")
        read.finish()
    sess.visible = False
    return _named_list([
        ("rect", _named_list([("w", _dbl([w])), ("h", _dbl([h])), ("left", _dbl([left])), ("top", _dbl([top]))])),
        ("text", _named_list([("x", _dbl(text_x)), ("y", _dbl(text_y))]))])


def _legend_not_null(read, *names):
    # (R 4.5.3 stops at NULL here, in words of its own code)
    for name in names:
        if read(name) is NULL:
            raise NotSupported("legend(%s = NULL)" % name)


def _legend_corners(xs, ys, page, ncol):
    """The box between two opposite corners, in any order (?legend): its left is the smaller x, its top the larger y.
    The columns share the box's width equally (legend-two-corners-columns; with text.width = NA only those with labels).
    From the third on R 4.5.3 has no position (its text$x is NA with ncol 3 and 4, any text.width) and draws no keys:
    legend-corners-three-columns. A title doesn't widen the box: legend-corners-title."""
    xs, ys = _logged(xs, "x", page.log), _logged(ys, "y", page.log)
    if any(e is None or not math.isfinite(e) for e in xs + ys):
        raise NotSupported("legend() at a missing, infinite or nonpositive logarithmic position")
    w, h = abs(xs[1] - xs[0]), abs(ys[1] - ys[0])
    return min(xs), max(ys), w, h, [0.0, w / ncol][:ncol] + [None] * (ncol - 2)


def _legend_place(args, place, usr, w, h):
    """The box's left and top at a keyword. inset is a fraction of the plot region, one for both margins or one for each
    (?legend); it moves the box away from the edges the keyword names, not from the middle (legend-places)."""
    inset = _arg(args, "inset")
    inset = [0.0] if inset is MISSING else [] if inset is NULL else _numbers(inset, "legend(inset =)")
    if len(inset) not in (1, 2) or any(e is None or not math.isfinite(e) for e in inset):
        raise NotSupported("legend(inset =) other than one or two finite numbers")
    u0, u1, v0, v1 = usr
    dx, dy = inset[0] * (u1 - u0), inset[-1] * (v1 - v0)
    left = u0 + dx if place.endswith("left") else u1 - w - dx if place.endswith("right") else (u0 + u1) / 2 - w / 2
    top = v1 - dy if place.startswith("top") else v0 + h + dy if place.startswith("bottom") else (v0 + v1) / 2 + h / 2
    return left, top


def _legend_draw(sess, call, read, page, g):
    """The box, the title and the keys, from the coordinates in R 4.5.3's pdf(compress = FALSE)."""
    for generic in ["points"] * bool(g["symbols"]) + ["text"]:
        _refuse_own_inside(sess, generic, _dv(1))  # (called with doubles, R 4.5.3; not with plot = FALSE)
    n, left, top, char_w, char_h = len(g["labels"]), g["left"], g["top"], g["char_w"], g["char_h"]
    # (text is drawn in whole points, as _text_width measures it: legend-text-whole-points; in R 4.5.3's pdf() 8 for 8.49
    # points, 9 for 8.51 and 11 for 10.5)
    size = math.floor(_TEXT_PX * g["scale"] + 0.5) / _TEXT_PX
    if g["size"] != 1:
        # (in a layout the size isn't rounded, as that of no other text is there: 9.96 and 7.92 points where R 4.5.3's
        # pdf() has 10 and 8 (design/rill.md, "Sizes in a layout"); the box has room for R's whole points)
        size = g["scale"]
    # (the page draws a text item's size times page.cex, which g["scale"] has in it already)
    drawn = size / page.cex
    bty = _string1(read("bty"), "legend(bty =)") if read("bty") is not NULL else ""
    # (?legend: the allowed values are "o" and "n")
    if bty not in (None, "o", "n"):
        raise NotSupported('legend(bty =) other than "o" or "n"')
    if bty != "n":
        # (bg and box.col aren't read without a box: unread-legend-more)
        read("bg", "box.col")
        read.only("box.lty")
        read.only("box.lwd")
        # (every colour given is looked at, the first is drawn: R 4.5.3, bg = c(1, 1e10) is an error; all four are read
        # before: legend-first-error)
        for name in ("bg", "box.col"):
            v = read(name)
            for i in range(len(v.data) if isinstance(v, RVector) else 0):
                _legend_colour(_series_colour, v, i, "legend")
        ground = _legend_colour(_series_colour, _legend_first(read("bg")), 0, "legend")
        edge = _legend_edges([("box.col", read("box.col"))], "box.col", call, 1)[0]
        box = (left, top - g["h"], left + g["w"], top)
        _legend_add(sess, page, ("rect", [box], ground, edge), box)
    fills = edges = None
    if g["has_fill"]:
        read("fill")
        read.only("density", None)
        if read("density") not in (MISSING, NULL):
            read.only("angle")
        read("border")
        fills = _legend_fills(read("fill"), n)
        edges = _legend_edges([("border", read("border"))], "border", call, n)
    styles = [None] * n
    if g["has_lines"] or g["symbols"]:
        read("col", "lwd")
        _legend_not_null(read, "col")
        if g["has_lines"]:
            for i in range(n):
                # (the lines are drawn, with their colours' errors, before the symbols' arguments are read:
                # legend-line-colours)
                if _legend_line(read, i, g)[2]:
                    _legend_colour(_series_colour, read("col"), i, "legend")
        if g["symbols"]:
            read("pt.bg", "pt.cex")
            read.only("pt.lwd")
            _legend_not_null(read, "pt.bg", "pt.cex")
        styles = [_legend_style(read, i, g, page.cex) for i in range(n)]
    heading = None
    if g["heading"] is not None:
        # (?legend: title.col defaults to text.col[1])
        read.only("title.adj", 0.5)
        ink = read("title.col")
        ink = read("text.col") if ink is MISSING else ink
        heading = _legend_inks(MISSING if isinstance(ink, RVector) and not ink.data else ink, 1)[0]
    read.only("adj", [0, 0.5])
    inks = read("text.col")
    if isinstance(inks, RVector) and not inks.data:
        inks = NULL
    inks = _legend_inks(inks, n)
    read.finish()

    if g["heading"] is not None and g["heading"][0]:
        # (centred in the box, its baseline one line of the legend's size below the top, whatever y.intersp: 14.4, 28.8, 57.6 and
        # 72 points at cex 1, 2, 4 and 5 in R 4.5.3's pdf(); the text
        # item's y is the middle of a capital, 0.359 of the size drawn above it, in points of 1/72 inch)
        x = left + g["w"] / 2
        y = top - char_h + _CAP_EM / 2 * _TEXT_PX * size / 72 * g["up_in"]
        _legend_add(sess, page, ("text", [(x, y, g["heading"][0])], 0.5, drawn, heading), (x, y))
    for i, (x, y, label) in enumerate(zip(g["text_x"], g["text_y"], g["labels"])):
        if x is None:
            continue
        start = x - g["to_text"] * char_w  # (the column's left edge)
        if fills is not None:
            x0 = start + _LEG_EDGE * char_w
            up = _LEG_FILL[1] / 2 * char_h
            key = (x0, y - up, x0 + _LEG_FILL[0] * char_w, y + up)
            _legend_add(sess, page, ("rect", [key], fills[i], edges[i]), key)
        x0 = start + g["to_line"] * char_w
        x1 = x0 + (g["seg_len"] * char_w if g["has_lines"] else 0)
        if styles[i] is not None:
            style, line = styles[i]
            if line:
                _legend_add(sess, page, ("xy", [(x0, y), (x1, y)], "l", style), (x0, x1, y))
            if g["symbols"] and style["pch"] is not None:
                # (in the middle of a merged line, else at its right end; without lines where they would start. After
                # the line, to cover it: ?legend)
                at = (x0 + x1) / 2 if g["merge"] else x1
                _legend_add(sess, page, ("xy", [(at, y)], "p", style), (at, y))
        if label:
            # (an NA label isn't drawn)
            _legend_add(sess, page, ("text", [(x, y, label)], 0, drawn, inks[i]), (x, y))


def _legend_line(read, i, g):
    """Key i's lty and lwd, and whether its line is drawn. ?legend: lty 0 or lwd NA suppresses the line; the symbol's
    outline is 1 wide then (R 4.5.3's pdf())."""
    lty, lwd = read("lty"), read("lwd")
    if lty is NULL or isinstance(lty, RVector) and not lty.data or not g["has_lines"]:
        lty = MISSING
    thin = False
    if isinstance(lwd, RVector):
        if not lwd.data:
            lwd = MISSING
        else:
            lwd = _element(lwd, i, "legend(lwd =)")
            thin = lwd.data[0] is None or lwd.data[0] != lwd.data[0]
    return lty, MISSING if thin else lwd, g["has_lines"] and not thin and _line_type(lty, i, "legend") != 0


def _legend_style(read, i, g, page_cex):
    """Key i's style and whether its line is drawn; None for a key with neither line nor symbol."""
    lty, lwd, line = _legend_line(read, i, g)
    keys = [("lty", lty), ("lwd", lwd)]
    if g["symbols"]:
        keys += [(name, read(name)) for name in ("pch", "pt.bg", "pt.cex")]
    if not line and _legend_colour(_series_style, keys, i, "legend", g["cex"])["pch"] is None:
        # (nothing drawn: its colour isn't looked at, so a wrong one is no error, R 4.5.3)
        return None
    style = _legend_colour(_series_style, keys + [("col", read("col"))], i, "legend", g["cex"])
    if g["symbols"]:
        # (pt.bg is checked for every symbol, also one without a fill, R 4.5.3)
        _legend_colour(_series_colour, read("pt.bg"), i, "legend")
    # (par("cex") over the size the page draws symbols at: 1, unless par(mfrow =) or layout() came after the plot. pt.cex
    # is relative to it: radii 2.70, 2.24 and 1.78 in one panel, 2 by 2 and 3 by 3, R 4.5.3's pdf())
    style["cex"] *= g["size"] / page_cex
    return style, line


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
    if isinstance(v.expr, _Promise) and v.expr.data is not None:
        return False
    expr, frame = (v.expr.expr, v.expr.env) if isinstance(v.expr, _Promise) else (v.expr, sess.frame)
    return isinstance(expr, Sym) and hasattr(frame, "missing") and sess._leads_to_missing(expr.name, frame)


def _without_unpassed(sess, args, *names):
    """args without those of names that are formals of the calling function which its own call didn't give, also one whose
    default names another such formal."""
    from .graphics import _left_out
    return [(n, v) for n, v in args if not (n in names and _left_out(sess, v))]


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
        from .dispatch import refuse_own_method
        from .tables import table
        refuse_own_method(sess, "barplot", ["table"], True)  # (R 4.5.3 calls barplot() on the counts)
        counts = table(sess, Lang(sym("table"), [(None, sym("x"))]), [(None, x)])
        # The positions, edges, rectangle coordinates and labels of the bars, one per level.
        with mem.reserve(len(counts.data), "double", (10 * len(counts.data), "double")):
            return _under(["plot", "plot.factor"], ["barplot"], lambda: _barplot(
                sess, call, [("height", counts)] + dots))
    return _factor_boxes(sess, call, x, y, dots, "x", "y")


def _factor_boxes(sess, call, x, y, args, xname, yname, formula=False):
    """plot(x, y) of a factor x and numbers y, and plot(y ~ x) (formula): boxplot()'s boxes of y for each level of x, and
    its list of statistics (?plot.factor: "For numeric y a boxplot is used"). xname and yname label the axes."""
    from .factors import is_factor
    if not isinstance(y, RVector) or y.type not in ("integer", "double") or is_factor(y):
        # (a factor y is a spineplot, ?plot.factor; logicals and strings are plot.default's points in R 4.5.3)
        raise NotSupported("plot() of a factor and a response that isn't numeric")
    for n, v in args:
        if not n:
            raise NotSupported("plot() of a factor with more unnamed arguments")
        if n in ("data", "na.action", "drop", "sep", "lex.order"):
            # (?boxplot's formula method has these, and R's boxes change with them: drop = TRUE leaves empty levels out)
            raise NotSupported("plot(%s =) of a factor" % n)
    from .dispatch import refuse_own_method
    refuse_own_method(sess, "boxplot", ["list"], True)  # (R 4.5.3 calls boxplot() on the list of groups)
    if len(x.data) != len(y.data):
        # (plot-factor-lengths, where one length divides the other; y ~ factor(x): formula-lengths-differ-factor)
        raise _error("variable lengths differ (found for '%s')" % xname)
    groups = _grouped_boxes(y, x, args)
    # (legend.text labels "the case of a factor y", ?plot.factor; without effect here: plot-factor-legend-text)
    rest = _without(args, "subset", "legend.text", "xlab", "ylab")
    # horizontal = TRUE puts the groups on the vertical axis, and the names go with them. An xlab or ylab given stays with
    # its axis in plot(f, y), but goes with the groups or the numbers in plot(y ~ f) (read from the text in R 4.5.3's
    # pdf(); NULL is no label).
    across, along = (("ylab", "xlab") if _is_flat(args) else ("xlab", "ylab"))
    for own, page_axis, name in (("xlab", across, xname), ("ylab", along, yname)):
        given = _arg(args, own if formula else page_axis)
        rest.append((page_axis, _cv(name) if given is MISSING else given))
    return _boxplot(sess, call, rest, groups)


def _rows_of(v, rows):
    """v's values at rows, with their names; None is a row of missing values."""
    names = (v.attrs or {}).get("names")
    if names is not None and None in rows:
        raise NotSupported("plot() of a formula with named values and an NA in subset")
    return RVector(v.type, [None if i is None else v.data[i] for i in rows],
                   {"names": RVector("character", [names.data[i] for i in rows])} if names is not None else None)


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
    # (the x label: a name without backticks, plot(y ~ `a b`), the names inside factor() with them)
    xname = _deparsed(rhs)
    dots = _without(args, "x", "data")
    if is_factor(x):
        if _arg(args, "subset") is NULL:
            raise NotSupported("plot() of a factor with subset = NULL")
        _factor_boxes(sess, call, x, y, dots, xname, lhs.name, True)
    else:
        if any(v.attrs and set(v.attrs) - {"names"} for v in (x, y)):
            raise NotSupported("plot() of a formula with these attributes")
        subset = _arg(args, "subset")
        size = max(len(x.data), len(subset.data) if isinstance(subset, RVector) else 0)
        with mem.reserve(size, "integer", (5 * size, "double")):
            if subset is not MISSING:
                # (subset = NULL keeps no row, R 4.5.3)
                rows = [] if subset is NULL else _formula_rows(len(x.data), args)
                # (None: a row of missing values, which counts in plot(y ~ y)'s index: plot-subset-missing-rows)
                # (names go with their values, and into a label made of them: drawings.txt value-labels)
                x, y = (_rows_of(v, rows) for v in (x, y))
            alone = predictor.name == lhs.name
            # (y ~ y is one variable: drawn against its index, R 4.5.3)
            if alone:
                sess.warn("the formula '%s ~ %s' is treated as '%s ~ 1'" % ((fmt.deparse(lhs),) * 3),
                          _method_call("plot.formula", call))
            labels = [("xlab", x, xname), ("ylab", y, lhs.name)]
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
    # (the rest by _plot_default, in this order: graphics/test_14 plot-table-order)
    args = _read(sess, list(args), "xlab", "ylab", "log")
    _refuse(args, "plot", ("xlab", "ylab", "type"))
    if _log_axes(args, "plot"):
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
        dots = _without(args, "x")
        if _arg(dots, "lwd") is MISSING:
            # (R 4.5.3's pdf() draws plot(table(x))'s spikes 1.50 wide, lwd 1 being 0.75)
            dots.append(("lwd", _dv(2)))
        defaults = [("xlab", _cv(xlab)), ("ylab", _cv(_label(call, "x", _plot_sig()))),
                    ("ylim", _dv(0, max(ys.data)))]
        # (names that aren't numbers: no box around the plot, R 4.5.3)
        _plot_default(sess, call, [("x", xs), ("y", ys)] + dots + defaults,
                      (xs.data, ["" if labels[i] is None else labels[i] for i in order], numeric))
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
    # (shown also where n = or a = is an assignment or invisible(): graphics/test_17 ppoints-shown)
    sess.visible = True
    if not n:
        return _dbl([])  # (a isn't read, R 4.5.3)
    args = _force(sess, args)
    sess.visible = True
    if _arg(args, "a") is NULL:
        return _dbl([])
    a = _number1(_arg(args, "a"), "ppoints(a =)", None)
    names = None
    if n == 1:
        # (one position has the name of a, else that of a count given with one; two or more have none:
        # graphics/test_17 ppoints-named-offset)
        for part in (_arg(args, "a"), v if len(v.data) == 1 else MISSING):
            attrs = getattr(part, "attrs", None) or {}
            if set(attrs) - {"names"}:
                raise NotSupported("ppoints() of one position with attributes other than names")
            names = names or attrs.get("names")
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
    # (ylim that the caller of a function around this one left out is as not given: graphics/test_18 matplot-not-given)
    args = _force(sess, _without_unpassed(sess, args, "ylim"), ("y",))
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
            # (log first, the label and limits of x before those of y: graphics/test_17 qqnorm-order. The others are read by
            # _plot_default, main and col in the new plot's window: plot-usr-in-arguments)
            args = _force_each(sess, args, ("log", "ylab", "xlab", "ylim") if swap else ("log", "xlab", "ylab", "xlim", "ylim"))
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
        err.frames = ["qqline"]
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


# ---------------------------------------------------------------- barplot()

def _greys(n):
    """gray.colors(n), a matrix's bars (?barplot). ?gray.colors gives the levels: seq(0.3^2.2, 0.9^2.2, length = n)
    ^(1/2.2). A level's byte is 255 times it, rounded to the nearest: R 4.5.3's gray.colors(n) for n = 1 .. 120, every
    colour; adding .49 or taking 254 misses n = 1, .51 n = 24 and 256 n = 3 (test/rill-graphics)."""
    lo, hi = 0.3 ** 2.2, 0.9 ** 2.2
    levels = [(lo + (hi - lo) * (i / (n - 1) if n > 1 else 0.0)) ** (1 / 2.2) for i in range(n)]
    return ["#%02x%02x%02x" % ((int(255 * v + 0.5),) * 3) for v in levels]


def _value_window(lim, values):
    """par("usr") along the bars' value axis. lim: the user's limits or None; values: the bars' ends (None or NaN
    where missing)."""
    if lim is None:
        ends = [v for v in values if v is not None and v == v]
        if not ends or any(math.isinf(v) for v in ends):
            raise NotSupported("bars without finite values")
        # (each end counts, and so does the point a hundredth as far on the other side of 0: bars up to 3 give -0.03 .. 3,
        # and so do -0.029 and 3, where -0.031 and 3 give -0.031 .. 3; -2 with 0.019 gives -2 .. 0.02, with 0.021
        # -2 .. 0.021. R 4.5.3, and graphics/test_3 barplot-usr, barplot-stacked-usr)
        lo = min(min(ends), -0.01 * max(ends))
        hi = max(max(ends), -0.01 * min(ends))
    else:
        # (the limits as they are, without the 4% other axes add: graphics/test_3 barplot-usr)
        lo, hi = lim
    if lo > hi:
        # (the same window the other way round: graphics/test_15 barplot-reversed)
        return _value_window((hi, lo), values)[::-1]
    if lo == hi:
        # (40% of the value to each side, 1 around 0: graphics/test_3 barplot-equal-limits, test_5 factor-zero)
        d = 0.4 * abs(lo) if lo != 0 else 1.0
        lo, hi = lo - d, hi + d
    span = hi - lo
    # (limits of the renderer, not of R, which draws all of these:
    # - a span past the largest double, by which a bar's place is divided (graphics/test_3 barplot-overflow-span);
    # - a span whose fifth, the distance of the ticks (par("lab")'s 5 intervals), underflows
    #   (barplot-subnormal-span): below 1.125 times the smallest normal double, 2.5e-308, where R 4.5.3 warns that it
    #   uses that instead: for barplot(1.23e-307) and not for 1.24e-307;
    # - limits that differ in their last digits only, where the ticks would be rounding noise: 2e-12 as in _window,
    #   but of the limits' own size, so bars of 1e-300 are drawn (_placeable))
    if not math.isfinite(span) or span / 5 < 1.125 * 2.2250738585072014e-308 or span < 2e-12 * max(abs(lo), abs(hi)):
        raise NotSupported("barplot() with this extreme value range")
    return lo, hi


def _bar_plotted(v, fn="barplot", what="plot"):
    """barplot(plot =), or legend()'s, as TRUE or FALSE, None for an NA, whose error (_NOT_KNOWN) comes later than the
    others: where the plot would be drawn."""
    # (R 4.5.3's messages, which aren't _flag()'s: NULL, strings (also "TRUE") and lists have the first, whatever their
    # length, two values the second, an NA, a NaN and logical(0) the third; other numbers are TRUE unless 0.
    # graphics/test_3 barplot-plot-na, test_6 condition-length-barplot)
    if v is MISSING:
        return True
    if v is NULL or isinstance(v, RList) or isinstance(v, RVector) and v.type == "character":
        if what != "plot":
            # (R 4.5.3's message for beside and axisnames shows an expression that isn't the program's: refusals.txt)
            raise NotSupported("%s(%s =) other than TRUE or FALSE" % (fn, what))
        raise _error("invalid 'x' type in 'x && y'")
    if not isinstance(v, RVector) or v.type not in ("logical", "integer", "double", "complex"):
        raise NotSupported("%s(%s =) of this kind of value" % (fn, what))
    if len(v.data) > 1:
        raise _error("'length = %d' in coercion to 'logical(1)'" % len(v.data))
    return None if not v.data or v.data[0] is None or v.data[0] != v.data[0] else v.data[0] != 0


_NOT_KNOWN = "missing value where TRUE/FALSE needed"


def _barplot_error(call, message):
    """R's error for a height or a number of names it can't use, shown with the method's name and the caller's
    arguments (graphics/test_3 barplot-names-count, test_11 barplot-null and barplot-factor)."""
    if not (isinstance(call.fn, Sym) and call.fn.name == "barplot"):
        return _error(message)  # (called by plot() of a factor: R's call isn't one the user wrote)
    e = RError(message, _method_call("barplot.default", call))
    e.frames = ["barplot", "barplot.default"]
    return e


def _bar_height_kind(v, call):
    """R's error for a height that is neither a vector nor a matrix; the rows and columns, () for a vector."""
    attrs = getattr(v, "attrs", None) or {}
    dims = attrs["dim"].data if "dim" in attrs else ()
    if not isinstance(v, (RVector, RList)) or len(dims) > 2 or not dims and set(attrs) - {"names"}:
        # (?is.vector: false with "any attributes except names". R 4.5.3 for NULL, a function, a factor, a data frame, a date,
        # I(1:3) and structure(1:3, foo = 1); a table has a dim: test_16 barplot-height-kinds)
        raise _barplot_error(call, "'height' must be a vector or a matrix")
    return dims


def _bar_heights(v, call):
    """barplot()'s height: (its values, None for NA and NaN; its rows and columns, None for a vector; the bars' or
    columns' own names, or NULL)."""
    dims = _bar_height_kind(v, call)
    values = _numbers(v, "barplot(height =)")
    attrs = v.attrs or {}
    if "class" in attrs and attrs["class"].data != ["table"]:
        raise NotSupported("barplot() of an object of class \"%s\"" % attrs["class"].data[0])
    if not values:
        raise NotSupported("barplot() without bars")
    values = [None if e is None or e != e else e for e in values]
    own = attrs.get("names", NULL)
    if dims and isinstance(attrs.get("dimnames"), RList):
        # (?barplot, names.arg: "the column names if it is a matrix". A table or array of one extent is a vector, R
        # 4.5.3: graphics/test_3 barplot-named-and-table)
        own = attrs["dimnames"].data[-1]
    return values, (tuple(dims) if len(dims) == 2 else None), own


def _long_mean(given, whole):
    """The mean of the numbers given: their sum, 64 bits kept while adding, over their count; None with an NA among them.
    whole: they are integers, whose sum is exact in 64 bits, however many. (Widths that nearly cancel, negative ones among
    them, have other last digits in R: design/rill.md, "Drawn positions"; graphics/test_16 barplot-width-mean, and
    barplot-widths-cancel, a listed difference.)"""
    from .summary import _LD
    if None in given:
        return None
    if whole:
        return _LD(sum(given)).div_int(len(given)).to_double()
    for total in _long_sums(given, False):
        pass
    return (_LD(*total) if isinstance(total, tuple) else _LD.of(total)).div_int(len(given)).to_double()


def _unit_of(numbers):
    """A power of 2 that all the (finite) numbers are multiples of: a double has 53 bits."""
    return math.frexp(min(map(abs, filter(None, numbers)), default=1.0))[1] - 53


def _in_units(e, unit):
    if not e:
        return 0
    m, power = math.frexp(e)
    return int(m * 9007199254740992) << (power - 53 - unit)  # (m times 2^53)


def _long_sums(steps, doubles=True):
    """The running sums of steps as cumsum() has them: each sum rounded to 64 bits, half to even, and kept so for the
    next, and given as the nearest double (or, without doubles, as a whole number and a power of 2). None from the first NA
    on. The same sums as summary.py's _LD, done with whole numbers of one unit, 2^unit, which all the steps are multiples of:
    a million of them take well under a second."""
    # (few different steps, as a rule: each is changed to units once. No more than 1000 are kept, so that a million different
    # ones don't take memory)
    parts = {}
    ends = len(steps)
    if None in steps or not all(map(math.isfinite, steps)):
        ends = next(i for i, e in enumerate(steps) if e is None or not math.isfinite(e))
    unit = _unit_of(itertools.islice(steps, ends))
    so_far = 0
    for e in itertools.islice(steps, ends):
        part = parts.get(e)
        if part is None:
            part = _in_units(e, unit)
            if len(parts) < 1000:
                parts[e] = part
        so_far += part
        kept, power = so_far, unit
        extra = so_far.bit_length() - 64
        if extra > 0:
            kept, rest, half = so_far >> extra, so_far & ((1 << extra) - 1), 1 << (extra - 1)
            if rest > half or rest == half and kept & 1:
                kept += 1
            so_far, power = kept << extra, unit + extra
        if not doubles:
            yield kept, power
            continue
        try:
            at = math.ldexp(kept, power)
        except OverflowError:  # (past the largest double; a later step can bring the sum back)
            at = math.inf if kept > 0 else -math.inf
        yield at
    # (from the first infinite or NaN one on the finite ones make no difference)
    at = 0.0
    for e in itertools.islice(steps, ends, None):
        at = None if at is None or e is None else at + e
        yield at


def _bar_positions(sess, args, n, shape, beside):
    """The bars' places along their axis, one (left, middle, right) each, None where a width or space is NA; NaN or
    infinite after such a one."""
    width, space = _arg(args, "width", _dv(1.0)), _arg(args, "space")
    grouped = beside and shape is not None
    # (the lengths are looked at before any copy is made: either may be far longer than the bars)
    count = len(space.data) if isinstance(space, RVector) else 0
    if grouped and count > 2 and count != n:
        raise NotSupported("barplot(space =) of this length")
    if not grouped and count > n:
        raise NotSupported("barplot() with more spaces than bars")
    # (only as many widths as there are bars are used, but every one counts in their average, below)
    given = width.data if isinstance(width, RVector) else []
    widths = _numbers(RVector(width.type, given[:n], width.attrs) if len(given) > n else width, "barplot(width =)")
    # (?barplot, space: "it defaults to c(0,1) if height is a matrix and beside is TRUE, and to 0.2 otherwise")
    spaces = ([0.0, 1.0] if grouped else [0.2]) if space in (MISSING, NULL) else _numbers(space, "barplot(space =)")
    if not widths or not spaces:
        raise NotSupported("barplot() with no widths or spaces")
    if grouped:
        rows, cols = shape
        # (the widths start again in each group, a longer vector's rest unused: graphics/test_3 barplot-beside-widths,
        # and width = 1:4 for two groups of two in R 4.5.3)
        own = [widths[i % len(widths)] for i in range(rows)]
        if len(spaces) == 2:
            # (?barplot: "the first is the space between bars in the same group, and the second the space between the
            # groups"; the first group has the second too)
            spaces = ([spaces[1]] + [spaces[0]] * (rows - 1)) * cols
        elif len(spaces) == 1:
            # (one space: the places of one group only, every group drawn over it. graphics/test_3
            # barplot-beside-one-space)
            n = rows
    else:
        own = [widths[i % len(widths)] for i in range(n)]
    held = space.attrs["dim"].data if isinstance(space, RVector) and space.attrs and "dim" in space.attrs else ()
    if held and len(spaces) == count and 1 < count < n:
        # (?Arithmetic: a table or array isn't recycled to a longer vector, one of a single element is. R 4.5.3's words, for
        # space only, whatever width is: graphics/test_16 barplot-space-table; its warning first: test_18
        # barplot-space-table-warned)
        if n % count:
            sess.warn("longer object length is not a multiple of shorter object length", PLAIN)
        raise plain_error("dims [product %d] do not match the length of object [%d]" % (count, n))
    if n % len(spaces):
        # (recycled with R's warning, given twice: graphics/test_3 barplot-space-recycled-warning)
        for _ in range(2):
            sess.warn("longer object length is not a multiple of shorter object length", PLAIN)
    # (?barplot, space: "as a fraction of the average bar width". The average is of width as given, before it is recycled
    # or cut: c(1, 2) for three bars gives spaces of 0.3, graphics/test_3 barplot-width-recycled, and 1:3 for two
    # bars 0.4, R 4.5.3)
    mean = _long_mean(given, width.type != "double")
    # (the places are the running sums of space and width together, as cumsum()'s, whose own precision R keeps: a width
    # isn't lost beside a space of 1e17 that a later one takes back. R 4.5.3's midpoints for the spaces c(1e17, 0, -1e17),
    # 1e17 1e17 0.5, and c(1e16, 0.2, 0.2), and for a NaN or infinite space: graphics/test_15 barplot-huge-spaces)
    with mem.reserve(n, "double"):
        steps = [None if s is None or w is None or mean is None else s * mean + w
                 for s, w in zip(itertools.cycle(spaces), itertools.islice(itertools.cycle(own), n))]
        # (an NA is passed on to all later places, R 4.5.3)
        return [(None, None, None) if at is None else (at - w, at - w / 2, at)
                for at, w in zip(_long_sums(steps), itertools.cycle(own))]


def _named_by_space(mids, space):
    """The midpoints of stacked bars, with the names of space = when there is one for each bar; width's names don't count
    (R 4.5.3: graphics/test_16 barplot-space-names)."""
    attrs = getattr(space, "attrs", None) or {}
    names = attrs.get("names", NULL)
    if len(attrs["dim"].data if "dim" in attrs else ()) == 1 and isinstance(attrs.get("dimnames"), RList):
        names = attrs["dimnames"].data[0]  # (a table's)
    if names is NULL or len(names.data) != len(mids.data):
        return mids
    return _dbl(mids.data, {"names": RVector("character", names.data)})


def _bar_ends(values, shape, beside):
    """Each bar's (base, end) on the value axis, None where missing: from 0, or from the end of the one below."""
    if shape is None or beside:
        return [(0.0, v) for v in values]
    out = []
    for j in range(shape[1]):
        at = 0.0
        for v in values[j * shape[0]:(j + 1) * shape[0]]:
            # (a negative part goes back from the last end, not down from 0, and nothing is drawn after an NA in its
            # column: graphics/test_3 barplot-stacked-usr)
            end = None if at is None or v is None else at + v
            out.append((at, end))
            at = end
    return out


def _bar_names(args, own, places, mids, shape, beside, call):
    """The names under the bars: (positions, words), a word None where it is NA and a position None where the bar has
    no place."""
    from .factors import is_factor
    names = _arg(args, "names.arg")
    names = own if names in (MISSING, NULL) else names
    if names is NULL:
        return [], []
    if not isinstance(names, RVector):
        raise NotSupported("barplot(names.arg =) of this kind of value")
    at = [m for _, m, _ in places]
    if shape is None or beside:
        # (the midpoints' matrix: a vector's bars are one column of it)
        cells = mids.data
        rows, cols = mids.attrs["dim"].data
        at = cells
        if len(names.data) == cols != len(cells):
            # (one name for each group, in its middle, ?barplot's colMeans(mp); one for a vector: in the middle of all
            # its bars, graphics/test_8 barplot-names)
            groups = [cells[j * rows:(j + 1) * rows] for j in range(cols)]
            at = [None if None in g else sum(g) / rows for g in groups]
    if len(names.data) != len(at):
        raise _barplot_error(call, "incorrect number of names")
    if is_factor(names):
        levels = names.attrs["levels"].data
        names = RVector("character", [None if k is None else levels[k - 1] for k in names.data])
    if names.type == "logical":
        # (TRUE: the positions themselves as names, those there are; FALSE or NA: none, _shown_names)
        placed = [x for x in at if x is not None]
        shown = dict(zip(placed, _shown_names(names, placed, "barplot(names.arg =)"))) if names.data[0] else {}
        return at, [shown.get(x) for x in at]
    if set(names.attrs or ()) <= {"names", "dim", "dimnames"}:
        # (an array or matrix gives its values in order, its dimnames don't count: drawings.txt names-of-an-array)
        names = RVector(names.type, names.data)
    if names.type in ("integer", "double", "complex") and set(names.attrs or ()) <= {"names"}:
        # (as.character()'s text, up to 15 digits: (1:5) / 7 has 0.142857142857143, 1e15 1e+15, 2^53 9007199254740992, NaN
        # NaN, 100000L 100000, and NA no name; R 4.5.3's pdf(), the same as under boxes, _box_names)
        from .base import coerce_elt
        return at, [None if e is None else coerce_elt(e, names.type, "character") for e in names.data]
    return at, _strings(names, "barplot(names.arg =)", na=None)


def barplot(sess, call, args):
    """barplot() as a program calls it. (plot() of a factor goes to _barplot: R 4.5.3 calls no barplot.default of the
    program's there.)"""
    from .formula import is_formula
    args = list(args)
    height = _arg(args, "height")
    if height is MISSING:
        absent = _without_first(sess, call, args, "barplot", "height")
        # (graphics/test_18 first-argument-missing)
        read = _Reader(sess, _without_unpassed(sess, args, "inside"), "barplot")
        _warn_inside(sess, call, read)
        # (without space its default asks for height at once)
        if read.given("space"):
            read("space", "width")
            if _bar_plotted(read("plot")) is not False:
                read("axisnames", "names.arg")
        raise absent
    _refuse_own(sess, "barplot", height, call)
    if is_formula(height):
        raise NotSupported("barplot() of a formula")
    return _barplot(sess, call, args)


def _warn_inside(sess, call, read):
    if read.given("inside"):
        sess.warn("argument 'inside' is not used (yet)", _method_call("barplot.default", call))


def _barplot(sess, call, args):
    """barplot(height): bars for a vector, stacked or (beside = TRUE) side by side for a matrix's columns. Its value is
    the bars' midpoints, invisible when they are drawn (?barplot, Value; graphics/test_3).

    What is read and checked when, in R 4.5.3 (graphics/test_18 barplot-order, barplot-first-error, barplot-flags; test_15
    unused-barplot, test_16 barplot-height-error-first): inside isn't read, only warned of; beside, for a matrix without
    space; space, width, plot (an NA's error only without names.arg, else after ylim); unless plot is FALSE axisnames, and
    unless that is FALSE names.arg; height's kind; col, legend.text, log; beside for a matrix with space; offset; the
    places, with space's errors; horiz, xlim, ylim. The rest only for drawing: the device is opened; xpd, add; the new
    page, the arguments of ... as the call has them, limits, titles' styles, the window; density (then angle), border; the
    colours; the bars; axisnames' NA, the names' number; with names cex.names, axis.lty; ann, and unless that is FALSE
    main, sub, xlab, ylab; axes, and unless that is FALSE cex.axis. args.legend isn't read."""
    height = _arg(args, "height")
    # (these of the caller's own arguments may be passed on without having been given: graphics/test_16
    # not-given-passed-on)
    read = _Reader(sess, _without_unpassed(sess, args, "angle", "inside", "args.legend"), "barplot")
    _refuse(read.args, "barplot")
    _warn_inside(sess, call, read)
    # (R 4.5.3 reads beside for a matrix only, not for a vector, test_15 unused-barplot, a table or array of one extent, or
    # an array of three, whose error comes below)
    is_matrix = isinstance(height, RVector) and height.attrs and "dim" in height.attrs and len(height.attrs["dim"].data) == 2
    beside = False

    def grouped():
        # (what is no TRUE or FALSE is an error where beside is read, in words that differ with space = and without:
        # graphics/test_18 barplot-beside-kinds)
        if not read.given("beside"):
            return False
        v = read("beside")
        if not read.given("space"):
            v = _bar_plotted(v, what="beside")
            if v is None:
                raise _error(_NOT_KNOWN)
            return v
        v = _flag(v, call_text="barplot(beside =)")
        if _arg(read.args, "beside").type == "character":
            raise NotSupported("barplot(beside =) other than TRUE or FALSE")  # (R 4.5.3 stops later on)
        return v

    if not is_matrix:
        read.args = _without(read.args, "beside")
    elif not read.given("space"):
        beside = grouped()
    read("space", "width")
    drawn = _bar_plotted(read("plot"))
    labelled = True
    if drawn is not False:
        labelled = _bar_named(read("axisnames"))
        if None in (drawn, labelled) and not read.given("names.arg"):
            raise _error(_NOT_KNOWN)
        if labelled is not False:
            read("names.arg")
    _bar_height_kind(height, call)  # (before the colours and all that follows: test_16 barplot-height-error-first)
    read("col")
    read.only("legend.text", None)
    read.only("log", "")
    if is_matrix and read.given("space"):
        beside = grouped()
    read.only("offset", 0)
    if isinstance(height, RList) or height.type not in ("logical", "integer", "double") or not height.data:
        _bar_heights(height, call)  # (refused; R 4.5.3's error for them comes here)
    if read("width") is NULL:
        raise NotSupported("barplot(width = NULL)")
    n = len(height.data)
    # (the midpoints; the heights, the bars' places, ends and rectangles, and their fills)
    with mem.reserve(n, "double", (16 * n, "double"), (n, "character")):
        values, shape, own = _bar_heights(height, call)
        stacked = shape is not None and not beside
        places = _bar_positions(sess, read.args, shape[1] if stacked else n, shape, beside)
        horiz = read("horiz")
        horiz = horiz is not MISSING and _flag(horiz, call_text="barplot(horiz =)")
        read("xlim", "ylim")
        if drawn is None:
            raise _error(_NOT_KNOWN)
        mids = _dbl([m for _, m, _ in places])
        if not stacked:
            # (a column for a vector, also with beside = TRUE; a column for each group, with matrix()'s warning where one
            # group's places don't fill them: graphics/test_3 barplot-beside-one-space)
            from .mat import matrix
            mids = matrix(sess, PLAIN, [("data", mids), ("ncol", _iv(1 if shape is None else shape[1]))])
        else:
            mids = _named_by_space(mids, _arg(read.args, "space"))
        ends = _bar_ends(values, shape, beside)
        # (the range of a stacked bar's ends has its base, 0, in it: a matrix of NA draws an empty plot, a vector of NA
        # has these warnings, without plotting too, and then the window's error. graphics/test_8 barplot-nothing)
        reach = [e for _, e in ends if e is not None] + ([0.0] if stacked else [])
        if not reach and _arg(read.args, "xlim" if horiz else "ylim") in (MISSING, NULL):
            _warn_empty(sess)
        if drawn:
            _bar_draw(sess, call, read, dict(places=places, mids=mids, ends=ends, reach=reach, own=own, shape=shape,
                                             beside=beside, stacked=stacked, horiz=horiz, labelled=labelled))
        else:
            read.finish()
            sess.visible = True
            return mids
    sess.visible = False
    return mids


def _bar_named(v):
    """barplot(axisnames =): TRUE, FALSE, or None for NA, whose error comes where the names are drawn."""
    if v is MISSING:
        return True
    if not isinstance(v, RVector) or v.type != "logical" or len(v.data) != 1:
        raise NotSupported("barplot(axisnames =) other than TRUE or FALSE")
    return v.data[0]


def _bar_window(args, g):
    """The window barplot() draws in, or R's error for its limits."""
    # (x's limits are checked before y's, whichever has the values: R 4.5.3 with NA in both)
    usr = ()
    for axis in ("x", "y"):
        lim = _limits(args, "barplot", ((axis + "lim", axis),))[0]
        on_values = (axis == "x") == g["horiz"]
        along = g["reach"] if on_values else [e for p in g["places"] for e in (p[0], p[2])]
        if lim is None and (not along or any(e is None or not math.isfinite(e) for e in along)):
            # (graphics/test_3 barplot-infinite-height and its horizontal one, test_8 barplot-nothing)
            raise _error("need finite '%slim' values" % axis)
        if on_values:
            usr += _value_window(lim, g["reach"])
            continue
        # (from the first bar's left to the last one's right, 4% more at each end: graphics/test_3 barplot-usr;
        # the least left and the greatest right with a negative width or space, R 4.5.3)
        lo, hi = lim or (min(p[0] for p in g["places"]), max(p[2] for p in g["places"]))
        # (reversed limits: the same window the other way round, graphics/test_15 barplot-reversed)
        usr += _window((lo, hi), (), axis) if lo <= hi else _window((hi, lo), (), axis)[::-1]
    return usr


def _bar_draw(sess, call, read, g):
    """The bars drawn: the end of the order that _barplot() describes. g: what it worked out."""
    from .base import FORMALS
    horiz, places = g["horiz"], g["places"]
    known = FORMALS["barplot"].formals
    _open(sess)
    read.only("xpd", True)
    add = _add_flag(read("add"), "barplot")
    # (the bars' fills and names are worked out before the page is started; their R errors come where R has them, below)
    fills = colour_error = names = names_error = None
    try:
        fills = _bar_fills(read.args, call, g["shape"])
    except RError as e:
        colour_error = e

    def dots():
        # (without add = on the new page before it has its window; with it where they are first used, by the names' axis,
        # the titles or the values' axis: graphics/test_18 barplot-add-order)
        read.rest(known)
        for n, _ in read.args:
            if n not in known:
                read.refuse("barplot(%s =)" % n)

    def drawn_names():
        """The names' positions and words, or R's error for their number; None without names."""
        if g["labelled"] is None:
            raise _error(_NOT_KNOWN)
        if not g["labelled"]:
            return None
        at, words = _bar_names(read.args, g["own"], places, g["mids"], g["shape"], g["beside"], call)
        return (at, words) if at else None

    if add:
        read.refuse("barplot(add = TRUE)")
        read("density", "border")
        _started(sess)
        if colour_error is not None:
            raise _error(colour_error.message)
        _bar_border(read.args, call)
        checks = lambda: (dots(), _title_checks(sess, read.args, "barplot", None))
        if drawn_names() is not None:
            read("cex.names")
            dots()
            read("axis.lty")
            checks()
        if read.given("ann") and _flag(read("ann"), call_text="barplot(ann =)"):
            read("main", "sub", "xlab", "ylab")
            checks()
        if _flag(read("axes"), call_text="barplot(axes =)") if read.given("axes") else True:
            read("cex.axis")
            checks()
        read.finish()
    try:
        names = drawn_names()
    except RError as e:
        names_error = e
    # (the window left by an error: 0 to 1 along the values, with 4% more along the bars. graphics/test_8
    # failed-window)
    page = _blank_page(sess, (0.0, 1.0, -0.04, 1.04) if horiz else (-0.04, 1.04, 0.0, 1.0))
    with _whole_or_none(sess, page):
        # (each argument sees the window it has in R 4.5.3: graphics/test_17 barplot-usr-in-arguments. An error leaves what
        # was drawn by then: barplot-stops-window, R's pdf())
        dots()
        _still_current(sess, page)
        _check_limits(read.args)
        _title_checks(sess, read.args, "barplot", None)
        page.usr = page.usr0 = usr = _bar_window(read.args, g)
        read.only("density", None)
        if read("density") not in (MISSING, NULL):
            read.only("angle")
        read("border")
        _still_on(sess, page)
        if colour_error is not None:
            raise _error(colour_error.message)
        border = _bar_border(read.args, call)
        # (R draws no box around the bars, and no numbers along them: the names are an item of their own, below; the
        # values' axis comes last)
        page.bare, page.frame = False, False
        page.xaxis = page.yaxis = [], []
        rows = g["shape"][0] if g["stacked"] else 1
        fig = tuple(_geometry(sess, "fig").data)
        for i, (base, end) in enumerate(g["ends"]):
            if base is None or end is None or not (math.isfinite(base) and math.isfinite(end)):
                continue  # (not drawn: c(Inf, 1) with ylim = c(0, 5) has its second bar only, R 4.5.3)
            left, _, right = places[i // rows if g["stacked"] else i % len(places)]
            if left is None or not (math.isfinite(left) and math.isfinite(right)):
                continue  # (no place, after an NA or infinite width or space, with limits given: R 4.5.3 draws the others)
            # (a stacked bar's colours start again at each column's foot; side by side they go on over all bars, R 4.5.3
            # and test/rill-graphics)
            fill = fills[(i % rows if g["stacked"] else i) % len(fills)]
            box = (base, left, end, right) if horiz else (left, base, right, end)
            _add(sess, page, ("rect", [box], fill, border, fig))
        # (the bars are there when the names' number is wrong: graphics/test_8 failed-window)
        if names_error is not None:
            raise names_error
        if names is not None:
            read.only("cex.names", 1)
            read.only("axis.lty", 0)
            _still_on(sess, page)
            names = [x if x is not None and math.isfinite(x) else None for x in names[0]], names[1]
            if all(x is None for x in names[0]):
                # (R 4.5.3 with width = NA and xlim = c(0, 3): also when every name is empty or NA)
                raise _error("no locations are finite")
            names = _names_in_figure(sess, usr, *names, horiz)
            _add(sess, page, ("names", 2 if horiz else 1, *names))
        # (?barplot, ann: "logical specifying if the default annotation (main, sub, xlab, ylab) should appear on the plot")
        if not read.given("ann") or _flag(read("ann"), call_text="barplot(ann =)"):
            read("main", "sub", "xlab", "ylab")
            _still_on(sess, page)
            if read.given("sub"):
                read.refuse("barplot(sub =)")
            page.xlab, page.ylab = (_string1(_arg(read.args, k), "barplot(%s =)" % k) or "" for k in ("xlab", "ylab"))
            _set_main(page, read.args, "barplot")
        # (axes before cex.axis: graphics/test_17 barplot-axes-order. ?barplot, axes: "if TRUE, a vertical (or horizontal,
        # if horiz is true) axis is drawn")
        if not read.given("axes") or _flag(read("axes"), call_text="barplot(axes =)"):
            read.only("cex.axis", 1)
            page.xaxis, page.yaxis = (None, ([], [])) if horiz else (([], []), None)
        read.finish()


def _bar_border(args, call):
    v = _arg(args, "border")
    if isinstance(v, RVector) and len(v.data) != 1:
        raise NotSupported("barplot(border =) other than one colour")
    return _border(args, "barplot", call)


def _bar_fills(args, call, shape):
    """The colours of barplot()'s bars, to be recycled; None for a bar without fill."""
    v = _arg(args, "col")
    count = len(v.data) if isinstance(v, RVector) else 1
    if v is MISSING or v is NULL:
        # (?barplot, col: "grey" for a vector, "a gamma-corrected grey palette if height is a matrix": one for each row,
        # also for a matrix of one row, R 4.5.3)
        return ["#BEBEBE"] if shape is None else _greys(shape[0])
    # (every colour is read, also the ones past the last bar: R 4.5.3 stops at an invalid one there)
    with mem.reserve(count, "character"):
        return _fills(args, "barplot", call, count)


ENTRIES = {"barplot": _marking(barplot), "legend": _marking(legend), "matplot": _marking(matplot),
           "matpoints": _marking(matpoints), "matlines": _marking(matlines), "ppoints": ppoints,
           "qqnorm": _marking(qqnorm), "qqplot": _marking(qqplot), "qqline": _marking(qqline)}
