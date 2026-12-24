"""Grouping for the verbs: group_by(), ungroup(), group_vars(), summarise(), count(), tally(), n() and
n_distinct().  What dplyr 1.2.1 does, observed as a black box on R 4.5.3 (rill-tests/dplyr/test_3.R):
- group_by(.data, ...) groups by columns, named or made as mutate() makes them: a tibble of class grouped_df whose
  "groups" attribute is a tibble of the distinct keys and, in .rows, each group's rows.  The keys are sorted as
  arrange() sorts (strings in the C locale, NA last), each group's rows in their order; a factor's unused levels
  make no group.
- On a grouped tibble, filter() and mutate() evaluate each argument group by group (n() is the group's size),
  arrange() ignores the groups, and select() keeps the grouping columns, saying which it added.
- summarise(.data, ...) gives a row per group: the keys, then each argument's value, which must be of length one.
  The result drops the last grouping variable (.groups = "drop_last"), saying so when there were several; an
  ungrouped data frame gives a one-row data frame.
- count(x, ...) is a row per group of x's groups and the given columns with n, their size: of x's class, grouped as
  x was.  tally(x) counts x's own groups.
"""

from .. import mem
from ..eval import NotSupported, RError
from ..factors import is_factor
from ..deparse import deparse
from ..fmt import format_real
from ..frames import is_df, nrow_of
from ..values import NULL, Lang, RList, RVector, lgl
from .frame import TBL_CLASS, classed, columns, like, take, tibble_of
from .mask import (CHOOSING, SIZES, Mask, Quosure, _symbols, argument_error, argument_text, column_name, evaluate, in_groups, planned,
                   pronoun_name)
from .rlang import OUTSIDE, RlangError

GROUPED_CLASS = ["grouped_df"] + TBL_CLASS


# ---------------------------------------------------------------- groups

def group_vars_of(df):
    """The grouping variables of a data frame (none unless it is a grouped_df)."""
    if not classed(df, "grouped_df"):
        return []
    g = df.attrs.get("groups")
    return [k for k in g.attrs["names"].data if k != ".rows"] if g is not None else []


def renamed_groups(df, old, new):
    """The "groups" attribute of a grouped_df whose columns are renamed from `old` to `new` (names<-), or None when
    df isn't grouped: each grouping variable takes the new name of its column, by position, the keys and rows
    unchanged, as dplyr 1.2.1 on R 4.5.3 (names(d) <- c("b", "a") on d grouped by a gives group_vars "b", its groups
    the same rows).  A grouping variable whose column keeps its name is left as it was.  A new name that would make
    the grouping ambiguous (empty, .rows, or two columns' name) is refused rather than half-made."""
    g = (df.attrs or {}).get("groups") if classed(df, "grouped_df") else None
    if g is None:
        return None
    renamed = []
    for k in g.attrs["names"].data:
        at = [i for i, o in enumerate(old) if o == k]
        if k == ".rows" or all(new[i] == k for i in at):
            renamed.append(k)
            continue
        v = new[at[0]] if len(at) == 1 else None
        if v in (None, "", ".rows") or new.count(v) != 1:
            raise NotSupported("names<- giving a grouping column an empty, .rows or repeated name")
        renamed.append(v)
    attrs = dict(g.attrs)
    attrs["names"] = RVector("character", renamed)
    return RList(g.data, attrs)


def _sort_key(col):
    """Each row's key for grouping and sorting: (rank, value), rank 0 for a value, 1 for NaN and 2 for NA (NaN and
    NA are distinct keys, NaN first, as dplyr groups and counts them); strings by their bytes (the C locale)."""
    if is_factor(col):
        return [(2, 0) if c is None else (0, c) for c in col.data]
    if not isinstance(col, RVector) or col.type not in ("character", "double", "integer", "logical"):
        raise NotSupported("grouping by a column of this type")
    out = []
    for v in col.data:
        if v is None:
            out.append((2, 0))
        elif isinstance(v, float) and v != v:
            out.append((1, 0))
        else:
            out.append((0, v.encode("utf-8") if col.type == "character" else v))
    return out


# the host's bytes, beyond the keys, of each group a split can make (a row may be one): its key tuple and dict
# entry, its list of rows and its .rows vector; an upper bound from the engine's sizes (mem.ELEMENT_BYTES)
GROUP_BYTES = 400


