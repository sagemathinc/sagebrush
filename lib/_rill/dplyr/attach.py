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

import contextlib
import math

from ..eval import Callback, LazyArg, NotSupported, RError
from ..factors import is_factor
from .. import mem
from ..frames import _pick_reservation, is_df, nrow_of
from ..values import NULL, Lang, RList, RVector, Sym, lgl
from ..tibble import head_tbl_df, index_tbl_df, print_tbl_df, tail_tbl_df
from .rlang import RlangError
from .frame import TBL_CLASS, classed, columns, like, take, tibble_of
from .mask import Dot, Mask, Quosure, _Piped, column_name, evaluate, one_warning, pronoun_get, quosures
from .tidyselect import Names, SelectError, select_columns


def _unevaluated(f):
    f.unevaluated = True
    return f


def _trampolined(steps, preserve_visibility=False, held=True):
    """A verb whose generator `steps` yields the expressions the evaluator evaluates for it (.data, a pipe's sides):
    the evaluator's own loop runs them, so a verb inside a recursive function doesn't nest the host's stack.  held:
    its arguments' warnings become one (mask.py's one_warning)."""
    def run(sess, call, args):
        with one_warning(sess, held):
            return (yield from steps(sess, call, args))

    def verb(sess, call, args):
        return Callback(run(sess, call, args), preserve_visibility=preserve_visibility)
    verb.unevaluated = True
    verb.__name__ = steps.__name__
    return verb


# (the verbs' formals beside .data and ...)
_FORMALS = {"filter": (".by", ".preserve"), "mutate": (".by", ".keep", ".before", ".after"), "arrange": (".by_group",),
           "summarise": (".by", ".groups"), "group_by": (".add", ".drop"), "count": ("wt", "sort", "name", ".drop"),
           "tally": ("wt", "sort", "name"), "distinct": (".keep_all",), "rename_with": (".fn", ".cols"),
           "relocate": (".before", ".after"), "pull": ("var", "name"), "slice": (".by", ".preserve"),
           **dict.fromkeys(("slice_head", "slice_tail"), ("n", "prop", "by")),
           **dict.fromkeys(("slice_min", "slice_max"), ("order_by", "n", "prop", "by", "with_ties", "na_rm"))}


def _data_and_dots(sess, call, args, verb):
    """.data (by its name, else the first unnamed argument) evaluated by the evaluator, the others as
    [(name, expression)]."""
    given = [n for n, _ in args if n == ".data" or n in _FORMALS.get(verb, ())]
    for n in given:
        if given.count(n) > 1:
            raise RError('formal argument "%s" matched by multiple actual arguments' % n, call)
    k = next((i for i, (n, _) in enumerate(args) if n == ".data"), None)
    if k is None:
        k = next((i for i, (n, _) in enumerate(args) if n is None), None)
    if k is None:
        if verb in VERBS:
            raise NotSupported("%s() without a data frame" % verb)
        raise RError('argument ".data" is missing, with no default', call)
    first = args[k][1]
    data = (yield first.expr) if isinstance(first, LazyArg) else first
    if not is_df(data):
        raise NotSupported("%s() of something other than a data frame" % verb)
    dots = quosures(sess, [(n, a.expr if isinstance(a, LazyArg) else a) for i, (n, a) in enumerate(args) if i != k], verb)
    if verb in ("filter", "mutate") or verb.startswith("slice") or verb == "arrange" and dots:
        # (their data mask refuses a frame whose column names repeat, before any argument runs, even with none for
        # filter() and mutate(); arrange() with no keys builds none and returns the frame, as select() takes it,
        # dplyr 1.2.1)
        names = data.attrs["names"].data
        if len(set(names)) != len(names):
            raise RlangError("Can't transform a data frame with duplicate names.", call, verb)
    return data, dots


def _length(v):
    return len(v.data) if isinstance(v, (RVector, RList)) else 0


