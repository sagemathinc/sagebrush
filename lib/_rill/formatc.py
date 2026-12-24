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
from .factors import _malformed, is_factor, labels_of, levels_of
from .fmt import format_real
from .frames import is_df
from .strings import CHAR_BYTES, _arg, _built, _columns, _padded
from .values import MISSING, NULL, Lang, PartNA, RBuiltin, RClosure, RList, RVector, Sym, has_class, user_marked
from .vecops import _match_arg

INT_MAX = 2147483647
_RANGE = "NAs introduced by coercion to integer range"
_IMAGINARY = "imaginary parts discarded in coercion"
_NO_TRUTH = "missing value where TRUE/FALSE needed"
_DIMS = "dims [product %d] do not match the length of object [%d]"
_LENGTH_ZERO = "argument is of length zero"
_TOO_LONG = "the condition has length > 1"
_NO_ORDER = "‘<’ not meaningful for factors"
_NO_DATE = "character string is not in a standard unambiguous format"
_READ_HERE = ("x", "digits", "width", "format", "flag", "mode")
FORMS = ("d", "f", "e", "E", "g", "G", "fg")
NUMBER_MODES = ("double", "real", "integer")
C_DIGITS = 6  # C's precision where none is given (POSIX fprintf), and formatC's below 0 (its help page)

# "fg" reads a number from its 17 significant digits, a whole number of 10^16 to 10^17.
# Short of a power of ten by up to 2.3e-12 of it, a number counts to that power's decade: 1e13 less 2.29e-12 of it is
# "9999999999977.1" with 3 digits, less 2.32e-12 it is rounded up to "10000000000000" (fc-fg-near). Between 1e-31 and
# 1e31 the change was always seen between 2.302e-12 and 2.305e-12 (t-fg-almost-edge), for other powers up to 2.43e-12
# (t-fg-almost-edge-far), with no plain bound that fits all: numbers in these strips are refused where it matters
# (dec-fg-almost-edge).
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

def _truth_of(v, what, sess):
    """The one element of an argument that R tests in a condition; its errors for none, several and NA. digits and
    width as a list are whole numbers there."""
    if not isinstance(v, (RVector, RList)):
        raise NotSupported("formatC(%s =) of this kind of value" % what)
    data = _list_numbers(v, what, sess) if isinstance(v, RList) else v.data
    if len(data) != 1:
        raise plain_error(_TOO_LONG if data else _LENGTH_ZERO)
    if data[0] is None or data[0] != data[0]:
        raise plain_error(_NO_TRUTH)
    return data[0]


def _list_numbers(v, what, sess):
    """The elements of a list as 32-bit integers, None for NA and what has no single value, with a warning for each that
    is lost (f5-list-warnings, f5-digits-list-whole)."""
    for e in v.data:
        if not (e is NULL or isinstance(e, (RVector, RList, Sym, RClosure, RBuiltin)) or
                isinstance(e, Lang) and not getattr(e, "attrs", None)):
            raise NotSupported("formatC(%s =) of a list with this kind of value" % what)
        if not isinstance(e, (RVector, RList)) or len(e.data) > 1:  # (f6-list-kinds)
            raise plain_error("'list' object cannot be coerced to type 'integer'")  # (before any warning)
    # (64 bytes for a warning that the session keeps)
    with mem.reserve(len(v.data), "integer", (len(v.data), "list"), extra_bytes=64 * len(v.data)):
        out = [None] * len(v.data)
        for i, e in enumerate(v.data):
            whole, warning = _whole(e.data[0]) if isinstance(e, RVector) and e.data else (None, None)
            if warning:
                sess.warn(warning)
            out[i] = whole
        return out


def _one_cell(v, what, sess, ordered=True):
    """The column of a data frame's only cell; R's errors for none and several, after its warnings about factors where
    it asks for an order (f5-frame-cells)."""
    cells = sum(len(c.data) for c in v.data)
    if cells == 1:
        return v.data[0]
    for c in v.data:
        if ordered and is_factor(c) and "ordered" not in c.attrs["class"].data:
            if not cells:
                raise NotSupported("formatC(%s =) of a data frame with a factor without elements" % what)
            sess.warn(_NO_ORDER)
    raise plain_error(_TOO_LONG if cells else _LENGTH_ZERO)


