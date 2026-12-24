"""dplyr's smaller verbs (dplyr 1.2.1): distinct(), transmute(), rename(), rename_with(), relocate(), pull(), slice()
and its helpers, and group_keys(), group_size(), group_indices(), n_groups() and group_split(), as black
boxes on R 4.5.3 give them (rill-tests/dplyr/test_13.R)."""

import math
import re

from .. import mem
from ..deparse import deparse
from ..eval import PLAIN, LazyArg, NotSupported, RError
from ..frames import is_df, nrow_of
from ..values import NULL, Lang, RList, RVector, Sym
from . import groups
from .across import call_function, function_of
from .frame import classed, columns, like, take, tibble_of
from .mask import Mask, Quosure, _symbols, evaluate, pronoun_name
from .rlang import RlangError
from .tidyselect import Names, SelectError, _present, positions, select_columns


def _kept(data, cols, n, rows=None):
    """A frame of cols like data, grouped as data is."""
    out = like(data, cols, n, rows)
    keys = groups.group_vars_of(data)
    return groups.regroup(out, keys) if keys else out


def _bare(e):
    """The code of e, a verb's argument, without the environment it may carry."""
    while isinstance(e, Quosure):
        e = e.expr
    return e


def _spread(e):
    """c(x, y) as a selection's arguments."""
    return list(e.args) if isinstance(e, Lang) and isinstance(e.fn, Sym) and e.fn.name == "c" else [(None, e)]


def _flag(sess, e, what):
    v = sess.evaluate(e)
    if not (isinstance(v, RVector) and v.type == "logical" and len(v.data) == 1 and v.data[0] is not None):
        raise NotSupported("%s other than TRUE or FALSE" % what)
    return v.data[0]


def _options(dots, names, fn):
    """({option: expression}, the other arguments)."""
    given, rest = {}, []
    for name, e in dots:
        if name in names:
            given[name] = e
        elif name is not None and name.startswith("."):
            raise NotSupported("%s(%s =)" % (fn, name))
        else:
            rest.append((name, e))
    return given, rest


def _choose(sess, dots, data, call, fn):
    names = Names([k for k, _ in columns(data)], [c for _, c in columns(data)])
    try:
        return names, select_columns(sess, dots, names)
    except SelectError as err:
        raise RlangError(err.message, call, fn)


def _data_and_dots(sess, call, args, verb):
    """attach.py's; a frame with a column name twice is refused (slice()'s and transmute()'s own error comes first):
    these take columns by their names."""
    from . import attach
    data, dots = yield from attach._data_and_dots(sess, call, args, verb)
    names = data.attrs["names"].data
    if len(set(names)) != len(names):
        raise NotSupported("%s() of a data frame with a column name twice" % verb)
    return data, dots


def _null(e):
    e = _bare(e)
    return e is NULL or isinstance(e, Sym) and e.name == "NULL"


def _duplicates(names, call, fn):
    """vctrs' error for a frame that would have a name twice."""
    twice = [k for i, k in enumerate(names) if k in names[:i] and k not in names[:i][names.index(k) + 1:]]
    if not twice:
        return
    at = [i + 1 for i, k in enumerate(names) if k == twice[0]]
    if len(twice) > 1 or len(at) > 2:
        raise NotSupported("%s() giving several columns one name" % fn)
    raise RlangError("Names must be unique.\n✖ These names are duplicated:\n  * \"%s\" at locations %d and %d."
                     % (twice[0], at[0], at[1]), call, fn)


# ---------------------------------------------------------------- distinct(), transmute()

