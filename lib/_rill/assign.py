"""Rill's replacement builtins for atomic vectors (design/rill.md §8.3): `[<-`, `[[<-` and `names<-`, the
functions eval.py's replacement path (`f(x, ...) <- value`) calls, as R 4.5.3 gives them (rill-tests/vec/).

Each builds a new vector: the old one is never changed, so another variable holding it keeps its values (R's
copy on modify), and a refusal leaves the variable as it was.  What R does, observed:

- `x[i] <- value`: positive, negative, logical and character subscripts, an empty one for all of x; positions
  past the end grow x with NA (and "" names when x has names); a name not in x's names adds an element under
  that name; the value is recycled, with R's warning when the positions aren't a multiple of its length; the
  result's type is the higher of x's and the value's.
- `x[[i]] <- value`: one position or name, one value; of NULL (`x$name <- value` too) it makes a list, whatever
  the value's length: x <- NULL; x[[2]] <- 1 is list(NULL, 1).  `x[i] <- value` of NULL makes a vector of an atomic
  value, a list of a list.
- `x[[c(1, 2)]] <- value` of a list is `x[[1]][[2]] <- value`; `[[<-` of a data frame is frames.py's.
- a list takes any value by `[[<-` and `$<-`, a vector's elements one by one by `[<-`; NULL removes the elements;
  positions past the end grow it with NULL.
- `names(x) <- value`: as character, padded with NA; NULL removes them.
- x's other attributes stay (a matrix's dim and dimnames, a factor's levels, a class): all of them when x keeps its
  length, all but dim and dimnames when it grows.  A Date, a factor and a time difference take the value as their
  own `[<-` methods do (_class_value): a value not among a factor's levels is NA, with R's warning; a value one of
  them would convert in a way not yet fitted is refused, never stored as plain numbers or codes.

Memory (design section 8.5): each reserves its whole peak first, in one reservation: the result (sized by an
upper bound read from the subscript, before anything is built), its names, the positions, the value coerced, and
for names a subscript's name index.
"""

import itertools
import math

from . import mem
from .access import _positions, names_or_1d
from .eval import NotSupported, RError
from .lists import name_position, replaceable, set_element
from .values import MISSING, NULL, Lang, RBuiltin, RClosure, REnv, RList, RVector, Sym, has_class, sym

ORDER = ("logical", "integer", "double", "complex", "character", "list")
# (a vector of one element, as a list holds a vector's elements: the vector, its data and the number)
ELEMENT_BYTES = 256


def _higher(a, b):
    return a if ORDER.index(a) >= ORDER.index(b) else b


def _coerce(v, to):
    """v's elements as type `to` (base.coerce's rules); a list's are the values themselves."""
    if to == "list":
        return [RVector(v.type, [e]) for e in v.data]
    from .base import coerce
    return coerce(v, to)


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
    dim = x.attrs.get("dim") if x.attrs else None
    idim = i.attrs.get("dim") if isinstance(i, RVector) and i.attrs else None
    if dim is not None and idim is not None and len(idim.data) == 2 and idim.data[1] == len(dim.data) and \
            i.type in ("integer", "double", "character"):
        # (a matrix with a column per dimension of x: its rows are coordinates, R 4.5.3, not fitted here)
        raise NotSupported("[<- with a matrix of coordinates")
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
            if s is None and not isinstance(x, RList):
                raise NotSupported("an NA name in a replacement")
            # (an NA name never matches either: list(a = 1)[NA_character_] <- 2 adds an element named NA, R 4.5.3)
            if not s or s not in where:
                p = n + len(added)
                added[p] = s
                if s:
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


