"""quantile() with its nine types, IQR(), and quantile_values() for other callers.

Written from R's help pages quantile and IQR and from recorded results. The
numbers in brackets are the rows of BASIS.md; DESIGN.md explains the plan.

A quantile is described first by ranks and exact weights, without the data,
and only then looked up in the sorted observations.
"""

import math
import sys
import fractions

from .eval import NotSupported, RError
from .statjoin import has_class, sort_strings
from .values import NULL, RVector, chr_, dbl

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

ROUNDING_GUARD = 4 * sys.float_info.epsilon  # [6]
OUTSIDE_ALLOWED = 2.2e-14                    # [15]
SMALLEST_NAMED = 1e-10                       # [33]
MOST_DIGITS = 50                             # [64]


# Ranks and weights

def _guard_for(type):
    return 0.0 if type == 7 else ROUNDING_GUARD  # [6]


def _at_whole(rank, type):
    """The page's rule where the position is the whole number `rank`."""
    if type == 2:
        return [(rank, HALF), (rank + 1, HALF)]  # [8]
    if type == 3:
        return [(rank + rank % 2, Fraction(1))]  # [9]
    return [(rank, Fraction(1))]  # [7] [10]


def _between(position, type):
    """The page's rule where the position isn't whole."""
    below = math.floor(position)
    if type <= 3:
        return [(below + 1, Fraction(1))]  # [7] [8] [9]
    part = position - below
    return [(below, 1 - part), (below + 1, part)]  # [10]


def _readings(whole, position, type):
    """What the page can mean just beside the whole number `whole`. [71] [76]"""
    if type <= 3:
        otherwise = [(whole + 1, Fraction(1))]
    else:
        part = position - whole  # below 0
        otherwise = [(whole, 1 - part), (whole + 1, part)]
    return [_between(position, type), _at_whole(whole, type), otherwise]


def _computed_position(product, position, type):
    """np + m as doubles hold it, a Fraction. [59] [68]"""
    if type <= 3:
        return Fraction(float(product) + float(KNOTS[type][0]))
    return Fraction(float(position))


def _within(shares, n):
    """Ranks moved into 1 to n; two on the same observation become one. [11] [63]"""
    weights = {}
    for rank, weight in shares:
        inside = min(max(rank, 1), n)
        weights[inside] = weights.get(inside, 0) + weight
    return list(weights.items())


def _unsettled(n, p, type, place):
    return NotSupported(f"quantile type {type} at probability {float(p)!r}: for {n} "
                        f"observations {place}; what it gives isn't settled")  # [70] [75]


def _ranks(ordered, p, type, fuzz):
    """The quantile as [(rank, weight), ...]; weights are exact, sum 1. [2]"""
    n = len(ordered)
    a, b = KNOTS[type]
    product = n * Fraction(p)
    position = a + b * Fraction(p) + product  # [3]
    computed = _computed_position(product, position, type)
    zone = Fraction(fuzz) * max(n, computed)
    if zone >= HALF:
        raise _unsettled(n, p, type, "this 'fuzz' reaches past the next "
                                     "whole position")  # [74]

    whole = round(computed)
    missing = whole - computed  # above 0 just below a whole number
    if missing == 0:
        return _within(_at_whole(whole, type), n)  # [59]
    if abs(missing) > zone or (missing < 0 and type > 3):
        return _within(_between(position, type), n)  # [60] [71] [76]

    readings = [_within(shares, n) for shares in _readings(whole, position, type)]
    if type <= 3 or fuzz > ROUNDING_GUARD:
        agreed = all(shares == readings[0] for shares in readings)  # [69] [71] [76]
    else:
        used = {ordered[rank - 1] for shares in readings for rank, _ in shares}
        agreed = len(used) == 1 or not any(map(math.isinf, used))  # [72] [73]
    if not agreed:
        side = "below" if missing > 0 else "above"
        raise _unsettled(n, p, type, f"it lies just {side} a whole position")
    return readings[0]


def _mean_at(ordered, shares):
    """Weighted mean of sorted floats: a Fraction, or an infinite or NaN float."""
    infinite = {ordered[rank - 1] for rank, _ in shares
                if math.isinf(ordered[rank - 1])}
    if infinite:  # [12]
        return infinite.pop() if len(infinite) == 1 else math.nan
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
    return _values(values, probs, type, _guard_for(type))


def _values(values, probs, type, fuzz):
    if not values:
        return [math.nan] * len(probs)
    ordered = sorted(values)
    return [_quantile_at(ordered, _ranks(ordered, p, type, fuzz))
            for p in probs]


# Names

def _percent_text(percent, digits):
    """A Decimal with at most `digits` significant digits. [29] [30] [31] [33]"""
    import decimal
    if percent == 0:
        return "0"
    places = max(0, digits - 1 - percent.adjusted())
    rounded = percent.quantize(decimal.Decimal(1).scaleb(-places),
                               rounding=decimal.ROUND_HALF_EVEN,
                               context=decimal.Context(prec=60))
    text = format(rounded, "f")
    return text.rstrip("0").rstrip(".") if "." in text else text


