"""mean(), weighted.mean(), fivenum() and summary() of numbers and logical values; mean() of complex numbers.

Every finite double is a whole number times a power of two: sums and products are exact, in Python's whole numbers,
and rounded once at the end. [B12] is row 12 of BASIS.md.
"""
import fractions
import itertools
import math
import operator

from ...adapt import NULL, Held, NotSupported, RError, RList, RVector, dbl, force, is_df, is_factor, listed, reserve
from ...values import cplx_of, cplx_parts
from .results import signif, summary_counts, summary_value

Fraction, repeat, mul = fractions.Fraction, itertools.repeat, operator.mul
copysign, floor, frexp, ldexp = math.copysign, math.floor, math.frexp, math.ldexp
inf, isinf, isnan, nan = math.inf, math.isinf, math.isnan, math.nan
LARGEST_WHOLE = 2147483647
NUMBER_TYPES = ("logical", "integer", "double")
TIME_CLASSES = ("Date", "POSIXct", "POSIXlt", "POSIXt", "difftime")
OTHER_METHODS = ("octmode", "hexmode", "roman", "simple.list", "numeric_version", "integer64")
KEPT_CLASSES = ("AsIs", "noquote")           # they stay on a part of a vector
YES, NO = ("TRUE", "true", "True", "T"), ("FALSE", "false", "False", "F")


# ---- exact core ------------------------------------------------------------------------------

def _wide_multiples(values):
    """Finite doubles as multiples of 2^-1074, which divides every double."""
    for v in values:
        top, bottom = v.as_integer_ratio()
        yield top << (1075 - bottom.bit_length())


def whole_multiples(values, doubles):
    """(iterable of whole numbers, s) with value == whole * 2^-s, exactly.  [B1]"""
    if not doubles:
        return map(int, values), 0
    size = max(map(abs, values), default=0.0)
    if size == 0:
        return repeat(0, len(values)), 0
    s = 53 - frexp(min(filter(None, map(abs, values))))[1]
    if -1022 <= s <= 1023 and frexp(size)[1] + s <= 1024:
        return map(int, map(mul, values, repeat(2.0 ** s))), s
    return _wide_multiples(values), 1074


def nearest_double(p, q, s=0):
    """p/q * 2^-s, q not 0, rounded once: to nearest, ties to even.  [B2]"""
    if p == 0:
        return 0.0
    negative = (p < 0) != (q < 0)
    p, q = abs(p), abs(q)
    # 2^e <= p/q < 2^(e+1), found from the lengths and one comparison
    e = p.bit_length() - q.bit_length()
    if (p < q << e) if e >= 0 else (p << -e < q):
        e -= 1
    e -= s
    if e > 1023:
        return -inf if negative else inf
    unit = max(e - 52, -1074)
    shift = -s - unit
    if shift >= 0:
        p <<= shift
    else:
        q <<= -shift
    whole, left = divmod(p, q)
    if 2 * left > q or (2 * left == q and whole & 1):
        whole += 1
    try:
        size = ldexp(whole, unit)
    except OverflowError:
        size = inf
    return -size if negative else size


def in_doubles(value):
    """An exact value, a Fraction, as the nearest double; a double stays as it is.  [B2]"""
    return value if isinstance(value, float) else nearest_double(value.numerator, value.denominator)


def exact_mean(values, doubles):
    """Exact mean of values without missing ones: a Fraction, or NaN or an infinity.  [B1-B4, B9]"""
    if not values:
        return nan
    if doubles and any(map(isinf, values)):
        return _infinite_sum(values)
    stream, s = whole_multiples(values, doubles)
    top, low = sum(stream), len(values)
    return Fraction(top, low << s) if s >= 0 else Fraction(top << -s, low)


def _infinite_sum(values):
    up, down = inf in values, -inf in values
    return nan if up and down else inf if up else -inf


def point_between(a, b, part, parts):
    """((parts - part) a + part b) / parts, for a <= b, exact: a double or a Fraction.  [B33, B36, B39]"""
    if part == 0 or a == b:
        return float(a)
    if part == parts:
        return float(b)
    if isinf(a) or isinf(b):
        return _infinite_sum((a, b))
    return ((parts - part) * Fraction(a) + part * Fraction(b)) / parts