def distinct_(sess, call, args):
    from .attach import mutate_columns
    data, dots = yield from _data_and_dots(sess, call, args, "distinct")
    given, dots = _options(dots, (".keep_all",), "distinct")
    keep_all = _flag(sess, given[".keep_all"], "distinct(.keep_all =)") if ".keep_all" in given else False
    keys = groups.group_vars_of(data)
    have = [k for k, _ in columns(data)]
    if any(name is None and _null(e) for name, e in dots):
        raise NotSupported("distinct() by NULL")
    out, chosen = data, [] if dots else have
    # (the arguments that name a column, bare or by .data; beside one to compute, a name that is no column is computed
    # too, as group_by() does)
    plain = [None if name is not None else _bare(e).name if isinstance(_bare(e), Sym) else pronoun_name(None, e)
             for name, e in dots]
    lost = [] if None in plain else [k for k in plain if k not in have]
    if lost:
        raise RlangError("Must use existing variables." + "".join("\n✖ `%s` not found in `.data`." % k for k in dict.fromkeys(lost)),
                         call, "distinct")
    if dots:
        there = set(have)
        for i, (name, _) in enumerate(dots):
            if plain[i] not in there:
                plain[i] = None
                there.add(name)
        made = []
        if None in plain:
            # (computed on the whole data, grouped or not)
            out = groups.regroup(data, []) if keys else data
            out = mutate_columns(sess, call, out, [d for d, p in zip(dots, plain) if p is None], "distinct", made=made)
        made = iter(made)
        for p in plain:
            for k in [p] if p is not None else next(made):
                if k not in chosen:
                    chosen.append(k)
        chosen = [k for k in keys if k not in chosen] + chosen
    by_name = dict(columns(out))
    gone = [k for k in keys if k not in by_name]
    if gone:
        raise RlangError("`vars` missing from `data`: %s." % ", ".join("`%s`" % k for k in gone), call, "distinct")
    gone = [k for k in chosen if k not in by_name]
    if gone:
        raise RlangError("Must use existing variables." + "".join("\n✖ `%s` not found in `.data`." % k for k in gone),
                         call, "distinct")
    n = nrow_of(out)
    if any(not isinstance(by_name[k], RVector) for k in chosen):
        raise NotSupported("distinct() by a list column")
    with mem.reserve(n, "integer", (n * (len(chosen) + 1), "double"), extra_bytes=n * groups.GROUP_BYTES):
        seen, rows = set(), []
        parts = [groups._sort_key(by_name[k]) for k in chosen]
        for i in range(n if chosen else min(n, 1)):
            key = tuple(p[i] for p in parts)
            if key not in seen:
                seen.add(key)
                rows.append(i)
    names = [k for k, _ in columns(out)] if keep_all else chosen
    result = like(data, [(k, take(by_name[k], rows)) for k in names], len(rows), rows)
    return groups.regroup(result, keys) if keys else result


def transmute_(sess, call, args):
    from .attach import _Held, mutate_columns
    if not args:
        raise NotSupported("transmute() without a data frame")
    data, dots = yield from _data_and_dots(sess, call, args, "mutate")
    for name, _ in dots:
        if name in (".keep", ".before", ".after"):
            raise RlangError("The `%s` argument is not supported." % name, call, "transmute")
        if name == ".by":
            raise NotSupported("transmute(.by =)")
    keys = groups.group_vars_of(data)
    made = []
    if keys:
        # (a grouping variable named by itself keeps its place among the results)
        dots = [(name, _bare(e) if name is None and getattr(_bare(e), "name", None) in keys else e) for name, e in dots]
        plain = [name is None and isinstance(e, Sym) and e.name in keys for name, e in dots]
        out = groups.grouped_mutate(sess, call, data, [d for d, p in zip(dots, plain) if not p], "transmute", made)
        rest = iter(made)
        made = [[e.name] if p else next(rest) for (_, e), p in zip(dots, plain)]
    else:
        with _Held() as hold:
            out = mutate_columns(sess, call, data, dots, "transmute", hold, made)
    by_name = dict(columns(out))
    chosen = []
    for cols in made:
        for k in cols:
            if k in by_name and k not in chosen:
                chosen.append(k)
    chosen = [k for k in keys if k not in chosen] + chosen
    return _kept(data, [(k, by_name[k]) for k in chosen], nrow_of(data))


# ---------------------------------------------------------------- rename(), rename_with(), relocate(), pull()

