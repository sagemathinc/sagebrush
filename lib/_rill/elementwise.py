"""What the operators of the parts share over whole vectors (parts/arithmetic/, parts/rounding/): the loops, each written
out because the runtime runs a written-out loop several times faster than map() with a function, itertools.repeat() or
`in`; the words for an event that all have; and the reservation of the storage that stands beside a result.  Nothing here
computes by a rule of R's.
"""
from . import mem
from .values import Lang, RList, RVector, Sym, sym

# below this many elements the small lists beside the result aren't counted
FEW = 4096


# ---------------------------------------------------------------- loops

def census(data, kind):
    """how many elements have this Python type, and how many are None"""
    fitting = gaps = 0
    for x in data:
        if type(x) is kind:
            fitting += 1
        elif x is None:
            gaps += 1
    return fitting, gaps


def holds(data, value):
    """whether one of the elements equals value"""
    for x in data:
        if x == value:
            return True
    return False


def holds_nan(data):
    for x in data:
        if x != x:
            return True
    return False


def absolutes(data, kind):
    """abs() of the elements and None for None, in one pass; None in all if one has another Python type than this"""
    def stray(x):
        raise TypeError
    size = abs                                                      # (a local name is read much faster than a builtin)
    try:
        return [size(x) if type(x) is kind else None if x is None else stray(x) for x in data]
    except TypeError:
        return None


# an operator's loops: two vectors, a vector and one number, one number and a vector
LOOPS = {
    "+": (lambda x, y: [p + q for p, q in zip(x, y)], lambda x, c: [p + c for p in x], lambda c, y: [c + q for q in y]),
    "-": (lambda x, y: [p - q for p, q in zip(x, y)], lambda x, c: [p - c for p in x], lambda c, y: [c - q for q in y]),
    "*": (lambda x, y: [p * q for p, q in zip(x, y)], lambda x, c: [p * c for p in x], lambda c, y: [c * q for q in y]),
    "==": (lambda x, y: [p == q for p, q in zip(x, y)], lambda x, c: [p == c for p in x], lambda c, y: [c == q for q in y]),
    "!=": (lambda x, y: [p != q for p, q in zip(x, y)], lambda x, c: [p != c for p in x], lambda c, y: [c != q for q in y]),
    "<": (lambda x, y: [p < q for p, q in zip(x, y)], lambda x, c: [p < c for p in x], lambda c, y: [c < q for q in y]),
    ">": (lambda x, y: [p > q for p, q in zip(x, y)], lambda x, c: [p > c for p in x], lambda c, y: [c > q for q in y]),
    "<=": (lambda x, y: [p <= q for p, q in zip(x, y)], lambda x, c: [p <= c for p in x], lambda c, y: [c <= q for q in y]),
    ">=": (lambda x, y: [p >= q for p, q in zip(x, y)], lambda x, c: [p >= c for p in x], lambda c, y: [c >= q for q in y]),
    "&": (lambda x, y: [p and q for p, q in zip(x, y)], lambda x, c: [p and c for p in x], lambda c, y: [c and q for q in y]),
    "|": (lambda x, y: [p or q for p, q in zip(x, y)], lambda x, c: [p or c for p in x], lambda c, y: [c or q for q in y]),
    "xor": (lambda x, y: [p is not q for p, q in zip(x, y)], lambda x, c: [p is not c for p in x],
            lambda c, y: [c is not q for q in y])}


def each(loops, x, y, n):
    """an operator's loops (a row of LOOPS) at n places, where neither vector has a gap"""
    pairs, one_right, one_left = loops
    if len(y) == 1 < n:
        return one_right(stretch(x, n), y[0])
    if len(x) == 1 < n:
        return one_left(x[0], stretch(y, n))
    return pairs(stretch(x, n), stretch(y, n))


def stretch(data, n):
    """the elements repeated to n places; the list itself if it has n"""
    if len(data) == n:
        return data
    if n == 0:
        return []
    times, rest = divmod(n, len(data))
    return data * times + data[:rest]


# ---------------------------------------------------------------- the operands beside each other

