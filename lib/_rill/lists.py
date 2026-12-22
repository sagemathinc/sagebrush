"""A3's lists (design/rill.md §4): list(), is.list, the list forms of length, names, `[`, `[[` and `$`, `[[` on
atomic vectors, and unlist.  What each returns, prints and refuses is R 4.5.3's (rill-tests/list/); each result's
whole peak is reserved before it is built (§8.5).  A list shares its elements, never copies them: values are never
changed in place (assign.py builds a new list), so a slot is one reference.

Nested lists can be as deep as the evaluator nests calls (options(expressions)), so everything that walks one
(unlist, printing) keeps its own stack, never host recursion (§8.4).

Each builtin is called as f(session, call, args), args being (formal or name, value) after R's matching.
"""

import itertools
import math

from . import mem
from .eval import NotSupported, RError
from .values import MISSING, NULL, Lang, RBuiltin, RClosure, REnv, RList, RVector, Sym, has_class

RANK = {"logical": 0, "integer": 1, "double": 2, "complex": 3, "character": 4}


def names_of(v):
    return v.attrs.get("names") if isinstance(v, (RVector, RList)) and v.attrs else None


def plain(v):
    """Whether unlist() and sapply() take v by its elements and names alone: it has no other attribute, or is a Date
    or a time difference, whose class they drop (R 4.5.3: sapply(list(as.Date(0:3)), mean) is 1.5)."""
    return not v.attrs or set(v.attrs) <= {"names"} or (
        set(v.attrs) <= {"names", "class", "units"} and (has_class(v, "Date") or has_class(v, "difftime")))


def _only_names(v, what, simple_list=False):
    """Refused unless v has no attributes but names; with simple_list, R's simple.list class (R.version, version) is
    accepted too, as is warnings(): their $ and [[ extract a plain list element."""
    if v.attrs and set(v.attrs) != {"names"}:
        cls = v.attrs.get("class")
        if simple_list and set(v.attrs) == {"names", "class"} and cls is not None and list(cls.data) == ["simple.list"]:
            return
        if simple_list and cls is not None and list(cls.data) == ["warnings"]:
            return
        raise NotSupported("%s of a list with attributes other than names" % what)


# ---------------------------------------------------------------- list() and is.list

def list_(sess, call, args):
    """list(...): the values as given, each tagged by its argument's name; names only when one has a tag."""
    n = len(args)
    named = any(name is not None for name, _ in args)
    with mem.reserve(n, "list", *([(n, "character")] if named else [])):
        data = [v for _, v in args]
        for v in data:
            if not (v is NULL or isinstance(v, (RVector, RList, RClosure, RBuiltin, Lang, Sym))):
                raise NotSupported("a list of this kind of value")
        if not named:
            return RList(data)
        return RList(data, {"names": RVector("character", ["" if name is None else name for name, _ in args])})


def is_list(sess, call, args):
    return RVector("logical", [isinstance(args[0][1], RList)])


# ---------------------------------------------------------------- [ on a list

def index_list(x, i, call):
    """x[i] for a list: the elements at the positions `[`'s rules pick, each a NULL where the position is past
    the end or NA, named <NA> there when x has names or the index is by name (R 4.5.3)."""
    from .access import _positions
    _only_names(x, "`[`")
    if i is MISSING:
        return x
    n = len(x.data)
    names = names_of(x)
    bound = max(n, len(i.data)) if isinstance(i, RVector) else 0
    with mem.reserve(bound, "list", (bound, "integer"), *([(bound, "character")] if names is not None else [])):
        picks = _positions(i, x, call)
        data = [x.data[p] if p is not None and p < n else NULL for p in picks]
        if names is None:
            # (no names, so none in the result, even by name: list(1, 2)["z"] is [[1]] NULL, R 4.5.3)
            return RList(data)
        nm = [names.data[p] if p is not None and p < n else None for p in picks]
        return RList(data, {"names": RVector("character", nm)})


# ---------------------------------------------------------------- [[