def _as_word(v, what):
    """The text of a one-element argument, whatever its kind (factor("0"), list("0") and the number 0 are "0",
    e-flag-kinds), or None for a value that is no text of use."""
    if isinstance(v, Sym):
        return v.name
    if isinstance(v, RList):
        v = v.data[0]
        if isinstance(v, Sym) and what != "flag":
            return v.name  # (f6-symbol-in-list)
        if not isinstance(v, RVector) or len(v.data) != 1:
            return None
        # (labels and a class don't count in a list: list(factor("0")) is 1, f4-factor-list)
        v = RVector(v.type, v.data)
    if not isinstance(v, RVector):
        raise NotSupported("formatC(%s =) of this kind of value" % what)
    return _word_at(v, 0)


def _word_at(v, i):
    """_as_word() of element i of a vector; None for NA too. Only a factor has labels, not a value that kept its levels
    (f4-levels-only)."""
    e = v.data[i]
    if is_factor(v):
        return labels_of(v)[i]
    if v.type == "character":
        return e
    # (of the numbers only 0 is a flag, and none is a mode or a format; a date isn't its number, f4-dates)
    return "0" if v.type in ("integer", "double") and e == 0 and not _dated(v) else None


def _each_word(v):
    """_as_word() of each element of a vector or list, one by one (labels_of() reads all labels at each call)."""
    if is_factor(v):
        if _malformed(v):
            labels_of(v)  # (raises R's error)
        levels = levels_of(v)
        for code in v.data:
            yield None if code is None else levels[code - 1]
        return
    for i in range(len(v.data)):
        yield _as_word(RList([v.data[i]]), "mode") if isinstance(v, RList) else _word_at(v, i)


def _dated(v):
    if is_df(v):
        return any(_dated(c) for c in v.data)
    return has_class(v, "Date") or has_class(v, "POSIXct")


def _missing(v, i=0):
    """Whether element i of v is NA beside texts: NaN isn't, nor is an NA in a list unless it is a text
    (f4-mode-missing, f4-list-missing)."""
    e = v.data[i]
    if isinstance(v, RList):
        return isinstance(e, RVector) and e.type == "character" and e.data == [None]
    return e is None or type(e) is PartNA


def _zero_flag(v, sess):
    """Whether v's number 0 is the flag "0": a double is its text, "0e+00" from scipen = -5 down, and a number with
    a name in a list is none (f6-flag-scipen, f6-flag-named)."""
    if isinstance(v, RList):
        named = not is_df(v) and "names" in (v.data[0].attrs or {})
        v = v.data[0]
        if named and v.type in ("integer", "double"):
            return False
    return v.type != "double" or _double_as_text(0.0, sess) == "0"


def _double_as_text(e, sess):
    """The double e as R makes it a string, to compare it with one: options(scipen) counts."""
    return format_real((e,), 15, sess.options["scipen"])[0]


def _flag(v, sess, call):
    if v is MISSING:
        return ""
    if v is NULL or isinstance(v, (RVector, RList)) and len(v.data) != 1:
        raise RError("'flag' must be a character string", call)
    s = _as_word(v, "flag")
    if s == "0" and not isinstance(v, Sym) and not _zero_flag(v, sess):
        s = None
    if s is None or s.strip("0+- #'I"):
        raise RError("'flag' should contain only characters from [0+- #'I]", call)
    return s


def _mode(v, sess, call):
    """mode as "double", "integer" or "character"; None if it isn't given."""
    if v is NULL or v is MISSING:
        return None
    if is_df(v):
        s = _frame_mode(v)
    else:
        if not isinstance(v, Sym):
            _one_mode(v, sess)
        s = _as_word(v, "mode")
    if s not in ("double", "real", "integer", "character") or is_df(v) and s in ("real", "integer"):
        # (of a data frame's texts only two are read as a mode, f4-data-frame)
        raise RError("'mode' must be \"double\" (\"real\"), \"integer\" or \"character\"", call)
    if s in ("double", "integer") and not (isinstance(v, RVector) and v.type == "character"):
        raise plain_error("'value' must be non-null character string")  # (e-mode-list)
    return "double" if s == "real" else s


