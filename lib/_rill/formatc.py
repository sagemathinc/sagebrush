"""formatC(x, digits, width, format, flag, mode, ...): numbers written one by one as C writes them, strings padded to a
common width (R 4.5.3's help page formatC; rill-tests/print/test_901 to 905, rill-tests/str/).

The arguments are looked at in the order in which R complains about them, then x takes one of two ways: _texts() pads
strings, _vector() puts together numbers, each written by _parts()."""

import math
import re

from . import mem
from .access import _parse_number, _shape, _to
from .collate import compare
from .eval import NotSupported, RError, _condition, plain_error
from .factors import is_factor
from .strings import CHAR_BYTES, _arg, _built, _columns, _padded
from .values import MISSING, NULL, RList, RVector, Sym
from .vecops import _match_arg

INT_MAX = 2147483647
FORMS = ("d", "f", "e", "E", "g", "G", "fg")
C_DIGITS = 6  # C's precision where none is given (POSIX fprintf), and formatC's below 0 (its help page)

# "fg" reads a number from its 17 significant digits, a whole number of 10^16 to 10^17.
# Short of a power of ten by up to 2.3e-12 of it, a number counts to that power's decade: 1e13 less 2.29e-12 of it is
# "9999999999977.1" with 3 digits, less 2.32e-12 it is rounded up to "10000000000000" (fc-fg-near). Between 1e-31 and
# 1e31 the change was always seen between 2.302e-12 and 2.305e-12 (h2-almost-ten), for other powers up to 2.43e-12, with
# no plain bound that fits all: numbers in these strips are refused where it matters (dec-fg-almost-edge).
ALMOST_TEN = 10 ** 17 - 230000
NOT_ALMOST, NOT_ALMOST_FAR = 10 ** 17 - 231000, 10 ** 17 - 245000
# A number short of a tie by less than 1e-12 of its leading digit is rounded up with it: 999.95 less 0.98e-13 of 1000 is
# "1000" with 4 digits, less 1.03e-13 it is "999.9" (fc-fg-tie). From 0.998e-12 to 1.003e-12 it goes either way.
TIE_SLACK, TIE_SLACK_MOST = 9980, 10030
_EDGE = 'formatC(format = "fg") of a number this close to where R starts to round up'
_ZERO = 'formatC(format = "fg", digits = 0) of a number that R shows with wrong digits'


# ---------------------------------------------------------------- one number

def _parts(v, form, digits, width, flag):
    """The finite number v as [blanks before, sign, whole digits, point, decimals, exponent, blanks after]."""
    a, sharp, places = abs(v), "#" in flag, width
    minus = math.copysign(1.0, v) < 0
    if form == "d":
        whole, point, decimals, power = str(int(a)), "", "", ""
        minus = v < 0
    else:
        if form == "fg":
            if a == 0:
                return ["", "", "0", "", "", "", ""]  # (no sign, zeros or blanks, whatever the flag: s-fg, g-zero)
            text = _fixed(a, digits, sharp, minus)
            if digits == 0 and "e" in text and (not flag and abs(width) < 3 + minus or
                                                flag == "#" and minus and abs(width) < 5):
                # (cut short: 9.6 is "1e+0" to width 2, -9.6 to width 3, and with the flag "#" alone "-1.e+0" to width
                # 4. Whole from the next width on, and with any other flag, "##" too: dec-fg-zero-cut)
                raise NotSupported(_ZERO)
            if a < 1e-4:
                places = 0  # (not padded: 0.0001 is at width 16, the double below it isn't, u-fg-pad)
        elif form in "gG":
            text = _general(a, digits, sharp, form)
        else:
            text = "%%%s.%d%s" % ("#" if sharp else "", digits, form) % a
        cut = max(text.find("e"), text.find("E"))
        mantissa, power = (text, "") if cut < 0 else (text[:cut], text[cut:])
        whole, point, decimals = mantissa.partition(".")
    # (POSIX: "+" goes before " ")
    sign = "-" if minus else "+" if "+" in flag else " " if " " in flag else ""
    size = len(sign) + len(whole) + len(point) + len(decimals) + len(power)
    if form == "d" and digits == 0 and size > 10 and abs(width) < 9:
        # (R leaves the last digit out: -1234567890L is "-123456789" to width 8, whole from 9 on, fuzz-16043-*)
        raise NotSupported("formatC(digits = 0) of an integer longer than 10 characters")
    fill = max(0, abs(places) - size)
    before = after = ""
    if width >= 0 and "-" not in flag:
        if "0" in flag:
            whole = "0" * fill + whole
        else:
            before = " " * fill
    elif "0" in flag and "-" not in flag and point and not power:
        # (a width below 0 with "0": R writes zeros behind any number, "-2000000" for -2 to width -8, w-neg-flag. Only
        # decimals can take them without changing the number, "1.500000"; the others get blanks)
        decimals += "0" * fill
    else:
        after = " " * fill
    return [before, sign, whole, point, decimals, power, after]


