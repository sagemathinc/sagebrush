"""combn(), as R 4.5.3 gives it (rill-tests/combn/, R as a black box; the manual's page "combn").  Loaded at the first
call.

- combn(x, m): x's elements m at a time, in the order of their positions, the last changing first (combinations of
  range(n) in lexicographic order, which itertools.combinations gives): a matrix of m rows, a column each; a single
  positive whole number x is 1:x; m's fraction is dropped.
- FUN is called on each combination (which keeps x's names, a factor's levels and a Date's class) with combn()'s further
  arguments, and must be a function.  With simplify = TRUE the results are put together by the first one's extents: a
  vector for single values, a matrix for vectors, an array of one more extent for matrices, their names dropped; a
  shorter result is repeated to the first one's length when it divides that.  simplify = FALSE gives a list, a
  place shorter for each NULL that FUN gave before its end: the results are put in one by one, as by [[<-.
- A factor's matrix is a factor with extents; a Date's is its numbers of days.
Refused: lists and data frames where a matrix is asked, x with another class, FUN's results that are lists, factors or
of a kind a matrix can't hold.

Memory (design §8.5): the result is reserved, sized by the count of combinations, before the first is made.
"""

import itertools

from . import mem
from .apply import _invoke
from .eval import NotSupported, RError
from .factors import is_factor
from .onneed import flag, needed, on_need
from .values import NULL, RBuiltin, RClosure, RList, RVector, chr_, has_class, int_
from .vecops import ORDER

INT_MAX = 2147483647


def _size(m, call):
    """combn()'s m as a whole number."""
    if m is not NULL and not isinstance(m, (RVector, RList)):
        raise NotSupported("combn() with this kind of m")
    if m is NULL or len(m) != 1:
        raise RError("length(m) == 1L is not TRUE", call)
    if m.attrs and "class" in m.attrs:
        raise NotSupported("combn() with an m that has a class")
    if not isinstance(m, RVector) or m.type not in ("integer", "double"):
        raise RError("is.numeric(m) is not TRUE", call)
    k = m.data[0]
    if k is None or k != k:
        raise RError("missing value where TRUE/FALSE needed", call)
    if k < 0:
        raise RError("m < 0", call)
    return k


def _count(n, k):
    """The number of combinations of n things k at a time, or None when it is above INT_MAX."""
    count, k = 1, min(k, n - k)
    for i in range(1, k + 1):
        # (exact: after step i it is the binomial coefficient of n - k + i and i, which only grows)
        count = count * (n - k + i) // i
        if count > INT_MAX:
            return None
    return count


def _source(x, call):
    """x as combn() takes it: 1:x for a single positive whole number."""
    if x is NULL:
        return x
    if not isinstance(x, (RVector, RList)):
        raise NotSupported("combn() of this kind of value")
    attrs = x.attrs or {}
    if "class" in attrs and not (list(attrs["class"].data) == ["Date"] or is_factor(x)):
        raise NotSupported("combn() of a value of class %s" % ", ".join('"%s"' % c for c in attrs["class"].data))
    if len(x) == 1 and x.type in ("integer", "double") and not is_factor(x) and "class" not in attrs:
        n = x.data[0]
        if n is None or n != n:
            raise RError("missing value where TRUE/FALSE needed", call)
        if n > INT_MAX:
            raise NotSupported("combn() of a number past the integers")
        if n >= 1 and n == int(n):
            return range(1, int(n) + 1)
    return x


def _taker(x):
    """A function of positions: x's elements there, as x[positions]."""
    if isinstance(x, range):
        return lambda at: int_([i + 1 for i in at])
    names, dim, title = (x.attrs or {}).get("names"), (x.attrs or {}).get("dim"), None
    # (of an array of one dimension, tapply()'s value: an array of one again, or its named element, R 4.5.3)
    single = dim is not None and len(dim.data) == 1
    if single and x.attrs.get("dimnames") is not None:
        title = x.attrs["dimnames"].attrs
        names = x.attrs["dimnames"].data[0]
        names = None if names is NULL else names
    kept = {k: x.attrs[k] for k in ("levels", "class") if k in (x.attrs or ())}

    def take(at):
        attrs = dict({"names": chr_([names.data[i] for i in at])} if names is not None else (), **kept) or None
        data = [x.data[i] for i in at]
        if single and len(at) > 1:
            # (one without elements has no dimension: named integer(0))
            attrs = {"dim": int_([len(at)])}
            if names is not None:
                attrs["dimnames"] = RList([chr_([names.data[i] for i in at])], title)
        return RList(data, attrs) if isinstance(x, RList) else RVector(x.type, data, attrs)
    return take


