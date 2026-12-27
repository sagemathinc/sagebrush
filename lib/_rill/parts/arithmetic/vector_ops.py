"""Arithmetic, comparison and logic of whole vectors for Rill.

The numbers in brackets, like [13], are the rows of rill-tests/basis/arithmetic/BASIS.md. operators.py says how Rill calls
these functions.
"""
import math
import operator

from ... import elementwise
from ...adapt import has_class, reserve, to_strings
from ...elementwise import LOOPS, absolutes, census, each, holds_nan, reserve_keys, stretch, text_order
from ...eval import NotSupported, RError
from ...values import NULL, PartNA, RList, RVector, cplx_of, cplx_parts

LARGEST = 2 ** 31 - 1
NUMBER_KINDS = {"logical": 0, "integer": 1, "double": 2, "complex": 3}
WELL_TYPED = {"logical": {bool}, "integer": {int}, "double": {float}, "complex": {complex},
              "character": {str}}
NONE = type(None)
OTHER_PARTS = ("factor", "ordered", "Date", "POSIXct", "POSIXlt", "POSIXt", "difftime",
               "data.frame", "numeric_version", "package_version")


# ---------------------------------------------------------------- operands

def refuse_other_parts(what, value):
    if not (getattr(value, "attrs", None) or {}).get("class"):
        return
    for name in OTHER_PARTS:                                                        # [55]
        if has_class(value, name):
            raise NotSupported("%s for %s" % (what, "time differences (as.numeric() of one works)" if name == "difftime"
                                              else "objects of class " + name))


def attribute(v, name):
    found = (getattr(v, "attrs", None) or {}).get(name)
    return None if found is NULL else found


def positional(args, call, name, *counts):
    """the values of an operator's or a one-argument function's arguments, by place"""   # [54]
    values = [v for _, v in args]
    if len(values) not in counts:
        raise RError("'%s' was given %d argument%s, it takes %s" % (
            name, len(values), "" if len(values) == 1 else "s", " or ".join(map(str, counts))), call)
    return values


PLAIN = {"logical": bool, "integer": int, "double": float, "complex": complex, "character": str}


class Column:
    """An operand's elements and what the census of their Python types says."""   # [1]
    __slots__ = ("type", "data", "n", "source", "gaps")

    def __init__(self, value):
        self.source = value
        if value is NULL:                                                           # [19]
            self.type, self.data, self.n, self.gaps = "integer", [], 0, False
            return
        self.type, self.data = value.type, value.data if type(value.data) is list else list(value.data)
        self.n = len(self.data)
        fitting, gaps = census(self.data, PLAIN[self.type])
        if fitting + gaps == self.n:
            self.gaps = gaps > 0
            if self.type == "integer" and fitting:
                self.refuse_large()
            return
        kinds = set(map(type, self.data))
        self.gaps = NONE in kinds
        kinds.discard(NONE)
        if PartNA in kinds:                                                         # [17]
            self.data = [None if type(x) is PartNA else x for x in self.data]
            self.gaps = True
            kinds.discard(PartNA)
        if not kinds <= WELL_TYPED[self.type]:
            self.data = [None if x is None else as_kind(self.type, x) for x in self.data]     # [62]
            self.gaps = None in self.data
        elif self.type == "integer" and kinds:
            self.refuse_large()

    def refuse_large(self):
        known = [x for x in self.data if x is not None] if self.gaps else self.data
        if max(known) > LARGEST or min(known) < -LARGEST:
            raise NotSupported("whole numbers beyond 2^31-1 in a vector of whole numbers")

    def as_double(self):
        """the elements as floats, NA as None"""                                    # [62]
        if self.type == "double":
            return self.data
        if self.gaps:
            return [None if x is None else float(x) for x in self.data]
        return list(map(float, self.data))

    def as_complex(self):
        if self.type == "complex":
            return self.data
        return [None if x is None else complex(x) for x in self.data]

    def stretched(self, n):
        """the elements repeated to n places"""                                     # [18]
        return stretch(self.data, n)


def as_kind(kind, x):
    """an element that stands in its vector with another Python type"""
    try:
        if kind == "double":
            return float(x)
        if kind == "integer" and -LARGEST <= x <= LARGEST:
            return int(x)
        if kind == "logical":
            return None if x != x else bool(x)
        if kind == "complex":
            return complex(x)
    except (TypeError, ValueError, OverflowError):
        pass
    raise NotSupported("an element that doesn't fit its vector's type " + kind)