def split_rows(df, names):
    """[(first row, [rows])] of df's groups by the columns `names`, in key order.  Its peak (a key per row and
    column, a row index per row, a group per row at most) is reserved first."""
    n = nrow_of(df)
    cols = dict(columns(df))
    with mem.reserve(n, "integer", (n * (len(names) + 1), "double"), extra_bytes=n * GROUP_BYTES):
        keys = [_sort_key(cols[k]) for k in names]
        groups = {}
        for i in range(n):
            groups.setdefault(tuple(k[i] for k in keys), []).append(i)
        return [(rows[0], rows) for _, rows in sorted(groups.items(), key=lambda kv: kv[0])]


def regroup(df, names):
    """df (a data frame or tibble) as a grouped_df by `names`, its groups computed; a plain tibble when none."""
    cols = columns(df)
    n = nrow_of(df)
    if not names:
        return tibble_of(cols, n)
    if ".rows" in names:
        raise NotSupported("a grouping variable named .rows")
    out = tibble_of(cols, n)
    out.attrs["class"] = RVector("character", list(GROUPED_CLASS))
    split = split_rows(df, names)
    by_name = dict(cols)
    keys = [(k, take(by_name[k], [first for first, _ in split])) for k in names]
    rows = RList([RVector("integer", [r + 1 for r in rs]) for _, rs in split])
    out.attrs["groups"] = tibble_of(keys + [(".rows", rows)], len(split))
    return out


def groups_of(df):
    """[(label, [rows])] for each group of df: one group of every row when df isn't grouped."""
    names = group_vars_of(df)
    if not names:
        return [(None, list(range(nrow_of(df))))]
    cols = dict(columns(df))
    out = []
    for i, (first, rows) in enumerate(split_rows(df, names)):
        out.append((_Label(i + 1, first, names, cols), rows))
    return out


class _Label:
    """A group as dplyr's messages name it, made when one does: 1: `g = "a"`."""
    __slots__ = ("number", "row", "names", "cols")

    def __init__(self, number, row, names, cols):
        self.number, self.row, self.names, self.cols = number, row, names, cols

    def __str__(self):
        return "%d: %s" % (self.number, ", ".join("`%s = %s`" % (k, _key_text(self.cols[k], self.row)) for k in self.names))


def _key_text(col, i):
    """A group's key as dplyr's messages show it: g = "B" for a string, a number of 7 digits, a factor's level and a
    date without quotes, NA for any type's (dplyr 1.2.1)."""
    v = col.data[i]
    kind = list(col.attrs["class"].data) if col.attrs and "class" in col.attrs else None
    if v is None:
        return "NA"
    if is_factor(col):
        from ..factors import labels_of
        v = labels_of(take(col, [i]))[0]
        return "NA" if v is None else v
    if kind == ["Date"]:
        from ..dates import text_of
        return text_of(take(col, [i]))[0]
    if kind is not None or col.type not in ("character", "logical", "integer", "double"):
        raise NotSupported("an error's message that names a group of this type")
    if col.type == "double":
        return format_real([v], 7)[0]
    return str(v) if col.type == "integer" else deparse(RVector(col.type, [v]))


# ---------------------------------------------------------------- combining per-group values

_RANK = {"logical": 0, "integer": 1, "double": 2}


def combine(parts, rows_of, n):
    """One column of n rows from per-group values: parts[g] fills the rows rows_of[g] (a value of length one fills
    them all).  Logical, integer and double combine to the widest; other kinds must agree."""
    first = parts[0]
    kinds = {p.type for p in parts}
    if len(kinds) > 1 and not kinds <= set(_RANK):
        raise NotSupported("group results of different types")
    t = max(kinds, key=lambda k: _RANK.get(k, 0)) if len(kinds) > 1 else first.type
    attrs = {k: a for k, a in (first.attrs or {}).items() if k != "names"} or None
    for p in parts[1:]:
        if (p.attrs or {}).get("class") is not None or attrs and "class" in attrs:
            if not (attrs and p.attrs and _same_class(attrs, p.attrs)):
                raise NotSupported("group results of different classes")
    # (the column, its values' names, and the largest part converted or recycled)
    named_parts = any(p.attrs and "names" in p.attrs for p in parts)
    with mem.reserve(n, t, (n if named_parts else 0, "list"), (max((len(r) for r in rows_of), default=0), t)):
        return _combined(parts, rows_of, n, t, attrs)