# ---- looking at R values ---------------------------------------------------------------------

def _attribute(v, name):
    attrs = getattr(v, "attrs", None)
    found = attrs.get(name) if attrs else None
    return list(found.data) if isinstance(found, RVector) and found.data else None


def _is_numbers(v):
    return isinstance(v, RVector) and v.type in NUMBER_TYPES


def _is_missing(v):
    return v is None or v != v


def _any_missing(v):
    return None in v.data or (v.type == "double" and any(map(isnan, v.data)))


def _refuse_class(v, who, complex_too=True):
    """Dates, complex values and classes with other rules of their own; any other class doesn't matter.  [B6, B44]"""
    for c in _attribute(v, "class") or ():
        if c in TIME_CLASSES:
            raise NotSupported("%s of dates and times" % who)
        if c in OTHER_METHODS:
            raise NotSupported("%s of an object of class '%s'" % (who, c))
    if complex_too and isinstance(v, RVector) and v.type == "complex":
        raise NotSupported("%s of complex numbers" % who)


def _is_plain_number(v):
    """One whole number or double, missing or not, that isn't a factor or a time.  [B15, B39]"""
    return (isinstance(v, RVector) and v.type in ("integer", "double") and len(v.data) == 1
            and not is_factor(v) and not any(c in TIME_CLASSES for c in _attribute(v, "class") or ()))


def _is_series(v):
    """Of class ts, with its times.  [B50]"""
    return "ts" in (_attribute(v, "class") or ()) and _attribute(v, "tsp") is not None


def _yes(flag, call):
    """na.rm of weighted.mean and fivenum, read as a condition.  [B29, B34]"""
    if isinstance(flag, RVector) and len(flag.data) == 1 and not _is_missing(flag.data[0]):
        one = flag.data[0]
        if flag.type != "character":
            return one != 0
        if one in YES or one in NO:
            return one in YES
    raise RError("'na.rm' must be one TRUE or FALSE", call)


def _present(v):
    with reserve(len(v.data), v.type):
        return [d for d in v.data if d is not None and d == d]


class _Given(dict):
    """The arguments of a call; one that isn't evaluated yet is, when it is read."""

    def __getitem__(self, name):
        return listed(force(dict.__getitem__(self, name)))

    def get(self, name):
        return self[name] if name in self else None


def _split(args, formals):
    """The named formals as a dict, and the number of further arguments."""
    known = _Given((name, value) for name, value in args if name in formals)
    return known, len(args) - len(known)


def _first(given, name, call):
    if name not in given:
        raise RError('argument "%s" is missing, with no default' % name, call)
    return given[name]


# ---- mean ------------------------------------------------------------------------------------

def _trim_share(value, call):
    """trim within 0..0.5; NaN when it is missing.  [B10, B15]"""
    if not _is_plain_number(value):
        raise RError("'trim' must be one number between 0 and 0.5", call)
    share = value.data[0]
    return nan if _is_missing(share) else min(max(share, 0), 0.5)


def _taken_from_each_end(n, share):
    """How many of n values go from each end, for 0 < share < 0.5: by the product in doubles.  [B12]"""
    return floor(n * share)


def _plain_true(flag):
    """Whether na.rm is one logical TRUE; attributes don't matter.  [B7]"""
    return isinstance(flag, RVector) and flag.type == "logical" and flag.data == [True]


def r_mean(sess, call, args):
    given, _ = _split(args, ("x", "trim", "na.rm"))                         # [B16]
    x = _first(given, "x", call)
    of_class = _attribute(x, "class")
    if of_class == ["Date"] and _is_numbers(x):                             # [B60]
        middle = _mean(sess, call, x, given)
        return RVector(middle.type, middle.data, {"class": x.attrs["class"]})
    if of_class != ["difftime"]:                                            # [B61]
        _refuse_class(x, "mean()", complex_too=False)
    return _mean(sess, call, x, given)


