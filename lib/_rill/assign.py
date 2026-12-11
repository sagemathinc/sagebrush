"""Rill's replacement builtins for atomic vectors (design/rill.md §8.3): `[<-`, `[[<-` and `names<-`, the
functions eval.py's replacement path (`f(x, ...) <- value`) calls, as R 4.5.3 gives them (rill-tests/vec/).

Each builds a new vector: the old one is never changed, so another variable holding it keeps its values (R's
copy on modify), and a refusal leaves the variable as it was.  What R does, observed:

- `x[i] <- value`: positive, negative, logical and character subscripts, an empty one for all of x; positions
  past the end grow x with NA (and "" names when x has names); a name not in x's names adds an element under
  that name; the value is recycled, with R's warning when the positions aren't a multiple of its length; the
  result's type is the higher of x's and the value's.
- `x[[i]] <- value`: one position or name, one value.
- `names(x) <- value`: as character, padded with NA; NULL removes them.

Lists have their own module (lists.py): their branches go on top of these.

Memory (design section 8.5): each reserves its whole peak first, in one reservation: the result (sized by an
upper bound read from the subscript, before anything is built), its names, the positions, the value coerced, and
for names a subscript's name index.
"""

import itertools
import math

from . import mem
from .access import _positions, names_or_1d
from .eval import NotSupported, RError
from .values import MISSING, NULL, Lang, RList, RVector, Sym, has_class, sym

ORDER = ("logical", "integer", "double", "complex", "character")


def _higher(a, b):
    return a if ORDER.index(a) >= ORDER.index(b) else b


def _coerce(v, to):
    """v's elements as type `to` (base.coerce's rules)."""
    from .base import coerce
    return v.data if v.type == to else coerce(v, to)


def _target(x, call):
    if x is NULL:
        return RVector("logical", [])
    if not isinstance(x, RVector):
        raise NotSupported("replacing in this kind of value")
    return x


def _value(v, call):
    if v is NULL or (isinstance(v, RVector) and not v.data):
        raise RError("replacement has length zero", call)
    if not isinstance(v, RVector):
        raise NotSupported("replacing with this kind of value")
    return v


def _assign_positions(i, x, call):
    """The 0-based positions `x[i] <- v` writes (None: an NA subscript), and the new names it adds (for
    positions past the end reached by name)."""
    if i is MISSING:
        return list(range(len(x.data))), {}
    if isinstance(i, RVector) and i.type == "character":
        # (a Date made from a one-way table is matched by its dimnames, R 4.5.3)
        nm = names_or_1d(x)
        # (an empty name never matches, not even an empty name of x: each "" adds an element, R 4.5.3)
        where = {}
        if nm is not None:
            for k, s in enumerate(nm.data):
                if s is not None and s != "" and s not in where:
                    where[s] = k
        out, added, n = [], {}, len(x.data)
        for s in i.data:
            if s is None:
                raise NotSupported("an NA name in a replacement")
            if s == "" or s not in where:
                p = n + len(added)
                added[p] = s
                if s != "":
                    where[s] = p
                out.append(p)
            else:
                out.append(where[s])
        return out, added
    if isinstance(i, RVector) and i.type in ("logical", "integer", "double"):
        return _positions(i, x, call), {}
    if isinstance(i, RVector) or i is NULL:
        return _positions(i, x, call), {}
    raise RError("invalid subscript type '%s'" % _kind(i), call)


def _kind(v):
    from .values import Lang, Sym
    if isinstance(v, Sym):
        return "symbol"
    if isinstance(v, Lang):
        return "language"
    return "list"


def _size_bound(i, n):
    """An upper bound of x[i] <- v's result length, read from the subscript without building anything: the
    highest positive position, a logical subscript's length, or every name new."""
    if isinstance(i, RVector) and i.type in ("integer", "double"):
        top = n
        for e in i.data:
            if e is not None and e == e and not math.isinf(e) and e >= 1:
                top = max(top, int(e))
        return top
    if isinstance(i, RVector) and i.type == "logical":
        return max(n, len(i.data))
    if isinstance(i, RVector) and i.type == "character":
        return n + len(i.data)
    return n


