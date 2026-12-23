"""Rill's formatting (design/rill.md §4, §5.3): numbers, vectors and deparse.

The layouts follow what R 4.5.3 prints (rill-tests/print/, rill-tests/core/):
`digits` significant digits (7), fixed notation unless scientific is narrower
by more than `scipen` (0), `width` 80, the `[k]` labels of ?print.default,
named vectors as a names row over a values row, and characters escaped and
padded as R does (lib/_rill/uchar.py, R's own widths and escapes).  A1.6 adds
lists, matrices and the rest.
"""

import math

from .values import MATCH_ATTRS, MISSING, NULL, Formals, Lang, Missing, Placeholder, RClosure, ShownCall, Sym, RVector, cplx_na, cplx_parts


class Options:
    """The print options a printer reads: digits, scipen and width."""
    __slots__ = ("digits", "scipen", "width")

    def __init__(self, digits=7, scipen=0, width=80):
        self.digits = digits
        self.scipen = scipen
        self.width = width


DEFAULT = Options()


# ---------------------------------------------------------------- numbers

def _significant(x, digits):
    """(decimal exponent, significant digits needed) of a finite x at `digits` digits."""
    if x == 0:
        return 0, 1
    mant, e = ("%.*e" % (digits - 1, abs(x))).split("e")
    return int(e), max(1, len(mant.replace(".", "").rstrip("0")))


def half_unit_choices(vals, digits):
    """The ways to round vals at `digits` digits where R 4.5.3's answers don't always follow the exact value: next to
    half a unit of the last digit kept, that digit 22 places or more from the units. The furthest number seen to differ
    is 2^-53.3 of its size away from the half unit; the band is 2^-53. Returns one function in _significant's place
    for each combination of rounding these numbers up or down, none where no number is in the band, and None for more
    than 6 such numbers (rill-tests/print/test_34.R)."""
    near = {}
    for x in vals:
        if not x or x != x or x in (math.inf, -math.inf) or digits > 15 or abs(x) in near:
            continue
        e, _ = _significant(x, digits)
        if -22 < e - digits < 21:
            continue
        # (the next three digits first: 2^-53 of x is at most 0.12 units at 15 digits, 0.0012 at 13)
        after = int(("%.*e" % (digits + 2, abs(x))).split("e")[0].replace(".", "")[-3:])
        if abs(after - 500) > (2 if digits < 14 else 140):
            continue
        import fractions
        v = fractions.Fraction(abs(x))
        k = e if v >= fractions.Fraction(10) ** e else e - 1
        place = k - digits + 1
        q = v / fractions.Fraction(10) ** place
        m = math.floor(q)
        if abs(place) < 22 or abs(q - m - fractions.Fraction(1, 2)) * 2 ** 53 >= q:
            continue
        near[abs(x)] = [(k + 1, 1) if n == 10 ** digits else (k, len(str(n).rstrip("0"))) for n in (m, m + 1)]
        if len(near) > 6:
            return None
    if not near:
        return []
    import itertools
    tables = [dict(zip(near, way)) for way in itertools.product(*near.values())]
    return [lambda x, digits, t=t: t.get(abs(x)) or _significant(x, digits) for t in tables]


def _special(x):
    if x is None:
        return "NA"
    if math.isnan(x):
        return "NaN"
    if math.isinf(x):
        return "Inf" if x > 0 else "-Inf"
    return None


def real_layout(vals, digits=None, scipen=None):
    """R's common layout for doubles: ("f", decimals) or ("e", mantissa decimals)."""
    return _layout(vals, digits, scipen)[0]


def _layout(vals, digits=None, scipen=None, nsmall=0):
    """(the layout, its field width): a sign if any finite value is negative, the mantissa, and an
    exponent of 3 digits if any needs them (R 4.5.3: c(-1, 1e-100) prints "[1]  -1e+00  1e-100")."""
    layout, width_e, width_f = _layout_widths(vals, digits, scipen)
    if layout[0] == "f":
        decimals = max(layout[1], nsmall)
        old_decimal_width = layout[1] + 1 if layout[1] else 0
        new_decimal_width = decimals + 1 if decimals else 0
        return ("f", decimals), width_f + new_decimal_width - old_decimal_width
    return layout, width_e