def is_vector(value):
    return isinstance(value, RVector) and value.type in WELL_TYPED


# ---------------------------------------------------------------- shapes

def names_stay(op, call, vector, single):                                           # [58]
    """whether a longer vector in front of an array of length one keeps its names; behind one it never does"""
    mine, other = vector.type, single.type
    if mine != "complex" and other == "complex" or mine == "logical" and other == "double":
        return True
    if mine == "logical" or mine == "integer" and (other == "double" or op in "/^") or attribute(vector, "tsp"):
        return False
    return not elementwise.is_variable(call)


class Meeting:
    """What the shapes of two operands say about the result, before any element is looked at."""

    def __init__(self, sess, call, a, b, op=None):
        """op: the operator if it is an arithmetic one"""
        self.sess, self.call, self.a, self.b, self.op = sess, call, a, b, op
        arithmetic = self.arithmetic = op is not None
        self.n = 0 if not (a.n and b.n) else max(a.n, b.n)                           # [18]
        self.misfit = self.n > 0 and self.n % min(a.n, b.n) != 0
        self.dim = self.dimnames = self.names = None
        extents = [attribute(o.source, "dim") for o in (a, b)]
        self.any_array = any(e is not None for e in extents)
        if None not in extents and list(extents[0].data) != list(extents[1].data):
            raise RError(elementwise.OTHER_EXTENTS, call)                # [21]
        self.axis = self.time_axis(extents)
        if self.misfit:
            self.warn_misfit()
        shrunk = None
        for side, (o, e) in enumerate(zip((a, b), extents)):
            if e is None or self.dim is not None:
                continue
            if o.n == self.n:
                self.dim = e                                                        # [22] [24]
            elif self.n and arithmetic and o.n == 1:                                # [23]
                shrunk = ("array", "vector")[side]
            elif self.n:
                raise RError(elementwise.ARRAY_TOO_SHORT % (o.n, self.n))      # [22] [23]
        if shrunk:
            elementwise.warn_single(lambda text: sess.warn(text, call), shrunk == "array")
        if self.dim is not None:
            for o in (a, b):                                                        # [25]
                if self.dimnames is None:
                    self.dimnames = attribute(o.source, "dimnames")
        elif not self.any_array:
            self.names = self.pick_names()
        elif shrunk == "vector" and names_stay(op, call, a.source, b.source):
            self.names = attribute(a.source, "names")

    def warn_misfit(self):
        self.sess.warn(elementwise.UNEVEN, self.call)

    def pick_names(self):
        ours, theirs = attribute(self.a.source, "names"), attribute(self.b.source, "names")
        if self.a.n == self.n and ours is not None:                                 # [26]
            return ours
        if self.arithmetic and self.n == 0 and ours is None:                        # [27]
            return None
        return theirs if self.b.n == self.n else None

    def time_axis(self, extents):
        """the operand whose time axis and class the result gets"""                 # [30]
        timed = [o for o in (self.a, self.b) if attribute(o.source, "tsp") is not None]
        if not timed:
            return None
        if self.n == 0:
            raise RError("a time series and an operand without elements don't go together", self.call)
        if any(o.n != self.n for o in timed):
            if len(timed) == 2:
                raise NotSupported("two time series of different length")
            raise RError(elementwise.SERIES_TOO_SHORT, self.call)
        if len(timed) == 2:
            one, two = (list(attribute(o.source, "tsp").data) for o in timed)
            if one != two and any(has_class(o.source, "ts") for o in timed):
                raise NotSupported("a time series and an operand without the class ts over other times")
        for o, e, other in zip((self.a, self.b), extents, reversed(extents)):
            partner = self.b if o is self.a else self.a
            if (o in timed and e is None and other is not None and partner.n == self.n
                    and other.data[0] != self.n):                                   # [69]
                raise RError("the array has %s rows, the time series %d times" % (other.data[0], self.n), self.call)
        return timed[0].source

    def attributes(self):
        out = {}
        if self.arithmetic and self.n:                                              # [28]
            for o in (self.b, self.a):
                if o.n == self.n:
                    for key, value in (attribute_items(o.source)):
                        if key not in ("names", "dim", "dimnames"):
                            out[key] = value
        late = {}
        if self.axis is not None:
            out.pop("class", None)
            late["tsp"] = attribute(self.axis, "tsp")
            if attribute(self.axis, "class") is not None:
                late["class"] = attribute(self.axis, "class")
        shape = {k: v for k, v in (("names", self.names), ("dim", self.dim), ("dimnames", self.dimnames))
                 if v is not None}
        out.update(late if self.arithmetic else shape)
        out.update(shape if self.arithmetic else late)
        return out or None


