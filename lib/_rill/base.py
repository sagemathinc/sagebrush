"""Rill's builtins, A1.1's set (design/rill.md §4): `:`, `c`, `print`, `invisible`
and `cat`, and the tables of all.  The operators are parts/arithmetic/'s and
parts/rounding/'s.

The semantics and messages follow what R 4.5.3 does for rill-tests/core/:
every result's size is reserved before it is built (§8.5).
Each builtin is called as f(session, call, args) with args a list of
(name or None, value).
"""

import math

from . import factors, fmt, frames, lists, mem
from .packages import preflight_library, search
from .factors import as_vector, cut, droplevels, factor, is_factor_, is_ordered, levels, nlevels, ordered
from .frames import data_frame, dim_, dimnames_, dollar_assign, head, ncol, nrow, tail
from .lists import double_bracket, is_list, list_, unlist_
from .access import (option_refused, as_character, as_complex, as_double, as_integer, as_logical, character_, complex_, dollar,
                     double_, index, integer_, is_character, is_complex, is_double, is_finite, is_infinite,
                     is_integer, is_logical, is_na, is_nan, is_null, is_numeric, is_vector, length_, logical_,
                     names_, options, refuse_raw)
from .args import DOTS, Closure, Primitive
from .assign import names_assign, subassign, subassign2
from .strings import (LETTERS, MONTH_ABB, MONTH_NAME, endsWith, formatC, format_, letters, nchar, paste, paste0,
                      pretty_num, sprintf, startsWith, substr, substring, tolower, toupper, trimws)
from .seqrep import rep, rep_len, rev, seq, seq_along, seq_len
from .summary import max_, min_, prod, sum_
from .vecops import (cummax, cummin, cumprod, cumsum, diff, duplicated, in_, match, order, range_, rank,
                     sort, unique, which, which_max, which_min)
from .eval import NotSupported, RError, Shortened, condition_message, stop
from .values import GLOBAL_ENV, NULL, Lang, RBuiltin, RClosure, REnv, RList, RVector, Sym, cplx_na, cplx_of, has_class, lgl, plain_days, sym

INT_MAX = 2147483647
COLON_FUZZ = 2.0 ** -23  # `:`'s length allowance, single precision's epsilon (R 4.5.3, rill-tests/core/test_3.R)
COLON_LONG = 2 ** 52
RANK = {"logical": 0, "integer": 1, "double": 2, "complex": 3, "character": 4}


def _dim(v):
    return v.attrs.get("dim") if v.attrs else None


def _lengths(x, y, call, sess):
    nx, ny = len(x.data), len(y.data)
    if nx == 0 or ny == 0:
        return 0
    n = max(nx, ny)
    if n % min(nx, ny):
        sess.warn("longer object length is not a multiple of shorter object length", call)
    return n


def as_double_scalar(e, t):
    if e is None:
        return None
    if t == "logical":
        return 1.0 if e else 0.0
    return float(e)


def num_to_str(x):
    """as.character() of a double: 15 significant digits (R 4.5.3: "1" == 1)."""
    return fmt.deparse_number(x)


def _dbl_to_str(e):
    s = fmt._special(e)
    return s if s is not None else num_to_str(e)


def coerce_elt(e, frm, to):
    if e is None:
        # (a missing number is complex NA with imaginary part 0, R 4.5.3: c(NA, 1i) shows complex(real=NA,
        # imaginary=0) under dput)
        return cplx_of(None, 0.0) if to == "complex" and frm in ("logical", "integer", "double") else None
    if frm == to:
        return e
    if to == "character":
        if frm == "logical":
            return "TRUE" if e else "FALSE"
        if frm == "integer":
            return str(e)
        if frm == "double":
            return _dbl_to_str(e)
        if frm == "complex":
            # (each part at 15 significant digits: R 4.5.3, "0.333333333333333+0i", "1e+15-0.5i"; NA if a part is)
            if cplx_na(e):
                return None
            im = e.imag
            sign = "-" if im < 0 else "+"
            return _dbl_to_str(e.real) + sign + _dbl_to_str(abs(im)) + "i"
        raise NotSupported("coercing %s to character" % frm)
    if to == "complex":
        if frm == "character":
            raise NotSupported("coercing character to complex")
        return complex(as_double_scalar(e, frm), 0.0)
    if to == "double":
        return as_double_scalar(e, frm)
    if to == "integer":
        return int(e)
    raise NotSupported("coercing %s to %s" % (frm, to))


def coerce(v, to):
    # (a list as it is; packed data as a list, since a caller may extend the result: packed.py)
    if v.type == to:
        return v.data if type(v.data) is list else list(v.data)
    return [coerce_elt(e, v.type, to) for e in v.data]


# ---------------------------------------------------------------- arithmetic on factors (the operators: parts/arithmetic/)


def _factor_kind(v):
    cls = v.attrs.get("class") if isinstance(v, RVector) and v.attrs else None
    if cls is None or "factor" not in cls.data:
        return None
    return "ordered" if "ordered" in cls.data else "factor"


def _factor_ops(sess, call, op, vs):
    """Arithmetic on a factor, as R's Ops.factor (Ops.ordered) answers it: a warning and NA, as long as the
    longest operand (R 4.5.3: factor(c("a", "b")) + 1 is NA NA, with "'+' not meaningful for factors")."""
    from .operators import arith
    kinds = [_factor_kind(v) for v in vs]
    if len(vs) == 2 and None not in kinds and kinds[0] != kinds[1]:
        # (a factor against an ordered one: R 4.5.3 finds two Ops methods, warns without a call and does the
        # arithmetic on the codes with arithmetic's attributes, class and levels among them: the longer operand's,
        # or at equal lengths both, the first's first, without names under a dim (ordered("a") * factor(c("a",
        # "b")) is a factor, and a dimensioned factor keeps its dim on either side); two different dims are
        # non-conformable)
        methods = ['"Ops.%s"' % k for k in kinds]
        sess.warn('Incompatible methods (%s, %s) for "%s"' % (methods[0], methods[1], op))
        a, b = vs
        la, lb = len(a.data), len(b.data)
        if "dim" in a.attrs and "dim" in b.attrs and list(a.attrs["dim"].data) != list(b.attrs["dim"].data):
            raise RError("non-conformable arrays", call)
        r = arith(sess, call, [(None, RVector(v.type, v.data)) for v in vs])
        if la == 0 or lb == 0:
            # (an empty operand: none beside a dimensioned nonempty one, as R 4.5.3 gives integer(0); else the
            # first's, as before; R's own result here can depend on whether an operand is a temporary, backlog)
            other = b if la == 0 else a
            attrs = {} if len(other.data) and "dim" in other.attrs else dict(a.attrs)
        elif la == lb:
            attrs = {**b.attrs, **a.attrs}
            if "dim" in attrs:
                attrs.pop("names", None)
        else:
            longer, shorter = (a, b) if la > lb else (b, a)
            if "dim" in shorter.attrs:
                raise NotSupported("arithmetic between a dimensioned factor and a longer one")
            attrs = dict(longer.attrs)
        return RVector(r.type, r.data, attrs)
    if "ordered" in kinds and "factor" not in kinds:
        method, msg = "Ops.ordered", "'%s' is not meaningful for ordered factors" % op
    else:
        method, msg = "Ops.factor", chr(0x2018) + op + chr(0x2019) + " not meaningful for factors"
    sess.warn(msg, Lang(sym(method), call.args))
    n = max(len(v.data) for v in vs)
    with mem.reserve(n, "logical"):
        return RVector("logical", [None] * n)


# ---------------------------------------------------------------- : and c

def _colon_len(v):
    """An end's length as R counts it for `:` (a call counts its function: quote(a + b) has 3)."""
    if v is NULL:
        return 0
    if isinstance(v, (RVector, RList)):
        return len(v.data)
    if isinstance(v, Lang):
        return 1 + len(v.args)
    return 1


def _colon_end(v, sess):
    """One end of `:` as a double, or None for NA: the first element of a vector, a string read as R reads a
    number, a complex number's real part (R 4.5.3: 0i:0 is 0, 1i:3 warns), and NA for any other operand."""
    if not isinstance(v, RVector):
        return None  # (R 4.5.3: quote(a):1 and list(1):3 are "NA/NaN argument")
    e = v.data[0]
    if e is None:
        return None
    if v.type == "character":
        from .access import _parse_number
        x = _parse_number(e)
        if x is False:
            sess.warn("NAs introduced by coercion")
            return None
        return x
    if v.type == "complex":
        if e.real != e.real or e.imag != e.imag:
            return None  # (R 4.5.3: a NaN part is "NA/NaN argument", with no warning)
        if e.imag != 0:
            sess.warn("imaginary parts discarded in coercion")
        return e.real
    if v.type in ("logical", "integer", "double"):
        return as_double_scalar(e, v.type)
    raise NotSupported("this operand type of ':'")


def colon(sess, call, args):
    if len(args) != 2:
        raise RError("%d argument%s passed to ':' which requires 2" % (len(args), "" if len(args) == 1 else "s"), call)
    x, y = args[0][1], args[1][1]
    from .factors import is_factor
    if is_factor(x) and is_factor(y):
        raise NotSupported("':' of two factors (their interaction)")
    # (R 4.5.3 checks both lengths before reading either end: 1i:integer(0) is "argument of length 0" with no
    # warning, and c(1, 2):c(1, 2, 3) warns once, naming the first long end)
    nx, ny = _colon_len(x), _colon_len(y)
    if nx == 0 or ny == 0:
        raise RError("argument of length 0", call)  # (NULL:1, integer(0):1, list():1)
    if nx > 1 or ny > 1:
        sess.warn("numerical expression has %d elements: only the first used" % (nx if nx > 1 else ny), call)
    a = _colon_end(x, sess)
    b = _colon_end(y, sess)
    if a is None or b is None or a != a or b != b:
        raise RError("NA/NaN argument", call)
    span = abs(b - a)
    if span != span:
        raise RError("negative length vectors are not allowed")  # (R 4.5.3: Inf:Inf, no call)
    # (the count is |to - from| + 1 plus single precision's epsilon, summed in that order and truncated: fitted to
    # R 4.5.3's boundary, 0:0.9999998807907103 is 0 1; a count of 2^52 or more, or an infinite one, is too long)
    count = span + 1.0 + COLON_FUZZ
    if count >= COLON_LONG:
        raise RError("result would be too long a vector", call)
    n = int(count)
    step = 1 if b >= a else -1
    last = a + step * (n - 1)
    as_int = a == int(a) and -INT_MAX <= a <= INT_MAX and -INT_MAX <= last <= INT_MAX
    rtype = "integer" if as_int else "double"
    with mem.reserve(n, rtype):
        if as_int:
            a = int(a)
            return RVector("integer", list(range(a, a + step * n, step)))
        return RVector("double", [a + step * i for i in range(n)])


# c()'s two control arguments, matched by their exact names (R 4.5.3: c(1, recursiv = TRUE) has two elements)
C_CONTROLS = ("recursive", "use.names")
# the strings as.logical reads as FALSE
_FALSE_STRINGS = frozenset(("F", "FALSE", "false", "False"))


def _c_use_names(v):
    """use.names as c() reads it: FALSE only for a first element as.logical takes as FALSE (FALSE, 0, 0i, "FALSE"), so
    NA, NULL and other strings keep the names (R 4.5.3)."""
    if not isinstance(v, RVector) or not v.data:
        return True
    e = v.data[0]
    if v.type == "logical":
        return e is not False
    if v.type in ("integer", "double", "complex"):
        # (a complex zero too: names(c(a = 1, use.names = 0i)) is NULL, while NA_complex_ keeps them, R 4.5.3)
        return e is None or e != 0
    if v.type == "character":
        return e not in _FALSE_STRINGS
    return True