def rename_(sess, call, args):
    data, dots = yield from _data_and_dots(sess, call, args, "rename")
    if any(name is None for name, _ in dots):
        if all(name is None and isinstance(_bare(e), Sym) for name, e in dots):
            have = [k for k, _ in columns(data)]
            for _, e in dots:
                if _bare(e).name not in have:
                    raise RlangError("Can't rename columns that don't exist.\n✖ Column `%s` doesn't exist." % _bare(e).name,
                                     call, "rename")
            raise RlangError("All renaming inputs must be named.", call, "rename")
        raise NotSupported("rename() of these arguments")
    names = [k for k, _ in columns(data)]
    _reserved([name for name, _ in dots], call, "rename")
    if len({name for name, _ in dots}) != len(dots):
        raise NotSupported("rename() giving two columns one name")
    new = list(names)
    view = Names(names, [c for _, c in columns(data)])
    for name, e in dots:
        try:
            at = _present(positions(sess, e, view), len(names))
        except SelectError as err:
            if err.message.startswith("Can't select columns that don't exist."):
                err.message = err.message.replace("Can't select", "Can't rename", 1)
            elif err.message.startswith("Can't select columns with "):
                err.message = err.message.replace("Can't select", "Can't rename", 1)
            elif err.message.startswith("Can't select columns past the end."):
                if len(dots) > 1:
                    # (R's one error names every such position)
                    raise NotSupported("rename() of several columns, one past the end")
                err.message = err.message.replace("Can't select columns past the end.",
                                                  "Can't rename columns that don't exist.", 1)
            raise RlangError(err.message, call, "rename")
        if len(at) != 1:
            raise NotSupported("rename() of several columns at once")
        new[at[0]] = name
    return _renamed(data, names, new, call, "rename")


def _reserved(names, call, fn):
    """rlang's error for new names of the form ... or ..1."""
    bad = "".join('\n  * "%s" at location %d.' % (k, i + 1) for i, k in enumerate(names)
                  if k is not None and re.fullmatch(r"\.\.(\.|[0-9]+)", k))
    if bad:
        raise RlangError("Names can't be of the form `...` or `..j`.\n✖ These names are invalid:" + bad, call, fn)


def _renamed(data, old, new, call, fn):
    _duplicates(new, call, fn)
    if any(k in ("", None) for k in new):
        raise NotSupported("%s() to an empty name" % fn)
    out = like(data, list(zip(new, [c for _, c in columns(data)])), nrow_of(data))
    keys = groups.group_vars_of(data)
    return groups.regroup(out, [new[old.index(k)] for k in keys]) if keys else out


def rename_with_(sess, call, args):
    data, dots = yield from _data_and_dots(sess, call, args, "rename_with")
    given, rest = {}, []
    for name, e in dots:
        if name in (".fn", ".cols"):
            given[name] = e
        elif name is None:
            rest.append(e)
        else:
            raise NotSupported("rename_with() with arguments for its function")
    free = [k for k in (".fn", ".cols") if k not in given]
    if len(rest) > len(free) or ".fn" not in given and not rest:
        raise NotSupported("rename_with() with these arguments")
    given.update(zip(free, rest))
    names = [k for k, _ in columns(data)]
    at = list(range(len(names)))
    if ".cols" in given:
        e = given[".cols"]
        _, chosen = _choose(sess, _spread(e), data, call, "rename_with")
        if any(k != names[i] for k, i in chosen):
            raise RlangError("Can't rename variables in this context.", call, "rename_with")
        at = [i for _, i in chosen]
    fn = given[".fn"]
    if isinstance(fn, Quosure):
        raise NotSupported("rename_with() of a forwarded function")
    f = function_of(sess, fn, sess.frame)
    v = call_function(sess, f, [RVector("character", [names[i] for i in at])], known=False)
    if not isinstance(v, RVector) or v.type != "character":
        kind = {"integer": "an integer", "double": "a double", "logical": "a logical"}.get(getattr(v, "type", None))
        if not isinstance(v, RVector) or v.attrs or kind is None or len(v.data) < 2:
            raise NotSupported("rename_with() whose function gives something other than strings")
        raise RlangError("`.fn` must return a character vector, not %s vector." % kind, call, "rename_with")
    if len(v.data) != len(at):
        raise RlangError("`.fn` must return a vector of length %d, not %d." % (len(at), len(v.data)), call, "rename_with")
    _reserved(v.data, call, "rename_with")
    new = list(names)
    for i, k in zip(at, v.data):
        new[i] = k
    return _renamed(data, names, new, call, "rename_with")