def _one_mode(v, sess):
    """R's errors for a mode that isn't one element without a dim. Three modes are for numbers, and the elements are
    held beside those one by one, the shorter side repeated (m-vec)."""
    if not isinstance(v, (RVector, RList)):
        raise NotSupported("formatC(mode =) of this kind of value")
    if _dated(v):
        raise plain_error(_NO_DATE)
    n = len(v.data)
    if n == 0:
        raise plain_error(_LENGTH_ZERO)
    if max(n, 3) % min(n, 3):
        for _ in range(1 + is_factor(v)):
            sess.warn("longer object length is not a multiple of shorter object length")
    if n < 3 and _has_dim(v):
        raise plain_error(_DIMS % (n, 3))  # (f4-matrix)
    if any(_missing(v, i) for i in range(n)) and not _names_a_mode(_each_word(v), n):
        # (NA is the complaint unless a mode stands in its own place, the first, second or third: f4-mode-missing)
        raise plain_error(_NO_TRUTH)
    if n > 1:
        raise plain_error(_TOO_LONG)


def _names_a_mode(words, n):
    """Whether one of n words is the mode for numbers it is held beside (g5-mode-three-names, -two-names)."""
    return any(w in NUMBER_MODES[i % 3::min(n, 3)] for i, w in enumerate(words))


def _frame_mode(v):
    """The word of a data frame as mode. Its cells, column by column, are held beside the three modes, but not repeated
    for them (f5-mode-frame-*)."""
    cells = sum(len(c.data) for c in v.data)
    if cells == 0:
        raise plain_error("subscript out of bounds" if v.data else _LENGTH_ZERO)
    if _dated(v):
        raise plain_error(_NO_DATE)
    if any(_missing(c, i) for c in v.data for i in range(len(c.data))) \
            and not _names_a_mode((w for c in v.data for w in _each_word(c)), 3):
        raise plain_error(_NO_TRUTH)
    if cells > 1:
        raise plain_error(_TOO_LONG)
    return next(_each_word(v.data[0]))


def _has_dim(v):
    return bool(v.attrs) and "dim" in v.attrs


def _form(v, call):
    """format, one of FORMS or "s"; None if it isn't given."""
    if v is NULL or v is MISSING:
        return None
    if isinstance(v, (RVector, RList)):
        if _dated(v):
            raise plain_error(_NO_DATE)
        n = sum(len(c.data) for c in v.data) if is_df(v) else len(v.data)
        if n > 1:
            raise plain_error("'length = %d' in coercion to 'logical(1)'" % n)
        if n == 0 or _missing(v.data[0] if is_df(v) else v):
            raise plain_error(_NO_TRUTH)
    s = _as_word(v, "format")
    if s != "s" and isinstance(v, (RVector, RList)) and _has_dim(v):
        raise plain_error(_DIMS % (1, 6))  # ("s" is good as a matrix, f4-matrix)
    if is_df(v):
        # (of a data frame's texts only three are read as a format, f4-data-frame; labels give odd texts)
        s = next(_each_word(v.data[0]))
        if is_factor(v.data[0]) and s in ("d", "f"):
            raise NotSupported("formatC(format =) of a data frame with a factor")
        s = s if s in ("d", "f", "s") else None
    if s != "s" and s not in FORMS:
        raise RError("'format' must be one of {\"f\",\"e\",\"E\",\"g\",\"G\", \"fg\", \"s\"}", call)
    return s


def _compared(v, what, sess):
    """digits or width as R compares it with 0: its element, a number (a factor's code) or a text."""
    if isinstance(v, RVector) and v.type == "complex" and v.data:
        raise plain_error("invalid comparison with complex values")  # (whatever its length, f4-width-complex)
    if is_factor(v):
        return _compared_factor(v, what, sess)
    if is_df(v):
        return _compared(_one_cell(v, what, sess), what, sess)
    e = _truth_of(v, what, sess)
    if isinstance(v, RList):
        raise NotSupported("formatC(%s =) of a list" % what)
    return e


