"""Rill's string functions (design/rill.md A3): paste, paste0, nchar, toupper,
tolower, substr, substring, trimws, startsWith, endsWith, sprintf and format,
as R 4.5.3 behaves (rill-tests/str/); formatC is formatc.py's.

Memory (design §8.5): each one reserves its whole peak before it builds its
result: the result's elements, and the characters of its strings at
CHAR_BYTES each.  Where the strings' length isn't known in advance (sprintf,
format, formatC, substr, substring, trimws), each string is first measured as its pieces (text,
runs of padding, slices of strings that exist), and nothing is built until the
reservation holds.  What isn't implemented yet is
refused in words (NotSupported), never approximated.

Names: nchar, toupper, tolower, substr, trimws, format and formatC keep x's
names (substring too, when the result is as long as x); paste, sprintf,
startsWith and endsWith drop them (R 4.5.3).
"""

import math
import re

from . import fmt, mem
from .eval import PLAIN, NotSupported, RError
from .values import MISSING, NULL, RList, RVector, cplx_na, has_class

# the bytes reserved for each character of a string built here, as for the names c() builds (base.py): a string's
# character takes up to 4 bytes in the host
CHAR_BYTES = 4


def _as_chars(v, what):
    """v's elements as as.character() gives them (None for NA): a list of str or None."""
    from .base import coerce
    if v is NULL:
        return []
    if not isinstance(v, RVector):
        if what != "nchar()" and isinstance(v, RList) and v.attrs and "class" in v.attrs and \
                "condition" in v.attrs["class"].data:
            # (as.character() dispatches: a condition's text, conditions.py)
            from .conditions import as_text
            return [as_text(v)]
        raise NotSupported("%s of this kind of value" % what)
    if v.type == "character":
        return v.data
    if what != "nchar()" and has_class(v, "Date"):
        # (as.character() dispatches: a Date's text, R 4.5.3, paste(as.Date(0)) is "1970-01-01"; nchar() counts the
        # days' digits, nchar(as.Date(0)) is 1. A day outside the years a date can be written in keeps the number's
        # text, as before: R gives "1e+12" for as.Date(1e12))
        from .dates import text_of
        return text_of(v)
    from .factors import is_factor, labels_of
    if is_factor(v):
        # (a factor's labels, not its codes: R 4.5.3, substring(factor("abc"), 2) is "bc")
        return labels_of(v)
    return coerce(v, "character")


def _names(v):
    return v.attrs.get("names") if isinstance(v, RVector) and v.attrs else None


def _keep_names(t, data, x, coerced=False, names_with_dim=True):
    """An elementwise result with x's names, dim and dimnames (R 4.5.3: nchar and toupper of a matrix are matrices).
    A factor's names are dropped: toupper(factor(c(a = "x"))) is "X", as as.character() gives it.  A function that
    coerces x to strings first (coerced) keeps them only for strings: toupper(c(a = 1)) is "1", and toupper of a
    table or a numeric matrix a plain vector, R 4.5.3."""
    from .access import _shape
    from .factors import is_factor
    if is_factor(x) or coerced and not (isinstance(x, RVector) and x.type == "character"):
        return RVector(t, data)
    return RVector(t, data, _shape(x, names_with_dim))


def _arg(args, formal, default=MISSING):
    for name, v in args:
        if name == formal:
            return v
    return default


def _string1(v, what, call):
    """A one-string argument (sep =, collapse =)."""
    if isinstance(v, RVector) and v.type == "character" and len(v.data) == 1 and v.data[0] is not None:
        return v.data[0]
    raise NotSupported("%s other than one string" % what)


def _int1(v, what):
    if isinstance(v, RVector) and v.type in ("integer", "double") and len(v.data) == 1 and v.data[0] is not None:
        x = v.data[0]
        if x == x and abs(x) != math.inf:
            return int(x)
    raise NotSupported("%s other than one number" % what)


def _chars_bytes(strings):
    """The bytes reserved for the characters of strings (mem.reserve's extra_bytes)."""
    return CHAR_BYTES * sum(len(s) for s in strings if s is not None)


# A string to build is a list of pieces, measured before anything is built (design §8.5): a str (bounded, or one
# that already exists), (count, ch) for ch repeated count times, or (s, a, b) for s[a:b] of an existing s.

def _piece_len(p):
    if isinstance(p, str):
        return len(p)
    return p[0] if len(p) == 2 else p[2] - p[1]


def _piece(p):
    if isinstance(p, str):
        return p
    return p[1] * p[0] if len(p) == 2 else p[0][p[1]:p[2]]


def _pieces_len(ps):
    return sum(_piece_len(p) for p in ps)


def _built(n, pieces):
    """The strings whose pieces are pieces(0), ..., pieces(n - 1) (each a list, or None for NA), their whole peak
    reserved first: the strings are measured, then n strings and their characters are reserved (and the longest one
    again, held as its pieces while it is joined), then they are built."""
    total = longest = 0
    for i in range(n):
        ps = pieces(i)
        if ps is not None:
            k = _pieces_len(ps)
            total += k
            longest = max(longest, k)
    held = mem.reserve(n, "character", extra_bytes=CHAR_BYTES * (total + longest))

    def build():
        out = []
        for i in range(n):
            ps = pieces(i)
            out.append(None if ps is None else "".join(_piece(p) for p in ps))
        return out
    return held, build


def _padded(ps, width, left, fill=" ", used=None):
    """ps in a field width characters wide (used columns, when not their length): padded on the right when left,
    else on the left."""
    pad = max(0, width - (_pieces_len(ps) if used is None else used))
    return ps + [(pad, fill)] if left else [(pad, fill)] + ps


_ESCAPED = {"\\": 2, "\a": 2, "\b": 2, "\f": 2, "\v": 2, "\t": 2, "\n": 2, "\r": 2}


def _columns(s):
    """The columns format() and formatC() pad s by: a wide character takes 2, a combining one 0, and a character
    R escapes takes its escape's (R 4.5.3, formatC(c("日本", "abc")) is "日本" " abc", format(c("a\tb", "abcde"))
    "a\tb " "abcde")."""
    if s.isascii() and s.isprintable() and "\\" not in s:
        return len(s)
    from . import fmt, uchar
    w = 0
    for c in s:
        o = ord(c)
        if c in _ESCAPED:
            w += _ESCAPED[c]
        elif o < 32 or o == 127:
            w += 4
        elif o < 127:
            w += 1
        else:
            k = uchar.klass(o)
            # (U+FFFE and U+FFFF are measured as their three bytes' escapes, \xef\xbf\xbf: R 4.5.3, nchar(format(
            # c("\uffff", "abc"))[2]) is 12)
            w += (12 if o in (0xFFFE, 0xFFFF) else len(fmt._escape_cp(o))) if k == 3 else k
    return w