def relocate_(sess, call, args):
    data, dots = yield from _data_and_dots(sess, call, args, "relocate")
    given, dots = _options(dots, (".before", ".after"), "relocate")
    given = {k: e for k, e in given.items() if not _null(e)}
    if len(given) == 2:
        raise RlangError("Can't supply both `.before` and `.after`.", call, "relocate")
    names, chosen = _choose(sess, dots, data, call, "relocate")
    cols = [c for _, c in columns(data)]
    moved = [i for _, i in chosen]
    if len(set(moved)) != len(moved):
        raise NotSupported("relocate() of a column twice")
    where = 0
    for side, e in given.items():
        at = [i for _, i in _choose(sess, _spread(e), data, call, "relocate")[1]]
        if not at:
            raise NotSupported("relocate(%s =) of no column" % side)
        # (the columns that stay on the left of the place)
        where = min(at) if side == ".before" else max(at) + 1
    renamed = {i: k for k, i in chosen}
    left = [i for i in range(len(names)) if i < where and i not in renamed]
    right = [i for i in range(len(names)) if i >= where and i not in renamed]
    order = left + moved + right
    new = [renamed.get(i, names[i]) for i in order]
    if len(set(new)) != len(new):
        raise NotSupported("relocate() giving two columns one name")
    out = like(data, [(k, cols[i]) for k, i in zip(new, order)], nrow_of(data))
    keys = groups.group_vars_of(data)
    return groups.regroup(out, [renamed.get(names.index(k), k) for k in keys]) if keys else out


def _one_column(sess, e, data, call):
    """The position of the column e names for pull(): a column's name, a string or a position (negative: from the
    end), or a variable that holds one.  A column's name in a negative one is its position."""
    names = [k for k, _ in columns(data)]
    code = _bare(e)
    if isinstance(code, Sym):
        if code.name in names:
            return names.index(code.name)
        try:
            v = sess.evaluate(e)
        except RError:
            raise NotSupported("pull() of a name that is neither a column nor a variable")
    elif isinstance(code, RVector):
        v = code
    elif isinstance(code, Lang) and isinstance(code.fn, Sym) and code.fn.name == "-" and len(code.args) == 1:
        v = evaluate(sess, Mask([(k, RVector("integer", [i + 1])) for i, k in enumerate(names)], 1), e, "pull", call)
    else:
        raise NotSupported("pull() of this expression")
    if not (isinstance(v, RVector) and len(v.data) == 1 and not v.attrs and v.data[0] is not None):
        raise NotSupported("pull() of something other than one name or position")
    k, n = v.data[0], len(names)
    if v.type == "character":
        if k not in names:
            raise RlangError("Can't extract columns that don't exist.\n✖ Column `%s` doesn't exist." % k, call, "pull")
        return names.index(k)
    if v.type not in ("integer", "double") or not (0 < abs(k) <= 2147483647) or k != math.trunc(k):
        raise NotSupported("pull() at this position")
    if abs(k) > n:
        raise RlangError("Can't extract columns past the end.\nℹ Location %d doesn't exist.\nℹ There %s only %d column%s."
                         % (abs(k), "is" if n == 1 else "are", n, "" if n == 1 else "s"), call, "pull")
    return int(k) - 1 if k > 0 else n + int(k)


def pull_(sess, call, args):
    data, dots = yield from _data_and_dots(sess, call, args, "pull")
    given = {k: e for k, e in dots if k in ("var", "name")}
    rest = [e for k, e in dots if k is None]
    free = [k for k in ("var", "name") if k not in given]
    if len(rest) > len(free) or len(rest) + len(given) != len(dots):
        raise NotSupported("pull() with these arguments")
    given.update(zip(free, rest))
    cols = columns(data)
    if not cols:
        raise NotSupported("pull() of a frame without columns")
    v = cols[_one_column(sess, given["var"], data, call) if "var" in given else len(cols) - 1][1]
    if "name" not in given:
        return v
    names = cols[_one_column(sess, given["name"], data, call)][1]
    if not isinstance(v, RVector) or not isinstance(names, RVector) or names.type != "character" or names.attrs:
        raise NotSupported("pull(name =) of these columns")
    return RVector(v.type, v.data, {**(v.attrs or {}), "names": RVector("character", list(names.data))})


