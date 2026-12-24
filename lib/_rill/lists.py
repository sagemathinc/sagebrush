"""A3's lists (design/rill.md §4): list(), is.list, the list forms of length, names, `[`, `[[` and `$`, `[[` on
atomic vectors, and unlist.  What each returns, prints and refuses is R 4.5.3's (rill-tests/list/); each result's
whole peak is reserved before it is built (§8.5).  A list shares its elements, never copies them: values are never
changed in place (assign.py builds a new list), so a slot is one reference.

Nested lists can be as deep as the evaluator nests calls (options(expressions)), so everything that walks one
(unlist, printing) keeps its own stack, never host recursion (§8.4).

Each builtin is called as f(session, call, args), args being (formal or name, value) after R's matching.
"""

from . import mem
from .eval import NotSupported, RError, plain_error
from .values import MISSING, NULL, UNKNOWN_FIELD, Lang, RBuiltin, RClosure, REnv, RExpr, RList, RVector, Sym, has_class, unmatched, user_marked

RANK = {"logical": 0, "integer": 1, "double": 2, "complex": 3, "character": 4}


def names_of(v):
    return v.attrs.get("names") if isinstance(v, (RVector, RList)) and v.attrs else None


# (classes whose lists R reads with a plain list's $ and [[ (no methods of their own), and prints as a plain list
# followed by attr(,"class"): simple.list (R.version, version) and histogram (hist()'s value), R 4.5.3)
PLAIN_CLASSES = (["simple.list"], ["histogram"], ["summary.table"])


def plain(v):
    """Whether unlist() and sapply() take v by its elements and names alone: it has no other attribute, or is a Date
    or a time difference, whose class they drop (R 4.5.3: sapply(list(as.Date(0:3)), mean) is 1.5)."""
    return not v.attrs or set(v.attrs) <= {"names"} or (
        set(v.attrs) <= {"names", "class", "units"} and (has_class(v, "Date") or has_class(v, "difftime")))


def _only_names(v, what, simple_list=False):
    """Refused unless v has no attributes but names; with simple_list, R's classes in PLAIN_CLASSES are accepted
    too: their $ and [[ are a plain list's, an element with no class of its own; so are warnings()'s value and a
    condition, whose $ and [[ extract a plain list element."""
    if v.attrs and set(v.attrs) != {"names"}:
        cls = v.attrs.get("class")
        if simple_list and cls is not None and "condition" in cls.data:
            return
        if simple_list and set(v.attrs) == {"names", "class"} and cls is not None and list(cls.data) in PLAIN_CLASSES:
            return
        if simple_list and cls is not None and list(cls.data) in (["warnings"], ["restart"]):
            return
        if simple_list:
            # (a list with attributes or a class of the user's own, plan80 family 4: its $ and [[ are a plain list's
            # too, R 4.5.3; a method of the user's for its class is refused before this, eval._user_attrs_checked)
            if user_marked(v):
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
            if not (v is NULL or isinstance(v, (RVector, RList, RClosure, RBuiltin, Lang, Sym, RExpr))):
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
    if i is not MISSING and x.attrs and x.attrs.keys() == {"names", "class"} and \
            x.attrs["class"].data == ["summary.table"]:
        # (a part of a summary's list is a plain list, R 4.5.3)
        x = RList(x.data, {"names": x.attrs["names"]})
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
    if all(name == "exact" for name, _ in args[1:]) and not (args and (args[0][0] == "exact" or not isinstance(
            args[0][1], Lang) and "class" in (getattr(args[0][1], "attrs", None) or ()))):
        # (`[[` called by its name with no subscript, not even an empty one, R 4.5.3)
        raise RError("no index specified", call)
    if isinstance(args[0][1], (RClosure, RBuiltin)):
        if len(args) > 1 and sum(name != "exact" for name, _ in args) != 2:
            raise NotSupported("[[ of a function with these arguments")
        from .callfns import not_subsettable
        raise not_subsettable(sess, args[0][1], call)
    exact = True
    rest = []
    if sum(name == "exact" for name, _ in args) > 1 and has_class(args[0][1], "factor"):
        # (the second is a subscript: af-element-exact-twice)
        raise plain_error("incorrect number of subscripts")
    for name, v in args:
        if name == "exact":
            if not (isinstance(v, RVector) and v.type == "logical" and len(v.data) == 1 and v.data[0] is not None):
                raise NotSupported("[[ with this exact =")
            exact = v.data[0]
        elif name is not None:
            raise NotSupported("[[ with a named argument other than exact")
        else:
            rest.append(v)
    if len(rest) == 3 and exact:
        from .frames import double_bracket_df, is_df
        if is_df(rest[0]):
            from .dfops import frame_element
            return frame_element(rest[0], rest[1], double_bracket_df(rest[0], rest[2], call))
    if len(rest) == 2 and rest[0] is not NULL and has_class(rest[0], "factor"):
        from .factors import one_element
        return one_element(sess, rest[0], rest[1], call, exact)
    if len(rest) > 2 and exact and isinstance(rest[0], RVector) and rest[0].attrs and "dim" in rest[0].attrs:
        from .tablefns import one_cell
        return one_cell(rest[0], rest[1:], call)
    if rest[1:] == [MISSING] and "class" not in (getattr(rest[0], "attrs", None) or ()) and not isinstance(rest[0], REnv):
        raise RError("missing subscript", call)
    if len(rest) != 2 or rest[1] is MISSING:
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
    x = unmatched(x)
    is_list = isinstance(x, RList)
    from .frames import double_bracket_df, is_df
    if is_df(x):
        if not isinstance(i, RVector) or not i.data:
            raise NotSupported("[[ with this subscript")
        if len(i.data) > 1:
            raise NotSupported("[[ with several subscripts")
        return double_bracket_df(x, i, call, exact)
    if is_list:
        plain = not x.attrs or set(x.attrs) == {"names"}
    else:
        plain = not x.attrs or set(x.attrs) <= {"names", "dim", "dimnames"} and len(x.attrs) == ("names" in x.attrs)
    if plain and type(i) is RVector and len(i.data) == 1 and i.data[0] is not None:
        e = i.data[0]
        if i.type in ("integer", "double"):
            if 1 <= e <= len(x.data):
                return _element(x, int(e) - 1)
        elif i.type == "character" and x.attrs:
            pos = _match_name(x.attrs["names"].data, e, exact)
            if pos is not None:
                return _element(x, pos)
    from .rare import element
    return element(x, i, call, exact)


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
        if i.type == "integer" and (len(x.args) != 1 or k < -2):
            raise RError("attempt to select %s than one element in integerOneIndex" % ("more" if x.args else "less"), call)
        if len(x.args) != 1 or k < -2:
            raise RError("invalid negative subscript in get1index <real>", call)
        # (of two parts, the one that isn't dropped)
        k += 3
    if k == 0:
        raise RError("attempt to select less than one element in %s"
                     % ("integerOneIndex" if i.type == "integer" else "get1index <real>"), call)
    if k > 1 + len(x.args):
        raise RError("subscript out of bounds", call)
    part = x.fn if k == 1 else x.args[k - 2][1]
    return part