def _general(a, digits, sharp, form):
    """a as C's %g or %G has it."""
    p = max(digits, 1)  # (POSIX: a precision of 0 is 1)
    text = "%%%s.%d%s" % ("#" if sharp else "", p, form) % a
    if sharp and text.lower().endswith("e+%02d" % p) and a < 10.0 ** p:
        # (rounded up to 10^p from below, "#" keeps no zeros: 999.6 with 3 digits is "1.e+03", while 9996 is
        # "1.00e+04" and 99.96 "100.", e-hash-carry-more)
        text = "1." + text[-4:]
    return text


def _fixed(a, digits, sharp, minus):
    """a > 0 in format "fg": fixed notation with at least `digits` significant digits, zeros at the end only with "#".
    digits = 0 is 1 digit where R shows the same, and refused elsewhere (fg-digits-0, u-fg-01)."""
    head, x = ("%.16e" % a).split("e")
    m, x = int(head[0] + head[2:]), int(x)
    text = _decade(a, m, x, m >= ALMOST_TEN, digits, sharp, minus)
    if (NOT_ALMOST if abs(x + 1) < 32 else NOT_ALMOST_FAR) < m < ALMOST_TEN \
            and text != _decade(a, m, x, True, digits, sharp, minus):
        raise NotSupported(_EDGE)
    return text


def _decade(a, m, x, almost, digits, sharp, minus):
    """_fixed() for a = m * 10^(x - 16), counted to the next decade if `almost`."""
    p = max(digits, 1)
    if almost:
        x += 1
    if a < 1e-4:
        # (as many decimals as reach the last digit of a's own decade: 0.00009996 with 3 digits and "#" is "0.0001000",
        # fc-fg-small-hash; numbers almost 0.0001 stay below it, "0.0001000" too, fc-fg-near)
        places = p - 1 - min(x, -5)
        text = "%.*f" % (places, a)
        if digits == 0 and (sharp or float("%.*f" % (places - 1, a)) != float(text)):
            raise NotSupported(_ZERO)  # (R has a decimal less: "0." for 0.000012345)
        return text if sharp else text.rstrip("0")
    if x >= 1 and not almost:
        # (rounded up to the next power of ten: 99.4 with 1 digit is "100", 94.9 "95", e-fg-power)
        tie = 10 ** 17 - 10 ** 17 // (2 * 10 ** p)
        if tie - TIE_SLACK_MOST < m < tie - TIE_SLACK:
            raise NotSupported(_EDGE)
        if m >= tie - TIE_SLACK:
            if minus:
                raise NotSupported('formatC(format = "fg") of a negative number that rounds up to a power of ten, '
                                   "where R loses the sign")
            # (the double nearest to it; from 1e23 on R shows a double beside that for some, e-fg-1e24)
            x += 1
            a = float("1e%d" % x)
        elif digits == 0 and m >= 10 ** 17 // 2 - TIE_SLACK_MOST:
            raise NotSupported(_ZERO)  # (R shows 55 as "100")
    # (from 10 on at least all whole digits; below, just the digits asked for, so 9.5 with 1 digit is "1e+01",
    # fg-round-up)
    return _general(a, max(p, x + 1), sharp, "g")


def _length_bound(v, form, digits, width):
    """No text of v is longer than this (to reserve its storage)."""
    if v is None or v != v or abs(v) == math.inf:
        return max(4, abs(width))
    tens = math.frexp(v)[1] * 0.30103  # (log10(2))
    size = 12
    if form == "f":
        size = max(tens, 1) + digits + 5
    elif form == "fg":
        size = max(tens, digits) + 9 if tens > -3 else digits - tens + 9
    elif form != "d":
        size = digits + 12
    return max(int(size), abs(width))


# ---------------------------------------------------------------- the arguments

def _truth_of(v, what, sess, against=1):
    """The one element of an argument that R tests in a condition; its errors for none, several and NA. against: how
    many values each of several elements is compared with, whose recycling warns first (m-vec)."""
    if not isinstance(v, (RVector, RList)):
        raise NotSupported("formatC(%s =) of this kind of value" % what)
    n = len(v.data)
    if n == 0:
        raise plain_error("argument is of length zero")
    if n > 1:
        if max(n, against) % min(n, against):
            sess.warn("longer object length is not a multiple of shorter object length")
        raise plain_error("the condition has length > 1")
    if isinstance(v, RVector) and (v.data[0] is None or v.data[0] != v.data[0]):
        raise plain_error("missing value where TRUE/FALSE needed")
    return v.data[0]


def _as_word(v, what):
    """The text of a one-element argument, whatever its kind (factor("0"), list("0") and the number 0 are "0",
    e-flag-kinds), or None for a value that is no text of use."""
    if isinstance(v, Sym):
        return v.name
    if isinstance(v, RList):
        v = v.data[0]
        if not isinstance(v, RVector) or len(v.data) != 1:
            return None
    if not isinstance(v, RVector):
        raise NotSupported("formatC(%s =) of this kind of value" % what)
    e = v.data[0]
    if v.attrs and "levels" in v.attrs:
        from .factors import labels_of
        return labels_of(v)[0]
    if v.type == "character":
        return e
    # (of the numbers only 0 is a flag, and none is a mode or a format)
    return "0" if v.type in ("integer", "double") and e == 0 else None