def _combined(parts, rows_of, n, t, attrs):
    named = None
    data = [None] * n
    for p, rows in zip(parts, rows_of):
        vals = p.data
        own = p.attrs.get("names") if p.attrs else None
        if own is not None and p.type == t and not is_factor(p):
            # (the elements' names, "" for a part without them, lost by a part converted to the common type and by
            # factors: dplyr 1.2.1)
            if named is None:
                named = [""] * n
            for r, k in zip(rows, own.data * len(rows) if len(vals) == 1 else own.data):
                named[r] = k
        if t == "double" and p.type != "double":
            vals = [None if v is None else float(v) for v in vals]
        elif t == "integer" and p.type == "logical":
            vals = [None if v is None else int(v) for v in vals]
        if len(vals) == 1:
            vals = list(vals) * len(rows)
        for r, v in zip(rows, vals):
            data[r] = v
    if named is not None:
        attrs = {"names": RVector("character", named), **(attrs or {})}
    return RVector(t, data, attrs)


def _same_class(a, b):
    ca, cb = a.get("class"), b.get("class")
    if ca is None or cb is None or list(ca.data) != list(cb.data):
        return False
    ua, ub = a.get("units"), b.get("units")
    if ua is not None and ub is not None and list(ua.data) != list(ub.data):
        # (time differences in different units)
        return False
    la, lb = a.get("levels"), b.get("levels")
    return (la is None) == (lb is None) and (la is None or list(la.data) == list(lb.data))


def _empty_of(v):
    """A zero-length vector of v's type and class (a value computed on no rows), named when v is."""
    return RVector(v.type, [], {k: RVector("character", []) if k == "names" else a for k, a in (v.attrs or {}).items()} or None)


def _plain(v, what):
    if v is NULL:
        raise NotSupported("a %s value of NULL" % what)
    if isinstance(v, RList) or not isinstance(v, RVector) or v.attrs and "dim" in v.attrs:
        raise NotSupported("a %s value that isn't a vector" % what)
    return v


def _plain_columns(df, fn):
    """df's columns, refusing list and matrix columns."""
    cols = columns(df)
    for _, c in cols:
        if not isinstance(c, RVector) or c.attrs and "dim" in c.attrs:
            raise NotSupported("%s() of a data frame with a list or matrix column" % fn)
    return cols


def _put(out, col, v):
    """[(name, column)] with col's column v: in its place when present (as dplyr keeps an overwritten column's
    position), else last."""
    if any(k == col for k, _ in out):
        return [(k, v if k == col else c) for k, c in out]
    return out + [(col, v)]


# ---------------------------------------------------------------- the verbs, grouped

def check_conditions(cols, dots):
    """Refuse a condition that reads the columns after a whole one that is if_any() or if_all(): dplyr 1.2.1 has their
    parts as lists there, and most operations on them are its error (filter(d, if_any(y, ~ .x > 3), x < 3))."""
    seen = False
    for _, e in dots:
        if seen and _symbols(e) & ({k for k, _ in cols} | {".data", "if_any", "if_all", "across", "pick"}):
            raise NotSupported("a filter() condition after if_any() or if_all()")
        while isinstance(e, Quosure) or isinstance(e, Lang) and getattr(e.fn, "name", None) == "(" and len(e.args) == 1:
            e = e.expr if isinstance(e, Quosure) else e.args[0][1]
        seen = seen or isinstance(e, Lang) and getattr(e.fn, "name", None) in ("if_any", "if_all")


def grouped_filter(sess, call, data, dots):
    """filter() of a grouped tibble: each condition in each group; the kept rows regrouped."""
    names = group_vars_of(data)
    cols = columns(data)
    check_conditions(cols, dots)
    keep = []
    if not groups_of(data):
        # (no groups, no rows: each condition still runs once, on no rows, so an unknown column is an error)
        empty = Mask([(k, take(c, [])) for k, c in cols], 0, dict(cols), names)
        for name, e in dots:
            if name is not None:
                raise NotSupported("a named argument to filter()")
            v = evaluate(sess, empty, e, "filter", call)
            if not (isinstance(v, RVector) and v.type == "logical" and not (v.attrs and "dim" in v.attrs)):
                raise NotSupported("a filter() condition that isn't a logical vector")
    plans = [planned(name, e, True) for name, e in dots]
    for label, rows in groups_of(data):
        mask = Mask([(k, take(c, rows)) for k, c in cols], len(rows), dict(cols), names)
        ok = [True] * len(rows)
        for (name, e), plan in zip(dots, plans):
            if name is not None:
                raise NotSupported("a named argument to filter()")
            v, = in_groups(1, plan, lambda _: evaluate(sess, mask, e, "filter", call, group=label))
            if plan is not None:
                plan.fns.clear()
            if not (isinstance(v, RVector) and v.type == "logical" and not (v.attrs and "dim" in v.attrs)):
                raise NotSupported("a filter() condition that isn't a logical vector")
            if len(v.data) not in (1, len(rows)):
                raise NotSupported("a filter() condition whose length is neither the group's size nor one")
            vals = list(v.data) * len(rows) if len(v.data) == 1 else v.data
            ok = [a and b is True for a, b in zip(ok, vals)]
        keep += [r for r, k in zip(rows, ok) if k]
    keep.sort()
    return regroup(like(data, [(k, take(c, keep)) for k, c in cols], len(keep), keep), names)