def _compared_factor(v, what, sess):
    """The code of a factor that can be compared with 0: an ordered one with a level "0", and not below that
    (f4-width-ordered)."""
    if "ordered" not in v.attrs["class"].data:
        sess.warn(_NO_ORDER)
        raise plain_error(_TOO_LONG if len(v.data) > 1 else _NO_TRUTH)
    code, levels = _truth_of(v, what, sess), v.attrs["levels"].data
    if "0" not in levels:
        raise plain_error(_NO_TRUTH)
    if code > levels.index("0"):
        return code
    if what == "width":
        sess.warn("'-' is not meaningful for ordered factors")
        raise plain_error("invalid 'width' argument")
    return -1  # (digits below 0)


def _before_zero(e):
    """Whether e is a text that sorts before "0" as R orders strings: "", " 5", "-6", ":3", not "3a" or "a"."""
    return isinstance(e, str) and compare(e, "0") < 0


def _over_limit(v, form, sess):
    """The number in a list as digits is compared with its limit: converted once more, with "f" to a double
    (f5-digits-list-whole: 50.5 isn't over 50, 324.5 is over 324)."""
    e = _list_numbers(v, "digits", sess)[0]
    if form == "f":
        exact = v.data[0].data[0]
        exact = _parse_number(exact) if isinstance(exact, str) else exact
        e = exact.real if isinstance(exact, complex) else exact
    return e


def _digits(v, form, sess, call, stuck=None):
    """(digits as a whole number, what it is that R can't calculate with: "text", "frame" or None)."""
    if is_df(v):
        # (below 0 and over the limit it is as good as its cell, f5-digits-frame)
        return _digits(_one_cell(v, "digits", sess), form, sess, call, "frame")
    in_list = isinstance(v, RList)  # (compared as its whole number, then no number to calculate with: f4-digits-list)
    e = (_truth_of if in_list else _compared)(v, "digits", sess)
    limit = 324 if form == "f" else 50  # (the help page; u-digits-limit, f-digits-inf)
    # (beside a text or a level the limit is a text too: 324 is "3.24e+02" from scipen = -6 down, 50 always "50",
    # f6-digits-scipen)
    shown = _double_as_text(324.0, sess) if form == "f" else "50"
    if is_factor(v) and e > 0:
        levels = v.attrs["levels"].data
        if shown not in levels:
            raise plain_error(_NO_TRUTH)
        if e > levels.index(shown) + 1:
            sess.warn("'digits' reduced to %d" % limit, call)  # (f6-digits-ordered)
            return limit, None
        raise NotSupported("formatC(digits =) of an ordered factor with the levels 0 and %d" % limit)
    # (a text is compared as text: "a" and "6" come after "50", "-3" and "" before "0", "3" lies between them)
    is_text = isinstance(e, str)
    if _before_zero(e) if is_text else e < 0:
        return C_DIGITS, None
    if in_list:
        e = _over_limit(v, form, sess)
    if compare(e, shown) > 0 if is_text else e > limit:
        sess.warn("'digits' reduced to %d" % limit, call)
        return limit, None
    return (0, "text") if is_text or in_list else (int(e), stuck)


def _whole(e):
    """A width as a 32-bit integer (cut toward 0; None if it isn't one) and the warning R gives with that."""
    if isinstance(e, complex):
        return _cut_complex(e)
    if isinstance(e, str):
        e = _parse_number(e)
        if e is False:
            return None, "NAs introduced by coercion"
    if e is None or e != e:
        return None, None
    if abs(e) >= INT_MAX + 1:
        return None, _RANGE
    return int(e), None


def _cut_complex(z):
    """A complex number as a 32-bit integer or None, and its warning: one for a real part out of range, else one for an
    imaginary part (f4-complex-integer). 2^31 itself is NA without the first (f4-complex-edge)."""
    if z is None or z.real != z.real or z.imag != z.imag:
        return None, None
    if z.real > INT_MAX + 1 or z.real <= -INT_MAX - 1:
        return None, _RANGE
    return None if z.real == INT_MAX + 1 else int(z.real), _IMAGINARY if z.imag else None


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
        _no_minus(width, e)
        if is_df(width):
            raise plain_error("invalid 'width' argument")  # (f5-width-frame-strings)
        w, warning = _whole(e)
        if warning:
            sess.warn(warning)
        if w is None:
            raise plain_error("invalid 'width' argument")
        return abs(w), not isinstance(e, str) and e < 0
    return w, False


