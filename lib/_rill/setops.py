"""union(), setdiff(), intersect() and is.element(), as R 4.5.3 gives them (rill-tests/sets/, R as a black box; the
manual's page "sets").  Loaded at the first call of one.

- Each works on its operands as as.vector() gives them: names, dim and a class are dropped, a factor is its labels and
  a Date its number of days, so union(D, 1) is numeric.  Two factors, two Dates or two difftimes stay what they are.
- union: the distinct elements of c(x, y).  setdiff: the distinct elements of x that y lacks, in x's type.  intersect:
  the distinct elements of x that y has, in the type c(x, y) has.  All in x's order, then y's; elements are equal as
  match() has it (NA matches NA, NaN NaN; numbers against strings as text).  is.element(el, set) is match() of the
  plain vectors, so a Date never equals its text there.
- NULL: setdiff(NULL, y), intersect with NULL on either side and union(NULL, NULL) are NULL; setdiff and intersect
  don't evaluate y when x is NULL.
- Two factors: union's and intersect's levels are x's, then y's new ones (union's of an ordered x and a
  plain y: y's first); ordered only when both are, with the same levels.  setdiff keeps x's levels and class.
Refused: lists and data frames, values that aren't vectors, classes other than those above, difftimes in two units.

Memory (design §8.5): each reserves both operands' copies, its result and its index before it builds them.
"""

from . import mem
from .eval import PLAIN, Callback, LazyArg, NotSupported
from .factors import is_factor, labels_of, levels_of, make
from .values import NULL, RVector
from .vecops import ORDER, _key, _match_positions

# (the classes whose value is their plain vector's, R 4.5.3: union(I("a"), I("b")) is "a" "b")
_DROPPED = frozenset(("AsIs", "table", "noquote"))


def _elements(v, what):
    """(v's elements as a plain vector or NULL, what else v is: "factor", "Date", ("difftime", its units) or None)."""
    if v is NULL:
        return v, None
    if not isinstance(v, RVector):
        raise NotSupported("%s() of this kind of value" % what)
    cls = v.attrs["class"].data if v.attrs and "class" in v.attrs else ()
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


def _y_if_needed(name, work):
    """The builtin name, whose y is evaluated only when x isn't NULL: work of x and y."""
    def run(sess, call, args):
        given = dict(args)

        def steps():
            y = given["y"]
            return work(given["x"], (yield y.expr) if isinstance(y, LazyArg) else y)

        if given["x"] is NULL:
            return NULL
        if isinstance(given["y"], LazyArg):
            return Callback(steps(), frame_call=PLAIN, frame_names=(name,))
        # (called with values: by outer() or another builtin)
        return work(given["x"], given["y"])
    return run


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


def _work(x, y, t):
    """What an operation on x and y in type t holds: both in t, the keys seen and the result."""
    n = [0 if v is NULL else len(v.data) for v in (x, y)]
    text = sum(mem.text_extra(v, t) for v in (x, y) if v is not NULL)
    levels = [(2 * len(levels_of(v)), "character") for v in (x, y) if is_factor(v)]
    return mem.reserve(sum(n), t, (2 * sum(n), t), (sum(n), "integer"), *levels, extra_bytes=2 * text)


def union(sess, call, args):
    from .base import coerce
    given = dict(args)
    x, y = given["x"], given["y"]
    parts, also = _both(x, y, "union")
    parts = [p for p in parts if p is not NULL]
    if not parts:
        return NULL
    t = _joined(*parts)
    with _work(x, y, t):
        seen, out = set(), []
        for p in parts:
            out.extend(_distinct(coerce(p, t), t, seen))
        return _as_given(RVector(t, out), x, y, also, "union")


def _setdiff(x, y):
    (a, b), also = _both(x, y, "setdiff")
    if b is NULL:
        b = RVector("logical", [])
    with _work(x, y, _joined(a, b)):
        left = [e for e, at in zip(a.data, _match_positions(a, b)) if at is None]
        return _as_given(RVector(a.type, list(_distinct(left, a.type, set()))), x, y, also, "setdiff")


def _intersect(x, y):
    from .base import coerce
    (a, b), also = _both(x, y, "intersect")
    if b is NULL:
        return NULL
    t = _joined(a, b)
    with _work(x, y, t):
        shared = [e for e, at in zip(a.data, _match_positions(a, b)) if at is not None]
        out = list(_distinct(coerce(RVector(a.type, shared), t), t, set()))
        return _as_given(RVector(t, out), x, y, also, "intersect")


def is_element(sess, call, args):
    given = dict(args)
    x, y = given["el"], given["set"]
    parts, _ = _both(x, y, "is.element")
    a, b = (RVector("logical", []) if p is NULL else p for p in parts)
    with _work(x, y, _joined(a, b)):
        return RVector("logical", [at is not None for at in _match_positions(a, b)])


ENTRIES = {"union": union, "is.element": is_element,
           "setdiff": _y_if_needed("setdiff", _setdiff), "intersect": _y_if_needed("intersect", _intersect)}