def attribute_items(v):
    return [(k, x) for k, x in (getattr(v, "attrs", None) or {}).items() if x is not NULL and x is not None]


def kept(value, everything):
    """attributes of a one-operand result"""                                        # [31] [32]
    return {k: x for k, x in attribute_items(value)
            if everything or k in ("names", "dim", "dimnames")} or None


# ---------------------------------------------------------------- two time series

SAME_STEP, OTHER_STEP, OTHER_FREQUENCY = 1e-7, 1e-5, 1e-4                           # [67]


def is_series(v):
    return is_vector(v) and has_class(v, "ts") and attribute(v, "tsp") is not None


def time_span(v):
    """start and frequency of a series"""
    tsp = attribute(v, "tsp")
    numbers = [as_kind("double", x) for x in tsp.data if x is not None] if isinstance(tsp, RVector) else []
    if len(numbers) == 3 and all(map(math.isfinite, numbers)) and numbers[2] > 0:
        start, end, frequency = numbers
        if v.data and abs((end - start) * frequency - (len(v.data) - 1)) < .01:
            return start, frequency
    raise NotSupported("a time series whose time axis doesn't fit its length")


def on_common_times(sess, call, values, answers=1):
    """Two series cut to the times they share, with nothing but the common axis; None if they share none.
    The axis begins at the later start, to its last digit, whatever R prints there.
    Other operands are handed back as they are. answers: how often a missing overlap is reported."""
    if not all(map(is_series, values)):
        return values
    if any(attribute(v, "dim") is not None for v in values):                        # [68]
        raise NotSupported("two time series, one of them with columns (R names the columns after the call)")
    (start, frequency), (other, other_frequency) = map(time_span, values)
    apart = abs(frequency - other_frequency)
    if apart >= OTHER_FREQUENCY:
        raise RError("the two time series have different frequencies", call)
    steps = (other - start) * frequency
    if not math.isfinite(steps):
        raise NotSupported("time series that far apart")
    shift = round(steps)
    if abs(steps - shift) >= OTHER_STEP:
        raise RError("the times of one series lie between those of the other", call)
    if apart or abs(steps - shift) > SAME_STEP:
        raise NotSupported("two time series whose times are nearly but not quite the same")
    first = max(shift, 0)                                                           # [64]
    n = min(len(values[0].data), shift + len(values[1].data)) - first
    if n <= 0:                                                                      # [66]
        for _ in range(answers):
            sess.warn("the two time series have no time in common", call)
        return None
    if n == 1:                                                                      # [68]
        raise NotSupported("two time series with one common time (R names the result after the call)")
    begin = max(start, other)
    axis = {"tsp": RVector("double", [begin, begin + (n - 1) / frequency, frequency]),
            "class": RVector("character", ["ts"])}
    return [RVector(v.type, v.data[skip:skip + n], dict(axis))                      # [65]
            for v, skip in zip(values, (first, first - shift))]


# ---------------------------------------------------------------- arithmetic

def missing(x):
    return x is None or x != x


def divide(x, y):                                                                   # [6]
    if y:
        return x / y
    if x == 0 or x != x:
        return math.nan
    return math.copysign(math.inf, x) * math.copysign(1.0, y)


def power(x, y):
    """x^y of two floats. A zero that comes from a base zero or infinite is given without a sign,
    which is our own arrangement (C has -0 for a negative base and odd y)."""
    if y == 0 or x == 1:                                                            # [9]
        return 1.0
    if y == 2:                                                                      # [8]
        return x * x
    if x != x or y != y:
        return math.nan
    if x == 0:                                                                      # [10]
        return 0.0 if y > 0 else math.inf
    if x < 0:
        if math.isinf(y) or y != math.floor(y):                                     # [11] [12]
            return math.nan
        if x == -math.inf:                                                          # [11]
            return 0.0 if y < 0 else -math.inf if y % 2 else math.inf
    try:
        return math.pow(x, y)                                                       # [7]
    except OverflowError:                                                           # [12]
        return -math.inf if x < 0 and y % 2 else math.inf


