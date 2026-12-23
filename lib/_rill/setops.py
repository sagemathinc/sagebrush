"""union(), setdiff(), intersect() and is.element(), as R 4.5.3 gives them (rill-tests/sets/, R as a black box; the
manual's page "sets").  Loaded at the first call of one.

- Each works on its operands as as.vector() gives them: names, dim and a class are dropped, a factor is its labels and
  a Date its number of days, so union(D, 1) is numeric.  Two factors, two Dates or two difftimes stay what they are.
- union: the distinct elements of x, then those of y that x lacks.  setdiff: the distinct elements of x that y lacks, in
  x's type.  intersect: the distinct elements of x that y has.  Repeats within one operand are dropped by its own type's
  exact values, before anything is converted: union(c(0.3, 0.1 + 0.2), "0.3") is "0.3" "0.3".  Between the operands
  elements are equal as match() has it (NA matches NA, NaN NaN; numbers against strings as text); then the result takes
  the type c(x, y) has.  is.element(el, set) is match() of the plain vectors, so a Date never equals its text there.
- Two Dates match when they are the same day (as.Date(1) and as.Date(1.5)), two difftimes when their numbers have the
  same text at 15 digits (0.3 and 0.1 + 0.2); beside any other value they are their exact numbers.
  is.element() of two noquote values or two I() goes by their text too: noquote(TRUE) isn't noquote(1).
- NULL: setdiff(NULL, y), intersect with NULL on either side and union(NULL, NULL) are NULL; setdiff and intersect
  don't read y when x is NULL.  x is read first, however the call is written, and a missing argument is an error only
  when it is read.
- Two factors: union's and intersect's levels are x's, then y's new ones (union's of an ordered x and a
  plain y: y's first); ordered only when both are, with the same levels.  setdiff keeps x's levels and class.
Refused: lists and data frames, values that aren't vectors, classes other than those above, attributes of the user's
own, factors with an NA level, difftimes in two units.

Memory (design §8.5): each reserves both operands' copies, its result and its index before it builds them.
"""

import math

from . import mem
from .eval import NotSupported
from .factors import is_factor, labels_of, levels_of, make
from .noquote import is_noquote
from .onneed import needed, on_need
from .values import NULL, RVector, user_marked
from .vecops import ORDER, _key, _match_positions

# (the classes whose value is their plain vector's, R 4.5.3: union(I("a"), I("b")) is "a" "b")
_DROPPED = frozenset(("AsIs", "table"))


def _elements(v, what):
    """(v's elements as a plain vector or NULL, what else v is: "factor", "Date", ("difftime", its units) or None)."""
    if v is NULL:
        return v, None
    if not isinstance(v, RVector):
        raise NotSupported("%s() of this kind of value" % what)
    if is_noquote(v):
        return RVector(v.type, v.data), None
    if user_marked(v):
        raise NotSupported("%s() of a value with attributes or a class of its own" % what)
    cls = v.attrs["class"].data if v.attrs and "class" in v.attrs else ()
    if cls and is_factor(v) and None in v.attrs["levels"].data:
        raise NotSupported("%s() of a factor with an NA level" % what)
    if cls and is_factor(v) and set(cls) <= {"factor", "ordered"}:
        return RVector("character", labels_of(v)), "factor"
    plain = RVector(v.type, v.data)
    if set(cls) <= _DROPPED:
        return plain, None
    if list(cls) == ["Date"]:
        return plain, "Date"
    if list(cls) == ["difftime"]:
        return plain, ("difftime", *v.attrs["units"].data)
    raise NotSupported("%s() of a value of class %s" % (what, ", ".join('"%s"' % c for c in cls)))


def _both(x, y, what):
    """The elements of x and of y, and what else both of them are."""
    values = (x, y)
    with mem.reserve(0, "character", *[(len(v.data), "character") for v in values if is_factor(v)]):
        parts = [_elements(v, what) for v in values]
        if parts[0][1] != parts[1][1] and all(isinstance(p[1], tuple) for p in parts):
            raise NotSupported("%s() of difftimes in different units" % what)
        return [p[0] for p in parts], parts[0][1] if parts[0][1] == parts[1][1] else None


def _matches(a, b, also):
    """The position in b of each of a's elements, or None: as match() has the two values, both of them also."""
    if also == "Date":
        a, b = _days(a), _days(b)
    elif isinstance(also, tuple):
        from .base import coerce
        a, b = (RVector("character", coerce(v, "character")) for v in (a, b))
    return _match_positions(a, b)


def _days(v):
    """The Dates v by their day alone: 1.5 is 1, -0.5 is -1."""
    if v.type != "double":
        return v
    return RVector("double", [e if e is None or not math.isfinite(e) else float(math.floor(e)) for e in v.data])