def _layout_widths(vals, digits=None, scipen=None, kept=_significant):
    """_layout's, and the fixed field's width: the integer part as wide as the widest value rounded to `digits`
    significant digits (R 4.5.3: print(c(0.123456789, 9.99), digits = 2) prints "[1]  0.12  9.99", 9.99 being 10
    at 2 digits)."""
    digits = digits or DEFAULT.digits
    scipen = DEFAULT.scipen if scipen is None else scipen
    left, right, sig, emax, emin, neg, any_fin, discounted = 1, 0, 1, -400, 400, 0, False, False
    # (one pass of running scalars: nothing proportional to the vector is built)
    for x in vals:
        if x is None or x != x or x in (math.inf, -math.inf):
            continue
        any_fin = True
        if x < 0:
            neg = 1
        e, ns = kept(x, digits)
        # (the integer part's width counts each value's own sign: c(1.25, 2147483647, -2) is fixed, R 4.5.3)
        # Fixed formatting rounds at the units place or finer. A carry from
        # rounding to tens or coarser does not widen its integer field, below
        # 1e28: from there R 4.5.3 widens it (9.999999999999997e28 prints
        # " 99999999999999973840964812800", 10^27 - 10^18 at 7 digits doesn't).
        fixed_e = e - 1 if digits < e < 28 and abs(x) < float("1e%d" % e) else e
        discounted = discounted or fixed_e != e
        left = max(left, (1 if x < 0 else 0) + max(1, fixed_e + 1))
        right = max(right, ns - e - 1)
        sig = max(sig, ns)
        emax, emin = max(emax, e), min(emin, e)
    if not any_fin:
        return ("f", 0), 0, 0
    if discounted:
        # (a value whose carry was discounted still widens the field when it carries rounded to units, whatever the
        # field's decimals: R 4.5.3, format(c(99999.5, 20.62), digits = 4) is " 99999.50" "    20.62", a column wider
        # than its text, and 99999.4 in its place isn't; options(digits = 3, scipen = 1); 999999.99 prints 1e+06;
        # 10^27 - 10^18 has no carry at the units and doesn't widen (scipen = 100).  A second pass over the values,
        # nothing proportional built)
        for x in vals:
            if x is None or x != x or x in (math.inf, -math.inf):
                continue
            e, _ = kept(x, digits)
            if digits < e < 28 and abs(x) < float("1e%d" % e):
                left = max(left, (1 if x < 0 else 0) + len("%.0f" % abs(x)))
    width_f = left + (right + 1 if right > 0 else 0)
    ew = 3 if max(abs(emax), abs(emin)) >= 100 else 2
    width_e = neg + (sig + 1 if sig > 1 else sig) + 2 + ew
    if width_f <= width_e + scipen:
        return ("f", right), width_e, width_f
    return ("e", sig - 1), width_e, width_f


def format_real1(x, layout):
    s = _special(x)
    if s is not None:
        return s
    kind, d = layout
    if kind == "f":
        r = "%.*f" % (d, x)
        if r.startswith("-") and float(r) == 0:
            r = r[1:]
        return r
    # (a zero is printed without a sign, negative zero too: R prints 0e+00)
    return "%.*e" % (d, 0.0 if x == 0 else x)


def format_real(vals, digits=None, scipen=None):
    """Each element in the common layout, right-justified to the field's width (in scientific notation an exponent
    of 2 digits beside one of 3 gets a space, as R pads it)."""
    layout, w, wf = _layout_widths(vals, digits, scipen)
    if layout[0] == "e":
        return [format_real1(x, layout).rjust(w) for x in vals]
    return [format_real1(x, layout).rjust(wf) for x in vals]