class _Held:
    """The reservations of the columns an operation has recycled, by buffer, open until its result is built
    (`with _Held() as hold:`), so the live ones are admitted together.  A buffer's reservation is given back only
    when no live column refers to it any more (prune(), after each change to the columns): a column removed or
    replaced keeps it while another column aliases the same buffer (mutate(d, y = TRUE, z = y, y = NULL), even through a wrapper on the same data), and
    a replaced one keeps it until the replacement is installed, both being live while the new one is built."""

    def __init__(self):
        self.open = {}      # id(buffer) -> (buffer, reservation); the buffer is a column's data list

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        for _, r in list(self.open.values()):
            r.__exit__(None, None, None)
        self.open.clear()
        return False

    def prune(self, live):
        """Give back the reservations of the buffers none of the `live` columns' data refers to: by the data list,
        not the vector around it, since a wrapper can share it (`names<-`(y, NULL) is a new vector on y's data)."""
        keep = {id(c.data) for c in live}
        for k in [k for k in self.open if k not in keep]:
            self.open.pop(k)[1].__exit__(None, None, None)


def _recycled(v, n, hold=None):
    """v recycled to n elements, reserved before it is built (mutate(d, y = 1L) is n integers, as d$y <- 1L is).
    With `hold` (a _Held) the reservation stays open, by buffer, until no live column refers to it, so the columns
    an operation recycles are admitted together, its whole peak."""
    if _length(v) == n:
        return v
    if _length(v) == 1:
        attrs = dict(v.attrs or {}) or None
        named = attrs is not None and "names" in attrs
        r = mem.reserve(n, "list" if isinstance(v, RList) else v.type, *([(n, "character")] if named else []))
        if hold is None:
            with r:
                return _repeated(v, n, attrs)
        # (reserved before the buffer is built, then held under the buffer it built)
        r.__enter__()
        try:
            out = _repeated(v, n, attrs)
        except BaseException:
            r.__exit__(None, None, None)
            raise
        hold.open[id(out.data)] = (out.data, r)
        return out
    raise NotSupported("a value whose length is neither the number of rows nor one")


def _repeated(v, n, attrs):
    if attrs and "names" in attrs:
        # (the one element's name with it: names(mutate(d, z = c(a = 1))$z) is "a", "a", ..., dplyr 1.2.1)
        attrs = {**attrs, "names": RVector("character", list(attrs["names"].data) * n)}
    if isinstance(v, RList):
        return RList(v.data * n, attrs)
    # (list(): a packed value's data has no list operators, packed.py)
    return RVector(v.type, list(v.data) * n, attrs)


# ---------------------------------------------------------------- filter()

@_trampolined
def filter_(sess, call, args):
    data, dots = yield from _data_and_dots(sess, call, args, "filter")
    if classed(data, "grouped_df"):
        return groups.grouped_filter(sess, call, data, dots)
    groups.check_conditions(columns(data), dots)
    n = nrow_of(data)
    # (the whole peak, admitted before anything is built, as d[rows, , drop = FALSE] admits it: the copy of up to
    # n rows, the row mask and the row positions; each condition's own value is its expression's)
    with _pick_reservation(data, n, len(data.data), (n, "logical"), (n, "integer")):
        keep = [True] * n
        mask = Mask(columns(data), nrow_of(data))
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

@_trampolined
def select_(sess, call, args):
    data, dots = yield from _data_and_dots(sess, call, args, "select")
    cols = columns(data)
    names = Names([k for k, _ in cols], [c for _, c in cols])
    try:
        chosen = select_columns(sess, dots, names)
    except SelectError as err:
        raise RlangError(err.message, call, "select")
    keep = groups.group_vars_of(data)
    if keep:
        # (a grouped tibble keeps its grouping columns, first, and says which it added; a renamed one is grouped
        # under its new name)
        missing = [k for k in keep if names.index(k) not in [i for _, i in chosen]]
        if missing:
            sess.write_message("Adding missing grouping variables: %s\n" % ", ".join("`%s`" % k for k in missing))
            chosen = [(k, names.index(k)) for k in missing] + chosen
        keep = [next(new for new, i in chosen if i == names.index(k)) for k in keep]
    out = like(data, [(new, cols[i][1]) for new, i in chosen], nrow_of(data))
    return groups.regroup(out, keep) if keep else out


# ---------------------------------------------------------------- mutate()