def _assign_empty(x, i, v, call):
    """x[i] <- a zero-length value (R 4.5.3): NULL, or a zero-length x and a value of its type, stay as they are;
    else nothing may be selected (an NA position counts), and x takes the higher type."""
    if x is NULL:
        return NULL
    if not isinstance(x, (RVector, RList)):
        raise NotSupported("replacing in this kind of value")
    vt = v.type if isinstance(v, RVector) else None
    if vt is not None and has_class(x, "factor"):
        # (a factor's method matches the value to its level codes first: f[rep(FALSE, 3)] <- character(0) stays an
        # integer factor, grown with NA, R 4.5.3)
        vt = "integer"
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
        if not grow and x.attrs and "class" in x.attrs:
            # (a classed x, nothing replaced: as it was, its class's method converting the value first, R 4.5.3:
            # f[0] <- character(0) leaves the factor)
            return x
        if rtype == x.type and not grow:
            return x
        data = list(x.data) if rtype == x.type else _coerce(x, rtype)
        data.extend(itertools.repeat(NULL if rtype == "list" else None, grow))
        out = RList(data) if rtype == "list" else RVector(rtype, data)
        # (a one-way array's dimnames become its names when it grows, as in _assign)
        nm = names_or_1d(x) if grow else _names(x)
        out.attrs = _kept_attrs(x, None if nm is None else RVector("character", list(nm.data) + [""] * grow), grow > 0)
        return out


def _method_context(x, double):
    """The call and frames R names an error or recycling warning by from inside x's `[<-` method (R 4.5.3:
    "Error in x[...] <- m", "Calls: [<- -> [<-.factor"), or None where R's default runs."""
    if has_class(x, "factor"):
        g = "[[" if double else "["
        inner = Lang(sym("<-"), [(None, Lang(sym(g), [(None, sym("x")), (None, sym("..."))])), (None, sym("m"))])
        return inner, [g + "<-", g + "<-.factor"]
    if double:
        return None
    if has_class(x, "Date"):
        return Lang(sym("NextMethod"), [(None, sym(".Generic"))]), ["[<-", "[<-.Date", ".Date", "NextMethod"]
    if has_class(x, "difftime"):
        return Lang(sym("NextMethod"), [(None, RVector("character", ["[<-"]))]), ["[<-", "[<-.difftime", "NextMethod"]
    return None


def subassign(sess, call, args, double=False):
    """`[<-`(x, i, value) (`double`: for `[[<-`, whose methods' warnings name it)."""
    if len(args) > 3:
        raise NotSupported("[<- with %d subscripts" % (len(args) - 2))
    # (x[] <- v: no subscript, all of x)
    i = args[1][1] if len(args) == 3 else MISSING
    raw = args[-1][1]
    by_name = isinstance(call, Lang) and isinstance(call.fn, Sym) and call.fn.name in ("[<-", "[[<-")
    if not double and has_class(args[0][1], "Date") and \
            (raw is NULL or (isinstance(raw, (RVector, RList)) and not raw.data)):
        names = [name for name, _ in args]
        if "x" in names[1:] or names.count("value") > 1:
            # (R's method matches a subscript named x or value to its own formal: d[x = as.Date(9)] <- list() is
            # as.Date(9), d[value = 2] <- list() an error; refused, never x as it was)
            raise NotSupported("[<- of a Date with an argument named x or value")
        if by_name and "value" not in names:
            # (`[<-`(d, 2, numeric(0)): the value unnamed is missing in R's method, R 4.5.3; named anywhere, as in
            # `[<-`(d, value = numeric(0), numeric(0)), it is the method's value)
            err = RError('argument "value" is missing, with no default', Lang(sym("[<-.Date"), list(call.args)))
            err.frames = ["[<-", "[<-.Date"]
            raise err
        # (`[<-.Date` with a zero-length value leaves x as it is, R: x[1] <- numeric(0), x[1] <- list())
        return args[0][1]
    if not double and (isinstance(args[0][1], RList) or (args[0][1] is NULL and isinstance(raw, RList))):
        return _list_assign(sess, call, args[0][1], i, raw)
    if raw is NULL or (isinstance(raw, RVector) and not raw.data):
        x = args[0][1]
        return _in_method(x, double, call, lambda c: _assign_empty(x, i, raw, c))
    x = _target(args[0][1], call)
    value = _value(raw, call)
    if x.attrs and "class" in x.attrs:
        # (a classed x's method, classassign.py: loaded the first time one is replaced in, not at Rill's start)
        from .classassign import class_value
        value = class_value(sess, x, value, call, double)
        return _in_method(x, double, call, lambda c: _assign(sess, c, x, i, value, double))
    return _assign(sess, call, x, i, value, double)