def infinite(z):
    return abs(z.real) == math.inf or abs(z.imag) == math.inf


def complex_product(x, y):                                                          # [15] [84]
    """x y, an infinite operand giving an infinite product as annex G has it"""
    a, b, c, d = x.real, x.imag, y.real, y.imag
    re, im = a * c - b * d, a * d + b * c
    if re == re or im == im or not (infinite(x) or infinite(y)):
        return complex(re, im)

    def reduced(v):                                     # to the corners of a square around 0
        if infinite(v):
            return [math.copysign(1.0 if abs(p) == math.inf else 0.0, p) for p in (v.real, v.imag)]
        return [math.copysign(0.0, p) if p != p else p for p in (v.real, v.imag)]
    (a, b), (c, d) = reduced(x), reduced(y)
    return complex(math.inf * (a * c - b * d), math.inf * (a * d + b * c))


ARITHMETIC = {"+": operator.add, "-": operator.sub, "*": operator.mul, "/": divide, "^": power}


def powers(x, y):
    """power() of each pair; a positive finite base and a finite exponent need none of its cases but the square"""
    pow, inf = math.pow, math.inf
    try:
        return [pow(p, q) if 0 < p < inf and q - q == 0 and q != 2 else power(p, q) for p, q in zip(x, y)]
    except OverflowError:
        return [power(p, q) for p, q in zip(x, y)]


def powers_to_one(x, c):
    if c == 2:                                                                      # [8]
        return [p * p for p in x]
    pow, inf = math.pow, math.inf
    if c - c == 0:
        try:
            return [pow(p, c) if 0 < p < inf else power(p, c) for p in x]
        except OverflowError:
            pass
    return [power(p, c) for p in x]


BY_ELEMENTS = {
    **LOOPS,
    "/": (lambda x, y: [p / q if q else divide(p, q) for p, q in zip(x, y)],
          lambda x, c: [p / c for p in x] if c else [divide(p, c) for p in x],
          lambda c, y: [c / q if q else divide(c, q) for q in y]),
    "^": (powers, powers_to_one, lambda c, y: [power(c, q) for q in y])}
COMPLEX = {"+": operator.add, "-": operator.sub, "*": complex_product}


def with_parts(column):
    """the elements as complex numbers of which one part can be missing; a real NA has the imaginary part 0"""
    if column.type == "complex":
        return column.source.data
    return [cplx_of(None, 0.0) if x is None else complex(x) for x in column.data]


def sum_by_parts(f, p, q):                                                          # [71]
    """each part by itself; NA beside NaN is NA (either is right by the page NA)"""
    return cplx_of(*[None if x is None or y is None else f(x, y) for x, y in zip(cplx_parts(p), cplx_parts(q))])


def product_with_gaps(p, q):                                                        # [17] [87]
    """a product is missing if a part of an operand is, but for what an infinite operand settles alone"""
    if p is None or q is None:
        return None
    if type(p) is not PartNA and type(q) is not PartNA:
        return complex_product(p, q)
    if not (infinite(p) or infinite(q)):
        return None
    z = complex_product(p, q)                           # (a missing part is NaN in it)
    return cplx_of(*[None if x != x else x for x in (z.real, z.imag)])


def opposite(z):                                                                    # [71]
    if z is None:
        return None
    x, y = cplx_parts(z)
    return cplx_of(None if x is None else -x, None if y is None else -y)


def second_missing_wins(op, a, b, bare):
    """whether the second of two missing values (one NA, one NaN) is the result"""  # [13]
    if op in "-/":
        return False
    if op == "^":
        return True
    if "integer" in (a.type, b.type):
        return bare and b.type == "integer"
    if b.n == 1 or (op == "*" and a.n == b.n):
        return False
    return True