@_trampolined
def mutate_(sess, call, args):
    data, dots = yield from _data_and_dots(sess, call, args, "mutate")
    if classed(data, "grouped_df"):
        return groups.grouped_mutate(sess, call, data, dots)
    with _Held() as hold:
        return mutate_columns(sess, call, data, dots, "mutate", hold)


def spliced(v, n, verb):
    """The columns of an unnamed argument that gave a data frame (across()'s), which join the verb's own, each a
    vector of n elements or one."""
    out = []
    for k, c in columns(v):
        if not isinstance(c, RVector) or c.attrs and "dim" in c.attrs or len(c.data) not in (1, n):
            raise NotSupported("%s() of a data frame with these columns" % verb)
        out.append((k, c))
    return out


def mutate_columns(sess, call, data, dots, verb, hold=None, made=None):
    """data with the columns dots make, as mutate() makes them (group_by() and count() make theirs so too).  With
    `hold`, the recycled columns' reservations stay open until the caller's result is built (_recycled).  made, a
    list, gets the names of the columns each argument made."""
    n = nrow_of(data)
    mask = Mask(columns(data), nrow_of(data))
    for name, e in dots:
        if name in (".by", ".keep", ".before", ".after"):
            raise NotSupported("mutate(%s =)" % name)
        v = evaluate(sess, mask, e, verb, call, name)
        if name is None and is_df(v):
            new = spliced(v, n, verb)
            for k, c in new:
                mask.set(k, _recycled(c, n, hold))
            if hold is not None:
                hold.prune(mask.cols.values())
            if made is not None:
                made.append([k for k, _ in new])
            continue
        col = column_name(name, e)
        if made is not None:
            made.append([col])
        if v is NULL:
            mask.drop(col)
            if hold is not None:
                # (a removed column's buffer is given back once no other column aliases it: the peak is the live
                # buffers', mutate(d, y = TRUE, y = NULL, z = FALSE) holds one, mutate(d, y = TRUE, z = y,
                # y = NULL, t = FALSE) two)
                hold.prune(mask.cols.values())
            continue
        if isinstance(v, RList) or not isinstance(v, RVector):
            raise NotSupported("a mutate() value that isn't a vector")
        if v.attrs and "dim" in v.attrs:
            raise NotSupported("a mutate() value with these attributes")
        mask.set(col, _recycled(v, n, hold))
        if hold is not None:
            # (after the set: a replaced buffer stays reserved while its replacement is built)
            hold.prune(mask.cols.values())
    return like(data, [(k, mask.cols[k]) for k in mask.places if k in mask.cols], n)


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


@_trampolined
def arrange_(sess, call, args):
    data, dots = yield from _data_and_dots(sess, call, args, "arrange")
    n = nrow_of(data)
    # (the whole peak, admitted before anything is built: the sorted copy as d[order, , drop = FALSE] admits it, a
    # sort key per argument and the order with its two partitions)
    if not dots:
        # (no keys: the frame as it is, with no sort space reserved, as before #7842)
        return _arranged(sess, call, data, dots, n)
    peak = _pick_reservation(data, n, len(data.data), (n * len(dots), "double"), (3 * n, "integer"))
    with peak:
        return _arranged(sess, call, data, dots, n)


def _arranged(sess, call, data, dots, n):
    mask = Mask(columns(data), n)
    keys = []
    grouped, rest = groups.group_vars_of(data) if classed(data, "grouped_df") else [], []
    first = False
    for name, e in dots:
        if name == ".by_group":
            v = sess.evaluate(e)
            if not (isinstance(v, RVector) and v.type == "logical" and len(v.data) == 1 and v.data[0] is not None):
                raise NotSupported("arrange(.by_group =) other than TRUE or FALSE")
            first = v.data[0]
        elif name is not None:
            raise NotSupported("arrange(%s =)" % name)
        else:
            rest.append(e)
    if first and grouped:
        # (sorted by the groups' columns first, which its errors count among the arguments: arrange-by-group)
        rest[:0] = [Sym(k) for k in grouped]
    for i, e in enumerate(rest):
        key = e.expr if isinstance(e, Quosure) else e
        descending = isinstance(key, Lang) and isinstance(key.fn, Sym) and key.fn.name == "desc" and len(key.args) == 1
        if descending:
            e = Quosure(key.args[0][1], e.env, e.data) if isinstance(e, Quosure) else key.args[0][1]
        # (its errors number the argument: "In argument: `..1 = x`.")
        v = evaluate(sess, mask, e, "arrange", call, "..%d" % (i + 1))
        if is_df(v):
            keys += [(_key(_recycled(c, n)), descending) for _, c in spliced(v, n, "arrange")]
            continue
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
    out = like(data, [(k, take(c, order)) for k, c in columns(data)], n, order)
    # (a grouped tibble is sorted ignoring its groups, then grouped again)
    return groups.regroup_like(data, out) if classed(data, "grouped_df") else out