def double_bracket(sess, call, args):
    """x[[i]] (and x[[i, exact = FALSE]]): one element, by a single position or name, of a list or an atomic
    vector; R 4.5.3's errors and NULLs (rill-tests/list/)."""
    exact = True
    rest = []
    for name, v in args:
        if name == "exact":
            if not (isinstance(v, RVector) and v.type == "logical" and len(v.data) == 1 and v.data[0] is not None):
                raise NotSupported("[[ with this exact =")
            exact = v.data[0]
        elif name is not None:
            raise NotSupported("[[ with a named argument other than exact")
        else:
            rest.append(v)
    if len(rest) != 2:
        raise NotSupported("[[ with %s" % ("no subscript" if len(rest) < 2 else "several dimensions"))
    x, i = rest
    if x is NULL:
        return NULL
    if isinstance(x, REnv):
        from .envs import env_double_bracket
        return env_double_bracket(sess, x, i, call)
    if isinstance(x, Lang):
        return _call_part(x, i, call)
    if not isinstance(x, (RVector, RList)):
        raise NotSupported("[[ on this kind of value")
    if isinstance(i, RList):
        raise RError("invalid subscript type 'list'", call)
    if not isinstance(i, RVector) or not i.data:
        raise NotSupported("[[ with this subscript")
    if len(i.data) > 1:
        # (several subscripts: R's recursive indexing on a list, an error on an atomic vector; refused until a case
        # needs them)
        raise NotSupported("[[ with several subscripts")
    is_list = isinstance(x, RList)
    from .frames import double_bracket_df, is_df
    if is_df(x):
        return double_bracket_df(x, i, call, exact)
    if is_list:
        _only_names(x, "[[", simple_list=True)
    elif x.attrs and set(x.attrs) != {"names"}:
        # (a vector's summary, class summaryDefault and table, has no [[ method of its own: its element comes out
        # plain, R 4.5.3)
        cls = x.attrs.get("class")
        if cls is not None and cls.data[-1] == "difftime" and "dim" not in x.attrs:
            from .dates import _unclassed
            x = _unclassed(x)
        elif not (set(x.attrs) == {"names", "class"} and cls is not None and list(cls.data) == ["summaryDefault", "table"]):
            raise NotSupported("[[ on a vector with attributes other than names")
    n = len(x.data)
    e = i.data[0]
    if i.type == "logical" and e is None:
        # (a bare NA: NULL from a list, an error from an atomic vector, R 4.5.3)
        if is_list:
            return NULL
        raise RError("subscript out of bounds", call)
    if i.type in ("integer", "double"):
        if e is None or (i.type == "double" and e != e):
            if is_list:
                return NULL
            raise RError("subscript out of bounds", call)
        if i.type == "double" and math.isinf(e):
            raise NotSupported("[[ with an infinite subscript")
        k = int(e)  # (toward zero: 1.9 is 1)
        if k < 0:
            raise NotSupported("[[ with a negative subscript")
        if k == 0:
            where = "integerOneIndex" if i.type == "integer" else "get1index <real>"
            raise RError("attempt to select less than one element in %s" % where, call)
        if k > n:
            raise RError("subscript out of bounds", call)
        return _element(x, k - 1)
    if i.type == "character":
        if e is None:
            raise NotSupported("[[ with an NA name")
        names = names_of(x)
        pos = _match_name(names.data if names is not None else [], e, exact)
        if pos is None:
            if is_list:
                return NULL
            raise RError("subscript out of bounds", call)
        return _element(x, pos)
    raise NotSupported("[[ with a %s subscript" % i.type)


def _call_part(x, i, call):
    """A call's part by position: its function first, then its arguments (R 4.5.3: f[[1]] of y ~ x is `~`); an NA
    or a name it doesn't have is NULL."""
    if not isinstance(i, RVector) or len(i.data) != 1 or i.attrs:
        raise NotSupported("[[ on a call with this subscript")
    e = i.data[0]
    if i.type == "logical" and e is None:
        return NULL
    if i.type == "logical":
        # (TRUE is the first part, FALSE position 0, as an integer, R 4.5.3)
        i, e = RVector("integer", [int(e)]), int(e)
    if i.type == "character" and all(name is None for name, _ in x.args):
        return NULL
    if i.type not in ("integer", "double") or e is None or e != e or abs(e) == float("inf"):
        raise NotSupported("[[ on a call with this subscript")
    k = int(e)
    if k < 0:
        if i.type == "integer":
            raise NotSupported("[[ on a call with a negative integer subscript")
        raise RError("invalid negative subscript in get1index <real>", call)
    if k == 0:
        raise RError("attempt to select less than one element in %s"
                     % ("integerOneIndex" if i.type == "integer" else "get1index <real>"), call)
    if k > 1 + len(x.args):
        raise RError("subscript out of bounds", call)
    part = x.fn if k == 1 else x.args[k - 2][1]
    if part is MISSING:
        raise NotSupported("[[ of a call's empty argument")
    return part


