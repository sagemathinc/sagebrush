"""quantile() with its nine types, IQR(), and quantile_values() for other callers.

Written from R's help pages, recorded results, what R 4.5.3 printed for our
programs (ASKED.md) and the coordinator's text (ANSWERS.md). The numbers in
brackets are the rows of BASIS.md; DESIGN.md explains the plan.

A quantile is described first by ranks and exact weights, without the data,
and only then looked up in the sorted observations.
"""

import cmath
import collections
import fractions
import math
import sys

from .eval import NotSupported, RError
from .statjoin import as_double, has_class, sort_strings
from .values import NULL, RList, RVector, chr_, dbl

Fraction = fractions.Fraction

HALF = Fraction(1, 2)
THIRD = Fraction(1, 3)

# [3] The observation of rank k belongs to the probability (k - a) / (n + b).
KNOTS = {
    1: (Fraction(0), Fraction(0)),
    2: (Fraction(0), Fraction(0)),
    3: (-HALF, Fraction(0)),
    4: (Fraction(0), Fraction(0)),
    5: (HALF, Fraction(0)),
    6: (Fraction(0), Fraction(1)),
    7: (Fraction(1), Fraction(-1)),
    8: (THIRD, THIRD),
    9: (Fraction(3, 8), Fraction(1, 4)),
}
PICKING_TYPES = (1, 3)
CALCULATING_TYPES = (4, 5, 6, 7, 8, 9)

STEP = Fraction(sys.float_info.epsilon)         # 2^-52
SURELY_ROUNDING = 2 * STEP                      # [167] [169] times the whole number
PERHAPS_ROUNDING = 6 * STEP                     # [167]
ALMOST_EQUAL = Fraction(1, 2**40)               # [161]
OUTSIDE_ALLOWED = 100 * sys.float_info.epsilon  # [81]
MOST_DIGITS = 50                                # [64]
MANY_PROBS = 100                                # [96]
MOST_ALIGNED_DIGITS = 22                        # [97]


# Ranks and weights

# `shares` is the answer as [(rank, weight), ...], weights exact, sum 1: one
# pair if an observation is picked, two if there is something to calculate.
# Ranks are within 1 to n. [2] `rival` is None, or the shares of a second answer
# that rounding leaves possible; the data must then show that both agree. [161]
_Place = collections.namedtuple("_Place", "shares rival type p n")


def _place(n, p, type):
    """Where a quantile lies among n sorted observations, found without them."""
    a, b = KNOTS[type]
    exact = a + (n + b) * Fraction(p)  # [3]
    position = float(exact)
    near = round(position)
    if position == near:  # [157]
        return _Place(_shares_if_whole(near, n, type), None, type, p, n)
    between = _shares_if_not(exact, math.floor(position), n, type)
    away, above = abs(exact - near), position > near
    zone = SURELY_ROUNDING if type == 7 else PERHAPS_ROUNDING  # [169]
    if away > zone * near or above and type in (1, 2):
        return _Place(between, None, type, p, n)  # [160] [167] [169]
    if type == 3 and near % 2 == 0:  # the answer is x[k] or x[k+1] [158] [167]
        picked, other = (_shares(k, Fraction(0), n) for k in (near, near + 1))
        return _Place(picked, None if picked == other else other, type, p, n)  # [168]
    whole = _shares_if_whole(near, n, type)
    if type != 7 and away <= SURELY_ROUNDING * near and not (above and type == 3):
        return _Place(whole, None, type, p, n)  # [160] [167]
    return _Place(between, None if whole == between else whole, type, p, n)  # [161] [169]


def _shares_if_whole(k, n, type):
    """The position is the whole number k. [137]"""
    if type == 2:
        return _shares(k, HALF, n)
    return _shares(k + 1 if type == 3 and k % 2 else k, Fraction(0), n)


def _shares_if_not(exact, below, n, type):
    """The position lies between `below` and the next whole number. [138]"""
    if type <= 3:
        return _shares(below + 1, Fraction(0), n)
    return _shares(below, min(max(exact - below, Fraction(0)), Fraction(1)), n)


def _shares(rank, upper, n):
    """Weight `upper` for the observation after `rank`, the rest for `rank`."""
    low, high = (min(max(k, 1), n) for k in (rank, rank + 1))  # [11]
    if low == high:  # [63]
        return [(low, Fraction(1))]
    return [(k, share) for k, share in ((low, 1 - upper), (high, upper)) if share]


