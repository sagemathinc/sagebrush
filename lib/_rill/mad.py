"""mad(): the median absolute deviation, computed exactly and rounded once.

Numbers in brackets are the rows of BASIS.md.
"""

import math

from .base import FORMALS
from .eval import NotSupported, RError
from .statjoin import has_class
from .values import NULL, RVector, dbl

DEFAULT_CONSTANT = 1.4826
INF = math.inf


# ---- Reading the arguments ------------------------------------------------

def _is_missing(value):
    return value is None or value != value


def _check_data(x, call):
    """The values of x, or an error or refusal. [2, 3]"""
    if x is None:
        raise RError("mad() needs data: 'x' was not given", call)
    if has_class(x, "factor"):
        raise RError("mad() needs numbers, and 'x' is a factor", call)
    if x is NULL or not isinstance(x, RVector):
        raise NotSupported("mad() of something other than a numeric vector")
    if x.type == "character":
        raise RError("mad() needs numbers, and 'x' holds strings", call)
    if x.type not in ("integer", "double"):
        raise NotSupported(f"mad() of a {x.type} vector")
    if x.attrs:
        raise NotSupported("mad() of a vector with " + ", ".join(sorted(x.attrs)))
    return x.data


def _one_number(value, what, call):
    """The single number in an argument; None if it is missing. [4]"""
    if isinstance(value, RVector) and value.type == "character":
        raise RError(f"'{what}' must be a number, not a string", call)
    if (not isinstance(value, RVector) or value.type not in ("integer", "double")
            or value.attrs or len(value.data) != 1):
        raise NotSupported(f"mad() with '{what}' other than one plain number")
    number = value.data[0]
    return None if _is_missing(number) else number


def _switch(given, what):
    """A TRUE/FALSE argument, FALSE when left out. [1, 6]"""
    if what not in given:
        return False
    value = given[what]
    if (not isinstance(value, RVector) or value.type != "logical"
            or len(value.data) != 1 or value.data[0] is None):
        raise NotSupported(f"mad() with '{what}' other than TRUE or FALSE")
    return bool(value.data[0])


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


def _twice_middle(ordered, low=False, high=False):
    """Twice the median, lo-median or hi-median of sorted values. [15, 16, 17]"""
    n = len(ordered)
    lower, upper = ordered[(n - 1) // 2], ordered[n // 2]
    if low:
        upper = lower
    elif high:
        lower = upper
    return _sum(lower, upper)


def _twice_distance(value, twice_center):
    """2 * |value - center|, or None where it is undefined. [18, 24]"""
    if twice_center is None:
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


# ---- The function -------------------------------------------------------------

def _mad(values, center, constant, low, high):
    """mad of numbers without missing ones, at least one. None stands for NA.

    center is a number, None for the median of the values, or the string
    "missing" for a given centre that is NA or NaN.
    """
    given_center = [] if center is None or center == "missing" else [center]
    scale = _grid(values + given_center)
    ordered = sorted(_on_grid(v, scale) for v in values)

    if center is None:
        twice_center = _twice_middle(ordered)
    elif center == "missing":
        twice_center = None
    else:
        twice_center = 2 * _on_grid(center, scale)

    distances = [_twice_distance(v, twice_center) for v in ordered]
    defined = sorted(d for d in distances if d is not None)

    if len(defined) < len(distances):
        if not (low or high):
            return None                                             # [20, 21]
        n = len(distances)
        rank = (n - 1) // 2 if low else n // 2
        if n % 2 or rank >= len(defined):                           # [22, 23]
            raise NotSupported("mad() with 'low' or 'high' where too many "
                               "distances from the centre are undefined")
        return _scaled(constant, INF, 1)

    return _scaled(constant, _twice_middle(defined, low, high), 4 * scale)


def r_mad(sess, call, args):
    given = dict(args)
    if not set(given) <= set(FORMALS["mad"].formals):
        raise NotSupported("mad() called with arguments that were not matched")

    data = _check_data(given.get("x"), call)
    center = None
    if "center" in given:
        center = _one_number(given["center"], "center", call)
        center = "missing" if center is None else center
    constant = DEFAULT_CONSTANT
    if "constant" in given:
        constant = _one_number(given["constant"], "constant", call)
        if constant is None:                                        # [5]
            raise NotSupported("mad() with a missing 'constant'")
    strip, low, high = (_switch(given, s) for s in ("na.rm", "low", "high"))

    known = [v for v in data if not _is_missing(v)]                 # [7]
    has_missing = not strip and len(known) < len(data)
    count = len(known) if strip else len(data)                      # [8]

    if (low or high) and count < 2:                                 # [9]
        raise NotSupported("mad() with 'low' or 'high' for fewer than two values")
    if low and high and count % 2 == 0:
        if has_missing:                                             # [11]
            raise NotSupported("mad() with both 'low' and 'high' and an NA value")
        raise RError("'low' and 'high' cannot be both TRUE", call)  # [10]

    if has_missing and (low or high) and "center" in given:         # [12b]
        raise NotSupported("mad() with a given 'center', 'low' or 'high', and an NA value")

    if has_missing or not known:                                    # [12, 12a, 13]
        return dbl([None])
    return dbl([_mad(known, center, constant, low, high)])          # [28]