def _no_minus(width, e):
    """R's error for a date below 0 where it takes the width without its sign (f6-width-date)."""
    v = width.data[0] if is_df(width) else width
    if _dated(v) and e < 0:
        raise plain_error('unary - is not defined for "Date" objects' if has_class(v, "Date") else
                          'unary \'-\' is not defined for "POSIXt" objects')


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
    args = [(name, v) for name, v in args if v is not MISSING]  # (an empty argument is one left out: f6-empty)
    x = _arg(args, "x")
    if x is MISSING:
        raise RError('argument "x" is missing, with no default', call)
    for name, v in args:
        # (numbers keep an attribute of the caller's own, strings only names and dim, and the other arguments are read
        # without theirs: f4-own-attributes. Marks and a class of the caller's own, which may have methods, are refused)
        if user_marked(v) and ("class" in v.attrs or not isinstance(v, RVector) or name not in _READ_HERE):
            raise NotSupported("formatC() of a value with attributes or a class of its own")
    attrs = getattr(x, "attrs", None) or {}
    if "class" in attrs and not isinstance(x, RVector):
        sess.warn("class of 'x' was discarded", call)
    flag = _flag(_arg(args, "flag"), sess, call)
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
    given = _arg(args, "digits")
    if len(x.data) > 1 and isinstance(given, RVector) and _has_dim(given) and len(given.attrs["dim"].data) == 1 == len(given.data):
        # (R warns that one value of an array is used for all: af-formatc-digits-of-one-refused)
        raise NotSupported("formatC() with an array of one value as digits")
    digits, w = _sizes(sess, call, x, form, _arg(args, "digits"), width)
    if isinstance(width, RVector) and width.type == "complex":
        args = [(name, RVector("integer", [w]) if name == "width" else v) for name, v in args]
    attrs = {k: a for k, a in attrs.items() if k != "class"}
    return _vector(sess, args, call, x.data, form, digits, w, flag, attrs)


def _length(sess, call, x):
    if isinstance(x, (RVector, RList)):
        return len(x.data)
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
        x = RVector(mode, (_reals if x.type == "complex" else _to)(x, mode, call, sess), x.attrs)
        with mem.covered(n * mem.ELEMENT_BYTES["character"]):
            return rest(x)


def _reals(x, mode, call, sess):
    """Complex numbers as integers or doubles: their real parts, NA where either part is NA or NaN (f4-complex-*)."""
    out, warnings = [], set()
    for z in x.data:
        if mode == "integer":
            e, warning = _cut_complex(z)
        elif z is None or z.real != z.real or z.imag != z.imag:
            e = warning = None
        else:
            e, warning = z.real, _IMAGINARY if z.imag else None
        out.append(e)
        warnings.add(warning)
    for warning in (_RANGE, _IMAGINARY):
        if warning in warnings:
            sess.warn(warning)
    return out


def _sizes(sess, call, x, form, digits, width):
    """digits and width as whole numbers, their defaults filled in, after R's complaints about them and about an x
    that isn't a number, in R's order."""
    given = digits is not NULL and digits is not MISSING
    # (the help page: 2 digits for integers, 4 for others; the 2 shows only as width = 0, formatC(3L, width = 0) " 3")
    prec, stuck = _digits(digits, form, sess, call) if given else (2 if form == "d" else 4, None)
    if width is NULL or width is MISSING:
        # (the help page: 1, or digits + 1 if digits is given)
        e = w = prec + 1 if given else 1
        warning, by_kind = None, False
    else:
        # (a factor's code or a complex number is compared with 0 only beside NA, NaN and Inf: f4-width-*)
        by_kind = is_factor(width) or isinstance(width, RVector) and width.type == "complex"
        if is_df(width):
            _truth_of(_one_cell(width, "width", sess, ordered=False), "width", sess)
            raise NotSupported("formatC(width =) of a data frame")
        e = (_truth_of if by_kind else _compared)(width, "width", sess)
        if e == 0 or e == "0" or is_factor(width) and _as_word(width, "width") == "0":
            # (the help page: width = 0 is width = digits; "0" too, "00" not, e-width-kinds; a factor by its label)
            e, by_kind = prec, False
        w, warning = _whole(e)
    if stuck == "frame":
        raise NotSupported("formatC(digits =) of a data frame")  # (R pads with odd blanks, g5-digits-data-frame-*)
    if x.type == "complex" and form in ("f", "fg") and not (stuck and (width is NULL or width is MISSING)):
        # (before digits in words, unless the width is taken from them: f6-complex-words)
        if warning:
            sess.warn(warning)
        raise plain_error("invalid comparison with complex values")
    if stuck:
        if warning:
            sess.warn(warning)
        raise plain_error("non-numeric argument to binary operator")
    if warning:
        sess.warn(warning)  # (R's two conversions warn one by one, w-word, f4-width-complex)
        sess.warn(warning)
    if w is None:
        raise plain_error("cannot allocate memory block of size 16777216 Tb")
    if x.type in ("logical", "complex"):
        raise RError("unsupported type ", call)
    if w == 0:
        raise RError("width cannot be zero", call)  # (0.5 and "00" too, and digits = 0: fmtc-18312-*)
    if (by_kind or _before_zero(e) or _dated(width)) and not all(v is not None and math.isfinite(v) for v in x.data):
        _no_minus(width, e)
        if _before_zero(e):
            raise plain_error("invalid argument to unary operator")  # (width = "-6" beside NA or Inf, e-words-width)
        _compared(width, "width", sess)
    return prec, w