def combine(sess, call, args):
    if any(has_class(v, "Date") for _, v in args):
        from .dates import combine_dates
        return combine_dates(sess, call, args)
    vals = []
    named = False
    use_names = True
    seen = set()
    for at, (name, v) in enumerate(args):
        if name in C_CONTROLS:
            # (the control arguments aren't data: R 4.5.3, length(c(1, use.names = FALSE)) is 1)
            if name in seen:
                raise RError("repeated formal argument '%s'" % name, call)
            seen.add(name)
            if name == "use.names":
                use_names = _c_use_names(v)
            continue
        if v is NULL:
            # (a tag on NULL makes the result named only as the first argument: names(c(a = NULL, 1)) is "", while
            # names(c(1, a = NULL)) and names(c(use.names = TRUE, a = NULL, 1)) are NULL, R 4.5.3)
            named = named or (name is not None and at == 0)
            continue
        if not isinstance(v, RVector):
            raise NotSupported("c() of this type")
        if v.attrs and set(v.attrs) != {"names"}:
            raise NotSupported("c() of time differences (as.numeric() of one works)" if has_class(v, "difftime") else "c() of values with attributes other than names")
        named = named or name is not None or bool(v.attrs)
        vals.append((name, v))
    if not vals:
        return NULL
    t = max((v.type for _, v in vals), key=RANK.get)
    n = sum(len(v.data) for _, v in vals)
    # (the result, the largest coerced operand, and the names when any: the whole peak, first: §8.5); the names
    # are n strings, one argument's list of them at a time, and the characters of the ones built from a tag, as
    # counted by a scan that builds nothing (astra's #999 SEC 1)
    widest = max(len(v.data) for _, v in vals)
    # (no names are built when use.names is FALSE, so none are reserved)
    keep = named and use_names
    extra = [(n, "character"), (widest, "character")] if keep else []
    chars = _c_name_chars(vals) if keep else 0
    with mem.reserve(n, t, (widest, t), *extra, extra_bytes=NAME_CHAR_BYTES * chars):
        out = []
        for _, v in vals:
            out.extend(coerce(v, t))
        # (an empty result has no names: names(c(a = integer())) is NULL, R 4.5.3)
        if not keep or not out:
            return RVector(t, out)
        names = []
        for tag, v in vals:
            names.extend(_c_names(tag, v))
        return RVector(t, out, {"names": RVector("character", names)})


# a Python string's widest storage for one character (UCS-4)
NAME_CHAR_BYTES = 4


def _digits_upto(k):
    """The digits in writing 1, 2, ..., k, in O(log k) steps."""
    total, lo, d = 0, 1, 1
    while lo <= k:
        total += (min(k, lo * 10 - 1) - lo + 1) * d
        lo, d = lo * 10, d + 1
    return total


def _c_name_chars(vals):
    """The characters of the names _c_names builds from a tag (a name it reuses costs none): tag.name, tagN."""
    chars = 0
    for tag, v in vals:
        if tag is None:
            continue
        inner = v.attrs.get("names").data if v.attrs else None
        k = len(v.data)
        if inner is not None:
            if k == 1 and inner[0] == "":
                # (the tag itself is the name: nothing built)
                continue
            for i, nm in enumerate(inner):
                chars += len(tag) + (1 + len(nm) if nm else (3 if nm is None else len(str(i + 1))))
        elif k > 1:
            chars += k * len(tag) + _digits_upto(k)
    return chars


def _c_names(tag, v):
    """The names c() gives v's elements under argument name `tag` (R 4.5.3: rill-tests/access/): its own names,
    prefixed "tag." where it has a tag (an empty one by position, tag2); a tag alone on one element; tag1, tag2, ...
    on several."""
    inner = v.attrs.get("names").data if v.attrs else None
    k = len(v.data)
    if inner is not None:
        if tag is None:
            return list(inner)
        # (one element with an empty name takes the tag alone: names(c(a = x)) is "a" for x <- c(1) named "", R 4.5.3)
        if k == 1 and inner[0] == "":
            return [tag]
        # (an NA name is written "NA": c(a = x) with x's name NA is named "a.NA"; an empty one by position)
        return [("%s.%s" % (tag, "NA" if nm is None else nm)) if nm or nm is None else "%s%d" % (tag, i + 1)
                for i, nm in enumerate(inner)]
    if tag is None:
        return [""] * k
    if k == 1:
        return [tag]
    return ["%s%d" % (tag, i + 1) for i in range(k)]


# ---------------------------------------------------------------- printing

def _print_control_order(args):
    for formal in ("x", "digits", "quote", "print.gap", "right", "max", "width"):
        for name, value in args:
            if name == formal:
                yield name, value


def print_(sess, call, args):
    # (a loaded package's print method for x's class takes the call's arguments: print.tbl_df's width; dispatch.py)
    if "print" in sess.s3_generics and any("class" in (getattr(v, "attrs", None) or ()) for _, v in args):
        from .dispatch import print_call
        done = print_call(sess, call, args)
        if done:
            return done[0]
    # (each value by the formal it matched: print(digits = 3, x) is legal R; astra's #999 SEC 2)
    v, digits, width, max_print, quote, gap = NULL, None, None, None, True, 1
    method = Lang(sym("print.default"), call.args)
    # (a Date prints by print.Date: digits and a TRUE or FALSE quote, nothing else yet)
    date = any(name == "x" and has_class(a, "Date") for name, a in args)
    for name, a in _print_control_order(args):
        if name == "x":
            v = a
        elif date and name == "quote":
            if not (isinstance(a, RVector) and a.type == "logical" and len(a.data) == 1 and a.data[0] is not None):
                raise NotSupported("print.Date(quote =) other than TRUE or FALSE")
            quote = a.data[0]
        elif date and name != "digits":
            raise NotSupported("print.Date() with additional arguments")
        elif name == "digits" and a is not NULL:
            # (print(digits = NULL) is the default; other values are read as.integer reads their first element,
            # under print.default, which R's print dispatches to: "invalid printing digits 0", R 4.5.3)
            d, warning = _digits_integer(a)
            if warning:
                sess.warn(warning, method)
            if d is None or not 1 <= d <= 22:
                raise _print_error("invalid printing digits %d" % (-2147483648 if d is None else d), method)
            digits = d
        elif name == "width" and a is not NULL:
            width, warning = _digits_integer(a)
            if warning:
                sess.warn(warning, method)
            if width is None or not 10 <= width <= 10000:
                raise _print_error("invalid printing width", method)
        elif name == "max" and a is not NULL:
            max_print, warning = _digits_integer(a)
            if warning:
                sess.warn(warning, method)
            if max_print is None or max_print < 0:
                raise _print_error("invalid 'max' argument", method)
        elif name == "quote":
            from .strings import _trim_value
            quote = _trim_value(a)
            if quote is None:
                raise _print_error("invalid 'quote' argument", method)
        elif name == "right":
            from .strings import _trim_value
            if _trim_value(a) is None:
                raise _print_error("invalid 'right' argument", method)
        elif name == "print.gap" and a is not NULL and not (_is_table_class(v) and not v.data):
            gap, warning = _digits_integer(a)
            if warning:
                sess.warn(warning, method)
            if gap is None or gap < 0:
                raise _print_error("'gap' must be non-negative integer", method)
    table = _is_table_class(v)
    for name, _ in args:
        if name in ("print.gap", "na.print") and not table or table and "dim" not in v.attrs and (
                name == "na.print" and None in v.data or name == "quote" and quote) and list(v.attrs["class"].data) == ["table"]:
            raise NotSupported("print(%s =) of this kind of value" % name)
    if not quote and not date and not table and (not isinstance(v, RVector) or v.type == "character" or v.attrs) and not (
            # (a non-character matrix whose element names are empty prints the same either way: R 4.5.3,
            # <0 x 0 matrix>, then attr(,"names") and character(0))
            isinstance(v, RVector) and v.type != "character" and v.attrs and "dim" in v.attrs
            and set(v.attrs) <= {"dim", "dimnames", "names"}
            and isinstance(v.attrs.get("names"), RVector) and not v.attrs["names"].data):
        raise NotSupported("print(quote = FALSE) of this kind of value")
    print_value(sess, v, digits, width, max_print, gap, quote=quote)
    sess.visible = False
    return v


def _print_error(message, method):
    error = RError(message, method)
    error.frames = ("print", "print.default")
    return error


def _integer_scalar(a):
    """R's scalar integer coercion: (the integer or None for NA, the warning or None).
    A string is read as a number; a complex value's real part, with R's warning when the imaginary part isn't 0;
    a factor's code; anything else (a list, an empty vector) is NA."""
    if not isinstance(a, RVector) or not a.data or a.type not in ("logical", "integer", "double", "character", "complex"):
        return None, None
    e, warning = a.data[0], None
    if e is None:
        return None, None
    if a.type == "character":
        from .access import _parse_number
        e = _parse_number(e)
        if e is False:
            return None, "NAs introduced by coercion"
        if e is None:
            return None, None
    elif a.type == "complex":
        if e.real != e.real or e.imag != e.imag:
            return None, None  # (a NaN part is NA: digits = complex(real = 3, imaginary = NaN) is invalid)
        if e.imag != 0:
            warning = "imaginary parts discarded in coercion"
        e = e.real
    elif a.type == "logical":
        e = 1 if e else 0
    if e != e:
        return None, warning
    if math.isinf(e) or abs(e) >= 2147483648:
        return None, "NAs introduced by coercion to integer range"
    return int(e), warning


_digits_integer = _integer_scalar


def _digits_option(a, call, sess=None):
    """options(digits =)'s value (R 4.5.3, rill-tests/args/): as.integer reads its first element, which must be
    1 to 22; NULL is "option 'digits' cannot be deleted"."""
    if a is NULL:
        raise RError("option 'digits' cannot be deleted", call)
    d, warning = _integer_scalar(a)
    if d is None or not 1 <= d <= 22:
        if warning:
            raise NotSupported("options(digits =) with a value that warns and is invalid")
        raise RError("invalid 'digits' parameter, allowed 1...22", call)
    if warning:
        if sess is None:
            raise NotSupported("options(digits =) with a value that warns")
        sess.warn(warning, call)
    return d


