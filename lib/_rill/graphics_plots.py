"""Base graphics, Q7 part 2: hist(), barplot() and boxplot(), their values first (what Rscript prints), then their
drawing on the session's page (graphics.py's Page, drawn by lib/_graphics.py); and dev.cur(), dev.list().

What R does, observed with the corpus oracle (R 4.5.3) as a black box and read in R's documentation (?hist,
?nclass.FD, ?barplot, ?boxplot, ?boxplot.stats, ?fivenum, ?dev.cur):

- hist(x) counts the finite values of x in the cells between its breaks: right-closed (a, b] with the first cell
  closed too (right = TRUE, include.lowest = TRUE), each break moved by fuzz times the median cell width so a value
  on a break, give or take rounding, lands where the closed side says.  breaks: "Sturges" (the default), "Scott" or
  "FD" (matched as match.arg matches, lower case), a number of cells, the breaks themselves, or a function of x
  giving either; a number of cells n is pretty(range(x), n, min.n = 1)'s breaks.  Its value, class "histogram", is
  breaks, counts, density, mids, xname and equidist: visible with plot = FALSE, invisible when drawn.
- barplot(height) draws a bar per value (a stacked bar per column of a matrix, or bars side by side with beside =
  TRUE) and returns the bars' midpoints: a one-column matrix for a vector, a vector for a stacked matrix, a matrix
  for beside; bar i spans its width after space * mean(width) of gap.  Its window runs over the bars' ends with
  xaxs's 4% at each end, and over the heights (and -0.01 times each) exactly, as yaxs = "i".
- boxplot(x, ...) gives boxplot.stats of each group: fivenum's hinges, whiskers to the furthest values within
  range times the box's length, the values past them (out, with their group), and conf, the median plus or minus
  1.58 times the box's length over sqrt(n).

Rscript's device is a pdf device, number 2: dev.cur() names it (or the null device, 1), as dev.off() does.
"""

import math

from . import fmt
from . import graphics
from .eval import NotSupported, RError, MISSING
from .values import NULL, RList, RVector, Sym, Lang, sym, has_class

_arg = graphics._arg


def _named(fn):
    """The call as R names it inside the method the generic reached (hist.default(<the call's arguments>))."""
    def make(call):
        return Lang(sym(fn), call.args)
    return make


def _err(message, call_lang, frames):
    e = RError(message, call_lang)
    e.frames = frames
    return e


def _only(args, allowed, fn):
    for n, v in args:
        if n not in allowed and v is not MISSING:
            raise NotSupported("%s(%s =)" % (fn, n) if n else "%s() with more unnamed arguments" % fn)


def _logical1(v, what, default):
    if v is MISSING or v is NULL:
        return default
    if isinstance(v, RVector) and v.type in ("logical", "integer", "double") and len(v.data) == 1 \
            and v.data[0] is not None:
        return bool(v.data[0])
    raise NotSupported("%s other than TRUE or FALSE" % what)


def _plain_numbers(v):
    """A plain numeric vector's (or matrix's) values as floats, None for NA and NaN; None when v isn't one."""
    from .factors import is_factor
    if not isinstance(v, RVector) or v.type not in ("integer", "double") or is_factor(v):
        return None
    if v.attrs and set(v.attrs) - {"names", "dim", "dimnames"}:
        return None
    return [None if e is None or e != e else float(e) for e in v.data]


def _finite(xs):
    return [x for x in xs if x is not None and math.isfinite(x)]


def _dv(xs):
    return RVector("double", list(xs))


def _cv(*xs):
    return RVector("character", list(xs))


def _matrix(values, nrow, ncol):
    return RVector("double", list(values), {"dim": RVector("integer", [nrow, ncol])})