# ---------------------------------------------------------------- paste

def _text_held(param=None, controls=()):
    """A string builtin whose numeric arguments become text: when that text can be long (a large scipen, at
    options(scipen = 999) each of 1e300 is 301 characters, R 4.5.3), all of it reserved before it is built and held
    through the call; none at the default scipen or for numbers whose text stays short, so ordinary calls reserve what
    they did. param names the one argument converted; None means every argument but `controls`."""
    def wrap(f):
        def held(sess, call, args):
            vals = [_arg(args, param)] if param else [v for name, v in args if name not in controls]
            nums = [v for v in vals
                    if isinstance(v, RVector) and v.type in ("double", "complex") and not has_class(v, "Date")]
            extra = sum(mem.text_extra(v) for v in nums)
            if not extra:
                return f(sess, call, args)
            with mem.reserve(0, "character", *[(len(v.data), "character") for v in nums], extra_bytes=extra):
                return f(sess, call, args)
        return held
    return wrap


def _paste(sess, call, args, sep):
    collapse = None
    parts = []
    for name, v in args:
        if name == "sep" and sep is not None:
            continue
        if name == "collapse":
            if v is not NULL:
                collapse = _string1(v, "paste(collapse =)", call)
            continue
        if name == "recycle0":
            if not (isinstance(v, RVector) and v.type == "logical" and (len(v.data) == 1 and list(v.data) == [False])):
                raise NotSupported("paste(recycle0 = TRUE)")
            continue
        # (an NA element is "NA": R 4.5.3)
        parts.append(["NA" if s is None else s for s in _as_chars(v, "paste()")])
    sep = "" if sep is None else sep
    # (R 4.5.3: when every argument is zero-length the result is too, paste(character(0)) is character(0); otherwise
    # a zero-length argument, NULL included, is "", paste("a", NULL, "b") is "a  b")
    n = max((len(p) for p in parts), default=0)
    parts = [p or [""] for p in parts]
    width = len(sep) * (len(parts) - 1) if parts else 0
    total = sum(sum(len(p[i % len(p)]) for p in parts) + width for i in range(n))
    if collapse is None:
        with mem.reserve(n, "character", extra_bytes=CHAR_BYTES * total):
            return RVector("character", [sep.join(p[i % len(p)] for p in parts) for i in range(n)])
    # (the n strings, then the one joined from them: both held at once)
    joined = total + len(collapse) * max(0, n - 1)
    with mem.reserve(1, "character", (n, "character"), extra_bytes=CHAR_BYTES * (total + joined)):
        return RVector("character", [collapse.join(sep.join(p[i % len(p)] for p in parts) for i in range(n))])


@_text_held(controls=("sep", "collapse", "recycle0"))
def paste(sess, call, args):
    sep = _arg(args, "sep", None)
    return _paste(sess, call, args, " " if sep is None else _string1(sep, "paste(sep =)", call))


@_text_held(controls=("collapse", "recycle0"))
def paste0(sess, call, args):
    # (paste0 has no sep formal: a sep = argument is one of its strings, paste0("a", sep = "b") is "ab")
    return _paste(sess, call, args, None)


# ---------------------------------------------------------------- nchar, case, substr

def nchar(sess, call, args):
    for f in ("type", "allowNA", "keepNA"):
        if _arg(args, f) is not MISSING:
            raise NotSupported("nchar(%s =)" % f)
    x = _arg(args, "x")
    from .factors import is_factor
    if is_factor(x):
        raise RError("'nchar()' requires a character vector", call)
    # (numbers are counted as their text, built first: reserved with it, R 4.5.3's nchar(1e300) is 6, 301 at
    # options(scipen = 999))
    n = len(x.data) if isinstance(x, RVector) else 0
    text = n if isinstance(x, RVector) and x.type != "character" else 0
    with mem.reserve(n, "integer", (text, "character"), extra_bytes=mem.text_extra(x) if text else 0):
        data = _as_chars(x, "nchar()")
        return _keep_names("integer", [None if s is None else len(s) for s in data], x)


# the characters whose full uppercase mapping is several characters but whose simple one is a single other character:
# the Greek letters with ypogegrammeni, each to its prosgegrammeni form (Unicode's case data; R 4.5.3: toupper of
# "ᾀ" is "ᾈ", of "ᾳ" "ᾼ"); every other one maps to itself (toupper("straße") is "STRAßE")
_SIMPLE_UPPER = {c: c + 8 for b in (0x1F80, 0x1F90, 0x1FA0) for c in range(b, b + 8)}
_SIMPLE_UPPER.update({0x1FB3: 0x1FBC, 0x1FC3: 0x1FCC, 0x1FF3: 0x1FFC})


def _upper1(c):
    # (R 4.5.3 maps one character to one, by Unicode's simple mapping; Python's is the full one, sometimes longer)
    u = c.upper()
    if len(u) == 1:
        return u
    return chr(_SIMPLE_UPPER.get(ord(c), ord(c)))


def _lower1(c):
    # (only U+0130 has a longer full lowercase mapping; its simple one is "i": R 4.5.3, tolower("İ") is "i")
    u = c.lower()
    return u if len(u) == 1 else u[0]


def _case(f):
    def case(sess, call, args):
        x = _arg(args, "x")
        data = _as_chars(x, "case conversion")
        for e in data:
            if e is not None and ("\ufffe" in e or "\uffff" in e):
                # (R 4.5.3 refuses the noncharacters U+FFFE and U+FFFF when it converts the string, the whole element
                # named: toupper("ab\\uffffc") is "invalid input 'ab<U+FFFF>c' in 'utf8towcs'"; other noncharacters
                # map to themselves)
                raise RError("invalid input '%s' in 'utf8towcs'" % e, call)
        # (one character for one: the result's characters are the input's, known before anything is built)
        with mem.reserve(len(data), "character", extra_bytes=_chars_bytes(data)):
            return _keep_names("character", [None if s is None else "".join(map(f, s)) for s in data], x,
                               coerced=True)
    return _text_held("x")(case)


toupper = _case(_upper1)
tolower = _case(_lower1)