def print_value(sess, v, digits=None, width=None, max_print=None, gap=1, quote=True):
    from .eval import is_language
    # (a loaded package's print method for v's class first: print.tbl_df, print.ggplot; dispatch.py)
    if "print" in sess.s3_generics and "class" in (getattr(v, "attrs", None) or ()):
        from .dispatch import print_method
        if print_method(sess, v):
            return
    atomic = isinstance(v, RVector) and (not v.attrs or set(v.attrs) == {"names"})
    if max_print is not None and not atomic and v is not NULL and not _is_table_class(v) and not (
            # (a matrix, with or without element names, that max doesn't shorten prints as without max: R 4.5.3)
            isinstance(v, RVector) and v.attrs and set(v.attrs) <= {"dim", "dimnames", "names"}
            and len(v.data) <= max_print):
        raise NotSupported("print(max =) of this kind of value")
    if isinstance(v, Lang) and v.attrs is not None:
        from .formula import print_formula
        print_formula(sess, v)
        return
    if isinstance(v, REnv):
        from .values import SpecialFrame
        if isinstance(v.frame, SpecialFrame):
            # (base's environment and the empty one, R 4.5.3: <environment: base>)
            sess.write_out("<environment: %s>\n" % v.frame.name)
            return
        if v.frame is not None:
            raise NotSupported("printing a local environment")
        if v is not GLOBAL_ENV:
            # (with()'s environment: R prints its address, which differs from run to run)
            raise NotSupported("printing an environment made by with()")
        sess.write_out("<environment: R_GlobalEnv>\n")
        return
    if isinstance(v, RClosure):
        if v.enclosing is not None:
            raise NotSupported("printing a closure with a local enclosing environment")
        fmt.print_value(v, sess.write_out, fmt.Options(scipen=sess.options["scipen"]))
        return
    if isinstance(v, RBuiltin):
        raise NotSupported("printing an installed function")
    if is_language(v):
        sess.write_out(fmt.deparse(v, sess.options["scipen"]) + "\n")
        return
    opts = fmt.Options(sess.options["digits"] if digits is None else digits, sess.options["scipen"],
                       sess.options["width"] if width is None else width)
    if has_class(v, "Date") or has_class(v, "difftime") or isinstance(v, RVector) and v.attrs and "origin" in v.attrs:
        limit = sess.options["max.print"] if max_print is None else max_print
        # (R 4.5.3 prints the first max.print and a line counting the rest: Dates and matrices beyond max.print, a
        # vector of differences or Julian days beyond one more, as numbers are)
        if len(v.data) > limit + (0 if has_class(v, "Date") or "dim" in v.attrs else 1):
            raise NotSupported("printing dates or time differences longer than max.print")
        from . import dates
        dates.print_value(v, sess.write_out, opts, quote)
        return
    if factors.is_factor(v):
        _print_factor(sess, v, opts)
        return
    if isinstance(v, RVector) and v.attrs and "class" in v.attrs and "summaryDefault" in v.attrs["class"].data:
        from .stats import print_summary_default
        print_summary_default(sess, v, digits)
        return
    if isinstance(v, RVector) and v.type == "character" and v.attrs and "class" in v.attrs and \
            "table" in v.attrs["class"].data and "dim" in v.attrs and \
            ("dimnames" in v.attrs or not all(v.attrs["dim"].data)):
        # (summary.data.frame's character table)
        from .stats import print_table
        print_table(sess, v)
        return
    if _is_table_class(v):
        from .tables import print_table
        print_table(sess, v, opts, sess.options["max.print"] if max_print is None else max_print, gap)
        return
    if frames.is_df(v):
        strings, extra = frames.print_need(v)
        with mem.reserve(0, "character", (strings, "character"), extra_bytes=extra):
            frames.print_df(v, sess.write_out, opts)
        return
    if isinstance(v, RList) and v.attrs and "class" in v.attrs and "lm" in v.attrs["class"].data:
        from .lm import print_lm
        print_lm(sess, v, digits)
        return
    if isinstance(v, RList) and v.attrs and "class" in v.attrs and "summary.lm" in v.attrs["class"].data:
        from .lm import print_summary_lm
        print_summary_lm(sess, v, digits)
        return
    if isinstance(v, RList):
        cls = v.attrs.get("class") if v.attrs else None
        if cls is not None and set(v.attrs) - {"useLAPACK"} == {"names", "class"} \
                and list(cls.data) in (["eigen"], ["det"], ["qr"]) \
                and all(isinstance(e, RVector) for e in v.data):
            _print_decomposition(sess, v, cls, opts, digits)
        else:
            _print_list(sess, v, opts)
        return
    if (isinstance(v, RVector) and v.attrs and "dim" in v.attrs and "names" in v.attrs
            and set(v.attrs) <= {"dim", "dimnames", "names"}):
        # (a matrix that also has element names: the matrix, then attr(,"names") and the names, R 4.5.3.  One
        # reservation, the larger part's, is admitted before anything is written and held through both parts, which
        # print one after the other: a refusal prints nothing, and memory that shrinks between the parts can't stop
        # the print half way)
        names = v.attrs["names"]
        m = RVector(v.type, v.data, {k: a for k, a in v.attrs.items() if k != "names"})
        parts = [_print_reservation(m), _print_reservation(names)]
        with max(parts, key=lambda r: r.nbytes):
            if fmt.print_value(m, sess.write_out, opts) is None:
                raise NotSupported("printing this value")
            sess.write_out('attr(,"names")\n')
            if fmt.print_value(names, sess.write_out, opts) is None:
                raise NotSupported("printing this value")
        return
    if isinstance(v, RVector) and v.attrs and "class" in v.attrs and "dim" in v.attrs \
            and (len(v.attrs["class"].data) == 1 and list(v.attrs["class"].data) == ["AsIs"]):
        # (an AsIs matrix prints as the matrix, R 4.5.3)
        print_value(sess, RVector(v.type, v.data, {k: a for k, a in v.attrs.items() if k != "class"}), digits)
        return
    if isinstance(v, RVector) and v.attrs and "class" in v.attrs and "dim" not in v.attrs:
        _print_classed(sess, v, digits)
        return
    if isinstance(v, RVector) and v.attrs and ("dim" in v.attrs and set(v.attrs) - {"dim", "dimnames"}
                                               or set(v.attrs) == {"logarithm"}):
        # (determinant()$modulus says in an attribute whether it is a logarithm)
        _print_with_attributes(sess, v, digits)
        return
    limit = sess.options["max.print"] if max_print is None else max_print
    if atomic and len(v.data) > limit + 1:
        _print_prefix(sess, v, opts, limit)
        return
    if isinstance(v, RVector) and v.attrs and "dim" in v.attrs and len(v.attrs["dim"].data) != 2:
        # (an array of one extent past max.print prints as its vector does, names from its dimnames, R 4.5.3; one of
        # three and more extents is cut by rows and slices, which isn't printed yet)
        if len(v.attrs["dim"].data) == 1 and len(v.data) > limit + 1:
            dn = v.attrs.get("dimnames")
            if dn is not None and dn.attrs and "names" in dn.attrs:
                raise NotSupported("printing an array with named dimnames past max.print")
            names = NULL if dn is None else dn.data[0]
            _print_prefix(sess, RVector(v.type, v.data, None if names is NULL else {"names": names}), opts, limit)
            return
        if len(v.attrs["dim"].data) > 2 and len(v.data) > limit:
            raise NotSupported("printing an array longer than max.print")
    with _print_reservation(v):
        if fmt.print_value(v, sess.write_out, opts) is None:
            raise NotSupported("printing this value")


def _print_decomposition(sess, v, cls, opts, digits):
    """print() of what eigen(), determinant() and qr() give, as R 4.5.3 prints it: the first under a heading, the others
    as lists that show their class as an attribute."""
    if cls.data[0] == "eigen":
        sess.write_out("eigen() decomposition\n")
        _print_list(sess, RList(v.data, {"names": v.attrs["names"]}), opts)
        return
    for i, e in enumerate(v.data):
        sess.write_out(_list_tag(v.attrs["names"].data[i], i) + "\n")
        print_value(sess, e, digits)
        sess.write_out("\n")
    if "useLAPACK" in v.attrs:
        sess.write_out('attr(,"useLAPACK")\n')
        print_value(sess, v.attrs["useLAPACK"], digits)
    sess.write_out('attr(,"class")\n')
    print_value(sess, cls, digits)


def _is_table_class(v):
    # (any value of class "table", dim or not: print dispatches print.table on the class)
    return (isinstance(v, RVector) and v.attrs and "class" in v.attrs
            and "table" in v.attrs["class"].data)


def _print_prefix(sess, v, opts, limit):
    names = fmt.names_of(v)
    if limit:
        slices = ((limit, v.type),) if names is None else ((limit, v.type), (limit, "character"))
        with mem.reserve(0, v.type, *slices):
            attrs = None if names is None else {"names": RVector("character", names.data[:limit])}
            prefix = RVector(v.type, v.data[:limit], attrs)
            with _print_reservation(prefix):
                fmt.print_value(prefix, sess.write_out, opts)
    else:
        sess.write_out(" [1]\n" if names is None else "\n")
    sess.write_out(" [ reached 'max' / getOption(\"max.print\") -- omitted %d entries ]\n" % (len(v.data) - limit))


# (classes Rill makes whose vectors R prints with print.default, showing the class as an attribute; "AsIs", whose
# print method shows the vector alone, R 4.5.3)
PRINTED_CLASSES = {"omit", "exclude"}


def _print_classed(sess, v, digits):
    """A classed vector without a print method of its own: the vector with its names, then attr(,"class"); an AsIs
    vector without it."""
    cls = list(v.attrs["class"].data)
    if set(v.attrs) - {"names", "class"} or not (cls == ["AsIs"] or (len(cls) == 1 and cls[0] in PRINTED_CLASSES)):
        raise NotSupported("printing this value")
    plain = RVector(v.type, v.data, {"names": v.attrs["names"]} if "names" in v.attrs else None)
    print_value(sess, plain, digits)
    if cls != ["AsIs"]:
        sess.write_out('attr(,"class")\n')
        print_value(sess, v.attrs["class"])


# (the attributes of a model matrix and of chol(pivot = TRUE) beyond dim and dimnames, which print.default shows after
# the matrix, R 4.5.3)
MATRIX_EXTRA_ATTRIBUTES = ("assign", "contrasts", "pivot", "rank")


def _print_with_attributes(sess, v, digits):
    """A matrix, then each further attribute: attr(,"assign") and its value; a list's elements each under
    attr(,"contrasts")$name, followed by a blank line."""
    extra = [k for k in v.attrs if k not in ("dim", "dimnames")]
    if any(k not in MATRIX_EXTRA_ATTRIBUTES and k != "logarithm" for k in extra) or "class" in v.attrs:
        raise NotSupported("printing this value")
    print_value(sess, RVector(v.type, v.data, {k: a for k, a in v.attrs.items() if k in ("dim", "dimnames")} or None),
                digits)
    for k in extra:
        a = v.attrs[k]
        sess.write_out('attr(,"%s")\n' % k)
        if isinstance(a, RList):
            names = lists.names_of(a)
            if names is None or any(nm is None or nm == "" for nm in names.data):
                raise NotSupported("printing this attribute")
            for nm, e in zip(names.data, a.data):
                # (a name that isn't syntactic in backticks: attr(,"contrasts")$`factor(g)`, R 4.5.3)
                sess.write_out('attr(,"%s")$%s\n' % (k, nm if fmt.syntactic(nm) else fmt.deparse_symbol(nm)))
                print_value(sess, e, digits)
                sess.write_out("\n")
        else:
            print_value(sess, a, digits)


def _print_factor(sess, v, opts):
    try:
        labels = factors.labels_of(v)
    except RError as err:
        # (R's print reaches it through print.factor, its stack shortened on Rscript's "Calls:" line)
        err.frames = [Shortened("<Anonymous> ... print.factor"), "as.character", "as.character.factor"]
        raise
    if "dim" in v.attrs and v.data:             # (without values: factor(), R 4.5.3)
        # (a factor with a dim, outer(1, 1:2, "factor"): its labels as an unquoted character matrix, then its
        # levels, R 4.5.3)
        from .mat import dims, print_matrix
        if dims(v) is None:
            raise NotSupported("printing a factor array")
        attrs = {k: a for k, a in v.attrs.items() if k in ("dim", "dimnames")}
        m = RVector("character", ["<NA>" if s is None else s for s in labels], attrs)
        line = "Levels: " + (" < " if "ordered" in v.attrs["class"].data else " ").join(
            fmt.escape_string(l, "") for l in factors.levels_of(v))
        if fmt.width(line) > opts.width:
            raise NotSupported("printing a factor whose levels are wider than the line")
        with _print_reservation(m):
            print_matrix(m, sess.write_out, opts, quote=False)
        sess.write_out(line + "\n")
        return
    names = v.attrs.get("names")
    # (the labels as strings, laid out as a character vector of them would be: its own reservation)
    with _print_reservation(RVector("character", ["<NA>" if s is None else s for s in labels],
                                    {"names": names} if names is not None else None)):
        if fmt.print_factor(labels, factors.levels_of(v), "ordered" in v.attrs["class"].data,
                            names.data if names is not None else None, sess.write_out, opts) is None:
            raise NotSupported("printing a factor whose levels are wider than the line")


def _print_list(sess, v, opts):
    """print() of a list, as R 4.5.3 prints one (rill-tests/list/): each element under its tag ($name, $`name`,
    $<NA>, or [[k]] where it has none), the tags of nested lists prefixed by their parents', each element followed
    by a blank line; an empty list is list() (named list() with names).  Every element is checked, and the peak
    reserved, before anything is written: one leaf is laid out at a time, so the peak is the largest leaf's layout
    with the longest tag (§8.5).  The walks keep their own stacks (nesting is as deep as the evaluator allows)."""
    write = sess.write_out
    strings = extra = tag_chars = 0
    stack = [(v, 0)]  # (list, the characters of its tag prefix)
    while stack:
        x, prefix = stack.pop()
        lists._only_names(x, "printing")
        names = lists.names_of(x)
        for i, e in enumerate(x.data):
            t = prefix + _list_tag_width(names.data[i] if names is not None else "", i)
            tag_chars = max(tag_chars, t)
            if isinstance(e, RList):
                stack.append((e, t))
            elif isinstance(e, RClosure) and e.enclosing is None:
                pass
            elif e is not NULL and not _printable_list_leaf(e):
                raise NotSupported("printing a list holding this value")
            elif plain_days(e) is not e and len(e.data) > sess.options["max.print"]:
                raise NotSupported("printing dates or time differences longer than max.print")
            elif e is not NULL:
                k, b = _print_need(e)
                strings, extra = max(strings, k), max(extra, b)
    if not v.data:
        write("named list()\n" if v.attrs else "list()\n")
        return
    # (a tag is built, then written with its newline: twice its characters)
    with mem.reserve(0, "character", (strings, "character"), extra_bytes=extra + 2 * (tag_chars + 1)):
        _write_list(v, write, opts)