def desc_(sess, call, args):
    """desc(x) outside arrange(): -xtfrm(x), where a factor's is its codes and strings' is their least ranks."""
    if len(args) != 1:
        raise RError("unused argument", call)
    x = args[0][1]
    if is_factor(x):
        x = RVector("integer", [None if v is None else int(v) for v in x.data])
    elif isinstance(x, RVector) and x.type == "character" and not x.attrs:
        from ..vecops import rank
        x = rank(sess, call, [("x", x), ("na.last", RVector("character", ["keep"])),
                              ("ties.method", RVector("character", ["min"]))])
    if not (isinstance(x, RVector) and x.type in ("double", "integer", "logical") and not x.attrs):
        raise NotSupported("desc() of something other than numbers outside arrange()")
    return RVector("double" if x.type == "double" else "integer",
                   [None if v is None else -v for v in x.data])


# ---------------------------------------------------------------- %>%

def _inner_pipe(e):
    """Is e a pipe of its own, lhs %>% rhs?  Its rhs binds its own `.`; only its lhs can hold the one around it."""
    return isinstance(e.fn, Sym) and e.fn.name == "%>%" and len(e.args) == 2


def _dot_left(e):
    """The left-hand side of the inner pipe e, where the `.` is that of the pipe around it."""
    return _value(e.args[0][1])


def _value(lhs):
    """lhs, a pipe's.  A chain that starts at a bare `.` is a function in magrittr (. %>% sum), not a value, also where
    a variable `.` is there: refused."""
    first = lhs
    while isinstance(first, Lang) and _inner_pipe(first):
        first = first.args[0][1]
    if isinstance(first, Sym) and first.name == ".":
        raise NotSupported(". %>% f, a function made by a pipe")
    return lhs


def _has_dot(e):
    if isinstance(e, Sym):
        return e.name == "."
    if isinstance(e, Lang) and _inner_pipe(e):
        return _has_dot(_dot_left(e))
    return isinstance(e, Lang) and (_has_dot(e.fn) or any(_has_dot(a) for _, a in e.args))


def _pipe(sess, call, args):
    """lhs %>% rhs: rhs called with lhs as its first argument, or in place of each `.` among its arguments.  lhs is
    passed as its expression, so it is evaluated only if and when the call needs it, as magrittr's promise is; a `.`
    inside an argument's own call (magrittr binds it too) is refused."""
    if len(args) != 2:
        raise NotSupported("%>% with these arguments")
    lhs = _value(args[0][1].expr)
    rhs = args[1][1].expr
    if isinstance(rhs, Sym):
        return (yield Lang(rhs, [(None, lhs)]))
    if not isinstance(rhs, Lang) or (isinstance(rhs.fn, Sym) and rhs.fn.name in ("(", "{", "function")):
        raise NotSupported("this right-hand side of %>%")
    dots = [i for i, (_, a) in enumerate(rhs.args) if isinstance(a, Sym) and a.name == "."]
    nested = _has_dot(rhs.fn) or any(_has_dot(a) for i, (_, a) in enumerate(rhs.args) if i not in dots)
    if nested or len(dots) > 1:
        # (`.` is one promise in magrittr, evaluated at most once and only if used, however often it appears; one
        # inside an argument's own call is lhs too: c(1, 2) %>% sum(length(.)) is sum(c(1, 2), 2).  The promise
        # runs where the pipe is written, among the data there: dplyr 1.2.1, x <- 1; with(list(x = 2), x %>% c(., .)) is
        # 2 2.)
        data = sess._data() if sess.scopes or sess.data_columns is not None else None
        dot = Dot(_Piped(lhs), sess.frame, data)
        args = [(n, _dot_replaced(a, dot)) for n, a in rhs.args]
        return (yield Lang(_dot_replaced(rhs.fn, dot), args if dots else [(None, dot)] + args))
    if dots:
        new = [(n, lhs if i in dots else a) for i, (n, a) in enumerate(rhs.args)]
    else:
        new = [(None, lhs)] + list(rhs.args)
    return (yield Lang(rhs.fn, new))