def _ints(v, what, sess, call):
    """A numeric argument's elements as R's integer coercion gives them: Python ints truncated toward zero, None for
    NA and NaN, and None with R's warning (once per argument) for a value outside integer range, infinities too
    (R 4.5.3: substring("abc", 2147483648) is NA, "NAs introduced by coercion to integer range")."""
    if not isinstance(v, RVector) or v.type not in ("logical", "integer", "double"):
        raise NotSupported("%s of this kind of value" % what)
    out, outside = [], False
    for e in v.data:
        if e is None or (isinstance(e, float) and e != e):
            out.append(None)
        elif isinstance(e, float) and (abs(e) == math.inf or not -_INT_MAX <= int(e) <= _INT_MAX):
            out.append(None)
            outside = True
        else:
            out.append(int(e))
    if outside:
        sess.warn("NAs introduced by coercion to integer range", call)
    return out


@_text_held("x")
def substr(sess, call, args):
    x = _arg(args, "x")
    data = _as_chars(x, "substr()")
    start = _ints(_arg(args, "start"), "substr(start =)", sess, call)
    stop = _ints(_arg(args, "stop"), "substr(stop =)", sess, call)
    n = len(data)
    if n and (not start or not stop):
        raise RError("invalid substring arguments", call)

    def pieces(i):
        s, a, b = data[i], start[i % len(start)], stop[i % len(stop)]
        if s is None or a is None or b is None:
            return None
        a, b = max(a, 1) - 1, min(max(b, 0), len(s))
        return [(s, a, b)] if a < b else []
    held, build = _built(n, pieces)
    with held:
        return _keep_names("character", build(), x, coerced=True)


@_text_held("text")
def substring(sess, call, args):
    """substring(text, first, last = 1000000L): substr vectorised over all three, recycled to the longest (R 4.5.3:
    substring("abc", 1:3) is "abc" "bc" "c"); text's names are kept when the result is as long as text."""
    x = _arg(args, "text")
    data = _as_chars(x, "substring()")
    first = _ints(_arg(args, "first"), "substring(first =)", sess, call)
    last_v = _arg(args, "last")
    last = [1000000] if last_v is MISSING else _ints(last_v, "substring(last =)", sess, call)
    if not data:
        # (empty text keeps its shape: R 4.5.3, substring(matrix(character(0), 0, 2), 1, 2) is a 0x2 matrix)
        return _keep_names("character", [], x, coerced=True)
    if not first or not last:
        # (R 4.5.3: substring("abc", integer(0)) is an error; substring(character(0), integer(0)) is character(0))
        raise RError("invalid substring arguments", call)
    n = max(len(data), len(first), len(last))

    def pieces(i):
        s, a, b = data[i % len(data)], first[i % len(first)], last[i % len(last)]
        if s is None or a is None or b is None:
            return None
        a, b = max(a, 1) - 1, min(max(b, 0), len(s))
        return [(s, a, b)] if a < b else []
    held, build = _built(n, pieces)
    with held:
        return _keep_names("character", build(), x, coerced=True) if n == len(data) else RVector("character", build())


# R's default whitespace for trimws, "[ \t\r\n]"
_WS = " \t\r\n"


@_text_held("x")
def trimws(sess, call, args):
    x = _arg(args, "x")
    which = _arg(args, "which")
    which = "both" if which is MISSING else _string1(which, "trimws(which =)", call)
    if which not in ("both", "left", "right"):
        raise NotSupported("trimws(which = \"%s\")" % which)
    ws = _arg(args, "whitespace")
    if ws is not MISSING and _string1(ws, "trimws(whitespace =)", call) != "[ \t\r\n]":
        # (whitespace = is a regular expression: other ones come with Rill's regular expressions)
        raise NotSupported("trimws(whitespace =) other than its default")
    data = _as_chars(x, "trimws()")

    def pieces(i):
        s = data[i]
        if s is None:
            return None
        a, b = 0, len(s)
        if which != "right":
            while a < b and s[a] in _WS:
                a += 1
        if which != "left":
            while b > a and s[b - 1] in _WS:
                b -= 1
        return [(s, a, b)] if a < b else []
    held, build = _built(len(data), pieces)
    with held:
        return _keep_names("character", build(), x, coerced=True)


def _affix(test, affix_formal):
    def affix(sess, call, args):
        x, p = _arg(args, "x"), _arg(args, affix_formal)
        if not (isinstance(x, RVector) and x.type == "character" and isinstance(p, RVector) and p.type == "character"):
            raise RError("non-character object(s)", call)
        if not x.data or not p.data:
            return RVector("logical", [])
        n = max(len(x.data), len(p.data))
        with mem.reserve(n, "logical"):
            out = []
            for i in range(n):
                s, a = x.data[i % len(x.data)], p.data[i % len(p.data)]
                out.append(None if s is None or a is None else test(s, a))
            return RVector("logical", out)
    return affix


startsWith = _affix(str.startswith, "prefix")
endsWith = _affix(str.endswith, "suffix")


# ---------------------------------------------------------------- sprintf

# A conversion's value, field width and precision may select arguments by position.
_SPEC = re.compile(
    r"%(?:(?P<index>[1-9][0-9]*)\$)?(?P<flags>[-+ 0#]*)"
    r"(?P<width>[0-9]*|\*(?:[1-9][0-9]*\$)?)"
    r"(?:\.(?P<prec>[0-9]*|\*(?:[1-9][0-9]*\$)?))?(?P<conv>[dixXofeEgGaAs])"
)
_SPRINTF_BYTES = 8192  # R 4.5.3's byte limit per conversion and on the format string.
_CONV = re.compile(r"[aAdifeEgGosxX]")

# (R 4.5.3's words for a value its conversion doesn't take, by the value's type)
_USE = {"double": "use format %f, %e, %g or %a for numeric objects",
        "integer": "use format %d, %i, %o, %x or %X for integer objects",
        "logical": "use format %d or %i for logical objects",
        "character": "use format %s for character objects"}

# the precision past which a double's digits are all zeros: %f shows a double exactly in at most 1074 decimals, %e and
# %g in at most 767 significant digits; the zeros past these are counted, not formatted
_EXACT = {"f": 1100, "e": 800, "E": 800, "g": 800, "G": 800}

_INT_MAX = 2147483647


def _word(word, flags, width):
    """A word (NA, NaN, Inf) in a conversion's field: right-justified, or left with the - flag."""
    return _padded([word], width, "-" in flags)