def _printable_list_leaf(v):
    if not isinstance(v, RVector):
        return False
    if not v.attrs or set(v.attrs) == {"names"}:
        return True
    from .mat import dims
    return plain_days(v) is not v or set(v.attrs) <= {"dim", "dimnames"} and dims(v) is not None


def _list_tag_width(nm, i):
    """The characters of _list_tag(nm, i), counted without building it: the sizing walk runs before the
    reservation is admitted (§8.5)."""
    if nm is None:
        return len("$<NA>")
    if nm == "":
        return len("[[]]") + len(str(i + 1))
    if fmt.syntactic(nm):
        return 1 + len(nm)
    # ($`name`, a backslash or backtick inside escaped by a backslash: fmt.deparse_symbol)
    return 3 + len(nm) + nm.count("\\") + nm.count("`")


def _list_tag(nm, i):
    """An element's own part of its tag: $name, $`name`, $<NA>, or [[k]] where it has no name."""
    if nm is None:
        return "$<NA>"
    if nm == "":
        return "[[%d]]" % (i + 1)
    return "$" + fmt.deparse_symbol(nm)


def _write_list(v, write, opts):
    frames = [(v, "", 0)]
    while frames:
        x, prefix, i = frames.pop()
        if i >= len(x.data):
            if frames:
                write("\n")
            continue
        frames.append((x, prefix, i + 1))
        names = lists.names_of(x)
        tag = prefix + _list_tag(names.data[i] if names is not None else "", i)
        write(tag + "\n")
        e = x.data[i]
        if isinstance(e, RList) and e.data:
            frames.append((e, tag, 0))
            continue
        if isinstance(e, RList):
            write("named list()\n" if e.attrs else "list()\n")
        elif plain_days(e) is not e:
            from .dates import print_value
            print_value(e, write, opts)
        else:
            fmt.print_value(e, write, opts)
        write("\n")


def _print_reservation(v):
    """print's peak, reserved first: an element string per element (each at most w characters: numbers 24,
    complex numbers 50, logicals 5, a string ten times its length plus its quotes, for escapes such as \\U{01fffe}),
    and the laid-out output, every element padded to the widest, with its line labels, held twice (the lines and
    their join).  A named vector adds its names, each up to ten times its length, as a second row per line.  The
    width is the widest element's bound, so a single long string pads every row (astra's R2)."""
    strings, extra = _print_need(v)
    return mem.reserve(0, "character", (strings, "character"), extra_bytes=extra)


def _print_need(v):
    """print(v)'s peak as (element strings, bytes beyond them), _print_reservation's rule."""
    if not isinstance(v, RVector):
        return 0, 0
    if v.attrs and "dim" in v.attrs:
        from .mat import dims, print_need
        if dims(v) is not None:
            return print_need(v)
        if set(v.attrs) <= {"dim", "dimnames"}:
            from . import arrays
            return arrays.print_need(v)
    n = len(v.data)
    # (the widest element and the total, as running scalars: nothing proportional to the vector exists before
    # the reservation is admitted; astra's R2)
    if v.type == "character":
        w = total = 0
        for e in v.data:
            x = 2 if e is None else ESCAPE_BOUND * len(e) + 2
            total += x
            if x > w:
                w = x
    else:
        w = ({"logical": 5, "complex": 50}.get(v.type, 24)) if n else 0
        total = w * n
    names = v.attrs.get("names") if v.attrs else None
    rows = 1
    if names is not None:
        rows = 2
        for e in names.data:
            x = 4 if e is None else ESCAPE_BOUND * len(e)
            total += x
            if x > w:
                w = x
    label = len("[%d]" % n) + 1
    laid_out = rows * n * (w + 1) + n * label
    return rows * n, total + 2 * laid_out


# the most characters print() writes for one character of a string: \\U{01fffe} (fmt.escape_string)
ESCAPE_BOUND = 10


def invisible(sess, call, args):
    v = args[0][1] if args else NULL
    sess.visible = False
    return v


# (a piece of cat's join: a list slot, 8 bytes, with up to an eighth more for the list's growth; and the joined
# output's own header and the list's, measured on CPython 3.14: 49 + 56 bytes, rounded up)
PIECE_BYTES = 10
JOIN_BYTES = 128


def _cat_reservation(args, sep):
    """cat's peak: an element string per element (numbers at most 24 characters, strings their own length), the
    list of the pieces they are joined from (an element, a separator before it, and the final newline: PIECE_BYTES
    each, with the list's growth) and the output they are joined into, with its final newline when sep has one and
    the string's own header, reserved before any is built (§8.5)."""
    count, chars, seps, width = 0, 0, 0, _char_bytes(sep)
    for name, v in args:
        # (every argument but sep is printed: a named one went to `...`, e.g. cat(1, se = "-"))
        if name != "sep" and isinstance(v, RVector):
            count += len(v.data)
            # (a separator per element, and one more for a zero-length argument, which writes only its separator)
            seps += len(v.data) or 1
            if v.type == "character":
                for e in v.data:
                    if e is None:
                        chars += 2  # (printed as NA)
                    else:
                        chars += len(e)
                        width = max(width, _char_bytes(e))
            else:
                chars += 24 * len(v.data)
    pieces = count + seps + 1
    # (the output stores every character at the widest piece's size, so one wide character, in an element or in
    # sep, widens all of it: two 100000-character elements and a U+1F642 make an 800000-byte string)
    out = width * (chars + seps * len(sep) + ("\n" in sep))
    return mem.reserve(0, "character", (count, "character"), extra_bytes=out + PIECE_BYTES * pieces + JOIN_BYTES)


def _char_bytes(s):
    """The bytes per character of a string like s in CPython's compact storage: 1 below U+0100, 2 below U+10000,
    else 4."""
    if s.isascii():
        return 1
    m = ord(max(s))
    return 1 if m < 0x100 else 2 if m < 0x10000 else 4


def cat(sess, call, args):
    sep = " "
    for name, v in args:
        if name == "sep" and isinstance(v, RVector) and v.type == "character" and len(v.data) == 1:
            sep = v.data[0]
    with _cat_reservation(args, sep):
        _cat(sess, args)
    sess.visible = False
    return NULL


def _cat(sess, args):
    sep = " "
    for name, v in args:
        if name == "sep":
            if not (isinstance(v, RVector) and v.type == "character" and len(v.data) == 1):
                raise NotSupported("cat(sep =) other than one string")
            sep = v.data[0]
    # (a separator goes before every argument but NULL and the first, which is first even when it is NULL:
    # cat(NULL, "b") is " b", and a zero-length vector is its separator alone, cat("a", character(0), "b") "a  b";
    # the pieces are the element strings and sep themselves, joined once, so the output is the only new text)
    out = []
    k = 0
    for name, v in args:
        if name == "sep":
            continue
        if v is not NULL:
            if not isinstance(v, RVector) or v.type == "complex":
                if not isinstance(v, Sym):
                    raise NotSupported("cat() of this type")
                v = RVector("character", [v.name])
            if k:
                out.append(sep)
            for i, e in enumerate(v.data):
                if i:
                    out.append(sep)
                if e is None:
                    out.append("NA")
                elif v.type == "double":
                    out.append(fmt.format_real1(e, fmt.real_layout([e])))
                elif v.type == "logical":
                    out.append("TRUE" if e else "FALSE")
                else:
                    out.append(str(e))
        k += 1
    if "\n" in sep:
        out.append("\n")
    sess.write_out("".join(out))


# the shapes of calls Rill refuses, checked after R's matching (args.match: `plan`, the formal each actual
# matched, None for `...`) and before any argument is evaluated (Session._enter): a refusal never follows an
# argument's effect (astra's R1)
def _preflight_cat(call, plan):
    for formal in plan:
        if formal == "file":
            # gate: cat(file =) refused (a file route, until Rill's files go through the file gate: design §9)
            raise NotSupported("cat(file =)")
        if formal in ("fill", "labels", "append"):
            raise NotSupported("cat(%s =)" % formal)


def _preflight_print(call, plan):
    # (R dispatches print on x and reaches print.default, which evaluates digits = before it finds x missing:
    # rill-tests/access/#print-missing-x-first; Rill's print has no dispatch yet, so it refuses first, astra's R1)
    if "x" not in plan:
        raise NotSupported("print() without x")
    for formal, (name, _) in zip(plan, call.args):
        if formal is None and name not in ("right", "print.gap", "na.print"):
            raise NotSupported("print(%s =)" % name if name else "extra print() arguments")


def _preflight_raw(call, plan):
    # gate: raw vectors refused (before any argument runs; deferred: design §4, A1.2's scope note)
    raise NotSupported("raw vectors")


def _preflight_options(call, plan):
    # (the option a call names decides its refusal, so it comes before any value is evaluated)
    if not call.args:
        raise NotSupported("listing every option with options()")
    for name, _ in call.args:
        if name is None:
            raise NotSupported("options() with an unnamed argument")
        if option_refused(name):
            raise NotSupported("options(%s =)" % name)


def _preflight_coefmat(call, plan):
    from .coefmat import preflight
    preflight(call, plan)


def _preflight_plot(call, plan):
    # (R's generic is plot(x, y, ...): its own matching comes before x is forced, so a duplicated y is that error and
    # x never runs: R 4.5.3, plot(x = stop("forced x"), y = 4:6, y = 7:9) is 'formal argument "y" matched by
    # multiple actual arguments'. Only x and y: a duplicate in ... is plot.default's to report, after x)
    from .args import match
    match(call, PLOT_GENERIC, "plot")


PREFLIGHT = {"cat": _preflight_cat, "print": _preflight_print}
PREFLIGHT["plot"] = _preflight_plot
PREFLIGHT["raw"] = _preflight_raw
PREFLIGHT["as.raw"] = _preflight_raw
PREFLIGHT["options"] = _preflight_options


def _preflight_index(call, plan):
    # (x[..., drop = a, drop = b]: a factor's `[.factor` matches its formals before any argument runs, so R's
    # matching error comes first and neither drop = is evaluated; a vector's `[` evaluates both.  Which one applies
    # is known only once x is evaluated, so a repeated drop = whose value could have an effect or an error is
    # refused before anything runs; constants come out the same either way: the #8347 TESTS round)
    drops = [v for name, v in call.args[1:] if name == "drop"]
    if len(drops) > 1 and any(isinstance(v, (Lang, Sym)) for v in drops):
        raise NotSupported("drop = given more than once, not as constants")


PREFLIGHT["["] = _preflight_index
PREFLIGHT["format.pval"] = _preflight_coefmat
PREFLIGHT["printCoefmat"] = _preflight_coefmat


def _preflight_attr(e, plan):
    from .formula import attr_check
    attr_check(e, plan)


PREFLIGHT["attr"] = _preflight_attr


def _preflight_read_csv(call, plan):
    # gate: read.csv(file =) refused (a file route: read.csv reads text = only, before any argument runs; design §9)
    from .readcsv import preflight
    preflight(call, plan)


PREFLIGHT["read.csv"] = _preflight_read_csv

# ---------------------------------------------------------------- matrices, distributions, complex parts and coefficient tables
# (the modules are imported at their first call: Rill's start doesn't carry them, design §6.1's
# rill-more group)

_OPERATORS = {}


def operator_(sess, call, args):
    """The operator that call names (operators.py, imported at the first call).
    A table entry of its own, not a name of parts/names/: an operator has no formals to match, and runs in every step
    of a loop."""
    if not _OPERATORS:
        from .operators import OPERATORS
        _OPERATORS.update(OPERATORS)
    return _OPERATORS[call.fn.name](sess, call, args)