def _flag(v, call):
    if v is MISSING:
        return ""
    if v is NULL or isinstance(v, (RVector, RList)) and len(v.data) != 1:
        raise RError("'flag' must be a character string", call)
    s = _as_word(v, "flag")
    if s is None or s.strip("0+- #'I"):
        raise RError("'flag' should contain only characters from [0+- #'I]", call)
    return s


def _mode(v, sess, call):
    """mode as "double", "integer" or "character"; None if it isn't given."""
    if v is NULL or v is MISSING:
        return None
    if not isinstance(v, Sym):
        _truth_of(v, "mode", sess, against=3)
    s = _as_word(v, "mode")
    if s not in ("double", "real", "integer", "character"):
        raise RError("'mode' must be \"double\" (\"real\"), \"integer\" or \"character\"", call)
    if s in ("double", "integer") and not (isinstance(v, RVector) and v.type == "character"):
        raise plain_error("'value' must be non-null character string")  # (e-mode-list)
    return "double" if s == "real" else s


def _form(v, call):
    """format, one of FORMS or "s"; None if it isn't given."""
    if v is NULL or v is MISSING:
        return None
    if isinstance(v, (RVector, RList)):
        n = len(v.data)
        if n > 1:
            raise plain_error("'length = %d' in coercion to 'logical(1)'" % n)
        if n == 0 or isinstance(v, RVector) and v.data[0] is None:
            raise plain_error("missing value where TRUE/FALSE needed")
    s = _as_word(v, "format")
    if s != "s" and s not in FORMS:
        raise RError("'format' must be one of {\"f\",\"e\",\"E\",\"g\",\"G\", \"fg\", \"s\"}", call)
    return s


def _is_factor(v):
    return isinstance(v, RVector) and bool(v.attrs) and "levels" in v.attrs


def _compared(v, what, sess):
    """digits or width as R compares it with 0: its element, a number or a text."""
    if isinstance(v, RVector) and v.type == "complex" and len(v.data) == 1:
        raise plain_error("invalid comparison with complex values")
    if _is_factor(v):
        sess.warn("‘<’ not meaningful for factors")
        raise plain_error("missing value where TRUE/FALSE needed")
    e = _truth_of(v, what, sess)
    if isinstance(v, RList):
        raise NotSupported("formatC(%s =) of a list" % what)
    return e


def _before_zero(e):
    """Whether e is a text that sorts before "0" as R orders strings: "", " 5", "-6", ":3", not "3a" or "a"."""
    return isinstance(e, str) and compare(e, "0") < 0


def _digits(v, form, sess, call):
    """(digits as a whole number, whether it is a text that R can't calculate with)."""
    if isinstance(v, RList) and len(v.data) == 1 and isinstance(v.data[0], RVector) and len(v.data[0].data) == 1 \
            and v.data[0].type in ("integer", "double") and (v.data[0].data[0] or 0) > 0:
        return 0, True  # (f-digits-list)
    e = _compared(v, "digits", sess)
    limit = 324 if form == "f" else 50  # (the help page; u-digits-limit, f-digits-inf)
    # (a text is compared as text: "a" and "6" come after "50", "-3" and "" before "0", "3" lies between them)
    is_text = isinstance(e, str)
    if _before_zero(e) if is_text else e < 0:
        return C_DIGITS, False
    if compare(e, str(limit)) > 0 if is_text else e > limit:
        sess.warn("'digits' reduced to %d" % limit, call)
        return limit, False
    return (0, True) if is_text else (int(e), False)


def _whole(e):
    """A width as a 32-bit integer (cut toward 0; None if it isn't one) and the warning R gives with that."""
    if isinstance(e, str):
        e = _parse_number(e)
        if e is False:
            return None, "NAs introduced by coercion"
    if e is None or e != e:
        return None, None
    if abs(e) >= INT_MAX + 1:
        return None, "NAs introduced by coercion to integer range"
    return int(e), None


# ---------------------------------------------------------------- strings

def _texts(sess, call, data, attrs, width, left, behind=True):
    """Strings (None: NA) padded to the widest of them, or to `width` if that is more: in front, or behind if left or
    the width is below 0 (never for numbers with mode = "character", behind=False: e-mode-character)."""
    w, behind_too = _text_width(width, sess)
    left = left or behind_too
    n = len(data)
    # (the two lists made here are reserved with the result, before either exists)
    with mem.reserve(n, "character", (n, "list"), (n, "integer")):
        texts = ["NA" if s is None else s for s in data]
        used = [_columns(s) for s in texts]
        # (numbers get at most 999 columns, strings as many as asked for: dec-character-wide)
        w = max(w if behind else min(w, 999), max(used))
        with mem.covered(n * mem.ELEMENT_BYTES["character"]):
            held, build = _built(n, lambda i: _padded([texts[i]], w, left and behind, used=used[i]))
            with held:
                return RVector("character", build(), attrs or None)