def format_complex(vals, opts=DEFAULT, nsmall=0, min_width=None):
    """R's complex layout: the real parts in one layout, the imaginary parts (by magnitude) in another."""
    # (an element with a part missing prints as NA, R 4.5.3: complex(real = NA, imaginary = 1))
    vals = [None if cplx_na(z) else z for z in vals]
    re_layout, re_w = _layout([None if z is None else z.real for z in vals], opts.digits, opts.scipen, nsmall)
    im_layout, im_w = _layout([None if z is None else abs(z.imag) for z in vals], opts.digits, opts.scipen, nsmall)
    # (each part padded to the group's widest, R 4.5.3: c(1+1i, 10+10i) prints " 1+ 1i" "10+10i")
    parts = [None if z is None else (format_real1(z.real, re_layout), format_real1(abs(z.imag), im_layout))
             for z in vals]
    # (a scientific layout's field, which keeps a place for a sign: c(-2e-01-4e-01i, 2e+299+4e+299i))
    wr = max([len(p[0]) for p in parts if p is not None] + [re_w])
    wi = max([len(p[1]) for p in parts if p is not None] + [im_w])
    if min_width is not None:
        wr, wi = max(wr, min(min_width, 500)), max(wi, min(min_width, 500))
    missing_width = (min(999, wr + wi + 2) if min_width or any(p is not None for p in parts) else 2)
    out = []
    for z, p in zip(vals, parts):
        if z is None:
            out.append("NA" if min_width is None else "NA".rjust(missing_width))
            continue
        sign = "-" if z.imag < 0 else "+"  # (R: a negative zero prints +0i)
        out.append(p[0].rjust(wr) + sign + p[1].rjust(wi) + "i")
    return out


# ---------------------------------------------------------------- characters

def _escape_cp(cp):
    return ("\\u%04x" % cp) if cp < 0x10000 else ("\\U{%06x}" % cp)


def escape_string(s, quote='"'):
    """s as print() shows it inside quotes: R's escapes, and R's own escaping of the characters it doesn't print
    (lib/_rill/uchar.py)."""
    out = []
    uchar = None
    for c in s:
        o = ord(c)
        if c == "\\":
            out.append("\\\\")
        elif c == quote:
            out.append("\\" + c)
        elif c == "\n":
            out.append("\\n")
        elif c == "\t":
            out.append("\\t")
        elif c == "\r":
            out.append("\\r")
        elif o < 32 or o == 127:
            out.append({"\a": "\\a", "\b": "\\b", "\f": "\\f", "\v": "\\v"}.get(c, "\\%03o" % o))
        elif o < 127:
            out.append(c)
        else:
            if uchar is None:
                from . import uchar
            out.append(_escape_cp(o) if uchar.klass(o) == 3 else c)
    return "".join(out)


def escaped_length(s, quote='"'):
    """len(escape_string(s, quote)), counted without building it (sizing walks run before their reservation is
    admitted, design/rill.md §8.5)."""
    n = 0
    uchar = None
    for c in s:
        o = ord(c)
        if c == "\\" or c == quote or c in "\n\t\r":
            n += 2
        elif o < 32 or o == 127:
            n += 2 if c in "\a\b\f\v" else 4
        elif o < 127:
            n += 1
        else:
            if uchar is None:
                from . import uchar
            n += len(_escape_cp(o)) if uchar.klass(o) == 3 else 1
    return n


def width(s):
    """The columns print() gives s (escaped text counts its own characters)."""
    if s.isascii():
        return len(s)
    from . import uchar
    w = 0
    for c in s:
        o = ord(c)
        w += 1 if o < 127 else min(uchar.klass(o), 2) if uchar.klass(o) != 3 else len(_escape_cp(o))
    return w


# ---------------------------------------------------------------- vectors

def format_elements(x, quote=True, opts=DEFAULT):
    """The element strings of an atomic vector, unpadded."""
    t = x.type
    if t == "double":
        return format_real(x.data, opts.digits, opts.scipen)
    if t == "integer":
        return ["NA" if e is None else str(e) for e in x.data]
    if t == "logical":
        return ["NA" if e is None else ("TRUE" if e else "FALSE") for e in x.data]
    if t == "complex":
        return format_complex(x.data, opts)
    if t == "character":
        if quote:
            return ["NA" if e is None else '"' + escape_string(e) + '"' for e in x.data]
        return ["NA" if e is None else e for e in x.data]
    return None