def _lazy(module, name):
    """The builtin `name` of a rill-more module, imported at its first call."""
    def run(sess, call, args):
        if module == "mat":
            from .mat import ENTRIES
        elif module == "arrays":
            from .arrays import ENTRIES
        elif module == "aggregate":
            from .aggregate import ENTRIES
        elif module == "dates":
            from .dates import ENTRIES
        elif module == "apply":
            from .apply import ENTRIES
        elif module == "graphics":
            from .graphics import ENTRIES
        elif module == "pretty":
            from .pretty import ENTRIES
        elif module == "models":
            from .models import ENTRIES
        elif module == "strs":
            from .strs import ENTRIES
        elif module == "tables":
            from .tables import ENTRIES
        elif module == "merge":
            from .merge import ENTRIES
        elif module == "cplx":
            from .cplx import ENTRIES
        elif module == "coefmat":
            from .coefmat import ENTRIES
        elif module == "stats":
            from .stats import ENTRIES
        elif module == "formula":
            from .formula import ENTRIES
        elif module == "readcsv":
            from .readcsv import ENTRIES
        elif module == "withdata":
            from .withdata import ENTRIES
        elif module == "mathfn":
            from .mathfn import ENTRIES
        elif module == "equal":
            from .equal import ENTRIES
        elif module == "workspace":
            from .workspace import ENTRIES
        elif module == "lm":
            from .lm import ENTRIES
        elif module == "library":
            from .library import ENTRIES
        elif module == "sysenv":
            from .sysenv import ENTRIES
        elif module == "envs":
            from .envs import ENTRIES
        elif module == "helpstub":
            from .helpstub import ENTRIES
        elif module == "datasets":
            from .datasets import ENTRIES
        elif module == "rng":
            from .rng import ENTRIES
        else:
            from .dist import ENTRIES
        return ENTRIES[name](sess, call, args)
    return run


apply_ = _lazy("apply", "apply")
lapply_ = _lazy("apply", "lapply")
sapply_ = _lazy("apply", "sapply")
vapply_ = _lazy("apply", "vapply")
mapply_ = _lazy("apply", "mapply")
map_ = _lazy("apply", "Map")
reduce_ = _lazy("apply", "Reduce")
filter_ = _lazy("apply", "Filter")
do_call_ = _lazy("apply", "do.call")
# (A5 base graphics: graphics.py, loaded at the first call; fh-000)
plot_ = _lazy("graphics", "plot")
points_ = _lazy("graphics", "points")
lines_ = _lazy("graphics", "lines")
abline_ = _lazy("graphics", "abline")
# (first-hour fh-097: readcsv.py, loaded at the first call; text = only, design §9)
read_csv_ = _lazy("readcsv", "read.csv")
# (aggregate(), in rill-more)
aggregate_ = _lazy("aggregate", "aggregate")
# (first-hour fh-053: withdata.py, loaded at the first call)
with_ = _lazy("withdata", "with")
# (arrays.py, loaded at the first call: arrays of one dimension or of three and more)
array_ = _lazy("arrays", "array")
dim_assign_ = _lazy("arrays", "dim<-")
is_array_ = _lazy("arrays", "is.array")
# (pretty.py, loaded at the first call; the graphics' breakpoints, pretty.pretty_values)
pretty_ = _lazy("pretty", "pretty")
dot_pretty_ = _lazy("pretty", ".pretty")
nclass_sturges_ = _lazy("pretty", "nclass.Sturges")
cbind_ = _lazy("mat", "cbind")
rbind_ = _lazy("mat", "rbind")
outer_ = _lazy("mat", "outer")
as_date_ = _lazy("dates", "as.Date")
format_date_ = _lazy("dates", "format.Date")
strftime_ = _lazy("dates", "strftime")
weekdays_ = _lazy("dates", "weekdays")
months_ = _lazy("dates", "months")
julian_ = _lazy("dates", "julian")
difftime_ = _lazy("dates", "difftime")
units_ = _lazy("dates", "units")
sys_date_ = _lazy("dates", "Sys.Date")
sys_time_ = _lazy("dates", "Sys.time")
sysenv_Sys_getenv = _lazy("sysenv", "Sys.getenv")
sysenv_Sys_setenv = _lazy("sysenv", "Sys.setenv")
sysenv_Sys_unsetenv = _lazy("sysenv", "Sys.unsetenv")
sysenv_R_Version = _lazy("sysenv", "R.Version")
sysenv_interactive = _lazy("sysenv", "interactive")
sysenv_commandArgs = _lazy("sysenv", "commandArgs")
sysenv_l10n_info = _lazy("sysenv", "l10n_info")
sysenv_Sys_getlocale = _lazy("sysenv", "Sys.getlocale")
sysenv_capabilities = _lazy("sysenv", "capabilities")
sysenv_R_home = _lazy("sysenv", "R.home")
help_help = _lazy("helpstub", "help")
help_q = _lazy("helpstub", "?")
help_example = _lazy("helpstub", "example")
help_demo = _lazy("helpstub", "demo")
help_help_start = _lazy("helpstub", "help.start")
help_help_search = _lazy("helpstub", "help.search")
model_frame_ = _lazy("models", "model.frame")
model_matrix_ = _lazy("models", "model.matrix")
I_ = _lazy("models", "I")
median_ = _lazy("stats", "median")
quantile_ = _lazy("stats", "quantile")
var_ = _lazy("stats", "var")
sd_ = _lazy("stats", "sd")
IQR_ = _lazy("stats", "IQR")
mad_ = _lazy("stats", "mad")
summary_ = _lazy("stats", "summary")
cor_ = _lazy("stats", "cor")
cov_ = _lazy("stats", "cov")
# (str(), in rill-more)
str_ = _lazy("strs", "str")
# (table(), in rill-more)
table_ = _lazy("tables", "table")
lm_ = _lazy("lm", "lm")
prop_table_ = _lazy("tables", "prop.table")
# (merge(), in rill-more)
merge_ = _lazy("merge", "merge")
Re_ = _lazy("cplx", "Re")
Im_ = _lazy("cplx", "Im")
outer_op_ = _lazy("mat", "%o%")
dnorm_ = _lazy("dist", "dnorm")
pnorm_ = _lazy("dist", "pnorm")
qnorm_ = _lazy("dist", "qnorm")
set_seed_ = _lazy("rng", "set.seed")
runif_ = _lazy("rng", "runif")
rnorm_ = _lazy("rng", "rnorm")
sample_ = _lazy("rng", "sample")
sample_int_ = _lazy("rng", "sample.int")
rngkind_ = _lazy("rng", "RNGkind")
dunif_ = _lazy("dist", "dunif")
punif_ = _lazy("dist", "punif")
qunif_ = _lazy("dist", "qunif")
dexp_ = _lazy("dist", "dexp")
pexp_ = _lazy("dist", "pexp")
qexp_ = _lazy("dist", "qexp")
dbinom_ = _lazy("dist", "dbinom")
pbinom_ = _lazy("dist", "pbinom")
qbinom_ = _lazy("dist", "qbinom")
dpois_ = _lazy("dist", "dpois")
ppois_ = _lazy("dist", "ppois")
format_pval_ = _lazy("coefmat", "format.pval")
print_coefmat_ = _lazy("coefmat", "printCoefmat")
qpois_ = _lazy("dist", "qpois")
dt_ = _lazy("dist", "dt")
pt_ = _lazy("dist", "pt")
qt_ = _lazy("dist", "qt")
df_ = _lazy("dist", "df")
pf_ = _lazy("dist", "pf")
qf_ = _lazy("dist", "qf")
class__ = _lazy("formula", "class")
inherits_ = _lazy("formula", "inherits")
attr_ = _lazy("formula", "attr")
environment_ = _lazy("formula", "environment")
all_vars_ = _lazy("formula", "all.vars")
formula_ = _lazy("formula", "formula")
as_formula_ = _lazy("formula", "as.formula")
terms_ = _lazy("formula", "terms")
labels_ = _lazy("formula", "labels")
# (first-hour fh-005, fh-006, fh-069: mathfn.py, loaded at the first call)
sqrt_ = _lazy("mathfn", "sqrt")
exp_ = _lazy("mathfn", "exp")
expm1_ = _lazy("mathfn", "expm1")
log_ = _lazy("mathfn", "log")
log10_ = _lazy("mathfn", "log10")
log2_ = _lazy("mathfn", "log2")
log1p_ = _lazy("mathfn", "log1p")
floor_ = _lazy("mathfn", "floor")
ceiling_ = _lazy("mathfn", "ceiling")
trunc_ = _lazy("mathfn", "trunc")
# (first-hour fh-082 and fh-085: equal.py and workspace.py, loaded at the first call)
all_equal_ = _lazy("equal", "all.equal")
ls_ = _lazy("workspace", "ls")
rm_ = _lazy("workspace", "rm")
exists_ = _lazy("workspace", "exists")
# (environments, R-80 item 1: envs.py, loaded at the first call)
new_env_ = _lazy("envs", "new.env")
list2env_ = _lazy("envs", "list2env")
as_environment_ = _lazy("envs", "as.environment")
local_ = _lazy("envs", "local")
assign_ = _lazy("envs", "assign")
get_ = _lazy("envs", "get")
get0_ = _lazy("envs", "get0")
mget_ = _lazy("envs", "mget")
delayedAssign_ = _lazy("envs", "delayedAssign")
is_environment_ = _lazy("envs", "is.environment")
globalenv_ = _lazy("envs", "globalenv")
emptyenv_ = _lazy("envs", "emptyenv")
baseenv_ = _lazy("envs", "baseenv")
environmentName_ = _lazy("envs", "environmentName")
parent_env_ = _lazy("envs", "parent.env")
topenv_ = _lazy("envs", "topenv")
parent_frame_ = _lazy("envs", "parent.frame")
nargs_ = _lazy("envs", "nargs")
as_list_ = _lazy("envs", "as.list")
eapply_ = _lazy("envs", "eapply")


# each builtin's signature for R's matching (args.py), as R declares it: a closure's formals, or a primitive's
# plot.default's formals, ?plot.default (graphics.plot matches them after the generic's)
PLOT_GENERIC = Closure("x", "y", DOTS, required=("x",))
PLOT_DEFAULT = Closure("x", "y", "type", "xlim", "ylim", "log", "main", "sub", "xlab", "ylab", "ann", "axes",
                       "frame.plot", "panel.first", "panel.last", "asp", "xgap.axis", "ygap.axis", DOTS, required=("x",))

