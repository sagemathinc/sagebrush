"""R 4.5.3 p-value and coefficient-table formatting, checked by black-box corpora."""

import math

from . import fmt, mat, mem
from .access import _arg
from .eval import NotSupported, RError
from .values import MISSING, NULL, Lang, RVector, has_class, plain_days, sym

DOUBLE_EPS = 2.0 ** -52
NUMERIC = ("integer", "double")
CUTPOINTS = (0.001, 0.01, 0.05, 0.1, 1.0)
STARS = ("***", "**", "*", ".", " ")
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
    """One layout and one right-justified field shared by a group of numbers."""
    if kind == "logical":
        strings = ["NA" if x is None else ("TRUE" if x else "FALSE") for x in values]
    elif kind == "integer":
        strings = ["NA" if x is None else str(x) for x in values]
    else:
        layout, sci_width = fmt._layout(values, digits, scipen)
        if layout[0] == "f":
            layout = ("f", max(layout[1], nsmall))
        else:
            width = max(width, sci_width)
        strings = [fmt.format_real1(x, layout).replace(".", decimal) for x in values]
    width = max(width, max((fmt.width(s) for s in strings), default=0))
    return [fmt._pad(s, width, False) for s in strings]


def _format_error(digits, outer):
    # The Rscript error names format.default's formatting call.
    args = [(None, sym(v)) for v in ("x", "trim", "digits", "nsmall", "width", "na.encode", "scientific", "decimal.mark")]
    args.insert(5, (None, RVector("integer", [3])))
    internal = Lang(sym(".Internal"), [(None, Lang(sym("format"), args))])
    call = Lang(sym("prettyNum"), [(None, internal)])
    error = RError("invalid value %d for 'digits' argument" % digits, call)
    error.frames = (*outer, "format", "format.default", "prettyNum")
    return error