def _fits(first, r, call):
    """Whether r, a result of FUN, goes beside the first: R puts each in its place before the next call of FUN."""
    if first is NULL:
        raise RError("'data' must be of a vector type, was 'NULL'", call)
    if r is not NULL and (not isinstance(r, RVector) or r.attrs and "class" in r.attrs and not (
            has_class(r, "Date") or has_class(r, "difftime"))):
        raise NotSupported("combn(simplify = TRUE) of these results of FUN")
    size, n = len(first), 0 if r is NULL else len(r)
    if not size and (r is NULL or n):
        raise NotSupported("combn(simplify = TRUE) of results without elements and others")
    if size and r is not NULL and not n:
        raise RError("replacement has length zero", call)
    if size and (not n or size % n):
        raise RError("number of items to replace is not a multiple of replacement length", call)


def _joined(results, count, call):
    """combn()'s simplified result of FUN's results, which fit the first."""
    from .base import coerce_elt
    first = results[0]
    size, dim = len(first), (first.attrs or {}).get("dim")
    widest = max((r.type for r in results), key=ORDER.index)
    # (numbers made strings are their text, long at a large scipen, a shorter result's repeated: mem.text_extra)
    text = sum(size // len(r) * mem.text_extra(r, widest) for r in results if len(r))
    with mem.reserve(size * count, widest, extra_bytes=text):
        t, data = first.type, []
        for r in results:
            if ORDER.index(r.type) > ORDER.index(t):
                # (the elements before it change type now: a TRUE is "TRUE" next to text, "1" when a number came between)
                data, t = [coerce_elt(e, t, r.type) for e in data], r.type
            part = r.data if r.type == t else [coerce_elt(e, r.type, t) for e in r.data]
            data.extend(part if len(part) == size else list(part) * (size // len(part)))
        whole = [count] if size == 1 and dim is None else [*(dim.data if dim is not None else [size]), count]
        return RVector(t, data, {"dim": int_(whole)})


def _steps(sess, call, args):
    given = {k: v for k, v in args if k in ("x", "m", "FUN", "simplify")}
    extra = [(k, v) for k, v in args if k not in given]
    k = _size((yield from needed(given, "m", "combn", call)), call)
    x = _source((yield from needed(given, "x", "combn", call)), call)
    n = 0 if x is NULL else len(x)
    if n < k:
        raise RError("n < m", call)
    k = int(k)
    simplify = yield from flag(call, given, "simplify", "combn", True)
    fun = (yield given["FUN"]) if "FUN" in given else NULL
    if fun is not NULL and not isinstance(fun, (RClosure, RBuiltin)):
        raise RError("'FUN' must be a function or NULL", call)
    count = _count(n, k)
    t = "integer" if isinstance(x, range) else "list" if x is NULL else x.type
    if count is None:
        if simplify:
            # (FUN is called once, for the extents)
            first = NULL
            if fun is not NULL:
                with mem.reserve(k, t):
                    first = yield _invoke(fun, [(None, _taker(x)(range(k)))], extra)
            sess.warn("NAs introduced by coercion to integer range", call)
            if fun is not NULL:
                _fits(first, first, call)
            raise RError("invalid 'ncol' value (too large or NA)", call)
        raise NotSupported("combn() with more than %d combinations" % INT_MAX)
    if fun is NULL and simplify:
        if x is NULL:
            raise RError("'data' must be of a vector type, was 'NULL'", call)
        if isinstance(x, RList):
            raise NotSupported("combn() of a list, but with simplify = FALSE")
        attrs = {"dim": int_([k, count])}
        if not isinstance(x, range) and is_factor(x):
            attrs.update(levels=x.attrs["levels"], **{"class": x.attrs["class"]})
        if not k:
            # (the one combination of nothing: no element is needed, however many there are)
            return RVector(t, [], attrs)
        # (the elements, x's own as itertools holds them, and one combination at a time)
        with mem.reserve(k * count, t, (n, "integer"), (k, "integer")):
            data = list(range(1, n + 1)) if isinstance(x, range) else x.data
            return RVector(t, [e for c in itertools.combinations(data, k) for e in c], attrs)
    if x is NULL:
        raise NotSupported("combn(NULL) with FUN or simplify = FALSE")
    if simplify and is_factor(x):
        raise NotSupported("combn() of a factor with FUN, but with simplify = FALSE")
    take = _taker(x)
    # (each combination's elements are held while its result may be one of them; the results' list)
    # (and the positions they are taken from)
    with mem.reserve(k * count, t, (count, "list"), (n if k else 0, "integer")):
        results, length = [], count
        for i, at in enumerate(itertools.combinations(range(n), k) if k else [()]):
            v = take(at)
            v = v if fun is NULL else (yield _invoke(fun, [(None, v)], extra))
            results.append(v)
            if simplify:
                _fits(results[0], v, call)
            elif v is not NULL:
                length = max(length, i + 1)
            elif i < length:
                # (a NULL takes its place out of the list, which starts with one for each combination)
                length -= 1
        return _joined(results, count, call) if simplify else RList(results[:length])


ENTRIES = {"combn": on_need("combn", _steps)}