def _unsettled(place):
    """The refusal where rounding decides and the two answers differ. [158] [161] [167] [169]"""
    return NotSupported(
        f"quantile() of type {place.type} for the probability {place.p!r} and {place.n} "
        "observations (whether it meets an observation's own probability depends on "
        "rounding, and the result differs)")


def _mean_at(ordered, shares):
    """Weighted mean of sorted floats: a Fraction, or an infinite or NaN float."""
    unbounded = {ordered[rank - 1] for rank, _ in shares
                 if not math.isfinite(ordered[rank - 1])}
    if unbounded:  # [12]
        return unbounded.pop() if len(unbounded) == 1 else math.nan
    return sum(weight * Fraction(ordered[rank - 1]) for rank, weight in shares)


def _agree(one, other, type):
    """Whether two answers, as _mean_at() gives them, count as the same. [161] [169] [172]"""
    if float(one) == float(other):
        return True
    if type not in CALCULATING_TYPES or not (isinstance(one, Fraction) and isinstance(other, Fraction)):
        return False
    smaller = min(abs(one), abs(other))
    return smaller == 0 or abs(one - other) <= ALMOST_EQUAL * smaller  # 0 has no size [172]


def _exact_at(ordered, place):
    """The quantile before its rounding, or a refusal."""
    value = _mean_at(ordered, place.shares)
    if place.rival and not _agree(value, _mean_at(ordered, place.rival), place.type):
        raise _unsettled(place)
    return value


def _quantile_at(ordered, place):
    """The quantile as a float; a single rank gives the observation itself. [52]"""
    value = _exact_at(ordered, place)
    if len(place.shares) == 1:
        return float(ordered[place.shares[0][0] - 1])
    return float(value)  # [4]


def quantile_values(values, probs, type):
    """Quantiles of floats without NA or NaN, for probabilities in [0, 1]. [45]"""
    if type not in KNOTS:
        raise RError("the quantile type must be a whole number from 1 to 9", None)
    if not values:
        return [math.nan] * len(probs)
    ordered = sorted(values)
    return [_quantile_at(ordered, _place(len(ordered), p, type)) for p in probs]


# Names

def _shortened(percent, digits):
    """A Decimal rounded to `digits` significant digits, ties to even. [31]"""
    import decimal
    return percent.normalize(decimal.Context(prec=digits, rounding=decimal.ROUND_HALF_EVEN))


def _with_places(percent, places):
    import decimal
    return format(percent.quantize(decimal.Decimal(1).scaleb(-places), rounding=decimal.ROUND_HALF_EVEN,
                                   context=decimal.Context(prec=400)), "f")


def _percent_text(percent, digits):
    """One percentage, at most `digits` significant digits. [29] [30] [154]"""
    if percent == 0:
        return "0"
    short = _shortened(percent, digits)
    if short.adjusted() > percent.adjusted():  # 95 becomes 100 with one digit
        return format(short, "f")
    text = _with_places(percent, max(0, digits - 1 - percent.adjusted()))
    return text.rstrip("0").rstrip(".") if "." in text else text


def _aligned_texts(percents, digits):
    """Many percentages, all with the same number of decimals, or all with an
    exponent if that is narrower. [96] [155]"""
    shorts = [_shortened(percent, digits) for percent in percents]
    powers = [short.adjusted() if short else 0 for short in shorts]
    after_first = [len(short.as_tuple().digits) - 1 for short in shorts]
    places = max(0, *(more - power for more, power in zip(after_first, powers)))
    figures = max(after_first)
    before_point = max(0, *powers) + 1
    fixed = before_point + (places + 1 if places else 0)
    exponent = 3 if any(abs(power) > 99 for power in powers) else 2
    if fixed <= figures + (1 if figures else 0) + 3 + exponent:
        return [_with_places(percent, places) for percent in percents]
    return [f"{float(percent):.{figures}e}" for percent in percents]


def _percent_names(probs, given, call, sess):
    import decimal
    digits = _digits_number(given, call)  # [34]
    aligned = len(probs) >= MANY_PROBS
    if aligned and digits >= MOST_ALIGNED_DIGITS + 1:  # [97]
        raise RError(f"'digits' can be at most {MOST_ALIGNED_DIGITS} to write "
                     f"{MANY_PROBS} percentages or more", call)
    if digits > MOST_DIGITS:
        sess.warn(f"'digits' is larger than {MOST_DIGITS}; the percentages are "
                  f"written with {MOST_DIGITS}", call)
        digits = MOST_DIGITS  # [64]
    digits = math.floor(digits)  # [83]
    percents = [decimal.Decimal(100 * p) for p in probs if not _missing(p)]  # [82]
    if aligned and percents:
        texts = _aligned_texts(percents, digits)
    else:
        texts = [_percent_text(percent, digits) for percent in percents]
    penalty = sess.options["scipen"]
    if texts and (penalty < 0 or penalty > 0 and any("e" in text for text in texts)):  # [173]
        raise NotSupported(f"names for quantile() under options(scipen = {penalty}) (names = FALSE leaves them out)")
    texts = iter(texts)
    return ["" if _missing(p) else next(texts) + "%" for p in probs]  # [27]


