"""formatC() (design/rill.md A3), as R 4.5.3 behaves (rill-tests/str/, rill-tests/print/), but for the deviation of
design §14.  Imported at its first call (base._lazy).  Memory as strings.py's: each string is measured as its pieces,
and nothing is built until the reservation holds."""

import math

from . import fmt
from .eval import NotSupported, RError
from .strings import (_INT_MAX, _arg, _as_chars, _big_mark, _built, _columns, _float_pieces, _from_string, _group_digits,
                      _int1, _int_pieces, _keep_names, _padded, _piece, _pieces_len, _string1)
from .values import MISSING, NULL, RVector


def _fixed_significant(x, flags, width, precision):
    """formatC(format = "fg") of one number: ?formatC: "fixed format as "f", but digits as the minimum number of
    significant digits", trailing zeros dropped without the "#" flag.  With e the exponent of x, whose first digit stands
    for 10^e, that is digits - e - 1 decimals, none when x has more digits before the point.  A number that rounds up to
    the next power of ten at so many digits (9.96 to 10) is refused: R's texts there aren't this rule's.  So is one less
    than 3e-12 of it below a power of ten, at any digits (R 4.5.3 has other digits than these up to 2.2e-12 below, not
    from 2.4e-12 on: rill-tests/print/test_14.R, fg-near-a-power, fg-close-below-a-power-refused), and no digits at all
    but for 0 (R rounds 62591 to 100000 there)."""
    if x == 0:
        return ["0"]
    if precision == 0:
        raise NotSupported("formatC() in format fg with digits = 0")
    digits = max(1, precision)
    e, _ = fmt._significant(x, digits)
    if abs(x) < float("1e%d" % e):
        # (below the double that 10^e is, so the rounding gave it one more digit; 1e-6 itself, a double a little below
        # its decimal value, isn't)
        raise NotSupported("formatC() in format fg of a number that its digits round up to a power of ten")
    if float("1e%d" % (e + 1)) * (1 - 3e-12) < abs(x) <= float("1e%d" % (e + 1)):
        raise NotSupported("formatC() in format fg of a number this close below a power of ten")
    if "#" in flags and e > 22 and abs(x) < 10 ** e:
        # (the double nearest 10^e, below it, as 1e23 is: R 4.5.3 adds a digit after the point there)
        raise NotSupported("formatC() in format fg of a number that its digits round up to a power of ten")
    decimals = max(0, digits - e - 1)
    raw = ("%" + "".join(c for c in "+ #" if c in flags) + ".*f") % (decimals, x)
    if "#" not in flags and decimals:
        raw = raw.rstrip("0").rstrip(".")
    if "0" in flags and "-" not in flags:
        sign = raw[:1] if raw[:1] in ("+", "-", " ") else ""
        return [sign, (max(0, width - len(raw)), "0"), raw[len(sign):]]
    return _padded([raw], width, "-" in flags)


# the ASCII characters that order before "0" in R's collation (collate.py: whitespace, punctuation and symbols)
_BEFORE_ZERO = frozenset("\t\n\v\f\r _-,;:!?.'\"()[]{}@*/\\&#%`^+<=>|~$")
# the ASCII controls R's collation ignores
_IGNORED = frozenset(chr(c) for c in list(range(1, 9)) + list(range(14, 32)) + [127])


def _text_width_negative(v):
    """Whether v is one string that counts as a negative width when x is character: one that sorts before "0"
    (?Comparison: strings compare in the locale's collation), whatever number it reads as.  R 4.5.3's outputs: "-0",
    "-0.5" and " 5" are negative, "5", "0.5" and "5<tab>" aren't (rill-tests/print/test_22297.R,
    #fmtc-22297-negative-text-width).  The first character that collation doesn't ignore decides."""
    if not (isinstance(v, RVector) and v.type == "character" and len(v.data) == 1 and v.data[0] is not None):
        return False
    for c in v.data[0]:
        if c in _IGNORED:
            continue
        if not c.isascii():
            raise NotSupported("formatC() of strings with a width string starting with non-ASCII text")
        return c in _BEFORE_ZERO
    return True