def _text_width(width, sess):
    """The width for strings without its sign (0 if it isn't given), and whether it is a number below 0."""
    w = 0
    if width is not NULL and width is not MISSING:
        e = _compared(width, "width", sess)
        if _before_zero(e):
            raise plain_error("invalid argument to unary operator")  # (" 5", "-6", "(5", "": e-width-string-x)
        w, warning = _whole(e)
        if warning:
            sess.warn(warning)
        if w is None:
            raise plain_error("invalid 'width' argument")
        return abs(w), not isinstance(e, str) and e < 0
    return w, False


def _numbers_together(sess, call, x, width):
    """The texts format() gives the numbers x together (mode = "character": c(1.5, 100) is "  1.5" "100.0"); of complex
    ones each half is as wide as `width` ("        1+        2i" to 9, h2-complex-character)."""
    from .strings import format_
    args = [("x", RVector(x.type, x.data))]
    if x.type == "complex":
        w, _ = _text_width(width, sess)
        if w > 498:
            # (as wide as asked for up to 498, "NA" too; beyond, R stops short of it, dec-character-complex-wide)
            raise NotSupported('formatC(mode = "character") of complex values with a width over 498')
        args.append(("width", RVector("integer", [w])))
    return format_(sess, call, args).data


# ---------------------------------------------------------------- formatC

def formatC(sess, call, args):
    x = _arg(args, "x")
    attrs = getattr(x, "attrs", None) or {}
    if "class" in attrs and not isinstance(x, RVector):
        sess.warn("class of 'x' was discarded", call)
    flag = _flag(_arg(args, "flag"), call)
    if x is NULL or _length(sess, call, x) == 0:
        return RVector("character", [])
    mode, given = _mode(_arg(args, "mode"), sess, call), _arg(args, "format")
    width = _arg(args, "width")
    if not isinstance(x, RVector):
        # (with a mode R converts x before it looks at the format, h2-language-convert)
        if mode or _form(given, call) in ("d", "s"):
            raise NotSupported("formatC() of a list or a language object as numbers or strings")
        from .base import typeof_
        kind = typeof_(sess, call, [("x", x)]).data[0]
        raise plain_error("default method not implemented for type '%s'" % kind)
    if x.type not in ("logical", "integer", "double", "complex", "character"):
        raise NotSupported("formatC() of %s values" % x.type)
    if x.type == "character" and mode in (None, "character"):
        return _texts(sess, call, x.data, _shape(x, False), width, flag == "-")
    if mode == "character":
        with mem.reserve(len(x.data), "character", extra_bytes=mem.text_extra(x)):
            texts = _numbers_together(sess, call, x, width)
            return _texts(sess, call, texts, _shape(x, False), width, False, behind=False)
    return _converted(sess, call, x, mode or x.type,
                      lambda x: _numbers(sess, call, args, x, _form(given, call), width, flag, attrs))


def _numbers(sess, call, args, x, form, width, flag, attrs):
    """formatC() of x in its mode, in the format `form` (None: not given)."""
    if form == "s":
        sess.warn('coercing argument to "character" for format="s"', call)
        with mem.reserve(len(x.data), "character", extra_bytes=mem.text_extra(x)):
            texts = _to(RVector(x.type, x.data), "character", call, sess)
            return _texts(sess, call, texts, None, width, flag == "-")
    if form is None:
        form = "d" if x.type == "integer" else "g"
    return _converted(sess, call, x, "integer" if form == "d" else x.type,
                      lambda x: _sized(sess, call, args, x, form, width, flag, attrs))


def _sized(sess, call, args, x, form, width, flag, attrs):
    """formatC() of x in the type that `form` writes."""
    digits, width = _sizes(sess, call, x, form, _arg(args, "digits"), width)
    attrs = {k: a for k, a in attrs.items() if k != "class"}
    return _vector(sess, args, call, x.data, form, digits, width, flag, attrs)


def _length(sess, call, x):
    if isinstance(x, (RVector, RList)):
        return len(x.data)
    from .values import RBuiltin, RClosure
    if isinstance(x, (RClosure, RBuiltin)):
        return 1
    from .access import length_
    return length_(sess, call, [("x", x)]).data[0]


def _converted(sess, call, x, mode, rest):
    """rest(x as type mode). A converted copy is reserved together with the strings to come, before it is made, and
    stays reserved until rest() is done; the strings' share is free again for what rest() reserves for them."""
    if x.type == mode:
        return rest(x)
    n = len(x.data)
    # (16 bytes more for each: the copy is a list that grows, a place in it is 8 bytes and some to spare)
    with mem.reserve(n, "character", (n, mode), extra_bytes=16 * n):
        x = RVector(mode, _to(x, mode, call, sess), x.attrs)
        with mem.covered(n * mem.ELEMENT_BYTES["character"]):
            return rest(x)