def _int_pieces(k, flags, width, prec, conv):
    """C's %d, %i, %x, %X or %o of the integer k: R 4.5.3, sprintf("%08.3x", 1L) is "     001", "%+x" "1", "%#5x"
    of 255L " 0xff", "%#.3o" of 8L "010", "%.0d" of 0L ""."""
    if conv in "di":
        a = abs(k)
        digits = str(a)
        sign = "-" if k < 0 else "+" if "+" in flags else " " if " " in flags else ""
    else:
        # (an integer's bits, as C's unsigned conversions show them: sprintf("%x", -1L) is "ffffffff")
        a = k & 0xFFFFFFFF
        digits = ("%" + conv) % a
        sign = ""
    if prec == 0 and a == 0:
        digits = ""
    zeros = max(0, prec - len(digits)) if prec is not None else 0
    if "#" in flags:
        if conv == "o" and zeros == 0 and not digits.startswith("0"):
            zeros = 1
        elif conv in "xX" and a:
            sign = "0" + conv
    ps = [sign, (zeros, "0"), digits]
    if "0" in flags and "-" not in flags and prec is None:
        return [sign, (max(0, width - _pieces_len(ps)) + zeros, "0"), digits]
    return _padded(ps, width, "-" in flags)


def _float_pieces(x, flags, width, prec, conv):
    """C's %f, %e, %E, %g or %G of the finite double x (fprintf in ISO C: 7.21.6.1 in C17, 7.19.6.1 in C99, which
    ?sprintf names).  Python's conversions of the same names give R 4.5.3's digits, "2" for "%.0f" of 2.5
    (rill-tests/str/test_21.R, c-conversions)."""
    p = 6 if prec is None else prec
    q = min(p, _EXACT[conv])
    core = ("%" + "".join(c for c in "+ #" if c in flags) + "." + str(q) + conv) % x
    # (where the rounding of %#g itself moves the exponent up to the precision, R 4.5.3 writes no zeros after
    # the point: sprintf("%#g", 999999.5) is "1.e+06", where 1e6 is "1.00000e+06", rill-tests/str/test_21.R)
    if conv in "gG" and "#" in flags and q > 1:
        head, sep, exp = core.lower().partition("e")
        if sep and int(exp) == q and abs(x) < float("1e%d" % q):
            at = len(head)
            core = core[:at].rstrip("0") + core[at:]
    # (the zeros a precision past the exact digits adds, before any exponent; %g without # drops them)
    tail = p - q if conv in "feE" or "#" in flags else 0
    at = len(core)
    if tail and conv != "f":
        e = core.find("e" if conv in "eg" else "E")
        at = e if e >= 0 else at
    head, exp = core[:at], core[at:]
    ps = [head, (tail, "0"), exp]
    if "0" in flags and "-" not in flags:
        s = 1 if head[:1] in ("+", "-", " ") else 0
        return [head[:s], (max(0, width - _pieces_len(ps)), "0"), head[s:], (tail, "0"), exp]
    return _padded(ps, width, "-" in flags)


def _hex_pieces(x, flags, width, prec, conv):
    """A finite double in C hexadecimal floating-point notation (ISO C17, 7.21.6.1, %a), rounded to nearest, ties to
    even (rill-tests/str/test_21.R: sprintf("%.1a", 1 + 1/32) is "0x1.0p+0", 1 + 3/32 "0x1.2p+0")."""
    mantissa, exponent = abs(x).hex()[2:].split("p")
    whole, fraction = mantissa.split(".")
    tail = 0
    if prec is None:
        fraction = fraction.rstrip("0")
    elif prec < len(fraction):
        bits = 4 * (len(fraction) - prec)
        rounded, remainder = divmod(int(whole + fraction, 16), 1 << bits)
        half = 1 << (bits - 1)
        rounded += remainder > half or (remainder == half and rounded % 2)
        digits = format(rounded, "0%dx" % (prec + 1))
        whole, fraction = digits[0], digits[1:]
    else:
        tail = prec - len(fraction)
    sign = "-" if math.copysign(1, x) < 0 else "+" if "+" in flags else " " if " " in flags else ""
    prefix = sign + ("0X" if conv == "A" else "0x")
    head = whole + ("." if fraction or tail or "#" in flags else "") + fraction
    exp = "p" + exponent
    if conv == "A":
        head, exp = head.upper(), exp.upper()
    ps = [prefix, head, (tail, "0"), exp]
    if "0" in flags and "-" not in flags:
        ps.insert(1, (max(0, width - _pieces_len(ps)), "0"))
        return ps
    return _padded(ps, width, "-" in flags)


def _utf8_len(c):
    o = ord(c)
    return 1 if o < 0x80 else 2 if o < 0x800 else 3 if o < 0x10000 else 4


def _str_pieces(s, flags, width, prec):
    """C's %s of s, its width and precision counting bytes: R 4.5.3, sprintf("[%3s]", "é") is "[ é]"."""
    end, nbytes = len(s), 0
    for j, c in enumerate(s):
        k = _utf8_len(c)
        if prec is not None and nbytes + k > prec:
            if nbytes < prec:
                raise NotSupported("sprintf()'s %s precision inside a multibyte character")
            end = j
            break
        nbytes += k
    pad = (max(0, width - nbytes), " ")
    ps = [(s, 0, end)]
    return ps + [pad] if "-" in flags else [pad] + ps