def _in_method(x, double, call, f):
    """f(c), c the call x's `[<-` method names its errors and warnings by (_method_context), its errors given the
    method's frames; f(call) where R's default runs."""
    context = _method_context(x, double) if isinstance(x, RVector) and x.attrs and "class" in x.attrs else None
    if context is None:
        return f(call)
    inner, frames = context
    try:
        return f(inner)
    except RError as err:
        if getattr(err, "frames", None) is None:
            err.frames = frames
        raise


def _assign(sess, call, x, i, value, double=False):
    """x[i] <- value (x[[i]] <- value when double), value already as x's method takes it; call is the one its
    errors and warnings name."""
    n = len(x.data)
    li = len(i.data) if isinstance(i, RVector) else n
    m = len(value.data)
    rtype = _higher(x.type, value.type)
    by_name = isinstance(i, RVector) and i.type == "character"
    # (x's names, or a one-way array's dimnames, which become its names when it grows, R 4.5.3)
    own, nm = _names(x), names_or_1d(x)
    bound = _size_bound(i, n)
    # (the whole peak: the result, the positions, the value coerced, a name subscript's index, the names; a vector's
    # elements in a list are each a vector of one)
    extra = [(max(li, n), "integer"), (m, rtype)]
    boxes = m * ELEMENT_BYTES if rtype == "list" and value.type != "list" else 0
    if by_name:
        extra.append((n + li, "integer"))
    if nm is not None or by_name:
        extra.append((bound, "character"))
    with mem.reserve(bound, rtype, *extra, extra_bytes=boxes):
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
        data.extend(itertools.repeat(NULL if rtype == "list" else None, size - n))
        vals = value.data if value.type == rtype else _coerce(value, rtype)
        for k, p in enumerate(pos):
            data[p] = vals[k % m]
        out = RList(data) if rtype == "list" else RVector(rtype, data)
        names = None
        # (a one-way array replaced in by name with `[<-` is a vector named by its dimnames, as when it grows, R 4.5.3:
        # d["v"] <- 9L of a Date made from a table is no longer an array; d[["v"]] <- 9L still is)
        drop = size > n or (by_name and not double and own is None and nm is not None)
        if own is not None or added or (nm is not None and drop):
            names = list(nm.data) if nm is not None else [""] * n
            names.extend(itertools.repeat("", size - n))
            for p, s in added.items():
                names[p] = s
            names = RVector("character", names)
        out.attrs = _kept_attrs(x, names, drop)
        return out


def _raise(err):
    raise err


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
        raise RError("cannot coerce type '%s' to vector of type 'list'"
                     % ("closure" if isinstance(value, RClosure) else "builtin"), call)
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