def arithmetic(op):
    def operate(sess, call, args):
        values = positional(args, call, op, 1, 2) if op in "+-" else positional(args, call, op, 2)
        for v in values:
            refuse_other_parts(op, v)
        if len(values) == 2:
            values = on_common_times(sess, call, values)
            if values is None:
                return NULL
        for v in values:                                                            # [20]
            if not (v is NULL and len(values) == 2 or is_vector(v) and v.type in NUMBER_KINDS):
                raise RError(elementwise.NO_NUMBER if len(values) == 2
                             else "invalid argument to unary operator", call)
        if len(values) == 1:
            return signed(op, values[0])
        return binary(sess, call, op, *values)
    return operate


def signed(op, value):                                                              # [31]
    whole = value.type in ("logical", "integer")
    with reserve(len(value.data), "integer" if whole else value.type):
        c = Column(value)
        if op == "+":
            data = [None if x is None else int(x) for x in c.data] if value.type == "logical" else list(value.data)
        elif value.type == "complex":
            data = list(map(opposite, value.data))
        elif c.gaps:
            data = [None if x is None else -x for x in c.data]
        else:
            data = [-x for x in c.data]
        return RVector("integer" if whole else value.type, data, kept(value, value.type != "logical"))


def binary(sess, call, op, left, right):
    a, b = Column(left), Column(right)
    rank = max(NUMBER_KINDS[a.type], NUMBER_KINDS[b.type])
    if op in "/^":
        rank = max(rank, 2)
    kind = ("integer", "integer", "double", "complex")[rank]                        # [2] [3]
    if kind == "complex" and op not in COMPLEX:
        raise NotSupported("the operator %s for complex numbers" % op)              # [16]
    meet = Meeting(sess, call, a, b, op)
    if kind == "integer" and not meet.n and any(                                    # [63]
            o.type == "integer" and not o.n and set(dict(attribute_items(o.source))) - {"names", "dim", "dimnames"}
            for o in (a, b)):
        raise NotSupported("arithmetic of an empty whole-number vector with further attributes")
    with reserve(meet.n, kind):
        if kind == "complex":
            data = complex_elements(op, a, b, meet.n)
        elif kind == "integer":
            data = whole_elements(sess, call, op, a, b, meet.n)
        else:
            data = double_elements(op, a, b, meet.n)
        return RVector(kind, data, meet.attributes())


def complex_elements(op, a, b, n):
    f = COMPLEX[op]
    if a.gaps or b.gaps:                                                            # [71] [87]
        pairs = zip(stretch(with_parts(a), n), stretch(with_parts(b), n))
        return [product_with_gaps(p, q) if op == "*" else sum_by_parts(ARITHMETIC[op], p, q) for p, q in pairs]
    return [f(p, q) for p, q in zip(stretch(a.as_complex(), n), stretch(b.as_complex(), n))]                 # [14]


def whole_elements(sess, call, op, a, b, n):
    f = ARITHMETIC[op]
    if a.gaps or b.gaps:
        x, y = a.stretched(n), b.stretched(n)
        data = [None if p is None or q is None else f(p, q) for p, q in zip(x, y)]
        known = [v for v in data if v is not None]
    else:
        data = known = each(BY_ELEMENTS[op], a.data, b.data, n)
    if known and (max(known) > LARGEST or min(known) < -LARGEST):                   # [4] [5]
        data = [v if v is None or -LARGEST <= v <= LARGEST else None for v in data]
        sess.warn("NAs produced by integer overflow", call)
    return data


def double_elements(op, a, b, n):
    f = ARITHMETIC[op]
    x, y = a.as_double(), b.as_double()
    if not (a.gaps or b.gaps):
        return each(BY_ELEMENTS[op], x, y, n)
    x, y = stretch(x, n), stretch(y, n)
    bare = a.n == b.n == 1 and not attribute_items(a.source) and not attribute_items(b.source)
    second = second_missing_wins(op, a, b, bare)

    def with_gap(p, q):
        if op == "^" and (q == 0 or p == 1):                                        # [9]
            return 1.0
        if missing(p) and missing(q):                                               # [13]
            return q if second else p
        return None

    return [f(p, q) if p is not None and q is not None else with_gap(p, q) for p, q in zip(x, y)]


