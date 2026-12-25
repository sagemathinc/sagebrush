"""mad(): the median absolute deviation, computed exactly and rounded once.
(For complex numbers each part of the centre and each distance is rounded, once.)

Numbers in brackets are the rows of BASIS.md.
"""

import cmath
import math

from .base import FORMALS
from .eval import NotSupported, RError
from .values import NULL, RList, RVector, chr_

DEFAULT_CONSTANT = 1.4826
INF = math.inf
MAX_INTEGER = 2 ** 31 - 1
MOST_TIMES = 5e4            # the highest frequency at which two series are compared. [119, 120]
SECONDS = {"secs": 1, "mins": 60, "hours": 3600, "days": 86400, "weeks": 604800}

# Classes that leave the numbers what they are, and the class a single element
# taken from such a vector still has (None: none). [56, 57, 59]
NUMBER_CLASSES = {
    (): None,
    ("AsIs",): "AsIs",
    ("noquote",): "noquote",
    ("summaryDefault", "table"): "table",
    ("table",): None,
    ("xtabs", "table"): None,
    ("dist",): None,
    ("ts",): None,
    ("mts", "ts", "matrix", "array"): None,
}
SPECIAL_CLASSES = {("Date",): "date", ("POSIXct", "POSIXt"): "time", ("difftime",): "span"}
UNSETTLED = object()        # in place of names that would be there or not: we don't know. [110]


class Messages:
    """What mad() says to its caller. Warnings wait until there is a value. [105]"""

    def __init__(self, sess, call):
        self.sess, self.call, self.waiting = sess, call, []

    def warn(self, text):
        self.waiting.append(text)

    def error(self, text):
        return RError(text, self.call)

    def hand_on(self):
        for text in self.waiting:
            self.sess.warn(text, self.call)


# ---- Reading the arguments ------------------------------------------------

class Operand:
    """An argument as mad() sees it.

    kind: "number", "date", "time", "span" (a difftime), "text", "factor",
    "frame", or "other" for what has no arithmetic at all.
    """

    def __init__(self, kind, values=(), type="double", attrs=None):
        attrs = {name: a for name, a in (attrs or {}).items() if a is not NULL}
        self.kind, self.values, self.type, self.attrs = kind, values, type, attrs
        self.classes = tuple(attrs["class"].data) if "class" in attrs else ()
        self.unit = attrs["units"].data[0] if kind == "span" and "units" in attrs else None
        self.dims = tuple(attrs["dim"].data) if "dim" in attrs else None
        self.length_known = True                        # not for what is no vector [82, 114]
        self.in_parts = False                           # whether it was a POSIXlt
        self.names = attrs["names"].data if "names" in attrs else None
        if self.dims and len(self.dims) == 1 and isinstance(attrs.get("dimnames"), RList):
            labels = attrs["dimnames"].data[0]
            self.names = None if labels is NULL else labels.data

    def __len__(self):
        return len(self.values)

    @property
    def is_series(self):
        return "ts" in self.classes

    @property
    def is_whole(self):
        return self.type in ("logical", "integer")


def _days_since_1970(year, month, day):
    """Days from 1970-01-01 to a date of the Gregorian calendar; month counts from 0. DESIGN.md, 6."""
    year, month = (year, month - 2) if month >= 2 else (year - 1, month + 10)   # years begin in March
    return 365 * year + year // 4 - year // 100 + year // 400 + (153 * month + 2) // 5 + day - 719469


