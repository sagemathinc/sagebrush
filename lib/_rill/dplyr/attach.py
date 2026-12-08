"""library(dplyr)'s exports: the verbs, desc(), the pipe %>%, tibble() and as_tibble(), and print.tbl_df.

What dplyr 1.2.1 does, observed as a black box on R 4.5.3 (rill-tests/dplyr/):
- filter(.data, ...) keeps the rows where every condition is TRUE (NA drops the row); a data frame keeps its class
  and its row names when they are names (mtcars's), and gets new automatic ones otherwise.
- select(.data, ...) takes the columns tidyselect's language names (tidyselect.py), renaming with new = old.
- mutate(.data, ...) adds or replaces columns in order, each argument seeing the columns the earlier ones made; a
  value of length one is recycled; NULL removes the column.  An unnamed argument's column is named by its source.
- arrange(.data, ...) sorts the rows by its keys in order, stably, NA last whether ascending or desc(); strings in
  the C locale (byte order: "A" < "B" < "a").
- x %>% f(y) is f(x, y), x %>% f is f(x), and a `.` argument of the call takes x's place instead.
"""

import math

from ..eval import LazyArg, NotSupported, RError, RlangError
from ..factors import is_factor
from ..fmt import deparse
from ..frames import is_df, nrow_of
from ..values import NULL, Lang, RList, RVector, Sym, lgl
from ..tibble import index_tbl_df, print_tbl_df
from .frame import TBL_CLASS, columns, like, take, tibble_of
from .mask import Mask, evaluate
from .tidyselect import SelectError, select_columns


def _unevaluated(f):
    f.unevaluated = True
    return f


def _data_and_dots(sess, call, args, verb):
    """The first argument evaluated (.data), the others as [(name, expression)]."""
    if not args:
        raise RError('argument ".data" is missing, with no default', call)
    _, first = args[0]
    data = sess.evaluate(first.expr) if isinstance(first, LazyArg) else first
    if not is_df(data):
        raise NotSupported("%s() of something other than a data frame" % verb)
    dots = [(n, a.expr if isinstance(a, LazyArg) else a) for n, a in args[1:]]
    return data, dots


def _length(v):
    return len(v.data) if isinstance(v, (RVector, RList)) else 0


def _recycled(v, n):
    if _length(v) == n:
        return v
    if _length(v) == 1:
        attrs = {k: a for k, a in (v.attrs or {}).items() if k != "names"} or None
        if isinstance(v, RList):
            return RList(v.data * n, attrs)
        return RVector(v.type, v.data * n, attrs)
    raise NotSupported("a value whose length is neither the number of rows nor one")


# ---------------------------------------------------------------- filter()

@_unevaluated
def filter_(sess, call, args):
    data, dots = _data_and_dots(sess, call, args, "filter")
    n = nrow_of(data)
    keep = [True] * n
    mask = Mask(columns(data))
    for name, e in dots:
        if name is not None:
            raise NotSupported("a named argument to filter()")
        v = evaluate(sess, mask, e, "filter", call)
        if not (isinstance(v, RVector) and v.type == "logical" and not (v.attrs and "dim" in v.attrs)):
            raise NotSupported("a filter() condition that isn't a logical vector")
        v = _recycled(v, n)
        keep = [k and c is True for k, c in zip(keep, v.data)]
    rows = [i for i in range(n) if keep[i]]
    return like(data, [(k, take(c, rows)) for k, c in columns(data)], len(rows), rows)


# ---------------------------------------------------------------- select()

@_unevaluated
def select_(sess, call, args):
    data, dots = _data_and_dots(sess, call, args, "select")
    cols = columns(data)
    names = [k for k, _ in cols]
    try:
        chosen = select_columns(sess, dots, names)
    except SelectError as err:
        raise RlangError(err.message, call, "select")
    return like(data, [(new, cols[i][1]) for new, i in chosen], nrow_of(data))


# ---------------------------------------------------------------- mutate()

@_unevaluated
def mutate_(sess, call, args):
    data, dots = _data_and_dots(sess, call, args, "mutate")
    n = nrow_of(data)
    mask = Mask(columns(data))
    for name, e in dots:
        if name in (".by", ".keep", ".before", ".after"):
            raise NotSupported("mutate(%s =)" % name)
        v = evaluate(sess, mask, e, "mutate", call, name)
        col = name if name is not None else deparse(e)
        if v is NULL:
            mask.drop(col)
            continue
        if isinstance(v, RList) or not isinstance(v, RVector):
            raise NotSupported("a mutate() value that isn't a vector")
        if v.attrs and ("dim" in v.attrs or "names" in v.attrs and len(v.attrs) > 1):
            raise NotSupported("a mutate() value with these attributes")
        if v.attrs and set(v.attrs) == {"names"}:
            v = RVector(v.type, v.data)
        mask.set(col, _recycled(v, n))
    return like(data, [(k, mask.cols[k]) for k in mask.order], n)


# ---------------------------------------------------------------- arrange()

