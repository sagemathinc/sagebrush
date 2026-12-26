"""Rounding, writing and reading numbers for tables (engine/algo-numerals-number-format, its SPEC.md says what each does).

MATLAB's round(X, N) (lib/_matlab.py) calls round_half_away; the other functions are sagebrush.numbers'.  Numbers are
rounded once, on their exact decimals: those of the double (basis "exact") or its shortest decimal, as Python prints it
(basis "printed").  Functions that write one text a number take a number, for a str, or a list or one-dimensional array,
for a list of str.  A number that isn't one of the doubles (an int beyond 2^53) is refused, not rounded unasked.
"""

import math
from collections import namedtuple
from operator import index

import numpy as np
import _algos

_ERRORS = {-10: "the number is not finite",
           -11: "a number of digits or an exponent is out of range",
           -12: "the number style is not valid",
           -13: "not a number",
           -14: "group separators in wrong places",
           -15: "a fraction with denominator 0",
           -16: "a blank that may group digits or precede a fraction",
           -17: "the number is too large for a double",
           -18: "the uncertainty is not positive and finite",
           -19: "not a probability, or a limit below the last decimal shown",
           -20: "a number too long to write or to read"}
_MODES = {"half-even": 0, "half-up": 1, "down": 2, "up": 3, "floor": 4, "ceiling": 5}
_BASES = {"exact": 0, "printed": 1}
_MOST = 10 ** 9  # (the crate's MAX_PLACES)


class Style(namedtuple("Style", "decimal_mark group_separator first_group next_groups min_grouped_digits fraction_separator minus",
                       defaults=(".", "", 3, 3, 0, "", "-"))):
    """The marks of a numeral; group_separator "" is no grouping, next_groups 2 the Indian one."""
    __slots__ = ()

    def _texts(self):
        return [_text(t, "a mark of the style") for t in (self.decimal_mark, self.group_separator, self.fraction_separator, self.minus)]

    def _numbers(self):
        return [_count(n, "a group size of the style", least) for n, least in ((self.first_group, 1), (self.next_groups, 1), (self.min_grouped_digits, 0))]


PLAIN = Style()


def _call(kernel, arrays, numbers):
    got = _algos.call("numerals", kernel, arrays, numbers)
    if type(got) is int:
        raise ValueError(_ERRORS[got])
    return got


def _choice(name, value, table):
    if not isinstance(value, str) or value not in table:
        raise ValueError(f"{name} must be one of {', '.join(map(repr, table))}, not {value!r}")
    return table[value]


def _count(n, what, least=0):
    n = index(n)
    if not least <= n <= _MOST:
        raise ValueError(f"{what} must be from {least} to {_MOST}, not {n}")
    return n


def _text(t, what):
    if not isinstance(t, str):
        raise TypeError(f"{what} must be a str, not {type(t).__name__}")
    return t


def _bytes(t):
    # (a lone surrogate has no UTF-8; it is part of no number, nor is the character put for it)
    try:
        return t.encode()
    except UnicodeEncodeError:
        return "".join("\ufffd" if "\ud800" <= c <= "\udfff" else c for c in t).encode()


def _packed(texts):
    return np.frombuffer(b"\xff".join([_bytes(t) for t in texts]), dtype=np.uint8)


def _packed_many(texts):
    """_packed of many texts, encoded in one piece where no text has a line of its own"""
    try:
        data = np.frombuffer(bytearray("\n".join(texts).encode()), dtype=np.uint8)
    except (TypeError, UnicodeEncodeError):
        return _packed([_text(t, "a text") for t in texts])
    ends = data == 10
    if np.count_nonzero(ends) != len(texts) - 1:
        return _packed(texts)
    data[ends] = 0xFF
    return data


def _separator(texts):
    """A character that none of the texts has, and no numeral."""
    used = set("".join(texts))
    return next(c for c in map(chr, range(10, 0xD800)) if c not in used and not "+" <= c <= "9" and c != "e")


