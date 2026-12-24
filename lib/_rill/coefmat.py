"""P values and coefficient tables as text: format.pval() and printCoefmat().

What R's help pages of format.pval, printCoefmat, symnum, format and Round say is cited as help(...); names in
quotes are programs recorded from R 4.5.3, cm-* in rill-tests/lm/test_7.R."""

import math

from . import fmt, mat, mem
from .access import _arg
from .eval import PLAIN, NotSupported, RError
from .mathfn import _round1
from .values import MISSING, NULL, RVector

DOUBLE_EPS = 2.0 ** -52  # help(format.pval), help(printCoefmat): eps = .Machine$double.eps
NUMERIC = ("integer", "double")
# The legend R prints: 0 *** 0.001 ** 0.01 * 0.05 . 0.1 " " 1. A value at a limit has the mark on its left:
# "cm-stars-limits". help(symnum), eps = 1e-5: "absolute precision to be used at left and right boundary"
CUTPOINTS = (0.001, 0.01, 0.05, 0.1, 1.0)
STARS = ("***", "**", "*", ".", " ")
STAR_EPS = 1e-5
PVAL_DOTS = ("nsmall", "width", "scientific", "decimal.mark")
COEFMAT_DOTS = ("print.gap",)


def _number(v, what, default):
    if v is MISSING:
        return default
    if isinstance(v, RVector) and v.type in NUMERIC and len(v.data) == 1:
        x = v.data[0]
        if x is not None and math.isfinite(x):
            return x
    raise NotSupported("%s other than one finite number" % what)


def _flag(v, what, default, call):
    if v is MISSING:
        return default
    if isinstance(v, RVector) and v.type in ("logical",) + NUMERIC and len(v.data) == 1:
        x = v.data[0]
        if x is not None and x == x:
            return bool(x)
        raise RError("missing value where TRUE/FALSE needed", call)
    raise NotSupported("%s other than one logical value" % what)


def _text(v, what, default):
    if v is MISSING:
        return default
    if isinstance(v, RVector) and v.type == "character" and len(v.data) == 1:
        return v.data[0]
    raise NotSupported("%s other than one character value" % what)


def _missing(x):
    return x is None or x != x


def _numeric_strings(values, digits, scipen, decimal, nsmall=0, width=0, kind="double"):
    """One layout with at least `digits` significant digits and one right-justified field for a group of numbers
    (help(format)). The field can be wider than each text: "cm-coef-field", "cm-format-field"."""
    if kind == "logical":
        strings = ["NA" if x is None else ("TRUE" if x else "FALSE") for x in values]
    elif kind == "integer":
        strings = ["NA" if x is None else str(x) for x in values]
    else:
        if not any(x is not None and math.isfinite(x) for x in values):
            nsmall = 0  # "cm-nsmall-infinite": Inf alone gets no decimals
        layout, field = fmt._layout(values, digits, scipen, nsmall)
        width = max(width, field)
        strings = [fmt.format_real1(x, layout).replace(".", decimal) for x in values]
    width = max(width, max((fmt.width(s) for s in strings), default=0))
    return [fmt._pad(s, width, False) for s in strings]


def _format_error(digits, outer):
    error = RError("invalid value %d for 'digits' argument" % digits, PLAIN)
    error.frames = outer
    return error


def _ordinary(x, digits):
    """Whether x is formatted together with the ordinary values, not with the very small ones.

    The limit is the last decade at which x with all its `digits` digits isn't wider in fixed notation (0.0001ddd:
    1 - decade + digits characters) than in scientific (d.ddde-04: digits + 5, or 5 for one digit): decade -4, and -3 for one digit
    ("cm-group-limit-4", "cm-group-limit-3" and their -below; "cm-group-digits"). The decade is that of the double
    log10(x): "cm-group-ulps", "cm-group-ulps-1" and their -below. options(scipen) doesn't move it ("cm-group-scipen").
    Zero and negative values go with the small ones ("cm-group-zero", "cm-group-negative"), Inf with the ordinary ones
    ("cm-inf-ordinary")."""
    if x <= 0:
        return False
    return x >= 1 or math.floor(math.log10(x)) >= (-4 if digits > 1 else -3)


