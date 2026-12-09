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
- x's other attributes stay (a matrix's dim and dimnames, a factor's levels, a class): all of them when x keeps its
  length, all but dim and dimnames when it grows.  A Date, a factor and a time difference take the value as their
  own `[<-` methods do (_class_value): a value not among a factor's levels is NA, with R's warning; a value one of
  them would convert in a way not yet fitted is refused, never stored as plain numbers or codes.

Lists have their own module (lists.py): their branches go on top of these.

Memory (design section 8.5): each reserves its whole peak first, in one reservation: the result (sized by an
upper bound read from the subscript, before anything is built), its names, the positions, the value coerced, and
for names a subscript's name index.
"""

import itertools
import math

from . import mem
from .access import _positions
from .eval import NotSupported, RError
from .values import MISSING, NULL, RList, RVector, has_class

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


def _names(x):
    return x.attrs.get("names") if x.attrs else None


def _assign_positions(i, x, call):
    """The 0-based positions `x[i] <- v` writes (None: an NA subscript), and the new names it adds (for
    positions past the end reached by name)."""
    if i is MISSING:
        return list(range(len(x.data))), {}
    if isinstance(i, RVector) and i.type == "character":
        nm = _names(x)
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


def _kept_attrs(x, names, grown):
    """x's attributes for x[i] <- v's result (R 4.5.3): all of them, names as `names` (None: none), but dim and
    dimnames dropped when it grew (m <- matrix(1:4, 2); m[6] <- 1L is a plain vector)."""
    out = {}
    for k, v in (x.attrs or {}).items():
        if k == "names":
            if names is not None:
                out[k] = names
        elif not (grown and k in ("dim", "dimnames")):
            out[k] = v
    if names is not None and "names" not in out:
        out["names"] = names
    return out or None


def _method_call(call, value, double):
    """The call R 4.5.3's `[<-.factor` (`[[<-.factor`) warns under for `x[i] <- value`: `[<-.factor`(`*tmp*`, i,
    value = <value>), i as written and the value as R deparses it; None where that isn't fitted (a target inside
    another, `[<-` called by name, a value deparsed otherwise)."""
    from .values import Lang, Sym, sym
    name = "[[<-.factor" if double else "[<-.factor"
    if isinstance(call, Lang) and isinstance(call.fn, Sym) and call.fn.name in ("[<-", "[[<-"):
        # (called by name: R's warning shows that call's own arguments, `[<-.factor`(f, 2, value = "z"))
        out = Lang(sym(name), list(call.args))
        from .fmt import deparse_call_line
        return out if len(deparse_call_line(out).encode("utf-8")) <= 60 else None
    target = call.args[0][1] if isinstance(call, Lang) and call.args else None
    if not (isinstance(call, Lang) and isinstance(call.fn, Sym) and call.fn.name in ("<-", "=", "<<-")
            and isinstance(target, Lang) and isinstance(target.fn, Sym) and target.fn.name in ("[", "[[")
            and target.args and isinstance(target.args[0][1], Sym)):
        return None
    nm = _names(value)
    vals = value.data
    if value.type == "integer" and len(vals) > 1 and nm is None and None not in vals and \
            all(b == a + 1 for a, b in zip(vals, vals[1:])):
        # (consecutive integers: R deparses 7:8)
        shown = Lang(sym(":"), [(None, RVector("double", [float(vals[0])])), (None, RVector("double", [float(vals[-1])]))])
    elif len(vals) == 1 and nm is None:
        shown = RVector(value.type, vals)
    elif value.type in ("character", "logical", "double", "complex") and (nm is None or len(vals) == 1):
        shown = Lang(sym("c"), [(None if nm is None else nm.data[k], RVector(value.type, [e])) for k, e in enumerate(vals)])
    else:
        return None
    out = Lang(sym(name), [(None, sym("*tmp*")), *target.args[1:], ("value", shown)])
    # (R breaks a deparse longer than its 60-byte cutoff and shows the first line, a cut not fitted here)
    from .fmt import deparse_call_line
    return out if len(deparse_call_line(out).encode("utf-8")) <= 60 else None


def _class_value(sess, x, value, call, double=False):
    """value as x's class's `[<-` method takes it (R 4.5.3), a plain vector: a factor's level codes, a Date's days, a
    time difference's number in x's units; any other value as it is.  What a method would convert in a way not
    fitted here is refused."""
    if has_class(x, "factor"):
        levels = x.attrs["levels"].data if "levels" in x.attrs else []
        if has_class(value, "factor"):
            from .factors import labels_of
            labels = labels_of(value)
        elif has_class(value, "Date"):
            # (matched by its text; R's warning shows its days: f[1] <- as.Date(2), "value = 2")
            from .dates import as_character
            labels = as_character(value).data
            value = RVector(value.type, value.data)
        elif has_class(value, "difftime"):
            # (matched by its number, as R's warning shows it: value = 4)
            from .base import coerce
            value = RVector(value.type, value.data)
            labels = coerce(value, "character")
        elif value.attrs and "class" in value.attrs:
            raise NotSupported("[<- of a factor with this kind of value")
        elif value.type in ("character", "logical", "integer", "double", "complex"):
            # (matched as text, as R's match() does: f[2] <- 1 is level "1")
            from .base import coerce
            labels = value.data if value.type == "character" else coerce(RVector(value.type, value.data), "character")
        else:
            raise NotSupported("[<- of a factor with this kind of value")
        where = {s: k + 1 for k, s in reversed(list(enumerate(levels)))}
        if any(s is not None and s not in where for s in labels):
            # (a value not among the levels: NA, with R's warning under its method's call)
            mcall = _method_call(call, value, double)
            if mcall is None:
                raise NotSupported("[<- of a factor with a value not among its levels, in this form")
            sess.warn("invalid factor level, NA generated", mcall)
        return RVector("integer", [where.get(s) if s is not None else None for s in labels])
    if has_class(x, "Date"):
        if has_class(value, "Date"):
            return RVector(value.type, value.data)
        if has_class(value, "factor"):
            # (as.Date() of a factor reads its labels)
            from .factors import labels_of
            value = RVector("character", labels_of(value))
        if value.attrs and "class" in value.attrs:
            raise NotSupported("[<- of a Date with this kind of value")
        if value.type == "character":
            from .dates import as_date
            try:
                d = as_date(sess, call, [("x", RVector("character", value.data))])
            except RError:
                # (R's as.Date error, under `[<-.Date`'s call)
                raise NotSupported("[<- of a Date with a string that isn't a date") from None
            return RVector(d.type, d.data)
        if value.type in ("integer", "double"):
            return RVector(value.type, value.data)
        if value.type == "logical" and all(e is None for e in value.data):
            return RVector("double", value.data)
        raise NotSupported("[<- of a Date with this kind of value")
    if has_class(x, "difftime"):
        if has_class(value, "difftime"):
            # (one in other units is converted to x's: 2 weeks into days is 14)
            to, frm = x.attrs.get("units"), value.attrs.get("units")
            secs = {"secs": 1, "mins": 60, "hours": 3600, "days": 86400, "weeks": 604800}
            if to is None or frm is None or len(to.data) != 1 or len(frm.data) != 1 or \
                    to.data[0] not in secs or frm.data[0] not in secs:
                raise NotSupported("[<- of a time difference with one in these units")
            if to.data[0] == frm.data[0]:
                return RVector(value.type, value.data)
            return RVector("double", [None if e is None else e * secs[frm.data[0]] / secs[to.data[0]] for e in value.data])
        # (any other value is taken as its numbers: a Date's days, a factor's codes, as R 4.5.3 does)
        if value.type in ("logical", "integer", "double"):
            return RVector(value.type, value.data)
        raise NotSupported("[<- of a time difference with this kind of value")
    if x.attrs and "class" in x.attrs and set(x.attrs["class"].data) & {"POSIXct", "POSIXlt", "data.frame",
                                                                        "numeric_version"}:
        raise NotSupported("[<- of this class")
    return value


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
        out = RVector(rtype, data)
        nm = _names(x)
        if nm is not None:
            out.attrs = {"names": RVector("character", list(nm.data) + [""] * grow)}
        return out


def subassign(sess, call, args, double=False):
    """`[<-`(x, i, value) (`double`: for `[[<-`, whose methods' warnings name it)."""
    if len(args) > 3:
        raise NotSupported("[<- with %d subscripts" % (len(args) - 2))
    # (x[] <- v: no subscript, all of x)
    i = args[1][1] if len(args) == 3 else MISSING
    raw = args[-1][1]
    if raw is NULL or (isinstance(raw, RVector) and not raw.data):
        return _assign_empty(args[0][1], i, raw, call)
    x = _target(args[0][1], call)
    value = _value(raw, call)
    if x.attrs and "class" in x.attrs:
        value = _class_value(sess, x, value, call, double)
    n = len(x.data)
    li = len(i.data) if isinstance(i, RVector) else n
    m = len(value.data)
    rtype = _higher(x.type, value.type)
    by_name = isinstance(i, RVector) and i.type == "character"
    nm = _names(x)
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
        out = RVector(rtype, data)
        names = None
        if nm is not None or added:
            names = list(nm.data) if nm is not None else [""] * n
            names.extend(itertools.repeat("", size - n))
            for p, s in added.items():
                names[p] = s
            names = RVector("character", names)
        out.attrs = _kept_attrs(x, names, size > n)
        return out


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