EMPTY = {"logical": "logical(0)", "integer": "integer(0)", "double": "numeric(0)",
         "complex": "complex(0)", "character": "character(0)"}


def _pad(s, w, left):
    gap = w - width(s)
    return s + " " * gap if left else " " * gap + s


def names_of(v):
    return v.attrs.get("names") if v.attrs else None


def print_value(v, write, opts=DEFAULT, quote=True, right=False):
    """print(v) for an atomic vector or NULL (strings unquoted with quote False, and right-justified with right, R
    4.5.3: print(c("a", "bb"), right = TRUE) is [1]  "a" "bb"); None for what Rill doesn't
    print yet (the caller says so)."""
    if v is NULL:
        write("NULL\n")
        return True
    if isinstance(v, RClosure) and v.enclosing is None:
        write(deparse(v, opts.scipen) + "\n")
        return True
    if isinstance(v, RVector) and v.attrs and "dim" in v.attrs:
        from .mat import dims, print_matrix
        if dims(v) is not None and set(v.attrs) <= {"dim", "dimnames"}:
            return print_matrix(v, write, opts, right=right)
        if set(v.attrs) <= {"dim", "dimnames"}:
            from .arrays import print_array
            return print_array(v, write, opts, quote)
        return None
    if isinstance(v, RVector) and v.attrs and "match.length" in v.attrs and set(v.attrs) <= MATCH_ATTRS:
        # (regexpr()'s result: the positions, then each attribute under its header, R 4.5.3)
        print_value(RVector(v.type, v.data), write, opts)
        for k, a in v.attrs.items():
            write('attr(,"%s")\n' % k)
            print_value(a, write, opts)
        return True
    if not isinstance(v, RVector) or (v.attrs and set(v.attrs) != {"names"}):
        return None
    if not v.data:
        # (R 4.5.3: an empty vector with names prints as "named numeric(0)")
        write(("named " if names_of(v) is not None else "") + EMPTY[v.type] + "\n")
        return True
    strs = format_elements(v, quote, opts)
    names = names_of(v)
    if names is not None:
        missing = None
        if v.type == "complex":
            # (an NaN imaginary part isn't padded to the others' width under a name, as it is without names, R 4.5.3)
            missing = [True if cplx_na(z) else None if z.imag != z.imag else False for z in v.data]
            strs = [s[:s.rindex("+") + 1] + "NaNi" if m is None else s for s, m in zip(strs, missing)]
        _print_named(strs, names.data, write, opts, complex_values=v.type == "complex", missing=missing)
        return True
    n = len(strs)
    w = max(width(s) for s in strs)
    labw = len("[%d]" % n)
    per = max(1, (opts.width - labw) // (w + 1))
    left = v.type == "character" and not right
    for i in range(0, n, per):
        lab = ("[%d]" % (i + 1)).rjust(labw)
        write(lab + "".join(" " + _pad(s, w, left) for s in strs[i:i + per]) + "\n")
    return True


def print_factor(labels, line, ordered, names, write, opts=DEFAULT, right=False):
    """print() of a factor (R 4.5.3, rill-tests/fac/): its labels unquoted, NA as <NA>, laid out as a character
    vector (left-justified, right-justified with right, or under its names), then line, its levels_line; an empty
    factor is factor() (ordered() for an ordered one).  Labels and levels are escaped as print() escapes a string,
    without quotes: a newline is \\n."""
    if not labels:
        write("ordered()\n" if ordered else "factor()\n")
    else:
        strs = ["<NA>" if s is None else escape_string(s, "") for s in labels]
        if names is not None:
            _print_named(strs, names, write, opts)
        else:
            n = len(strs)
            w = max(width(s) for s in strs)
            labw = len("[%d]" % n)
            per = max(1, (opts.width - labw) // (w + 1))
            for i in range(0, n, per):
                lab = ("[%d]" % (i + 1)).rjust(labw)
                write(lab + "".join(" " + _pad(s, w, not right) for s in strs[i:i + per]) + "\n")
    write(line + "\n")


def levels_line(levels, ordered, line_width):
    """The "Levels:" line under a factor (R 4.5.3, rill-tests/apply/test_2.R).  The levels that fit are counted
    from the first, each with its separator, in line_width - 15 columns.  When that isn't all of them, the line gives
    their number, all but one of those that fit (at least one), " ... " and the last level: factor(1:26) at width 60
    is "26 Levels: 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 ... 26".  Where only one fits, or none, the last is left
    out too: "3 Levels: 1 < ...".  A single level is never shortened, and the line is never wrapped."""
    shown = ["<NA>" if l is None else escape_string(l, "") for l in levels]
    sep = " < " if ordered else " "
    fit = used = 0
    for s in shown:
        used += width(s) + len(sep)
        if used > line_width - 15:
            break
        fit += 1
    if fit == len(shown) or len(shown) == 1:
        return "Levels: " + sep.join(shown)
    return "%d Levels: " % len(shown) + sep.join(shown[:max(1, fit - 1)] + ["..."] + (shown[-1:] if fit > 1 else []))


def _print_named(strs, names, write, opts, complex_values=False, gap=1, value_width=0, missing=None):
    """Print each block's names above its values, escaping names without quotes.  Complex values keep their own
    width under wider names, but an NA among them is padded to the column's (missing marks which), R 4.5.3:
    c(a = 0i, longname = NA) prints "0+0i       NA" under "       a longname"; one missing marks None (an NaN
    imaginary part) isn't padded at all."""
    shown = ["<NA>" if nm is None else escape_string(nm, "") for nm in names]
    value_w = max(value_width, max(map(width, strs)))
    w = value_w
    for s in shown:
        w = max(w, width(s))
    per = max(1, opts.width // max(1, w + gap))
    for i in range(0, len(strs), per):
        write("".join(_pad(s, w, False) + " " * gap for s in shown[i:i + per]) + "\n")
        if complex_values:
            na = missing[i:i + per] if missing else [False] * len(strs[i:i + per])
            # (the NA's field is capped at 999 columns, R 4.5.3: under a name of 1000 characters it takes 999)
            write(" ".join(_pad(s, min(w, 999) if m else 0 if m is None else value_w, False) for s, m in zip(strs[i:i + per], na)) + "\n")
        else:
            write("".join(_pad(s, w, False) + " " * gap for s in strs[i:i + per]) + "\n")


# ---------------------------------------------------------------- deparse

BINARY_SPACED = {"+", "-", "*", "<-", "<<-", "=", "==", "!=", "<", ">", "<=", ">=", "&", "&&",
                 "|", "||", "~"}
BINARY_TIGHT = {"^", ":", "$", "@", "::", ":::"}
# (R 4.5.3 deparses these without spaces too, but parenthesizes a complex operand as the spaced ones do: a/b,
# a%%b, a%/%b, 1/(0+2i))
ARITH_TIGHT = {"/", "%%", "%/%"}
UNARY = {"-", "+", "!", "~"}
RESERVED = {"if", "else", "repeat", "while", "function", "for", "next", "break", "TRUE", "FALSE",
            "NULL", "Inf", "NaN", "NA", "NA_integer_", "NA_real_", "NA_character_", "NA_complex_", "in"}


def syntactic(name):
    if not name or name in RESERVED:
        return False
    if name == "...":
        return True
    c = name[0]
    if not (c.isalpha() or c == "."):
        return False
    if c == "." and len(name) > 1 and name[1].isdigit():
        return False
    return all(ch.isalnum() or ch in "._" for ch in name)


def deparse_symbol(name):
    """name as R deparses a symbol: as it is when syntactic, else in backticks with print()'s escapes (a backslash,
    a backtick, \\n, \\t, \\r, \\a and the other controls, R 4.5.3: $`a\\nb`, `a\\nb` + 1)."""
    return name if syntactic(name) else "`" + escape_string(name, "`") + "`"


# (the options of the session running now, which _rill._run sets and restores: scipen reaches every number turned into
# text, as.character, paste, deparse, names and factor levels alike, R 4.5.3; outside a run it is 0)
SESSION_OPTIONS = [None]


def session_scipen():
    o = SESSION_OPTIONS[0]
    return o.get("scipen", 0) if o else 0


def deparse_number(x, integer=False, scipen=None):
    """A double as text at 15 significant digits and the session's scipen, padded to its layout's width as R pads it:
    at options(scipen = 20) 1e23 is " 99999999999999991611392", its width counted from 1e23's 24 digits."""
    if x is None:
        return "NA_integer_" if integer else "NA_real_"
    if integer:
        return "%dL" % x
    s = _special(x)
    if s is not None:
        return s
    # (right-justified to its field: R 4.5.3 deparses 1e23 under scipen 20 as " 99999999999999991611392", the field
    # as wide as 1e+23 written out)
    return format_real([x], 15, session_scipen() if scipen is None else scipen)[0]


def deparse_constant(v, scipen=None):
    if v is NULL:
        return "NULL"
    if len(v.data) != 1 or v.attrs:
        return None
    x = v.data[0]
    if v.type == "logical":
        return "NA" if x is None else ("TRUE" if x else "FALSE")
    if v.type == "integer":
        return deparse_number(x, True)
    if v.type == "double":
        return deparse_number(x, scipen=scipen)
    if v.type == "character":
        return "NA_character_" if x is None else '"' + escape_string(x) + '"'
    if v.type == "complex":
        # (each part at 15 digits, R 4.5.3: 0+2i; parenthesized as an operator's operand, _operand)
        if x is None:
            return "NA_complex_"
        if x.real != x.real or x.imag != x.imag:
            # (a part NA or NaN: R 4.5.3 writes complex(real=NA, imaginary=1), complex(real=1, imaginary=NaN))
            parts = cplx_parts(x)
            if None in parts:
                # (beside an NA part R 4.5.3 writes the other rounded to a whole number, in fixed notation whatever
                # scipen: complex(real=NA, imaginary=2) for 1.5, imaginary=-0 for -0.4, imaginary=0 for 1e-20)
                part = lambda e: "NA" if e is None else _special(e) or ("0" if e == 0 else "%.0f" % e)
            else:
                part = lambda e: deparse_number(e, scipen=scipen)
            return "complex(real=%s, imaginary=%s)" % tuple(part(e) for e in parts)
        im = x.imag
        sign = "-" if im < 0 else "+"
        return deparse_number(x.real, scipen=scipen) + sign + deparse_number(abs(im), scipen=scipen) + "i"
    return None


def _operand(e, tight=False, scipen=None):
    """An operator's operand: a complex constant in parentheses, as R deparses 1 + (0+2i) and -(0+2i); NA_complex_
    only as a unary or tight operator's operand (R 4.5.3: -(NA_complex_), (NA_complex_):1, NA_complex_ - 1)."""
    if isinstance(e, RVector) and e.type == "complex" and len(e.data) == 1 and not e.attrs and (e.data[0] is not None or tight):
        return "(" + deparse_constant(e, scipen) + ")"
    return e


# deparse breaks a line after an operator or a comma once it is longer than this (R 4.5.3: an error's call is the
# first line of its deparse, rill-tests/core/test_2.R)
DEPARSE_CUTOFF = 60
BREAK = object()       # a place deparse may break a line


class RunEnd(RVector):
    """An end of an integer run that a vector's dput writes as from:to (1:2, 100000:100001): deparsed as its
    digits alone. Made only by the code that writes a value into an error's call (sumfactor), never by the
    parser, whose 1L stays 1L."""
    __slots__ = ()


class VectorCall(Lang):
    """A vector shown as the call c(...) that makes it, deparsed as R deparses the vector itself: its line may also
    break after its last element, before its ")" (R 4.5.3: a warning's `value = c("aaaaaaaaaa", "bbbbbbbbbb" :`)."""
    __slots__ = ()


NEWLINE = object()  # (a line break deparse always makes: inside braces)
INDENT, DEDENT = object(), object()  # (a brace block's lines one level deeper)


def warning_call(e):
    """Reject internal fallback tokens, never user strings (which deparse with quotes)."""
    from .eval import is_plain
    if is_plain(e) or e is not None and any(p in ("<object>", "<vector>") for p in _pieces(e)):
        return None
    return e


def _pieces(e, scipen=None):
    """e's deparse as text pieces and BREAK marks, from an explicit stack (a call's tree can be thousands deep)."""
    out = []
    stack = [e]
    closure = isinstance(e, RClosure)
    level = 0
    while stack:
        x = stack.pop()
        if isinstance(x, str) or x is BREAK or x is NEWLINE or x is INDENT or x is DEDENT:
            out.append(x)
            if x is INDENT or x is DEDENT:
                level += 1 if x is INDENT else -1
            continue
        parts = _expand(x, scipen, closure and level > 0)
        if isinstance(parts, str):
            out.append(parts)
        else:
            stack.extend(reversed(parts))
    return out


def _expand(e, scipen=None, closure_block=False):
    """One node: its text, or its parts (text, BREAK and child nodes) in order."""
    if isinstance(e, ShownCall) and e.shown is not None:
        # (a call named as its caller made it: R's own code's FUN(X[[i]], ...), or an alias's d("g", 1))
        return [e.shown]
    from .eval import _Literal
    if isinstance(e, _Literal) and (isinstance(e.value, RVector) or e.value is NULL):
        # (a value a builtin passed, deparsed as itself: R 4.5.3, do.call("g", list(1:3)) is "Error in g(1:3)")
        e = e.value
    if isinstance(e, Sym):
        return deparse_symbol(e.name)
    if isinstance(e, Placeholder):
        return '"_"'
    if isinstance(e, Missing):
        return ""
    if isinstance(e, RClosure):
        formals, body = (value for _, value in e.definition.args)
        parts = ["function ("]
        for i, (name, default) in enumerate(formals.items):
            if i:
                parts += [", ", BREAK]
            parts.append(deparse_symbol(name))
            if default is not MISSING:
                parts += [" = ", default]
        return parts + [") ", NEWLINE, body]
    if isinstance(e, RVector) or e is NULL:
        c = deparse_constant(e, scipen)
        return c if c is not None else "<vector>"
    if isinstance(e, Formals):
        # (the pairlist of formals a user's `function` gets, as R 4.5.3 deparses it: pairlist(x = 1) when each has a
        # default, else as.pairlist(alist(x = , y = 2)); none is NULL)
        if not e.items:
            return "NULL"
        complete = all(d is not MISSING for _, d in e.items)
        parts = ["pairlist(" if complete else "as.pairlist(alist("]
        for i, (nm, d) in enumerate(e.items):
            if i:
                parts += [", ", BREAK]
            parts += [deparse_symbol(nm), " = "] + ([] if d is MISSING else [d])
        return parts + [")" if complete else "))"]
    if not isinstance(e, Lang):
        return "<object>"
    fn, args = e.fn, e.args
    if isinstance(fn, Sym):
        f = fn.name
        n = len(args)
        if n == 2 and all(a[0] is None for a in args):
            a, b = args[0][1], args[1][1]
            if f in ARITH_TIGHT:
                return [_operand(a, scipen=scipen), f, _operand(b, scipen=scipen)]
            if f in BINARY_SPACED or (f.startswith("%") and f.endswith("%") and len(f) > 1):
                return [_operand(a, scipen=scipen), " %s " % f, BREAK, _operand(b, scipen=scipen)]
            if f == ":" and isinstance(a, RunEnd) and isinstance(b, RunEnd):
                # (a vector's integer run as dput writes it in an error's call, its ends without L: R 4.5.3,
                # 100000:100001. Only RunEnd, which the parser never makes: 1L:3L written by a user keeps its L,
                # names(data.frame(1L:3L)) is "X1L.3L"; #16668)
                return ["%d" % a.data[0], f, "%d" % b.data[0]]
            if f in BINARY_TIGHT:
                return [_operand(a, True, scipen), f, _operand(b, True, scipen)]
        if n == 1 and args[0][0] is None and f in UNARY:
            return [f, _operand(args[0][1], True, scipen)]
        if f == "(" and n == 1:
            return ["(", args[0][1], ")"]
        if f in ("[", "[[") and n >= 1:
            if isinstance(args[0][1], RVector) and args[0][1].type == "complex" and args[0][1].data[:1] != [None]:
                # (a complex constant is bracketed before a subscript, R 4.5.3: (0+1i)[[2]])
                return ["(", args[0][1], ")", f] + _arg_parts(args[1:]) + ["]" if f == "[" else "]]"]
            return [args[0][1], f] + _arg_parts(args[1:]) + ["]" if f == "[" else "]]"]
        if f == "{":
            # (a brace block on its own lines, R 4.5.3: the error header of if (c) { ... } is "if (c) {")
            parts = ["{", INDENT]
            for _, v in args:
                parts += [NEWLINE, v]
            return parts + [DEDENT, NEWLINE, "}"]
        if f == "if":
            condition = args[0][1] if n else NULL
            body = args[1][1] if n > 1 else NULL
            parts = ["if (", condition, ") ", body]
            if closure_block:
                if not (isinstance(body, Lang) and isinstance(body.fn, Sym) and body.fn.name == "{"):
                    parts[-1:] = [INDENT, NEWLINE, body, DEDENT]
                return parts + ([NEWLINE, "else ", args[2][1]] if n > 2 else [])
            return parts + ([" else ", args[2][1]] if n > 2 else [])
        if f in ("for", "while", "repeat"):
            values = [arg for _, arg in args[:3]]
            values += [NULL] * (3 - len(values))
            if f == "for":
                return ["for (", values[0], " in ", values[1], ") ", values[2]]
            if f == "while":
                return ["while (", values[0], ") ", values[1]]
            return ["repeat ", values[0]]
        if f in ("break", "next"):
            return f
        if f == "function" and n >= 2 and isinstance(args[0][1], Formals):
            parts = ["function("]
            for i, (nm, d) in enumerate(args[0][1].items):
                if i:
                    parts += [", ", BREAK]
                parts += [nm] if d is MISSING else [nm, " = ", d]
            return parts + [") ", args[1][1]]
        head = deparse_symbol(f)
    elif isinstance(fn, RClosure):
        # (a function value called, R 4.5.3: do.call(function() stop("x"), list()) is "Error in (function () ")
        return ["(", fn, ")", "("] + _arg_parts(args) + [")"]
    else:
        head = fn
    return [head, "("] + _arg_parts(args) + ([BREAK] if isinstance(e, VectorCall) else []) + [")"]


def _arg_parts(args):
    parts = []
    for i, (name, v) in enumerate(args):
        if i:
            parts += [", ", BREAK]
        if name is not None:
            parts += [deparse_symbol(name), " = "]
        parts.append(v)
    return parts


def deparse_lines(e, cutoff=DEPARSE_CUTOFF, first_only=False, scipen=None):
    """e's deparse as lines, broken as R breaks them (continuation lines indented by four spaces)."""
    lines, cur = [], []
    width = 0
    level = 0
    for p in _pieces(e, scipen):
        if p is INDENT or p is DEDENT:
            level += 1 if p is INDENT else -1
            continue
        if p is NEWLINE:
            lines.append("".join(cur))
            if first_only:
                return lines
            cur, width = ["    " * level], 4 * level
            continue
        if p is BREAK:
            if width > cutoff:
                lines.append("".join(cur))
                if first_only:
                    return lines
                cur, width = ["    "], 4
            continue
        cur.append(p)
        # (R counts bytes: rep("é", 20) breaks after ten, rep("ab", 20) after eleven, R 4.5.3)
        width += len(p) if p.isascii() else len(p.encode("utf-8", "surrogatepass"))
    lines.append("".join(cur))
    return lines


def deparse(e, scipen=None):
    """R source for a language object, its lines joined (numbers under options(scipen), as R 4.5.3 deparses them)."""
    return "\n".join(deparse_lines(e, scipen=scipen))


def deparse_call_line(e, scipen=None):
    """The first line of a call's deparse: what R prints in "Error in <call> :" and "In <call> :"."""
    return deparse_lines(e, first_only=True, scipen=scipen)[0]