def _known(v):
    """v, unless it is a field of an error of R's own whose value Rill doesn't know: that is refused."""
    if v is UNKNOWN_FIELD:
        raise NotSupported("this field of an error of R's own")
    return v


def _element(x, k):
    """x's element k: a list's value itself, or an atomic vector's element as a length-one vector (no names)."""
    if isinstance(x, RList):
        return _known(x.data[k])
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
    if x.attrs and "dim" in x.attrs:
        from .group import without_dim
        x = without_dim(x)
    cls = x.attrs.get("class") if x.attrs else None
    if not (cls is not None and set(x.attrs) <= {"names", "class"} and
            set(getattr(cls.data, "known", cls.data)) <= {"lm", "summary.lm", "qr", "eigen", "summary.table"}):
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
        # (an NA name reads as "NA" here, unlike in [[, R 4.5.3)
        names = ["NA" if nm is None else nm for nm in names]
    pos = _match_name(names, name, False)
    return NULL if pos is None else _known(x.data[pos])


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
    if any(type(v) is RVector and v.attrs and "class" in v.attrs and "table" in v.attrs["class"].data for v in x.data):
        # (a table's counts, under its names when it has one dimension)
        from .tablefns import is_table, vector_of
        x = RList([vector_of(v) if is_table(v) else v for v in x.data], x.attrs)
    n = 0
    if any(isinstance(v, RList) for v in x.data):
        # (counted before they are walked: x <- list(1); for (i in 1:34) x <- list(1, x, x) holds 2^35 leaves)
        from .listops import leaves_of
        n = leaves_of(x)
    with mem.reserve(n, "double"):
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
    factors = others = 0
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
            others += lst is x
            continue
        if isinstance(v, RList):
            stack.append((v, 0, tag_chars))
            continue
        if not isinstance(v, RVector):
            raise NotSupported("unlist() of this kind of value")
        v = unmatched(v)
        if v.attrs and "class" in v.attrs and "factor" in v.attrs["class"].data and \
                set(v.attrs) <= {"names", "levels", "class"}:
            # (its codes, beside anything but factors: vec/test_85 factor-beside-a-vector)
            factors += 1
            v = RVector(v.type, v.data, {"names": v.attrs["names"]} if "names" in v.attrs else None)
        else:
            others += 1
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
    if factors and not others:
        raise NotSupported("unlist() of nothing but factors")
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