# Arguments

NOT_NUMBERS = ("factor", "Date", "POSIXct", "difftime")


def _missing(item):
    return item is None or (isinstance(item, (float, complex)) and item != item)


def _is_number(value, *also):
    """One number as an R value, without a class that makes it something else."""
    return (isinstance(value, RVector)
            and value.type in ("integer", "double") + also
            and len(value.data) == 1
            and not _missing(value.data[0])
            and not any(has_class(value, name) for name in NOT_NUMBERS))


def _flag(given, name, default, call):
    """na.rm or names as True or False. [148]"""
    if name not in given:
        return default
    value = given[name]
    if not _is_number(value, "logical"):
        raise RError(f"'{name}' must be TRUE or FALSE", call)
    return value.data[0] != 0


def quantile_type(value, call):
    """The type a user gave, an R value, as an int from 1 to 9. [38] [58] [66]"""
    if not _is_number(value) or value.data[0] not in KNOTS:
        raise RError("'type' must be a whole number from 1 to 9", call)
    return int(value.data[0])


def _type_or_default(given, call):
    return quantile_type(given["type"], call) if "type" in given else 7  # [1]


def _check_fuzz(given, type, call):
    """Only the type's own fuzz is known here; its value changes nothing. [6] [163]"""
    if "fuzz" not in given:
        return
    value = given["fuzz"]
    if not _is_number(value, "logical") or not 0 <= value.data[0] < math.inf:
        raise RError("'fuzz' must be a small number, 0 or above", call)  # [78a]
    if value.data[0] != (0 if type == 7 else 4 * STEP):
        raise NotSupported("quantile() with another 'fuzz' than the default of its type")


def _digits_number(given, call):
    """digits, looked at only when names are written. [34] [35]"""
    if "digits" not in given:
        return 7
    value = given["digits"]
    if not _is_number(value) or value.data[0] < 1:
        raise RError("'digits' must be a number of at least 1 to write the "
                     "percentages", call)
    return value.data[0]


def _probabilities(given, call):
    """Floats in [0, 1], None for NA and NaN for NaN. [47] [54] [55]"""
    if "probs" not in given:
        return [0.0, 0.25, 0.5, 0.75, 1.0]  # [1]
    probs = given["probs"]
    if probs is NULL:
        return []  # [18]
    if isinstance(probs, RList):
        if _class_of(probs):
            raise NotSupported("quantile() with a list of class "
                               f"{_class_of(probs)[0]} as 'probs'")
        if not probs.data:
            return []
    elif isinstance(probs, RVector) and has_class(probs, "factor"):
        raise NotSupported("quantile() with a factor as 'probs'")
    if (not isinstance(probs, RVector)
            or probs.type not in ("logical", "integer", "double")):
        raise RError("'probs' must be numbers", call)
    return [p if _missing(p) else _inside(float(p), call) for p in probs.data]  # [13]


def _inside(p, call):
    nearest = min(max(p, 0.0), 1.0)
    if abs(p - nearest) > OUTSIDE_ALLOWED:  # this difference is exact near 0 and 1
        raise RError("each probability must lie between 0 and 1", call)  # [81]
    return nearest + 0.0  # [16]


def _class_of(x):
    held = (x.attrs or {}).get("class")
    return list(held.data) if held is not None else []


# Date-times kept as a list

CLOCK_PARTS = ("sec", "min", "hour", "mday", "mon", "year", "wday", "yday", "isdst")
COUNTED_PARTS = CLOCK_PARTS[:6]
LARGEST_PART = 1_000_000  # [150]