# ---------------------------------------------------------------- the vector: marks, zeros, NA, NaN and Inf

# preserve.width's values (the help page); its default in formatC() is "individual"
_WIDTHS = ("common", "individual", "none")
# the widest interval recorded (mk-interval-wide: 100; e-interval-one: 60); wider ones are refused
_LONGEST_INTERVAL = 100
# with more characters than this added to one number R stops with an error for preserve.width = "individual"; "common"
# and "none" have no limit (f6-added-*: marks of 1 to 4 characters); refused
_MOST_ADDED = 255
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
        texts = []
        for v in data:
            if _finite(v):
                parts = _parts(v, form, digits, width, flag)
                texts.append(how.text(parts, sum(map(len, parts))))
            else:
                texts.append(words[_word(v)])
        # (whether a zero shown as NA has grown is unknown: an error unless another number has, and for "individual"
        # when two or more have: f4-zero-na-width)
        if how.keep != "none" and None in texts:
            if not how.grown:
                raise RError(_NO_TRUTH, call)
            if how.keep == "individual" and how.grown > 1:
                raise RError("NAs are not allowed in subscripted assignments", call)
        # "common": all as wide as the widest, once any text has more characters than it had (fc-common-grown: "1,234"
        # for "1234.00" isn't filled up, e-common-more's "1,234.5" for "1234.5" is; e-fg-small-flags: the longest
        # needn't be the one that grew); in columns (fc-common-columns)
        if how.keep == "common" and how.grown:
            # (a missing zero.print is the word NA from here on: f4-zero-na-width)
            for k, text in enumerate(texts):
                if text is None:
                    texts[k] = "NA"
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
    the end, those of 1.00E+10 too, 1.00E+1. The marks are in by now and read like the number's own characters: a last
    e, sign and any number of zeros goes, whoever wrote them (1.20e+000, 1.25e-00: f4-drop-marks). Blanks after the
    number stop all of it (fc-drop-left)."""
    rest = tail.rstrip("0")
    if len(rest) < len(tail) and rest.endswith(("e+", "e-")):
        return rest[:-2]
    return tail if "e" in tail else rest


# ---------------------------------------------------------------- the arguments

def _literal(mark):
    # (the help page: a single backslash is written as two. Recorded: a backslash goes and the character after it
    # stands for itself, "a\\bc" is "abc", e-mark-text; the last one goes alone, b-mark-backslash1; before a digit
    # digits of the number come out, b-mark-group: refused)
    if any(m.group(1) and m.group(1) in "0123456789" for m in re.finditer(r"\\(.?)", mark, re.S)):
        raise NotSupported("formatC() with a backslash and a digit in a mark")
    return re.sub(r"\\(.?)", r"\1", mark, flags=re.S)


def _interval(args, name, due, call, sess):
    """An interval: a whole number from 1; a negative one marks every digit (b-interval-neg, e-random-18) and is
    returned as 0. due: some number has digits to group there."""
    v = _arg(args, name, MISSING)
    if v is MISSING:
        return 3 if name == "big.interval" else 5       # (the help page's defaults)
    # (names don't matter: f4-interval-names)
    if isinstance(v, RVector) and len(v.data) == 1 and set(v.attrs or ()) <= {"names"}:
        x = v.data[0]
        if v.type == "character" and x is not None and due and not v.attrs:
            raise RError("non-numeric argument to binary operator", call)       # (b-interval-string)
        if v.type in ("integer", "double") and x is not None and x == x and x != 0 and abs(x) <= _LONGEST_INTERVAL \
                and x == int(x):
            # (a double is an error in R, whatever the numbers, where this scipen writes the number after it with an
            # exponent: 9 and 19 at -4, not 10: f6-interval-scipen; for a negative one that isn't recorded)
            if v.type == "double" and "e" in _number_text(RVector("double", [abs(x) + 1]), call, sess):
                raise NotSupported("formatC(%s = ) as a double, not an integer, under so low a scipen" % name)
            return max(0, int(x))
    raise NotSupported("formatC(%s = ) other than a whole number from 1 to %d" % (name, _LONGEST_INTERVAL))


def _plain_mark(v):
    """Whether small.mark or decimal.mark is TRUE or a positive number: others aren't recorded (f6-mark-scipen)."""
    return not v.attrs and v.type in ("logical", "integer", "double") and _finite(v.data[0]) and v.data[0] > 0