def grouped_mutate(sess, call, data, dots, verb="mutate", made=None):
    """mutate() of a grouped tibble: each argument in each group, the groups' values put back in row order.  made, a
    list, gets the names of the columns each argument made."""
    from .attach import spliced
    names = group_vars_of(data)
    n = nrow_of(data)
    groups = groups_of(data)
    order = [k for k, _ in columns(data)]
    full = dict(columns(data))
    # (each name's place: that of its first column or NULL, dplyr 1.2.1)
    places = dict.fromkeys(order)
    for name, e in dots:
        if name in (".by", ".keep", ".before", ".after"):
            raise NotSupported("mutate(%s =)" % name)
        col = column_name(name, e)
        if made is not None:
            made.append([col])
        parts = []
        if not groups:
            # (no groups, no rows: the value on no rows gives the column's type, as dplyr evaluates it)
            v = evaluate(sess, Mask([(k, take(full[k], [])) for k in order], 0, full, names), e, verb, call, name)
            if name is None and is_df(v):
                new = spliced(v, 0, "mutate")
                if made is not None:
                    made[-1] = [k for k, _ in new]
                for k, c in new:
                    full[k] = _empty_of(c)
                    if k not in order:
                        order.append(k)
                        places.setdefault(k)
                continue
            if v is NULL:
                parts = None
            else:
                v = _plain(v, "mutate()")
                if len(v.data) > 1:
                    raise argument_error(sess, call, verb, argument_text(name, e), None, "\nCaused by error:\n! `%s` "
                                         "must be size 0 or 1, not %d." % (col, len(v.data)))
                full[col] = _empty_of(v)
                if col not in order:
                    order.append(col)
                    places.setdefault(col)
                continue
        nulls, frames = [], []
        plan = planned(name, e)
        masks = {}

        def value(i):
            label, rows = groups[i]
            mask = masks.get(i)
            if mask is None:
                mask = Mask([(k, take(full[k], rows)) for k in order], len(rows), full, names)
                if plan is not None:
                    masks[i] = mask
            v = evaluate(sess, mask, e, verb, call, name, group=label)
            return spliced(v, len(rows), "mutate") if name is None and is_df(v) else v
        for (label, rows), v in zip(groups, in_groups(len(groups), plan, value)):
            if isinstance(v, list):
                frames.append(v)
                continue
            if v is NULL:
                nulls.append(label)
                continue
            v = _plain(v, "mutate()")
            if len(v.data) not in (1, len(rows)):
                raise NotSupported("a mutate() value whose length is neither the group's size nor one")
            parts.append(v)
        if frames:
            if nulls or parts or any([k for k, _ in f] != [k for k, _ in frames[0]] for f in frames):
                raise NotSupported("mutate() whose groups give different columns")
            if made is not None:
                made[-1] = [k for k, _ in frames[0]]
            for j, (k, _) in enumerate(frames[0]):
                if k in names:
                    raise NotSupported("mutate() of a grouping variable")
                if k not in full:
                    order.append(k)
                    places.setdefault(k)
                full[k] = combine([f[j][1] for f in frames], [rows for _, rows in groups], n)
            continue
        if nulls and parts:
            # (some groups NULL, others a value: dplyr's error, at the first NULL group)
            raise argument_error(sess, call, verb, argument_text(name, e), nulls[0], "\nCaused by error:\n! `%s` must "
                                 "return compatible vectors across groups.\n✖ Can't combine NULL and non NULL results."
                                 % col)
        if nulls:
            parts = None
        if parts is None:
            places.setdefault(col)
            if col in full:
                del full[col]
                order.remove(col)
            continue
        if col not in full:
            order.append(col)
            places.setdefault(col)
        full[col] = combine(parts, [rows for _, rows in groups], n)
    if any(k not in full for k in names):
        raise NotSupported("mutate() removing a grouping variable")
    return regroup(like(data, [(k, full[k]) for k in places if k in full], n), names)