class _Arg:
    """An argument of sprintf(), as its conversions see it.  R 4.5.3 converts an argument once, for the first
    element's conversion of it, and every other element's conversion takes it as converted or errs: sprintf("%x", 2)
    is "2" but sprintf(c("%f", "%d"), c(1, 2)) is an error, and sprintf(c("%s", "%d"), 1:2) too."""

    def __init__(self, v):
        from .factors import is_factor, levels_of
        self.v, self.type = v, v.type
        self.labels = levels_of(v) if is_factor(v) else None

    def convert(self, sess, call, spec, conv):
        v = self.v
        if self.type == "complex" and conv != "s":
            self.refuse_complex(conv, call)
        if conv in "dixXo" and self.type == "double":
            # (a double for an integer conversion is taken if every element is NA or a whole number of integer range,
            # -2^31 being NA with a warning: sprintf("%d", 2147483648) errs, sprintf("%d", -2147483648) is "NA")
            low = False
            for e in v.data:
                if e is None:
                    continue
                if e != e or abs(e) == math.inf or e != int(e) or e > _INT_MAX or e < -_INT_MAX - 1:
                    raise RError("invalid format '%s'; %s" % (spec, _USE["double"]), call)
                low = low or e == -_INT_MAX - 1
            if low:
                sess.warn("NAs introduced by coercion to integer range", call)
            self.type = "integer"
        elif conv in "feEgGaA" and self.type in ("integer", "logical"):
            self.type = "double"
        elif conv == "s" and self.type != "character":
            self.type = "character"

    def refuse_complex(self, conv, call):
        """A complex value is taken by %s alone, as as.character() writes it (R 4.5.3)."""
        if conv in "feEgGaA":
            # (R takes its real part, with a warning)
            raise NotSupported("sprintf()'s %%%s of complex values" % conv)
        raise RError("unsupported type", call)

    def pieces(self, i, spec, text, flags, width, prec, call, kind=None):
        conv = spec.group("conv")
        e = self.v.data[i % len(self.v.data)]
        t = self.type if kind is None else kind
        if t == "complex":
            self.refuse_complex(conv, call)
        nonfinite_float = (conv in "feEgGaA" and t == "double"
                           and (e is None or e != e or abs(e) == math.inf))
        if prec is not None and prec < 0 and not nonfinite_float:
            allowed = ((conv in "dixXo" and (t == "integer" or t == "logical" and conv in "di"))
                       or conv in "feEgGaA" and t == "double" or conv == "s" and t == "character")
            if not allowed:
                raise RError("invalid format '%s'; %s" % (text, _USE[t]), call)
            missing_int = e is None or self.v.type == "double" and e == -_INT_MAX - 1
            literal_conv = "s" if conv in "dixXo" and missing_int else conv
            return ["%" + flags + (str(width) if width else "") + ".0" + str(prec) + literal_conv]
        if conv in "dixXo":
            if t != "integer" and not (t == "logical" and conv in "di"):
                raise RError("invalid format '%s'; %s" % (text, _USE[t]), call)
            if e is None or (self.v.type == "double" and e == -_INT_MAX - 1):
                # (NA as %s writes it, the sign and 0 flags dropped but the precision kept: R 4.5.3, sprintf("%05d",
                # NA) is "   NA", "%5.1d" "    N", "%08.0d" eight spaces)
                return _str_pieces("NA", flags, width, prec)
            return _int_pieces(int(e), flags, width, prec, conv)
        if conv in "feEgGaA":
            if t != "double":
                raise RError("invalid format '%s'; %s" % (text, _USE[t]), call)
            if e is None or e != e:
                # (R 4.5.3: sprintf("% f", NaN) is " NaN", "%+f" "NaN", "%+ f" " NaN", "% G" of NA " NA", "%+f" of
                # Inf "+Inf", "% f" " Inf")
                return _word((" " if " " in flags else "") + ("NA" if e is None else "NaN"), flags, width)
            x = float(e)
            if abs(x) == math.inf:
                sign = "-" if x < 0 else "+" if "+" in flags else " " if " " in flags else ""
                return _word(sign + "Inf", flags, width)
            return (_hex_pieces if conv in "aA" else _float_pieces)(x, flags, width, prec, conv)
        if conv == "s":
            if t != "character":
                raise RError("invalid format '%s'; %s" % (text, _USE[t]), call)
            if self.v.type == "character":
                s = e
            elif self.labels is not None:
                # (a factor's %s is its label, its %d its code: R 4.5.3, sprintf("%s", factor("b")) is "b")
                s = None if e is None else self.labels[e - 1]
            elif has_class(self.v, "Date"):
                # (a Date's %s is its text, its %d its day number: R 4.5.3)
                s = _as_chars(RVector(self.v.type, [e], {"class": self.v.attrs["class"]}), "sprintf()")[0]
            else:
                s = _as_chars(RVector(self.v.type, [e]), "sprintf()")[0]
            return _str_pieces("NA" if s is None else s, flags, width, prec)
        raise NotSupported("sprintf()'s %%%s" % conv)


def _format_int(s):
    digits = s.lstrip("0")
    if len(digits) > 10 or int(digits or "0") > _INT_MAX:
        raise NotSupported("sprintf() with a conversion field outside the integer range")
    return int(digits or "0")


def _sprintf_parse(f, nargs, call):
    if sum(map(_utf8_len, f)) > _SPRINTF_BYTES:
        raise RError("'fmt' length exceeds maximal format length %d" % _SPRINTF_BYTES, call)
    pieces, start, implied = [], 0, 0
    used = set()

    def take(explicit):
        nonlocal implied
        if explicit:
            k = _format_int(explicit) - 1
        else:
            k = implied
            implied += 1
        if k >= nargs:
            raise RError("too few arguments", call)
        used.add(k)
        return k

    while True:
        at = f.find("%", start)
        if at < 0:
            pieces.append(f[start:])
            break
        pieces.append(f[start:at])
        if f.startswith("%%", at):
            pieces.append("%")
            start = at + 2
            continue
        conversion = _CONV.search(f, at + 1)
        end = len(f) if conversion is None else conversion.end()
        spec = _SPEC.fullmatch(f, at, end)
        if spec is None:
            invalid = f[at:end]
            if conversion is None:
                pieces.append(RError("unrecognised format specification '%s'" % invalid, call))
            else:
                try:
                    take(None)
                except RError as error:
                    pieces.append(error)
                else:
                    pieces.append(NotSupported("sprintf()'s format specification '%s'" % invalid))
            break
        width, prec = spec.group("width", "prec")
        star = None
        try:
            if width.startswith("*"):
                star = take(width[1:-1])
            if prec is not None and prec.startswith("*"):
                if star is not None:
                    raise RError("at most one asterisk '*' is supported in each conversion specification", call)
                star = take(prec[1:-1])
            k = take(spec.group("index"))
        except (RError, NotSupported) as error:
            pieces.append(error)
            break
        pieces.append((spec, k, star))
        start = spec.end()
    return pieces, used


def _sprintf_fields(spec, star, vals, i, call):
    """The flags, width and precision of a conversion, and its text as R's errors quote it: R 4.5.3 quotes it without
    its argument's position and with its asterisk's value, sprintf("%1$*2$d", 1.5, 3L) erring "invalid format '%3d'"
    and sprintf("%-*d", -3L, 1.5) "invalid format '%--3d'"."""
    flags, width, prec = spec.group("flags", "width", "prec")
    shown_width, shown_prec = width, prec
    if star is not None:
        v = vals[star]
        e = v.data[i % len(v.data)]
        if v.type not in ("integer", "double") or e is None or not math.isfinite(e) or abs(e) > _INT_MAX:
            raise RError("argument for '*' conversion specification must be a number", call)
        e = int(e)
        if width.startswith("*"):
            width, shown_width = str(abs(e)), str(e)
            if e < 0:
                flags += "-"
        else:
            prec, shown_prec = e, str(e)
    text = ("%" + spec.group("flags") + shown_width + ("" if shown_prec is None else "." + shown_prec)
            + spec.group("conv"))
    return (flags, _format_int(width), (None if prec is None else prec if isinstance(prec, int) else _format_int(prec)),
            text)