def _mean(sess, call, x, given):
    pairs = isinstance(x, RVector) and x.type == "complex"
    if not (pairs or _is_numbers(x)) or (is_factor(x) and x.type == "integer"):     # [B5]
        sess.warn("mean() needs numbers or logical values, so the result is NA", call)
        return dbl([None])
    strip = "na.rm" in given and _plain_true(given["na.rm"])                # [B55]
    share = _trim_share(given["trim"], call) if "trim" in given else 0
    data = _present(x) if strip else x.data
    if not data:                                                            # [B14]
        share = 0
    if share != share:                                                      # [B15]
        raise RError("'trim' is missing", call)
    if pairs:
        return _complex_mean(data, share, call)
    if not strip and _any_missing(x):                                       # [B8, B11]
        return dbl([None if share or None in data else nan])
    if share:
        return _trimmed(data, x, share)
    return dbl([in_doubles(exact_mean(data, x.type == "double"))])


def _complex_mean(data, share, call):
    """Of the real parts and of the imaginary parts, each by itself.  [B56, B57]"""
    if share:                                                               # [B58]
        raise RError("trimmed means are not defined for complex data", call)
    means = []
    for part in (0, 1):
        with reserve(len(data), "double"):
            means.append(_mean_by_place([cplx_parts(z)[part] for z in data], True))
    return RVector("complex", [cplx_of(*means)], None)


def _mean_by_place(values, doubles):
    """The mean, or the first of: NA, NaN, the second sign of infinity (NaN).  [B17, B57]"""
    if None in values or doubles and any(map(isnan, values)):
        seen = 0
        for v in values:
            if v is None:
                return None
            if v != v or (isinf(v) and seen == -v):
                return nan
            if isinf(v):
                seen = v
    return in_doubles(exact_mean(values, doubles))