# (visible as its call's value is: x %>% print() prints once)
pipe = _trampolined(_pipe, preserve_visibility=True, held=False)


def _dot_replaced(e, value):
    """e with each `.` as value (not inside a function's definition or a formula, which bind their own, nor in the
    right-hand side of a pipe inside e: dplyr 1.2.1, 1 %>% c(2 %>% c(3, .), .) is 3 2 1)."""
    if isinstance(e, Sym):
        return value if e.name == "." else e
    if isinstance(e, Lang) and _inner_pipe(e):
        (name, _), right = e.args
        return Lang(e.fn, [(name, _dot_replaced(_dot_left(e), value)), right])
    if isinstance(e, Lang) and not (isinstance(e.fn, Sym) and e.fn.name in ("function", "~", "quote")):
        return Lang(_dot_replaced(e.fn, value), [(n, _dot_replaced(a, value)) for n, a in e.args])
    return e


# ---------------------------------------------------------------- tibble(), as_tibble()

def _duplicated(names):
    """tibble's error for a column name given twice (the first such name, at its first two places)."""
    for i, k in enumerate(names):
        if k in names[:i]:
            j = names.index(k)
            if names.count(k) > 2 or len({m for m in names if names.count(m) > 1}) > 1:
                raise NotSupported("tibble() with several duplicated column names")
            return ("Column name `%s` must not be duplicated.\nUse `.name_repair` to specify repair.\nCaused by error in "
                    "`repaired_names()`:\n! Names must be unique.\n\u2716 These names are duplicated:\n  * \"%s\" at "
                    "locations %d and %d." % (k, k, j + 1, i + 1))
    return None


@_unevaluated
def tibble_(sess, call, args):
    """tibble(...): columns made in order, each seeing the ones before it; a length-one value is recycled to the
    common size as soon as one is known, so later columns see the recycled values."""
    args = quosures(sess, [(name, a.expr if isinstance(a, LazyArg) else a) for name, a in args], "tibble")
    names = []
    for name, a in args:
        if name in (".rows", ".name_repair"):
            raise NotSupported("tibble(%s =)" % name)
        names.append(column_name(name, a, True))
    dup = _duplicated(names)
    if dup is not None:
        raise RlangError(dup, call, "tibble")
    with _Held() as hold:
        return _tibbled(sess, call, args, names, hold)


def _tibbled(sess, call, args, names, hold):
    mask = Mask([])
    size = None
    for i, (col, (given, e)) in enumerate(zip(names, args)):
        v = evaluate(sess, mask, e)
        if not isinstance(v, RVector) or v.attrs and "dim" in v.attrs:
            raise NotSupported("a tibble() column that isn't a vector")
        n = len(v.data)
        if size is None or n == size:
            size = n
        elif n == 1:
            v = _recycled(v, size, hold)
        elif size == 1:
            for k in mask.order:
                mask.set(k, _recycled(mask.cols[k], n, hold))
            size = n
        else:
            raise RlangError("Tibble columns must have compatible sizes.\n\u2022 Size %d: Existing data.\n\u2022 Size %d: "
                             "Column %s.\n\u2139 Only values of size one are recycled." % (
                                 size, n, "at position %d" % (i + 1) if given is None else "`%s`" % col), call, "tibble")
        mask.set(col, v)
        hold.prune(mask.cols.values())
    return tibble_of([(k, mask.cols[k]) for k in mask.order], size or 0)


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
        with _Held() as hold:
            return tibble_of([(k, _recycled(v, n, hold)) for k, v in zip(names.data, x.data)], n)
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