def subassign2(sess, call, args):
    """`[[<-`(x, i, value): one element."""
    if len(args) != 3:
        raise NotSupported("[[<- with these arguments")
    if isinstance(args[0][1], REnv):
        from .envs import env_subassign2
        return env_subassign2(sess, args[0][1], args[1][1], args[2][1], call)
    i, value = args[1][1], args[2][1]
    if isinstance(args[0][1], RList) and i is not MISSING:
        from .frames import double_bracket_assign, is_df
        if is_df(args[0][1]):
            return double_bracket_assign(sess, args[0][1], i, value, call)
    if i is MISSING:
        raise NotSupported("[[<- with no subscript")
    if args[0][1] is NULL or isinstance(args[0][1], RList):
        return _list_assign2(sess, call, args[0][1], i, value)
    x = _target(args[0][1], call)
    if value is NULL or (isinstance(value, RVector) and not value.data):
        # (a factor's under its method's call and frames, R 4.5.3: "Error in x[[...]] <- m")
        return _in_method(x, True, call, lambda c: _raise(RError("replacement has length zero", c)))
    if not isinstance(value, RVector):
        raise NotSupported("[[<- with this kind of value")
    if isinstance(i, RVector) and len(i.data) > 1:
        # (R's error, "attempt to select more than one element in vectorIndex", names a call of its own)
        raise NotSupported("[[<- of a vector with several subscripts")
    if len(value.data) > 1:
        if has_class(x, "factor"):
            # (`[[<-.factor` matches the value to the levels first, with its warning, then R's default refuses it
            # under x[[...]] <- m, R 4.5.3)
            from .classassign import class_value
            class_value(sess, x, value, call, True)
            return _in_method(x, True, call, lambda c: _raise(RError("more elements supplied than there are to replace", c)))
        raise RError("more elements supplied than there are to replace", call)
    if not isinstance(i, RVector) or len(i.data) != 1:
        raise NotSupported("[[<- with this subscript")
    if i.type in ("integer", "double"):
        e = i.data[0]
        if e is None or (isinstance(e, float) and (e != e or math.isinf(e))):
            raise NotSupported("[[<- with an NA subscript")
        if e < 1:
            i = RVector("integer", [_one_position(i.type, int(e), len(x.data), call)])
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
    """`names<-`(x, value): of an atomic vector or a list (a data frame too), by the same rules, R 4.5.3 (x <-
    list(1, 2); names(x) <- c("", "x") prints [[1]] and $x)."""
    x, value = args[0][1], args[1][1]
    if not isinstance(x, (RVector, RList)):
        raise NotSupported("names<- of this kind of value")
    rebuild = (lambda a: RList(x.data, a)) if isinstance(x, RList) else (lambda a: RVector(x.type, x.data, a))
    n = len(x.data)
    attrs = dict(x.attrs) if x.attrs else {}
    # (an array of one extent keeps its names as its dimnames, R 4.5.3: names(x) <- c("u", "v") replaces the
    # dimnames with list(c("u", "v")), and names(x) <- NULL removes them)
    one_extent = "dim" in attrs and len(attrs["dim"].data) == 1
    # (a data frame keeps a name, NA excepted, for every column: R 4.5.3 lets names<- give it an NA name or none, but
    # Rill's data frame code reads a column's name as a string, so those are refused rather than half-made)
    from .frames import is_df
    frame = is_df(x)
    if value is NULL:
        if frame:
            raise NotSupported("names<- removing a data frame's names")
        attrs.pop("names", None)
        if one_extent and n:
            # (an array of no elements keeps its list(NULL) dimnames, R 4.5.3)
            attrs.pop("dimnames", None)
        return rebuild(attrs or None)
    if not isinstance(value, RVector):
        raise NotSupported("names<- with this kind of value")
    if len(value.data) > n:
        raise RError("'names' attribute [%d] must be the same length as the vector [%d]" % (len(value.data), n), call)
    # (the names, built in place from the value coerced)
    with mem.reserve(n, "character", extra_bytes=mem.text_extra(value)):
        names = list(value.data) if value.type == "character" else _coerce(_as_text(value), "character")
        names.extend(itertools.repeat(None, n - len(value.data)))
        if frame and None in names:
            raise NotSupported("names<- giving a data frame an NA column name")
        if one_extent:
            attrs.pop("names", None)
            # (an array of no elements keeps list(NULL) as its dimnames, R 4.5.3: names(a) is still NULL)
            attrs["dimnames"] = RList([RVector("character", names) if n else NULL])
        else:
            if frame and "groups" in attrs:
                # (a grouped data frame's grouping variables are renamed with their columns: see renamed_groups)
                from .dplyr.groups import renamed_groups
                old = list(attrs["names"].data) if "names" in attrs else []
                g = renamed_groups(x, old, names)
                if g is not None:
                    attrs["groups"] = g
            attrs["names"] = RVector("character", names)
        return rebuild(attrs)