def _sprintf_bytes(p):
    if isinstance(p, str):
        return sum(map(_utf8_len, p))
    if len(p) == 2:
        return p[0] * _utf8_len(p[1])
    s, a, b = p
    return sum(_utf8_len(s[j]) for j in range(a, b))


def sprintf(sess, call, args):
    fmt_v = _arg(args, "fmt")
    if not (isinstance(fmt_v, RVector) and fmt_v.type == "character"):
        raise RError("'fmt' is not a character vector", call)
    vals = [v for name, v in args if name != "fmt"]
    if any(v is NULL for v in vals):
        return RVector("character", [])
    for v in vals:
        if not isinstance(v, RVector):
            raise NotSupported("sprintf() of this kind of value")
    lens = [len(fmt_v.data)] + [len(v.data) for v in vals]
    if min(lens) == 0:
        return RVector("character", [])
    for v in vals:
        if v.type not in _USE and v.type != "complex":
            raise NotSupported("sprintf() of %s values" % v.type)
    n = max(lens)
    # (every argument recycles to the longest only if its length divides it: R 4.5.3, sprintf("%d:%d", 1:2, 1:3))
    if any(n % k for k in lens):
        raise RError("arguments cannot be recycled to the same length", call)
    # Parse a format only when reached: a later malformed format must not
    # mask an earlier conversion error. Usage is collective across formats.
    parsed, used = {}, set()
    sargs = [_Arg(v) for v in vals]
    first = [True]
    first_types = {}

    def pieces(i):
        at = i % len(fmt_v.data)
        f = fmt_v.data[at]
        if f is None:
            # (an NA format gives the string "NA": R 4.5.3, sprintf(c(NA, "%d"), 1:2) is "NA" "2")
            return ["NA"]
        if at not in parsed:
            parsed[at], arguments = _sprintf_parse(f, len(vals), call)
            used.update(arguments)
        ps = parsed[at]
        out = []
        for p in ps:
            if isinstance(p, str):
                out.append(p)
            elif isinstance(p, (RError, NotSupported)):
                raise p
            else:
                spec, k, star = p
                flags, width, prec, text = _sprintf_fields(spec, star, vals, i, call)
                if first[0] and i == 0:
                    sargs[k].convert(sess, call, text, spec.group("conv"))
                    first_types[spec.start()] = sargs[k].type
                rendered = sargs[k].pieces(i, spec, text, flags, width, prec, call,
                                          first_types.get(spec.start()) if i == 0 else None)
                size = sum(map(_sprintf_bytes, rendered))
                plain_string = (spec.group("conv") == "s" and not spec.group("flags")
                                and not spec.group("width") and spec.group("prec") is None)
                if size > _SPRINTF_BYTES and not plain_string:
                    raise RError("required resulting string length %d is greater than maximal %d" %
                                 (size, _SPRINTF_BYTES), call)
                out.extend(rendered)
        if i == 0:
            first[0] = False
        return out
    held, build = _built(n, pieces)
    with held:
        out = RVector("character", build())
    missing = len(vals) - len(used)
    if missing:
        subject = "one argument" if missing == 1 else "%d arguments" % missing
        detail = " '%s'" % ("NA" if fmt_v.data[0] is None else fmt_v.data[0]) if len(fmt_v.data) == 1 else ""
        sess.warn("%s not used by format%s" % (subject, detail), call)
    return out


# ---------------------------------------------------------------- format

def _trim_value(v):
    if isinstance(v, RVector) and v.data:
        e = v.data[0]
        if e is not None and e == e and (v.type != "complex" or not cplx_na(e)):
            if v.type == "character":
                if e in ("T", "TRUE", "True", "true"):
                    return True
                if e in ("F", "FALSE", "False", "false"):
                    return False
            else:
                return bool(e)
    return None


def _big_mark(args, function, call):
    mark = _arg(args, "big.mark")
    if mark is MISSING:
        return ""
    mark = _string1(mark, function + "(big.mark =)", call)
    if mark == "\\":
        # (a lone backslash marks nothing: R 4.5.3 inserts the mark as a replacement text, where a backslash escapes
        # the next character, so formatC(12345L, big.mark = "\\"), prettyNum and format give "12345")
        return ""
    if mark and (len(mark) != 1 or not mark.isascii() or not mark.isprintable() or mark in "0123456789.+-"):
        raise NotSupported(function + "() with this 'big.mark'")
    return mark


def _group_digits(s, mark):
    if not mark:
        return s
    match = re.match(r" *[+-]?([0-9]+)", s)
    if match is None:
        return s
    a, b = match.span(1)
    first = a + (b - a - 1) % 3 + 1
    return s[:first] + "".join(mark + s[i:i + 3] for i in range(first, b, 3)) + s[b:]


def _refuse_near_half(vals, digits, shown):
    """Refuses numbers so close to half a unit that R's rounding isn't known (fmt.half_unit_choices), where shown, what
    is seen of a layout made with one way to round them, isn't the same for all."""
    ways = fmt.half_unit_choices(vals, digits)
    if ways is None or len({shown(kept) for kept in ways}) > 1:
        raise NotSupported("big.mark with a number this close to half a unit of its last digit, this large or small")


def pretty_num(sess, call, args):
    if any(name not in ("x", "big.mark") for name, _ in args):
        raise NotSupported("prettyNum() with additional decoration controls")
    x = _arg(args, "x")
    if not isinstance(x, RVector) or x.type not in ("integer", "double") or x.attrs:
        raise NotSupported("prettyNum() of this kind of value")
    mark = _big_mark(args, "prettyNum", call)
    digits, scipen = sess.options["digits"], sess.options["scipen"]
    if mark and x.type == "double":
        for v in x.data:
            # (each in its own layout)
            _refuse_near_half((v,), digits, lambda kept: fmt._layout_widths((v,), digits, scipen, kept))

    def raw(i):
        v = x.data[i]
        # (each number in its own field, a column wider when it rounds up to a power of ten from 1e28 on: R 4.5.3,
        # prettyNum(9.9999999e29, big.mark = ",") at options(scipen = 100), rill-tests/print/test_34.R)
        text = fmt.format_real((v,), digits, scipen)[0] if x.type == "double" else fmt.format_real1(v, ("f", 0))
        return _group_digits(text, mark)
    return _formatted_strings(x, raw, 0, False, True)