def _eps_digits(digits, widest):
    """(the significant digits of eps after "<", whether a space comes between); widest is the width of the values shown
    beside it, or None."""
    # (help(format.pval) has format(eps, digits); what R shows are two digits fewer)
    n = max(1, digits - 2)  # "cm-eps-alone-1" to -5: "<1e-05" at 1 to 3 digits, "< 1.2e-05" at 4
    if widest is None:
        return n, n > 1  # "cm-eps-alone-3", "cm-eps-alone-4"
    # n digits as d.ddde-dd take n + 5 characters, "<" one more. Where that is wider than the values, one digit fewer than
    # would fill their column: "cm-eps-fit-8" (2 digits beside width 8 stay), "cm-eps-fit-7" (beside 7 they don't);
    # "cm-eps-cut-9" and "cm-eps-cut-10" (2 and 3 digits beside widths 9 and 10)
    if n > 1 and n + 6 > widest:
        n = max(1, widest - 7)
    # No space where one digit is left and the column has at most 6 places: "cm-eps-space-6", "cm-eps-space-7"
    return n, n > 1 or widest > 6


def _p_strings(sess, values, digits, eps, na, scipen, decimal, nsmall=0, width=0, kind="double", outer=("format.pval",)):
    # help(format.pval): "separate formatting for fixed, floating point and very small values; those less than eps are
    # formatted as '< [eps]'". A value equal to eps is shown ("cm-eps-equal"); NA and NaN don't widen the others
    # ("cm-p-missing")
    # A fraction of a digit counts where digits are compared and is cut off where they are shown: "cm-digits-fraction"
    # (2.999 shows 2, 3 shows 3), "cm-group-fraction", "cm-eps-fraction"
    shown = int(digits)
    groups = ([], [])
    tiny = []
    strings = [na] * len(values)
    for i, value in enumerate(values):
        if _missing(value):
            continue
        if value < eps:
            tiny.append(i)
        else:
            groups[_ordinary(value, digits)].append(i)

    def warned():
        if isinstance(scipen, _Warned):
            sess.warn("NAs introduced by coercion to integer range")

    widest = None
    for indices in groups:
        if not indices:
            continue
        if not 1 <= shown <= 22:
            raise _format_error(shown, outer)
        warned()
        group = _numeric_strings([values[i] for i in indices], shown, scipen, decimal, nsmall, width, kind)
        widest = max(widest or 0, fmt.width(group[0]))
        for i, s in zip(indices, group):
            strings[i] = s

    if tiny:
        n, space = _eps_digits(digits, widest)
        n = int(n)
        if n > 22:
            raise _format_error(n, outer)
        warned()
        # (nsmall and width hold for eps too: "cm-eps-nsmall", "cm-eps-width")
        label = ("< " if space else "<") + _numeric_strings([eps], n, scipen, decimal, nsmall, width)[0]
        for i in tiny:
            strings[i] = label
    return strings


class _Warned(int):
    """The penalty of an argument that isn't one: used with a warning each time."""


def _penalty(v, scipen):
    """The penalty in force for format.pval(scientific = v); help(format): "either a logical ..., or an integer penalty (see
    options("scipen"))"."""
    if v is MISSING:
        return scipen
    if not isinstance(v, RVector) or v.type not in ("logical",) + NUMERIC or len(v.data) != 1:
        raise NotSupported("format.pval(scientific =) other than one logical value or number")
    x = v.data[0]
    if x is None or x != x:
        return scipen  # "cm-sci-na"
    if v.type == "logical":
        # FALSE: "cm-sci-false" (1e-314, 316 characters against 6, is fixed), "cm-sci-false-above" (1e-315 isn't). TRUE: any
        # penalty below -28 does the same, as no scientific text has more than 29 characters; the number is our own choice
        return -310 if x else 310
    if x >= 2.0 ** 31 or x <= -2.0 ** 31:
        # not an integer of 32 bits, so as NA, with a warning for each text made by itself, the ordinary numbers', the
        # small ones' and eps's: "cm-sci-large-two", "cm-sci-large-negative", "cm-sci-large-warnings"
        return _Warned(scipen)
    if x > 2147483617:
        # (above it the penalty and a scientific text's width, at most 29, pass 2^31 - 1, and R's answers turn over:
        # "cm-sci-large-last")
        raise NotSupported("format.pval(scientific =) between 2147483617 and 2^31")
    return int(x)  # cut towards zero: "cm-sci-part", "cm-sci-part-negative"