def _assign_empty(x, i, v, call):
    """x[i] <- a zero-length value (R 4.5.3): NULL, or a zero-length x and a value of its type, stay as they are;
    else nothing may be selected (an NA position counts), and x takes the higher type."""
    if x is NULL:
        return NULL
    if not isinstance(x, RVector):
        raise NotSupported("replacing in this kind of value")
    vt = v.type if isinstance(v, RVector) else None
    if not x.data and vt == x.type:
        # (a zero-length x and a zero-length value of its type: as it is; NULL still checks the selection)
        return x
    n = len(x.data)
    li = len(i.data) if isinstance(i, RVector) else n
    rtype = _higher(x.type, vt) if vt else x.type
    with mem.reserve(n, rtype, (max(li, n), "integer"), *([(n + li, "integer")] if isinstance(i, RVector) and i.type == "character" else [])):
        pos, added = _assign_positions(i, x, call)
        if pos or added:
            raise RError("replacement has length zero", call)
        # (a logical subscript longer than x still grows it, with NA: x[c(FALSE, FALSE, FALSE, FALSE)] <- NULL)
        grow = len(i.data) - n if isinstance(i, RVector) and i.type == "logical" and len(i.data) > n else 0
        if rtype == x.type and not grow:
            return x
        data = list(x.data) if rtype == x.type else _coerce(x, rtype)
        data.extend(itertools.repeat(None, grow))
        return RVector(rtype, data, _result_attrs(x, n + grow, {}))


def _result_attrs(x, size, added):
    """x[i] <- v's attributes, of size elements: x's, all kept, as R's default `[<-` keeps them (its class, levels,
    dim, units: m[1] <- 9L is still a matrix).  Grown past x's length, x loses its dim and dimnames (m[5] <- 1L of
    a 2x2 matrix is a plain vector), and its names (a one-way array's dimnames) grow with "" or the names added,
    R 4.5.3."""
    attrs = dict(x.attrs) if x.attrs else {}
    n = len(x.data)
    if size == n:
        return attrs or None
    nm = names_or_1d(x)
    first = nm is not None and "names" not in attrs
    attrs.pop("dim", None)
    attrs.pop("dimnames", None)
    if nm is not None or added:
        names = list(nm.data) if nm is not None else [""] * n
        names.extend(itertools.repeat("", size - n))
        for p, s in added.items():
            names[p] = s
        nv = RVector("character", names)
        # (a one-way array's names come first, where its dim was: names, then class)
        attrs = dict({"names": nv}, **attrs) if first else dict(attrs, names=nv)
    return attrs or None


def _in_method(f, frames):
    """f(), its errors from inside an R method: R's "Calls: [<- -> [<-.factor"."""
    try:
        return f()
    except RError as err:
        if getattr(err, "frames", None) is None:
            err.frames = frames
        raise


def _subscripts(call, i):
    """The subscripts as the user wrote them, for the call R names a method's warning by (x[i] <- v's i), or i's
    value when x isn't a variable."""
    t = call.args[0][1] if isinstance(call, Lang) and call.args else None
    if isinstance(t, Lang) and t.args and isinstance(t.args[0][1], Sym):
        # (f[] <- v: R's `[<-.factor`(`*tmp*`, , value = v))
        return list(t.args[1:]) or [(None, MISSING)]
    return [(None, i)]


def _shown(v):
    """v as R deparses a value in a call: 1:2, c("z", "y") (a factor by its codes, R 4.5.3); a long one as it
    is, not rebuilt element by element."""
    if not 2 <= len(v.data) <= 100 or (v.attrs and set(v.attrs) - {"levels", "class"}):
        return RVector(v.type, v.data)
    d = v.data
    if v.type == "integer" and None not in d and all(b == a + 1 for a, b in zip(d, d[1:])):
        return Lang(sym(":"), [(None, RVector("integer", [d[0]])), (None, RVector("integer", [d[-1]]))])
    return Lang(sym("c"), [(None, RVector(v.type, [e])) for e in d])


def _assign_factor(sess, call, x, i, raw, double):
    """`[<-.factor` (`[[<-.factor`): the value as x's level codes, each matched by its text (a factor value's
    labels); one not among x's levels is NA, with R's warning; then R's x[...] <- m, R 4.5.3."""
    from .factors import is_factor, labels_of, levels_of
    generic = "[[<-" if double else "[<-"
    method = generic + ".factor"
    inner = Lang(sym("<-"), [(None, Lang(sym("[[" if double else "["), [(None, sym("x")), (None, sym("..."))])),
                             (None, sym("m"))])
    codes = raw
    if isinstance(raw, RVector):
        if raw.attrs and "class" in raw.attrs and not is_factor(raw):
            raise NotSupported("assigning a %s value into a factor" % raw.attrs["class"].data[0])
        # (the value's text and its codes, held together)
        with mem.reserve(len(raw.data), "integer", (len(raw.data), "character")):
            labels = labels_of(raw) if is_factor(raw) else _coerce(raw, "character")
            where = {}
            for k, lev in enumerate(levels_of(x)):
                where.setdefault(lev, k + 1)
            data = [None if s is None else where.get(s) for s in labels]
        if any(c is None and s is not None for c, s in zip(data, labels)):
            sess.warn("invalid factor level, NA generated",
                      Lang(sym(method), [(None, sym("*tmp*"))] + _subscripts(call, i) + [("value", _shown(raw))]))
        codes = RVector("integer", data)
    elif raw is not NULL:
        raise NotSupported("replacing with this kind of value")
    return _in_method(lambda: _assign_default(sess, inner, x, i, codes), [generic, method])