def _moments(x, call):
    """A POSIXlt as a POSIXct vector: seconds since 1970, None if missing. [105]"""
    held = (x.attrs or {}).get("names")
    names = list(held.data) if isinstance(held, RVector) else []
    if names[:len(CLOCK_PARTS)] != list(CLOCK_PARTS) or len(x.data) < len(CLOCK_PARTS):
        raise RError("this date-time lacks one of the parts sec, min, hour, mday, mon, "
                     "year, wday, yday, isdst, or has them in another order", call)  # [109]
    zone = x.attrs.get("tzone")
    if not isinstance(zone, RVector) or zone.data[:1] not in (["UTC"], ["GMT"]):
        raise NotSupported("quantiles of a POSIXlt that isn't in UTC")
    parts = x.data[:len(COUNTED_PARTS)]
    for name, part in zip(COUNTED_PARTS, parts):  # [149]
        if (not isinstance(part, RVector) or part.type not in ("integer", "double")
                or has_class(part, "factor")):
            raise RError(f"the part '{name}' of a date-time must hold numbers", call)
    count = max(len(part.data) for part in parts)
    if count and not all(part.data for part in parts):
        raise RError("a part of this date-time is empty and others aren't", call)
    seconds = [_moment([part.data[i % len(part.data)] for part in parts])
               for i in range(count)]
    return RVector("double", seconds, {"class": chr_(["POSIXct", "POSIXt"]), "tzone": zone})


def _moment(parts):
    """Seconds since 1970 of one time, from sec, min, hour, mday, mon, year. [150]"""
    if any(_missing(part) for part in parts):
        return None
    sec, *others = parts
    if (any(abs(part) > LARGEST_PART for part in others)
            or LARGEST_PART < abs(sec) < math.inf):
        raise NotSupported("date-times with a part beyond 1,000,000")
    if any(part != math.floor(part) for part in others):  # [151]
        raise NotSupported("date-times with a fraction in another part than sec")
    if math.isinf(sec):
        return float(sec)
    minute, hour, mday, mon, year = map(int, others)
    more_years, month = divmod(mon, 12)  # [106]
    days = _days_before_month(1900 + year + more_years, month) + mday - 1
    return float(((days * 24 + hour) * 60 + minute) * 60 + Fraction(sec))


def _days_before_month(year, month):
    """Days from 1970-01-01 to the first of a month (0 to 11), Gregorian. [106]"""
    leap = year % 4 == 0 and (year % 100 != 0 or year % 400 == 0)
    lengths = (31, 28 + leap, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31)
    return _days_before_year(year) - _days_before_year(1970) + sum(lengths[:month])


def _days_before_year(year):
    """365 for each year since year 0, and one for each leap year among them."""
    last = year - 1
    return 365 * year + last // 4 - last // 100 + last // 400


# The observations

# Classes with their own printing or arithmetic, which this file doesn't know. [147]
UNKNOWN_CLASSES = ("numeric_version", "octmode", "hexmode", "roman", "integer64",
                   "yearmon", "yearqtr")


class _Sample:
    """The observations of an x: sorted, without missing values."""

    def __init__(self, call, x, type, drop_missing):
        if x is NULL:
            x = dbl([])  # [18]
        if isinstance(x, RList) and has_class(x, "POSIXlt"):
            x = _moments(x, call)
        if isinstance(x, RList) and has_class(x, "data.frame") and drop_missing:
            x = _columns_together(x)
        if not isinstance(x, RVector):
            raise RError("quantile() needs a plain vector of observations", call)  # [86]
        self.x, self.type = x, x.type
        self.is_date = has_class(x, "Date")
        self.is_ordered = has_class(x, "ordered")
        if has_class(x, "factor") and not self.is_ordered:
            raise RError("a factor must be ordered to have quantiles", call)  # [143]
        if x.type not in ("logical", "integer", "double", "complex", "character"):
            raise RError("quantile() can't sort these observations", call)  # [86]
        _refuse_unknown_class(x, "quantile()")
        self.only_sortable = self.is_date or self.is_ordered or x.type == "character"
        if self.only_sortable and type not in PICKING_TYPES:  # [143]
            raise RError("strings, dates and ordered factors have quantiles of type 1 "
                         "and 3 only", call)
        kept = [i for i, item in enumerate(x.data) if not _missing(item)]
        if len(kept) < len(x.data) and not drop_missing:
            raise RError("'x' has missing values; na.rm = TRUE leaves them out",
                         call)  # [19]
        self.ordered = self._sorted([x.data[i] for i in kept])

    def _sorted(self, items):
        if self.type == "character":
            return sort_strings(items)  # stable [165]
        if self.type == "complex":  # [145]
            return sorted(items, key=lambda z: (z.real, z.imag))
        return sorted(items)


def _refuse_unknown_class(x, function):
    for name in UNKNOWN_CLASSES:
        if has_class(x, name):
            raise NotSupported(f"{function} of an object of class {name}")