def _doubles(x):
    """x as float64, its shape kept, and where it is None (or None)"""
    a = np.asarray(x)
    if a.dtype.kind in "biuf":
        out = a.astype(np.float64)
        if a.dtype.kind in "iu" and a.dtype.itemsize == 8 and any(int(v) != w for v, w in zip(a.ravel().tolist(), out.ravel().tolist())):
            raise ValueError("a whole number that is no double: it would be rounded")
        return np.ascontiguousarray(out).reshape(a.shape), None
    if a.dtype.kind != "O":
        raise TypeError(f"numbers are needed, not {a.dtype}")
    out, missing = np.empty(a.size), np.zeros(a.size, np.uint8)
    for i, v in enumerate(a.ravel().tolist()):
        if v is None:
            out[i], missing[i] = np.nan, 1
        elif isinstance(v, (str, bytes)):
            raise TypeError(f"numbers are needed, not {type(v).__name__}")
        else:
            out[i] = float(v)
            if isinstance(v, int) and int(out[i]) != v:
                raise ValueError("a whole number that is no double: it would be rounded")
    return out.reshape(a.shape), missing if missing.any() else None


def _row(x):
    """x as a float64 row without None, and whether it was one number"""
    a, missing = _doubles(x)
    if missing is not None:
        raise TypeError("numbers are needed, not None")
    if a.ndim > 1:
        raise ValueError(f"a number or one dimension is needed, not {a.ndim}")
    return a.reshape(-1), a.ndim == 0


# ---- how long a text can get, for the kernels' `need` (they are told before they start)

def _extent(x):
    """digits before the mark and the place of the first significant digit after it, at most, of the finite numbers"""
    a = np.abs(x[np.isfinite(x) & (x != 0)])
    if a.size == 0:
        return 1, 0
    # (one more for a carry, one for log10's own rounding)
    return max(1, math.floor(math.log10(a.max())) + 3), max(0, 1 - math.floor(math.log10(a.min())))