# ---------------------------------------------------------------- slice()

def _sliced(data, pick):
    """data's rows that pick(label, rows, mask) gives of each group (positions among its rows)."""
    cols = columns(data)
    keys = groups.group_vars_of(data)
    n = nrow_of(data)
    out = []
    for label, rows in (groups.groups_of(data) or [(None, [])]) if keys else [(None, list(range(n)))]:
        mask = Mask([(k, take(c, rows)) for k, c in cols] if keys else cols, len(rows), dict(cols), keys)
        out += [rows[i] for i in pick(label, rows, mask)]
    if keys:
        # (the groups' rows go back to the data's order; a row taken twice stays together)
        at = {r: i for i, r in enumerate(out)}
        if len(at) != len(out):
            raise NotSupported("slice() taking a row twice in a grouped frame")
    count = [(len(out), c.type if isinstance(c, RVector) else "list") for _, c in cols]
    with mem.reserve(len(out), "integer", *count):
        if keys or _named_rows(data) and len(set(out)) != len(out):
            if not keys:
                raise NotSupported("slice() taking a named row twice")
        result = like(data, [(k, take(c, out)) for k, c in cols], len(out), out)
        return groups.regroup(result, keys) if keys else result


def _named_rows(data):
    rn = data.attrs["row.names"]
    return isinstance(rn, RVector) and rn.type == "character"


def slice_(sess, call, args):
    data, dots = yield from _data_and_dots(sess, call, args, "slice")
    given, dots = _options(dots, (), "slice")
    if any(name is not None for name, _ in dots):
        raise NotSupported("slice() with these arguments")
    if len(dots) > 1 and any(_symbols(e) & {"<-", "=", "assign", "for"} for _, e in dots):
        # (what one assigns, the next one reads: dplyr 1.2.1, a <- 3; slice(d, { a <- 2; 1 }, a) takes rows 1 and 2)
        raise NotSupported("slice() of several arguments, one with an assignment")

    def pick(label, rows, mask):
        if not dots:
            return []
        given = []
        for _, e in dots:
            v = evaluate(sess, mask, e, "slice", call, None, group=label)
            if not (isinstance(v, RVector) and v.type in ("integer", "double") and not set(v.attrs or ()) - {"names"}):
                raise NotSupported("slice() by something other than whole numbers")
            given += v.data
        at = [x for x in given if x is not None and x == x]
        if any(abs(x) > 2147483647 for x in at):
            raise NotSupported("slice() by a number past the integer range")
        if any(x != math.trunc(x) for x in at):
            raise NotSupported("slice() by a number that isn't whole")
        n = len(rows)
        if any(x < 0 for x in at):
            if any(x > 0 for x in at) or len(at) != len(given):
                raise NotSupported("slice() by negative and other positions")
            out = {-int(x) - 1 for x in at}
            return [i for i in range(n) if i not in out]
        return [int(x) - 1 for x in at if 1 <= x <= n]
    return _sliced(data, pick)