def regroup_like(data, out):
    """A verb's result `out` of grouped `data`, grouped again by data's grouping variables."""
    return regroup(out, group_vars_of(data))


# ---------------------------------------------------------------- group_by(), ungroup(), group_vars()

def group_by_steps(sess, call, args):
    from .attach import _data_and_dots
    data, dots = yield from _data_and_dots(sess, call, args, "group_by")
    add = False
    plain = []
    for name, e in dots:
        if name == ".add":
            v = sess.evaluate(e)
            if not (isinstance(v, RVector) and v.type == "logical" and len(v.data) == 1 and v.data[0] is not None):
                raise NotSupported("group_by(.add =) other than TRUE or FALSE")
            add = v.data[0]
        elif name in (".drop",):
            raise NotSupported("group_by(%s =)" % name)
        else:
            plain.append((name, e))
    names = list(group_vars_of(data)) if add else []
    names, data = _keys(sess, call, data, plain, names, "group_by")
    if ".rows" in names:
        raise RlangError("Column name `.rows` must not be duplicated.\nUse `.name_repair` to specify repair.\n"
                         "Caused by error in `repaired_names()`:\n! Names must be unique.\n✖ These names are "
                         "duplicated:\n  * \".rows\" at locations %d and %d."
                         % (names.index(".rows") + 1, len(names) + 1), call, "tibble")
    return regroup(data, names)


def _no_columns(names, call, verb):
    # (dplyr 1.2.1 marks a single one alone: group-by-columns-not-there)
    lines = "".join("\n%sColumn `%s` is not found." % ("" if len(names) > 1 else "✖ ", k) for k in names)
    return RlangError("Must group by variables found in `.data`." + lines, call, verb)


def _keys(sess, call, data, dots, names, verb):
    """(names, data): the grouping names `dots` add to `names` (a bare column, or a column made as mutate()
    makes it, which a later argument may name), and data with the made columns."""
    from ..values import Sym
    made, plan, gone = [], [], {}
    have = {k for k, _ in columns(data)}

    def symbol(name, e):
        """The name an unnamed argument is, its caller's too, or .data's column."""
        code = e.expr if isinstance(e, Quosure) else e
        return code.name if name is None and isinstance(code, Sym) else pronoun_name(name, e)
    # (beside an argument to compute, a name is computed too, a column or not: group_by(d, k) looks for a column k,
    # group_by(d, v + 1, k) takes a variable k, dplyr 1.2.1)
    computing = any(symbol(name, e) is None for name, e in dots)
    for name, e in dots:
        if name is None and e is NULL:
            # (group_by(d, NULL) groups by nothing)
            continue
        col = symbol(name, e)
        if col is not None and (col in have or not computing):
            # (a column by its name, whatever the caller's variables)
            if col not in have:
                if verb == "count":
                    raise NotSupported("count() by a column the data lacks")
                gone[col] = None
            plan.append(col)
        else:
            plan.append(len(made))
            made.append((name, e))
            have.add(column_name(name, e))
    if gone:
        raise _no_columns(gone, call, verb)
    new = []
    if made:
        from .attach import mutate_columns
        data = mutate_columns(sess, call, data, made, verb, made=new)
    # (an argument's columns: its own, or those of the data frame across() or pick() gave)
    for p in plan:
        for col in [p] if isinstance(p, str) else new[p]:
            if col not in names:
                names.append(col)
    if made:
        # (a column made NULL is no longer there to group by)
        have = {k for k, _ in columns(data)}
        gone = [k for k in names if k not in have]
        if gone:
            if verb == "count":
                raise NotSupported("count() by a column made NULL")
            raise _no_columns(gone, call, verb)
    return names, data


def ungroup_(sess, call, args):
    if not args:
        raise RError('argument "x" is missing, with no default', call)
    if len(args) > 1:
        raise NotSupported("ungroup() of some of the grouping variables")
    x = args[0][1]
    if not is_df(x):
        raise NotSupported("ungroup() of something other than a data frame")
    return regroup(x, []) if classed(x, "grouped_df") else x


def group_vars_(sess, call, args):
    if len(args) != 1 or not is_df(args[0][1]):
        raise NotSupported("group_vars() of something other than a data frame")
    return RVector("character", group_vars_of(args[0][1]))


# ---------------------------------------------------------------- n(), n_distinct()