def _p_strings(values, digits, eps, na, scipen, decimal, nsmall=0, width=0, kind="double", outer=("format.pval",)):
    # R groups ordinary and small probabilities separately, including when scipen
    # makes both groups fixed. Exact powers can make the ordinary group scientific.
    split = 0.001 if digits == 1 else 0.0001
    groups = ([], [])
    tiny = []
    strings = [na] * len(values)
    for i, value in enumerate(values):
        if _missing(value):
            continue
        if value < eps:
            tiny.append(i)
        else:
            groups[value < split].append(i)

    widest = 0
    for indices in groups:
        if not indices:
            continue
        if not 1 <= digits <= 22:
            raise _format_error(digits, outer)
        group = _numeric_strings([values[i] for i in indices], digits, scipen, decimal, nsmall, width, kind)
        widest = max(widest, fmt.width(group[0]))
        for i, s in zip(indices, group):
            strings[i] = s

    if tiny:
        eps_digits = max(1, digits - 2)
        if widest and widest < digits + 4:
            eps_digits = max(1, widest - 7)
        if eps_digits > 22:
            raise _format_error(eps_digits, outer)
        space = widest >= 7 if widest else eps_digits > 1
        tolerance = _numeric_strings([eps], eps_digits, scipen, decimal, nsmall, width)[0]
        label = ("< " if space else "<") + tolerance
        for i in tiny:
            strings[i] = label
    return strings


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
    if plain_days(pv) is not pv and has_class(pv, "Date") and all(e is None or abs(e) < 1e6 and e == e // 1 for e in pv.data):
        # (R 4.5.3 cuts a part of a day off, and a day far beyond any calendar is NA: refused)
        pv = plain_days(pv)
    if not isinstance(pv, RVector) or pv.type not in ("logical",) + NUMERIC or (
            pv.attrs and not set(pv.attrs) <= {"names", "dim", "dimnames"}):
        raise NotSupported("format.pval() of this kind of value")
    digits = int(_number(_arg(args, "digits"), "format.pval(digits =)", max(1, sess.options["digits"] - 2)))
    eps = _number(_arg(args, "eps"), "format.pval(eps =)", DOUBLE_EPS)
    na = _text(_arg(args, "na.form"), "format.pval(na.form =)", "NA")
    scipen = sess.options["scipen"]
    scientific = _arg(args, "scientific")
    if isinstance(scientific, RVector) and scientific.type == "logical":
        scipen = -1000 if _flag(scientific, "format.pval(scientific =)", False, call) else 1000
    elif scientific is not MISSING:
        scipen = int(_number(scientific, "format.pval(scientific =)", scipen))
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
        return RVector("character", _p_strings(pv.data, digits, eps, na, scipen, decimal, nsmall, width, pv.type))


def _round_decimal(x, scale, extra_scale):
    """Round to the closer representable decimal neighbor, breaking exact ties to even."""
    if _missing(x) or not math.isfinite(x) or x == 0:
        return x
    value = abs(x)
    scaled = (value * scale) * extra_scale
    if scaled >= 2.0 ** 53:
        return x
    lo = math.floor(scaled)
    below, above = (lo / extra_scale) / scale, ((lo + 1) / extra_scale) / scale
    down, up = value - below, above - value
    if up < down or (up == down and lo % 2):
        return math.copysign(above, x)
    return math.copysign(below, x)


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
    # Split the scale for subnormal coefficients, where 10**places can exceed a double.
    scale = float("1e%d" % min(places, 308))
    extra_scale = float("1e%d" % max(0, places - 308))
    values = [_round_decimal(x, scale, extra_scale) for j in indices for x in columns[j]]
    strings = _numeric_strings(values, digits, scipen, decimal)
    for i, j in enumerate(indices):
        formatted[j] = strings[i * nr:(i + 1) * nr]


def _star_codes(p):
    """The right-closed symnum bands used for coefficient tables."""
    codes = []
    for value in p:
        if _missing(value):
            codes.append("")
        elif not 0 <= value <= 1:
            sc = Lang(sym("symnum"), [(None, sym("pv")), ("corr", RVector("logical", [False])),
                                    ("na", RVector("logical", [False])),
                                    ("cutpoints", Lang(sym("c"), [(None, RVector("double", [v]))
                                                                  for v in (0, *CUTPOINTS)]))])
            error = RError("'x' must be between 0 and 1", sc)
            error.frames = ("printCoefmat", "symnum")
            raise error
        else:
            codes.append(next(code for limit, code in zip(CUTPOINTS, STARS) if value <= limit))
    size = max((len(code.rstrip()) for code in codes), default=0)
    return [code.ljust(size) for code in codes] if size else None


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
    call = Lang(sym("["), [(None, sym("xm")), (None, MISSING), (None, sym("cs.ind")),
                           ("drop", RVector("logical", [False]))])
    error = RError(message, call)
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

    digits = int(_number(_arg(args, "digits"), "printCoefmat(digits =)", max(3, sess.options["digits"] - 2)))
    # (a fractional dig.tst is refused: R 4.5.3 rounds it for the statistic but passes it on to format.pval, whose
    # handling of a non-whole digits count isn't fitted yet)
    dig_raw = _number(_arg(args, "dig.tst"), "printCoefmat(dig.tst =)", max(1, min(5, digits - 1)))
    if dig_raw != int(dig_raw):
        raise NotSupported("printCoefmat(dig.tst =) that isn't a whole number")
    dig_tst = dig_p = int(dig_raw)
    if not 1 <= digits <= 22 or not 1 <= dig_tst <= 22:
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
            # The smallest nonzero coefficient determines the shared rounding precision.
            smallest = min((abs(v) for j in cs for v in columns[j]
                            if not _missing(v) and math.isfinite(v) and v != 0), default=1)
            places = max(1, digits - 1 - math.floor(math.log10(smallest)))
            _group_columns(columns, cs, places, digits, scipen, decimal, nr, formatted)
        if tst:
            _group_columns(columns, tst, dig_tst, digits, scipen, decimal, nr, formatted)
        for j in range(nk):
            if formatted[j] is None:
                formatted[j] = _numeric_strings(columns[j], digits, scipen, decimal, kind=x.type)

        codes = None
        if show_p:
            p = columns[-1]
            formatted[-1] = _p_strings(p, dig_p, eps, "", scipen, decimal, outer=("printCoefmat", "format.pval"))
            # (stars only when some p-value is below 0.1, so p-values above 1 then print without a legend)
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