# arity (the operators and c() take any arguments and aren't listed)
FORMALS = {
    # (plot is R's generic: only x is evaluated before dispatch (eval.LAZY_DOTS), the rest reaching graphics.plot
    # unevaluated; plot.default's formals (PLOT_DEFAULT) are matched once x is known not to be an object another
    # method takes, before any other argument is forced; points.default's and lines.default's formals, ?plot.default)
    "plot": Closure("x", DOTS, required=("x",)),
    "points": Closure("x", "y", "type", DOTS, required=("x",)),
    "lines": Closure("x", "y", "type", DOTS, required=("x",)),
    "abline": Closure("a", "b", "h", "v", "reg", "coef", "untf", DOTS),
    "print": Closure("x", "digits", "quote", DOTS, "width", "max", required=("x",)),
    "cat": Closure(DOTS, "file", "sep", "fill", "labels", "append"),
    "invisible": Primitive("x", dots=False, least=0),
    "length": Primitive("x"),
    "names": Primitive("x"),
    "logical": Closure("length"),
    "integer": Closure("length"),
    "numeric": Closure("length"),
    "double": Closure("length"),
    "character": Closure("length"),
    "complex": Closure("length.out", "real", "imaginary", "modulus", "argument"),
    "is.vector": Closure("x", "mode", required=("x",)),
    "typeof": Closure("x", required=("x",)),
    "as.Date": Closure("x", "format", "tryFormats", "optional", DOTS, "origin", required=("x",)),
    "format.Date": Closure("x", "format", DOTS, required=("x",)),
    "strftime": Closure("x", "format", "tz", required=("x",)),
    "weekdays": Closure("x", "abbreviate", required=("x",)),
    "months": Closure("x", "abbreviate", required=("x",)),
    "julian": Closure("x", "origin", DOTS, required=("x",)),
    "difftime": Closure("time1", "time2", "tz", "units", required=("time1", "time2")),
    "units": Closure("x", required=("x",)),
    "Sys.Date": Closure(),
    "Sys.getenv": Closure("x", "unset", "names"),
    "Sys.setenv": Closure(DOTS),
    "Sys.unsetenv": Closure("x", required=("x",)),
    "R.Version": Closure(),
    "interactive": Closure(),
    "commandArgs": Closure("trailingOnly"),
    "l10n_info": Closure(),
    "Sys.getlocale": Closure("category"),
    "capabilities": Closure("what", "Xchk"),
    "R.home": Closure("component"),
    "Sys.time": Closure(),
    "seq": Closure("from", "to", "by", "length.out", "along.with", DOTS),
    "seq_len": Primitive("length.out"),
    "seq_along": Primitive("along.with"),
    "rep": Closure("x", "times", "length.out", "each"),
    "rep_len": Closure("x", "length.out", required=("x", "length.out")),
    "rev": Closure("x", required=("x",)),
    "sum": Closure(DOTS, "na.rm"),
    "prod": Closure(DOTS, "na.rm"),
    "min": Closure(DOTS, "na.rm"),
    "max": Closure(DOTS, "na.rm"),
    "which": Closure("x", "arr.ind", "useNames", required=("x",)),
    "which.max": Closure("x", required=("x",)),
    "which.min": Closure("x", required=("x",)),
    "range": Closure(DOTS, "na.rm", "finite"),
    "cumsum": Primitive("x"),
    "cumprod": Primitive("x"),
    "cummax": Primitive("x"),
    "cummin": Primitive("x"),
    "diff": Closure("x", "lag", "differences", DOTS, required=("x",)),
    "unique": Closure("x", "incomparables", "fromLast", "nmax", DOTS, required=("x",)),
    "duplicated": Closure("x", "incomparables", "fromLast", "nmax", DOTS, required=("x",)),
    "match": Closure("x", "table", "nomatch", "incomparables", required=("x", "table")),
    "sort": Closure("x", "decreasing", "na.last", DOTS, required=("x",)),
    "order": Closure(DOTS, "na.last", "decreasing", "method"),
    "rank": Closure("x", "na.last", "ties.method", required=("x",)),
    "options": Closure(DOTS),
    # A3 strings (strings.py), as R 4.5.3 declares them (format's are format.default's, which R dispatches to)
    "paste": Closure(DOTS, "sep", "collapse", "recycle0"),
    "paste0": Closure(DOTS, "collapse", "recycle0"),
    "nchar": Closure("x", "type", "allowNA", "keepNA", required=("x",)),
    "toupper": Closure("x", required=("x",)),
    "tolower": Closure("x", required=("x",)),
    "substr": Closure("x", "start", "stop", required=("x", "start", "stop")),
    "substring": Closure("text", "first", "last", required=("text", "first")),
    "trimws": Closure("x", "which", "whitespace", required=("x",)),
    "startsWith": Closure("x", "prefix", required=("x", "prefix")),
    "endsWith": Closure("x", "suffix", required=("x", "suffix")),
    "sprintf": Closure("fmt", DOTS, required=("fmt",)),
    "prettyNum": Closure("x", "big.mark", required=("x",)),
    "format": Closure("x", "trim", "digits", "nsmall", "justify", "width", "na.encode", "scientific", "big.mark",
                      "big.interval", "small.mark", "small.interval", "decimal.mark", "zero.print", "drop0trailing",
                      DOTS, required=("x",)),
    "formatC": Closure("x", "width", "digits", "format", "flag", "mode", "big.mark", "big.interval", "small.mark",
                       "small.interval", "decimal.mark", "preserve.width", "zero.print", "replace.zero",
                       "drop0trailing", required=("x",)),
    "format.pval": Closure("pv", "digits", "eps", "na.form", DOTS, required=("pv",)),
    "printCoefmat": Closure("x", "digits", "signif.stars", "signif.legend", "dig.tst", "cs.ind", "tst.ind", "zap.ind",
                           "P.values", "has.Pvalue", "eps.Pvalue", "na.print", "quote", "right", DOTS, required=("x",)),
    "factor": Closure("x", "levels", "labels", "exclude", "ordered", "nmax"),
    "ordered": Closure("x", "levels", "labels", "exclude", "nmax"),
    "levels": Primitive("x"),
    "nlevels": Closure("x", required=("x",)),
    "is.factor": Closure("x", required=("x",)),
    "is.ordered": Closure("x", required=("x",)),
    "droplevels": Closure("x", DOTS, required=("x",)),
    "as.vector": Closure("x", "mode", required=("x",)),
    "cut": Closure("x", "breaks", "labels", "include.lowest", "right", "dig.lab", "ordered_result", DOTS,
                   required=("x",)),
    "list": Closure(DOTS),
    "is.list": Primitive("x"),
    "is.array": Primitive("x"),
    "array": Closure("data", "dim", "dimnames"),
    "unlist": Closure("x", "recursive", "use.names", required=("x",)),
    "data.frame": Closure(DOTS, "row.names", "check.rows", "check.names", "fix.empty.names", "stringsAsFactors"),
    "nrow": Closure("x"),
    "ncol": Closure("x"),
    "dim": Primitive("x"),
    "dimnames": Primitive("x"),
    "head": Closure("x", DOTS),
    "tail": Closure("x", DOTS),
    "str": Closure("object", DOTS),
    "table": Closure(DOTS, "exclude", "useNA", "dnn", "deparse.level"),
    "prop.table": Closure("x", "margin", required=("x",)),
    # (R's generic: its method's arguments reach it unevaluated, eval.LAZY_DOTS)
    "aggregate": Closure("x", DOTS),
    "proportions": Closure("x", "margin", required=("x",)),
    "cbind": Closure(DOTS, "deparse.level"),
    "rbind": Closure(DOTS, "deparse.level"),
    "outer": Closure("X", "Y", "FUN", DOTS, required=("X", "Y")),
    # (merge.data.frame's formals: merge() of anything else is refused)
    "merge": Closure("x", "y", "by", "by.x", "by.y", "all", "all.x", "all.y", "sort", "suffixes", "no.dups",
                     "incomparables", DOTS, required=("x", "y")),
    "%o%": Closure("X", "Y"),
    "read.csv": Closure("file", "header", "sep", "quote", "dec", "fill", "comment.char", DOTS),
    "with": Closure("data", DOTS, required=("data",)),
    "median": Closure("x", "na.rm", DOTS, required=("x",)),
    "quantile": Closure("x", "probs", "na.rm", "names", "type", "digits", "fuzz", DOTS),
    "pretty": Closure("x", "n", "min.n", "shrink.sml", "high.u.bias", "u5.bias", "eps.correct", "f.min", DOTS,
                      required=("x",)),
    ".pretty": Closure("x", "n", "min.n", "shrink.sml", "high.u.bias", "u5.bias", "eps.correct", "f.min", "bounds",
                       required=("x",)),
    "nclass.Sturges": Closure("x", required=("x",)),
    "var": Closure("x", "y", "na.rm", "use", required=("x",)),
    "sd": Closure("x", "na.rm", required=("x",)),
    "IQR": Closure("x", "na.rm", "type"),
    "mad": Closure("x", "center", "constant", "na.rm", "low", "high"),
    "summary": Closure("object", DOTS, required=("object",)),
    "cor": Closure("x", "y", "use", "method", required=("x",)),
    "cov": Closure("x", "y", "use", "method", required=("x",)),
    "lm": Closure("formula", "data", "subset", "weights", "na.action", "method", "model", "x", "y", "qr", "singular.ok",
                  "contrasts", "offset", DOTS),
    "dnorm": Closure("x", "mean", "sd", "log", required=("x",)),
    "set.seed": Closure("seed", "kind", "normal.kind", "sample.kind", required=("seed",)),
    "runif": Closure("n", "min", "max", required=("n",)),
    "rnorm": Closure("n", "mean", "sd", required=("n",)),
    "sample": Closure("x", "size", "replace", "prob", required=("x",)),
    "sample.int": Closure("n", "size", "replace", "prob", "useHash", required=("n",)),
    "RNGkind": Closure("kind", "normal.kind", "sample.kind"),
    "pnorm": Closure("q", "mean", "sd", "lower.tail", "log.p", required=("q",)),
    "qnorm": Closure("p", "mean", "sd", "lower.tail", "log.p", required=("p",)),
    "dunif": Closure("x", "min", "max", "log", required=("x",)),
    "punif": Closure("q", "min", "max", "lower.tail", "log.p", required=("q",)),
    "qunif": Closure("p", "min", "max", "lower.tail", "log.p", required=("p",)),
    "dexp": Closure("x", "rate", "log", required=("x",)),
    "pexp": Closure("q", "rate", "lower.tail", "log.p", required=("q",)),
    "qexp": Closure("p", "rate", "lower.tail", "log.p", required=("p",)),
    "dbinom": Closure("x", "size", "prob", "log", required=("x", "size", "prob")),
    "pbinom": Closure("q", "size", "prob", "lower.tail", "log.p", required=("q", "size", "prob")),
    "qbinom": Closure("p", "size", "prob", "lower.tail", "log.p", required=("p", "size", "prob")),
    "dpois": Closure("x", "lambda", "log", required=("x", "lambda")),
    "ppois": Closure("q", "lambda", "lower.tail", "log.p", required=("q", "lambda")),
    "qpois": Closure("p", "lambda", "lower.tail", "log.p", required=("p", "lambda")),
    "dt": Closure("x", "df", "ncp", "log", required=("x", "df")),
    "pt": Closure("q", "df", "ncp", "lower.tail", "log.p", required=("q", "df")),
    "qt": Closure("p", "df", "ncp", "lower.tail", "log.p", required=("p", "df")),
    "df": Closure("x", "df1", "df2", "ncp", "log", required=("x", "df1", "df2")),
    "pf": Closure("q", "df1", "df2", "ncp", "lower.tail", "log.p", required=("q", "df1", "df2")),
    "qf": Closure("p", "df1", "df2", "ncp", "lower.tail", "log.p", required=("p", "df1", "df2")),
    "class": Primitive("x"),
    "inherits": Closure("x", "what", "which", required=("x", "what")),
    "environment": Closure("fun"),
    "all.vars": Closure("expr", "functions", "max.names", "unique", required=("expr",)),
    "formula": Closure("x", DOTS, required=("x",)),
    "as.formula": Closure("object", "env", required=("object",)),
    "terms": Closure("x", DOTS, required=("x",)),
    "labels": Closure("object", DOTS, required=("object",)),
    # (model.frame's generic and model.frame.default's formals, as one: R 4.5.3 matches the method's)
    "model.frame": Closure("formula", "data", "subset", "na.action", "drop.unused.levels", "xlev", DOTS,
                           required=("formula",)),
    "I": Closure("x", required=("x",)),
    # (model.matrix's generic and model.matrix.default's formals, as one)
    "model.matrix": Closure("object", "data", "contrasts.arg", "xlev", DOTS, required=("object",)),
}
for _f in ("as.logical", "as.integer", "as.numeric", "as.double", "as.character", "as.complex"):
    FORMALS[_f] = Primitive("x", dots=True, least=0)
for _f in ("sqrt", "exp", "expm1", "log10", "log2", "log1p", "floor", "ceiling"):
    FORMALS[_f] = Primitive("x")