def _element(x, k):
    """x's element k: a list's value itself, or an atomic vector's element as a length-one vector (no names)."""
    if isinstance(x, RList):
        return x.data[k]
    return RVector(x.type, [x.data[k]])


def _match_name(names, s, exact):
    """The position of name s: the first exact match; with exact False, else the only name s begins.  An empty s
    matches nothing, not even an empty name (R 4.5.3: list(a = 1, 2)[[""]] and $"" are NULL)."""
    if s == "":
        return None
    for k, nm in enumerate(names):
        if nm == s:
            return k
    if exact:
        return None
    hits = [k for k, nm in enumerate(names) if nm is not None and nm.startswith(s)]
    return hits[0] if len(hits) == 1 else None


# ---------------------------------------------------------------- $

def dollar_list(x, call):
    """x$name for a list: the element of that name, else the one name it uniquely begins, else NULL (R's $ on a
    list matches partially, silently).  A model's list (classes with no $ method of their own: lm, summary.lm,
    qr) is read as a list."""
    cls = x.attrs.get("class") if x.attrs else None
    if not (cls is not None and set(x.attrs) <= {"names", "class"} and set(cls.data) <= {"lm", "summary.lm", "qr"}):
        _only_names(x, "$", simple_list=True)
    f = call.args[1][1]
    if isinstance(f, Sym):
        name = f.name
    elif isinstance(f, RVector) and f.type == "character" and len(f.data) == 1 and f.data[0] is not None:
        name = f.data[0]
    else:
        raise NotSupported("$ with this name")
    names = names_of(x)
    names = names.data if names is not None else []
    if None in names:
        # (an NA name reads as "NA" here, unlike in [[: setNames(list(1, 2), c("a", NA))$N is 2, R 4.5.3)
        names = ["NA" if nm is None else nm for nm in names]
    pos = _match_name(names, name, False)
    return NULL if pos is None else x.data[pos]


# ---------------------------------------------------------------- replacement (assign.py's helpers)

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


# ---------------------------------------------------------------- unlist

def unlist_(sess, call, args):
    """unlist(x, recursive = TRUE, use.names = TRUE): a list's atomic elements, at any depth, as one vector of
    their highest type, named as c() names its arguments' elements, nested tags joined by "." (R 4.5.3)."""
    # (each argument by the formal it matched: unlist(use.names = FALSE, x = l) is legal R)
    x = next((v for name, v in args if name == "x"), NULL)
    use_names = True
    for name, v in args:
        if name == "x":
            continue
        flag = v.data[0] if isinstance(v, RVector) and v.type == "logical" and len(v.data) == 1 else None
        if name == "use.names" and flag is not None:
            use_names = flag
        elif name == "recursive" and flag is True:
            pass
        else:
            raise NotSupported("unlist() with %s" % ("recursive = FALSE" if name == "recursive" else "this argument"))
    if not isinstance(x, RList):
        if x is NULL or isinstance(x, RVector):
            return x
        raise NotSupported("unlist() of this kind of value")
    leaves, total, top, any_name, chars = _leaves(x)
    if not leaves:
        return NULL
    # (an empty result has no names, even under tags: names(unlist(list(a = integer(0)))) is NULL, R 4.5.3)
    named = use_names and any_name and total > 0
    # (the result, a coerced copy of the largest leaf, and the names with their characters: the whole peak, first)
    widest = max(len(v.data) for _, v in leaves)
    from .base import NAME_CHAR_BYTES, coerce
    with mem.reserve(total, top, (widest, top), *([(total, "character")] if named else []),
                     extra_bytes=NAME_CHAR_BYTES * chars if named else 0):
        out = []
        for _, v in leaves:
            out.extend(coerce(v, top))
        if not named:
            return RVector(top, out)
        return RVector(top, out, {"names": RVector("character", _unlist_names(x))})