def _number_text(v, call, sess):
    """The one number or logical of v as as.character() writes it, by options(scipen) if it is a double
    (f6-mark-scipen)."""
    return _to(RVector(v.type, v.data), "character", call, sess)[0]


class _Marks:
    """What a call asks for, read once in the order in which its complaints come (fc-order-drop, e-order-marks,
    e3-drop-order-marks), and the text of one number with it."""

    def __init__(self, sess, args, call, data):
        self.sess, self.call = sess, call
        self.zero, self.replace = _arg(args, "zero.print", NULL), _arg(args, "replace.zero", MISSING)
        self.zero = NULL if self.zero is MISSING else self.zero
        self.shown = None           # [zero.print as text, or None for NA], once a zero has come up
        self.grown = 0              # how many numbers have got longer than they were, their blanks included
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
            self.big_step = _interval(args, "big.interval", any(map(_finite, data)), call, sess)
        if self.small:
            self.small_step = _interval(args, "small.interval", any(_finite(v) and v != int(v) for v in data),
                                        call, sess)
        if not plain:
            if not isinstance(self.big, str):
                raise NotSupported("formatC() with a big.mark that isn't a string and this drop0trailing")
            self.drop = _condition(drop, call)
        if isinstance(self.big, str):
            self.big = _literal(self.big)
        self.small = _literal(self.small)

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
                marks.append(_number_text(v, self.call, self.sess))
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
        """One number's text, None for a zero shown as NA; room: its length without marks."""
        before, sign, whole, point, decimals, exponent, after = parts
        if self.changed:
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
                if text is None:
                    return None
        self.grown += len(text) > room
        if self.keep == "individual" and len(text) > room:
            if len(text) - room > _MOST_ADDED:
                raise NotSupported('formatC(preserve.width = "individual") with more than %d characters added to a '
                                   "number" % _MOST_ADDED)
            # (blanks in front make room for the marks, a blank for the sign too: fmtc-17230-grouping-space)
            blanks = len(text) - len(text.lstrip(" "))
            text = text[min(blanks, len(text) - room):]
        return text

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
        if self.shown is None:
            self.shown = [self._read_zero()]
        shown, = self.shown
        if self.replace:
            return shown
        # (within the same width, from the first 0 on, or further left where it needs the room: fc-zero-room)
        if len(shown) > len(text) and not self.cut:
            self.cut = True
            self.sess.warn("'zero.print' is truncated to fit into formatted zeros; consider 'replace=TRUE'",
                           caller=False)
        first = text.find("0")
        if first < 0:
            # (marks can make a zero without a 0, "5e-678": all of zero.print but its last two characters comes from
            # the left end on: f5-zero-without-0)
            return shown[:max(0, len(shown) - 2)][:len(text)].ljust(len(text))
        start = min(first, max(0, len(text) - len(shown)))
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
        if z.data[0] is None and not self.replace:
            raise RError(_NO_TRUTH, call)       # (it has no width to fit: f4-zero-na)
        return z.data[0]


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