def _flag_text(flag, call):
    """formatC()'s flag as R checks it, before anything else: one element, read as a string (a factor's label, a
    list's one string), of R's flag characters (R 4.5.3: formatC(numeric(), flag = "?") is "'flag' should contain
    only characters from [0+- #'I]", flag = factor("-") and list("-") are "-")."""
    from .values import RList
    from .factors import is_factor, labels_of
    in_list = isinstance(flag, RList) and len(flag.data) == 1
    if in_list:
        flag = flag.data[0]
    if not isinstance(flag, RVector) or len(flag.data) != 1:
        raise RError("'flag' must be a character string", call)
    if in_list and (flag.type != "character" or flag.attrs):
        # (R reads a list's element as as.character of the list does: deparsed, by the session's scipen, with any
        # names; only a plain string is modelled)
        raise NotSupported("formatC(flag =) as a list holding other than a plain string")
    if is_factor(flag):
        text = labels_of(flag)[0]
    elif flag.type == "character":
        text = flag.data[0]
    else:
        text = _as_chars(flag, "formatC(flag =)")[0]
    if text is None or any(c not in "0+- #'I" for c in text):
        raise RError("'flag' should contain only characters from [0+- #'I]", call)
    return text


def _outside(e):
    """Whether a number that isn't NA or NaN has no integer: infinite, or outside R's integer range."""
    return abs(e) == math.inf or not -_INT_MAX <= int(e) <= _INT_MAX


