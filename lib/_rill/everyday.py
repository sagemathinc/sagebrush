"""make.names(), file.path() and modifyList(), as R 4.5.3 gives them (rill-tests/everyday/, R as a black box; the
manual's pages of those names).  Loaded at the first call of one.

- make.names(names) is each string made a name by frames.make_name, unique = TRUE with .1, .2, ... after a repeated one,
  the names that were valid already served first; allow_ = FALSE writes each "_" as ".".  The result has no attributes.
- file.path(...) is its arguments' strings joined by fsep, recycled to the longest; empty when any argument is.
- modifyList(x, val) is x with val's named elements in place of its own of the same name or added after them: a NULL takes
  the element out (keep.null = TRUE stores it), and where both are lists the one is modified by the other in turn.
  Elements of val without a name do nothing; of two with one name the first one's value counts.
Refused: lists of more than MOST elements in all, lists with a name that is NA, with a class or attributes of their own,
and data frames changed by lists or with keep.null = TRUE.

Memory (design §8.5): each reserves its result before it builds it.
"""

from . import mem
from .eval import NotSupported, RError
from .frames import _repair_names, is_df, make_name, unique_bytes
from .onneed import flag, needed, on_need, value
from .strings import CHAR_BYTES, _as_chars, _trim_value
from .values import NULL, RList, RVector, Sym, chr_


# (modifyList() counts what its lists hold before it changes them; about 0.1 s for as many as this)
MOST = 1000000


def _strings(v, what):
    """v's elements as strings, NA as None."""
    if isinstance(v, Sym):
        return [v.name]
    if isinstance(v, RVector) and v.attrs and "class" in v.attrs and not (
            "factor" in v.attrs["class"].data or list(v.attrs["class"].data) in (["Date"], ["table"], ["noquote"])):
        raise NotSupported("%s of a value of class %s" % (what, ", ".join('"%s"' % c for c in v.attrs["class"].data)))
    return _as_chars(v, what)


def _count(v):
    return len(v.data) if isinstance(v, RVector) else 1


def _make_names(sess, call, args):
    given = dict(args)
    x = yield from needed(given, "names", "make.names", call)
    n = _count(x)
    with mem.reserve(n, "character", (n, "character"),
                     extra_bytes=mem.text_extra(x) if isinstance(x, RVector) and x.type != "character" else 0):
        given_names = _strings(x, "make.names()")
        old = ["NA." if s is None else s for s in given_names]
        allow = True
        if "allow_" in given:
            allow = _trim_value((yield from value(given["allow_"], "make.names")))
            if allow is None:
                raise RError("invalid 'allow_' value", call)
        unique = yield from flag(call, given, "unique", "make.names", False)
        longest = max(map(len, old), default=0) + 2
        chars = CHAR_BYTES * (sum(map(len, old)) + 2 * n)
        with mem.reserve(n, "character", extra_bytes=chars + (unique_bytes(n, longest) if unique else 0)):
            return chr_(_repair_names(old, allow, given_names) if unique else [make_name(s, allow) for s in old])


def file_path(sess, call, args):
    sep = dict(args).get("fsep")
    parts = [v for k, v in args if k != "fsep"]
    held = [(_count(v), "character") for v in parts]
    with mem.reserve(0, "character", *held, extra_bytes=sum(
            mem.text_extra(v) for v in parts if isinstance(v, RVector) and v.type != "character")):
        parts = [["NA" if s is None else s for s in _strings(v, "file.path()")] for v in parts]
        if not parts:
            return chr_([])
        if sep is None:
            sep = "/"
        elif not isinstance(sep, RVector) or sep.type != "character" or not sep.data or sep.data[0] is None:
            raise RError("invalid separator", call)
        else:
            sep = sep.data[0]
        if not all(parts):
            return chr_([])
        n = max(map(len, parts))
        chars = sum((n // len(p) + 1) * sum(map(len, p)) for p in parts) + n * len(sep) * (len(parts) - 1)
        with mem.reserve(n, "character", extra_bytes=CHAR_BYTES * chars):
            return chr_([sep.join(p[i % len(p)] for p in parts) for i in range(n)])


def _names(v):
    """The names of list v's elements ("" for none)."""
    names = v.attrs.get("names") if v.attrs else None
    if names is None:
        return [""] * len(v.data)
    if None in names.data:
        raise NotSupported("modifyList() of a list with a name that is NA")
    return list(names.data)


def _checked(x):
    if x.attrs and x.attrs.keys() != {"names"} and not is_df(x):
        raise NotSupported("modifyList() of a list with a class or attributes of its own")
    return x


def _modified(sess, call, x, val, keep, depth=0):
    if depth > 100:
        raise NotSupported("modifyList() of lists nested deeper than 100")
    names, data = _names(x), list(x.data)
    new = _names(val)
    if len(set(new) - {""}) < len(new) - new.count("") and any(isinstance(v, RList) for v in val.data):
        raise NotSupported("modifyList() by a list with a name twice")
    first = {}
    for s, v in zip(new, val.data):
        first.setdefault(s, v)
    if is_df(x):
        from .framecol import dollar_column
        for s in new:
            if s:
                v = first[s]
                if keep or isinstance(v, RList):
                    raise NotSupported("modifyList() of a data frame this way")
                try:
                    x = dollar_column(x, s, v)
                except RError:
                    raise NotSupported("modifyList() of a data frame with a column of another length") from None
        return x
    named = bool(x.attrs)
    # (each name's places, the first one last; those of removed elements are marked, and left out once at the end)
    at, gone = {}, set()
    for k in range(len(names) - 1, -1, -1):
        at.setdefault(names[k], []).append(k)
    for s in new:
        if not s:
            continue
        v, places = first[s], at.get(s)
        k = places[-1] if places else None
        if v is NULL and not keep:
            if places:
                gone.add(places.pop())
            continue
        if k is None:
            at[s] = [len(data)]
            data.append(v)
            names.append(s)
            named = True
        elif isinstance(v, RList) and isinstance(data[k], RList):
            data[k] = _modified(sess, call, _checked(data[k]), _checked(v), keep, depth + 1)
        else:
            data[k] = v
    if gone:
        names = [s for k, s in enumerate(names) if k not in gone]
        data = [v for k, v in enumerate(data) if k not in gone]
    return RList(data, {"names": chr_(names)} if named else None)


def _elements(v, most):
    """How many elements list v and the lists in it hold, a shared one counted each time; refused above most."""
    n, todo = 0, [v]
    while todo:
        v = todo.pop()
        n += len(v.data)
        if n > most:
            raise NotSupported("modifyList() of lists with more than %d elements in all" % most)
        todo.extend(e for e in v.data if isinstance(e, RList))
    return n


def _modify_list(sess, call, args):
    given, lists = dict(args), []
    for name in ("x", "val"):
        v = yield from needed(given, name, "modifyList", call)
        if not isinstance(v, RList):
            raise RError("is.list(%s) is not TRUE" % name, call)
        lists.append(_checked(v))
    n = sum(_elements(v, MOST) for v in lists)
    with mem.reserve(2 * n, "list", (2 * n, "character")):
        keep = yield from flag(call, given, "keep.null", "modifyList", False)
        return _modified(sess, call, *lists, keep)


ENTRIES = {"make.names": on_need("make.names", _make_names), "file.path": file_path,
           "modifyList": on_need("modifyList", _modify_list)}