from . import glimpse, groups, vecs


# (across.py is read at the first use of one of these, or by a selection's where(): a chunk of its own,
# web/lib-chunks.mts)
def _across(name, unevaluated=True):
    def f(sess, call, args):
        from . import across
        return across.ENTRIES[name](sess, call, args)
    f.unevaluated = unevaluated
    return f


def _by_group(name):
    def f(sess, call, args):
        from . import across
        return across.STEPS[name](sess, call, args)
    return f


# (cases.py and verbs.py are each read at the first use of one of these: chunks beside this one, web/lib-chunks.mts)
def _case(name, unevaluated=False):
    def f(sess, call, args):
        from . import cases
        return cases.ENTRIES[name](sess, call, args)

    def order(call):
        from . import cases
        return cases.order(name, call)
    f.unevaluated, f.order = unevaluated, order
    return f


def _verb(name):
    def f(sess, call, args):
        from . import verbs
        return verbs.VERBS[name](sess, call, args)
    return _trampolined(f, held=not name.startswith("slice"))


CASES = ("if_else", "coalesce", "na_if", "lag", "lead", "between", "case_when", "row_number", "min_rank", "dense_rank",
         "percent_rank", "cume_dist")
VERBS = ("distinct", "transmute", "rename", "rename_with", "relocate", "pull", "slice", "slice_head", "slice_tail",
         "slice_min", "slice_max", "group_keys", "group_size", "n_groups", "group_indices", "group_split")
ENTRIES.update(vecs.ENTRIES)
ENTRIES.update({k: _case(k, k == "case_when") for k in CASES})
ENTRIES.update({
    "group_by": _trampolined(groups.group_by_steps),
    "ungroup": groups.ungroup_,
    "group_vars": groups.group_vars_,
    "summarise": _trampolined(groups.summarise_steps),
    "summarize": _trampolined(groups.summarise_steps),
    "count": _trampolined(groups.count_steps),
    "tally": _trampolined(groups.tally_steps),
    "n": groups.n_,
    "n_distinct": groups.n_distinct_,
    "glimpse": glimpse.glimpse_,
})
ENTRIES.update({k: _across(k) for k in ("across", "pick", "where", "if_any", "if_all")})
ENTRIES["cur_column"] = _across("cur_column", False)
ENTRIES.update({k: _trampolined(_by_group(k), preserve_visibility=k == "group_walk")
                for k in ("group_modify", "group_map", "group_walk")})
ENTRIES.update({k: _verb(k) for k in VERBS})


def _part_of_list(sess, call, args):
    # (group_split()'s list of tibbles: a part of it is one too)
    raise NotSupported("[ of group_split()'s result")


def _element_of_list(sess, call, args):
    from .verbs import element_of_list
    return element_of_list(sess, call, args)


def _absent(name):
    def f(sess, call, args):
        raise NotSupported("dplyr's %s()" % name)
    f.unevaluated = True
    return f


# (functions dplyr 1.2.1 exports that Rill doesn't have: refused by name, not "could not find function")
ENTRIES.update({k: _absent(k) for k in """
    add_count add_row add_tally anti_join arrange_all arrange_at arrange_if as_data_frame bind_cols bind_rows
    c_across case_match combine consecutive_id cross_join cumall cumany cummean cur_data cur_data_all cur_group
    cur_group_id cur_group_rows data_frame distinct_all distinct_at distinct_if do explain filter_all filter_at
    filter_if filter_out full_join group_cols group_data group_nest group_rows group_trim groups inner_join
    is.grouped_df is.tbl is_grouped_df join_by left_join lst mutate_all mutate_at mutate_if near nest_by
    nest_join ntile order_by recode recode_factor recode_values reframe rename_all rename_at rename_if
    replace_values replace_when right_join rows_append rows_delete rows_insert rows_patch rows_update
    rows_upsert rowwise sample_frac sample_n select_all select_at select_if semi_join slice_sample summarise_all
    summarise_at summarise_each summarise_if summarize_all summarize_at summarize_if symdiff tbl_df tbl_vars
    top_frac top_n transmute_all transmute_at transmute_if tribble type_sum union_all vars when_all when_any
    with_groups
    """.split()})