def _assign_dated(sess, call, x, i, raw):
    """`[<-.Date` and `[<-.difftime`: the value as days (as.Date's) or in x's units, then R's default, x's class
    and units kept; a zero-length value leaves a Date as it is, R 4.5.3."""
    if has_class(x, "Date"):
        if raw is NULL or (isinstance(raw, RVector) and not raw.data):
            return x
        inner, frames = Lang(sym("NextMethod"), [(None, sym(".Generic"))]), ["[<-", "[<-.Date", ".Date", "NextMethod"]
        value = _as_days(sess, call, raw)
    else:
        inner, frames = Lang(sym("NextMethod"), [(None, RVector("character", ["[<-"]))]), ["[<-", "[<-.difftime", "NextMethod"]
        value = raw
        if has_class(raw, "difftime"):
            from .dates import UNIT_SECONDS
            f = UNIT_SECONDS[raw.attrs["units"].data[0]] / UNIT_SECONDS[x.attrs["units"].data[0]]
            with mem.reserve(len(raw.data), "double"):
                value = RVector("double", [None if e is None else e * f for e in raw.data])
    return _in_method(lambda: _assign_default(sess, inner, x, i, value), frames)


def _as_days(sess, call, v):
    """A value assigned into a Date, as as.Date() reads it: a Date's or a number's days, NA, or a date's text."""
    if not isinstance(v, RVector):
        raise NotSupported("replacing with this kind of value")
    if has_class(v, "Date"):
        return RVector(v.type, v.data)
    if v.attrs and "class" in v.attrs:
        raise NotSupported("assigning a %s value into a Date" % v.attrs["class"].data[0])
    if v.type in ("integer", "double"):
        return v
    if v.type == "logical" and all(e is None for e in v.data):
        # (as.Date(NA) is a double NA)
        with mem.reserve(len(v.data), "double"):
            return RVector("double", list(v.data))
    if v.type == "character":
        from .dates import as_date
        try:
            d = as_date(sess, call, [("x", RVector("character", v.data))])
            return RVector(d.type, d.data)
        except RError:
            raise NotSupported("assigning this text into a Date")
    raise NotSupported("assigning a %s value into a Date" % v.type)


def subassign(sess, call, args, double=False):
    """`[<-`(x, i, value) (`[[<-` when double), with R's methods for a factor and (`[<-` only) a Date and a
    difftime; any other x keeps its attributes, as R's default does."""
    if len(args) > 3:
        raise NotSupported("[<- with %d subscripts" % (len(args) - 2))
    # (x[] <- v: no subscript, all of x)
    i = args[1][1] if len(args) == 3 else MISSING
    x, raw = args[0][1], args[-1][1]
    from .factors import is_factor
    if is_factor(x):
        return _assign_factor(sess, call, x, i, raw, double)
    if not double and (has_class(x, "Date") or has_class(x, "difftime")):
        return _assign_dated(sess, call, x, i, raw)
    return _assign_default(sess, call, x, i, raw)


def _assign_default(sess, call, x, i, raw):
    """R's default `[<-`: x[i] <- raw, x's attributes kept (_result_attrs); call is the one its errors and
    warnings name."""
    if raw is NULL or (isinstance(raw, RVector) and not raw.data):
        return _assign_empty(x, i, raw, call)
    x = _target(x, call)
    value = _value(raw, call)
    n = len(x.data)
    li = len(i.data) if isinstance(i, RVector) else n
    m = len(value.data)
    rtype = _higher(x.type, value.type)
    by_name = isinstance(i, RVector) and i.type == "character"
    nm = names_or_1d(x)
    bound = _size_bound(i, n)
    # (the whole peak: the result, the positions, the value coerced, a name subscript's index, the names)
    extra = [(max(li, n), "integer"), (m, rtype)]
    if by_name:
        extra.append((n + li, "integer"))
    if nm is not None or by_name:
        extra.append((bound, "character"))
    with mem.reserve(bound, rtype, *extra):
        pos, added = _assign_positions(i, x, call)
        if any(p is None for p in pos):
            if m > 1:
                raise RError("NAs are not allowed in subscripted assignments", call)
            # (an NA subscript writes nothing: dropped in place)
            w = 0
            for p in pos:
                if p is not None:
                    pos[w] = p
                    w += 1
            del pos[w:]
        if pos and len(pos) % m:
            sess.warn("number of items to replace is not a multiple of replacement length", call)
        size = max(n, max(pos, default=-1) + 1)
        if isinstance(i, RVector) and i.type == "logical":
            # (a logical subscript longer than x grows it to the subscript's length, R 4.5.3)
            size = max(size, len(i.data))
        data = list(x.data) if x.type == rtype else _coerce(x, rtype)
        data.extend(itertools.repeat(None, size - n))
        vals = value.data if value.type == rtype else _coerce(value, rtype)
        for k, p in enumerate(pos):
            data[p] = vals[k % m]
        return RVector(rtype, data, _result_attrs(x, size, added))