def _from_string(v, sess, call, first=True):
    """A numeric argument as R reads it: its first element (unless first is False), a string as a number (R 4.5.3:
    format(1, nsmall = c("2", "bogus")) is "1.00"; "a" is NA with a warning)."""
    if first and isinstance(v, RVector) and len(v.data) > 1 and v.type in ("logical", "integer", "double", "character"):
        v = RVector(v.type, v.data[:1])
    if isinstance(v, RVector) and v.type == "character" and len(v.data) == 1:
        from .base import _integer_scalar
        k, warning = _integer_scalar(v)
        if warning:
            sess.warn(warning, call)
        return RVector("integer", [k])
    return v


# scientific = FALSE's penalty: past any width
_FIXED = _INT_MAX - 1000


def _scipen(v, sess, call):
    """format(scientific =) as the penalty fmt._layout takes, and whether it is FALSE: TRUE always scientific, FALSE
    never, a number the penalty itself as an integer (out of range: NA, with R's warning), NA the session's (R 4.5.3:
    format(1e5, scientific = 2) is "100000", scientific = -2 "1e+05").  Fixed when no wider than
    the scientific text and the penalty together (?options, scipen), in whole numbers, whatever the penalty."""
    from .factors import is_factor
    if v is MISSING:
        return sess.options["scipen"], False
    if not (isinstance(v, RVector) and len(v.data) == 1 and v.type in ("logical", "integer", "double")) \
            or is_factor(v):
        raise RError("invalid 'scientific' argument", call)
    e = v.data[0]
    if e is not None and e == e and v.type == "double" and (abs(e) == math.inf or not -_INT_MAX <= int(e) <= _INT_MAX):
        sess.warn("NAs introduced by coercion to integer range", call)
        e = None
    if e is None or e != e:
        return sess.options["scipen"], False
    if v.type == "logical":
        return (-_INT_MAX if e else _FIXED), not e
    return int(e), False


def format_(sess, call, args):
    x = _arg(args, "x")
    if _arg(args, "digits") is not MISSING:
        sess.digits_set = True
    if isinstance(x, RVector) and has_class(x, "summaryDefault"):
        from .dispatch import refuse_own_method
        refuse_own_method(sess, "format", x.attrs["class"].data)
        from .stats import refuse_own_shown
        refuse_own_shown(sess, x, "format")
        if has_class(x, "Date"):
            # (whatever the other arguments, a pattern too: "cx1-date-format")
            from .stats import check_date_digits, date_strings
            digits = _arg(args, "digits")
            if digits is MISSING and sum(name is None for name, _ in call.args) > 1:
                # (its second argument is digits, format.default's is trim)
                digits = _arg(args, "trim")
            check_date_digits(sess, digits)
            return date_strings(sess, x)
        if has_class(x, "difftime"):
            from .stats import format_time_summary
            return format_time_summary(sess, x, args)
    if has_class(x, "Date"):
        cls = list(x.attrs["class"].data)
        if "AsIs" in cls and cls.index("AsIs") < cls.index("Date"):
            # (R 4.5.3 dispatches I(d) to format.AsIs, which formats each element with toString:
            # format(I(as.Date(0:1)), format = "%Y") is "1970-01-01" "1970-01-02")
            raise NotSupported("format() of an AsIs value")
        from .dates import format_date
        return format_date(sess, call, args)
    if has_class(_arg(args, "x"), "difftime"):
        from .dates import format_duration
        return format_duration(sess, call, args)
    if isinstance(x, RVector) and x.type != "character" and has_class(x, "summaryDefault"):
        from .stats import format_summary
        return format_summary(sess, call, args)
    # (strings are formatted in format.default itself, which R's errors then name: R 4.5.3, format("abc", width =
    # NA) is "Error in format.default("abc", width = NA)", with "Calls: format -> format.default")
    x = _arg(args, "x")
    if isinstance(x, RVector) and x.type == "character" and not (x.attrs and "levels" in x.attrs):
        from .values import Lang, sym
        where, frames = Lang(sym("format.default"), call.args), ("format", "format.default")
    else:
        where, frames = PLAIN, ("format", "format.default", "prettyNum")
    try:
        return _format(sess, where, args)
    except RError as e:
        if e.call is where:
            e.frames = frames
        raise