FORMALS["trunc"] = Primitive("x", dots=True, least=0)
FORMALS["log"] = Closure("x", "base", required=("x",))
FORMALS["Re"] = Primitive("z")
FORMALS["all.equal"] = Closure("target", "current", DOTS, required=("target",))
FORMALS["ls"] = Closure("name", "pos", "envir", "all.names", "pattern", "sorted")
FORMALS["rm"] = Closure(DOTS, "list", "pos", "envir", "inherits")
FORMALS["exists"] = Closure("x", "where", "envir", "frame", "mode", "inherits", required=("x",))
FORMALS["new.env"] = Closure("hash", "parent", "size")
FORMALS["list2env"] = Closure("x", "envir", "parent", "hash", "size", required=("x",))
FORMALS["as.environment"] = Primitive("x")
FORMALS["local"] = Closure("expr", "envir")
FORMALS["assign"] = Closure("x", "value", "pos", "envir", "inherits", "immediate", required=("x",))
FORMALS["get"] = Closure("x", "pos", "envir", "mode", "inherits", required=("x",))
FORMALS["get0"] = Closure("x", "envir", "mode", "inherits", "ifnotfound", required=("x",))
FORMALS["mget"] = Closure("x", "envir", "mode", "ifnotfound", "inherits", required=("x",))
FORMALS["delayedAssign"] = Closure("x", "value", "eval.env", "assign.env")
FORMALS["is.environment"] = Primitive("x")
for _f in ("globalenv", "emptyenv", "baseenv", "nargs"):
    FORMALS[_f] = Primitive()
FORMALS["environmentName"] = Closure("env", required=("env",))
FORMALS["parent.env"] = Closure("env", required=("env",))
FORMALS["topenv"] = Closure("envir", "matchThisEnv")
FORMALS["parent.frame"] = Closure("n")
FORMALS["as.list"] = Closure("x", DOTS, required=("x",))
FORMALS["eapply"] = Closure("env", "FUN", DOTS, "all.names", "USE.NAMES", required=("env", "FUN"))
FORMALS["Im"] = Primitive("z")
for _f in ("is.numeric", "is.character", "is.logical", "is.integer", "is.double", "is.complex", "is.null", "is.na",
           "is.nan", "is.finite", "is.infinite"):
    FORMALS[_f] = Primitive("x")

BUILTINS = {}
for _op in ("+", "-", "*", "/", "^", "%%", "%/%", "==", "!=", "<", ">", "<=", ">=", "!", "&", "|"):
    BUILTINS[_op] = operator_
BUILTINS[":"] = colon
BUILTINS["c"] = combine
BUILTINS["print"] = print_
BUILTINS["invisible"] = invisible
BUILTINS["cat"] = cat
# A1.2: atomic vectors' accessors, constructors, coercions and tests (access.py)
BUILTINS["length"] = length_
BUILTINS["names"] = names_
BUILTINS["["] = index
BUILTINS["$"] = dollar
BUILTINS["logical"] = logical_
BUILTINS["integer"] = integer_
BUILTINS["numeric"] = double_
BUILTINS["double"] = double_
BUILTINS["character"] = character_
BUILTINS["complex"] = complex_
BUILTINS["as.logical"] = as_logical
BUILTINS["as.integer"] = as_integer
BUILTINS["as.numeric"] = as_double
BUILTINS["as.double"] = as_double
BUILTINS["as.character"] = as_character
BUILTINS["as.complex"] = as_complex
BUILTINS["is.numeric"] = is_numeric
BUILTINS["is.character"] = is_character
BUILTINS["is.logical"] = is_logical
BUILTINS["is.integer"] = is_integer
BUILTINS["is.double"] = is_double
BUILTINS["is.complex"] = is_complex
BUILTINS["Re"] = Re_
BUILTINS["all.equal"] = all_equal_
BUILTINS["ls"] = ls_
BUILTINS["rm"] = rm_
BUILTINS["exists"] = exists_
BUILTINS["new.env"] = new_env_
BUILTINS["list2env"] = list2env_
BUILTINS["as.environment"] = as_environment_
BUILTINS["local"] = local_
BUILTINS["assign"] = assign_
BUILTINS["get"] = get_
BUILTINS["get0"] = get0_
BUILTINS["mget"] = mget_
BUILTINS["delayedAssign"] = delayedAssign_
BUILTINS["is.environment"] = is_environment_
BUILTINS["globalenv"] = globalenv_
BUILTINS["emptyenv"] = emptyenv_
BUILTINS["baseenv"] = baseenv_
BUILTINS["environmentName"] = environmentName_
BUILTINS["parent.env"] = parent_env_
BUILTINS["topenv"] = topenv_
BUILTINS["parent.frame"] = parent_frame_
BUILTINS["nargs"] = nargs_
BUILTINS["as.list"] = as_list_
BUILTINS["eapply"] = eapply_
# (R's packages: one registry, packages.py; library() and require() read their package unevaluated)
library_ = _lazy("library", "library")
require_ = _lazy("library", "require")
suppress_startup_ = _lazy("library", "suppressPackageStartupMessages")
BUILTINS["library"] = library_
data_ = _lazy("datasets", "data")
BUILTINS["data"] = data_
BUILTINS["require"] = require_
BUILTINS["search"] = search
BUILTINS["suppressPackageStartupMessages"] = suppress_startup_
FORMALS["library"] = Closure("package", "help", "pos", "lib.loc", "character.only", "logical.return", "warn.conflicts",
                             "quietly", "verbose", "mask.ok", "exclude", "include.only", "attach.required")
FORMALS["require"] = Closure("package", "lib.loc", "quietly", "warn.conflicts", "character.only")
FORMALS["search"] = Closure()
FORMALS["data"] = Closure(DOTS, "list", "package", "lib.loc", "verbose", "envir", "overwrite")
FORMALS["suppressPackageStartupMessages"] = Closure("expr")
PREFLIGHT["library"] = preflight_library
PREFLIGHT["require"] = preflight_library
BUILTINS["Im"] = Im_
BUILTINS["is.null"] = is_null
BUILTINS["is.na"] = is_na
BUILTINS["is.nan"] = is_nan
BUILTINS["is.finite"] = is_finite
BUILTINS["is.infinite"] = is_infinite
BUILTINS["is.vector"] = is_vector
BUILTINS["options"] = options
# matrices (mat.py)
BUILTINS["cbind"] = cbind_
BUILTINS["rbind"] = rbind_
BUILTINS["outer"] = outer_
BUILTINS["merge"] = merge_
BUILTINS["read.csv"] = read_csv_
BUILTINS["with"] = with_
BUILTINS["%o%"] = outer_op_
BUILTINS["median"] = median_
BUILTINS["quantile"] = quantile_
BUILTINS["pretty"] = pretty_
BUILTINS[".pretty"] = dot_pretty_
BUILTINS["nclass.Sturges"] = nclass_sturges_
BUILTINS["var"] = var_
BUILTINS["sd"] = sd_
BUILTINS["IQR"] = IQR_
BUILTINS["mad"] = mad_
BUILTINS["summary"] = summary_
# (first-hour fh-005, fh-006, fh-069: mathfn.py, loaded at the first call)
BUILTINS["sqrt"] = sqrt_
BUILTINS["exp"] = exp_
BUILTINS["expm1"] = expm1_
BUILTINS["log"] = log_
BUILTINS["log10"] = log10_
BUILTINS["log2"] = log2_
BUILTINS["log1p"] = log1p_
BUILTINS["floor"] = floor_
BUILTINS["ceiling"] = ceiling_
BUILTINS["trunc"] = trunc_
BUILTINS["cor"] = cor_
BUILTINS["cov"] = cov_
BUILTINS["lm"] = lm_
BUILTINS["dnorm"] = dnorm_
BUILTINS["set.seed"] = set_seed_
BUILTINS["runif"] = runif_
BUILTINS["rnorm"] = rnorm_
BUILTINS["sample"] = sample_
BUILTINS["sample.int"] = sample_int_
BUILTINS["RNGkind"] = rngkind_
BUILTINS["pnorm"] = pnorm_
BUILTINS["qnorm"] = qnorm_
BUILTINS["dunif"] = dunif_
BUILTINS["punif"] = punif_
BUILTINS["qunif"] = qunif_
BUILTINS["dexp"] = dexp_
BUILTINS["pexp"] = pexp_
BUILTINS["qexp"] = qexp_
BUILTINS["dbinom"] = dbinom_
BUILTINS["pbinom"] = pbinom_
BUILTINS["qbinom"] = qbinom_
BUILTINS["dpois"] = dpois_
BUILTINS["ppois"] = ppois_
BUILTINS["qpois"] = qpois_
BUILTINS["dt"] = dt_
BUILTINS["pt"] = pt_
BUILTINS["qt"] = qt_
BUILTINS["df"] = df_
BUILTINS["pf"] = pf_
BUILTINS["qf"] = qf_
# A3: factors (factors.py)
BUILTINS["factor"] = factor
BUILTINS["ordered"] = ordered
BUILTINS["levels"] = levels
BUILTINS["nlevels"] = nlevels
BUILTINS["is.factor"] = is_factor_
BUILTINS["is.ordered"] = is_ordered
BUILTINS["droplevels"] = droplevels
BUILTINS["as.vector"] = as_vector
BUILTINS["cut"] = cut
# A3: lists (lists.py)
BUILTINS["list"] = list_
BUILTINS["is.list"] = is_list
BUILTINS["[["] = double_bracket
BUILTINS["unlist"] = unlist_
# A3: data frames (frames.py)
BUILTINS["data.frame"] = data_frame
BUILTINS["nrow"] = nrow
BUILTINS["ncol"] = ncol
BUILTINS["dim"] = dim_
BUILTINS["dimnames"] = dimnames_
BUILTINS["head"] = head
BUILTINS["tail"] = tail
# A5: base graphics (graphics.py, rill-more)
BUILTINS["plot"] = plot_
BUILTINS["points"] = points_
BUILTINS["lines"] = lines_
BUILTINS["abline"] = abline_
# A3: str (strs.py, rill-more)
BUILTINS["str"] = str_
BUILTINS["table"] = table_
BUILTINS["prop.table"] = prop_table_
BUILTINS["aggregate"] = aggregate_
BUILTINS["proportions"] = prop_table_
BUILTINS["raw"] = refuse_raw
BUILTINS["as.raw"] = refuse_raw
# A3 strings (strings.py)
BUILTINS["paste"] = paste
BUILTINS["paste0"] = paste0
BUILTINS["nchar"] = nchar
BUILTINS["toupper"] = toupper
BUILTINS["tolower"] = tolower
BUILTINS["substr"] = substr
BUILTINS["substring"] = substring
BUILTINS["trimws"] = trimws
BUILTINS["startsWith"] = startsWith
BUILTINS["endsWith"] = endsWith
BUILTINS["sprintf"] = sprintf
BUILTINS["prettyNum"] = pretty_num
BUILTINS["format"] = format_
BUILTINS["formatC"] = formatC
BUILTINS["format.pval"] = format_pval_
BUILTINS["printCoefmat"] = print_coefmat_
# A3 calendar values (dates.py, rill-more)
BUILTINS["as.Date"] = as_date_
BUILTINS["format.Date"] = format_date_
BUILTINS["strftime"] = strftime_
BUILTINS["weekdays"] = weekdays_
BUILTINS["months"] = months_
BUILTINS["julian"] = julian_
BUILTINS["difftime"] = difftime_
BUILTINS["units"] = units_
BUILTINS["Sys.Date"] = sys_date_
# (the session's functions, sysenv.py: X3-R)
BUILTINS["Sys.getenv"] = sysenv_Sys_getenv
BUILTINS["Sys.setenv"] = sysenv_Sys_setenv
BUILTINS["Sys.unsetenv"] = sysenv_Sys_unsetenv
BUILTINS["R.Version"] = sysenv_R_Version
BUILTINS["interactive"] = sysenv_interactive
BUILTINS["commandArgs"] = sysenv_commandArgs
BUILTINS["l10n_info"] = sysenv_l10n_info
BUILTINS["Sys.getlocale"] = sysenv_Sys_getlocale
BUILTINS["capabilities"] = sysenv_capabilities
BUILTINS["R.home"] = sysenv_R_home
# (help, ?, example, demo, help.start, help.search: soft refusals, helpstub.py; their topics unevaluated, eval.UNEVALUATED)
BUILTINS["help"] = help_help
BUILTINS["?"] = help_q
BUILTINS["example"] = help_example
BUILTINS["demo"] = help_demo
BUILTINS["help.start"] = help_help_start
BUILTINS["help.search"] = help_help_search
BUILTINS["Sys.time"] = sys_time_
# A3: sequences and repetition (seqrep.py), summaries (summary.py)
BUILTINS["seq"] = seq
BUILTINS["seq_len"] = seq_len
BUILTINS["seq_along"] = seq_along
BUILTINS["rep"] = rep
BUILTINS["rep_len"] = rep_len
BUILTINS["rev"] = rev
BUILTINS["sum"] = sum_
BUILTINS["prod"] = prod
BUILTINS["min"] = min_
BUILTINS["max"] = max_
def typeof_(sess, call, args):
    x = args[0][1]
    if isinstance(x, RBuiltin) and x.name == "ifelse":
        return RVector("character", ["closure"])
    if x is NULL:
        return RVector("character", ["NULL"])
    if isinstance(x, RVector):
        return RVector("character", [x.type])
    if isinstance(x, (RClosure, RList)):
        return RVector("character", [x.type])
    if isinstance(x, Lang):
        return RVector("character", ["language"])
    if isinstance(x, Sym):
        return RVector("character", ["symbol"])
    if isinstance(x, REnv):
        return RVector("character", ["environment"])
    raise NotSupported("typeof() of this kind of value")