def _sizes(sess, call, x, form, digits, width):
    """digits and width as whole numbers, their defaults filled in, after R's complaints about them and about an x
    that isn't a number, in R's order."""
    given = digits is not NULL and digits is not MISSING
    # (the help page: 2 digits for integers, 4 for others; the 2 shows only as width = 0, formatC(3L, width = 0) " 3")
    prec, stuck = _digits(digits, form, sess, call) if given else (2 if form == "d" else 4, False)
    if width is NULL or width is MISSING:
        # (the help page: 1, or digits + 1 if digits is given)
        e = w = prec + 1 if given else 1
        warning = None
    else:
        if _is_factor(width) or isinstance(width, RVector) and width.type == "complex":
            raise NotSupported("formatC(width =) of this kind of value")
        e = _compared(width, "width", sess)
        if e == 0 or e == "0":
            e = prec  # (the help page: width = 0 is width = digits; "0" too, "00" not, e-width-kinds)
        w, warning = _whole(e)
    if stuck:
        if warning:
            sess.warn(warning)
        raise plain_error("non-numeric argument to binary operator")
    if x.type == "complex" and form in ("f", "fg"):
        if warning:
            raise NotSupported("formatC() of complex values with this width")
        raise plain_error("invalid comparison with complex values")
    if w is None:
        if warning:
            sess.warn(warning)  # (R's two conversions warn one by one, w-word)
            sess.warn(warning)
        raise plain_error("cannot allocate memory block of size 16777216 Tb")
    if x.type in ("logical", "complex"):
        raise RError("unsupported type ", call)
    if w == 0:
        raise RError("width cannot be zero", call)  # (0.5 and "00" too, and digits = 0: fmtc-18312-*)
    if _before_zero(e) and not all(v is not None and math.isfinite(v) for v in x.data):
        raise plain_error("invalid argument to unary operator")  # (width = "-6" beside NA or Inf, e-words-width)
    return prec, w


# ---------------------------------------------------------------- the vector: marks, zeros, NA, NaN and Inf

# preserve.width's values (the help page); its default in formatC() is "individual"
_WIDTHS = ("common", "individual", "none")
# the widest interval recorded (mk-interval-wide: 100; e-interval-one: 60); wider ones are refused
_LONGEST_INTERVAL = 100
# with more groups of digits than this in one number R stops with an error (256 groups of 1, 2, 3 and 5 digits are good,
# one digit more is not: mk-groups-256 has the good side); refused
_MOST_GROUPS = 256
_NO_TRUTH = "missing value where TRUE/FALSE needed"
_KIND = "invalid argument type"
_KIND_ALONE = "invalid 'y' type in 'x || y'"


def _vector(sess, args, call, data, form, digits, width, flag, attrs):
    """The numbers `data` (None: NA) as a character vector. Each number is finished on its own, from the seven parts
    _parts() gives; only the words NA, NaN, Inf and preserve.width = "common" look at the others."""
    if not data:
        return RVector("character", [])     # (no attributes, no complaints: e-attributes)
    stand = _stand(args, data, flag)
    how = _Marks(sess, args, call, data)
    if stand is not None and how.big and not how.big_step:
        # (R puts marks into the words then, "N+A")
        raise NotSupported("formatC() of NA, NaN or Inf with a negative big.interval")
    # (nothing as long as the vector exists before this: one reservation for all of it)
    with mem.reserve(len(data), "character", extra_bytes=_peak(data, form, digits, width, how)):
        words = {} if stand is None else _words(data, width, stand)
        texts, grown = [], False
        for v in data:
            if _finite(v):
                parts = _parts(v, form, digits, width, flag)
                room = sum(map(len, parts))
                text = how.text(parts, room)
                grown = grown or len(text) > room
            else:
                text = words[_word(v)]
            texts.append(text)
        # "common": all as wide as the widest, once any text has more characters than it had (fc-common-grown: "1,234"
        # for "1234.00" isn't filled up, e-common-more's "1,234.5" for "1234.5" is; e-fg-small-flags: the longest
        # needn't be the one that grew); in columns (fc-common-columns)
        if how.keep == "common" and grown:
            field = max(map(_columns, texts))
            for k, text in enumerate(texts):
                texts[k] = " " * (field - _columns(text)) + text
    return RVector("character", texts, attrs or None)


def _finite(v):
    return v is not None and v == v and abs(v) != math.inf


# ---------------------------------------------------------------- NA, NaN, Inf

def _word(v):
    return "NA" if v is None else "NaN" if v != v else "Inf" if v > 0 else "-Inf"


def _stand(args, data, flag):
    """Whether the words stand left: for a negative width as given and for the flag "-" alone; "-0" or "--" leave them
    right (e-words-width, mk-words-side). None without any."""
    if all(map(_finite, data)):
        return None
    # (a width in words, "-6", is an error by now beside such a value: _sizes, e-words-width)
    given = _arg(args, "width", NULL)
    if isinstance(given, RVector) and given.type != "character" and given.data[0] < 0:
        return True
    return flag == "-"      # (list("-") and factor("-") too: h3-words-flag-kinds)