def _count_of(sess, given, fn, call):
    """The number of rows of a group of size n that n = or prop = asks for."""
    if "n" in given and "prop" in given:
        raise NotSupported("%s() with n and prop" % fn)
    which = "prop" if "prop" in given else "n"
    try:
        v = sess.evaluate(given[which]) if which in given else RVector("double", [1.0])
    except RlangError:
        raise NotSupported("%s(%s =) that fails in dplyr" % (fn, which))
    except RError as err:
        if re.match("object '.*' not found$", err.message):
            raise RlangError("`%s` must be a constant.\nCaused by error:\n! %s" % (which, err.message), call, fn)
        raise NotSupported("%s(%s =) that fails" % (fn, which))
    if not (isinstance(v, RVector) and v.type in ("integer", "double") and len(v.data) == 1 and not v.attrs
            and v.data[0] is not None and (v.data[0] >= 0 or which == "n")):
        raise NotSupported("%s(%s =) other than one number" % (fn, which))
    x = v.data[0]
    if x != x:
        raise RlangError("`n` must be a round number, not `NaN`.", call, fn)
    if abs(x) == math.inf:
        return (lambda n: n) if x > 0 else (lambda n: 0)
    # (dplyr 1.2.1 takes 2^52 as round, and no larger number)
    if which == "n" and (x != math.trunc(x) or abs(x) > 2 ** 52):
        text = "%g" % x
        if float(text) != x and x == math.trunc(x):
            text = deparse(v)
        if float(text) != x or abs(x) < 0.001:
            # (how rlang shortens a longer one isn't known)
            raise NotSupported("%s(n =) of this number" % fn)
        raise RlangError("`n` must be a round number, not the number %s." % text, call, fn)
    if x < 0:
        # (all but so many)
        return lambda n: max(n + int(x), 0)
    return (lambda n: min(n, int(x))) if which == "n" else (
        lambda n: n if x >= 1 else math.floor(x * n))


def _slice_end(fn, tail):
    def run(sess, call, args):
        data, dots = yield from _data_and_dots(sess, call, args, fn)
        given, dots = _options(dots, ("n", "prop"), fn)
        if dots:
            raise NotSupported("%s() with these arguments" % fn)
        size = _count_of(sess, given, fn, call)
        return _sliced(data, lambda label, rows, mask: range(len(rows) - size(len(rows)), len(rows)) if tail
                       else range(size(len(rows))))
    return run


def _slice_extreme(fn, largest):
    def run(sess, call, args):
        data, dots = yield from _data_and_dots(sess, call, args, fn)
        given, dots = _options(dots, ("order_by", "n", "prop", "with_ties", "na_rm"), fn)
        if "order_by" not in given and dots and dots[0][0] is None:
            given["order_by"] = dots.pop(0)[1]
        if dots or "order_by" not in given:
            raise NotSupported("%s() with these arguments" % fn)
        # (evaluated in this order: dplyr 1.2.1, test_13.R)
        ties = _flag(sess, given["with_ties"], fn + "(with_ties =)") if "with_ties" in given else True
        na_rm = _flag(sess, given["na_rm"], fn + "(na_rm =)") if "na_rm" in given else False
        size = _count_of(sess, given, fn, call)

        def pick(label, rows, mask):
            n = len(rows)
            try:
                v = evaluate(sess, mask, given["order_by"], fn, call, "order_by", group=label)
            except RlangError as err:
                # (its errors name no argument)
                m = re.match("ℹ In argument: (?:(?!\nℹ In group|\nCaused by).)*", err.message, re.S)
                if m:
                    err.message = "Can't compute indices." + err.message[m.end():]
                raise
            if not isinstance(v, RVector) or v.type == "character" or len(v.data) != n or v.attrs and "dim" in v.attrs:
                raise NotSupported("%s() by something other than numbers of the data's length" % fn)
            keys = groups._sort_key(v)
            good = sorted((i for i in range(n) if keys[i][0] == 0), key=lambda i: keys[i], reverse=largest)
            # (missing values come last, in either order)
            bad = [] if na_rm else [i for i in range(n) if keys[i][0] != 0]
            if largest:
                # (rows that tie keep the data's order)
                good.sort(key=lambda i: keys[i][1], reverse=True)
            order, k = good + bad, size(n)
            out = order[:k]
            if ties and out and len(out) == k:
                last = keys[out[-1]]
                same = (lambda i: keys[i][0] != 0) if last[0] != 0 else (lambda i: keys[i] == last)
                out += [i for i in order[k:] if same(i)]
            return out
        return _sliced(data, pick)
    return run


# ---------------------------------------------------------------- the groups