def n_(sess, call, args):
    if args:
        raise RError("unused argument (%s)" % deparse(args[0][1]), call)
    if not SIZES or SIZES[-1] is None:
        raise RlangError(OUTSIDE, call, "n")
    if SIZES[-1] is CHOOSING:
        # (dplyr 1.2.1 has no group yet then: where-function-of-the-group)
        raise NotSupported("n() in where()'s function")
    return RVector("integer", [SIZES[-1]])


def _distinct_parts(v):
    """(size, [each component's keys]): a vector's own keys, or a matrix's columns (its rows are its values)."""
    dim = (v.attrs or {}).get("dim")
    if dim is None:
        return len(v.data), [_sort_key(v)]
    if len(dim.data) != 2 or v.attrs.get("class") is not None:
        raise NotSupported("n_distinct() of an array")
    nr, nc = dim.data
    keys = _sort_key(RVector(v.type, v.data))
    return nr, [keys[j * nr:(j + 1) * nr] for j in range(nc)]


def n_distinct_(sess, call, args):
    # (vecs: each argument's vectors, with its number)
    vecs, numbers, given = [], [], 0
    na_rm = False
    for name, v in args:
        if name == "na.rm":
            if not (isinstance(v, RVector) and v.type == "logical" and len(v.data) == 1 and v.data[0] is not None):
                raise NotSupported("n_distinct(na.rm =) other than TRUE or FALSE")
            na_rm = v.data[0]
        elif name is None and is_df(v) and all(isinstance(c, RVector) for c in v.data) and v.data:
            # (a data frame's rows: pick()'s)
            given += 1
            vecs += v.data
            numbers += [given] * len(v.data)
        elif name is not None or not isinstance(v, RVector) or is_df(v):
            raise NotSupported("n_distinct() of these arguments")
        else:
            given += 1
            vecs.append(v)
            numbers.append(given)
    if not vecs:
        raise RlangError("`...` is absent, but must be supplied.", call, "n_distinct")
    # (the sizes recycle as vctrs recycles them: one, or the first other size, else vctrs' error)
    sizes = [len(v.data) if not (v.attrs and "dim" in v.attrs) else v.attrs["dim"].data[0] for v in vecs]
    common = None
    for i, sz in enumerate(sizes):
        if sz == 1:
            continue
        if common is None:
            common = i
        elif sz != sizes[common]:
            raise RlangError("Can't recycle `..%d` (size %d) to match `..%d` (size %d)."
                             % (numbers[common], sizes[common], numbers[i], sz), call, "n_distinct")
    size = 1 if common is None else sizes[common]
    width = sum(1 if not (v.attrs and "dim" in v.attrs) else v.attrs["dim"].data[1] for v in vecs)
    with mem.reserve(size, "integer", (size * width, "double"), extra_bytes=size * GROUP_BYTES):
        parts = []
        for v in vecs:
            sz, keys = _distinct_parts(v)
            parts += [(k, sz == 1) for k in keys]
        seen = set()
        for i in range(size):
            key = tuple(k[0] if one else k[i] for k, one in parts)
            if na_rm and any(c[0] != 0 for c in key):
                continue
            seen.add(key)
    return RVector("integer", [len(seen)])


# ---------------------------------------------------------------- summarise()

def _and_list(names):
    """a, a and b, a, b, and c: cli's list of names."""
    if len(names) <= 2:
        return " and ".join(names)
    return ", ".join(names[:-1]) + ", and " + names[-1]


def _wrap_info(text, width):
    """An "ℹ" bullet wrapped as cli wraps it: whole words (a `code` span is one), lines under width, then two
    spaces' indent."""
    words, cur = [], ""
    inside = False
    for ch in text:
        if ch == "`":
            inside = not inside
        if ch == " " and not inside:
            words.append(cur)
            cur = ""
        else:
            cur += ch
    words.append(cur)
    lines, line = [], "ℹ " + words[0]
    for w in words[1:]:
        if len(line) + 1 + len(w) >= width:
            lines.append(line)
            line = "  " + w
        else:
            line += " " + w
    lines.append(line)
    return "\n".join(lines)


def _regroup_message(sess, names, kept):
    width = sess.options["width"]
    by = "c(%s)" % ", ".join(names)
    lines = ["`summarise()` has regrouped the output.",
             _wrap_info("Summaries were computed grouped by %s." % _and_list(names), width),
             _wrap_info("Output is grouped by %s." % _and_list(kept), width),
             _wrap_info('Use `summarise(.groups = "drop_last")` to silence this message.', width),
             _wrap_info("Use `summarise(.by = %s)` for per-operation grouping (`?dplyr::dplyr_by`) instead." % by,
                        width)]
    sess.write_message("\n".join(lines) + "\n")