def _leaves(x):
    """x's atomic leaves in order, as (path of tags, vector), by an explicit stack; their total length, their
    highest type, whether any tag or name is present, and a bound on the names' characters."""
    leaves, total, top, any_name, chars = [], 0, "logical", False, 0
    stack = [(x, 0, 0)]  # (list, next element, the characters of the tags above it)
    while stack:
        lst, i, depth_chars = stack.pop()
        if i >= len(lst.data):
            continue
        stack.append((lst, i + 1, depth_chars))
        _only_names(lst, "unlist()")
        v = lst.data[i]
        names = names_of(lst)
        tag = names.data[i] if names is not None else ""
        # (an NA name is a tag, written "NA": _unlist_names)
        tag = "NA" if tag is None else tag
        tag_chars = depth_chars + (len(tag) + 1 if tag else 0)
        if tag:
            any_name = True
        if v is NULL:
            continue
        if isinstance(v, RList):
            stack.append((v, 0, tag_chars))
            continue
        if not isinstance(v, RVector):
            raise NotSupported("unlist() of this kind of value")
        if not plain(v):
            raise NotSupported("unlist() of a vector with attributes other than names")
        if names_of(v) is not None:
            any_name = True
        leaves.append((None, v))
        k = len(v.data)
        total += k
        if RANK[v.type] > RANK[top]:
            top = v.type
        inner = names_of(v)
        chars += k * (tag_chars + len(str(k)))
        if inner is not None:
            chars += sum(len(nm) for nm in inner.data if nm)
    return leaves, total, top, any_name, chars


_NA_TAG = object()  # (an element named NA: _unlist_names)


def _unlist_names(x):
    """The names unlist gives x's leaves (R 4.5.3, rill-tests/list/; fitted to the oracle).  An element with a tag
    names its leaves as c() names its arguments' elements (base._c_names); a leaf from an untagged vector keeps
    its own name, empty if it has none.  A nested list under tag T then names its leaves: T.name for a named one,
    and for an empty name, T alone when it is the only free leaf under T, else T and its position.  A leaf is free
    when no list tag lies between T and it, even when its own vector names it: list(d = list(e = 3, 4)) gives
    d.e and d, list(d = list(c(e = 3), 4)) gives d.e and d2.  By an explicit stack."""
    from .base import _c_names
    # each frame: [list, next element, items gathered (name, free), its tag in its parent]
    stack = [[x, 0, [], None]]
    while True:
        frame = stack[-1]
        lst, i, acc, tag = frame
        if i < len(lst.data):
            frame[1] = i + 1
            v = lst.data[i]
            names = names_of(lst)
            t = names.data[i] if names is not None else ""
            # (an NA name is a tag: written "NA" in the names it builds, NA itself where it alone names a leaf, R 4.5.3:
            # unlist(setNames(list("x"), NA)) is named NA, setNames(list(1:2), NA) gives NA1 and NA2)
            t = _NA_TAG if t is None else (t or None)
            if v is NULL:
                continue
            if isinstance(v, RList):
                stack.append([v, 0, [], t])
                continue
            if t is _NA_TAG:
                inner = names_of(v)
                alone = len(v.data) == 1 and (inner is None or inner.data[0] == "")
                acc.extend([(None, False)] if alone else [(nm, False) for nm in _c_names("NA", v)])
            elif t is not None:
                acc.extend((nm, False) for nm in _c_names(t, v))
            else:
                inner = names_of(v)
                if inner is not None:
                    acc.extend((nm, True) for nm in inner.data)
                else:
                    acc.extend(("", True) for _ in v.data)
            continue
        stack.pop()
        if not stack:
            return [nm for nm, _ in acc]
        if tag is None:
            stack[-1][2].extend(acc)
            continue
        free_leaves = sum(1 for _, free in acc if free)
        out = []
        written = "NA" if tag is _NA_TAG else tag
        for k, (nm, free) in enumerate(acc):
            if nm or nm is None:
                out.append(("%s.%s" % (written, "NA" if nm is None else nm), False))
            elif free and free_leaves == 1:
                out.append((None if tag is _NA_TAG else tag, False))
            else:
                out.append(("%s%d" % (written, k + 1), False))
        stack[-1][2].extend(out)