def _words(data, width, left):
    """The words for the values that aren't finite, by _word(): as wide as the longest there or the field
    (u-special-width: " NA" beside "NaN", "NA" alone)."""
    found = {_word(v) for v in data if not _finite(v)}
    field = max(abs(width), max(map(len, found)))
    return {w: w.ljust(field) if left else w.rjust(field) for w in found}


# ---------------------------------------------------------------- groups of digits

def _groups(digits, first, step, mark):
    """digits with the mark after the first `first` of them and then after every `step`, never at the end."""
    cuts = [0, *range(first, len(digits), step), len(digits)]
    return mark.join(digits[a:b] for a, b in zip(cuts, cuts[1:]))


def _from_right(digits, step, mark):
    return _groups(digits, len(digits) % step or step, step, mark)


def _after_point(decimals, exponent, step, mark):
    """The decimals and the exponent with small marks (the help page: after every small.interval decimals). With more
    digits than that in either, a full last group is closed before the exponent, whose digits are grouped as well
    (mk-closing-mark, interval 2: 1.50e+10, but 1.50_00_e+10 and 1.00_e+10_0; e-closing-mark)."""
    letters, power = exponent[:2], exponent[2:]
    if max(len(decimals), len(power)) <= step:
        return decimals + exponent
    closing = mark if exponent and decimals and len(decimals) % step == 0 else ""
    return _groups(decimals, step, step, mark) + closing + letters + _groups(power, step, step, mark)


def _dropped(tail):
    """What follows the point, for drop0trailing (the help page: trailing zeros go, and "e+00"). Recorded: a last e+00
    goes and the zeros before it stay, 1.500 (z-drop-exp); with another e nothing goes, 1.00e+100; else the zeros at
    the end, those of 1.00E+10 too, 1.00E+1. Blanks after the number stop all of it (fc-drop-left)."""
    if tail.endswith("e+00"):
        return tail[:-4]
    return tail if "e" in tail else tail.rstrip("0")


# ---------------------------------------------------------------- the arguments

def _literal(mark):
    # (the help page: a single backslash is written as two. Recorded: a backslash goes and the character after it
    # stands for itself, "a\\bc" is "abc", e-mark-text; the last one goes alone, b-mark-backslash1; before a digit
    # digits of the number come out, b-mark-group: refused)
    if any(m.group(1) and m.group(1) in "0123456789" for m in re.finditer(r"\\(.?)", mark, re.S)):
        raise NotSupported("formatC() with a backslash and a digit in a mark")
    return re.sub(r"\\(.?)", r"\1", mark, flags=re.S)


def _interval(args, name, due, call):
    """An interval: a whole number from 1; a negative one marks every digit (b-interval-neg, e-random-18) and is
    returned as 0. due: some number has digits to group there."""
    v = _arg(args, name, MISSING)
    if v is MISSING:
        return 3 if name == "big.interval" else 5       # (the help page's defaults)
    if isinstance(v, RVector) and len(v.data) == 1 and not v.attrs:
        x = v.data[0]
        if v.type == "character" and x is not None and due:
            raise RError("non-numeric argument to binary operator", call)       # (b-interval-string)
        if v.type in ("integer", "double") and x is not None and x == x and x != 0 and abs(x) <= _LONGEST_INTERVAL \
                and x == int(x):
            return max(0, int(x))
    raise NotSupported("formatC(%s = ) other than a whole number from 1 to %d" % (name, _LONGEST_INTERVAL))


def _plain_mark(v):
    """TRUE or a whole number whose text is its digits: what is recorded of marks that aren't strings is 1 and TRUE."""
    x = v.data[0]
    return not v.attrs and (v.type == "logical" and x is True
                            or v.type in ("integer", "double") and x is not None and 1 <= x < 1e5 and x == int(x))