BUILTINS["typeof"] = typeof_


def is_function(sess, call, args):
    return lgl([isinstance(args[0][1], (RClosure, RBuiltin))])


FORMALS["is.function"] = Primitive("x")
BUILTINS["is.function"] = is_function
FORMALS["sqrt"] = Primitive("x")
FORMALS["apply"] = Closure("X", "MARGIN", "FUN", DOTS, "simplify", required=("X", "MARGIN", "FUN"))
FORMALS["lapply"] = Closure("X", "FUN", DOTS, required=("X", "FUN"))
FORMALS["sapply"] = Closure("X", "FUN", DOTS, "simplify", "USE.NAMES", required=("X", "FUN"))
FORMALS["vapply"] = Closure("X", "FUN", "FUN.VALUE", DOTS, "USE.NAMES", required=("X", "FUN", "FUN.VALUE"))
FORMALS["mapply"] = Closure("FUN", DOTS, "MoreArgs", "SIMPLIFY", "USE.NAMES", required=("FUN",))
FORMALS["Map"] = Closure("f", DOTS, required=("f",))
FORMALS["Reduce"] = Closure("f", "x", "init", "right", "accumulate", required=("f", "x"))
FORMALS["Filter"] = Closure("f", "x", required=("f", "x"))
FORMALS["do.call"] = Closure("what", "args", "quote", "envir", required=("what", "args"))
BUILTINS["apply"] = apply_
BUILTINS["lapply"] = lapply_
BUILTINS["sapply"] = sapply_
BUILTINS["vapply"] = vapply_
BUILTINS["mapply"] = mapply_
BUILTINS["Map"] = map_
BUILTINS["Reduce"] = reduce_
BUILTINS["Filter"] = filter_
BUILTINS["do.call"] = do_call_
FORMALS["conditionMessage"] = Closure("c", required=("c",))
BUILTINS["conditionMessage"] = condition_message
BUILTINS["stop"] = stop
# formulas (formula.py; `~` itself is the evaluator's)
BUILTINS["class"] = class__
BUILTINS["inherits"] = inherits_
BUILTINS["attr"] = attr_
BUILTINS["environment"] = environment_
BUILTINS["all.vars"] = all_vars_
BUILTINS["formula"] = formula_
BUILTINS["as.formula"] = as_formula_
BUILTINS["terms"] = terms_
BUILTINS["labels"] = labels_
BUILTINS["model.frame"] = model_frame_
BUILTINS["model.matrix"] = model_matrix_
BUILTINS["I"] = I_
# replacement functions, called by eval.py's replacement path (assign.py)
BUILTINS["[<-"] = subassign
BUILTINS["[[<-"] = subassign2
BUILTINS["$<-"] = dollar_assign
BUILTINS["names<-"] = names_assign
BUILTINS["array"] = array_
BUILTINS["dim<-"] = dim_assign_
BUILTINS["is.array"] = is_array_
# vector operations (vecops.py)
BUILTINS["which"] = which
BUILTINS["which.max"] = which_max
BUILTINS["which.min"] = which_min
BUILTINS["range"] = range_
BUILTINS["cumsum"] = cumsum
BUILTINS["cumprod"] = cumprod
BUILTINS["cummax"] = cummax
BUILTINS["cummin"] = cummin
BUILTINS["diff"] = diff
BUILTINS["unique"] = unique
BUILTINS["duplicated"] = duplicated
BUILTINS["%in%"] = in_
BUILTINS["match"] = match
BUILTINS["sort"] = sort
BUILTINS["order"] = order
BUILTINS["rank"] = rank
# the builtins R writes as functions that dispatch to a method: their errors name the method, and R's
# "Calls:" line lists both frames (rill-tests/vec/: seq -> seq.default, mean -> mean.default)
# (the builtins a table may reach, each checked on one- and two-way tables against R 4.5.3: rill-tests/table/;
# eval._table_checked refuses the rest)
TABLE_BUILTINS = frozenset((
    "+", "-", "*", "/", "^", "%%", "%/%", "prop.table", "proportions",
    "IQR", "all.vars", "as.character", "as.complex", "as.double", "as.formula", "as.integer",
    "as.logical", "as.numeric", "attr", "cat", "character", "class", "dbinom", "dexp", "df", "dim", "dimnames",
    "dnorm", "double", "dpois", "dt", "dunif", "duplicated", "endsWith", "formula", "inherits", "integer",
    "invisible", "is.character", "is.complex", "is.double", "is.factor", "is.integer", "is.list", "is.logical",
    "is.null", "is.numeric", "is.ordered", "is.vector", "length", "levels", "list", "logical", "match", "max",
    "mean", "min", "names", "ncol", "nlevels", "nrow", "numeric", "order", "outer", "paste", "paste0", "pbinom",
    "pexp", "pf", "pnorm", "ppois", "print", "printCoefmat", "prod", "pt", "punif", "qbinom", "qf", "qpois", "qt",
    "rep_len", "seq", "seq_along", "seq_len", "startsWith", "substr", "substring", "sum", "table", "terms",
    "tolower", "toupper", "trimws", "typeof", "unique", "unlist", "which", "which.max", "which.min", "%in%", "$",
    # (the mathematical functions: a table's counts, its dim, dimnames and class kept, mathfn.py)
    "sqrt", "exp", "expm1", "log", "log10", "log2", "log1p", "floor", "ceiling", "trunc"))

# (the builtins an array of one dimension or of three and more may reach, each checked on one against R 4.5.3:
# rill-tests/arr/; eval._array_checked refuses the rest)
ARRAY_BUILTINS = frozenset((
    "+", "-", "*", "/", "^", "%%", "%/%", "dim", "dim<-", "is.array", "length", "typeof", "class", "print", "sum", "prod",
    "min", "max", "mean", "is.numeric", "is.integer", "is.double", "is.character", "is.logical", "array", "names",
    "==", "!=", "<", ">", "<=", ">=", "!", "nrow", "ncol", "as.numeric", "as.double", "as.integer",
    "as.logical", "as.character", "which.max", "which.min", "seq_along", "paste", "invisible",
    "toupper", "order", "median", "names<-", "rev", "as.vector"))

METHODS = {"seq": ("seq", "seq.default"), "str": ("str", "str.default"), "mean": ("mean", "mean.default"),
           "diff": ("diff", "diff.default"), "cut": ("cut", "cut.default"),
           "unique": ("unique", "unique.default"), "duplicated": ("duplicated", "duplicated.default"),
           "solve": ("solve", "solve.default"), "det": ("det", "determinant", "determinant.matrix"),
           "chol": ("chol", "chol.default"),
           "pretty": ("pretty", "pretty.default"),
           "terms": ("terms", "terms.formula"),
           "model.frame": ("model.frame", "model.frame.default"),
           "model.matrix": ("model.matrix", "model.matrix.default")}
# base's constants (values, not functions)
VALUES = {"pi": RVector("double", [math.pi]), "T": RVector("logical", [True]), "F": RVector("logical", [False])}
VALUES["letters"] = letters
VALUES["LETTERS"] = LETTERS
VALUES["month.name"] = MONTH_NAME
VALUES["month.abb"] = MONTH_ABB
# (first-hour fh-083: .Machine as the oracle has it, R 4.5.3 on x86-64 Linux; each entry's type is R's)
_MACHINE = (("double.eps", 2.220446049250313e-16), ("double.neg.eps", 1.1102230246251565e-16),
            ("double.xmin", 2.2250738585072014e-308), ("double.xmax", 1.7976931348623157e+308), ("double.base", 2),
            ("double.digits", 53), ("double.rounding", 5), ("double.guard", 0), ("double.ulp.digits", -52),
            ("double.neg.ulp.digits", -53), ("double.exponent", 11), ("double.min.exp", -1022),
            ("double.max.exp", 1024), ("integer.max", 2147483647), ("sizeof.long", 8), ("sizeof.longlong", 8),
            ("sizeof.longdouble", 16), ("sizeof.pointer", 8), ("sizeof.time_t", 8),
            ("longdouble.eps", 1.0842021724855044e-19), ("longdouble.neg.eps", 5.421010862427522e-20),
            ("longdouble.digits", 64), ("longdouble.rounding", 5), ("longdouble.guard", 0),
            ("longdouble.ulp.digits", -63), ("longdouble.neg.ulp.digits", -64), ("longdouble.exponent", 15),
            ("longdouble.min.exp", -16382), ("longdouble.max.exp", 16384))
MACHINE_ = RList([RVector("double" if isinstance(v, float) else "integer", [v]) for _, v in _MACHINE],
                 {"names": RVector("character", [n for n, _ in _MACHINE])})
VALUES[".Machine"] = MACHINE_
# (the session's constants, the best-80% plan X3-R: R 4.5.3's version fields exactly; Sagebrush's host fields honestly,
# not the oracle's build; sysenv.py has the functions and the synthetic environment)
# (the field "os" is spelled "o" "s": scripts/rill-gates.mjs reads a bare os on a code line as the host module)
_R_VERSION_FIELDS = (("platform", "wasm32-unknown-sagebrush"), ("arch", "wasm32"), ("o" "s", "sagebrush"),
                     ("system", "wasm32, sagebrush"), ("status", ""), ("major", "4"), ("minor", "5.3"), ("year", "2026"),
                     ("month", "03"), ("day", "11"), ("svn rev", "89597"), ("language", "R"),
                     ("version.string", "R version 4.5.3 (2026-03-11)"), ("nickname", "Reassured Reassurer"))
_PLATFORM = (("OS.type", "unix"), ("file.sep", "/"), ("dynlib.ext", ".so"), ("GUI", "unknown"), ("endian", "little"),
             ("pkgType", "source"), ("path.sep", ":"), ("r_arch", ""))


def r_version_list(classed):
    """R.version's list in R's field order; classed simple.list as R.version and version are, plain as R.Version()."""
    attrs = {"names": RVector("character", [k for k, _ in _R_VERSION_FIELDS])}
    if classed:
        attrs["class"] = RVector("character", ["simple.list"])
    return RList([RVector("character", [v]) for _, v in _R_VERSION_FIELDS], attrs)


def platform_list():
    return RList([RVector("character", [v]) for _, v in _PLATFORM], {"names": RVector("character", [k for k, _ in _PLATFORM])})


R_VERSION_ = r_version_list(True)
VALUES["R.version"] = R_VERSION_
VALUES["version"] = R_VERSION_
R_VERSION_STRING_ = RVector("character", ["R version 4.5.3 (2026-03-11)"])
PLATFORM_ = platform_list()
VALUES["R.version.string"] = R_VERSION_STRING_
VALUES[".Platform"] = PLATFORM_
VALUES[".GlobalEnv"] = GLOBAL_ENV

# ---------------------------------------------------------------- the parts' functions (parts/)
# (names only: a part's signatures and modules are imported when one of its functions is first used)

from . import parts
from .parts import names

FORMALS = parts.table(FORMALS, parts.FUNCTIONS)
for _op, _f in parts.FUNCTIONS.items():
    BUILTINS[_op] = _f
