"""rle() and inverse.rle(), as R 4.5.3 gives them, and how a value of class "rle" prints (rill-tests/rle/, R as a black
box; the manual's page "rle").  Loaded at the first call of one or at the first such value.

- rle(x) is list(lengths, values) of class "rle": the lengths of x's runs of equal elements and each run's value.  An NA
  or a NaN equals nothing, so each is a run of its own.  Where x has names, a run's value has its last element's and its
  length that of the element after it ("" at the end).
- inverse.rle(x) repeats x$values by x$lengths, names dropped.
- A value whose class has "rle" among others prints so too, unless a class before it is one of R's, which is refused.
- It prints as "Run Length Encoding" and two lines as str() writes them, numbers to digits significant digits.
- The builtins of USER_OK (attrs.py) take the value as they do a list with a class of the user's own; the rest refuse it.
Refused: rle() of a list or a data frame; inverse.rle() of lengths or values with a class or extents.

Memory (design §8.5): the result is reserved before it is built, the printed lines before the first is written.
"""

from . import mem
from .eval import NotSupported, RError
from .onneed import on_need, value
from .values import NULL, Lang, RList, RVector, chr_, cplx_na, int_, sym, user_marked

FIELDS = ("lengths", "values")


def rle(sess, call, args):
    x = args[0][1]
    if isinstance(x, RList):
        raise NotSupported("rle() of a list")
    if not isinstance(x, RVector) or x.attrs and x.attrs.keys() - {"names"}:
        if isinstance(x, RVector) and not x.attrs.keys() & {"dim", "class"}:
            raise NotSupported("rle() of a vector with attributes other than names")
        raise RError("'x' must be a vector of an atomic type", call)
    data, n = x.data, len(x.data)
    names = x.attrs["names"].data if x.attrs else None
    with mem.reserve(n, x.type, (2 * n, "integer"), (2 * n if names is not None else 0, "character")):
        if x.type == "complex":
            data = [None if cplx_na(e) else e for e in data]
        # (the last position of each run: None and NaN differ from everything)
        ends = [i for i in range(n - 1) if data[i] is None or data[i + 1] is None or data[i] != data[i + 1]]
        if n:
            ends.append(n - 1)
        lengths = int_([b - a for a, b in zip([-1, *ends], ends)])
        values = RVector(x.type, [x.data[i] for i in ends])
        if names is not None:
            if n:
                lengths.attrs = {"names": chr_([names[i + 1] if i + 1 < n else "" for i in ends])}
            values.attrs = {"names": chr_([names[i] for i in ends])}
        return RList([lengths, values], {"names": chr_(list(FIELDS)), "class": chr_(["rle"])})


def _field(x, name):
    from .lists import _match_name, names_of
    names = names_of(x)
    k = _match_name(names.data if names is not None else [], name, False)
    return NULL if k is None else x.data[k]


def _inverse(sess, call, args):
    x = yield from value(dict(args)["x"], "inverse.rle", own=True)
    if isinstance(x, RVector):
        raise RError("$ operator is invalid for atomic vectors", call)
    if isinstance(x, RList) and user_marked(x):
        from .s3 import builtin_method
        if builtin_method(sess, "$", Lang(sym("$"), [(None, sym("x")), (None, sym("lengths"))]),
                          [(None, x), (None, sym("lengths"))]) is not None:
            raise NotSupported("inverse.rle() of a value whose class has a $ method of its own")
    if x is not NULL and not isinstance(x, RList):
        raise NotSupported("inverse.rle() of this kind of value")
    lengths, values = (NULL if x is NULL else _field(x, name) for name in FIELDS)
    if lengths is NULL or values is NULL or isinstance(lengths, (RVector, RList)) and isinstance(
            values, (RVector, RList)) and len(lengths) != len(values):
        raise RError("invalid 'rle' structure", call)
    for v in (lengths, values):
        if not isinstance(v, RVector) or v.attrs and v.attrs.keys() - {"names"}:
            raise NotSupported("inverse.rle() of these lengths or values")
    if lengths.type not in ("integer", "double", "logical"):
        raise NotSupported("inverse.rle() of lengths that aren't numbers")
    if any(k is None or k != k or k <= -1 for k in lengths.data):
        raise RError("invalid 'times' value", call)
    if any(k > 2147483647 for k in lengths.data):
        raise NotSupported("inverse.rle() of lengths past the integers")
    counts = [int(k) for k in lengths.data]
    with mem.reserve(sum(counts), values.type):
        return RVector(values.type, [e for e, k in zip(values.data, counts) for _ in range(k)])


def print_rle(sess, args):
    """print(x, digits) of an rle() value: x, invisibly."""
    given = dict(args)
    if given.keys() - {"x", "digits"}:
        raise NotSupported("print() of an rle() value with arguments other than digits =")
    digits = given.get("digits")
    if digits is not None:
        if not (isinstance(digits, RVector) and digits.type in ("integer", "double") and not digits.attrs
                and len(digits) == 1 and digits.data[0] in range(1, 16)):
            raise NotSupported("print(digits =) of an rle() value other than a whole number from 1 to 15")
        digits = int(digits.data[0])
    show(sess, given["x"], digits)
    sess.visible = False
    return given["x"]


def show(sess, v, digits=None):
    """Write v as R prints it."""
    from .attrs import _rs_class
    from .strs import _vector_bound, _vector_line
    classes = v.attrs["class"].data
    if any(_rs_class(c) for c in classes[:list(classes).index("rle")]):
        raise NotSupported("printing an rle() value with another of R's classes before it")
    digits = sess.options["digits"] if digits is None else digits
    scipen, width = sess.options["scipen"], sess.options["width"]
    parts = [_field(v, name) for name in FIELDS]
    lines = chars = 0
    for p in parts:
        if p is NULL:
            continue
        if not isinstance(p, RVector) or p.attrs and p.attrs.keys() - {"names"}:
            raise NotSupported("printing an rle() value with these parts")
        n, c = _vector_bound(p, 0, scipen, width)
        lines, chars = lines + n, chars + c
    with mem.reserve(lines + 3, "character", extra_bytes=2 * chars):
        sess.write_out("Run Length Encoding\n")
        for name, p in zip(FIELDS, parts):
            line, after = ("NULL", ()) if p is NULL else _vector_line(p, False, 0, scipen, width, digits=digits)
            sess.write_out("  %-7s: %s\n" % (name, line))
            for s in after:
                sess.write_out(s + "\n")


ENTRIES = {"rle": rle, "inverse.rle": on_need("inverse.rle", _inverse)}