def _refused(name):
    def refused(sess, call, args):
        raise NotSupported("%s() of dplyr" % name)
    return _unevaluated(refused)


# (dplyr 1.2.1's other exports, getNamespaceExports("dplyr"): they mask what R's do, and a call is refused in words
# instead of "could not find function", an error of R's that try() would catch)
LATER = """
across add_count add_count_ add_row add_rownames add_tally add_tally_ all_equal all_of all_vars anti_join any_of
any_vars arrange_ arrange_all arrange_at arrange_if as.tbl as_data_frame as_label auto_copy between bind_cols
bind_rows c_across case_match case_when check_dbplyr coalesce collapse collect combine common_by compute
consecutive_id contains copy_to count_ cross_join cumall cumany cume_dist cummean cur_column cur_data cur_data_all
cur_group cur_group_id cur_group_rows data_frame db_analyze db_begin db_commit db_create_index db_create_indexes
db_create_table db_data_type db_desc db_drop_table db_explain db_has_table db_insert_into db_list_tables
db_query_fields db_query_rows db_rollback db_save_query db_write_table dense_rank dim_desc distinct distinct_
distinct_all distinct_at distinct_if distinct_prepare do do_ dplyr_col_modify dplyr_reconstruct dplyr_row_slice
ends_with enexpr enexprs enquo enquos ensym ensyms everything explain expr filter_ filter_all filter_at filter_if
filter_out full_join funs funs_ group_by_ group_by_all group_by_at group_by_drop_default group_by_if group_by_prepare
group_cols group_data group_indices group_indices_ group_keys group_map group_modify group_nest group_rows group_size
group_split group_trim group_walk grouped_df groups ident if_all if_any if_else inner_join is.grouped_df is.src is.tbl
is_grouped_df join_by last_col last_dplyr_warnings lead left_join lst make_tbl matches min_rank mutate_ mutate_all
mutate_at mutate_each mutate_each_ mutate_if n_groups na_if near nest_by nest_join new_grouped_df new_rowwise_df ntile
num_range one_of order_by percent_rank pick progress_estimated pull quo quo_name quos recode recode_factor
recode_values reframe relocate rename rename_ rename_all rename_at rename_if rename_with replace_values replace_when
right_join row_number rows_append rows_delete rows_insert rows_patch rows_update rows_upsert rowwise same_src
sample_frac sample_n select_ select_all select_at select_if semi_join show_query slice slice_ slice_head slice_max
slice_min slice_sample slice_tail sql sql_escape_ident sql_escape_string sql_join sql_select sql_semi_join sql_set_op
sql_subquery sql_translate_env src src_df src_local src_mysql src_postgres src_sqlite src_tbls starts_with summarise_
summarise_all summarise_at summarise_each summarise_each_ summarise_if summarize_ summarize_all summarize_at
summarize_each summarize_each_ summarize_if sym symdiff syms tally_ tbl tbl_df tbl_nongroup_vars tbl_ptype tbl_vars
top_frac top_n transmute transmute_ transmute_all transmute_at transmute_if tribble type_sum union_all
validate_grouped_df validate_rowwise_df vars when_all when_any where with_groups with_order wrap_dbplyr_obj""".split()
for _name in LATER:
    ENTRIES.setdefault(_name, _refused(_name))

METHODS = {
    "print.tbl_df": print_tbl_df,
    "print.grouped_df": print_tbl_df,
    "[.tbl_df": index_tbl_df,
    "[.vctrs_list_of": _part_of_list,
    "[[.vctrs_list_of": _element_of_list,
    "$.vctrs_list_of": _element_of_list,
    "head.tbl_df": head_tbl_df,
    "tail.tbl_df": tail_tbl_df,
    "$.rlang_data_pronoun": pronoun_get,
    "[[.rlang_data_pronoun": pronoun_get,
}