def _trimmed(data, x, share):
    n = len(data)
    with reserve(n, "integer" if x.type == "logical" else x.type):  # (sorting copies)
        ranked = sorted(data)
    if share == 0.5:                                                        # [B13]
        if n % 2:
            return RVector(x.type, [ranked[n // 2]], _class_kept(x, False))
        return dbl([in_doubles(point_between(ranked[n // 2 - 1], ranked[n // 2], 1, 2))])
    cut = _taken_from_each_end(n, share)
    return dbl([in_doubles(exact_mean(ranked[cut:n - cut], x.type == "double"))])


def _class_kept(x, still_array):
    """The class attribute of a part of x, or None. table stays unless extents were lost.  [B13, B48]"""
    stay = KEPT_CLASSES + (("table",) if still_array or _attribute(x, "dim") is None else ())
    kept = [c for c in _attribute(x, "class") or () if c in stay]
    return {"class": RVector("character", kept, None)} if kept else None


# ---- weighted.mean ---------------------------------------------------------------------------

def _length(v):
    return 0 if v is NULL else len(v.data) if isinstance(v, (RVector, RList)) else 1


def r_weighted_mean(sess, call, args):
    with Held() as held:
        return _weighted_mean(sess, call, args, held)


def _weighted_mean(sess, call, args, held):
    """held: the reservation of a list made of a long w, which is read late."""
    who = "weighted.mean()"
    given, _ = _split(args, ("x", "w", "na.rm"))                            # [B32]
    x = _first(given, "x", call)                                            # [B30]
    _refuse_class(x, who)
    if "w" in given:
        w = force(dict.__getitem__(given, "w"))
        if isinstance(w, RVector) and not isinstance(w.data, list):
            held.add(reserve(len(w.data), w.type))
            w = listed(w)
        if _length(x) != _length(w):                                        # [B26]
            raise RError("'x' and 'w' must have the same length", call)
        _refuse_class(w, who)
    if is_df(x) or "w" in given and is_df(w):
        raise NotSupported("%s with a data frame" % who)
    strip = "na.rm" in given and _yes(given["na.rm"], call)
    if "w" not in given:
        return dbl([_unweighted(sess, x, strip, call)])
    if is_factor(x) or is_factor(w):                                        # [B49]
        if _is_series(x) or _is_series(w):
            raise NotSupported("%s of a factor and a time series" % who)
        return dbl([_factor_weighted(sess, call, x, w, strip)])
    for v in (x, w):                                                        # [B27]
        if isinstance(v, RVector) and v.type == "character":
            raise RError("non-numeric argument to binary operator", call)
    x, w = _operand(x, "x", call), _operand(w, "w", call)
    if not strip:                                                           # [B28, B50]
        _check_times_and_extents(x, w, call)
    return dbl([_weighted(sess, call, x, w, strip)])


def _check_times_and_extents(x, w, call):
    """Which series may be taken as their numbers; without one, extents on both sides must agree.  [B28, B50]"""
    timed = [_is_series(v) for v in (x, w)]
    times = [_attribute(v, "tsp") for v in (x, w)]
    shapes = [_attribute(v, "dim") for v in (x, w)]
    if any(span and not series for span, series in zip(times, timed)):
        raise NotSupported("weighted.mean() of numbers with times that aren't a time series")
    if all(timed):
        if times[0] != times[1]:
            raise NotSupported("weighted.mean() of two time series over different times")
        one_column = all(shape is None or shape[0] == len(x.data) for shape in shapes)
        if not one_column and not (shapes[0] == shapes[1] and len(shapes[0]) == 2):
            raise NotSupported("weighted.mean() of two time series of these extents")
    elif any(timed):
        beside = shapes[timed.index(False)]
        if beside and beside != shapes[timed.index(True)]:
            raise NotSupported("weighted.mean() of a time series and numbers of other extents")
    elif all(shapes) and shapes[0] != shapes[1]:
        raise RError("non-conformable arrays", call)


def _factor_weighted(sess, call, x, w, strip):
    """A factor can't be multiplied: a warning, then NA for every pair that counts.  [B49]"""
    if is_factor(w):
        raise RError("weights can't be a factor", call)
    if w is not NULL and not _is_numbers(w):
        raise RError("'w' must hold numbers or logical values", call)
    sess.warn("a factor has no products; they are NA", call)
    if w is NULL:
        return nan
    counts = any(u != 0 and not (strip and v is None) for v, u in zip(x.data, w.data))
    return None if counts else nan


def _operand(v, name, call):
    if v is NULL:
        return RVector("integer", [], None)
    if not _is_numbers(v):
        raise RError("'%s' must hold numbers or logical values" % name, call)
    return v


def _unweighted(sess, x, strip, call):
    if x is NULL:                                                           # [B31]
        return nan
    if isinstance(x, RVector) and x.type == "character":
        raise RError("invalid 'type' (character) of argument", call)
    if is_factor(x):                                                        # [B49]
        raise RError("a factor has no sum", call)
    x = _operand(x, "x", call)
    return _mean_by_place(_present(x) if strip and _any_missing(x) else x.data, x.type == "double")    # [B17]


def _weighted(sess, call, x, w, strip):
    xs, ws = x.data, w.data
    whole = x.type != "double" and w.type != "double"
    missing = _any_missing(x) or _any_missing(w)
    if missing:
        with reserve(len(xs), "double", (len(xs), "double")):
            if strip:                                                       # [B21]
                kept = [i for i, v in enumerate(xs) if not _is_missing(v)]
                xs, ws = [xs[i] for i in kept], [ws[i] for i in kept]
            kept = [i for i, v in enumerate(ws) if v != 0]                  # [B19]
            xs, ws = [xs[i] for i in kept], [ws[i] for i in kept]
    if whole and _product_too_large(xs, ws):                                # [B25]
        sess.warn("NAs produced by integer overflow", call)
        return None
    if missing:
        if None in xs or None in ws:                                        # [B18, B20]
            return None
        if any(map(_is_missing, xs)) or any(map(_is_missing, ws)):
            return nan

    # [B22, B23, B24]
    if w.type == "double" and any(map(isinf, ws)):
        return nan
    ints_w, _ = whole_multiples(ws, w.type == "double")
    total = sum(ints_w)
    if x.type == "double" and any(map(isinf, xs)):
        signs = [copysign(1, v) * copysign(1, u) for v, u in zip(xs, ws) if isinf(v) and u]
        if signs:
            if min(signs) != max(signs):
                return nan
            return signs[0] * (-inf if total < 0 else inf)
        with reserve(len(xs), "double", (len(xs), "double")):
            kept = [i for i, u in enumerate(ws) if u]
            xs, ws = [xs[i] for i in kept], [ws[i] for i in kept]
    ints_x, s = whole_multiples(xs, x.type == "double")
    ints_w, _ = whole_multiples(ws, w.type == "double")
    above = sum(map(mul, ints_x, ints_w))
    if total == 0:
        return nan if above == 0 else inf if above > 0 else -inf
    if above == 0:
        return 0.0 if total > 0 else -0.0
    return nearest_double(above, total, s)


def _product_too_large(xs, ws):
    def size(values):
        return max((abs(v) for v in values if v is not None), default=0)
    if size(xs) * size(ws) <= LARGEST_WHOLE:
        return False
    return any(v is not None and u is not None and abs(v * u) > LARGEST_WHOLE
               for v, u in zip(xs, ws))


# ---- fivenum ---------------------------------------------------------------------------------

def middle_pair(run):
    """The two values around the middle of a run; twice the same one if the length is odd."""
    beside = (len(run) - 1) // 2
    return run[beside], run[-1 - beside]


def _labels(x):
    """(names of the values or None, name of their dimension or None).  [B35, B46]"""
    dim = _attribute(x, "dim")
    names, over = _attribute(x, "names"), None
    if dim is not None:
        lists = (x.attrs or {}).get("dimnames")
        if len(dim) != 1:
            names = None
        elif isinstance(lists, RList) and lists.data:
            names = lists.data[0].data if isinstance(lists.data[0], RVector) else None
            over = (lists.attrs or {}).get("names")
    return (names if names and len(names) == len(x.data) else None), over


def _five_attributes(x, names, over):
    """Names, extent and class of the five numbers.  names: the five names or None.  [B46, B48]"""
    array = len(_attribute(x, "dim") or ()) == 1
    attrs = {}
    if array:
        attrs["dim"] = RVector("integer", [5], None)
    attrs.update(_class_kept(x, array) or {})
    if names is not None:
        if array:
            attrs["dimnames"] = RList([RVector("character", names, None)], {"names": over} if over else None)
        else:
            attrs["names"] = RVector("character", names, None)
    return attrs or None


def _has_missing(x):
    """Missing values in anything fivenum may be given; in a list, parts that are one missing value."""
    if isinstance(x, RVector):
        return any(map(_is_missing, x.data))
    return isinstance(x, RList) and any(isinstance(v, RVector) and len(v.data) == 1 and _is_missing(v.data[0]) for v in x.data)


def r_fivenum(sess, call, args):
    who = "fivenum()"
    given, _ = _split(args, ("x", "na.rm"))
    x = _first(given, "x", call)
    _refuse_class(x, who)
    if is_df(x):
        raise NotSupported("fivenum() of a data frame")
    nothing = RVector("logical", [None] * 5, None)                          # [B34]
    if x is NULL or ("na.rm" in given and _has_missing(x) and not _yes(given["na.rm"], call)):
        return nothing
    if not isinstance(x, RVector):                                                # [B51]
        raise RError("fivenum() needs numbers or logical values", call)
    with reserve(len(x.data), "double", (len(x.data), "integer")):
        places = [i for i, v in enumerate(x.data) if not _is_missing(v)]
        if not places:
            return nothing
        if x.type == "character":                                           # [B51]
            raise RError("fivenum() needs numbers or logical values", call)
        if is_factor(x):                                                    # [B49]
            sess.warn("a factor has no sums; they are NA", call)
            return dbl([None] * 5)
        names, over = _labels(x)
        order = sorted(places, key=x.data.__getitem__)                      # stable [B35]
        # Each number is the median of a run; the halves share the middle value.  [B33]
        half = len(order) - len(order) // 2
        runs = order[:1], order[:half], order, order[-half:], order[-1:]
        pairs = [middle_pair(run) for run in runs]
    values = [in_doubles(point_between(x.data[i], x.data[j], 1, 2)) for i, j in pairs]      # [B36]
    five = [names[i] for i, _ in pairs] if names else None
    return RVector("double", values, _five_attributes(x, five, over))


# ---- summary ---------------------------------------------------------------------------------

SIX_NAMES = ["Min.", "1st Qu.", "Median", "Mean", "3rd Qu.", "Max."]


def _type_choice(value, call):
    """quantile.type: one number, whole, 1 to 9.  [B39]"""
    if _is_plain_number(value) and not _attribute(value, "dim") and value.data[0] in range(1, 10):
        return int(value.data[0])
    raise RError("'quantile.type' must be a whole number from 1 to 9", call)


def _digits(value, call):
    """The digits for the six numbers, as signif() takes them: in turn, repeated if there are fewer.  [B40, B41]"""
    good = (isinstance(value, RVector) and value.type in NUMBER_TYPES and value.data
            and not is_factor(value))
    if not good:
        raise RError("'digits' must be a number", call)
    if len(value.data) > 6:
        raise NotSupported("summary() with more than six 'digits'")
    return RVector(value.type, value.data, None)


def quantile_place(n, p, kind):
    """Quantile p (a Fraction) of n sorted values: (j, share), the point share of the way from value j to value j + 1.  [B39]"""
    shift = {1: 0, 2: 0, 3: Fraction(-1, 2), 4: 0, 5: Fraction(1, 2), 6: p, 7: 1 - p,
             8: (p + 1) / 3, 9: p / 4 + Fraction(3, 8)}[kind]
    place = n * p + shift
    j = floor(place)
    share = Fraction(place - j)
    if kind == 1:
        share = Fraction(1 if share else 0)
    elif kind == 2:
        share = Fraction(1) if share else Fraction(1, 2)
    elif kind == 3:
        share = Fraction(0 if share == 0 and j % 2 == 0 else 1)
    return j, share


def _value_at(ranked, k):
    return ranked[min(max(k, 1), len(ranked)) - 1]


def quantile_point(ranked, p, kind):
    """The quantile, exact.  [B37, B53]"""
    j, share = quantile_place(len(ranked), p, kind)
    return point_between(_value_at(ranked, j), _value_at(ranked, j + 1), share.numerator, share.denominator)


def r_summary(sess, call, args):
    given, _ = _split(args, ("object", "digits", "quantile.type"))          # [B43, B47]
    x = _first(given, "object", call)
    _refuse_class(x, "summary()")
    if (not _is_numbers(x) or is_factor(x) or len(_attribute(x, "dim") or ()) == 2
            or "table" in (_attribute(x, "class") or ())):
        raise NotSupported("this part of summary(): only for vectors of numbers and logical values")

    if x.type == "logical":                                                 # [B42]
        found = [("FALSE", x.data.count(False)), ("TRUE", x.data.count(True)),
                 ("NA's", x.data.count(None))]
        found = [(name, count) for name, count in found if count]
        return summary_counts([name for name, _ in found], [count for _, count in found])

    kind = _type_choice(given["quantile.type"], call) if "quantile.type" in given else 7
    digits = _digits(given["digits"], call) if "digits" in given else None
    data = _present(x) if _any_missing(x) else x.data
    nas = len(x.data) - len(data)
    if data:
        with reserve(len(data), x.type):
            ranked = sorted(data)
        quarters = [Fraction(k, 4) for k in range(5)]
        six = [quantile_point(ranked, p, kind) for p in quarters]
        six.insert(3, exact_mean(data, x.type == "double"))
    else:                                                                   # [B38]
        six = [None, None, None, nan, None, None]
    if data:
        six = list(map(in_doubles, six))
    if digits is not None:                                                  # [B53]
        six = signif(sess, six, digits, call)
    return summary_value(list(SIX_NAMES), six, nas)