def one_pair(op):
    """x op y for two vectors without attributes, of one element each, when nothing but the operation is left to do;
    None if there is more to look at"""
    f, real = ARITHMETIC[op], op in "/^"

    def operate(a, b):
        x, y = a.data[0], b.data[0]
        if x is None or y is None:
            return None
        if real or a.type == "double" or b.type == "double":                        # [2] [3] [62]
            return RVector("double", [f(float(x), float(y))])
        z = f(x, y)
        return RVector("integer", [z]) if -LARGEST <= z <= LARGEST else None        # [4]
    return operate


# ---------------------------------------------------------------- comparison

COMPARISON = {"==": operator.eq, "!=": operator.ne, "<": operator.lt, ">": operator.gt,
              "<=": operator.le, ">=": operator.ge}


def comparable(value):
    """the elements for a comparison of numbers, NaN as None"""                     # [34]
    if value.type in ("double", "complex"):
        d = value.data
        if value.gaps or holds_nan(d):
            return [None if x is None or x != x else x for x in d], True
        return d, False
    return value.data, value.gaps


def ordered_texts(f, x, y, gaps, n):                                               # [35]
    """f of each pair's texts, put in order; a text that only meets NA needs no place in it"""
    if gaps:
        texts = {t for p, q in zip(stretch(x, n), stretch(y, n)) if p is not None and q is not None for t in (p, q)}
    else:
        texts = {*x, *y}
    with reserve_keys(texts):
        key = text_order(texts)
        keys = {t: key(t) for t in texts}
        texts = key = None
        return [None if p is None or q is None else f(keys[p], keys[q]) for p, q in zip(stretch(x, n), stretch(y, n))]


def comparison(op):
    f = COMPARISON[op]

    def operate(sess, call, args):
        values = positional(args, call, op, 2)
        for v in values:
            refuse_other_parts(op, v)
            if v is not NULL and not is_vector(v):                                  # [37]
                raise NotSupported("the comparison %s for lists, functions, calls and other objects" % op)
        values = on_common_times(sess, call, values)
        if values is None:
            return NULL
        a, b = map(Column, values)
        meet = Meeting(sess, call, a, b)
        n = meet.n
        with reserve(n, "logical"):
            if n and "character" in (a.type, b.type):                               # [33]
                x, y = (c.data if c.type == "character" else to_strings(RVector(c.type, c.data)) for c in (a, b))
                gaps = a.gaps or b.gaps
                if op not in ("==", "!="):                                          # [35]
                    return RVector("logical", ordered_texts(f, x, y, gaps, n), meet.attributes())
            elif n:
                if "complex" in (a.type, b.type) and op not in ("==", "!="):        # [36]
                    raise RError("invalid comparison with complex values", call)
                (x, g), (y, h) = comparable(a), comparable(b)
                gaps = g or h
            if not n:
                data = []
            else:
                data = ([None if p is None or q is None else f(p, q)
                         for p, q in zip(stretch(x, n), stretch(y, n))] if gaps
                        else each(BY_ELEMENTS[op], x, y, n))
            return RVector("logical", data, meet.attributes())
    return operate


# ---------------------------------------------------------------- logic

def truths(column):
    """elements as True, False, None, and whether None occurs"""                    # [38]
    d = column.data
    if column.type == "logical":
        return d, column.gaps
    if column.type == "integer":
        if not column.gaps:
            return [x != 0 for x in d], False
        return [None if x is None else x != 0 for x in d], True
    if column.gaps or holds_nan(d):
        return [None if x is None or x != x else x != 0 for x in d], True
    return [x != 0 for x in d], False


def three_valued(op, x, y, gaps, n):
    if not gaps:
        return each(BY_ELEMENTS[op], x, y, n)
    x, y = stretch(x, n), stretch(y, n)
    if op == "xor":                                                                 # [40]
        return [None if p is None or q is None else p is not q for p, q in zip(x, y)]
    decides = op == "|"                                                             # [38]
    return [decides if p is decides or q is decides else None if p is None or q is None else not decides
            for p, q in zip(x, y)]