# what R prints of an event that every operator has
UNEVEN = "longer object length is not a multiple of shorter object length"
NO_NUMBER = "non-numeric argument to binary operator"
OTHER_EXTENTS = "non-conformable arrays"
ARRAY_TOO_SHORT = "dims [product %d] do not match the length of object [%d]"       # (without a call)
SERIES_TOO_SHORT = "time-series/vector length mismatch"


def warn_single(warn, array_first):
    warn("Recycling array of length 1 in %s arithmetic is deprecated.\n"
         "  Use c() or as.vector() instead." % ("array-vector" if array_first else "vector-array"))


OPENING = sym("(")


def is_variable(call):
    """whether the operand written first in an operator's call is a variable, in brackets or not"""
    operand = call.args[0][1] if isinstance(call, Lang) and call.args else None
    while isinstance(operand, Lang) and operand.fn is OPENING and len(operand.args) == 1:
        operand = operand.args[0][1]
    return isinstance(operand, Sym) and operand.name != "..."


# ---------------------------------------------------------------- the order of texts

# texts with one longer than this are put in order without keys, whose size goes by the texts'
LONG_TEXT = 256
# what comparing two texts in place holds at the most, whatever their length (collate.py measures it)
IN_PLACE_BYTES = 1 << 16


def _in_place(texts):
    return any(t is not None and len(t) > LONG_TEXT for t in texts)


def text_order(texts):
    """a function that gives for each of these texts what is compared in its place: its key, or, if one is long, an
    object that compares the texts themselves, a piece at a time; the order is the same"""
    from .collate import compare, key
    if not _in_place(texts):
        return key
    import functools
    return functools.cmp_to_key(compare)


# ---------------------------------------------------------------- the storage beside a result

def _packed(v):
    return isinstance(v, RVector) and hasattr(v.data, "take")


def _size(v):
    """A vector's elements; those of all columns for a data frame."""
    data = getattr(v, "data", ())
    return sum(len(getattr(column, "data", ())) for column in data) if isinstance(v, RList) else len(data)


def _beside(kind, values, ordered):
    """The reservation of what an operation on these values holds beside its result of type kind: a packed operand as a
    list, one of another type as numbers of the result's, a NaN or a missing value told apart, a shorter one repeated,
    and for strings the numbers' texts and, where they are put in order, each different text's key."""
    sizes = [_size(v) for v in values]
    n = max(sizes, default=0)
    # (whole numbers are looked at for an overflow, and may be written a second time)
    need = 16 * n if kind == "integer" else 0
    text = kind == "logical" and any(getattr(v, "type", None) == "character" for v in values)
    for v, size in zip(values, sizes):
        if isinstance(v, RList):
            # (the columns' results, each reserved by itself only while it is made)
            need += size * (mem.ELEMENT_BYTES[kind] + 24)
        if not isinstance(v, RVector):
            continue
        if _packed(v):
            need += size * (mem.ELEMENT_BYTES[v.type] + 8)
        if v.type != kind:
            need += size * mem.ELEMENT_BYTES["character" if text else kind]
        need += 8 * size + (8 * n if size != n else 0)
        if text and ordered and v.type == "character":
            from .collate import key_bytes
            need += (IN_PLACE_BYTES if _in_place(v.data) else key_bytes(v.data)) + 100 * size
    return mem.reserve(n, kind, extra_bytes=need - n * mem.ELEMENT_BYTES[kind])


def whole(f, kind, sess, call, args, ordered=False):
    """f under its reservation, its result packed if an operand is."""
    values = [v for _, v in args]
    if max(map(_size, values), default=0) < FEW and not (
            ordered and any(getattr(v, "type", None) == "character" for v in values)):
        result = f(sess, call, args)
    else:
        with _beside(kind(values), values, ordered):
            result = f(sess, call, args)
    if any(map(_packed, values)):
        from .packed import pack_like, packable
        if isinstance(result, RVector) and packable(result.type):
            # (the packed copy is made while the list result is still alive: reserved on top of it)
            with mem.reserve(len(result.data), "packed " + result.type):
                return pack_like(result, *values)
    return result