def summarise_steps(sess, call, args):
    from .attach import _data_and_dots
    data, dots = yield from _data_and_dots(sess, call, args, "summarise")
    names = group_vars_of(data)
    how = None
    exprs = []
    for name, e in dots:
        if name == ".groups":
            v = sess.evaluate(e)
            if not (isinstance(v, RVector) and v.type == "character" and len(v.data) == 1
                    and v.data[0] in ("drop", "drop_last", "keep")):
                raise NotSupported('summarise(.groups =) other than "drop", "drop_last" or "keep"')
            how = v.data[0]
        elif name in (".by",):
            raise NotSupported("summarise(%s =)" % name)
        else:
            exprs.append((name, e))
    cols = columns(data)
    groups = groups_of(data)
    full = dict(cols)
    masks = [Mask([(k, take(c, rows)) for k, c in cols], len(rows), full, names) for _, rows in groups]
    out = []
    # (an argument's wrong size is an error when every argument has run in every group: the first argument's, in its
    # first such group, dplyr 1.2.1)
    failed = None
    if not groups:
        # (no groups: each value on no rows gives its column's type)
        empty = Mask([(k, take(c, [])) for k, c in cols], 0, full, names)
    for name, e in exprs:
        col = column_name(name, e)
        parts, frames = [], []
        if not groups:
            v = evaluate(sess, empty, e, "summarise", call, name)
            if name is None and is_df(v) and nrow_of(v) <= 1:
                for k, c in columns(v):
                    empty.set(k, _plain(c, "summarise()"))
                    full[k] = _empty_of(c)
                    out = _put(out, k, full[k])
                continue
            v = _plain(v, "summarise()")
            if len(v.data) > 1:
                raise RlangError("Can't recycle `%s` (size %d) to size 0." % (col, len(v.data)), call, "summarise")
            empty.set(col, v)
            full[col] = _empty_of(v)
            out = _put(out, col, full[col])
            continue

        plan, wrong = planned(name, e), []

        def value(i):
            label = groups[i][0]
            of_frame = None
            v = evaluate(sess, masks[i], e, "summarise", call, name, group=label)
            if name is None and is_df(v):
                if nrow_of(v) == 1 or not v.data:
                    return columns(v)
                of_frame = columns(v)
                v = RVector("integer", list(range(nrow_of(v))))
            v = _plain(v, "summarise()")
            if len(v.data) != 1:
                err = argument_error(sess, call, "summarise", argument_text(name, e), label, "\nCaused by error:\n! `%s` "
                                     "must be size 1, not %d.\nℹ To return more or less than 1 row per group, use "
                                     "`reframe()`." % (col, len(v.data)))
                wrong.append((0 if plan is None or plan.now is None else plan.now, i, err))
                return [(col, v)] if of_frame is None else of_frame
            return v
        values = in_groups(len(groups), plan, value)
        if wrong:
            # (across()'s columns are looked at one after the other, each in every group)
            failed = failed or min(wrong, key=lambda w: w[:2])[2]
        if failed is not None:
            # (a later argument still runs, and sees what each group gave; as a whole column, the first group's)
            for mask, v in zip(masks, values):
                for k, c in v if isinstance(v, list) else [(col, v)]:
                    mask.set(k, c)
                    full[k] = full[k] if mask is not masks[0] and k in full else c
            continue
        for v in values:
            (frames if isinstance(v, list) else parts).append(v)
        if frames and (parts or any([k for k, _ in f] != [k for k, _ in frames[0]] for f in frames)):
            raise NotSupported("summarise() whose groups give different columns")
        new = [(k, [_plain(f[j][1], "summarise()") for f in frames]) for j, (k, _) in enumerate(frames[0])] if frames else \
            [(col, parts)]
        for col, parts in new:
            made = combine(parts, [[i] for i in range(len(groups))], len(groups))
            # (a later argument sees each group's value as the combined column has it, of the common type)
            for i, mask in enumerate(masks):
                mask.set(col, take(made, [i]))
            full[col] = made
            out = _put(out, col, made)
    if failed is not None:
        raise failed
    firsts = [rows[0] if rows else None for _, rows in groups]
    by_name = dict(cols)
    # (an argument naming a grouping variable replaces that key column in place, as dplyr does)
    made = dict(out)
    keys = [(k, made[k] if k in made else take(by_name[k], firsts)) for k in names]
    result = keys + [(k, c) for k, c in out if k not in names]
    n = len(groups)
    if not names:
        # (one summary row has an automatic row name, even from a one-row frame named "p"; a data frame's values lose
        # their names, a tibble's keep them)
        if not classed(data, "tbl_df"):
            result = [(k, RVector(c.type, c.data, {a: b for a, b in c.attrs.items() if a != "names"} or None)
                       if c.attrs and "names" in c.attrs else c) for k, c in result]
        return like(data, result, n, auto=True) if not classed(data, "tbl_df") else tibble_of(result, n)
    if how is None:
        how = "drop_last"
        if len(names) > 1:
            _regroup_message(sess, names, names[:-1])
    kept = {"drop": [], "drop_last": names[:-1], "keep": names}[how]
    return regroup(tibble_of(result, n), kept)


