"""x[i] <- v, x[[i]] <- v and x$name <- v for a list x, or for NULL where R makes a list of it (R 4.5.3,
rill-tests/list/): assign.py's part for lists, a first-use module.

- `x[[i]] <- value`: any value is the element; NULL removes it; of NULL it makes a list, whatever the value's length:
  x <- NULL; x[[2]] <- 1 is list(NULL, 1).  `x[[c(1, 2)]] <- value` is `x[[1]][[2]] <- value`; a data frame's is
  framecol.py's.
- `x[i] <- value`: a vector's elements one by one, a list's as they are; NULL removes the elements; positions past the
  end grow x with NULL.

Each builds a new list, its elements shared, its peak reserved first (design section 8.5)."""

import itertools
import math

from . import mem
from .assign import _assign, _assign_empty, _assign_positions, _kept_attrs, _names, _size_bound, subassign2
from .eval import NotSupported, RError
from .lists import names_of
from .values import NULL, Lang, RBuiltin, RClosure, RList, RVector, Sym

# (classes whose lists aren't replaced in here: the first line's have replacement methods of their own in R 4.5.3, by
# methods("$<-"), methods("[[<-") and methods("[<-"); the others' are lists Rill's own code builds and reads by name)
_OWN_REPLACEMENT = frozenset((
    "data.frame", "POSIXlt", "POSIXct", "numeric_version", "person", "bibentry", "citation", "raster", "ts", "hashtab",
    "lm", "mlm", "glm", "summary.lm", "summary.glm", "anova", "qr", "terms", "htest", "warnings"))


def replaceable(sess, x, generic):
    """Refused unless R's default runs for generic (`$<-`, `[[<-` or `[<-`) on list x and Rill knows its result: x's
    attributes all stay, names following the elements (R 4.5.3), but a list with a dim isn't fitted here."""
    if not x.attrs or set(x.attrs) == {"names"}:
        return
    if "dim" in x.attrs:
        raise NotSupported("%s of a list with a dim" % generic)
    cls = x.attrs.get("class")
    if cls is None:
        return
    from .dispatch import method_for
    if not _OWN_REPLACEMENT.isdisjoint(cls.data) or method_for(sess, generic, x) is not None:
        raise NotSupported("%s of a list of this class" % generic)
    for c in cls.data:
        # (a user's own method, `$<-.account` <- function(x, name, value) ...)
        if sess._binding("%s.%s" % (generic, c), sess.frame)[0] is not None:
            raise NotSupported("%s by a method of the list's class" % generic)


def name_position(names, s, na):
    """The first of names a replacement by name s takes, or None: "" matches nothing, nor does an NA name, but with na
    (x[[s]] <- v) an NA name and "NA" match each other (R 4.5.3)."""
    if s == "":
        return None
    if na and (s is None or s == "NA"):
        return next((k for k, nm in enumerate(names) if nm is None or nm == "NA"), None)
    return names.index(s) if s in names else None