def _columns_together(frame):
    """All values of a data frame of plain numbers as one vector. [152]"""
    columns = frame.data
    if not columns or not all(
            isinstance(column, RVector) and column.data
            and column.type in ("logical", "integer", "double")
            and not _class_of(column) and "dim" not in (column.attrs or {})
            for column in columns):
        raise NotSupported("quantile() of a data frame without rows or with columns "
                           "that aren't plain numbers")
    return dbl([None if _missing(v) else float(v) for column in columns for v in column.data])


def _quantiles(sample, probs, type):
    """The result without names, in the type its kind of x asks for. [142] to [145]"""
    ordered, n = sample.ordered, len(sample.ordered)
    if sample.only_sortable:
        kind, not_a_number = sample.type, "NaN" if sample.type == "character" else None

        def look_up(place):
            picked = ordered[place.shares[0][0] - 1]
            if place.rival and picked != ordered[place.rival[0][0] - 1]:
                raise _unsettled(place)
            return picked
    elif sample.type == "complex":
        kind, not_a_number = "complex", complex(math.nan, math.nan)
        reals, imaginaries = [z.real for z in ordered], [z.imag for z in ordered]

        def look_up(place):
            for rank, _ in place.shares + (place.rival or []):  # [164]
                if not cmath.isfinite(ordered[rank - 1]):
                    raise NotSupported("quantiles of complex numbers with an infinite part")
            return complex(_quantile_at(reals, place), _quantile_at(imaginaries, place))
    else:
        kind, not_a_number = "double", math.nan

        def look_up(place):
            return _quantile_at(ordered, place)
    data = [None if p is None else not_a_number if p != p
            else look_up(_place(n, p, type)) if n else None  # [144]
            for p in probs]
    return RVector(kind, data, _lasting_attributes(sample))


def _lasting_attributes(sample):
    """What the result keeps of the attributes of x. [146]"""
    x = sample.x
    kept = {}
    if sample.is_ordered:
        return {key: x.attrs[key] for key in ("levels", "class") if key in x.attrs}
    if sample.is_date:
        return {"class": chr_(["Date"])}
    for name, also in (("POSIXct", "tzone"), ("difftime", "units"), ("noquote", None)):
        if has_class(x, name):
            kept["class"] = chr_(["POSIXct", "POSIXt"] if name == "POSIXct" else [name])
            if also in x.attrs:
                kept[also] = x.attrs[also]
    return kept or None


# quantile()

def quantile(sess, call, args):
    given = {name: value for name, value in args if name is not None}  # [40]
    if "x" not in given:
        raise RError("quantile() needs observations in 'x'", call)
    type = _type_or_default(given, call)
    _check_fuzz(given, type, call)
    drop_missing = _flag(given, "na.rm", False, call)
    with_names = _flag(given, "names", True, call)
    probs = _probabilities(given, call)
    sample = _Sample(call, given["x"], type, drop_missing)

    result = _quantiles(sample, probs, type)
    if with_names and probs:  # [28]
        names = chr_(_percent_names(probs, given, call, sess))
        result.attrs = {**(result.attrs or {}), "names": names}
    return result


# IQR()

def _as_numbers(x, call):
    """The items of x as floats and None, and whether a string couldn't be read.
    [42] [153]"""
    if x is NULL:
        return [], False  # [49]
    if isinstance(x, RList):
        if not has_class(x, "POSIXlt"):
            raise NotSupported("IQR() of a list or a data frame")
        x = _moments(x, call)
    if not isinstance(x, RVector):
        raise RError("IQR() needs numbers", call)
    if x.type not in ("logical", "integer", "double", "character"):
        raise NotSupported(f"IQR() of {x.type} values")
    _refuse_unknown_class(x, "IQR()")
    return as_double(x)


def iqr(sess, call, args):
    given = {name: value for name, value in args if name is not None}
    if "x" not in given:
        raise RError("IQR() needs observations in 'x'", call)
    type = _type_or_default(given, call)
    drop_missing = _flag(given, "na.rm", False, call)
    numbers, unreadable = _as_numbers(given["x"], call)
    ordered = sorted(float(v) for v in numbers if not _missing(v))
    if len(ordered) < len(numbers) and not drop_missing:
        raise RError("'x' has missing values; na.rm = TRUE leaves them out", call)
    if unreadable:  # [153]
        sess.warn("some strings aren't numbers and count as missing", call)
    if not ordered:
        return dbl([None])  # [43]
    upper, lower = (_exact_at(ordered, _place(len(ordered), p, type)) for p in (0.75, 0.25))
    try:
        return dbl([float(upper - lower)])  # [41]
    except OverflowError:
        return dbl([math.inf])  # [48]