def _format(sess, call, args):
    for name, _ in args:
        if name not in ("x", "nsmall", "width", "trim", "digits", "scientific", "big.mark"):
            raise NotSupported("format(%s =)" % name if name else "format() with more arguments")
    from .base import _digits_integer
    x = _arg(args, "x")
    trim = _arg(args, "trim")
    if trim is not MISSING:
        # (as.logical of its first element; NA is an error, read first, as R reads trim, digits, nsmall and width in
        # that order: R 4.5.3, format(1, trim = NA, width = Inf) is the trim error alone; trim = 2 and trim =
        # "TRUE" are TRUE)
        t = trim.data[0] if isinstance(trim, RVector) and trim.data else None
        if isinstance(trim, RVector) and trim.type == "character" and t is not None:
            t = {"TRUE": True, "true": True, "T": True, "True": True,
                 "FALSE": False, "false": False, "F": False, "False": False}.get(t)
        elif isinstance(trim, RVector) and trim.type in ("integer", "double", "complex") and t is not None:
            t = None if t != t else t != 0
        elif not (isinstance(trim, RVector) and trim.type == "logical"):
            t = None
        if t is None:
            raise RError("invalid 'trim' argument", call)
        trim = bool(t)
    digits = _arg(args, "digits")
    if digits is MISSING or digits is NULL:
        digits = sess.options["digits"]
    else:
        # (as.integer of its first element, 1 to 22: R 4.5.3, format(pi, digits = "3") is "3.14", digits = 2.7 is
        # 2, digits = NA "invalid value -2147483648 for 'digits' argument")
        from .base import _integer_scalar
        k, warning = _integer_scalar(digits)
        if warning:
            sess.warn(warning, call)
        if k is None or not 1 <= k <= 22:
            raise RError("invalid value %d for 'digits' argument" % (-_INT_MAX - 1 if k is None else k), call)
        digits = k
        # (max() may write a number at these digits then: vec/test_84 text-after-format)
        sess.printed_options.add((k, sess.options["scipen"]))
    nsmall = _from_string(_arg(args, "nsmall"), sess, call)
    if nsmall is MISSING:
        nsmall = 0
    else:
        # (R 4.5.3 takes 0 to 20 decimals, truncated toward zero: format(1, nsmall = 2.5) is "1.00", nsmall = -0.5
        # "1", nsmall = 21 an error)
        k, warning = _digits_integer(nsmall)
        if warning:
            sess.warn(warning, call)
        if k is None or not 0 <= k <= 20:
            raise RError("invalid 'nsmall' argument", call)
        nsmall = k
    width = _arg(args, "width")
    if width is MISSING or width is NULL:
        width = 0
    else:
        # (as.integer of its first element, strings and complex values as R coerces them; NA, out of range or
        # none is an error, a negative width pads nothing: R 4.5.3, format(1, width = Inf) warns "NAs introduced
        # by coercion to integer range" before its error, width = 4+1i is 4 with "imaginary parts discarded")
        from .base import _integer_scalar
        if isinstance(width, RVector) and width.type == "complex" and width.data and width.data[0] is not None:
            z = width.data[0]
            if z.imag == z.imag and z.imag != 0 and z.real == z.real and abs(z.real) != math.inf \
                    and not -_INT_MAX <= int(z.real) <= _INT_MAX:
                # (R 4.5.3's warning there depends on the value: 2147483648+1i warns of the imaginary part,
                # -2147483648+1i of the range)
                raise NotSupported("format(width =) of a complex value with an imaginary part, out of range")
        k, warning = _integer_scalar(width)
        if warning:
            sess.warn(warning, call)
        if k is None:
            raise RError("invalid 'width' argument", call)
        width = k
    # (scientific = is read after nsmall and width: R 4.5.3, format(1, nsmall = 21, scientific = -Inf) is the nsmall
    # error alone)
    scipen, fixed = _scipen(_arg(args, "scientific"), sess, call)
    trim = False if trim is MISSING else trim
    if not isinstance(x, RVector):
        raise NotSupported("format() of this kind of value")
    from .factors import is_factor, labels_of
    if is_factor(x):
        # (a factor formats as its labels, left-justified like strings, its names kept: R 4.5.3)
        nm = _names(x)
        x = RVector("character", labels_of(x), {"names": nm} if nm is not None else None)
    field_width = 0
    if x.type == "double":
        (kind, d), width_e, _ = fmt._layout_widths(x.data, digits, scipen)
        field_width = width_e
        if kind == "f" and fixed \
                and any(e and abs(e) < 2.2250738585072014e-308 for e in x.data):
            # (R's fixed layout of a subnormal under scientific = FALSE depends on the value: 1.5e-315 is fixed,
            # 1e-315 scientific)
            raise NotSupported("format(scientific = FALSE) of subnormal numbers")
        if kind == "f":
            _, field_width = fmt._layout(x.data, digits, scipen, nsmall)
            d = max(d, nsmall)
        raw = lambda e: fmt.format_real1(e, (kind, d))
    elif x.type == "complex":
        opts = fmt.Options(digits, scipen)
        if trim or _arg(args, "big.mark") is not MISSING:
            raise NotSupported("format() of complex values with trim or numeric decoration")
        # Each double component needs at most 309 integer digits and at
        # most 324 decimal places in a fixed layout.
        with mem.reserve(0, "character", (len(x.data) * 4, "character"),
                         extra_bytes=len(x.data) * (2 * (309 + 346 + 3)) * 2):
            parts = fmt.format_complex(x.data, opts, nsmall, width)
            return _formatted_strings(x, parts.__getitem__, 0, False, True)
    elif x.type == "integer":
        raw = lambda e: "NA" if e is None else str(e)
    elif x.type == "logical":
        raw = lambda e: "NA" if e is None else ("TRUE" if e else "FALSE")
    elif x.type == "character":
        raw = lambda e: "NA" if e is None else e
    else:
        raise NotSupported("format() of %s" % x.type)
    if x.type != "character":
        # (R 4.5.3: a number's or a logical's field has at most 999 characters, a string's has no such limit,
        # rill-tests/print/test_6.R and test_7.R, width = 998, 999 and 1000)
        width = min(width, 999)
    mark = _big_mark(args, "format", call)
    if mark and x.type not in ("double", "integer"):
        raise NotSupported("format(big.mark =) of non-numeric values")
    if mark and x.type == "double":
        def shown(kept):
            (how, places), sci, fixed = fmt._layout_widths(x.data, digits, scipen, kept)
            if how == "f":
                more = max(places, nsmall)
                sci, places = fixed + (more + 1 if more else 0) - (places + 1 if places else 0), more
            return how, places, None if trim else max(width, sci)
        _refuse_near_half(x.data, digits, shown)
    if mark and not trim:
        # (the strings are padded to their common width, or to width =, and then the marks go in: all come out wider by
        # the most marks any of them gets, R 4.5.3: format(1234L, width = 5, big.mark = ",") is " 1,234", and
        # format(c(99999.5, 20.62), digits = 4, big.mark = ",") " 99,999.50" "     20.62"; with trim = TRUE, width = 5
        # it is "1,234"; rill-tests/print/test_33.R)
        marks = 0
        for e in x.data:
            s = raw(e)
            width, marks = max(width, len(s)), max(marks, len(_group_digits(s, mark)) - len(s))
        width, field_width = max(width, field_width) + marks, 0
    return _formatted_strings(x, lambda i: _group_digits(raw(x.data[i]), mark),
                              max(width, field_width) if not trim else width,
                              x.type == "character", trim)


def _formatted_strings(x, raw, width, left, trim):
    # (the common width, measured one element at a time: every string is padded to it)
    cols = _columns if left else len
    w = width
    # (trim only stops numbers and logicals being padded to their common width: an explicit width still pads them,
    # and strings still pad to theirs; R 4.5.3, format(1, width = 3, trim = TRUE) is "  1", format(c("a", "bb"),
    # trim = TRUE) "a " "bb")
    if not trim or left:
        for i in range(len(x.data)):
            w = max(w, cols(raw(i)))

    def pieces(i):
        r = raw(i)
        return _padded([r], w, left, used=cols(r))
    held, build = _built(len(x.data), pieces)
    with held:
        return _keep_names("character", build(), x, names_with_dim=False)


# ---------------------------------------------------------------- base's character constants

letters = RVector("character", [chr(c) for c in range(ord("a"), ord("z") + 1)])
LETTERS = RVector("character", [chr(c) for c in range(ord("A"), ord("Z") + 1)])
MONTH_NAME = RVector("character", ["January", "February", "March", "April", "May", "June", "July", "August", "September",
                                   "October", "November", "December"])
MONTH_ABB = RVector("character", ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"])