def logic(op, sess, call, values):
    for v in values:
        refuse_other_parts(op, v)
        if isinstance(v, RVector) and v.type == "raw":
            raise NotSupported("the operator %s for raw bytes" % op)
    values = on_common_times(sess, call, values, 2 if op == "xor" else 1)
    if values is None:
        if op == "xor":
            raise RError("xor() of two time series without a common time", call)
        return NULL
    if not all(v is NULL or is_vector(v) and v.type in NUMBER_KINDS for v in values):   # [39]
        raise RError("operations are possible only for numeric, logical or complex types", call)
    a, b = map(Column, values)
    meet = Meeting(sess, call, a, b)
    if op == "xor" and meet.misfit:                                                 # [41]
        meet.warn_misfit()
    if (op == "xor" and meet.axis is not None and (meet.names or meet.dim) is not None                # [61]
            and any(has_class(v, "ts") for v in values)):
        raise NotSupported("xor() of a time series and names or extents")
    with reserve(meet.n, "logical"):
        if not meet.n:
            data = []
        else:
            (x, g), (y, h) = truths(a), truths(b)
            data = three_valued(op, x, y, g or h, meet.n)
        return RVector("logical", data, meet.attributes())


def elementwise_logic(op):
    def operate(sess, call, args):
        return logic(op, sess, call, positional(args, call, op, 2))
    return operate


def r_xor(sess, call, args):                                                        # [70]
    given = {}
    for place, (name, value) in enumerate(args):
        name = name or ("x", "y")[place] if place < 2 else name
        if name not in ("x", "y") or name in given:
            raise RError("xor() takes the two arguments x and y", call)
        given[name] = value
    for name in ("x", "y"):
        if name not in given:
            raise RError('argument "%s" is missing, with no default' % name, call)
    return logic("xor", sess, call, [given["x"], given["y"]])


def negate(sess, call, args):                                                       # [32]
    value, = positional(args, call, "!", 1)
    refuse_other_parts("!", value)
    if isinstance(value, RVector) and value.type == "raw":
        raise NotSupported("the operator ! for raw bytes")
    if isinstance(value, RList) and not value.data or is_vector(value) and value.type == "character" and not value.data:
        return RVector("logical", [], None)
    if not (is_vector(value) and value.type in NUMBER_KINDS):
        raise RError("invalid argument type", call)
    with reserve(len(value.data), "logical"):
        d, gaps = truths(Column(value))
        data = [None if x is None else not x for x in d] if gaps else [not x for x in d]
        return RVector("logical", data, kept(value, value.type == "logical"))


def side(value, letter, op, call):                                                  # [42]
    """one operand of && or || as True, False or None"""
    if has_class(value, "factor"):
        raise NotSupported("%s of a factor (as.integer() of one works)" % op)
    if not (is_vector(value) and value.type in NUMBER_KINDS):
        raise RError("invalid '%s' type in 'x %s y'" % (letter, op), call)
    if len(value.data) > 1:
        raise RError("'length = %d' in coercion to 'logical(1)'" % len(value.data), call)
    return truths(Column(value))[0][0] if value.data else None


def both_sides(op, x, y):                                                           # [42]
    """&& or || of two operands side() has read; the evaluator asks for the second only if the first doesn't decide"""
    decides = op == "||"
    return decides if x is decides or y is decides else None if x is None or y is None else not decides


# ---------------------------------------------------------------- any, all, isTRUE, isFALSE

TRUE_WORDS = {"T", "TRUE", "true", "True"}                                          # [45]
FALSE_WORDS = {"F", "FALSE", "false", "False"}


def word_truth(text):
    return True if text in TRUE_WORDS else False if text in FALSE_WORDS else None


def list_truths(value, call):                                                       # [46]
    out = []
    for item in value.data:
        if is_vector(item) and len(item.data) == 1:
            out.extend(vector_truths(item))
        elif isinstance(item, RList) and len(value.data) == 1 and len(item.data) == 1:
            out.append(None)
        elif is_vector(item) and item.data:
            raise RError("a list with elements longer than one can't become logical", call)
        else:
            raise NotSupported("such a list as logical values")
    return out


def vector_truths(value):
    column = Column(value)
    if value.type == "character":
        return list(map(word_truth, column.data))
    return truths(column)[0]


def drop_missing(flag, call):                                                       # [47]
    if not is_vector(flag) or not flag.data:
        return True
    if len(flag.data) > 1:
        raise RError("'length = %d' in coercion to 'logical(1)'" % len(flag.data), call)
    return vector_truths(flag)[0] is not False