def preflight(call, plan):
    allowed = PVAL_DOTS if call.fn.name == "format.pval" else COEFMAT_DOTS
    used = set()
    for (name, _), formal in zip(call.args, plan):
        if formal is not None:
            continue
        if name not in allowed:
            raise NotSupported("%s() with this additional argument" % call.fn.name)
        if name in used:
            raise NotSupported("%s() with repeated additional arguments" % call.fn.name)
        used.add(name)

def format_pval(sess, call, args):
    pv = _arg(args, "pv")
    if pv is NULL:
        return RVector("character", [])
    if not isinstance(pv, RVector) or pv.type not in ("logical",) + NUMERIC or (
            pv.attrs and not set(pv.attrs) <= {"names", "dim", "dimnames"}):
        raise NotSupported("format.pval() of this kind of value")
    # (the default: help(format.pval), usage)
    digits = _number(_arg(args, "digits"), "format.pval(digits =)", max(1, sess.options["digits"] - 2))
    eps = _number(_arg(args, "eps"), "format.pval(eps =)", DOUBLE_EPS)
    na = _text(_arg(args, "na.form"), "format.pval(na.form =)", "NA")
    scipen = _penalty(_arg(args, "scientific"), sess.options["scipen"])
    decimal = _text(_arg(args, "decimal.mark"), "format.pval(decimal.mark =)", sess.options["OutDec"])
    if not decimal or len(decimal) != 1:
        raise NotSupported("format.pval(decimal.mark =) other than one character")
    nsmall = int(_number(_arg(args, "nsmall"), "format.pval(nsmall =)", 0))
    if not 0 <= nsmall <= 20:
        raise NotSupported("format.pval(nsmall =) outside 0...20")
    width = max(0, int(_number(_arg(args, "width"), "format.pval(width =)", 0)))
    n = len(pv.data)
    number_width = max(32 + min(650, max(0, scipen)), width)
    with mem.reserve(n, "character", (2 * n, "list"), (n, "integer"), (2 * n, "character"),
                     extra_bytes=8 * n * number_width):
        return RVector("character", _p_strings(sess, pv.data, digits, eps, na, scipen, decimal, nsmall, width, pv.type))


def _round_to(x, places):
    """round(x, places) as round() itself does it, NA kept."""
    return None if x is None else _round1(x, places)


def _indices(v, what, default, nc, call):
    if v is MISSING:
        return default
    if not isinstance(v, RVector) or v.type not in NUMERIC:
        raise NotSupported("%s other than positive numeric indices" % what)
    if any(_missing(x) or not math.isfinite(x) or int(x) < 0 for x in v.data):
        raise NotSupported("%s with negative or missing indices" % what)
    if any(int(x) > nc for x in v.data):
        raise RError("subscript out of bounds", call)
    return [int(x) - 1 for x in v.data if int(x)]


def _group_columns(columns, indices, places, digits, scipen, decimal, nr, formatted):
    """The columns rounded to `places`, then in one common layout."""
    values = [_round_to(x, places) for j in indices for x in columns[j]]
    strings = _numeric_strings(values, digits, scipen, decimal)
    for i, j in enumerate(indices):
        formatted[j] = strings[i * nr:(i + 1) * nr]


def _star_codes(p):
    """The marks beside the P values, padded to the widest."""
    codes = []
    for value in p:
        if _missing(value):
            codes.append("")
        elif not -STAR_EPS <= value <= 1 + STAR_EPS:
            # ("cm-stars-outside", "cm-stars-outside-above")
            error = RError("'x' must be between 0 and 1", PLAIN)
            error.frames = ("printCoefmat",)
            raise error
        elif value == -STAR_EPS or value > 1:
            codes.append("NA")  # just below 0 counts as 0, but not at -1e-5 itself: "cm-stars-boundary"
        else:
            codes.append(next(code for limit, code in zip(CUTPOINTS, STARS) if value <= limit))  # "cm-stars-limits"
    size = max(len(code) for code in codes)
    return [code.ljust(size) for code in codes]


