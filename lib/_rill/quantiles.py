"""quantile() with its nine types, IQR(), and quantile_values() for other callers.

Written from R's help pages, recorded results, what R 4.5.3 printed for our
programs (ASKED.md) and the coordinator's text (ANSWERS.md). The numbers in
brackets are the rows of BASIS.md; DESIGN.md explains the plan.

A quantile is described first by ranks and exact weights, without the data,
and only then looked up in the sorted observations.
"""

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
MEETING_TYPES = (4, 5, 6, 8, 9)                 # [140]

ROUNDING_GUARD = 4 * sys.float_info.epsilon      # [6]
OUTSIDE_ALLOWED = 100 * sys.float_info.epsilon  # [81]
MOST_DIGITS = 50                                # [64]
MANY_PROBS = 100                                # [96]
MOST_ALIGNED_DIGITS = 22                        # [97]


# Ranks and weights

def _guard_for(type):
    return 0.0 if type == 7 else ROUNDING_GUARD  # [6]


def _whole_position(position, n, type, users_fuzz):
    """The whole number a computed position stands for, or None. [136]

    `users_fuzz` is None if the default holds; only a fuzz of the user's own
    can lead to a refusal. [140] [141]
    """
    below = math.floor(position)
    if position == below:
        return below
    exact, above = Fraction(position), below + 1
    fuzz = Fraction(_guard_for(type) if users_fuzz is None else users_fuzz)
    past = exact - below
    reached = past >= HALF and exact * (1 + fuzz) >= above
    if users_fuzz is not None:
        if reached and (past == HALF or above > n):
            raise NotSupported(f"quantile() with a 'fuzz' of {users_fuzz:g}, which is "
                               f"too large for {n} observations")
        if type in MEETING_TYPES and past < fuzz:
            raise NotSupported(f"quantile() of type {type} with a 'fuzz' of {users_fuzz:g} "
                               "and a probability just above an observation's own")
    return above if reached else None


def _shares(n, p, type, users_fuzz=None):
    """Where a quantile lies among n sorted observations, found without them.

    The answer is [(rank, weight), ...], weights exact, sum 1: one pair if an
    observation is picked, two if there is something to calculate. Ranks are
    within 1 to n. [2]
    """
    a, b = KNOTS[type]
    exact = a + (n + b) * Fraction(p)  # [3]
    position = float(exact)
    whole = _whole_position(position, n, type, users_fuzz)
    upper = Fraction(1)  # the share of the observation after `rank`
    if whole is None:  # [138]
        rank = math.floor(position)
        if type in MEETING_TYPES or type == 7:
            upper = min(max(exact - rank, Fraction(0)), Fraction(1))
    else:  # [137]
        if type == 3 and whole != position and whole % 2 == 0:  # [158]
            raise NotSupported(f"quantile() of type 3 at probability {float(p)!r} for {n} observations "
                               "(it lies at an even rank, but for rounding)")
        rank = whole
        if type == 2:
            upper = HALF
        elif type != 3 or whole % 2 == 0:
            upper = Fraction(0)
    low, high = (min(max(k, 1), n) for k in (rank, rank + 1))  # [11]
    if low == high:  # [63]
        return [(low, Fraction(1))]
    return [(k, share) for k, share in ((low, 1 - upper), (high, upper)) if share]


def _mean_at(ordered, shares):
    """Weighted mean of sorted floats: a Fraction, or an infinite or NaN float."""
    unbounded = {ordered[rank - 1] for rank, _ in shares
                 if not math.isfinite(ordered[rank - 1])}
    if unbounded:  # [12]
        return unbounded.pop() if len(unbounded) == 1 else math.nan
    return sum(weight * Fraction(ordered[rank - 1]) for rank, weight in shares)


def _quantile_at(ordered, shares):
    """The quantile as a float; a single rank gives the observation itself. [52]"""
    if len(shares) == 1:
        return float(ordered[shares[0][0] - 1])
    return float(_mean_at(ordered, shares))  # [4]


def quantile_values(values, probs, type):
    """Quantiles of floats without NA or NaN, for probabilities in [0, 1]. [45]"""
    if type not in KNOTS:
        raise RError("the quantile type must be a whole number from 1 to 9", None)
    if not values:
        return [math.nan] * len(probs)
    ordered = sorted(values)
    return [_quantile_at(ordered, _shares(len(ordered), p, type)) for p in probs]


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
    if texts and (penalty < 0 or penalty > 0 and any("e" in text for text in texts)):  # [157]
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


def _users_fuzz(given, call):
    """The fuzz the user gave, or None. [78a] [139]"""
    if "fuzz" not in given:
        return None
    value = given["fuzz"]
    if not _is_number(value, "logical") or not 0 <= value.data[0] < math.inf:
        raise RError("'fuzz' must be a small number, 0 or above", call)
    if value.data[0] >= HALF:
        raise NotSupported("quantile() with a 'fuzz' of 1/2 or more")
    return float(value.data[0])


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
        if self.type == "character":  # [24]
            rank = {s: i for i, s in enumerate(sort_strings(list(set(items))))}
            return sorted(items, key=rank.get)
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


def _quantiles(sample, probs, type, users_fuzz):
    """The result without names, in the type its kind of x asks for. [142] to [145]"""
    ordered, n = sample.ordered, len(sample.ordered)
    if sample.only_sortable:
        kind, not_a_number = sample.type, "NaN" if sample.type == "character" else None

        def look_up(shares):
            return ordered[shares[0][0] - 1]
    elif sample.type == "complex":
        kind, not_a_number = "complex", complex(math.nan, math.nan)
        reals, imaginaries = [z.real for z in ordered], [z.imag for z in ordered]

        def look_up(shares):
            return complex(_quantile_at(reals, shares), _quantile_at(imaginaries, shares))
    else:
        kind, not_a_number = "double", math.nan

        def look_up(shares):
            return _quantile_at(ordered, shares)
    data = [None if p is None else not_a_number if p != p
            else look_up(_shares(n, p, type, users_fuzz)) if n else None  # [144]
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
    users_fuzz = _users_fuzz(given, call)
    drop_missing = _flag(given, "na.rm", False, call)
    with_names = _flag(given, "names", True, call)
    probs = _probabilities(given, call)
    sample = _Sample(call, given["x"], type, drop_missing)

    result = _quantiles(sample, probs, type, users_fuzz)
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
    upper, lower = (_mean_at(ordered, _shares(len(ordered), p, type)) for p in (0.75, 0.25))
    try:
        return dbl([float(upper - lower)])  # [41]
    except OverflowError:
        return dbl([math.inf])  # [48]