def _percent_name(p, digits, call):
    import decimal
    if isinstance(digits, bool):
        raise NotSupported("a logical value as 'digits'")  # [53]
    if digits is None or not digits >= 1:
        raise RError("'digits' must be a number of at least 1 to write the "
                     "percentages", call)  # [35]
    if 0 < p < SMALLEST_NAMED:
        raise NotSupported("quantile() names for probabilities below 1e-10")  # [33]
    readings = (decimal.Decimal(100 * p), decimal.Decimal(repr(p)).scaleb(2))  # [32]
    texts = {_percent_text(reading, count) for reading in readings
             for count in (math.floor(digits), math.ceil(digits))}  # [32] [36]
    if len(texts) > 1:
        raise NotSupported("a quantile() name whose last digit isn't settled "
                           "for these 'digits'")
    return texts.pop() + "%"


# Arguments

def _single(value, what, call):
    """The one number (or logical) in an argument, not missing."""
    good = (isinstance(value, RVector)
            and value.type in ("logical", "integer", "double")
            and len(value.data) == 1
            and not _missing(value.data[0]))
    if not good:
        raise RError(f"'{what}' must be one number or logical value, not missing", call)
    return value.data[0]


def _number(value, what, call):
    """The one number in an argument, and whether it was a logical value."""
    return _single(value, what, call), value.type == "logical"


def _switch(given, what, default, call):
    return bool(_single(given[what], what, call)) if what in given else default  # [37]


def quantile_type(value, call):
    """The type a user gave, an R value, as an int from 1 to 9. [38] [58] [66]"""
    number, was_logical = _number(value, "type", call)
    if was_logical or number not in KNOTS:
        raise RError("'type' must be a whole number from 1 to 9", call)
    return int(number)


def _type_or_default(given, call):
    return quantile_type(given["type"], call) if "type" in given else 7  # [1]


def _fuzz_number(given, type, call):
    if "fuzz" not in given:
        return _guard_for(type)
    number, was_logical = _number(given["fuzz"], "fuzz", call)
    if was_logical:
        raise NotSupported("a logical value as 'fuzz'")  # [53]
    if not 0 <= number < 0.5:  # [39]
        raise RError("'fuzz' must be a small number, 0 or above", call)
    return float(number)


def _digits_number(given):
    """`digits` as a number, or None if unusable; judged when needed. [34]"""
    if "digits" not in given:
        return 7
    value = given["digits"]
    usable = (isinstance(value, RVector)
              and value.type in ("logical", "integer", "double")
              and len(value.data) == 1 and not _missing(value.data[0]))
    return value.data[0] if usable else None


def _missing(item):
    return item is None or (isinstance(item, (float, complex)) and item != item)


def _probabilities(given, call):
    """Floats in [0, 1], None for NA and NaN for NaN. [47] [54] [55]"""
    if "probs" not in given:
        return [0.0, 0.25, 0.5, 0.75, 1.0]  # [1]
    probs = given["probs"]
    if probs is NULL:
        return []  # [18]
    if not isinstance(probs, RVector) or _class_of(probs):
        raise NotSupported("quantile() with 'probs' that aren't a plain vector")
    only_missing = all(item is None for item in probs.data)
    if probs.type not in ("integer", "double") and not (
            probs.type == "logical" and only_missing):
        raise RError("'probs' must be numbers", call)
    return [p if _missing(p) else _inside(float(p), call) for p in probs.data]  # [13]


def _inside(p, call):
    nearest = min(max(p, 0.0), 1.0)
    if abs(p - nearest) > OUTSIDE_ALLOWED:  # this difference is exact near 0 and 1
        raise RError("each probability must lie between 0 and 1", call)  # [15]
    return nearest + 0.0  # [16]


def _class_of(x):
    held = (x.attrs or {}).get("class")
    return list(held.data) if held is not None else []


def _present(x, drop_missing, call):
    """The observations of x that aren't NA or NaN. [19]"""
    kept = [item for item in x.data if not _missing(item)]
    if len(kept) < len(x.data) and not drop_missing:
        raise RError("'x' has missing values; na.rm = TRUE leaves them out", call)
    return kept


# quantile()

def quantile(sess, call, args):
    given = {name: value for name, value in args if name is not None}  # [40]
    if "x" not in given:
        raise RError("quantile() needs observations in 'x'", call)
    x = given["x"]
    type = _type_or_default(given, call)
    fuzz = _fuzz_number(given, type, call)
    drop_missing = _switch(given, "na.rm", False, call)
    with_names = _switch(given, "names", True, call)
    probs = _probabilities(given, call)

    result = _of_vector(_plain(x), probs, type, fuzz, drop_missing, call)
    if with_names and probs:  # [28]
        digits = _digits_number(given)
        if digits is not None and digits > MOST_DIGITS and not all(map(_missing, probs)):
            sess.warn(f"'digits' is larger than {MOST_DIGITS}; the percentages are "
                      f"written with {MOST_DIGITS}", call)
            digits = MOST_DIGITS  # [64]
        names = ["" if _missing(p) else _percent_name(p, digits, call)
                 for p in probs]  # [27]
        result.attrs = {**(result.attrs or {}), "names": chr_(names)}
    return result