def _joined(*parts):
    """The type c() of parts has."""
    return max((p.type for p in parts), key=ORDER.index)


def _distinct(data, t, seen):
    """data's elements whose keys aren't in seen, which grows by them."""
    for e in data:
        k = _key(e, t)
        if k not in seen:
            seen.add(k)
            yield e


def _as_given(out, x, y, also, what):
    """out, the result's plain elements, as the factor, Date or difftime both operands are (also)."""
    if also is None:
        return out
    if also != "factor":
        return RVector(out.type, out.data, {k: x.attrs[k] for k in ("class", "units") if k in x.attrs})
    ordered, other = ("ordered" in v.attrs["class"].data for v in (x, y))
    if what == "union" and ordered and not other:
        # (R 4.5.3: an ordered x with a plain y has y's levels first, in union() alone)
        x, y = y, x
    levels, new = levels_of(x), []
    if what != "setdiff":
        ordered = ordered and other and levels == levels_of(y)
        known = set(levels)
        new = [v for v in levels_of(y) if v not in known]
    code = {v: k + 1 for k, v in enumerate([*levels, *new])}
    # (a missing value is NA's own level when there is one, as c() has it: factor(NA, exclude = NULL))
    return make([code.get(v) for v in out.data], [*levels, *new], ordered)


def _work(x, y, t, also):
    """What an operation on x and y in type t holds: both in t, the keys seen and the result; for two Dates or two
    difftimes the days or the texts they are matched by too."""
    n = [0 if v is NULL else len(v.data) for v in (x, y)]
    text = sum(mem.text_extra(v, t) for v in (x, y) if v is not NULL)
    levels = [(2 * len(levels_of(v)), "character") for v in (x, y) if is_factor(v)]
    if also == "Date" or isinstance(also, tuple):
        levels.append((2 * sum(n), "character"))
    return mem.reserve(sum(n), t, (2 * sum(n), t), (sum(n), "integer"), *levels, extra_bytes=2 * text)


def _union(x, y):
    (a, b), also = _both(x, y, "union")
    if a is NULL or b is NULL:
        if a is b:
            return NULL
        a, b = (b if a is NULL else a), RVector("logical", [])
    t = _joined(a, b)
    with _work(x, y, t, also):
        new = [e for e, at in zip(b.data, _matches(b, a, also)) if at is None]
        out = [*_converted(_distinct(a.data, a.type, set()), a.type, t),
               *_converted(_distinct(new, b.type, set()), b.type, t)]
        return _as_given(RVector(t, out), x, y, also, "union")


def _converted(data, t, to):
    from .base import coerce
    return coerce(RVector(t, list(data)), to)


def _setdiff(x, y):
    (a, b), also = _both(x, y, "setdiff")
    if b is NULL:
        b = RVector("logical", [])
    with _work(x, y, _joined(a, b), also):
        left = [e for e, at in zip(a.data, _matches(a, b, also)) if at is None]
        return _as_given(RVector(a.type, list(_distinct(left, a.type, set()))), x, y, also, "setdiff")


def _intersect(x, y):
    (a, b), also = _both(x, y, "intersect")
    if b is NULL:
        return NULL
    t = _joined(a, b)
    with _work(x, y, t, also):
        shared = [e for e, at in zip(a.data, _matches(a, b, also)) if at is not None]
        return _as_given(RVector(t, _converted(_distinct(shared, a.type, set()), a.type, t)), x, y, also, "intersect")


def _is_element(x, y):
    (a, b), also = _both(x, y, "is.element")
    a, b = (RVector("logical", []) if p is NULL else p for p in (a, b))
    if _by_text(x) and _by_text(x) == _by_text(y):
        also = ("text",)
    with _work(x, y, _joined(a, b), also):
        return RVector("logical", [at is not None for at in _matches(a, b, also)])


def _by_text(v):
    """The class of v when match() of two values with it goes by their text (a table's goes by the numbers)."""
    cls = list(v.attrs["class"].data) if isinstance(v, RVector) and v.attrs and "class" in v.attrs else None
    return cls if cls in (["noquote"], ["AsIs"]) else None


def _entry(name, work, formals=("x", "y"), null=False):
    """The builtin name: work of its two arguments, the second not read when the first is NULL and null is true."""
    def steps(sess, call, args):
        given = dict(args)
        x = yield from needed(given, formals[0], name, call, True)
        if null and x is NULL:
            return NULL
        return work(x, (yield from needed(given, formals[1], name, call, True)))
    return on_need(name, steps)


ENTRIES = {"union": _entry("union", _union), "is.element": _entry("is.element", _is_element, ("el", "set")),
           "setdiff": _entry("setdiff", _setdiff, null=True), "intersect": _entry("intersect", _intersect, null=True)}