def subassign2(sess, call, args):
    """`[[<-`(x, i, value): one element."""
    if len(args) != 3:
        raise NotSupported("[[<- with these arguments")
    x = _target(args[0][1], call)
    i, value = args[1][1], args[2][1]
    if value is NULL or (isinstance(value, RVector) and not value.data):
        raise RError("replacement has length zero", call)
    if not isinstance(value, RVector):
        raise NotSupported("[[<- with this kind of value")
    if len(value.data) > 1:
        raise RError("more elements supplied than there are to replace", call)
    if not isinstance(i, RVector) or len(i.data) != 1:
        raise NotSupported("[[<- with this subscript")
    if i.type in ("integer", "double"):
        e = i.data[0]
        if e is None or (isinstance(e, float) and (e != e or math.isinf(e))):
            raise NotSupported("[[<- with an NA subscript")
        where = "OneIndex <real>" if i.type == "double" else "integerOneIndex"
        k, n = int(e), len(x.data)
        if k < 0:
            # (a negative index must leave exactly one element, so only of two: x[[-1]] is the second; of one
            # element or none, R's "less than one"; of more, or past the end, "more than one", R 4.5.3)
            if n <= 1:
                raise RError("attempt to select less than one element in " + where, call)
            if n > 2 or -k > 2:
                raise RError("attempt to select more than one element in " + where, call)
            i = RVector("integer", [3 + k])
        elif k < 1:
            raise RError("attempt to select less than one element in " + where, call)
    elif i.type != "character":
        raise NotSupported("[[<- with a %s subscript" % i.type)
    return subassign(sess, call, [args[0], (None, i), ("value", value)], double=True)


def _as_text(value):
    """value as as.character() reads it for names<-: a factor's labels and a Date's text, R 4.5.3 (names(x) <-
    factor(c("a", "b")) names x a and b, not 1 and 2); another class reads as its values, as before."""
    from .factors import is_factor, labels_of
    from .values import has_class
    if is_factor(value):
        return RVector("character", labels_of(value))
    if has_class(value, "Date"):
        from .dates import text_of
        return RVector("character", text_of(value))
    return value


def names_assign(sess, call, args):
    """`names<-`(x, value)."""
    x, value = args[0][1], args[1][1]
    if not isinstance(x, RVector):
        raise NotSupported("names<- of this kind of value")
    n = len(x.data)
    attrs = dict(x.attrs) if x.attrs else {}
    # (an array of one extent keeps its names as its dimnames, R 4.5.3: names(x) <- c("u", "v") replaces the
    # dimnames with list(c("u", "v")), and names(x) <- NULL removes them)
    one_extent = "dim" in attrs and len(attrs["dim"].data) == 1
    if value is NULL:
        attrs.pop("names", None)
        if one_extent and n:
            # (an array of no elements keeps its list(NULL) dimnames, R 4.5.3)
            attrs.pop("dimnames", None)
        return RVector(x.type, x.data, attrs or None)
    if not isinstance(value, RVector):
        raise NotSupported("names<- with this kind of value")
    if len(value.data) > n:
        raise RError("'names' attribute [%d] must be the same length as the vector [%d]" % (len(value.data), n), call)
    # (the names, built in place from the value coerced)
    with mem.reserve(n, "character"):
        names = list(value.data) if value.type == "character" else _coerce(_as_text(value), "character")
        names.extend(itertools.repeat(None, n - len(value.data)))
        if one_extent:
            attrs.pop("names", None)
            # (an array of no elements keeps list(NULL) as its dimnames, R 4.5.3: names(a) is still NULL)
            attrs["dimnames"] = RList([RVector("character", names) if n else NULL])
        else:
            attrs["names"] = RVector("character", names)
        return RVector(x.type, x.data, attrs)