def _numeral(whole, decimals, exponent, style, size=lambda t: len(_bytes(t))):
    """bytes (or what else size counts) of a numeral with so many digits, at most"""
    point, group, fraction, minus = map(size, style._texts())
    n = 2 * minus + whole + point + decimals + (whole // min(style.first_group, style.next_groups) + 1) * group
    return n + (decimals // 3 + 1) * fraction + (exponent + 3 if exponent else 0)


# ---- rounding

def _rounded(x, digits, significant, mode, basis):
    a, missing = _doubles(x)
    if missing is not None:
        raise TypeError("numbers are needed, not None")
    digits = index(digits)
    if abs(digits) > _MOST or (significant and digits < 1):
        raise ValueError(_ERRORS[-11])
    values, _ = _call("round", (a.reshape(-1),), (significant, digits, _choice("mode", mode, _MODES), _choice("basis", basis, _BASES)))
    return values.reshape(a.shape) if a.ndim else float(values[0])


def round_decimals(x, digits=0, *, mode="half-even", basis="exact"):
    """The doubles nearest to x rounded to so many decimals (tens, hundreds for -1, -2); NaN and infinities stay."""
    return _rounded(x, digits, False, mode, basis)


def round_significant(x, digits, *, mode="half-even", basis="exact"):
    """The doubles nearest to x rounded to so many significant digits; NaN and infinities stay."""
    return _rounded(x, digits, True, mode, basis)


def round_half_away(x, digits, significant):
    """MATLAB's round(x, digits) of a float64 row: what _round_shortest of lib/_matlab.py gives for each finite number
    that isn't zero.  The shortest decimal is rounded, half away from zero; a number whose x*10^k is one unit in the
    last place below a tie is a tie too."""
    # (beyond a double's digits it makes no difference how many there are)
    digits = max(-10 ** 6, min(digits, 10 ** 6))
    r, exponents = _call("round", (x,), (significant, digits, 1, 1))
    k = digits - 1 - exponents if significant else np.full(x.shape, float(digits))
    at = np.flatnonzero((np.abs(k) <= 22) & (k != 0))
    k, a = k[at], np.abs(x[at])
    power = np.array([float(10 ** i) for i in range(23)])[np.abs(k).astype(np.int64)]
    with np.errstate(over="ignore"):
        scaled = np.where(k > 0, a * power, a / power)
    whole = np.floor(scaled)
    tie = (scaled < 2.0 ** 42) & (scaled >= np.nextafter(whole + 0.5, 0.0))
    at, k, power, m = at[tie], k[tie], power[tie], whole[tie] + 1
    # (both factors are exact doubles, so this is rounded once, like r)
    up = np.where(k > 0, m / power, m * power)
    r[at] = np.copysign(np.maximum(np.abs(r[at]), up), x[at])
    return r


# ---- columns

Column = namedtuple("Column", "cells width scientific decimals significant")
# (real and imag: Columns without cells)
ComplexColumn = namedtuple("ComplexColumn", "cells width real imag")
# (rows of cells, to be read as cell * 10^scale)
FormattedMatrix = namedtuple("FormattedMatrix", "cells width scale")


_ALIGN = {"none": 0, "right": 1, "point": 2}
# as R's documentation describes print and format, and as pandas shows floats
_R = dict(significant=7, places=None, trim=False, min_decimals=0, notation="narrower", rounding="half-even", basis="exact", negative_zero=False,
          exponent_digits=2, missing="NA", nan="NaN", inf="Inf", zero=None, drop_trailing=False, align="right", style=PLAIN)
_PRESETS = {"r": _R,
            "pandas": dict(_R, significant=None, places=6, trim=True, min_decimals=1, notation=("range", 1e-6, 1e6, 11), negative_zero=True,
                           missing="NaN", inf="inf")}


def format_column(x, preset="r", *, unit="i", **options):
    """A column of numbers (None: a missing one) in one format, a Column; of complex ones, a ComplexColumn.

    preset "r" or "pandas", and what differs from it: significant= or places= (trim=True drops the zeros all cells end with), min_decimals,
    notation "fixed", "scientific", "narrower", ("narrower", penalty) or ("range", below, above, max_width), rounding, basis,
    negative_zero, exponent_digits, the words missing, nan, inf, zero, drop_trailing, align "none", "right" or "point", style."""
    if not isinstance(preset, str) or preset not in _PRESETS:
        raise ValueError(f"preset must be 'r' or 'pandas', not {preset!r}")
    o = dict(_PRESETS[preset])
    for name in options:
        if name not in o:
            raise TypeError(f"format_column() got an unexpected keyword argument {name!r}")
    if options.get("significant") is not None and options.get("places") is not None:
        raise ValueError("significant or places, not both")
    if options.get("places") is not None:
        o["significant"] = None
        o["trim"] = False
    elif options.get("significant") is not None:
        o["places"] = None
    o.update(options)
    if (o["significant"] is None) == (o["places"] is None):
        raise ValueError("one of significant and places is needed")
    style = o["style"]
    # the numbers
    im = None
    a = np.asarray(x)
    if a.dtype.kind == "c" or (a.dtype.kind == "O" and any(isinstance(v, (complex, np.complexfloating)) for v in a.ravel().tolist())):
        missing = np.array([v is None for v in a.ravel().tolist()], np.uint8).reshape(a.shape)
        c = np.array([0 if v is None else v for v in a.ravel().tolist()], np.complex128).reshape(a.shape)
        re, im = np.ascontiguousarray(c.real), np.ascontiguousarray(c.imag)
    else:
        re, missing = _doubles(a)
    if re.ndim != 1:
        raise ValueError(f"one dimension is needed, not {re.ndim}")
    # the options
    if o["significant"] is not None:
        kind, digits = 0, _count(o["significant"], "significant", 1)
    else:
        kind, digits = 2 if o["trim"] else 1, _count(o["places"], "places")
    least = _count(o["min_decimals"], "min_decimals")
    given = o["notation"]
    name, *par = (given,) if isinstance(given, str) else tuple(given)
    if name == "narrower" and len(par) < 2:
        notation = [2, max(-_MOST, min(index(par[0]) if par else 0, _MOST)), 0, 0]
    elif name == "range" and len(par) == 3:
        notation = [3, float(par[0]), float(par[1]), min(_count(par[2], "max_width"), _MOST)]
    elif name in ("fixed", "scientific") and not par:
        notation = [int(name == "scientific"), 0, 0, 0]
    else:
        raise ValueError(f"notation can't be {given!r}")
    exponent_digits = index(o["exponent_digits"])
    if not 1 <= exponent_digits <= 9:
        raise ValueError("exponent_digits must be from 1 to 9")
    align = _choice("align", o["align"], _ALIGN)
    words = [_text(o[w], w) for w in ("missing", "nan", "inf")]
    zero = None if o["zero"] is None else _text(o["zero"], "zero")
    texts = [*words, zero or "", _text(unit, "unit"), *style._texts()]
    # the longest cell
    def extra(t):
        return len(_bytes(t)) - len(t)
    longest = more = 0
    for part in (re,) if im is None else (re, im):
        whole, first = _extent(part)
        decimals = max(least, first + digits if kind == 0 else digits)
        fixed, scientific = _numeral(whole, decimals, 0, style), _numeral(1, digits, max(3, exponent_digits), style)
        if notation[0] == 2:
            # (fixed only where it isn't longer, before min_decimals and the marks: so many characters in all)
            room = max(0, digits + 9 + exponent_digits + max(0, notation[1]))
            whole, decimals = min(whole, room), max(least, min(decimals, room))
            fixed = min(fixed, _numeral(whole, decimals, 0, style))
        longest = max(longest, scientific if notation[0] == 1 else max(fixed, scientific))
        more = max(more, max(_numeral(whole, decimals, 9, style, extra), _numeral(1, digits, 9, style, extra)))
    # (padding counts characters: a cell can have as many as the widest, and the bytes that its own have beyond one each)
    longest = max(longest, *(len(_bytes(t)) for t in texts)) + max(more, *map(extra, texts)) + len(_bytes(style.minus)) + len(_bytes(unit))
    sep = _separator(texts)
    numbers = [kind, digits, least, *notation, _choice("rounding", o["rounding"], _MODES), _choice("basis", o["basis"], _BASES), bool(o["negative_zero"]), exponent_digits,
               bool(o["drop_trailing"]), align, zero is not None, *style._numbers(), longest]
    blob, about = _call("column", (re, missing, im, _packed([sep, *texts])), numbers)
    cells = _split(blob, sep, re.size)
    w, s, d, g, *second = (int(v) for v in about.tolist())
    if im is None:
        return Column(cells, w, bool(s), d, g)
    return ComplexColumn(cells, w, Column([], w, bool(s), d, g), Column([], second[0], bool(second[1]), second[2], second[3]))


def _split(blob, sep, n):
    return blob.tobytes().decode().split(sep) if n else []


def format_matrix(x, *, places=4, low=1e-3, high=1e3, integer_limit=1e9, rounding="half-even", basis="exact", negative_zero=False, zero="0",
                  missing="NaN", nan="NaN", inf="Inf"):
    """A matrix with one power of ten for all, a FormattedMatrix; the defaults are what MATLAB's page of `format short` describes."""
    a, gone = _doubles(x)
    if a.ndim != 2:
        raise ValueError(f"two dimensions are needed, not {a.ndim}")
    places, words = _count(places, "places"), [_text(t, "a word") for t in (missing, nan, inf)]
    texts = [_text("" if zero is None else zero, "zero"), *words]
    sep = _separator(texts)
    row = a.reshape(-1)
    longest = max(_extent(row)[0] + places + 12, *(2 * len(_bytes(t)) + 1 for t in texts)) + max(len(_bytes(t)) - len(t) for t in texts)
    blob, (width, scale) = _call("matrix", (row, gone, _packed([sep, *texts])),
                                 (places, float(low), float(high), float(integer_limit), _choice("rounding", rounding, _MODES), _choice("basis", basis, _BASES), bool(negative_zero),
                                  zero is not None, longest))
    cells = _split(blob, sep, row.size)
    columns = a.shape[1]
    return FormattedMatrix([cells[i * columns:(i + 1) * columns] for i in range(a.shape[0])], int(width), int(scale))


# ---- numbers one by one

def _texts(form, xs, one, longest, *, words=("", "", ""), par=(), rounding="half-even", basis="exact", negative_zero=False, style=PLAIN):
    words = [_text(w, "a text") for w in words]
    texts = [*style._texts(), *words]
    sep = _separator(texts)
    par = [*par, 0, 0, 0, 0, 0][:5]
    longest += sum(len(_bytes(w)) for w in words) + 8
    blob, = _call("texts", (*xs, *[None] * (3 - len(xs)), _packed([sep, *texts])),
                  (form, _choice("rounding", rounding, _MODES), _choice("basis", basis, _BASES), bool(negative_zero), *style._numbers(), *par, longest))
    out = _split(blob, sep, xs[0].size)
    return out[0] if one else out


def format_number(x, places, *, style=PLAIN, **rounding):
    """x to so many decimals in a style (a negative number of them: rounded to tens, hundreds)."""
    a, one = _row(x)
    places = index(places)
    if abs(places) > _MOST:
        raise ValueError(_ERRORS[-11])
    return _texts(0, (a,), one, _numeral(max(_extent(a)[0], 2 - places), max(0, places), 0, style), par=(places,), style=style, **rounding)


def format_significant(x, digits, *, style=PLAIN, **rounding):
    """x to so many significant digits, all of them written: 9.9996 to 4 is 10.00."""
    a, one = _row(x)
    digits, (whole, first) = _count(digits, "digits", 1), _extent(a)
    return _texts(1, (a,), one, _numeral(whole, first + digits, 0, style), par=(digits,), style=style, **rounding)


def format_percent(x, places=0, *, suffix="%", style=PLAIN, **rounding):
    """100 x to so many decimals, rounded once."""
    a, one = _row(x)
    places = _count(places, "places")
    return _texts(2, (a,), one, _numeral(_extent(a)[0] + 2, places, 0, style), words=(suffix, "", ""), par=(places,), style=style, **rounding)


def _scaled(form, x, digits, places, unit, gap, exponent_digits, rounding):
    a, one = _row(x)
    if digits is not None and places is not None:
        raise ValueError("digits or places, not both")
    kept = _count(digits, "digits", 1) if places is None else _count(places, "places")
    if exponent_digits is not None and not 1 <= index(exponent_digits) <= 9:
        raise ValueError("exponent_digits must be from 1 to 9")
    # (a binary prefix leaves what is above Qi or below 1 as it is)
    whole, first = _extent(a) if form == 4 else (4, 0)
    return _texts(form, (a,), one, _numeral(whole, first + kept, 9, PLAIN), words=(gap, unit, ""),
                  par=(places is None, kept, -1 if exponent_digits is None else index(exponent_digits)), **rounding)


def engineering(x, digits=None, *, places=None, unit="", gap=" ", exponent_digits=None, **rounding):
    """x with an SI prefix (4.70 kOhm), or, with exponent_digits=, an exponent that is a multiple of 3 (4.70e+03)."""
    return _scaled(3, x, 4 if digits is None and places is None else digits, places, unit, gap, exponent_digits, rounding)


def binary_prefix(x, digits=None, *, places=None, unit="", gap=" ", **rounding):
    """x with a prefix from Ki to Qi."""
    return _scaled(4, x, 4 if digits is None and places is None else digits, places, unit, gap, None, rounding)


def _halves(n, low, high):
    """whole numbers of 64 bits, as n = x*2^32 + y"""
    one = isinstance(n, (int, np.integer)) or (isinstance(n, np.ndarray) and n.ndim == 0)
    row = [index(n)] if one else [index(v) for v in n]
    for v in row:
        if not low <= v < high:
            raise ValueError(f"a whole number from {low} to {high - 1} is needed, not {v}")
    return (np.array([float(v >> 32) for v in row]), np.array([float(v & 0xFFFFFFFF) for v in row])), one


def format_bytes(n, digits=3, *, binary=True):
    """a count of bytes: 1.00 KiB, or 1.02 kB"""
    xs, one = _halves(n, 0, 2 ** 64)
    digits = _count(digits, "digits", 1)
    return _texts(5, xs, one, digits + 32, par=(bool(binary), digits))


def _currency(symbol, places, position, gap, negative):
    return dict(words=(symbol, gap, ""), par=(places, _choice("position", position, {"before": 0, "after": 1}),
                                              _choice("negative", negative, {"minus": 0, "parentheses": 1})))


def format_currency(x, symbol, places=2, *, position="before", gap="", negative="minus", style=PLAIN, **rounding):
    """an amount in the main unit, rounded to so many decimals"""
    a, one = _row(x)
    places = _count(places, "places")
    return _texts(6, (a,), one, _numeral(_extent(a)[0], places, 0, style), style=style, **_currency(symbol, places, position, gap, negative), **rounding)


def format_currency_minor(n, symbol, places=2, *, position="before", gap="", negative="minus", style=PLAIN):
    """an amount counted in the minor unit (cents): nothing is rounded"""
    xs, one = _halves(n, -2 ** 63, 2 ** 63)
    places = _count(places, "places")
    return _texts(7, xs, one, _numeral(20, places, 0, style), style=style, **_currency(symbol, places, position, gap, negative))


def ordinal(n):
    """1st, 2nd, 3rd, 11th"""
    n = index(n)
    a = abs(n)
    return f"{n}{'th' if 11 <= a % 100 <= 13 else {1: 'st', 2: 'nd', 3: 'rd'}.get(a % 10, 'th')}"


def format_uncertainty(x, error, error_minus=None, *, digits=None, form="parenthesis", exponent=None, plus_minus=" \u00b1 ", exponent_mark="e",
                       error_rounding="half-even", style=PLAIN, basis="printed", **rounding):
    """x and its standard uncertainty, ending in the same place: 0.83(12); with error_minus, an upper and a lower one.

    digits: so many of the uncertainty, None for the Particle Data Group's rule; form "parenthesis" 0.83(12), "full" 0.83(0.12) or
    "plus-minus" 0.83 \u00b1 0.12; exponent: None, "auto" or a common power of ten."""
    rows = [_row(v) for v in ((x, error) if error_minus is None else (x, error, error_minus))]
    one = all(o for _, o in rows)
    xs = [np.ascontiguousarray(a) for a in np.broadcast_arrays(*(a for a, _ in rows))]
    kept = 0 if digits is None else _count(digits, "digits", 1)
    if exponent is None or isinstance(exponent, str):
        power = (0 if exponent is None else _choice("exponent", exponent, {"auto": 1}), 0)
    else:
        power = (2, index(exponent))
        if abs(power[1]) > _MOST:
            raise ValueError(_ERRORS[-11])
    extents = [_extent(a) for a in xs]
    whole, first = max(w for w, _ in extents) + 1, max(f for _, f in extents)
    longest = 3 * _numeral(whole + max(0, -power[1]), first + kept + 2 + max(0, power[1]), 9, style) + 16
    return _texts(9 if len(xs) == 3 else 8, xs, one, longest, words=(plus_minus, exponent_mark, ""), style=style, basis=basis,
                  par=(kept, _choice("form", form, {"parenthesis": 0, "full": 1, "plus-minus": 2}), *power, _choice("error_rounding", error_rounding, _MODES)), **rounding)


def format_p_value(p, places=3, *, limit=0.001, near_one=True, leading_zero=True, style=PLAIN, basis="printed", **rounding):
    """0.032, < 0.001 or > 0.999; limit is at least 10^-places, so that no p-value is shown as 0"""
    a, one = _row(p)
    places, limit = _count(places, "places"), float(limit)
    first = _extent(np.array([limit]))[1]
    return _texts(10, (a,), one, _numeral(2, max(places, first + 17), 0, style) + 2, par=(places, limit, bool(near_one), bool(leading_zero)), style=style, basis=basis, **rounding)


# ---- reading

Numeral = namedtuple("Numeral", "value places percent parentheses fraction scientific grouped currency")
# verdict "unique", "equivalent", "ambiguous", "inconsistent" or "empty"; counts: the texts each style reads; dominant: the
# styles that read most; failures: the texts that the first of these can't read; values: NaN where missing, None unless the
# verdict is one of the first two; missing: where.
ColumnReading = namedtuple("ColumnReading", "verdict counts dominant failures values missing")


_VERDICTS = ("unique", "equivalent", "ambiguous", "inconsistent", "empty")


def _allowed(percent, parentheses, fractions, scientific):
    return bool(percent), bool(parentheses), bool(fractions), bool(scientific)


def _symbols(symbols):
    if isinstance(symbols, str):
        raise TypeError("a list of str is needed, not a str")
    return [_text(s, "a symbol or word") for s in symbols]


def parse_number(text, style=PLAIN, *, percent=True, parentheses=True, fractions=True, scientific=True, currency_symbols=()):
    """One number written in a style, a Numeral; a ValueError says why the text is none."""
    data = np.frombuffer(_bytes(_text(text, "text")), dtype=np.uint8)
    got, = _call("numeral", (data, _packed([*style._texts(), *_symbols(currency_symbols)]), np.array(style._numbers(), float)),
                 _allowed(percent, parentheses, fractions, scientific))
    value, places, *flags = got.tolist()
    return Numeral(value, int(places), *map(bool, flags))


def parse_column(texts, styles=(PLAIN,), *, missing=(), percent=True, parentheses=True, fractions=True, scientific=True, currency_symbols=()):
    """Texts read under several styles, a ColumnReading.  None, blanks and the words of `missing` are missing numbers; no style is
    chosen where two read the column differently: 1,234 is ambiguous between 1234 and 1.234."""
    if isinstance(texts, str):
        raise TypeError("a list of str is needed, not a str")
    cells = ["" if t is None else t for t in (texts.tolist() if isinstance(texts, np.ndarray) else texts)]
    data = _packed_many(cells)
    styles, symbols, words = [PLAIN._make(s) for s in styles], _symbols(currency_symbols), _symbols(missing)
    if not styles:
        raise ValueError("at least one style is needed")
    # (the crate compares the trimmed text)
    marks = _packed([*(t for s in styles for t in s._texts()), *symbols, *words])
    verdict, counts, dominant, failures, values, gone = _call(
        "read", (data, marks, np.array([n for s in styles for n in s._numbers()], float)),
        (*_allowed(percent, parentheses, fractions, scientific), len(styles), len(symbols), len(cells), 4 * max(map(len, cells), default=0)))
    read = int(verdict[0]) < 2
    return ColumnReading(_VERDICTS[int(verdict[0])], counts.tolist(), dominant.tolist(), failures.tolist(), values if read else None, gone.astype(bool) if read else None)