def set_element(x, at, name, value):
    """List x with element `at` (0-based; None: a new last one, named name) replaced by value, or, value NULL, removed;
    at past the end pads with NULL.  x itself is unchanged (R's copy on modify)."""
    n, old = len(x.data), names_of(x)
    if value is NULL and (at is None or at >= n):
        # (nothing to remove: x as it was, no names given to it, R 4.5.3)
        return x
    size = n + 1 if at is None else max(n, at + 1)
    # (the elements, with the room a list growing takes, and names, reserved before anything is copied)
    with mem.reserve(size, "list", (size // 8 + 1 if size > n else 0, "list"),
                     *([(size, "character")] if old is not None or at is None else [])):
        data = list(x.data)
        data.extend(itertools.repeat(NULL, size - n))
        names = None
        if old is not None or at is None:
            names = list(old.data) if old is not None else [""] * n
            names.extend(itertools.repeat("", size - n))
        if at is None:
            at, names[n] = n, name
        if value is NULL:
            del data[at]
            if names is not None:
                del names[at]
        else:
            data[at] = value
        attrs = {} if names is None else {"names": RVector("character", names)}
        attrs.update((k, v) for k, v in (x.attrs or {}).items() if k != "names")
        return RList(data, attrs or None)


def _list_assign(sess, call, x, i, value):
    """x[i] <- value for a list x, or for NULL when value is a list: x takes value's elements, a vector's as vectors
    of one; NULL removes the elements selected (R 4.5.3)."""
    if x is NULL:
        if not value.data:
            return NULL
        x = RList([])
    replaceable(sess, x, "[<-")
    if value is NULL:
        return _without(x, i, call)
    if isinstance(value, (RClosure, RBuiltin)):
        from .listops import function_type
        raise RError("cannot coerce type '%s' to vector of type 'list'" % function_type(sess, value), call)
    if isinstance(i, RList) or isinstance(i, RVector) and i.type == "complex":
        raise RError("invalid subscript type '%s'" % i.type, call)
    if isinstance(value, RList) and not value.data and not x.data:
        # (nothing assigned into nothing: x stays list(), whatever the subscript, R 4.5.3)
        return x
    if not isinstance(value, (RVector, RList)):
        raise NotSupported("replacing with this kind of value")
    return _assign(sess, call, x, i, value) if value.data else _assign_empty(x, i, value, call)


def _without(x, i, call):
    """The list x[i] <- NULL leaves: x grown with NULLs to the highest position selected (or to a longer logical
    subscript's length), then without the positions selected (R 4.5.3: x <- list(1, 2); x[4] <- NULL is
    list(1, 2, NULL)); a name x doesn't have selects nothing."""
    n, nm = len(x.data), _names(x)
    li = len(i.data) if isinstance(i, RVector) else n
    bound = _size_bound(i, n)
    # (the result, the positions, those kept, and the names' index and the set of those removed)
    with mem.reserve(bound, "list", (max(li, n), "integer"), (bound, "integer"), (n + 4 * li, "integer"),
                     *([(bound, "character")] if nm is not None else [])):
        pos, added = _assign_positions(i, x, call)
        drop = {p for p in pos if p is not None and p not in added}
        size = max(n, max(drop, default=-1) + 1)
        if isinstance(i, RVector) and i.type == "logical":
            size = max(size, len(i.data))
        kept = [k for k in range(size) if k not in drop]
        data = [x.data[k] if k < n else NULL for k in kept]
        names = None if nm is None else RVector("character", [nm.data[k] if k < n else "" for k in kept])
        return RList(data, _kept_attrs(x, names, False))


def _one_position(kind, k, n, call):
    """The position from 1 that x[[k]] <- value writes in an x of n elements, k an integer read from a subscript of
    type kind, with R's errors.  A negative index must leave exactly one element, so only of two: x[[-1]] is the
    second; of one element or none, R's "less than one"; of more, or past the end, "more than one" (R 4.5.3)."""
    where = "OneIndex <real>" if kind == "double" else "integerOneIndex"
    if k == 0 or (k < 0 and n <= 1):
        raise RError("attempt to select less than one element in " + where, call)
    if k < 0 and (n > 2 or -k > 2):
        raise RError("attempt to select more than one element in " + where, call)
    return 3 + k if k < 0 else k


def _list_assign_deep(sess, call, x, i, value):
    """x[[c(i, j, ...)]] <- value for a list x: x[[i]][[j]]... <- value, every element on the way one x has (R 4.5.3; its
    error for one x doesn't have is refused), the lists on the way copied."""
    path, at = [], x
    for e in i.data[:-1]:
        if not isinstance(at, RList) or at.attrs and set(at.attrs) != {"names"}:
            raise NotSupported("[[<- with several subscripts through this kind of value")
        n = len(at.data)
        if i.type == "character":
            names = _names(at)
            p = None if names is None or e is None else name_position(names.data, e, False)
        elif e is None or e != e or abs(e) == math.inf:
            p = None
        else:
            p = _one_position(i.type, int(e), n, call) - 1
        if p is None or p >= n:
            raise NotSupported("[[<- with several subscripts, one of an element the list doesn't have")
        path.append((at, p))
        at = at.data[p]
    if not isinstance(at, (RVector, RList)) or at.attrs and set(at.attrs) != {"names"}:
        raise NotSupported("[[<- with several subscripts into this kind of value")
    out = subassign2(sess, call, [(None, at), (None, RVector(i.type, [i.data[-1]])), ("value", value)])
    for at, p in reversed(path):
        out = set_element(at, p, None, out)
    return out


def _list_assign2(sess, call, x, i, value, dollar=False):
    """x[[i]] <- value for a list x or NULL, of which it makes a list (R 4.5.3): value, of any length, is the element;
    NULL removes it.  dollar: x$i <- value, whose name an NA name never matches."""
    if x is not NULL and not dollar:
        from .frames import is_df
        if is_df(x):
            from .framecol import double_bracket_assign
            return double_bracket_assign(sess, x, i, value, call)
    if x is NULL:
        if value is NULL:
            # (whatever the subscript: x <- NULL; x[[0]] <- NULL is NULL)
            return NULL
        x = RList([])
    if len(getattr(i, "data", ())) > 1 and isinstance(i, RVector) and i.type in ("logical", "integer", "double", "character"):
        return _list_assign_deep(sess, call, x, i, value)
    replaceable(sess, x, "$<-" if dollar else "[[<-")
    if not (value is NULL or isinstance(value, (RVector, RList, RClosure, RBuiltin, Lang, Sym))):
        raise NotSupported("a list of this kind of value")
    if isinstance(i, RList) or (isinstance(i, RVector) and i.type == "complex" and len(i.data) == 1):
        raise RError("invalid subscript type '%s'" % i.type, call)
    if i is NULL or (isinstance(i, RVector) and not i.data):
        raise RError("attempt to select less than one element in OneIndex", call)
    if not isinstance(i, RVector) or len(i.data) != 1:
        raise NotSupported("[[<- with this subscript")
    n, e = len(x.data), i.data[0]
    if i.type == "character":
        names = _names(x)
        return set_element(x, None if names is None else name_position(names.data, e, not dollar), e, value)
    if i.type == "double" and (e is None or e != e or e == math.inf):
        if value is NULL:
            return x
        raise NotSupported("[[<- with an NA subscript")
    # (an NA and -Inf are the lowest integer, so R's errors for a negative subscript)
    k = -2 ** 31 if e is None or e == -math.inf else int(e)
    return set_element(x, _one_position(i.type, k, n, call) - 1, None, value)