def _plain(x):
    if x is NULL:
        return dbl([])  # [18]
    if not isinstance(x, RVector):
        raise NotSupported("quantile() of something that isn't a vector")  # [26]
    return x


def _of_vector(x, probs, type, fuzz, drop_missing, call):
    kept_attrs = _sortable_class(x, type, call)
    if kept_attrs is None and x.type == "character" and type not in PICKING_TYPES:
        _cannot_calculate(x, "strings", call)
    if x.type == "logical" and type in PICKING_TYPES:
        raise NotSupported("quantile() of logical values with type 1 or 3")  # [20]
    observations = _present(x, drop_missing, call)
    if x.type == "complex":
        return _of_complex(observations, probs, type, fuzz)
    if type in PICKING_TYPES:
        return _picked(x.type, observations, probs, type, fuzz, kept_attrs)

    wanted = [p for p in probs if not _missing(p)]
    found = iter(_values([float(v) for v in observations], wanted, type, fuzz))
    data = [p if _missing(p) else next(found) for p in probs]  # [13]
    if not observations:
        data = [p if _missing(p) else None for p in probs]  # [17]
    return dbl(data)


def _sortable_class(x, type, call):
    """Attributes the result keeps for a class that types 1 and 3 can treat."""
    if not _class_of(x):
        return None  # [21]
    if has_class(x, "factor") and not has_class(x, "ordered"):
        if type not in PICKING_TYPES:
            _cannot_calculate(x, "a factor", call)
        raise NotSupported("quantile() of a factor that isn't ordered")  # [26]
    if not (has_class(x, "ordered") or has_class(x, "Date")):
        raise NotSupported("quantile() of an object of class "
                           + _class_of(x)[0])  # [26]
    if type not in PICKING_TYPES:
        raise RError("dates and ordered factors can only be sorted: "
                     "use type 1 or 3", call)  # [23]
    return {key: x.attrs[key] for key in ("levels", "class") if key in x.attrs}


def _cannot_calculate(x, what, call):
    """Types 2 and 4 to 9 on something without arithmetic. [65]"""
    if not x.data:
        raise NotSupported(f"quantile() of {what} without observations")
    raise RError(f"the quantile type asked for calculates with the observations, "
                 f"which {what} can't take part in", call)


def _picked(kind, observations, probs, type, fuzz, attrs):
    """Types 1 and 3: each quantile is one of the observations. [22] [23] [24]"""
    ordered = (sort_strings if kind == "character" else sorted)(observations)

    def pick(p):
        if p is None:
            return None  # [13]
        if p != p:
            return "NaN" if kind == "character" else p  # [13] [14]
        if not ordered:
            return None  # [17]
        (rank, _), = _ranks(ordered, p, type, fuzz)
        return ordered[rank - 1]

    data = [pick(p) for p in probs]
    if kind == "integer" and any(isinstance(item, float) for item in data):  # [56]
        if attrs and "levels" in attrs:  # [57]
            raise NotSupported("quantile() of an ordered factor for a NaN probability")
        kind, data = "double", [None if v is None else float(v) for v in data]
    return RVector(kind, data, attrs)


def _of_complex(observations, probs, type, fuzz):  # [25]
    if not observations or any(_missing(p) for p in probs):
        raise NotSupported("quantile() of complex numbers with nothing to "
                           "sort or with a missing probability")
    ordered = sorted(observations, key=lambda z: z.real)
    if any(z.real == w.real and z.imag != w.imag
           for z, w in zip(ordered, ordered[1:])):
        raise NotSupported("quantile() of complex numbers with equal real parts")
    real, imaginary = [z.real for z in ordered], [z.imag for z in ordered]
    return RVector("complex", [
        complex(_quantile_at(real, _ranks(real, p, type, fuzz)),
                _quantile_at(imaginary, _ranks(imaginary, p, type, fuzz)))
        for p in probs], None)


# IQR()

def iqr(sess, call, args):
    given = {name: value for name, value in args if name is not None}
    if "x" not in given:
        raise RError("IQR() needs observations in 'x'", call)
    x = given["x"]
    x = dbl([]) if x is NULL else x
    if isinstance(x, RVector) and x.type == "character" and x.data and not _class_of(x):
        raise RError("IQR() needs numbers; strings have no difference", call)  # [67]
    if not isinstance(x, RVector) or x.type not in ("logical", "integer", "double"):
        raise NotSupported("IQR() of something other than numbers")  # [44]
    if _class_of(x) and not has_class(x, "factor"):
        raise NotSupported("IQR() of an object of class " + _class_of(x)[0])  # [44]
    type = _type_or_default(given, call)
    ordered = sorted(float(v) for v in
                     _present(x, _switch(given, "na.rm", False, call), call))  # [42]
    if not ordered:
        return dbl([None])  # [43]
    upper, lower = (_mean_at(ordered, _ranks(ordered, p, type, _guard_for(type)))
                    for p in (0.75, 0.25))
    try:
        return dbl([float(upper - lower)])  # [41]
    except OverflowError:
        return dbl([math.inf])