def _key(col):
    """Each row's sort key, None for NA (sorted last), and the column's kind."""
    if is_factor(col):
        return [c for c in col.data]
    if col.type == "character":
        return [None if s is None else s.encode("utf-8") for s in col.data]
    if col.type in ("double", "integer", "logical"):
        return [None if v is None or (isinstance(v, float) and math.isnan(v)) else v for v in col.data]
    raise NotSupported("arrange() by a column of type " + col.type)


@_unevaluated
def arrange_(sess, call, args):
    data, dots = _data_and_dots(sess, call, args, "arrange")
    n = nrow_of(data)
    mask = Mask(columns(data))
    keys = []
    for name, e in dots:
        if name is not None:
            raise NotSupported("arrange(%s =)" % name)
        descending = isinstance(e, Lang) and isinstance(e.fn, Sym) and e.fn.name == "desc" and len(e.args) == 1
        v = evaluate(sess, mask, e.args[0][1] if descending else e, "arrange", call)
        if not isinstance(v, RVector):
            raise NotSupported("arrange() by something other than a vector")
        keys.append((_key(_recycled(v, n)), descending))
    order = list(range(n))
    # (stable sorts from the last key to the first; NA last both ways)
    for key, descending in reversed(keys):
        present = [i for i in order if key[i] is not None]
        absent = [i for i in order if key[i] is None]
        # (reverse=True keeps equal keys in their order, as dplyr's does)
        present.sort(key=lambda i: key[i], reverse=descending)
        order = present + absent
    return like(data, [(k, take(c, order)) for k, c in columns(data)], n, order)


def desc_(sess, call, args):
    """desc(x) outside arrange(): -xtfrm(x), numbers only here."""
    if len(args) != 1:
        raise RError("unused argument", call)
    x = args[0][1]
    if not (isinstance(x, RVector) and x.type in ("double", "integer", "logical") and not x.attrs):
        raise NotSupported("desc() of something other than numbers outside arrange()")
    return RVector("double" if x.type == "double" else "integer",
                   [None if v is None else -v for v in x.data])


# ---------------------------------------------------------------- %>%

@_unevaluated
def pipe(sess, call, args):
    """lhs %>% rhs: rhs called with lhs as its first argument, or in place of each `.` among its arguments."""
    if len(args) != 2:
        raise NotSupported("%>% with these arguments")
    lhs = sess.evaluate(args[0][1].expr)
    rhs = args[1][1].expr
    if isinstance(rhs, Sym):
        return sess.evaluate(Lang(rhs, [(None, lhs)]))
    if not isinstance(rhs, Lang) or (isinstance(rhs.fn, Sym) and rhs.fn.name in ("(", "{", "function")):
        raise NotSupported("this right-hand side of %>%")
    dots = [i for i, (_, a) in enumerate(rhs.args) if isinstance(a, Sym) and a.name == "."]
    if dots:
        new = [(n, lhs if i in dots else a) for i, (n, a) in enumerate(rhs.args)]
    else:
        new = [(None, lhs)] + list(rhs.args)
    return sess.evaluate(Lang(rhs.fn, new))


# ---------------------------------------------------------------- tibble(), as_tibble()

@_unevaluated
def tibble_(sess, call, args):
    """tibble(...): columns made in order, each seeing the ones before it; length-one values recycled."""
    mask = Mask([])
    made = []
    for name, a in args:
        e = a.expr if isinstance(a, LazyArg) else a
        if name in (".rows", ".name_repair"):
            raise NotSupported("tibble(%s =)" % name)
        v = evaluate(sess, mask, e)
        if not isinstance(v, RVector) or v.attrs and "dim" in v.attrs:
            raise NotSupported("a tibble() column that isn't a vector")
        if v.attrs and set(v.attrs) == {"names"}:
            v = RVector(v.type, v.data)
        col = name if name is not None else deparse(e)
        mask.set(col, v)
        made.append(col)
    lengths = {len(mask.cols[k].data) for k in mask.order}
    n = max(lengths) if lengths else 0
    if lengths - {1, n}:
        raise NotSupported("tibble() columns of different lengths")
    return tibble_of([(k, _recycled(mask.cols[k], n)) for k in mask.order], n)


def as_tibble_(sess, call, args):
    if not args:
        raise RError('argument "x" is missing, with no default', call)
    for name, _ in args[1:]:
        raise NotSupported("as_tibble(%s =)" % name)
    x = args[0][1]
    if is_df(x):
        return tibble_of(columns(x), nrow_of(x))
    if isinstance(x, RList):
        names = x.attrs.get("names") if x.attrs else None
        if names is None:
            raise NotSupported("as_tibble() of a list without names")
        lengths = {_length(v) for v in x.data}
        n = max(lengths) if lengths else 0
        return tibble_of([(k, _recycled(v, n)) for k, v in zip(names.data, x.data)], n)
    raise NotSupported("as_tibble() of this kind of value")


# ---------------------------------------------------------------- the package

ENTRIES = {
    "filter": filter_,
    "select": select_,
    "mutate": mutate_,
    "arrange": arrange_,
    "desc": desc_,
    "%>%": pipe,
    "tibble": tibble_,
    "as_tibble": as_tibble_,
}

from . import vecs
ENTRIES.update(vecs.ENTRIES)

METHODS = {
    "print.tbl_df": print_tbl_df,
    "[.tbl_df": index_tbl_df,
}