def formatC(sess, call, args):
    x = _arg(args, "x")
    for name, _ in args:
        if name not in ("x", "width", "digits", "format", "flag", "big.mark"):
            raise NotSupported("formatC(%s =)" % name if name else "formatC() with more arguments")
    if not isinstance(x, RVector):
        raise NotSupported("formatC() of this kind of value")
    from .factors import is_factor
    if is_factor(x):
        raise NotSupported("formatC() of a factor")
    if x.attrs and "levels" in x.attrs:
        # (an unclassed factor's levels stay on the result, R 4.5.3)
        raise NotSupported("formatC() of a value with levels")
    if x.type not in ("integer", "double", "character"):
        raise RError("unsupported type ", call)
    # (the flag first, then nothing more for empty input: R 4.5.3, formatC(numeric(), flag = c("a", "b")) is
    # "'flag' must be a character string", formatC(numeric(), width = c(2, 3)) character(0))
    flag = _arg(args, "flag")
    if flag is MISSING:
        flag = ""
    else:
        flag = _flag_text(flag, call)
    if not x.data:
        return RVector("character", [])
    if any(c in "'I" for c in flag):
        raise NotSupported("formatC(flag =) with ' or I")
    # (a numeric string width is its number, R 4.5.3: formatC(1, width = "2") is " 1"; a negative one is an error
    # where strings are formatted, and strings ignore digits: formatC("abc", width = 5, digits = "2") is "  abc")
    width = _arg(args, "width")
    negative_text = _text_width_negative(width)
    if x.type == "character" and negative_text:
        raise RError("invalid argument to unary operator", call)
    # (a width that truncates to 0 but isn't 0 itself is checked below, after digits: R compares the width with 0
    # as given, a string as the text "0", so "0" means digits' width and "0.0", " 0 " or 0.5 are no width)
    raw_width = width_zero_text = None
    if isinstance(width, RVector) and len(width.data) == 1 and width.data[0] is not None:
        if width.type == "double":
            raw_width = width.data[0]
        elif width.type == "character":
            from .access import _parse_number
            parsed = _parse_number(width.data[0])
            raw_width = None if parsed is None or parsed is False else parsed
            width_zero_text = width.data[0] == "0"
    width = _from_string(width, sess, call, first=False)
    width = None if width is MISSING or width is NULL else _int1(width, "formatC(width =)")
    digits = _arg(args, "digits")
    # (a negative fraction isn't digits = 0 for the cut below: R 4.5.3, formatC(-1234567890L, digits = -0.5) is
    # "-1234567890", where digits = 0.5 is "-123456789")
    digits_negative = isinstance(digits, RVector) and digits.type == "double" and len(digits.data) == 1 and \
        digits.data[0] is not None and digits.data[0] < 0
    if digits is MISSING or digits is NULL or x.type == "character":
        digits = None
    else:
        digits = _int1(digits, "formatC(digits =)")
    form = _arg(args, "format")
    form = None if form is MISSING or form is NULL else _string1(form, "formatC(format =)", call)
    mark = _big_mark(args, "formatC", call)
    # (a given mark, even one that marks nothing, keeps the combinations refused below)
    given = _arg(args, "big.mark")
    mark_given = bool(mark) or (isinstance(given, RVector) and given.type == "character" and len(given.data) == 1
                                and given.data[0] not in (None, ""))
    if form is None:
        form = {"integer": "d", "double": "g", "character": "s"}[x.type]
    if form not in ("d", "f", "e", "E", "g", "G", "fg", "s"):
        raise NotSupported("formatC(format = \"%s\")" % form)
    if form == "s" and x.type != "character" or form != "s" and x.type == "character":
        raise NotSupported("formatC() of %s with format \"%s\"" % (x.type, form))
    # (format "d" takes doubles as integers, truncated: an infinite value or one outside the integer range is NA, with
    # one warning for the call, NaN quietly NA; R 4.5.3, formatC(c(Inf, 2.7), format = "d") is "NA" "2" and warns.
    # Nothing is converted here: each element is read as it is formatted, once the reservation holds)
    if form == "d" and x.type == "double" and any(e is not None and e == e and _outside(e) for e in x.data):
        sess.warn("NAs introduced by coercion to integer range", call)
    # (a double's precision is 4 when digits isn't given, in every format: R 4.5.3, formatC(3.14159) is "3.142",
    # formatC(1/3, format = "f") "0.3333", format = "e" "3.3333e-01")
    if form not in ("s", "d") and digits is None:
        # (an integer's too: R 4.5.3, formatC(12345L, format = "g") is "1.234e+04", format = "f" "12345.0000")
        digits = 4
    if digits_negative and digits == 0:
        # (a negative fraction is negative digits, C's default precision: R 4.5.3, formatC(5L, format = "d",
        # digits = -0.5) is "      5" and formatC(1/3, digits = -0.5) "0.333333", in format "fg" too)
        digits = -1
    if digits is not None and digits < 0:
        # (a negative digits is C's default precision, 6: R 4.5.3, formatC(1/3, digits = -1) is "0.333333", and
        # the width digits + 1 below is 7, formatC(2, digits = -1) "      2")
        digits = 6
    if digits is not None and form != "s":
        # (R 4.5.3 shows at most 324 decimals in format "f" and 50 digits in the others, with a warning:
        # formatC(1/3, format = "e", digits = 900) is formatC(1/3, format = "e", digits = 50))
        most = 324 if form == "f" else 50
        if digits > most:
            sess.warn("'digits' reduced to %d" % most, call)
            digits = most
    if form != "s":
        # (a number's width comes from its digits (2 for an integer when not given) unless given: with digits and no
        # width it is digits + 1, and a width of 0 is digits, which must not be 0 (R 4.5.3, formatC(c(2, 1/3),
        # digits = 10) is "          2" "0.3333333333", formatC(2L, width = 0) " 2", formatC(2, digits = 0,
        # width = 0) an error); a string's is only its own (formatC("x", digits = 3) is "x")
        if (raw_width is not None and raw_width == raw_width and abs(raw_width) < 1
                and not (width_zero_text if width_zero_text is not None else raw_width == 0)):
            # (R 4.5.3: formatC(5L, width = 0.5) and formatC(5L, width = "0.0", digits = -0.5) are "width cannot be
            # zero", after any 'digits' reduced warning; 1.5 is 1 and -2.7 is -2 as before)
            raise RError("width cannot be zero", call)
        d = 2 if digits is None else digits
        if width is None:
            given = _arg(args, "digits")
            width = d + 1 if given is not MISSING and given is not NULL else 0
        elif width == 0:
            if d == 0:
                raise RError("width cannot be zero", call)
            width = d
    width = width or 0
    # (format "d" at digits 0 and a width within 8 either way keeps at most 10 characters of a number's text, cut
    # before any big.mark: R 4.5.3, formatC(-1234567890L, digits = 0) is "-123456789", with flag = "+" 1234567890L
    # is "+123456789", with big.mark = "," "-123,456,789"; width = 9 or -9, digits = 1, or no digits keep it whole)
    cut = form == "d" and digits == 0 and not digits_negative and abs(width) <= 8
    # (strings, NA, NaN and Inf are left-justified only by a flag of exactly "-" or a negative width, -0.5 too for
    # strings: R 4.5.3, formatC(c(1, NA), flag = "-0", width = 5) is "1    " "   NA", flag = "-" "1    " "NA   ",
    # formatC(c("a", "ab"), width = -0.5) "a " "ab")
    words_left = flag == "-" or width < 0 or form == "s" and raw_width is not None and raw_width < 0
    if mark_given and (form == "s" or any(c in flag for c in "-0") or width < 0):
        raise NotSupported("formatC(big.mark =) with character input, left justification or zero padding")
    if width < 0:
        # (left-justified with spaces, whatever the 0 flag, as C's printf says of "-": a deliberate deviation, since
        # R 4.5.3 pads doubles with zeros on the right, formatC(5, width = -8, flag = "0") being "50000000", another
        # number; design/rill.md §14)
        flag, width = flag + "-", -width
    # (format "d" doesn't take digits: R 4.5.3, formatC(22L, width = 3, digits = 3, format = "d") is " 22")
    prec = digits if form not in ("s", "d") else None

    def nonfinite(e):
        if form == "d" and (e is None or e != e or _outside(e)):
            return "NA"
        if e is None or (isinstance(e, float) and e != e):
            return "NA" if e is None else "NaN"
        if isinstance(e, float) and abs(e) == math.inf:
            return "Inf" if e > 0 else "-Inf"
        return None
    if negative_text and any(nonfinite(e) is not None for e in x.data):
        # (missing and infinite numbers are formatted as strings: R 4.5.3, formatC(c(1L, NA), width = "-6") is the
        # same error, after digits' warning and the zero-width check)
        raise RError("invalid argument to unary operator", call)
    # (NA, NaN and Inf take no sign or 0 flag, and are padded to the width or to the widest of them, whichever is
    # more: R 4.5.3, formatC(c(1, -Inf, NA)) is "1" "-Inf" "  NA", formatC(c(1L, NA), width = 4) "   1" "  NA")
    # (strings, NA as "NA", are padded to the widest of them: formatC(c("abc", "d", NA)) is "abc" "  d" " NA")
    words = 0
    for e in x.data:
        word = ("NA" if e is None else e) if form == "s" else nonfinite(e)
        if word is not None:
            words = max(words, _columns(word))

    def pieces(i):
        e = x.data[i]
        word = ("NA" if e is None else e) if form == "s" else nonfinite(e)
        if word is not None:
            return _padded([word], max(width, words), words_left, used=_columns(word))
        # (format "fg" pads neither 0 nor a number below 1e-4: R 4.5.3, formatC(1e-6, format = "fg", width = 10) is
        # "0.000001", formatC(0.0001, ...) "    0.0001")
        own = 0 if form == "fg" and abs(e) < 1e-4 else width
        field = 0 if mark else own
        if form == "d":
            result = _int_pieces(int(e), flag, field, prec, "d")
            if cut and _pieces_len(result) > 10:
                result = ["".join(_piece(p) for p in result)[:10]]
        elif form == "fg":
            result = _fixed_significant(float(e), flag, field, prec)
        else:
            result = _float_pieces(float(e), flag, field, prec, form)
        if mark:
            # At zero field width, the pieces are bounded numeric text.
            raw = "".join(_piece(p) for p in result)
            grouped = _group_digits(raw, mark)
            # (a mark put in drops the space flag's blank, R 4.5.3: formatC(12345L, flag = " ", big.mark = ",") is
            # "12,345", where 5L keeps " 5")
            if grouped != raw:
                grouped = grouped.lstrip(" ")
            return _padded([grouped], own, False)
        return result
    held, build = _built(len(x.data), pieces)
    with held:
        # (an empty result is a plain character(0): R 4.5.3, formatC(matrix(character(0), 0, 2)) has no dim)
        out = build()
        # (a numeric matrix keeps its element names, a character one drops them: R 4.5.3)
        return (_keep_names("character", out, x, names_with_dim=x.type != "character") if out
                else RVector("character", []))


ENTRIES = {"formatC": formatC}