def _median(xs):
    s = sorted(xs)
    n = len(s)
    return s[n // 2] if n % 2 else 0.5 * (s[n // 2 - 1] + s[n // 2])


def _quantile7(s, p):
    """quantile(type = 7) of sorted values."""
    h = (len(s) - 1) * p
    lo = math.floor(h)
    hi = math.ceil(h)
    return s[lo] + (h - lo) * (s[hi] - s[lo])


def _signif(v, digits):
    if v == 0 or not math.isfinite(v):
        return v
    e = math.floor(math.log10(abs(v))) - digits + 1
    return round(v / 10 ** e) * 10 ** e if e >= 0 else round(v * 10 ** -e) / 10 ** -e


def _gray(level):
    k = int(255 * level + 0.5)
    return "#%02X%02X%02X" % (k, k, k)


def _gray_colors(n):
    """grey.colors(n): from grey 0.3 to 0.9, gamma 2.2 (?gray.colors)."""
    if n == 1:
        return [_gray(0.3)]
    a, b = 0.3 ** 2.2, 0.9 ** 2.2
    return [_gray((a + (b - a) * i / (n - 1)) ** (1 / 2.2)) for i in range(n)]


def _colours(v, n, fn, call, frames, default):
    """col: one colour per bar (recycled), default the given list."""
    if v is MISSING or v is NULL:
        return [default[i % len(default)] for i in range(n)]
    if not isinstance(v, RVector) or not v.data or v.attrs and set(v.attrs) - {"names"}:
        raise NotSupported("%s(col =) of this kind of value" % fn)
    one = [graphics._colour(RVector(v.type, [e]), fn, fmt.deparse(call), frames) for e in v.data]
    return [one[i % len(one)] for i in range(n)]


def _window_i(lo, hi):
    """par("usr") along an axis with xaxs = "i": the limits as they are (a single value widened as plot()'s)."""
    if lo == hi:
        d = 0.4 * abs(lo) if lo != 0 else 1.0
        lo, hi = lo - d, hi + d
    if not (math.isfinite(lo) and math.isfinite(hi)) or hi - lo >= 1e307:
        raise NotSupported("a plot window this wide")
    return lo, hi


def _labels_arg(args, name, fn, default):
    v = _arg(args, name)
    if v is MISSING:
        return default
    if v is NULL:
        return None
    return graphics._string1(v, "%s(%s =)" % (fn, name))


# ------------------------------------------------------------------ hist()

_HIST_DRAW_ARGS = ("density", "angle", "col", "border", "main", "xlim", "ylim", "xlab", "ylab", "axes", "labels")
_HIST_OWN = ("x", "breaks", "freq", "probability", "include.lowest", "right", "fuzz", "plot", "warn.unused",
             "nclass") + _HIST_DRAW_ARGS
_BREAK_RULES = ("sturges", "fd", "freedman-diaconis", "scott")


def _match_rule(s):
    """match.arg's choice for the rule's name (lower case): exact, else the one it begins."""
    if s in _BREAK_RULES:
        return s
    hits = [r for r in _BREAK_RULES if r.startswith(s)] if s else []
    return hits[0] if len(hits) == 1 else None


def _nclass(sess, rule, xs, call, frames):
    n = len(xs)
    if rule == "sturges":
        return math.ceil(math.log2(n) + 1) if n else -math.inf
    if n < 2:
        if n == 0:
            raise NotSupported("hist(breaks = \"%s\") of no finite values" % rule)
        # (one value: its variance is NA, nclass.scott's and nclass.FD's error, R 4.5.3)
        text = ("if (h > 0) max(1, ceiling(diff(range(x))/h)) else 1L" if rule == "scott" else
                "if (h > 0) ceiling(diff(range(x))/h * length(x)^(1/3)) else 1L")
        raise graphics._error("missing value where TRUE/FALSE needed", text,
                       frames + ["nclass.scott" if rule == "scott" else "nclass.FD"])
    if rule == "scott":
        return _scott(xs)
    # (?nclass.FD: the IQR of signif(x, 5), else symmetric quantiles further out, to c(1, 511)/512, the width scaled
    # as the IQR's (1 - 2 al); none: Scott's choice; a black box fitted to the oracle's nclass.FD)
    s = sorted(_signif(x, 5) for x in xs)
    h = 2 * (_quantile7(s, 0.75) - _quantile7(s, 0.25))
    al = 0.25
    while h == 0:
        al /= 2
        if al < 1 / 512:
            break
        h = (_quantile7(s, 1 - al) - _quantile7(s, al)) / (1 - 2 * al)
    if h > 0:
        return math.ceil((max(xs) - min(xs)) / h * n ** (1 / 3))
    return _scott(xs)


def _scott(xs):
    n = len(xs)
    m = sum(xs) / n
    var = sum((x - m) ** 2 for x in xs) / (n - 1)
    h = 3.5 * math.sqrt(var) * n ** (-1 / 3)
    return max(1, math.ceil((max(xs) - min(xs)) / h)) if h > 0 else 1


def _pretty_breaks(xs, nclass):
    from .pretty import pretty_values
    lo, hi = min(xs), max(xs)
    return [float(b) for b in pretty_values(lo, hi, int(nclass), min_n=1)]


def hist(sess, call, args):
    """hist(x, breaks, ...): a histogram's counts (class "histogram"), drawn unless plot = FALSE."""
    frames = ["hist", "hist.default"]
    here = Lang(sym("hist.default"), call.args)
    _only(args, _HIST_OWN, "hist")
    x = _arg(args, "x")
    from .factors import is_factor
    if isinstance(x, RVector) and x.attrs and "class" in x.attrs and not is_factor(x):
        raise NotSupported("hist() of a classed vector")
    xs = _plain_numbers(x)
    if xs is None:
        if isinstance(x, RList) or isinstance(x, RVector):
            raise _err("'x' must be numeric", here, frames)
        raise NotSupported("hist() of this kind of value")
    e = graphics._expression(call, "x", _formals("hist"))
    if e is None:
        raise NotSupported("hist() of x passed through ...")
    xname = fmt.deparse(e)
    xs = _finite(xs)
    fuzz = _arg(args, "fuzz")
    fuzz = 1e-7 if fuzz in (MISSING, NULL) else graphics._number1(fuzz, "hist(fuzz =)", 1e-7)
    if not fuzz >= 0:
        raise _err("fuzz must be non-negative", here, frames + ["stopifnot"])
    right = _logical1(_arg(args, "right"), "hist(right =)", True)
    lowest = _logical1(_arg(args, "include.lowest"), "hist(include.lowest =)", True)
    plot = _logical1(_arg(args, "plot"), "hist(plot =)", True)
    breaks = _arg(args, "breaks")
    if breaks is MISSING and _arg(args, "nclass") not in (MISSING, NULL):
        breaks = _arg(args, "nclass")
    if breaks is MISSING:
        breaks = _cv("Sturges")

    def run():
        b = breaks
        from .values import RClosure, RBuiltin
        if isinstance(b, (RClosure, RBuiltin)):
            from .eval import Callback
            b = yield Callback.call(b, [(None, RVector("double", list(xs)))])
            # (the function's value is a number of cells or the breaks: anything else, a name too, is no number)
            if not (isinstance(b, RVector) and b.type in ("integer", "double", "logical")):
                raise _err("invalid number of 'breaks'", here, frames)
        bs = _breaks(sess, b, xs, here, frames)
        return _histogram(sess, call, args, here, frames, xname, xs, bs, b, fuzz, right, lowest, plot)

    from .eval import Callback
    return Callback(run(), preserve_visibility=True)


def _formals(fn):
    from .base import FORMALS
    return FORMALS[fn]


def _breaks(sess, b, xs, here, frames):
    """The breaks, from what breaks gave: a rule's name, a number of cells, or the breaks."""
    if isinstance(b, RVector) and b.type == "character" and not b.attrs:
        if len(b.data) != 1 or b.data[0] is None:
            raise NotSupported("hist(breaks =) of other than one name")
        rule = _match_rule(b.data[0].lower())
        if rule is None:
            raise graphics._error("'arg' should be one of “sturges”, “fd”, “freedman-diaconis”, "
                           "“scott”",
                           'match.arg(tolower(breaks), c("sturges", "fd", "freedman-diaconis", "scott"))',
                           frames + ["match.arg"])
        nclass = _nclass(sess, rule, xs, here, frames)
        return _cells(nclass, xs, here, frames)
    vals = _plain_numbers(b) if isinstance(b, RVector) and not (b.attrs and "dim" in b.attrs) else None
    if vals is None:
        if isinstance(b, RVector) and b.type == "logical" and len(b.data) == 1 and b.data[0] is None:
            raise _err("invalid number of 'breaks'", here, frames)
        if isinstance(b, RVector) and b.type == "character":
            raise NotSupported("hist(breaks =) of this kind of value")
        if isinstance(b, (RVector, RList)) or b is NULL:
            raise _err("invalid number of 'breaks'", here, frames)
        raise NotSupported("hist(breaks =) of this kind of value")
    if len(vals) == 1:
        return _cells(vals[0], xs, here, frames)
    if len(vals) == 0:
        raise _err("invalid number of 'breaks'", here, frames)
    if any(v is None or not math.isfinite(v) for v in vals):
        raise NotSupported("hist(breaks =) with a missing or infinite break")
    out = sorted(vals)
    return RVector(b.type, [int(v) for v in out] if b.type == "integer" else out)


def _cells(nclass, xs, here, frames):
    if nclass is None or not (math.isfinite(nclass) and nclass >= 1):
        raise _err("invalid number of 'breaks'", here, frames)
    if not xs:
        # (R's error here comes with min()'s and max()'s warnings: refused until they are modelled)
        raise NotSupported("hist() of no finite values with a number of cells")
    if nclass >= 2 ** 31:
        raise NotSupported("hist(breaks =) past the integer range")
    return RVector("double", _pretty_breaks(xs, nclass))


def _histogram(sess, call, args, here, frames, xname, xs, bv, b_given, fuzz, right, lowest, plot):
    bs = [float(v) for v in bv.data]
    nb = len(bs)
    if nb > 10 ** 7:
        raise NotSupported("hist() of this many breaks")
    widths = [bs[i + 1] - bs[i] for i in range(nb - 1)]
    diddle = fuzz * _median(widths)
    if right:
        fz = [-diddle if lowest else diddle] + [diddle] * (nb - 1)
    else:
        fz = [-diddle] * (nb - 1) + [diddle if lowest else -diddle]
    fb = [bs[i] + fz[i] for i in range(nb)]
    counts = [0] * (nb - 1)
    for x in xs:
        # (the cell (fb[i], fb[i+1]] (right) or [fb[i], fb[i+1]): i is the number of breaks below x (right), or at
        # or below it, less one, found by halving)
        lo, hi = 0, nb
        while lo < hi:
            mid = (lo + hi) // 2
            if fb[mid] < x or (not right and fb[mid] == x):
                lo = mid + 1
            else:
                hi = mid
        i = lo - 1
        if 0 <= i < nb - 1:
            counts[i] += 1
    if sum(counts) < len(xs):
        raise _err("some 'x' not counted; maybe 'breaks' do not span range of 'x'", here, frames)
    n = len(xs)
    density = [c / (n * w) if n * w != 0 else (math.nan if c == 0 else math.inf) for c, w in zip(counts, widths)]
    mids = [0.5 * (bs[i] + bs[i + 1]) for i in range(nb - 1)]
    mean_w = sum(widths) / len(widths) if widths else math.nan
    equidist = (max(widths) - min(widths) < 1e-7 * mean_w) if widths else True
    value = RList([bv, RVector("integer", counts), _dv(density), _dv(mids), _cv(xname),
                   RVector("logical", [bool(equidist)])],
                  {"names": _cv("breaks", "counts", "density", "mids", "xname", "equidist"),
                   "class": _cv("histogram")})
    if not plot:
        if _logical1(_arg(args, "warn.unused"), "hist(warn.unused =)", True):
            unused = [nm for nm in _HIST_DRAW_ARGS if _arg(args, nm) is not MISSING]
            if unused:
                quoted = ", ".join("‘%s’" % nm for nm in unused)
                sess.warn(("arguments %s are not made use of" if len(unused) > 1 else "argument %s is not made use of")
                          % quoted, here)
        sess.visible = True
        return value
    freq = _arg(args, "freq")
    if freq not in (MISSING, NULL):
        freq = _logical1(freq, "hist(freq =)", True)
    elif _arg(args, "probability") not in (MISSING, NULL):
        freq = not _logical1(_arg(args, "probability"), "hist(probability =)", False)
    else:
        freq = equidist
    for nm in ("density", "angle"):
        if _arg(args, nm) not in (MISSING, NULL):
            raise NotSupported("hist(%s =)" % nm)
    if _arg(args, "labels") not in (MISSING,) and _logical1(_arg(args, "labels"), "hist(labels =)", False):
        raise NotSupported("hist(labels =) other than FALSE")
    axes = _logical1(_arg(args, "axes"), "hist(axes =)", True)
    ys = counts if freq else density
    if any(not math.isfinite(y) for y in ys):
        raise NotSupported("hist() drawn with an infinite or missing height")
    where = "plot.histogram(r, freq = freq1, col = col, border = border, angle = angle, density = density, " \
            "main = main, xlim = xlim, ylim = ylim, xlab = xlab, ylab = ylab, axes = axes, labels = labels, ...)"
    pframes = frames + ["plot", "plot.histogram"]
    fill = graphics._colour(_arg(args, "col"), "hist", where, pframes) if _arg(args, "col") not in (MISSING, NULL) \
        else graphics._r_colour("lightgray")
    border = graphics._border(args, "hist", call)
    xlim = graphics._lim(_arg(args, "xlim"), "hist(xlim =)")
    ylim = graphics._lim(_arg(args, "ylim"), "hist(ylim =)")
    usr = (graphics._window(xlim or (bs[0], bs[-1]), [], "x") +
           graphics._window(ylim or (min(0.0, min(ys)), max(0.0, max(ys))), [], "y"))
    main = _labels_arg(args, "main", "hist", "Histogram of " + xname)
    xlab = _labels_arg(args, "xlab", "hist", xname)
    ylab = _labels_arg(args, "ylab", "hist", "Frequency" if freq else "Density")
    page = graphics.Page(usr, xlab or "", ylab or "", main)
    page.frame = False
    if not axes:
        page.axes = (([], []), ([], []))
    graphics._new_page(sess, page)
    if freq and not equidist:
        sess.warn("the AREAS in the plot are wrong -- rather use 'freq = FALSE'", graphics._call(where))
    page.items.append(("rect", [(bs[i], 0.0, bs[i + 1], ys[i]) for i in range(nb - 1)], fill, border))
    sess.visible = False
    return value


# ------------------------------------------------------------------ barplot()

_BAR_OWN = ("height", "width", "space", "names.arg", "beside", "horiz", "col", "border", "main", "xlab", "ylab",
            "xlim", "ylim", "axes", "axisnames", "plot")


def barplot(sess, call, args):
    """barplot(height, ...): bars, their midpoints returned."""
    frames = ["barplot", "barplot.default"]
    here = Lang(sym("barplot.default"), call.args)
    _only(args, _BAR_OWN, "barplot")
    h = _arg(args, "height")
    from .frames import is_df
    if isinstance(h, RList) and is_df(h):
        raise _err("'height' must be a vector or a matrix", here, frames)
    if isinstance(h, RVector) and h.type == "character":
        raise graphics._error("non-numeric argument to binary operator", "-0.01 * height", frames)
    if not isinstance(h, RVector) or h.type not in ("logical", "integer", "double"):
        raise NotSupported("barplot() of this kind of value")
    from .factors import is_factor
    attrs = set(h.attrs or ())
    cls = list(h.attrs["class"].data) if "class" in attrs else []
    if is_factor(h) or cls not in ([], ["table"]) or attrs - {"names", "dim", "dimnames", "class"}:
        raise NotSupported("barplot() of this kind of value")
    vals = [None if e is None or e != e else float(e) for e in h.data]
    dim = list(h.attrs["dim"].data) if "dim" in attrs else None
    dn = h.attrs.get("dimnames") if h.attrs else None
    names = None
    if dim is not None and len(dim) == 1:
        # (a one-way table: a vector, named by its dimnames)
        if isinstance(dn, RList) and dn.data and isinstance(dn.data[0], RVector):
            names = list(dn.data[0].data)
        dim = None
    elif dim is not None and len(dim) != 2:
        raise NotSupported("barplot() of an array")
    if dim is None and "names" in attrs:
        names = list(h.attrs["names"].data)
    beside = _logical1(_arg(args, "beside"), "barplot(beside =)", False)
    horiz = _logical1(_arg(args, "horiz"), "barplot(horiz =)", False)
    plot = _logical1(_arg(args, "plot"), "barplot(plot =)", True)
    if not vals:
        raise NotSupported("barplot() of no values")
    if dim is None:
        nr, nc, matrix = len(vals), 1, False
        groups = [[v] for v in vals]  # (each bar its own column of one)
        if names is None:
            pass
    else:
        nr, nc, matrix = dim[0], dim[1], True
        groups = [vals[j * nr:(j + 1) * nr] for j in range(nc)]
        if isinstance(dn, RList) and len(dn.data) == 2 and isinstance(dn.data[1], RVector):
            names = list(dn.data[1].data)
    # (the bars: one per value for a vector or beside, one per column stacked)
    nbars = nr * nc if (not matrix or beside) else nc
    width = _arg(args, "width")
    widths = [1.0] if width in (MISSING, NULL) else graphics._numbers(width, "barplot(width =)")
    if not widths or any(w is None or not math.isfinite(w) for w in widths):
        raise NotSupported("barplot(width =) with a missing value")
    widths = [widths[i % len(widths)] for i in range(nbars)]
    space = _arg(args, "space")
    if matrix and beside:
        sp = [0.0, 1.0] if space in (MISSING, NULL) else graphics._numbers(space, "barplot(space =)")
        if len(sp) != 2:
            raise NotSupported("barplot(space =) of other than two numbers with beside = TRUE")
        spaces = [sp[1] if i % nr == 0 else sp[0] for i in range(nbars)]
    else:
        sp = [0.2] if space in (MISSING, NULL) else graphics._numbers(space, "barplot(space =)")
        if not sp:
            raise NotSupported("barplot(space =) of no values")
        spaces = [sp[i % len(sp)] for i in range(nbars)]
    if any(s is None or not math.isfinite(s) for s in spaces):
        raise NotSupported("barplot(space =) with a missing value")
    mean_w = sum(widths) / len(widths)
    right, pos = [], 0.0
    for i in range(nbars):
        pos = pos + spaces[i] * mean_w + widths[i]
        right.append(pos)
    mids = [right[i] - widths[i] / 2 for i in range(nbars)]
    left = [mids[i] - widths[i] / 2 for i in range(nbars)]
    na = _arg(args, "names.arg")
    if na not in (MISSING, NULL):
        labels = graphics._strings(na, "barplot(names.arg =)")
        if len(labels) != (nc if matrix and beside else nbars):
            raise _err("incorrect number of names", here, frames)
        names = labels
    if not matrix:
        value = _matrix(mids, nbars, 1)
    elif beside:
        value = _matrix(mids, nr, nc)
    else:
        value = _dv(mids)
    if not plot:
        sess.visible = True
        return value
    # (the bars as (left, bottom, right, top, row)): a stacked column's pieces are its running sums
    bars, tops = [], []
    if matrix and not beside:
        for j, col in enumerate(groups):
            run = 0.0
            for i, v in enumerate(col):
                if v is None:
                    continue
                bars.append((left[j], run, right[j], run + v, i))
                run += v
                tops.append(run)
    else:
        for k, v in enumerate(vals):
            tops.append(v)
            if v is not None:
                bars.append((left[k], 0.0, right[k], v, k % nr if matrix else 0))
    tops = [t for t in tops if t is not None]
    heights = tops + [-0.01 * t for t in tops]
    if not heights:
        raise NotSupported("barplot() of only missing values")
    if any(not math.isfinite(t) for t in heights):
        raise NotSupported("barplot() of an infinite height")
    blim = graphics._lim(_arg(args, "xlim" if horiz else "ylim"), "barplot(lim =)")
    clim = graphics._lim(_arg(args, "ylim" if horiz else "xlim"), "barplot(lim =)")
    across = graphics._window(clim or (min(left), max(right)), [], "x")
    along = blim if blim is not None else _window_i(min(heights), max(heights))
    usr = (along + across) if horiz else (across + along)
    if matrix:
        default = _gray_colors(nr)
        fills = _colours(_arg(args, "col"), nr, "barplot", call, frames, default)
    else:
        default = [graphics._r_colour("grey")]
        fills = _colours(_arg(args, "col"), nbars, "barplot", call, frames, default)
    border = graphics._border(args, "barplot", call)
    main = _labels_arg(args, "main", "barplot", None)
    xlab = _labels_arg(args, "xlab", "barplot", None)
    ylab = _labels_arg(args, "ylab", "barplot", None)
    page = graphics.Page(usr, xlab or "", ylab or "", main)
    page.frame = False
    axes = _logical1(_arg(args, "axes"), "barplot(axes =)", True)
    axisnames = _logical1(_arg(args, "axisnames"), "barplot(axisnames =)", True)
    if names is not None and axisnames:
        at = [sum(mids[j * nr:(j + 1) * nr]) / nr for j in range(nc)] if matrix and beside else mids
        shown = [(a, s) for a, s in zip(at, names) if s is not None]
        cat_axis = ([a for a, _ in shown], [s for _, s in shown])
    else:
        cat_axis = ([], [])
    val_axis = None if axes else ([], [])
    page.axes = (val_axis, cat_axis) if horiz else (cat_axis, val_axis)
    graphics._new_page(sess, page)
    # (the bars of one colour drawn as one item, in the order their colours first come)
    by_fill = {}
    for l, b, r, t, k in bars:
        by_fill.setdefault(fills[k], []).append((b, l, t, r) if horiz else (l, b, r, t))
    for fill, boxes in by_fill.items():
        page.items.append(("rect", boxes, fill, border))
    sess.visible = False
    return value


# ------------------------------------------------------------------ boxplot()

_BOX_OWN = ("x", "range", "names", "plot", "horizontal", "outline", "col", "border", "main", "xlab", "ylab")


def _fivenum(s):
    """fivenum of sorted values: min, hinges, median, max."""
    n = len(s)
    n4 = math.floor((n + 3) / 2) / 2
    d = (1, n4, (n + 1) / 2, n + 1 - n4, n)
    return [0.5 * (s[math.floor(k) - 1] + s[math.ceil(k) - 1]) for k in d]


def _box_stats(xs, coef):
    """boxplot.stats(x, coef): (stats, n, conf, out) of one group, NA dropped (NaN too, as is.na())."""
    vals = [x for x in xs if x is not None]
    n = len(vals)
    if n == 0:
        return [None] * 5, 0, [None, None], []
    st = _fivenum(sorted(vals))
    iqr = st[3] - st[1]
    out = []
    if coef > 0:
        lo, hi = st[1] - coef * iqr, st[3] + coef * iqr
        flags = [x < lo or x > hi for x in vals]
        out = [x for x, f in zip(vals, flags) if f]
        if out:
            kept = [x for x, f in zip(vals, flags) if not f]
            st[0], st[4] = min(kept), max(kept)
    half = 1.58 * iqr / math.sqrt(n)
    conf = [st[2] - half, st[2] + half]
    return st, n, conf, out


def boxplot(sess, call, args):
    """boxplot(x, ...): boxplot.stats of each group (x's elements or columns, or x and the other unnamed
    arguments), drawn unless plot = FALSE."""
    frames = ["boxplot", "boxplot.default"]
    from .frames import is_df
    from .factors import is_factor
    x = _arg(args, "x")
    others = []
    seen_x = False
    for n, v in args:
        if n is None or n == "x":
            if n == "x" or not seen_x:
                seen_x = True
                continue
            others.append(v)
        elif n not in _BOX_OWN and v is not MISSING:
            raise NotSupported("boxplot(%s =)" % n)
    if isinstance(x, Lang) and x.attrs is not None or has_class(x, "formula"):
        raise NotSupported("boxplot() of a formula")
    groups, names = [], None
    if isinstance(x, RList):
        if others:
            raise NotSupported("boxplot() of a list and more groups")
        if x.attrs and (set(x.attrs) - {"names", "class", "row.names"} or ("class" in x.attrs and not is_df(x))):
            raise NotSupported("boxplot() of this kind of list")
        groups = list(x.data)
        if x.attrs and "names" in x.attrs:
            names = ["" if s is None else s for s in x.attrs["names"].data]
    elif isinstance(x, RVector) and x.attrs and "dim" in x.attrs:
        if others:
            raise NotSupported("boxplot() of a matrix and more groups")
        dim = x.attrs["dim"].data
        if len(dim) != 2 or x.type not in ("logical", "integer", "double") or set(x.attrs) - {"dim", "dimnames"}:
            raise NotSupported("boxplot() of this kind of array")
        nr, nc = dim
        groups = [RVector(x.type, x.data[j * nr:(j + 1) * nr]) for j in range(nc)]
        dn = x.attrs.get("dimnames")
        if isinstance(dn, RList) and len(dn.data) == 2 and isinstance(dn.data[1], RVector):
            names = ["" if s is None else s for s in dn.data[1].data]
    else:
        groups = [x] + others
    data = []
    for gv in groups:
        if not isinstance(gv, RVector) or gv.type not in ("logical", "integer", "double") or is_factor(gv) or \
                (gv.attrs and set(gv.attrs) - {"names"}):
            raise NotSupported("boxplot() of this kind of value")
        data.append([None if e is None or e != e else float(e) for e in gv.data])
    k = len(data)
    if k == 0:
        raise NotSupported("boxplot() of no groups")
    if names is None:
        names = [str(i + 1) for i in range(k)]
    nm = _arg(args, "names")
    if nm not in (MISSING, NULL):
        given = graphics._strings(nm, "boxplot(names =)")
        if len(given) != k:
            raise graphics._error("'names' attribute [%d] must be the same length as the vector [%d]" % (len(given), k),
                           'attr(groups, "names") <- names', frames)
        names = given
    coef = _arg(args, "range")
    coef = 1.5 if coef in (MISSING, NULL) else graphics._number1(coef, "boxplot(range =)", 1.5)
    if coef != coef:
        raise NotSupported("boxplot(range =) of NaN")
    if coef < 0:
        raise graphics._error("'coef' must not be negative", "boxplot.stats(unclass(groups[[i]]), range)",
                       frames + ["boxplot.stats"])
    stats, ns, confs, outs, grp = [], [], [], [], []
    for i, xs in enumerate(data):
        st, n, conf, out = _box_stats(xs, coef)
        stats.extend(st)
        ns.append(float(n))
        confs.extend(conf)
        outs.extend(out)
        grp.extend([float(i + 1)] * len(out))
    value = RList([_matrix(stats, 5, k), _dv(ns), _matrix(confs, 2, k), _dv(outs), _dv(grp), _cv(*names)],
                  {"names": _cv("stats", "n", "conf", "out", "group", "names")})
    plot = _logical1(_arg(args, "plot"), "boxplot(plot =)", True)
    if not plot:
        sess.visible = True
        return value
    horizontal = _logical1(_arg(args, "horizontal"), "boxplot(horizontal =)", False)
    outline = _logical1(_arg(args, "outline"), "boxplot(outline =)", True)
    values = [s for s in stats if s is not None] + (outs if outline else [])
    finite = _finite(values)
    if not finite:
        raise NotSupported("boxplot() drawn without finite values")
    across = graphics._window((0.5, k + 0.5), [], "x")
    along = graphics._window((min(finite), max(finite)), [], "y")
    usr = (along + across) if horizontal else (across + along)
    page = graphics.Page(usr, _labels_arg(args, "xlab", "boxplot", None) or "",
                         _labels_arg(args, "ylab", "boxplot", None) or "", _labels_arg(args, "main", "boxplot", None))
    cat_axis = ([float(i + 1) for i in range(k)], names) if k > 1 else ([], [])
    page.axes = (None, cat_axis) if horizontal else (cat_axis, None)
    fills = _colours(_arg(args, "col"), k, "boxplot", call, frames, [None])
    border = graphics._border(args, "boxplot", call)
    graphics._new_page(sess, page)

    def pt(a, b):
        return (b, a) if horizontal else (a, b)

    for i in range(k):
        st = stats[5 * i:5 * i + 5]
        if st[0] is None:
            continue
        c = float(i + 1)
        (l, b), (r, t) = pt(c - 0.4, st[1]), pt(c + 0.4, st[3])
        page.items.append(("rect", [(l, b, r, t)], fills[i], border))
        segs = [pt(c - 0.4, st[2]) + pt(c + 0.4, st[2])]
        page.items.append(("segments", [s for s in segs if all(math.isfinite(e) for e in s)], border, 0, 3.0, 0.0, 0.0))
        whisk = [pt(c, st[0]) + pt(c, st[1]), pt(c, st[3]) + pt(c, st[4]),
                 pt(c - 0.2, st[0]) + pt(c + 0.2, st[0]), pt(c - 0.2, st[4]) + pt(c + 0.2, st[4])]
        whisk = [s for s in whisk if all(math.isfinite(e) for e in s)]
        page.items.append(("segments", whisk, border, 0, 1.0, 0.0, 0.0))
    if outline and outs:
        pairs = [pt(grp[j], outs[j]) for j in range(len(outs)) if math.isfinite(outs[j])]
        page.items.append(("xy", pairs, "p", {"col": border, "pch": 1, "lwd": 1.0, "cex": 1.0}))
    sess.visible = False
    return value


# ------------------------------------------------------------------ devices

def dev_cur(sess, call, args):
    """dev.cur(): the current device, named: Rscript's pdf device (2) once a graphics call opened it, else the null
    device (1)."""
    if args:
        raise NotSupported("dev.cur() with arguments")
    sess.visible = True
    if getattr(sess, "graphics_open", False):
        return RVector("integer", [2], {"names": _cv("pdf")})
    return RVector("integer", [1], {"names": _cv("null device")})


def dev_list(sess, call, args):
    """dev.list(): the open devices, named; NULL with none."""
    if args:
        raise NotSupported("dev.list() with arguments")
    sess.visible = True
    if getattr(sess, "graphics_open", False):
        return RVector("integer", [2], {"names": _cv("pdf")})
    return NULL


ENTRIES = {"hist": hist, "barplot": barplot, "boxplot": boxplot, "dev.cur": dev_cur, "dev.list": dev_list}