def _legend(sess, decimal):
    left, right = ("‘", "’") if sess.options["useFancyQuotes"] else ("'", "'")
    digits, scipen = sess.options["digits"], sess.options["scipen"]
    edges = ["0"] + [_numeric_strings([edge], digits, scipen, decimal)[0] for edge in CUTPOINTS[:-1]]
    legend = " ".join("%s %s%s%s" % (edge, left, code, right) for edge, code in zip(edges, STARS)) + " 1"
    sess.write_out("---\nSignif. codes:  " + legend + "\n")


def _cell(value, quote):
    if value is None:
        return "NA"
    escaped = fmt.escape_string(value, '"' if quote else "")
    return '"' + escaped + '"' if quote else escaped


def _coefficient_index_error(message):
    error = RError(message, PLAIN)
    error.frames = ("printCoefmat",)
    return error


def print_coefmat(sess, call, args):
    x = _arg(args, "x")
    shape = mat.dims(x)
    if shape is None:
        raise RError("'x' must be coefficient matrix/data frame", call)
    if x.type not in ("logical",) + NUMERIC or not set(x.attrs) <= {"dim", "dimnames"}:
        raise NotSupported("printCoefmat() of this kind of matrix")
    nr, nc = shape
    rn, cn = mat.dimnames(x)
    last = cn.data[-1] if cn is not None and nc else None
    has_p = _flag(_arg(args, "has.Pvalue"), "printCoefmat(has.Pvalue =)",
                  nc >= 4 and bool(last) and last.startswith(("Pr(", "p-v")), call)
    p_arg = _arg(args, "P.values")
    if p_arg is NULL or p_arg is MISSING:
        option = sess.options["show.coef.Pvalues"]
        if option is None:
            sess.warn('option "show.coef.Pvalues" is invalid: assuming TRUE', call)
        show_p = has_p and option is not False
    else:
        show_p = _flag(p_arg, "printCoefmat(P.values =)", False, call)
    if show_p and not has_p:
        raise RError("'P.values' is TRUE, but 'has.Pvalue' is not", call)
    nk = nc - int(has_p)
    if nk <= 0:
        if _arg(args, "cs.ind") is not MISSING or _arg(args, "tst.ind") is not MISSING:
            raise NotSupported("printCoefmat() with custom indices and no coefficient or statistic columns")
        message = "only 0's may be mixed with negative subscripts" if nc else "subscript out of bounds"
        raise _coefficient_index_error(message)

    # (both defaults: help(printCoefmat), usage)
    digits = _number(_arg(args, "digits"), "printCoefmat(digits =)", max(3, sess.options["digits"] - 2))
    # (a fraction counts where numbers are rounded, to the nearest place as in round(), and is cut off where digits are
    # shown: "cm-coef-fraction", "cm-test-fraction"; dig.tst also counts the P values' digits, "cm-p-fraction")
    dig_tst = dig_p = _number(_arg(args, "dig.tst"), "printCoefmat(dig.tst =)", max(1, min(5, digits - 1)))
    if not (1 <= digits < 23 and 1 <= dig_tst < 23):
        # (22.5 digits are shown as 22: "cm-coef-22-and-a-half")
        raise NotSupported("printCoefmat() with digits or dig.tst outside 1...22")
    stars_arg = _arg(args, "signif.stars")
    stars = sess.options["show.signif.stars"] if stars_arg is MISSING else (
        stars_arg.data[0] if isinstance(stars_arg, RVector) and stars_arg.type == "logical"
        and len(stars_arg.data) == 1 else None)
    if stars is None and show_p:
        sess.warn('option "show.signif.stars" is invalid: assuming TRUE', call)
        stars = True
    quote = _flag(_arg(args, "quote"), "printCoefmat(quote =)", False, call)
    right = _flag(_arg(args, "right"), "printCoefmat(right =)", True, call)
    gap = int(_number(_arg(args, "print.gap"), "printCoefmat(print.gap =)", 1))
    if gap < 0:
        raise NotSupported("printCoefmat(print.gap =) with a negative gap")
    na = _text(_arg(args, "na.print"), "printCoefmat(na.print =)", "NA")
    eps = _number(_arg(args, "eps.Pvalue"), "printCoefmat(eps.Pvalue =)", DOUBLE_EPS)
    if _arg(args, "zap.ind") is not MISSING:
        zap = _arg(args, "zap.ind")
        if not isinstance(zap, RVector) or zap.data:
            raise NotSupported("printCoefmat(zap.ind =) with nonempty indices")

    tst = _indices(_arg(args, "tst.ind"), "printCoefmat(tst.ind =)", [nk - 1] if nk else [], nc, call)
    cs = _indices(_arg(args, "cs.ind"), "printCoefmat(cs.ind =)", range(max(0, nk - len(tst))), nc, call)
    if len(cs) + len(tst) > nk:
        raise RError("wrong k / cs.ind", call)
    if any(j >= nk for j in (*cs, *tst)):
        raise NotSupported("printCoefmat() with the p-value column as a coefficient or test statistic")

    scipen, decimal = sess.options["scipen"], sess.options["OutDec"]
    ncell = len(x.data) + nr
    label_chars = sum(len(s) for axis in (rn, cn) if axis is not None for s in axis.data if s is not None)
    number_width = 32 + min(650, max(0, scipen))
    extra = 8 * (ncell + nc) * (number_width + gap + 10 * len(na or "")) + 80 * label_chars
    with mem.reserve(3 * ncell + nr + nc + 1, "character", (3 * ncell, "double"), extra_bytes=extra):
        columns = [x.data[j * nr:(j + 1) * nr] for j in range(nc)]
        formatted = [None] * (nc if show_p else nk)
        if cs:
            # Rounded so that the smallest nonzero magnitude keeps `digits` significant digits: its decade counts, not the
            # largest one's or each column's own ("cm-coef-smallest", "cm-coef-columns"), zeros don't ("cm-coef-zero"). At
            # least 1 place is kept: "cm-coef-one-place" (0 places fail), "cm-coef-two-places" (2 fail)
            finite = [abs(v) for j in cs for v in columns[j] if not _missing(v) and math.isfinite(v)]
            smallest = min((v for v in finite if v), default=1)
            places = max(1, math.floor(digits - 1 - math.floor(math.log10(smallest)) + 0.5))
            _group_columns(columns, cs, places, int(digits), scipen, decimal, nr, formatted)
            if not finite:  # "cm-coef-no-finite": beside NA and NaN an infinite value is shown as nothing
                for j in cs:
                    formatted[j] = [""] * nr
        if tst:
            # rounded first, then `digits` significant digits: "cm-test-round", "cm-test-digits", "cm-test-together"
            _group_columns(columns, tst, math.floor(dig_tst + 0.5), int(digits), scipen, decimal, nr, formatted)
        for j in range(nk):
            if formatted[j] is None:
                formatted[j] = _numeric_strings(columns[j], int(digits), scipen, decimal, kind=x.type)

        codes = None
        if show_p:
            p = columns[-1]
            formatted[-1] = _p_strings(sess, p, dig_p, eps, "", scipen, decimal, outer=("printCoefmat",))
            # Stars only where a P value is below 0.1 ("cm-stars-shown"), not at 0.1 itself ("cm-stars-hidden")
            if stars and any(not _missing(v) and v < 0.1 for v in p):
                codes = _star_codes(p)
        for j, col in enumerate(formatted):
            formatted[j] = [_cell(na if value is None else "NaN" if value != value else s, quote)
                            for value, s in zip(columns[j], col)]
        heads = ["[,%d]" % (j + 1) for j in range(len(formatted))] if cn is None else [
            "NA" if s is None else fmt.escape_string(s, "") for s in cn.data[:len(formatted)]]
        if codes is not None:
            formatted.append([_cell(code, quote) for code in codes])
            heads.append("")
        if rn is not None:
            rn = RVector("character", ["NA" if s is None else fmt.escape_string(s, "") for s in rn.data])
        mat.print_columns(nr, rn, heads, formatted, sess.write_out, sess.options["width"] - 1,
                          left=not right, gap=gap, left_head=cn is None, row_width=len("[%d,]" % (nr + 1)))
        if codes is not None and _flag(_arg(args, "signif.legend"), "printCoefmat(signif.legend =)", True, call):
            _legend(sess, decimal)
    sess.visible = False
    return x


ENTRIES = {"format.pval": format_pval, "printCoefmat": print_coefmat}