def deciding(data, decides, kind):                                                  # [81]
    """whether one of these numbers or logical values decides any() (decides is True) or all(), looked at up to the first
    that does"""
    if not decides:
        return 0 in data                                    # (FALSE, 0 and -0 are equal to it, None and NaN are not)
    if kind == "logical":
        return True in data
    for x in data:
        if x and x == x:
            return True
    return False


def quantifier(name, decides):                                                      # [43]
    def operate(sess, call, args):
        flags = [v for key, v in args if key == "na.rm"]
        if len(flags) > 1:
            raise RError("na.rm is given more than once", call)                     # [70]
        rest = [v for key, v in args if key != "na.rm"]
        if rest:
            refuse_other_parts(name + "()", rest[0])
        without = bool(flags) and drop_missing(flags[0], call)
        open_ = False
        for value in rest:
            if value is NULL or isinstance(value, (RVector, RList)) and not value.data:
                continue
            if has_class(value, "data.frame"):
                raise NotSupported("%s() for data frames" % name)
            if isinstance(value, RList):
                kind = "list"
            elif is_vector(value):
                kind = value.type
            else:
                raise NotSupported("%s() for functions, calls and other objects" % name)   # [48]
            if kind not in ("logical", "integer"):                                  # [44]
                sess.warn("coercing argument of type '%s' to logical" % kind, call)
            if kind in ("logical", "integer", "double"):                            # [81]
                if deciding(value.data, decides, kind):
                    return RVector("logical", [decides], None)
                open_ = open_ or None in value.data or kind == "double" and holds_nan(value.data)
                continue
            with reserve(len(value.data), "logical"):
                found = set(list_truths(value, call) if kind == "list" else vector_truths(value))
            if decides in found:
                return RVector("logical", [decides], None)
            open_ = open_ or None in found
        return RVector("logical", [None if open_ and not without else not decides], None)
    return operate


def is_exactly(name, wanted):                                                       # [49]
    def operate(sess, call, args):
        if len(args) > 1 or args and args[0][0] not in (None, "x"):
            raise RError("%s() takes one argument, x" % name, call)
        if not args:
            raise RError('argument "x" is missing, with no default', call)
        v = args[0][1]
        yes = (isinstance(v, RVector) and v.type == "logical" and len(v.data) == 1
               and Column(v).data[0] is wanted)
        return RVector("logical", [yes], None)
    return operate


# ---------------------------------------------------------------- abs, sign

def one_number(name, call, args):                                                   # [53] [70]
    value, = positional(args, call, name, 1)
    if args[0][0] not in (None, "x"):
        raise RError("the argument of %s() is called x, not %s" % (name, args[0][0]), call)
    refuse_other_parts(name + "()", value)
    if not (is_vector(value) and value.type in NUMBER_KINDS):
        raise RError("non-numeric argument to mathematical function", call)
    return value


def modulus(z):                                                                     # [51]
    if z is None:
        return None
    try:
        return abs(z)
    except OverflowError:
        return math.inf


def beyond(sizes):
    """whether one of these is larger than a whole number of R's; None is none"""
    try:
        return max(sizes, default=0) > LARGEST
    except TypeError:
        return max((x for x in sizes if x is not None), default=0) > LARGEST


def r_abs(sess, call, args):                                                        # [50]
    value = one_number("abs", call, args)
    kind = "integer" if value.type in ("logical", "integer") else "double"
    with reserve(len(value.data), kind):
        if value.type == kind:                                                      # [75]
            data = value.data if type(value.data) is list else list(value.data)
            made = absolutes(data, PLAIN[kind])
            if made is not None and (kind == "double" or not beyond(made)):
                return RVector(kind, made, kept(value, True))
            del made
        c = Column(value)
        if value.type == "complex":
            data = list(map(modulus, c.data))
        elif c.gaps:
            data = [None if x is None else abs(x) for x in c.data]
        else:
            data = [abs(x) for x in c.data]
        return RVector(kind, data, kept(value, True))


def direction(x):                                                                   # [52]
    return x if missing(x) else 1.0 if x > 0 else -1.0 if x < 0 else 0.0


def r_sign(sess, call, args):
    value = one_number("sign", call, args)
    if value.type == "complex":
        raise RError("sign() isn't defined for complex numbers", call)
    with reserve(len(value.data), "double"):
        return RVector("double", list(map(direction, Column(value).data)), kept(value, True))