class _Marks:
    """What a call asks for, read once in the order in which its complaints come (fc-order-drop, e-order-marks,
    e3-drop-order-marks), and the text of one number with it."""

    def __init__(self, sess, args, call, data):
        self.sess, self.call = sess, call
        self.zero, self.replace = _arg(args, "zero.print", NULL), _arg(args, "replace.zero", MISSING)
        self.zero = NULL if self.zero is MISSING else self.zero
        self.shown = None           # zero.print as text, once a zero has come up
        self.cut = False            # whether the warning about a long zero.print has been given
        self.keep = "none"
        self.big_step = self.small_step = 3
        drop = _arg(args, "drop0trailing", MISSING)
        plain = drop is MISSING or isinstance(drop, RVector) and len(drop.data) == 1 and not is_factor(drop) \
            and drop.type in ("logical", "integer", "double") and drop.data[0] is not None \
            and drop.data[0] == drop.data[0]
        self.drop = plain and drop is not MISSING and bool(drop.data[0])
        self.big, self.small, self.point = self._read_marks(args, plain and not self.drop)
        # ("when needed", the help page: a mark that isn't the default)
        self.marked = bool(self.big or self.small or self.point != ".")
        if self.marked and self.big == self.point:
            # (R names no call with this warning)
            sess.warn("'big.mark' and 'decimal.mark' are both '%s', which could be confusing" % self.big,
                      caller=False)
        if not plain:
            self._check_drop(drop)
        # (the widths are looked after with a mark or drop0trailing, not for zero.print alone: fc-common-grown,
        # mk-drop-width)
        self.changed = self.marked or self.drop or not plain
        if self.changed:
            given = _arg(args, "preserve.width", MISSING)
            try:
                self.keep = "individual" if given is MISSING else _match_arg(sess, given, _WIDTHS, "preserve.width",
                                                                             "formatC")
            except RError as e:
                raise RError(e.message, call) from None
        if self.big:
            self.big_step = _interval(args, "big.interval", any(map(_finite, data)), call)
        if self.small:
            self.small_step = _interval(args, "small.interval", any(_finite(v) and v != int(v) for v in data),
                                        call)
        if not plain:
            if not isinstance(self.big, str):
                raise NotSupported("formatC() with a big.mark that isn't a string and this drop0trailing")
            self.drop = _condition(drop, call)
        if isinstance(self.big, str):
            self.big = _literal(self.big)
        self.small = _literal(self.small)
        if self.drop and "e+" in self.small:
            # (the mark reads as an exponent, "1.50e+0000e+000" becomes "1.50e+0000": h3-small-mark-e00)
            raise NotSupported('formatC(drop0trailing = TRUE) with "e+" in small.mark')

    def _read_marks(self, args, drop_off):
        """The three marks as given. One that is NULL, empty, NA or longer than one is an error of its own only
        beside no other of these arguments (b-mark-null, b-mark-vec); beside others what comes first isn't recorded."""
        marks, wrong, odd, alone = [], [], [], drop_off and self.zero is NULL
        for name, default in (("big.mark", ""), ("small.mark", ""), ("decimal.mark", self.sess.options["OutDec"])):
            v = _arg(args, name, MISSING)
            if v is MISSING:
                v = RVector("character", [default])
            n = 0 if v is NULL else len(v.data) if isinstance(v, RVector) and not is_factor(v) else None
            if n == 0 or n == 1 and v.data[0] is None and v.type in ("logical", "character"):
                wrong.append(_NO_TRUTH)
            elif n and n > 1 and v.type == "character":
                wrong.append("'length = %d' in coercion to 'logical(1)'" % n)
            elif n == 1 and v.type == "character":
                marks.append(v.data[0])
            elif n == 1 and name == "big.mark" and v.type in ("logical", "integer", "double") \
                    and v.data[0] is not None:
                odd.append(name)
                marks.append(v)     # (an error where a mark is due, no matter otherwise: e-mark-text)
            elif n == 1 and name != "big.mark" and _plain_mark(v):
                # (written as as.character() has it: b-mark-num, b-mark-true, b-decimal-num)
                odd.append(name)
                marks.append("TRUE" if v.type == "logical" else str(int(v.data[0])))
            else:
                raise NotSupported("formatC(%s = ) other than a string" % name)
            # (beside a mark other than the default, decimal.mark = "" and big.mark = "." too, no case settles it)
            alone = alone and (v is NULL or v.data[:1] in ([], [None], [default]) or len(v.data) > 1)
        if not wrong:
            if len(odd) > 1 or odd and "" not in marks[:1] and "decimal.mark" in odd:
                raise NotSupported("formatC(decimal.mark = ) other than a string beside big.mark or small.mark")
            return marks
        if len(wrong) == 1 and alone:
            raise RError(wrong[0], self.call)
        raise NotSupported("formatC() with a mark that isn't one string beside other marks")

    def _check_drop(self, drop):
        """The complaints about drop0trailing that come before those about preserve.width: they depend on whether
        marks, zero.print, neither or both are there (fc-order-drop); the others are _condition()'s, later."""
        beside = self.marked + (self.zero is not NULL)
        if isinstance(drop, RVector) and drop.type in ("raw", "complex") or is_factor(drop) and beside \
                or not (drop is NULL or isinstance(drop, (RVector, RList))):
            raise NotSupported("formatC(drop0trailing = ) of this kind")
        if beside == 2:
            return
        n = 0 if drop is NULL else len(drop.data)
        words = drop is NULL or isinstance(drop, RList) or drop.type == "character" or is_factor(drop)
        if words and (beside == 0 or n or drop is NULL):
            raise RError(_KIND if beside else _KIND_ALONE, self.call)
        if n > 1:
            raise RError("'length = %d' in coercion to 'logical(1)'" % n, self.call)
        if not self.marked:
            raise RError(_NO_TRUTH, self.call)

    # ------------------------------------------------------------ one number

    def text(self, parts, room):
        """One number's text; room: its length without marks."""
        before, sign, whole, point, decimals, exponent, after = parts
        if self.changed:
            if room > _MOST_GROUPS:
                self._check_groups(whole, decimals, exponent[2:])
            if self.big and point:
                whole = self._big(whole, "", before + sign)[0]
            elif self.big:
                whole, exponent = self._big(whole, exponent, before + sign + after)
            if point:
                tail = decimals + exponent
                if self.small:
                    if not self.small_step and " " in after:
                        raise NotSupported("formatC() with a negative small.interval and blanks after the number")
                    tail = _after_point(decimals, exponent, self.small_step or 1, self.small)
                if self.drop and not after:
                    tail = _dropped(tail)
                # (a point with nothing after it goes, one before padding stays: fc-bare-point)
                whole += (self.point if tail or after else "") + tail
                exponent = ""
            text = before + sign + whole + exponent + after
        else:
            text = "".join(parts)
        if self.zero is not NULL:
            # (the finished text decides, read as as.numeric() reads it: fc-zero-read, "0e50" is one, "0,00" not)
            read = _parse_number(text)
            if read is not False and read == 0:
                text = self._zero(text)
        if self.keep == "individual" and len(text) > room:
            # (blanks in front make room for the marks, a blank for the sign too: fmtc-17230-grouping-space)
            blanks = len(text) - len(text.lstrip(" "))
            text = text[min(blanks, len(text) - room):]
        return text

    def _check_groups(self, whole, decimals, power):
        digits = len(whole) / (self.big_step or 1) if self.big else 0
        if self.small:
            digits += math.ceil(len(decimals) / (self.small_step or 1)) + len(power)
        if math.ceil(digits) > _MOST_GROUPS:
            raise NotSupported("formatC() with more than %d groups of digits in a number" % _MOST_GROUPS)

    def _big(self, whole, exponent, around):
        """The whole digits with big marks, and an exponent that follows them without a point: its digits are
        grouped on their own (mk-exponent-groups: 1e+1,00 with interval 2)."""
        letters, power = exponent[:2], exponent[2:]
        step = self.big_step
        if not step:
            if exponent or " " in around:
                raise NotSupported("formatC() with a negative big.interval and blanks or an exponent")
            step = 1
        if max(len(whole), len(power)) <= step:
            return whole, exponent
        if not isinstance(self.big, str):
            raise RError("non-character argument", self.call)
        return _from_right(whole, step, self.big), letters + _from_right(power, step, self.big)

    def _zero(self, text):
        """The text of a zero, by zero.print and replace.zero (the help page's words on both)."""
        shown = self.shown if self.shown is not None else self._read_zero()
        if self.replace:
            return shown
        # (within the same width, from the first 0 on, or further left where it needs the room: fc-zero-room)
        if len(shown) > len(text) and not self.cut:
            self.cut = True
            self.sess.warn("'zero.print' is truncated to fit into formatted zeros; consider 'replace=TRUE'",
                           caller=False)
        start = min(text.index("0"), max(0, len(text) - len(shown)))
        return (text[:start] + shown)[:len(text)].ljust(len(text))

    def _read_zero(self):
        """zero.print and replace.zero, looked at with the first zero only (e-replace-zero-unused), in the order of
        e-zero-kinds and mk-zero-complaints."""
        z, call = self.zero, self.call
        if not isinstance(z, RVector) or z.type not in ("character", "logical"):
            raise RError("'zero.print' must be character, logical or NULL", call)
        if len(z.data) > 1:
            raise RError("'zero.print' has length > 1", call)
        if z.type == "logical":
            z = RVector("character", ["0" if _condition(z, call) else " "])      # (z-print-true, z-print-false)
        self.replace = True if self.replace is MISSING else _condition(self.replace, call)
        if not z.data:
            raise RError("replacement has length zero" if self.replace else "invalid substring arguments", call)
        if z.data[0] is None:
            raise NotSupported("formatC(zero.print = NA_character_)")
        self.shown = z.data[0]
        return self.shown


# ---------------------------------------------------------------- memory

def _peak(data, form, digits, width, how):
    """The bytes beyond the vector's elements: all characters of the texts, marks included, and the pieces of the one
    number that is being put together."""
    words = max(4, abs(width))      # ("-Inf", or the field)
    big = len(how.big) if isinstance(how.big, str) else 0
    extra = len(how.point)
    if isinstance(how.zero, RVector) and how.zero.type == "character" and how.zero.data and how.zero.data[0]:
        extra += len(how.zero.data[0])
    total = longest = 0
    for v in data:
        chars = words
        if _finite(v):
            chars = _length_bound(v, form, digits, width)
            # (a mark for each full group at most, one that closes the decimals, and those of the exponent)
            chars += (chars // (how.big_step or 1) + 1) * big + (chars // (how.small_step or 1) + 2) * len(how.small)
            chars += extra
        total += chars
        longest = max(longest, chars)
    if how.keep == "common":
        total = longest * len(data)
    # (a piece may be one digit: a string of 50 bytes and its place in a list, 64 at most)
    return CHAR_BYTES * total + 64 * longest


ENTRIES = {"formatC": formatC}