def _of_groups(fn, value, first=".tbl", extra=()):
    """fn(x) for a grouped frame, x also by the name first; fn(x, g), which groups x first, is refused before g is
    evaluated."""
    def run(sess, call, args):
        if first == "x" and len(args) == 1 and args[0][0] not in (None, "x"):
            raise RError("unused argument (%s = %s)" % (args[0][0], deparse(args[0][1].expr)), call)
        if len(args) == 3 and args[1][0] == args[2][0] in extra:
            raise RError('formal argument "%s" matched by multiple actual arguments' % args[1][0], call)
        if not args or args[0][0] not in (None, first) or any(name not in extra for name, _ in args[1:]) or len(args) > 2:
            raise NotSupported("%s() with these arguments" % fn)
        values = []
        for _, a in args:
            values.append((yield a.expr) if isinstance(a, LazyArg) else a)
        if not is_df(values[0]):
            raise NotSupported("%s() of something other than a data frame" % fn)
        return value(*values)
    return run


def _group_keys(x):
    keys = groups.group_vars_of(x)
    if not keys:
        return like(x, [], 1, auto=True) if not classed(x, "tbl_df") else tibble_of([], 1)
    firsts = [first for first, _ in groups.split_rows(x, keys)]
    cols = dict(columns(x))
    return tibble_of([(k, take(cols[k], firsts)) for k in keys], len(firsts))


def _rows_by_group(x):
    keys = groups.group_vars_of(x)
    return [rows for _, rows in groups.split_rows(x, keys)] if keys else [list(range(nrow_of(x)))]


def _group_indices(x):
    out = [None] * nrow_of(x)
    for i, rows in enumerate(_rows_by_group(x)):
        for r in rows:
            out[r] = i + 1
    return RVector("integer", out)


def _group_split(x, v=None):
    """A vctrs list_of: the groups' tibbles, with the class and prototype R gives it."""
    keep = True
    if v is not None:
        if not (isinstance(v, RVector) and v.type == "logical" and len(v.data) == 1 and v.data[0] is not None):
            raise NotSupported("group_split(.keep =) other than TRUE or FALSE")
        keep = v.data[0]
    keys = [] if keep else groups.group_vars_of(x)
    cols = [(k, c) for k, c in columns(x) if k not in keys]
    parts = [tibble_of([(k, take(c, rows)) for k, c in cols], len(rows)) for rows in _rows_by_group(x)]
    return RList(parts, {"ptype": tibble_of([(k, take(c, [])) for k, c in cols], 0),
                         "class": RVector("character", ["vctrs_list_of", "vctrs_vctr", "list"])})


def element_of_list(sess, call, args):
    """x[[i]] and x$name of group_split()'s list, which has no names."""
    x = args[0][1]
    i = args[1][1] if call.fn.name == "[[" and len(args) == 2 else None
    if call.fn.name == "$" or isinstance(i, RVector) and i.type == "character" and len(i.data) == 1:
        raise RError("Corrupt x: no names", PLAIN)
    if not (isinstance(i, RVector) and i.type in ("integer", "double") and len(i.data) == 1 and
            i.data[0] is not None and i.data[0] == i.data[0]):
        raise NotSupported("[[ of group_split()'s result by this subscript")
    if not 1 <= i.data[0] < len(x.data) + 1:
        raise RError("Invalid index: out of bounds", PLAIN)
    return x.data[int(i.data[0]) - 1]


VERBS = {
    "distinct": distinct_, "transmute": transmute_, "rename": rename_, "rename_with": rename_with_,
    "relocate": relocate_, "pull": pull_, "slice": slice_,
    "slice_head": _slice_end("slice_head", False), "slice_tail": _slice_end("slice_tail", True),
    "slice_min": _slice_extreme("slice_min", False), "slice_max": _slice_extreme("slice_max", True),
    "group_keys": _of_groups("group_keys", _group_keys),
    "group_size": _of_groups("group_size", lambda x: RVector("integer", [len(r) for r in _rows_by_group(x)]), "x"),
    "n_groups": _of_groups("n_groups", lambda x: RVector("integer", [len(_rows_by_group(x))]), "x"),
    "group_indices": _of_groups("group_indices", _group_indices, ".data"),
    "group_split": _of_groups("group_split", _group_split, extra=(".keep",)),
}