def _from_parts(value, what):
    """A POSIXlt as a date-time in seconds. [73, 74]"""
    names = value.attrs["names"].data if "names" in value.attrs else []
    parts = dict(zip(names, value.data))
    columns = [parts.get(n) for n in ("sec", "min", "hour", "mday", "mon", "year")]
    if not all(isinstance(c, RVector) and c.type in ("integer", "double") for c in columns):
        raise NotSupported(f"mad() with '{what}' a POSIXlt without the usual parts")
    if len({len(c.data) for c in columns}) > 1:
        raise NotSupported(f"mad() with '{what}' a POSIXlt with parts of different lengths")
    zone = value.attrs.get("tzone")
    if not isinstance(zone, RVector) or not zone.data or zone.data[0] not in ("UTC", "GMT"):
        raise NotSupported(f"mad() with '{what}' a POSIXlt outside UTC (as.POSIXct() helps)")
    seconds = []
    for sec, minute, hour, day, month, year in zip(*(c.data for c in columns)):
        if any(v is not None and abs(v) == INF for v in (sec, minute, hour, day, month, year)):
            raise NotSupported(f"mad() with '{what}' a POSIXlt that isn't finite")
        if any(map(_is_missing, (sec, minute, hour, day, month, year))):
            seconds.append(None)
            continue
        whole = all(v == int(v) for v in (minute, hour, day, month, year))
        if whole and 0 <= month < 12:
            day, month, year = int(day), int(month), int(year) + 1900
            first = _days_since_1970(year, month, 1)
            after = _days_since_1970(year + month // 11, (month + 1) % 12, 1)
        if not (whole and 0 <= month < 12 and 1 <= day <= after - first
                and 0 <= hour < 24 and 0 <= minute < 60 and 0 <= sec < 60 and abs(year) < 10 ** 6):
            raise NotSupported(f"mad() with '{what}' a POSIXlt with parts outside their range")
        minutes = ((first + day - 1) * 24 + int(hour)) * 60 + int(minute)
        seconds.append(float(minutes * 60 + sec))
    year = columns[-1]
    labels = {"names": year.attrs["names"]} if year.attrs and "names" in year.attrs else None
    thing = Operand("time", seconds, "double", labels)
    thing.classes, thing.in_parts = ("POSIXct", "POSIXt"), True
    return thing


def _read(value, what):
    if value is NULL:                                               # [41]
        return Operand("number", [], "integer")
    if isinstance(value, RList):
        classes = tuple(value.attrs["class"].data) if value.attrs and "class" in value.attrs else ()
        if classes == ("data.frame",):
            return Operand("frame", value.data, "list")
        if classes == ("POSIXlt", "POSIXt"):
            return _from_parts(value, what)
        if classes:
            raise NotSupported(f"mad() with '{what}' of class {classes[0]}")
        return Operand("other", value.data, "list")
    if not isinstance(value, RVector):
        thing = Operand("other", [None])
        thing.length_known = False
        return thing
    thing = Operand("number", value.data, value.type, value.attrs)
    if "factor" in thing.classes:
        if value.type != "integer":
            raise NotSupported(f"mad() with '{what}' a factor without integer codes")
        thing.kind = "factor"
    elif value.type == "character":
        thing.kind = "text"
    elif value.type not in ("logical", "integer", "double", "complex"):
        thing.kind = "other"
    elif thing.classes in SPECIAL_CLASSES:
        thing = Operand(SPECIAL_CLASSES[thing.classes], value.data, value.type, value.attrs)
        if what != "constant" and thing.dims or value.type == "complex":
            raise NotSupported(f"mad() with '{what}' an array of dates or times")
        if thing.kind == "span" and thing.unit not in SECONDS:
            raise NotSupported("mad() with a difftime of unknown units")
    elif thing.is_series and "tsp" not in thing.attrs:
        raise NotSupported("mad() with a time series that has no times")
    elif thing.classes not in NUMBER_CLASSES or value.type == "complex" and not (
            thing.classes in ((), ("AsIs",)) or thing.is_series):   # [85, 103]
        raise NotSupported(f"mad() with '{what}' of class {thing.classes[0]}")
    return thing


def _is_missing(value):
    return value is None or value != value


def _condition(value, say):
    """na.rm as TRUE or FALSE. [42]"""
    if value is None:
        return False
    if isinstance(value, RVector) and len(value.data) == 1:
        given = value.data[0]
        is_factor = value.attrs and "class" in value.attrs and "factor" in value.attrs["class"].data
        if value.type == "character" and not is_factor:
            if given in ("T", "TRUE", "true", "True"):
                return True
            if given in ("F", "FALSE", "false", "False"):
                return False
        elif not _is_missing(given):
            return bool(given)
    raise say.error("'na.rm' must be TRUE or FALSE")


def _switch(given, what):
    """low or high. [107]"""
    if what not in given:
        return False
    value = given[what]
    if (not isinstance(value, RVector) or value.type != "logical" or len(value.data) != 1
            or value.data[0] is None or "class" in (value.attrs or {})):
        raise NotSupported(f"mad() with '{what}' anything but TRUE or FALSE")
    return bool(value.data[0])


def _chosen_half(given, count, say):
    """The half of the sorted distances whose inner end is the answer: "lower" for low,
    "upper" for high, None for the usual median. [10, 17, 107, 109, 115]"""
    chosen = [half for half, what in (("lower", "low"), ("upper", "high")) if _switch(given, what)]
    if count % 2 or not chosen:
        return None
    if len(chosen) == 2:
        raise say.error("'low' and 'high' cannot be both TRUE")
    if not count:
        raise NotSupported("mad() with 'low' or 'high' and no values")
    return chosen[0]


def _pooled(frame):
    """The values of all columns of a data frame but the missing ones; nothing is kept per column. [52, 80, 127]"""
    ranks = ("logical", "integer", "double", "complex")
    values, rank, all_numbers = [], 0, True
    for given in frame.values:
        column = _read(given, "x")
        numbers = column.kind == "number"
        if column.kind in ("frame", "other") or column.dims or numbers and column.classes not in (
                (), ("AsIs",), ("noquote",), ("ts",)):
            raise NotSupported("mad() of a data frame with columns of a special class")
        values.extend(v for v in column.values if not _is_missing(v))
        if numbers:
            rank = max(rank, ranks.index(column.type))
        else:
            all_numbers = False
    return Operand("number", values, ranks[rank]) if all_numbers else Operand("text", values, "character")


def _stripped(x):
    """x without its missing values. [8, 47, 56, 91, 114]"""
    if x.kind == "frame":
        return _pooled(x)
    if x.kind == "other":
        x.length_known = x.length_known and not any(
            isinstance(e, RVector) and len(e.data) == 1 and _is_missing(e.data[0]) for e in x.values)
        return x
    kept = [i for i, v in enumerate(x.values) if not _is_missing(v)]
    result = Operand(x.kind, [x.values[i] for i in kept], x.type)
    result.unit, result.in_parts = x.unit, x.in_parts
    if x.names is not None:
        result.names = [x.names[i] for i in kept]
    if x.dims and len(x.dims) == 1 and len(kept) > 1:
        result.dims = (len(kept),)
    if NUMBER_CLASSES.get(x.classes) or result.dims and not x.is_series:        # [68, 91]
        result.classes = x.classes
    return result


# ---- Exact arithmetic on integers and the two infinities --------------------

def _grid(numbers):
    """The least power of two that makes every finite number an integer. [14]"""
    return max((v.as_integer_ratio()[1] for v in numbers if abs(v) != INF), default=1)


def _on_grid(number, scale):
    if abs(number) == INF:
        return number
    top, bottom = number.as_integer_ratio()
    return top * (scale // bottom)


def _sum(a, b):
    """a + b, or None for the sum of opposite infinities. [19]"""
    a_infinite, b_infinite = abs(a) == INF, abs(b) == INF
    if a_infinite and b_infinite:
        return a if a == b else None
    if a_infinite:
        return a
    return b if b_infinite else a + b


def _twice_middle(ordered):
    """Twice the median of sorted values. [15, 16]"""
    n = len(ordered)
    return _sum(ordered[(n - 1) // 2], ordered[n // 2])


def _twice_distance(value, twice_center):
    """2 * |value - center|, or None where it is undefined. [18, 48]"""
    if value is None or twice_center is None:
        return None
    gap = _sum(2 * value, -twice_center)
    return None if gap is None else abs(gap)


def _scaled(constant, top, bottom):
    """constant * top / bottom as the nearest double. [25, 26, 27]"""
    if top == INF or abs(constant) == INF:
        if top == 0 or constant == 0:
            return math.nan
        return INF if constant > 0 else -INF
    p, q = constant.as_integer_ratio()
    try:
        return (p * top) / (q * bottom)
    except OverflowError:
        return INF if p > 0 else -INF


# ---- Exact arithmetic on complex numbers --------------------------------------

def _mean(a, b):
    """(a + b) / 2, exact and rounded once. [19, 121]"""
    if not (math.isfinite(a) and math.isfinite(b)):
        return a + b
    scale = _grid((a, b))
    return (_on_grid(a, scale) + _on_grid(b, scale)) / (2 * scale)


def _median_point(points):
    """The usual median of complex values without a missing one, ordered by real, then imaginary part. [51, 121]"""
    ordered = sorted(points, key=lambda z: (z.real, z.imag))
    low, high = ordered[(len(ordered) - 1) // 2], ordered[len(ordered) // 2]
    return complex(_mean(low.real, high.real), _mean(low.imag, high.imag))


def _modulus(p, c):
    """|p - c| from the exact differences, rounded once; NaN where it is undefined. [122, 123]"""
    pairs = ((p.real, c.real), (p.imag, c.imag))
    odd = [a - b for a, b in pairs if not (math.isfinite(a) and math.isfinite(b))]
    if odd:
        return INF if any(abs(d) == INF for d in odd) else math.nan
    scale = _grid((p.real, p.imag, c.real, c.imag))
    square = sum((_on_grid(a, scale) - _on_grid(b, scale)) ** 2 for a, b in pairs)
    more = max(0, 55 - square.bit_length() // 2)                    # so the root has 55 bits or more
    square <<= 2 * more
    root = math.isqrt(square)
    try:
        return (2 * root + (root * root != square)) / (scale << more + 1)
    except OverflowError:
        raise NotSupported("mad() of complex numbers with a distance beyond the largest double") from None


# ---- The distances from the centre ------------------------------------------

class Distances:
    """Twice the distances as integers over `scale`; None where undefined.

    whole: whether they count as integers; None if that isn't settled [112].
    names: a list, None, or UNSETTLED.
    in_plane: whether they are distances of complex numbers. [123]
    """

    def __init__(self, twice, scale=1, whole=False):
        self.twice, self.scale, self.whole = twice, scale, whole
        self.names, self.classes, self.unit, self.in_plane = None, (), None, False


def _real_distances(x, center, size, factors, whole, say):
    """x and center are recycled to size; center None is the median of x. [14 to 18, 50]"""
    given = [] if center is None else center.values
    scale = _grid(v for part in (x.values, given) for v in part if not _is_missing(v))

    def twice(values, times):
        return [None if _is_missing(v) else times * _on_grid(v, scale) for v in values]

    points = twice(x.values, factors[0])
    if center is not None:
        centers = [None if c is None else 2 * c for c in twice(given, factors[1])]
    elif not points or None in points:
        centers = [None]
    else:
        centers = [_twice_middle(sorted(points))]
    result = Distances([_twice_distance(points[i % len(points)], centers[i % len(centers)])
                        for i in range(size)], scale, whole)
    if whole and any(d is not None and d > 2 * MAX_INTEGER for d in result.twice):
        say.warn("a difference is too large for an integer and becomes NA")
        result.twice = [None if d is None or d > 2 * MAX_INTEGER else d for d in result.twice]
    return result


def _complex_distances(x, center, size):
    """The moduli of x - center, each the nearest double. [51, 121 to 125]"""
    def plane(values):
        return [None if v is None else complex(v) for v in values]

    points = plane(x.values)
    if center is not None:
        centers = plane(center.values)
        if size and center.type == "complex" and any(c is not None and c != c for c in centers):
            raise NotSupported("mad() with a complex 'center' that has NA or NaN in one part")      # [125]
    else:
        centers = [None if not points or any(map(_is_missing, points)) else _median_point(points)]
    moduli = []
    for i in range(size):
        p, c = points[i % len(points)], centers[i % len(centers)]
        d = math.nan if p is None or c is None else _modulus(p, c)
        moduli.append(None if d != d else d)
    scale = _grid(d for d in moduli if d is not None)
    result = Distances([None if d is None else 2 * _on_grid(d, scale) for d in moduli], scale)
    result.in_plane = True
    return result


def _rows(series):
    """The number of times of a series, and its first time and frequency."""
    times = series.attrs.get("tsp")
    times = times.data if isinstance(times, RVector) and times.type in ("integer", "double") else []
    first, last, frequency = times if len(times) == 3 and None not in times else (math.nan,) * 3
    rows = series.dims[0] if series.dims else len(series)
    if not rows or not all(map(math.isfinite, (first, last, frequency))) or frequency <= 0 or (
            abs((last - first) * frequency - (rows - 1)) > 0.01):
        raise NotSupported("mad() with a time series whose times don't fit its values")
    return rows, first, frequency


def _cut(series, start, count):
    """The values of `count` times from number `start` on, without names. [92, 94]"""
    rows = series.dims[0] if series.dims else len(series)
    part = Operand(series.kind, [v for column in range(0, len(series), rows)
                                 for v in series.values[column + start:column + start + count]], series.type)
    part.classes, part.attrs = series.classes, series.attrs
    part.dims = (count, *series.dims[1:]) if series.dims and len(series.dims) > 1 else None
    return part


def _common_times(x, center, say):
    """Two series, both cut to the times they share; plain and empty if there are none. [92, 94, 96, 99, 111, 112]"""
    (rows, first, frequency), (other_rows, other_first, other_frequency) = _rows(x), _rows(center)
    lag = 0
    if frequency > MOST_TIMES or other_frequency > MOST_TIMES:      # [119, 120]
        raise NotSupported("mad() with two time series of very high frequency")
    if x.attrs["tsp"].data != center.attrs["tsp"].data:
        apart = abs(frequency / other_frequency - 1)
        steps = (other_first - first) * frequency
        if apart >= 1e-3:
            raise say.error("the two time series have different frequencies")
        if apart > 1e-12 or frequency < 0.01 or not math.isfinite(steps):
            raise NotSupported("mad() with two time series whose times are nearly the same")
        lag = round(steps)
        if abs(steps - lag) >= 0.01:
            raise say.error("the times of one series lie between those of the other")
        if abs(steps - lag) > 1e-7:
            raise NotSupported("mad() with two time series whose times are nearly the same")
    start = max(lag, 0)
    count = min(rows, lag + other_rows) - start
    if count <= 0:
        if len(x.dims or ()) < 2 and len(center.dims or ()) < 2:
            raise say.error("the two time series have no time in common")
        if {x.kind, center.kind} != {"number"}:                     # [112]
            raise NotSupported("mad() with a series that isn't of numbers and no time in common")
        say.warn("the two time series have no time in common")
        return Operand("number", [], x.type), Operand("number", [], center.type)
    return _cut(x, start, count), _cut(center, start - lag, count)


def _check_shapes(x, center, say):
    """The size of x - center; warnings and errors where the shapes don't fit. [46, 47, 56, 92]"""
    a, b = len(x), len(center)
    if x.is_series and center.is_series:                            # already cut to common times
        pass
    elif x.is_series and not b and center.dims and center.dims[0] == a or (
            center.is_series and not a and x.dims and x.dims[0] == b):
        raise NotSupported("mad() with a time series and an empty array")   # [86]
    elif x.is_series and not 0 < b <= a or center.is_series and not 0 < a <= b:
        raise say.error("the lengths of the time series and the other vector don't fit")
    elif x.is_series != center.is_series:                           # [78]
        series, other = (x, center) if x.is_series else (center, x)
        if other.dims and not series.dims and len(other) > 1 and not other.dims[0] == len(other) == len(series):
            raise say.error("a matrix must have one row for each time of the series")

    if x.dims and center.dims and x.dims != center.dims:
        raise say.error("'x' and 'center' are arrays of different extents")
    size = max(a, b) if a and b else 0
    if not size:
        return 0
    one_array = bool(x.dims) != bool(center.dims)
    array, vector = (a, b) if x.dims else (b, a)
    if one_array and array == 1 and vector > 1:
        say.warn("an array of one value is recycled to the length of a vector")
        return size
    if size % a or size % b:
        say.warn("'x' and 'center' differ in length, and some of the values are used once more than others")
    return size


def _check_extents(x, center, say):
    """An array beside a longer vector. [47]"""
    for array, vector in ((x, center), (center, x)):
        if array.dims and not vector.dims and 1 < len(array) < len(vector):
            raise say.error("a vector is longer than the array it is combined with")


def _carry_over(result, x, center, size, factors):
    """Names and class of x - center. [49, 57, 58, 67, 93, 110]"""
    if not size:
        if len(x):
            named = not x.dims and center.names is not None and factors[1] == 1
        else:
            named = factors[0] == 1 and (center is None or not center.dims)
        result.names = x.names if named else None
        return
    sides = [s for s in (x, center) if s is not None and len(s) == size]
    arrays = [s for s in sides if s.dims]
    named = [s.names for s in arrays or sides if s.names is not None]
    result.names = named[0] if named else None
    if result.names is not None and center is not None and center.dims and len(center) == 1 < size:
        result.names = UNSETTLED
    classes = [s.classes for s in sides if s.classes]
    result.classes = next((c for c in classes if "ts" in c), classes[0] if classes else ())


def _time_unit(distances):
    """The unit for differences of date-times. [54]"""
    known = [d for d in distances.twice if d is not None]
    least = min(known, default=INF)
    if least == INF or least < 2 * 60 * distances.scale:
        return "secs"
    if least < 2 * 3600 * distances.scale:
        return "mins"
    return "hours" if least < 2 * 86400 * distances.scale else "days"


def _unfit(x, center):
    """Whether the classes of x and center have no difference. [75, 76]"""
    kinds = {x.kind, center.kind}
    special = [side.kind in SPECIAL_CLASSES.values() for side in (x, center)]
    series = [side.is_series for side in (x, center)]
    return ("factor" in kinds and (any(special) or any(series))
            or special[0] and series[1] or series[0] and special[1]
            or x.kind == "span" and center.kind in ("date", "time")
            or kinds == {"date", "time"} and (x.in_parts or center.in_parts))


def _misfits(x, center, say):
    """Two classes that have no difference: a warning, and the plain numbers count. [76]"""
    if x.in_parts or center.in_parts:                               # [75]
        raise say.error("'x' and 'center' must both be dates or both be date-times")
    say.warn("'x' and 'center' are of classes that can't be combined")
    size = _check_shapes(x, center, say)
    if not size:
        result = Distances([], whole=x.is_whole and center.is_whole)            # [118]
        _carry_over(result, x, center, 0, (1, 1))
        return result
    leading = x if len(x) == size else center
    in_series = x.is_series or center.is_series
    if not in_series and leading.kind != "span":
        raise say.error("mad() needs numbers in 'x' and 'center'")
    result = _real_distances(x, center, size, (1, 1), x.is_whole and center.is_whole, say)
    _check_extents(x, center, say)
    _carry_over(result, x, center, size, (1, 1))
    result.classes = ("ts",) if in_series else ("difftime",)
    result.unit = None if in_series else leading.unit
    return result


def _distances(x, center, say):
    """|x - center|, with the median of x if center is None. [18, 44 to 57]"""
    center_kind = x.kind if center is None else center.kind
    kinds = (x.kind, center_kind)
    if "frame" in kinds:                                            # [52, 106]
        raise say.error("mad() needs numbers, not a data frame")
    if center is None and "factor" in kinds:                        # [45]
        raise say.error("mad() needs numbers in 'x'")

    two_series = center is not None and x.is_series and center.is_series
    if two_series:
        x, center = _common_times(x, center, say)
    if center is not None and _unfit(x, center):
        if "complex" in (x.type, center.type) or {"text", "other"} & set(kinds):
            raise NotSupported("mad() with a series that isn't of real numbers and dates, times or a factor")  # [89]
        return _misfits(x, center, say)

    if "factor" in kinds:                                           # [45]
        if not (x.length_known and center.length_known):            # [82, 114]
            raise NotSupported("mad() of something of unknown length beside a factor")
        say.warn("a factor has no differences")
        return Distances([None] * (max(len(x), len(center)) if len(x) and len(center) else 0), whole=True)

    if "text" in kinds or "other" in kinds:                         # [44]
        raise say.error("mad() needs numbers in 'x' and 'center'")

    if {"date", "time"} & set(kinds) and x.kind != center_kind:     # [53, 54]
        if set(kinds) == {"date", "time"} and not (len(x) and len(center)):     # [69]
            say.warn("dates and date-times can't be combined")
            result = Distances([], whole=x.is_whole and center.is_whole)        # [118]
            _carry_over(result, x, center, 0, (1, 1))
            return result
        raise say.error("'x' and 'center' must both be dates or both be date-times")

    is_complex = "complex" in (x.type, center.type if center is not None else "")
    if "span" in kinds and is_complex:                              # [77]
        raise NotSupported("mad() with a difftime and a complex number")

    size = len(x) if center is None else _check_shapes(x, center, say)
    factors, unit = (1, 1), None
    if is_complex:
        result = _complex_distances(x, center, size)
    else:
        if x.kind == "date":
            unit = "days"
        elif "span" in kinds:                                       # [55]
            unit = x.unit or center.unit
            if center is not None and x.unit and center.unit and x.unit != center.unit:
                factors, unit = (SECONDS[x.unit], SECONDS[center.unit]), "secs"
        whole = x.kind != "date" and factors == (1, 1) and x.is_whole and (     # [50, 116]
            center.is_whole if center is not None else
            len(x) % 2 == 1 or not len(x) or any(map(_is_missing, x.values)))
        result = _real_distances(x, center, size, factors, whole, say)
        result.unit = unit
        if x.kind == "time":
            result.unit = _time_unit(result)
            result.whole = whole and result.unit == "secs"
            result.scale *= SECONDS[result.unit]
    if center is not None:
        _check_extents(x, center, say)
    _carry_over(result, x, center, size, factors)
    if two_series and not size and x.is_whole != center.is_whole:   # [112]
        result.whole = None
    return result


# ---- The middle one -----------------------------------------------------------

class Middle:
    """The median of the distances, top / bottom, or NA if top is None."""

    def __init__(self, distances, top=None, whole=None, name=(), keep=True):
        self.top, self.bottom, self.unit = top, 4 * distances.scale, distances.unit
        self.whole = distances.whole if whole is None else whole
        self.in_plane = distances.in_plane
        self.name = name                                # () for none, None for NA
        self.keep = NUMBER_CLASSES.get(distances.classes) if keep else None


def _inner_end(ordered, half, count):
    """The element of `half` next to the other half, if the sample has `count` values; None if it isn't there. [48, 115]"""
    size = count // 2
    if half == "lower":
        lower = ordered[:size]
        return lower[-1] if len(lower) == size else None
    return next(iter(ordered[size:]), None)


def _middle(distances, half, count, say):
    """The usual median (half None), or the inner end of a half of the `count` values."""
    twice, names = distances.twice, distances.names
    known = [i for i, d in enumerate(twice) if d is not None]
    if half is None:
        if not twice:                                               # [13, 49]
            return Middle(distances, name=() if names is None else None)
        if len(known) < len(twice):                                 # [12, 20, 21]
            return Middle(distances)
        top = _twice_middle(sorted(twice))
        if len(twice) % 2:
            return Middle(distances, top)
        return Middle(distances, top, whole=False, keep=False)      # [50, 57]

    chosen = _inner_end(sorted(known, key=twice.__getitem__), half, count)
    top = None if chosen is None else 2 * twice[chosen]
    if distances.classes or distances.unit:                         # [58]
        name = () if names is None else UNSETTLED if names is UNSETTLED else None if chosen is None else names[chosen]
        return Middle(distances, top, name=name)
    if chosen is None:
        raise say.error("'low' or 'high' asks for a distance that isn't there: too few are known")
    return Middle(distances, top)


# ---- The scale factor -----------------------------------------------------------

def _complex_product(factor, middle):
    """[62, 124, 126]"""
    if factor is None:
        return None
    if factor != factor:
        raise NotSupported("mad() with a complex 'constant' that has NA or NaN in one part")
    if middle.top is None:
        return None
    m = _scaled(1.0, middle.top, middle.bottom)
    if m == INF != middle.top:
        raise NotSupported("mad() with a complex 'constant' and a median distance beyond the largest double")
    factor = complex(factor)
    result = complex(factor.real * m - factor.imag * 0.0, factor.real * 0.0 + factor.imag * m)
    if result.real != result.real and result.imag != result.imag:
        raise NotSupported("mad() with a complex 'constant' and an undefined product")
    return result


def _times(constant, middle, say):
    """constant * middle, one value for each of constant. [28, 45, 57, 60 to 62]"""
    if middle.unit and (constant.kind == "frame" or constant.in_parts):         # [75, 83]
        raise say.error("'constant' must be a number")
    if constant.kind == "frame" or constant.kind == "span" and constant.type == "complex" or middle.unit and (
            constant.kind in ("factor", "date", "time") or constant.is_series):  # [84]
        raise NotSupported("mad() with this kind of 'constant'")
    if constant.kind == "factor":
        say.warn("a factor has no products")
        return RVector("logical", [None] * (len(constant) or 1), None)
    if constant.kind in ("text", "other", "date", "time"):
        raise say.error("'constant' must be a number")
    if constant.unit and middle.unit:
        raise say.error("the product of two time differences isn't defined")

    if constant.is_whole and middle.whole is None:
        raise NotSupported("mad() with two time series without a common time and a whole 'constant'")   # [112]

    unit = constant.unit or middle.unit
    type = "double"
    if constant.type == "complex":
        type = "complex"
        data = [_complex_product(c, middle) for c in constant.values]
    elif constant.is_whole and middle.whole:                        # [61, 117]
        type = "integer"
        data = [None if c is None or middle.top is None else c * middle.top // middle.bottom
                for c in constant.values]
        if any(v is not None and abs(v) > MAX_INTEGER for v in data):
            say.warn("a product is too large for an integer and becomes NA")
            data = [None if v is None or abs(v) > MAX_INTEGER else v for v in data]
    else:
        data = [c if _is_missing(c) else None if middle.top is None
                else _scaled(c, middle.top, middle.bottom) for c in constant.values]

    if middle.in_plane and middle.top not in (None, INF) and any(   # [123]
            c is not None and cmath.isfinite(c) and not cmath.isfinite(d) for c, d in zip(constant.values, data)):
        raise NotSupported("mad() of complex numbers with a result beyond the largest double")

    attrs = dict(constant.attrs)
    if not data:                                                    # [66]
        attrs = {name: a for name, a in attrs.items() if name in ("names", "dim", "dimnames")}
    elif len(data) == 1:
        if middle.name != () and "dim" not in attrs and (constant.unit or "names" not in attrs):
            if middle.name is UNSETTLED:                            # [110]
                raise NotSupported("mad() with 'low' or 'high', names, and an array of one value as 'center'")
            attrs["names"] = chr_([middle.name])
        if middle.keep and "class" not in attrs:
            attrs["class"] = chr_([middle.keep])
    if unit:
        attrs["units"], attrs["class"] = chr_([unit]), chr_(["difftime"])
    return RVector(type, data, attrs or None)


# ---- The function -------------------------------------------------------------

def r_mad(sess, call, args):
    """All arguments are read first; the order is ours. [108]"""
    given, say = dict(args), Messages(sess, call)
    if not set(given) <= set(FORMALS["mad"].formals):               # [30]
        raise NotSupported("mad() called with arguments that were not matched")
    if given.get("x") is None:
        raise say.error("mad() needs data: 'x' was not given")

    x = _read(given["x"], "x")
    center = _read(given["center"], "center") if "center" in given else None
    constant = (_read(given["constant"], "constant") if "constant" in given
                else Operand("number", [DEFAULT_CONSTANT]))
    if _condition(given.get("na.rm"), say):
        x = _stripped(x)
    distances = _distances(x, center, say)                          # an x whose length isn't known ends here [82, 114]
    half = _chosen_half(given, len(x), say)
    result = _times(constant, _middle(distances, half, len(x), say), say)
    say.hand_on()
    return result