# ---------------------------------------------------------------- count(), tally()

def _counted(sess, call, data, names, sort, col):
    """A row per group of data by `names`, with their sizes in column `col`, sorted by size if asked."""
    split = split_rows(data, names)
    by_name = dict(columns(data))
    cols = [(k, take(by_name[k], [first for first, _ in split])) for k in names]
    sizes = [len(rows) for _, rows in split]
    order = list(range(len(split)))
    if sort:
        order.sort(key=lambda i: -sizes[i])
    cols = [(k, take(c, order)) for k, c in cols] + [(col, RVector("integer", [sizes[i] for i in order]))]
    if not split and not names:
        cols = [(col, RVector("integer", [0]))]
    return cols, len(cols[0][1].data)


def _count_options(sess, dots, verb):
    sort, col, rest = False, None, []
    for name, e in dots:
        if name == "sort":
            v = sess.evaluate(e)
            if not (isinstance(v, RVector) and v.type == "logical" and len(v.data) == 1 and v.data[0] is not None):
                raise NotSupported("%s(sort =) other than TRUE or FALSE" % verb)
            sort = v.data[0]
        elif name == "name":
            v = sess.evaluate(e)
            if not (isinstance(v, RVector) and v.type == "character" and len(v.data) == 1 and v.data[0]):
                raise NotSupported("%s(name =) other than one name" % verb)
            col = v.data[0]
        elif name in ("wt", ".drop"):
            raise NotSupported("%s(%s =)" % (verb, name))
        else:
            rest.append((name, e))
    return sort, col, rest


def _count_name(sess, col, names, verb):
    """The count column's name: the one given, else n, with n added while a grouping variable has it (saying
    so, as dplyr does)."""
    if col is not None:
        if col in names:
            raise NotSupported("%s() whose count column has a grouping variable's name" % verb)
        return col
    col = "n"
    while col in names:
        col += "n"
    if col != "n":
        sess.write_message("Storing counts in `%s`, as `n` already present in input\n"
                           "ℹ Use `name = \"new_name\"` to pick a new name.\n" % col)
    return col


def _count_result(data, cols, n):
    """A count's table: a tibble, or a data frame of data's class with automatic row names."""
    return tibble_of(cols, n) if classed(data, "tbl_df") else like(data, cols, n, auto=True)


def count_steps(sess, call, args):
    from .attach import _data_and_dots
    data, dots = yield from _data_and_dots(sess, call, args, "count")
    sort, col, rest = _count_options(sess, dots, "count")
    kept = list(group_vars_of(data))
    names, made = _keys(sess, call, data, rest, list(kept), "count")
    if ".rows" in names:
        raise NotSupported("count() by a column named .rows")
    col = _count_name(sess, col, names, "count")
    cols, n = _counted(sess, call, made, names, sort, col)
    # (the result is grouped as data was, though made columns came from an ungrouped evaluation)
    if kept:
        return regroup(tibble_of(cols, n), kept)
    return _count_result(data, cols, n)


def tally_steps(sess, call, args):
    from .attach import _data_and_dots
    data, dots = yield from _data_and_dots(sess, call, args, "tally")
    sort, col, rest = _count_options(sess, dots, "tally")
    if rest:
        raise NotSupported("tally() with these arguments")
    names = group_vars_of(data)
    col = _count_name(sess, col, names, "tally")
    cols, n = _counted(sess, call, data, names, sort, col)
    if names:
        return regroup(tibble_of(cols, n), names[:-1])
    return _count_result(data, cols, n)
