"""Grouping (design/rill.md §4), in rill-group: imported at its first call.  split, unsplit, tapply, by, ave, rowsum,
interaction, relevel, `levels<-` and addNA, what a factor means to c() and to the comparisons, and the arrays of one
dimension that tapply() and by() make.  What each returns, warns and refuses is R 4.5.3's, a black box
(rill-tests/group/); what hasn't been checked against it is refused.

The grouping values are factors, or become factors as factor() makes them; a row whose group is missing belongs to
none.  The rows are dealt to their groups in one pass, so the work is linear in the data whatever the number of
groups, and a group's values share the factor levels and classes of the ones they came from.

These are closures in R, which ask for their arguments one by one: each argument reaches the builtin as a promise
(eval.CALLBACK_DOTS) and is forced under the frames R forces it under, which an error in it names
(split(1:3, stop("g")) is "Error in split.default(1:3, stop("g")) : g").
"""

from . import mem
from .apply import FUN_ARGS, FUN_CALL, _args, _force, _invoke, _target, vector_expr, written_name
from .eval import PLAIN, Callback, NotSupported, RError, _aliased, argument_expr, is_plain, method_call, plain_call
from .factors import droplevels, is_factor, labels_of, levels_of, make
from .frames import class_last, is_df, make_df, nrow_of
from .lists import RANK, names_of
from .mkfactor import factor
from .values import MISSING, NULL, Lang, RBuiltin, RClosure, RExpr, RList, RVector, Sym, chr_, has_class, int_, lgl, sym

# a list object's own bytes and its growth beyond its slots, for a list per group
GROUP_BYTES = 96
# the most characters' bytes (UCS-4) of a string built from others
CHAR_BYTES = 4
# (the call ave() and by() make of FUN: only its name is read, on a "Calls:" line)
CALL_OF_FUN = plain_call("FUN")
# (what by() passes FUN, for a data frame and for a vector, for the labels cbind(), rbind() and data.frame() make of it)
BY_ARGS = {True: Lang(sym("["), [(None, sym("data")), (None, sym("x")), (None, MISSING), ("drop", lgl([False]))]),
           False: Lang(sym("["), [(None, sym("dd")), (None, sym("x")), (None, MISSING)])}


INT_MAX = 2147483647  # R's .Machine$integer.max, 2^31 - 1


class _Run:
    """One call of a grouping builtin: the frames what it evaluates runs under, and the errors it raises."""
    __slots__ = ("sess", "call", "name", "callback")

    def __init__(self, sess, call, name, steps):
        self.sess, self.call, self.name = sess, call, name
        self.callback = Callback(None, frame_call=call, frame_names=(name,))
        self.callback.steps = steps(self)

    def names(self, *inner):
        return (*_aliased(self.call, (self.name,)), *inner)

    def method(self, name):
        """The call of the method R dispatches this one to, named in its errors."""
        return method_call(self.call, name)

    def under(self, call, *inner):
        return _Under(self, call, inner)

    def error(self, message, call, *inner):
        if call is self.call and self.names() == ("<Anonymous>",):
            # (called by its value: R's header begins with the function's own text)
            raise NotSupported("this error of a function called by its value")
        err = RError(message, _values_shown(call))
        err.frames = list(self.names(*inner))
        return err


def _values_shown(call):
    """call with the vectors do.call() passed written out, as R deparses them: split.default(1:3, integer(0))."""
    if is_plain(call):
        return call

    def shown(a):
        e = argument_expr(a)
        if isinstance(e, (RBuiltin, RClosure)):
            raise NotSupported("an error of a call holding a function")
        if not isinstance(e, RVector) or len(e.data) == 1 and not e.attrs or e is a:
            return a
        if not e.data and not e.attrs:
            return Lang(sym("numeric" if e.type == "double" else e.type), [(None, RVector("double", [0.0]))])
        nm = names_of(e)
        if e.attrs and (nm is None or len(e.attrs) > 1) or nm is not None and not all(nm.data):
            raise NotSupported("an error of a call holding this value")
        return vector_expr(e, nm)
    return Lang(call.fn, [(name, shown(a)) for name, a in _written_call(call).args])


def _written_call(call):
    return getattr(call, "shown", None) or call


class _Under:
    """`with run.under(call, *inner):` what the steps yield is evaluated in call, inside the frames inner."""
    __slots__ = ("run", "call", "inner", "held")

    def __init__(self, run, call, inner):
        self.run, self.call, self.inner = run, call, inner

    def __enter__(self):
        cb = self.run.callback
        self.held = cb.frame_call, cb.frame_names
        cb.frame_call, cb.frame_names = self.call, self.run.names(*self.inner)

    def __exit__(self, *exc):
        self.run.callback.frame_call, self.run.callback.frame_names = self.held
        return False


def _builtin(name, steps):
    def start(sess, call, args):
        return _Run(sess, call, name, lambda run: steps(run, args)).callback
    return start


# ---------------------------------------------------------------- arguments

def _truth(v, what):
    """A flag: TRUE or FALSE, or a number read as one."""
    if isinstance(v, RVector) and v.type in ("logical", "integer", "double") and len(v.data) == 1 and not v.attrs \
            and v.data[0] is not None and v.data[0] == v.data[0]:
        return bool(v.data[0])
    raise NotSupported("%s other than TRUE or FALSE" % what)


def _separator(v):
    if isinstance(v, RVector) and v.type == "character" and len(v.data) == 1 and v.data[0] is not None and not v.attrs:
        return v.data[0]
    raise NotSupported("a sep = other than a string")


def _grouping(sess, v, what="grouping"):
    """v as as.factor() makes it: a factor as it is, any other vector as factor() reads it, without its names."""
    if is_factor(v):
        k = len(levels_of(v))
        if v.type != "integer" or any(c is not None and not 1 <= c <= k for c in v.data) or "dim" in v.attrs:
            raise NotSupported("%s by this factor" % what)
        return v
    if v is NULL:
        return make([], [])
    if not isinstance(v, RVector) or (v.attrs and set(v.attrs) != {"names"}):
        raise NotSupported("%s by this kind of value" % what)
    return factor(sess, None, [("x", RVector(v.type, v.data))])


def _is_list(v):
    """A list or a plain data frame of grouping vectors."""
    if not isinstance(v, RList):
        return False
    if v.attrs and set(v.attrs) != {"names"} and not is_df(v):
        raise NotSupported("grouping by this kind of list")
    return True


# ---------------------------------------------------------------- the rows of each group

def _deal_need(n, k):
    """_deal's storage beyond its reservation's result: (temporaries, extra bytes)."""
    return ((n, "integer"), (k, "list")), k * GROUP_BYTES


def _deal(f, n):
    """Rows 0..n-1 dealt to f's levels, f's codes recycled along them: a list of rows for each level."""
    groups = [[] for _ in levels_of(f)]
    codes = f.data
    m = len(codes)
    for i in range(n if m else 0):
        c = codes[i % m]
        if c is not None:
            groups[c - 1].append(i)
    return groups


def _picked(data, rows):
    # (a packed column's rows stay packed: packed.py)
    return data.take(rows) if hasattr(data, "take") else [data[r] for r in rows]


def _kept(v, what):
    """The attributes besides names that each part of v keeps, shared: a factor's levels and class, a Date's class."""
    attrs = v.attrs or {}
    if is_factor(v):
        if set(attrs) <= {"names", "levels", "class"}:
            return {"levels": attrs["levels"], "class": attrs["class"]}
    elif has_class(v, "Date"):
        if set(attrs) <= {"names", "class"} and len(attrs["class"].data) == 1:
            return {"class": attrs["class"]}
    elif set(attrs) <= {"names"} or set(attrs) == {"dim"}:
        return {}
    raise NotSupported("%s of this kind of value" % what)


def _taker(v, what, column=False):
    """(the elements or rows of v, a function giving the part of v at some of them).  column: v is a data frame's
    column, whose names a part drops, a Date's excepted (frames._take)."""
    if is_df(v):
        return nrow_of(v), _frame_taker(v, what)
    names = names_of(v)
    if isinstance(v, RList):
        if v.attrs and set(v.attrs) != {"names"}:
            raise NotSupported("%s of this kind of list" % what)

        def take(rows):
            return RList([v.data[r] for r in rows],
                         None if names is None else {"names": chr_([names.data[r] for r in rows])})
        return len(v.data), take
    if not isinstance(v, RVector):
        raise NotSupported("%s of this kind of value" % what)
    kept = _kept(v, what)
    if column and "class" in kept and "levels" in kept or column and not kept:
        names = None

    def take(rows):
        attrs = {} if names is None else {"names": chr_([names.data[r] for r in rows])}
        attrs.update(kept)
        return RVector(v.type, _picked(v.data, rows), attrs or None)
    return len(v.data), take


def _frame_taker(d, what):
    """d[rows, , drop = FALSE]: every column's rows, under the rows' own row names."""
    if set(d.attrs) != {"names", "class", "row.names"} or list(d.attrs["class"].data) != ["data.frame"]:
        raise NotSupported("%s of this kind of data frame" % what)
    if any(not isinstance(c, RVector) for c in d.data):
        raise NotSupported("%s of a data frame with this kind of column" % what)
    takes = [_taker(c, what, column=True)[1] for c in d.data]
    rn = d.attrs["row.names"]

    def take(rows):
        return RList([t(rows) for t in takes], {
            "names": d.attrs["names"], "row.names": RVector(rn.type, [rn.data[r] for r in rows]), "class": d.attrs["class"]})
    return take


def _take_need(v):
    """The storage of all of v's parts, each element in one: (elements, type) pairs."""
    if is_df(v):
        n = nrow_of(v)
        return [(n, c.type) for c in v.data] + [(n, "character")]
    n = len(v.data)
    return [(n, v.type)] + ([(n, "character")] if names_of(v) is not None else [])


# ---------------------------------------------------------------- interaction

def _missing_dropped(f):
    """f without its NA level, whose elements are missing: split.default()'s drop = TRUE has no such group (R 4.5.3)."""
    levels = levels_of(f)
    if None not in levels:
        return f
    na = levels.index(None) + 1
    return RVector(f.type, [None if c is None or c == na else c - (c > na) for c in f.data],
                   {**f.attrs, "levels": RVector("character", [l for l in levels if l is not None])})


def _unused_dropped(sess, f):
    return droplevels(sess, None, [("x", RVector(f.type, f.data, {k: a for k, a in f.attrs.items() if k != "names"}))])


def _interact(sess, values, drop, sep, lex):
    """interaction() of the vectors in values: the factor of their combined levels, "a.x", the first varying fastest
    (the last with lex); drop leaves out the ones no element has."""
    fs = [_grouping(sess, v) for v in values]
    if not fs:
        raise NotSupported("interaction() of an empty list")
    if len(fs) == 1:
        f = _unused_dropped(sess, fs[0]) if drop else fs[0]
        return make(list(f.data), list(levels_of(f)), has_class(f, "ordered")) if "names" in f.attrs else f
    if any(l is None for f in fs for l in levels_of(f)):
        raise NotSupported("interaction() of a factor with an NA level")
    lengths = [len(f.data) for f in fs]
    n = 0
    if 0 not in lengths:
        # (R combines them from the last back, warning where the lengths at hand don't divide)
        n = lengths[-1]
        for k in reversed(lengths[:-1]):
            if max(n, k) % min(n, k):
                raise NotSupported("interaction() of factors whose lengths aren't multiples of one another")
            n = max(n, k)
    sizes = [len(levels_of(f)) for f in fs]
    total = 1
    for s in sizes:
        total *= s
    chars = sum(max((len(l) for l in levels_of(f)), default=0) for f in fs) + len(sep) * (len(fs) - 1)
    count = min(total, n) if drop else total
    order = list(range(len(fs)))
    if lex:
        order.reverse()
    with mem.reserve(n, "integer", (n, "integer"), (3 * count, "character"), extra_bytes=2 * count * chars * CHAR_BYTES):
        codes = [0] * n
        stride = 1
        for j in order:
            data, m = fs[j].data, lengths[j]
            for i in range(n):
                c = data[i % m]
                if c is None or codes[i] is None:
                    codes[i] = None
                else:
                    codes[i] += (c - 1) * stride
            stride *= sizes[j]
        used = sorted({c for c in codes if c is not None}) if drop else range(total)
        labels = []
        for u in used:
            parts = [None] * len(fs)
            for j in order:
                u, at = divmod(u, sizes[j])
                parts[j] = levels_of(fs[j])[at]
            labels.append(sep.join(parts))
        place = {l: k + 1 for k, l in reversed(list(enumerate(labels)))}
        if len(place) != len(labels):
            # ("a.b" with "c", and "a" with "b.c": one level, at the first's place)
            if drop:
                raise NotSupported("interaction(drop = TRUE) of levels that combine to the same string")
            merged = list(dict.fromkeys(labels))
            place = {l: k + 1 for k, l in enumerate(merged)}
            return make([None if c is None else place[labels[c]] for c in codes], merged)
        if drop:
            at = {u: k + 1 for k, u in enumerate(used)}
            return make([None if c is None else at[c] for c in codes], labels)
        return make([None if c is None else c + 1 for c in codes], labels)


def _interaction(run, args):
    vals, rest = _args(args, ("drop", "sep", "lex.order"))
    given = []
    for _, v in rest:
        given.append((yield from _force(v, run.call)))
    if not given:
        raise run.error("No factors specified", run.call)
    if len(given) == 1 and _is_list(given[0]):
        given = list(given[0].data)
    if len(given) == 1 and has_class(given[0], "ordered"):
        raise NotSupported("interaction() of one ordered factor")
    drop, sep, lex = yield from _interaction_options(run, vals, len(given), run.call, ())
    return _interact(run.sess, given, drop, sep, lex)


def _interaction_options(run, vals, count, call, inner):
    """drop, sep and lex.order, forced in interaction()'s order for count factors: drop, lex.order, sep, the last two
    only for more than one factor.  call, inner: interaction()'s own frame."""
    drop, sep, lex = False, ".", False
    if "drop" in vals:
        with run.under(PLAIN, *inner, "[", "[.factor", "NextMethod"):
            drop = _truth((yield from _force(vals["drop"], run.call)), "drop =")
    if count > 1 and "lex.order" in vals:
        with run.under(call, *inner):
            lex = _truth((yield from _force(vals["lex.order"], run.call)), "lex.order =")
    if count > 1 and "sep" in vals:
        with run.under(PLAIN, *inner, "paste"):
            sep = _separator((yield from _force(vals["sep"], run.call)))
    return drop, sep, lex


# ---------------------------------------------------------------- split and unsplit
# (which arguments are read and in what order, the parts' recycling, types and names, for interaction(), split(),
# unsplit(), by() and ave(): ?split, ?interaction, ?by, ?ave and rill-tests/group/test_5.R)

def _split(run, args):
    vals, rest = _args(args, ("x", "f", "drop", "sep", "lex.order"))
    if rest or "x" not in vals:
        raise NotSupported("split() with these arguments")
    x = yield from _force(vals["x"], run.call)
    frame = is_df(x)
    method = "split.data.frame" if frame else "split.default"
    head = run.method(method)
    if "f" not in vals:
        if frame:
            raise NotSupported("split() of a data frame without f")
        raise run.error('argument "f" is missing, with no default', head, method)
    with run.under(head, method):
        f = yield from _force(vals["f"], run.call)
    inner = (method, "lapply", "split", "split.default") if frame else (method,)
    at = PLAIN if frame else head
    if isinstance(x, RExpr) or isinstance(x, Lang) and x.attrs:
        raise NotSupported("split() of an expression vector or a formula")
    if not isinstance(x, (RVector, RList)):
        raise run.error("first argument must be a vector", at, *inner)
    n, take = _taker(x, "split()")
    if _is_list(f):
        drop, sep, lex = yield from _interaction_options(run, vals, len(f.data), PLAIN,
                                                         (*inner, "interaction"))
        g = _interact(run.sess, list(f.data), drop, sep, lex)
    else:
        g = _grouping(run.sess, f)
        if g is f and "drop" in vals:
            # (R asks for drop only where f is a factor already: split(1:2, 1:2, drop = stop("d")) is no error)
            with run.under(at, *inner):
                if _truth((yield from _force(vals["drop"], run.call)), "split(drop =)"):
                    g = _unused_dropped(run.sess, _missing_dropped(g))
    _check_lengths(run, n, g.data, at, inner)
    names = levels_of(g)
    temporaries, extra = _deal_need(n, len(names))
    # (each part's own attributes, and a data frame's part its list of columns)
    wide = len(x.data) + 1 if frame else 1
    with mem.reserve(len(names), "list", *_take_need(x), *temporaries, (len(names) * wide, "list"),
                     extra_bytes=extra + len(names) * wide * GROUP_BYTES):
        return RList([take(rows) for rows in _deal(g, n)], {"names": chr_(list(names))})


def _check_lengths(run, n, codes, at, inner):
    """split()'s error for no groups to n values, and its warning where the groups aren't recycled whole."""
    m = len(codes)
    if n and not m:
        raise run.error("group length is 0 but data length > 0", at, *inner)
    if n and n % m:
        run.sess.warn("data length is not a multiple of split variable", at)


class _Filled:
    """The vector split()<- fills group by group: each group's values, recycled along its rows, the vector's type
    rising to theirs as it goes (R's x[i] <- value[[j]])."""
    __slots__ = ("run", "type", "data", "inner")

    def __init__(self, run, type, data):
        self.run, self.type, self.data = run, type, data
        self.inner = ("split<-", "split<-.default")

    def put(self, rows, v):
        from .base import coerce
        if v is not NULL and (not isinstance(v, RVector) or (v.attrs and not set(v.attrs) <= {
                "names", "dim", "dimnames", "scaled:center", "scaled:scale"})):
            raise NotSupported("%s() with this kind of result" % self.run.name)
        k = 0 if v is NULL else len(v.data)
        if rows and not k:
            raise self.run.error("replacement has length zero", PLAIN, *self.inner)
        if v is NULL:
            return
        if rows and len(rows) % k:
            self.run.sess.warn("number of items to replace is not a multiple of replacement length", PLAIN)
        if RANK[v.type] > RANK[self.type]:
            self.data = list(coerce(RVector(self.type, self.data), v.type))
            self.type = v.type
        new = v.data if v.type == self.type else coerce(v, self.type)
        for j, r in enumerate(rows):
            self.data[r] = new[j % k]


def _unsplit(run, args):
    vals, rest = _args(args, ("value", "f", "drop"))
    if rest or "value" not in vals or "f" not in vals:
        raise NotSupported("unsplit() with these arguments")
    f = yield from _force(vals["f"], run.call)
    with run.under(PLAIN, "is.data.frame"):
        value = yield from _force(vals["value"], run.call)
    drop = False
    if "drop" in vals and _is_list(f):
        drop, _, _ = yield from _interaction_options(run, {"drop": vals["drop"]}, 1, PLAIN, (
            "split<-", "split<-.default", "split", "split.default", "interaction"))
    elif "drop" in vals and is_factor(f):
        with run.under(PLAIN, "split<-", "split<-.default", "split", "split.default"):
            drop = _truth((yield from _force(vals["drop"], run.call)), "unsplit(drop =)")
    if value is NULL:
        return NULL
    if not isinstance(value, (RVector, RList)) or not value.data or (value.attrs and set(value.attrs) != {"names"}):
        raise NotSupported("unsplit() of this kind of value")
    parts = value.data if isinstance(value, RList) else [RVector(value.type, [e]) for e in value.data]
    if _is_list(f):
        g = _interact(run.sess, list(f.data), drop, ".", False)
        if not len(f.data) or len(g.data) != (nrow_of(f) if is_df(f) else len(f.data[0].data)):
            raise NotSupported("unsplit() by vectors of different lengths")
    else:
        g = _grouping(run.sess, f)
        g = _unused_dropped(run.sess, _missing_dropped(g)) if drop else g
    n = len(g.data)
    temporaries, extra = _deal_need(n, len(levels_of(g)))
    widths = [(2 * n, c.type) for c in parts[0].data] if is_df(parts[0]) else [(2 * n, "character")]
    with mem.reserve(n, "character", *widths, *temporaries, extra_bytes=extra):
        groups = _deal(g, n)
        if is_df(parts[0]):
            return _unsplit_frames(run, parts, groups, n)
        return _unsplit_vectors(run, parts, groups, n)


def _unsplit_vectors(run, parts, groups, n):
    first = parts[0]
    if not isinstance(first, RVector):
        raise NotSupported("unsplit() of this kind of value")
    kept = _kept(first, "unsplit()")
    if "dim" in (first.attrs or {}):
        raise NotSupported("unsplit() of matrices")
    if kept:
        # (factors of the same levels, or Dates: the codes or days put back, the class as it was)
        if any(not isinstance(p, RVector) or names_of(p) is not None or _kept(p, "unsplit()").keys() != kept.keys()
               or any(a.data[:] != kept[k].data[:] for k, a in _kept(p, "unsplit()").items()) for p in parts):
            raise NotSupported("unsplit() of factors with different levels, or of values of different classes")
        parts = [RVector(p.type, p.data) for p in parts]
    out = _Filled(run, first.type, [None] * n)
    for j, rows in enumerate(groups):
        out.put(rows, parts[j % len(parts)])
    attrs = dict(kept)
    if names_of(first) is not None:
        # (R 4.5.3 begins with value[[1]][NA, NA, ...], whose names are all NA, and never sets them again)
        attrs = {"names": chr_([None] * n)}
    return RVector(out.type, out.data, attrs or None)


def _unsplit_frames(run, parts, groups, n):
    first = parts[0]
    names = list(first.attrs["names"].data)
    if len(parts) != len(groups) or any(
            not is_df(p) or list(p.attrs["names"].data) != names or nrow_of(p) != len(rows)
            for p, rows in zip(parts, groups)) or sum(map(len, groups)) != n:
        raise NotSupported("unsplit() of data frames that aren't the groups of these factors")
    for p in parts:
        _frame_taker(p, "unsplit()")
    cols = []
    for j, c in enumerate(first.data):
        if any(p.data[j].type != c.type for p in parts):
            raise NotSupported("unsplit() of data frames whose columns differ in type")
        cols.append(_unsplit_vectors(run, [RVector(p.data[j].type, p.data[j].data,
                                                   _kept(p.data[j], "unsplit()") or None) for p in parts], groups, n))
    rn = _Filled(run, "character", [None] * n)
    for p, rows in zip(parts, groups):
        rn.put(rows, chr_([str(r) for r in p.attrs["row.names"].data]))
    if len(set(rn.data)) != n:
        raise NotSupported("unsplit() of data frames with repeated row names")
    return class_last(make_df(cols, names, chr_(rn.data)))


# ---------------------------------------------------------------- tapply

def _length(v):
    if v is NULL:
        return 0
    if isinstance(v, (RVector, RList)):
        return len(v.data)
    raise NotSupported("a FUN that returns this kind of value")


def _plain_scalar(v):
    """One group's result of length one, as tapply() puts it into its array: "if the return value has a class ... the
    class is discarded" (tapply's page), and so are its names and its dim.  A list gives up its element."""
    if isinstance(v, RList):
        return v
    return RVector(v.type, v.data, {"levels": v.attrs["levels"]} if is_factor(v) else None)


def _index_factor(sess, v):
    """One vector of INDEX as a factor: a matrix is its elements (tapply(m, row(m), sum)), a Date its days, in
    their order and as written ("2024-03-01"), two times of one day alike."""
    attrs = getattr(v, "attrs", None) or {}
    if isinstance(v, RVector) and "dim" in attrs and set(attrs) <= {"dim", "dimnames"}:
        v = RVector(v.type, v.data)
    elif isinstance(v, RVector) and has_class(v, "Date") and set(attrs) <= {"class", "names"} \
            and len(attrs["class"].data) == 1:
        from .dates import text_of, writable
        with mem.reserve(len(v.data), "integer", (2 * len(v.data), "character")):
            days = sorted({d for d in v.data if d is not None and d == d})
            # (R makes a level "NaN" of a day that is NaN)
            if any(d is not None and d != d for d in v.data):
                raise NotSupported("tapply() by dates that are NaN")
            if not all(abs(d) != float("inf") and writable(d) for d in days):
                raise NotSupported("tapply() by dates outside the years a date is written in")
            texts = text_of(RVector(v.type, days, {"class": attrs["class"]}))
            at = {t: k + 1 for k, t in enumerate(dict.fromkeys(texts))}
            place = {d: at[t] for d, t in zip(days, texts)}
            return make([place.get(d) for d in v.data], list(at))
    return _grouping(sess, v)


def _formula_index(sess, f, x):
    """INDEX = ~ a + b: the columns a and b of the data frame X, or global variables where it has none, under their
    names (tapply-formula-with-a-variable)."""
    from .formula import GLOBAL_ENV
    names, found = [], []

    def read(e):
        if isinstance(e, Lang) and isinstance(e.fn, Sym) and e.fn.name == "+" and len(e.args) == 2:
            read(e.args[0][1])
            e = e.args[1][1]
        if not isinstance(e, Sym) or not is_df(x) or e.name in names:
            raise NotSupported("tapply() by this formula")
        columns = list(x.attrs["names"].data)
        v = None
        if e.name in columns:
            v = x.data[columns.index(e.name)]
        elif f.attrs and f.attrs.get(".Environment") is GLOBAL_ENV:
            v = sess.globals.get(e.name)
        if not isinstance(v, RVector):
            raise NotSupported("tapply() by this formula")
        names.append(e.name)
        found.append(v)
    if len(f.args) != 1:
        raise NotSupported("tapply() by a formula with two sides")
    read(f.args[0][1])
    return RList(found, {"names": chr_(names)})


def _cell_codes(run, fs, at):
    """(the number of each element's cell, None where a group is missing; how many cells there are): the first factor's
    level varies fastest, as an array's first index does."""
    total = 1
    for f in fs:
        total *= len(levels_of(f))
    if total > INT_MAX:
        raise run.error("total number of levels >= 2^31", at)
    if len(fs) == 1:
        return fs[0].data, total
    lengths = [len(f.data) for f in fs]
    n = max(lengths) if min(lengths) else 0
    if n and any(n % m for m in lengths):
        raise NotSupported("tapply() by vectors whose lengths don't divide")
    codes, stride = [1] * n, 1
    for f, m in zip(fs, lengths):
        data = f.data
        for i in range(n):
            c = data[i % m]
            codes[i] = None if c is None or codes[i] is None else codes[i] + (c - 1) * stride
        stride *= len(levels_of(f))
    return codes, total


def _cells(run, fs, titles, n, every, each, vals, at):
    """tapply()'s array for n elements in the cells of the factors fs: each(rows) (a generator) gives the value of one
    cell, called for the cells that hold any element, in their order, or for every one.  titles: the dimnames' names,
    or None; vals: simplify and default, if given, asked for after the last call; at: the call an error is in."""
    with mem.reserve(n, "integer", (max((len(f.data) for f in fs), default=0), "integer")):
        codes, total = _cell_codes(run, fs, at)
        _check_lengths(run, n, codes, PLAIN, ("split", "split.default"))
    held = total if every else min(n, total)
    with mem.reserve(total, "list", (n, "integer"), (held, "list"), extra_bytes=held * GROUP_BYTES):
        groups, m = {}, len(codes)
        for i in range(n):
            c = codes[i % m]
            if c is not None:
                groups.setdefault(c - 1, []).append(i)
        cells = range(total) if every else sorted(groups)
        values = []
        for c in cells:
            values.append((yield from each(groups.get(c, []))))
        # (an error in simplify or default itself names no call: tapply-options-stop)
        simplify = True
        if "simplify" in vals:
            with run.under(PLAIN):
                simplify = _truth((yield from _force(vals["simplify"], run.call)), "tapply(simplify =)")
        # (the levels themselves, not copies of them)
        dn = RList([NULL if not levels_of(f) else chr_(list(levels_of(f))) if f.attrs["levels"].attrs
                    else f.attrs["levels"] for f in fs],
                   None if titles is None else {"names": chr_(list(titles))})
        attrs = {"dim": int_([len(levels_of(f)) for f in fs]), "dimnames": dn}
        lengths = [_length(v) for v in values]
        if not simplify or any(k != 1 for k in lengths):
            out = [NULL] * total
            for c, v in zip(cells, values):
                out[c] = v
            return RList(out, attrs)
        default = lgl([None])
        if "default" in vals:
            with run.under(PLAIN):
                default = yield from _force(vals["default"], run.call)
            if not isinstance(default, RVector) or len(default.data) != 1 or is_factor(default):
                raise NotSupported("tapply(default =) other than one value")
        return _filled_array(total, cells, [_plain_scalar(v) for v in values], default, attrs)


def _filled_array(total, cells, values, default, attrs):
    """The results of length one in their cells, the others filled with default: an array of the highest type among the
    results, and then of default's if that is higher; a missing default is the results' own missing value."""
    from .base import coerce
    if any(isinstance(v, RList) for v in values):
        # (one list among them and the result is a list: a list's element, any other value as it is without its class; and
        # no array, but over one factor its levels are the names: rill-tests/group/, tapply-list-results)
        if default.attrs:
            raise NotSupported("tapply() simplifying lists with this default")
        out = [default] * total
        for c, v in zip(cells, values):
            out[c] = v.data[0] if isinstance(v, RList) else RVector(v.type, v.data)
        levels = attrs["dimnames"].data
        return RList(out, {"names": levels[0]} if len(levels) == 1 else None)
    if any(v.attrs for v in values):
        # (factors of the same levels are their codes; R merges the levels of others)
        if not all(v.attrs for v in values) or any(
                v.attrs["levels"] is not values[0].attrs["levels"]
                and v.attrs["levels"].data[:] != values[0].attrs["levels"].data[:] for v in values):
            raise NotSupported("tapply() simplifying factors of different levels")
    types = {v.type for v in values}
    fill = default.data[0]
    # (with no result at all the array is default's own, NaN included)
    missing = bool(types) and (fill is None or fill != fill)
    kind = max(types, key=RANK.__getitem__) if types else default.type
    whole = kind if missing else max(kind, default.type, key=RANK.__getitem__)
    with mem.reserve(total, whole, extra_bytes=mem.text_extra(default, whole) * (total - len(values))
                     + sum(mem.text_extra(v, whole) for v in values)):
        # (a logical beside a number is a number before it is a string: TRUE and 3L with default = "e" are "1" and "3")
        fill = None if missing else coerce(RVector(default.type, [fill]), whole)[0]
        out = [fill] * total
        for c, v in zip(cells, values):
            out[c] = coerce(v if v.type == kind else RVector(kind, coerce(v, kind)), whole)[0]
        return RVector(whole, out, attrs)


def _tapply(run, args):
    """tapply(X, INDEX, FUN, ..., default, simplify): FUN of the elements (or rows) of X in each cell of INDEX.  R asks
    for FUN, INDEX, X, then calls FUN, then asks for simplify and, only for an array of values, default (rill-tests/
    group/, order-of-arguments and tapply-new-order)."""
    vals, extra = _args(args, ("X", "INDEX", "FUN", "default", "simplify"))
    target = None
    if "FUN" in vals:
        fun = yield from _force(vals["FUN"], run.call)
        if fun is not NULL:
            target = yield from _target(run.sess, fun, run.call, vals["FUN"])
    # (FUN is asked for first, then INDEX, which may not be empty, then X: tapply-missing-arguments,
    # tapply-empty-index-without-x)
    index = None
    for name in ("INDEX", "X"):
        if name not in vals or vals[name] is MISSING:
            raise run.error('argument "%s" is missing, with no default' % name, run.call)
        if index is None:
            index = yield from _force(vals["INDEX"], run.call)
            if isinstance(index, RList) and not index.data and _is_list(index):
                raise run.error("'INDEX' is of length zero", run.call)
    x = yield from _force(vals["X"], run.call)
    if isinstance(index, Lang) and isinstance(index.fn, Sym) and index.fn.name == "~":
        index = _formula_index(run.sess, index, x)
    titles = None
    if _is_list(index):
        by = list(index.data)
        if names_of(index) is not None:
            titles = names_of(index).data
            if None in titles:
                raise NotSupported("tapply() by a list with an NA name")
    else:
        by = [index]
    fs = [_index_factor(run.sess, v) for v in by]
    frame = is_df(x)
    if x is not NULL and not isinstance(x, (RVector, RList)):
        raise NotSupported("tapply() of this kind of value")
    # (a data frame or a value with a class is dealt out as split() does it, the groups recycled; for any other
    # value they have to be as long as it is: rill-tests/group/, one-10 and message-122)
    classed = bool(getattr(x, "attrs", None)) and "class" in x.attrs
    if not classed and any(len(f.data) != _length(x) for f in fs):
        raise run.error("arguments must have same length", run.call)
    if target is None:
        with mem.reserve(max(len(f.data) for f in fs), "integer"):
            return int_(list(_cell_codes(run, fs, run.call)[0]))
    if x is NULL:
        raise run.error("first argument must be a vector", PLAIN, "split", "split.default")
    if isinstance(x, RVector) and x.attrs and set(x.attrs) <= {"dim", "dimnames"}:
        # (an array of one dimension is the named vector it is, one of more is its elements)
        if len(x.attrs["dim"].data) == 1 and not one_extent(x):
            raise NotSupported("tapply() of an array of one dimension without names")
        x = without_dim(x) if one_extent(x) else RVector(x.type, x.data)
    n, take = _taker(x, "tapply()")
    if frame and not x.data:
        # (a data frame without columns gives FUN no group, however long the groups are: tapply-no-columns,
        # tapply-no-columns-other-lengths; one vector of missing codes serves every factor)
        lengths = [len(f.data) for f in fs]
        longest = max(lengths) if min(lengths) else 0
        if longest and any(longest % m for m in lengths):
            raise NotSupported("tapply() by vectors whose lengths don't divide")
        _check_lengths(run, n, range(longest), PLAIN, ("split", "split.default"))

    def each(rows):
        part = take(rows)
        with run.under(PLAIN, "lapply"):
            return (yield from _call_fun(target, part, extra))
    empty = frame and not x.data
    with mem.reserve(0, "list", *_take_need(x), extra_bytes=8 * n if empty else 0):
        if empty:
            # (a list of one object: 8 bytes a place)
            missing = [None] * n
            fs = [RVector("integer", missing, f.attrs) for f in fs]
        return (yield from _cells(run, fs, titles, n, frame and not empty, each, vals, run.call))


def _call_fun(target, part, extra):
    return (yield _invoke(target, [(None, part)], extra, FUN_CALL, FUN_ARGS))


# ---------------------------------------------------------------- by

def _index_label(arg):
    """The name by() gives an INDICES that isn't a list: the first line of its deparse."""
    e = argument_expr(arg)
    if e is None:
        raise NotSupported("by() called by this function")
    return e.name if isinstance(e, Sym) else written_name(e)


def _by(run, args):
    vals, extra = _args(args, ("data", "INDICES", "FUN", "simplify"))
    if "data" not in vals or "FUN" not in vals:
        raise NotSupported("by() without data or FUN")
    x = yield from _force(vals["data"], run.call)
    frame = is_df(x)
    method = "by.data.frame" if frame else "by.default"
    head = run.method(method)
    if "INDICES" not in vals:
        raise run.error('argument "INDICES" is missing, with no default', head, method)
    with run.under(head, method):
        index = yield from _force(vals["INDICES"], run.call)
    if not frame:
        if not isinstance(x, RVector) or (x.attrs and "dim" in x.attrs) or has_class(x, "Date"):
            raise NotSupported("by() of this kind of value")
        # (as a data frame's one column, whose names a part drops)
        x = RVector(x.type, x.data, _kept(x, "by()") or None)
    n, take = _taker(x, "by()")
    if _is_list(index):
        by = list(index.data)
        titles = names_of(index).data if names_of(index) is not None else None
        if not by:
            raise NotSupported("by() of an empty list of groups")
    else:
        by, titles = [index], [_index_label(vals["INDICES"])]
    fs = [_grouping(run.sess, v) for v in by]
    if any(len(f.data) != n for f in fs):
        # (R's error names a call that holds its own function's text)
        raise NotSupported("by() with groups of another length than the data")
    written = [BY_ARGS[frame]]
    target = []

    def each(rows):
        if not target:
            f = yield from _force(vals["FUN"], run.call)
            if not isinstance(f, (RClosure, RBuiltin)):
                raise NotSupported("by(FUN =) other than a function")
            target.append(f)
        v = yield _invoke(target[0], [(None, take(rows))], extra, CALL_OF_FUN, written)
        if len(target) == 1:
            target.append(v)
        return v
    with run.under(FUN_CALL, method, "structure", "eval", "eval", "tapply", "lapply", "FUN"):
        with mem.reserve(0, "list", *_take_need(x)):
            out = yield from _cells(run, fs, titles, n, False, each,
                                    {k: v for k, v in vals.items() if k == "simplify"}, PLAIN)
    if len(target) == 2 and isinstance(out, RList) and not any(v is target[1] for v in out.data):
        # (lists of one element, given up for the element: R prints that value without its groups)
        raise NotSupported("by() simplifying lists")
    out.attrs["call"] = run.call
    out.attrs["class"] = chr_(["by"])
    return out


def is_by(v):
    c = v.attrs.get("class") if isinstance(v, (RVector, RList)) and v.attrs else None
    return c is not None and list(c.data) == ["by"]


# the builtins by()'s value may reach, each checked against R 4.5.3
BY_BUILTINS = frozenset(("print", "invisible", "length", "dim", "names", "class", "is.list", "is.null", "[[", "$", "c",
                         "typeof", "sum", "do.call"))


# those an array of one dimension with names (tapply()'s) may reach besides base.ARRAY_BUILTINS: first those that take
# it as the named vector it is, then those that give an array of one dimension again
STRIPPED = frozenset(("[[", "rbind", "cbind", "matrix", "c", "which", "sd", "var", "cumsum", "seq_along", "rank",
                      "range"))
RESHAPED = frozenset(("sort", "head", "tail"))
EXTENT_BUILTINS = STRIPPED | RESHAPED | {
    "[", "list", "round", "cat", "is.na", "paste0", "sprintf", "%in%", "signif", "abs", "sqrt", "log", "exp",
    "quantile", "format", "is.vector", "rep", "Reduce", "attributes", "unlist", "as.list", "[<-", "[[<-", "dimnames<-",
    "prop.table", "proportions"}
# and those a factor with an NA level may reach
NA_LEVEL_BUILTINS = frozenset(("print", "invisible", "levels", "nlevels", "length", "names", "class", "typeof",
                               "is.na", "is.factor", "is.ordered", "is.null", "as.integer", "as.character",
                               "as.vector", "c", "list", "==", "!=", "<", ">", "<=", ">=", "factor", "ordered",
                               "as.factor", "as.ordered", "[",
                               "[[", "[<-", "[[<-", "droplevels", "table", "summary", "str", "unique", "duplicated",
                               "sort", "order", "rev", "rep", "paste", "match", "%in%", "min", "max", "range", "head",
                               "tail", "data.frame", "model.matrix", "identical", "seq_along", "$", "+", "-", "*",
                               "/", "^", "%%", "%/%", "toupper", "tolower", "tabulate", "substr", "sprintf", "rank",
                               "quantile", "paste0", "nchar", "names<-", "median", "mean", "is.vector", "is.numeric",
                               "is.list", "is.finite", "is.character", "inherits", "format", "dim", "cat",
                               "as.numeric", "as.logical", "as.double"))


def print_grouped(sess, v, digits=None):
    """print() of by()'s value, and of a list with one dimension (tapply()'s when FUN gives several values); False for
    any other value."""
    from .base import print_value
    if is_by(v):
        _print_by(sess, v, digits)
        return True
    if isinstance(v, RList) and v.attrs and "dim" in v.attrs and len(v.attrs["dim"].data) == 1:
        print_value(sess, without_dim(v) if v.data else RList([]), digits)
        return True
    return False


def _print_by(sess, v, digits):
    from .base import print_value
    extents = v.attrs["dim"].data
    dn = v.attrs["dimnames"]
    titles = names_of(dn).data if names_of(dn) is not None else [""] * len(extents)
    if any(t is None for t in titles):
        raise NotSupported("printing by()'s value with an NA name")
    # (three quarters of the width, rounded down, and a space: R 4.5.3, rill-tests/group/test_3.R#by-rule-width, where
    # widths 77 and 82 give 57 and 61)
    rule = "-" * int(0.75 * sess.options["width"]) + " \n"
    write, held = sess.write_out, []
    # (every group's text is held until the last is made: a refusal prints nothing)
    sess.write_out = held.append
    try:
        for cell in range(len(v.data)):
            if cell:
                held.append(rule)
            at = cell
            for title, names, e in zip(titles, dn.data, extents):
                at, k = divmod(at, e)
                held.append("%s: %s\n" % (title, "NA" if names.data[k] is None else names.data[k]))
            print_value(sess, v.data[cell] if isinstance(v, RList) else RVector(v.type, [v.data[cell]]), digits)
    finally:
        sess.write_out = write
    write("".join(held))


# ---------------------------------------------------------------- arrays of one dimension

def one_extent_call(sess, f, e, args):
    """The function and arguments eval._apply() calls for f and args, of which one is an array of one dimension, by()'s
    value or a factor with an NA level: each reaches only the builtins whose results on it are R's; any other is
    refused, never a result that drops what R keeps."""
    from .base import ARRAY_BUILTINS
    known = [name for name, g in sess.builtins.items() if g is f]

    def allowed(names, what):
        if not any(name in names for name in known):
            name = e.fn.name if isinstance(e.fn, Sym) else None
            raise NotSupported("%s of %s" % ("%s()" % name if name else "this call", what))
    single = False
    for _, v in args:
        if not isinstance(v, (RVector, RList)) or not v.attrs:
            continue
        if is_by(v):
            allowed(BY_BUILTINS, "the value of by()")
            single = True
        elif one_extent(v):
            if isinstance(v, RVector):
                allowed(ARRAY_BUILTINS | EXTENT_BUILTINS, "an array")
            single = True
        elif "levels" in v.attrs and None in v.attrs["levels"].data:
            allowed(NA_LEVEL_BUILTINS, "a factor with an NA level")
        elif "dim" in v.attrs and len(v.attrs["dim"].data) != 2:
            allowed(ARRAY_BUILTINS if "class" not in v.attrs else (), "an array")
        elif has_class(v, "table"):
            raise NotSupported("this call of a table and another array")
    if single and any(name in STRIPPED for name in known):
        return f, [(name, without_dim(v)) for name, v in args]
    if single and ("[<-" in known or "[[<-" in known) and not isinstance(args[0][1], RList) and one_extent(args[0][1]):
        from .tablefns import assign_one
        return (lambda sess, call, args: assign_one(sess, f, call, args, "[[<-" in known)), args
    reshaped = any(name in RESHAPED for name in known)
    if not single or not (reshaped or "[" in known or "unlist" in known or "as.list" in known or "rep" in known):
        return f, args
    x = _first_formal(args)
    bare = [(name, without_dim(v)) for name, v in args]
    if not one_extent(x):
        # (only an index or a count is an array: tapply(1:2, 1:2, sum) picks letters as 1:2 does)
        return f, bare
    if "[" in known:
        return (lambda sess, call, args: index_one_extent(sess, call, args[0][1], args[1:])), args
    if "unlist" in known:
        # (an atomic value is itself, its dimension kept)
        return (f, bare) if isinstance(x, RList) else (lambda sess, call, args: x, args)
    if "as.list" in known:
        return (lambda sess, call, args: x, args) if isinstance(x, RList) else (f, bare)
    if "rep" in known:
        return f, bare if isinstance(x, RList) else args
    if "sort" in known:
        return (lambda sess, call, args: _sorted_extent(x, args, f(sess, call, args))), bare
    return (lambda sess, call, args: with_dim_of(x, f(sess, call, args), False)), bare


def _first_formal(args):
    """The argument a builtin whose first formal is x takes for it."""
    for name, v in args:
        if name == "x":
            return v
    return next((v for name, v in args if name is None), None)


class _Ascending(list):
    """The doubles of a sort()ed array.  R 4.5.3 keeps that they are in order beside them, until some other call loses
    it: its next sort() is a named vector or an array accordingly, so Rill refuses that one (_sorted_extent)."""


def _sorted_extent(x, args, out):
    """sort()'s result for an array of one dimension: an array again; but one element, or integers in
    order already, without NA, are a named vector (R 4.5.3)."""
    down = any(isinstance(v, RVector) and v.data[:1] == [True] for name, v in args if name == "decreasing")
    if len(out.data) < 2:
        return out
    if not down:
        if x.type == "integer" and None not in x.data and all(a <= b for a, b in zip(x.data, x.data[1:])):
            return out
        if isinstance(x.data, _Ascending):
            raise NotSupported("sort() of an array that sort() has made")
    out = with_dim_of(x, out)
    if x.type == "double" and not down:
        out.data = _Ascending(out.data)
    return out


def one_extent(v):
    """Whether v is an array of one dimension with names, tapply()'s or by()'s value."""
    if not isinstance(v, (RVector, RList)) or not v.attrs or "dim" not in v.attrs or len(v.attrs["dim"].data) != 1:
        return False
    dn = v.attrs.get("dimnames")
    return dn is not None and dn.data[0] is not NULL and (set(v.attrs) == {"dim", "dimnames"} or is_by(v))


def printable_extent(v):
    """Whether a list's printing can show v, an array of one dimension: named, its title not NA."""
    title = names_of(v.attrs["dimnames"])
    return one_extent(v) and (title is None or title.data[0] is not None)


def without_dim(v):
    """An array of one dimension as the vector or list it is, its dimnames as names; any other value as it is."""
    if not one_extent(v):
        return v
    attrs = {"names": v.attrs["dimnames"].data[0]}
    return RList(v.data, attrs) if isinstance(v, RList) else RVector(v.type, v.data, attrs)


def index_one_extent(sess, call, x, rest):
    """x[i] of an array of one dimension: an array of one dimension again, of its dimnames' own name, or its named
    element when only one is picked (R 4.5.3)."""
    from .access import index
    drop = [v for name, v in rest if name == "drop"]
    rest = [(name, v) for name, v in rest if name != "drop"]
    if is_by(x) or len(rest) > 1 or rest and rest[0][0] is not None or len(drop) > 1:
        raise NotSupported("indexing an array")
    if not rest or rest[0][1] is MISSING:
        return x
    i = rest[0][1]
    if isinstance(i, RVector) and i.attrs and "dim" in i.attrs and not one_extent(i):
        raise NotSupported("indexing an array by a matrix")
    return with_dim_of(x, index(sess, call, [(None, without_dim(x)), (None, without_dim(i))]),
                       not drop or _truth(drop[0], "x[i, drop =]"))


def with_dim_of(x, out, drop=True):
    """out, a named part or rearrangement of x without its dimension, as `[` gives it: an array of one dimension when it
    has two elements or more, or drop is FALSE."""
    if drop and len(out.data) < 2:
        return out
    if out.data and "names" not in (out.attrs or {}):
        raise NotSupported("this index of an array of one dimension")
    dn = RList([out.attrs["names"] if out.data else NULL], x.attrs["dimnames"].attrs)
    attrs = {"dim": int_([len(out.data)]), "dimnames": dn}
    return RList(out.data, attrs) if isinstance(out, RList) else RVector(out.type, out.data, attrs)


# ---------------------------------------------------------------- ave

def _ave(run, args):
    vals, rest = _args(args, ("x", "FUN"))
    if "x" not in vals:
        raise NotSupported("ave() without x")
    given = []
    with run.under(PLAIN, "interaction"):
        for _, v in rest:
            given.append((yield from _force(v, run.call)))
    target = RBuiltin("mean")
    if "FUN" in vals:
        with run.under(PLAIN if rest else CALL_OF_FUN, *(("lapply", "match.fun") if rest else ("FUN",))):
            f = yield from _force(vals["FUN"], run.call)
        if not isinstance(f, (RClosure, RBuiltin)):
            raise NotSupported("ave(FUN =) other than a function")
        target = f
    if not rest:
        # (x is FUN's own argument, read when FUN reads it: i <- 0; ave({ i <- 1; 1:2 }, FUN = function(v) i) is 0 0)
        with run.under(run.call):
            v = yield _invoke(target, [(None, vals["x"])], (), CALL_OF_FUN, (sym("x"),))
        x = yield from _force(vals["x"], run.call)
    else:
        with run.under(PLAIN, "lapply", "split"):
            x = yield from _force(vals["x"], run.call)
    if not isinstance(x, RVector) or (x.attrs and not set(x.attrs) <= {"names", "dim", "dimnames"}):
        raise NotSupported("ave() of this kind of value")
    n = len(x.data)
    if not rest:
        with run.under(run.call), mem.reserve(n, "character", (n, x.type)):
            if not isinstance(v, RVector) or not v.data or n % len(v.data):
                raise NotSupported("ave() without groups and with this result")
            out = _Filled(run, x.type, list(x.data))
            out.put(range(n), v)
            return RVector(out.type, out.data, x.attrs)
    if len(given) == 1 and _is_list(given[0]):
        given = list(given[0].data)
    g = _interact(run.sess, given, True, ".", False)
    if n and not len(g.data):
        raise NotSupported("ave() with no groups")
    k = len(levels_of(g))
    temporaries, extra = _deal_need(n, k)
    _, take = _taker(RVector(x.type, x.data, {"names": names_of(x)} if names_of(x) is not None else None), "ave()")
    with mem.reserve(n, "character", *_take_need(x), *temporaries, (k, "list"), extra_bytes=extra):
        _check_lengths(run, n, g.data, PLAIN, ("lapply", "split", "split.default"))
        groups = _deal(g, n)
        values = []
        with run.under(PLAIN, "lapply"):
            for rows in groups:
                values.append((yield _invoke(target, [(None, take(rows))], (), FUN_CALL, FUN_ARGS)))
        _check_lengths(run, n, g.data, PLAIN, ("split<-", "split<-.default", "split", "split.default"))
        out = _Filled(run, x.type, list(x.data))
        for rows, v in zip(groups, values):
            out.put(rows, v)
        return RVector(out.type, out.data, x.attrs)


# ---------------------------------------------------------------- rowsum

def _rowsum(run, args):
    vals, rest = _args(args, ("x", "group", "reorder", "na.rm"))
    if rest or "x" not in vals:
        raise NotSupported("rowsum() with these arguments")
    x = yield from _force(vals["x"], run.call)
    frame = is_df(x)
    method = "rowsum.data.frame" if frame else "rowsum.default"
    head = run.method(method)
    if not frame:
        # (checked before group is read, R 4.5.3: rowsum("a", stop("group")))
        if x is not NULL and not isinstance(x, (RVector, RList)):
            raise NotSupported("rowsum() of this kind of value")
        if not isinstance(x, RVector) or x.type not in ("integer", "double") or is_factor(x):
            raise run.error("'x' must be numeric", head, method)
    if "group" not in vals:
        raise run.error('argument "group" is missing, with no default', head, method)
    with run.under(head, method):
        group = yield from _force(vals["group"], run.call)
    from .mat import _make, dimnames, dims
    names = None
    if frame:
        _frame_taker(x, "rowsum()")
        n, cols, names = nrow_of(x), list(x.data), list(x.attrs["names"].data)
    else:
        shape = dims(x)
        if x.attrs and not set(x.attrs) <= ({"names"} if shape is None else {"dim", "dimnames"}):
            raise NotSupported("rowsum() of this kind of value")
        n, width = shape if shape is not None else (len(x.data), 1)
        cols = [RVector(x.type, x.data[j * n:(j + 1) * n]) for j in range(width)] if shape is not None else [x]
        names = dimnames(x)[1] if shape is not None else None
    if group is not NULL and not isinstance(group, (RVector, RList)) or is_df(group):
        raise NotSupported("rowsum() by this kind of value")
    if (0 if group is NULL else len(group.data)) != n:
        raise run.error("incorrect length for 'group'", head, method)
    if n and None in group.data:
        if frame:
            raise NotSupported("rowsum() of a data frame with a missing group")
        run.sess.warn("missing values for 'group'", head)
    with run.under(head, method):
        reorder = "reorder" not in vals or _truth((yield from _force(vals["reorder"], run.call)), "rowsum(reorder =)")
        na_rm = "na.rm" in vals and _truth((yield from _force(vals["na.rm"], run.call)), "rowsum(na.rm =)")
    if frame:
        if any(c.type == "character" for c in cols):
            raise run.error("non-numeric data frame in rowsum", head, method)
        if any(c.type not in ("integer", "double") or c.attrs and set(c.attrs) != {"names"} for c in cols):
            raise NotSupported("rowsum() of a data frame with this kind of column")
    if not n:
        raise NotSupported("rowsum() of no rows")
    with mem.reserve(n * len(cols), "double", (3 * n, "integer"), (n, "character"), extra_bytes=n * GROUP_BYTES):
        groups, labels = _row_groups(run, group, n, reorder)
        sums = [_group_sums(c, groups, na_rm) for c in cols]
        if frame:
            return class_last(make_df([RVector(c.type, s) for c, s in zip(cols, sums)], names, chr_(labels)))
        return _make(x.type, [e for s in sums for e in s], len(labels), len(cols), chr_(labels), names)


def _row_groups(run, group, n, reorder):
    """The rows of each distinct value of group, and the value as a string: in the values' order (a missing one last), or
    as they first come.  Doubles are told apart by value: two that print alike are two rows."""
    from .base import coerce_elt
    if not isinstance(group, RVector) or group.type == "complex":
        raise NotSupported("rowsum() by this kind of value")
    if group.type == "double":
        if (group.attrs and set(group.attrs) != {"names"}) or any(e is not None and e != e for e in group.data):
            raise NotSupported("rowsum() by this kind of value")
        keys, label = group.data, lambda k: coerce_elt(k, "double", "character")
    else:
        g = _grouping(run.sess, group, "rowsum()")
        if any(l is None for l in levels_of(g)):
            raise NotSupported("rowsum() by a factor with an NA level")
        keys, label = g.data, lambda k: levels_of(g)[k - 1]
    rows = {}
    for i, k in enumerate(keys):
        rows.setdefault(k, []).append(i)
    order = list(rows)
    if reorder:
        order = sorted(k for k in rows if k is not None) + ([None] if None in rows else [])
    return [rows[k] for k in order], [None if k is None else label(k) for k in order]


def _group_sums(col, groups, na_rm):
    """The sum of col's rows of each group: a double's in double precision, in order (not sum()'s extended one, R 4.5.3:
    rowsum(c(1e16, 1, 1, 1, -1e16), rep(1, 5)) is 0); an integer's NA once it passes the integer range."""
    out = []
    data = col.data
    for rows in groups:
        total = 0 if col.type == "integer" else 0.0
        missing = False
        for r in rows:
            e = data[r]
            if e is None or e != e:
                if na_rm:
                    continue
                if e is None:
                    missing = True
                    continue
            total += e
            if col.type == "integer" and not -INT_MAX <= total <= INT_MAX:
                missing = True
                break
        if missing and total != total:
            # (NA with NaN: which one is left depends on the machine)
            raise NotSupported("rowsum() of NA and NaN in one group")
        out.append(None if missing else total)
    return out


# ---------------------------------------------------------------- relevel, addNA and levels<-

def _relevel(run, args):
    vals, _ = _args(args, ("x", "ref"))
    if "x" not in vals:
        raise NotSupported("relevel() without x")
    x = yield from _force(vals["x"], run.call)
    if not is_factor(x):
        if not isinstance(x, (RVector, RList)) or x.attrs and "class" in x.attrs:
            raise NotSupported("relevel() of this kind of value")
        raise run.error("'relevel' only for (unordered) factors", run.method("relevel.default"), "relevel.default")
    if has_class(x, "ordered"):
        raise run.error("'relevel' only for unordered factors", run.method("relevel.ordered"), "relevel.ordered")
    head = run.method("relevel.factor")
    if "ref" not in vals:
        raise run.error('argument "ref" is missing, with no default', head, "relevel.factor")
    with run.under(head, "relevel.factor"):
        ref = yield from _force(vals["ref"], run.call)
    levels = levels_of(_grouping(run.sess, x, "relevel()"))
    if not set(x.attrs) <= {"names", "levels", "class"} or any(l is None for l in levels):
        raise NotSupported("relevel() of this kind of factor")
    if ref is not NULL and (not isinstance(ref, RVector) or ref.attrs and set(ref.attrs) != {"names"}):
        raise NotSupported("relevel(ref =) of this kind of value")
    if ref is NULL or len(ref.data) != 1:
        raise run.error("'ref' must be of length one", head, "relevel.factor")
    r = ref.data[0]
    if ref.type == "character":
        if r is None or r not in levels:
            raise run.error("'ref' must be an existing level", head, "relevel.factor")
        at = levels.index(r)
    elif ref.type in ("integer", "double") and r is not None and r == r and abs(r) <= INT_MAX and r == int(r):
        if not 1 <= r <= len(levels):
            raise run.error("ref = %d must be in 1L:%d" % (r, len(levels)), head, "relevel.factor")
        at = int(r) - 1
    else:
        raise NotSupported("relevel(ref =) other than a level or its number")
    with mem.reserve(len(x.data), "integer", (len(levels), "character")):
        codes = [c if c is None or c > at + 1 else 1 if c == at + 1 else c + 1 for c in x.data]
        return make(codes, [levels[at]] + [l for k, l in enumerate(levels) if k != at], False, names_of(x))


def _add_na(run, args):
    vals, rest = _args(args, ("x", "ifany"))
    if rest or "x" not in vals:
        raise NotSupported("addNA() with these arguments")
    with run.under(PLAIN, "is.factor"):
        x = yield from _force(vals["x"], run.call)
    if not is_factor(x):
        if not isinstance(x, RVector) or x.attrs and set(x.attrs) != {"names"}:
            raise NotSupported("addNA() of this kind of value")
        x = factor(run.sess, run.call, [("x", x)])
    _grouping(run.sess, x, "addNA()")
    if not set(x.attrs) <= {"names", "levels", "class"}:
        raise NotSupported("addNA() of this kind of factor")
    ifany = "ifany" in vals and _truth((yield from _force(vals["ifany"], run.call)), "addNA(ifany =)")
    if ifany and None not in list(x.data):
        return x
    with mem.reserve(len(x.data), "integer", (len(levels_of(x)) + 1, "character")):
        levels = list(levels_of(x))
        if None not in levels:
            levels.append(None)
        at = levels.index(None) + 1
        return make([at if c is None else c for c in x.data], levels, has_class(x, "ordered"), names_of(x))


def levels_assign(sess, call, args):
    """`levels<-`(x, value) of a factor: its levels renamed in their order, those given one name merged at the first's
    place, one named NA dropped; or a list, each name's level made of the ones it holds."""
    from .factors import _strings
    if len(args) != 2 or args[0][0] not in (None, "x") or args[1][0] not in (None, "value"):
        raise NotSupported("levels<- with these arguments")
    x, value = args[0][1], args[1][1]
    if not is_factor(x):
        if value is NULL and isinstance(x, RVector) and "levels" not in (x.attrs or {}):
            return x
        raise NotSupported("levels<- of this kind of value")
    if not set(x.attrs) <= {"names", "levels", "class"}:
        raise NotSupported("levels<- of this kind of factor")
    old = levels_of(_grouping(sess, x, "levels<-"))
    if isinstance(value, RList):
        return _levels_from_list(x, old, value)
    if value is not NULL and not isinstance(value, RVector):
        raise NotSupported("levels<- with this kind of value")
    given = 0 if value is NULL else len(value.data)
    n = len(x.data)
    with mem.reserve(n, "integer", (3 * given, "character"), (len(old), "integer"),
                     extra_bytes=0 if value is NULL else mem.text_extra(value)):
        if given < len(old):
            target = call.args[0][1]
            shown = NULL if value is NULL else vector_expr(value) if not value.attrs else None
            direct = isinstance(call.fn, Sym) and call.fn.name == "levels<-"
            if direct or shown is None or not (isinstance(target, Lang) and isinstance(target.fn, Sym)
                                               and target.fn.name == "levels" and isinstance(target.args[0][1], Sym)):
                raise NotSupported("levels<- with fewer levels than the factor has, in this form")
            # (levels(f) <- v is `levels<-`(`*tmp*`, value = v): R Language Definition 3.4.4)
            err = RError("number of levels differs", Lang(sym("levels<-.factor"), [(None, sym("*tmp*")), ("value", shown)]))
            err.frames = ["levels<-", "levels<-.factor"]
            raise err
        names = _strings(value, "levels<-") if value is not NULL else []
        levels = list(dict.fromkeys(s for s in names if s is not None))
        at = {s: k + 1 for k, s in enumerate(levels)}
        new = [None if s is None else at[s] for s in names]
        out = make([None if c is None else new[c - 1] for c in x.data], levels, has_class(x, "ordered"), names_of(x))
        if set(out.attrs) == set(x.attrs):
            # (in x's order: apply/test_44.R outer-factor-assigned)
            out.attrs = {k: out.attrs[k] for k in x.attrs}
        return out


def _levels_from_list(x, old, value):
    names = names_of(value)
    if set(value.attrs or ()) != {"names"} or any(not s for s in names.data) or len(set(names.data)) != len(names.data) \
            or any(l is None for l in old):
        raise NotSupported("levels<- with this list")
    at = {}
    # (a name with nothing in it makes no level, R 4.5.3)
    filled = [(name, part) for name, part in zip(names.data, value.data)
              if part is not NULL and not (isinstance(part, RVector) and part.type == "character" and not part.data)]
    for k, (_, part) in enumerate(filled):
        if not isinstance(part, RVector) or part.type != "character" or part.attrs or None in part.data:
            raise NotSupported("levels<- with this list")
        for s in part.data:
            if s in at:
                raise NotSupported("levels<- with a list that names a level twice")
            at[s] = k + 1
    with mem.reserve(len(x.data), "integer", (len(old), "integer")):
        new = [at.get(l) for l in old]
        return make([None if c is None else new[c - 1] for c in x.data], [name for name, _ in filled],
                    has_class(x, "ordered"), names_of(x))


# ---------------------------------------------------------------- c() and the comparisons

def combine_factors(sess, call, args):
    """c() with a factor among its arguments: of factors alone, with a factor first, a factor of their levels in turn
    (ordered when each is, with the same levels); any other mixture takes a factor's codes."""
    from .base import _c_names, combine
    if any(name in ("recursive", "use.names") for name, _ in args):
        raise NotSupported("c() of a factor with recursive = or use.names =")
    vals = [(name, v) for name, v in args if v is not NULL]
    for _, v in vals:
        if not isinstance(v, RVector) or v.attrs and not set(v.attrs) <= (
                {"names", "levels", "class"} if is_factor(v) else {"names"}):
            raise NotSupported("c() of a factor and this kind of value")
        if is_factor(v):
            _grouping(sess, v, "c()")
    if not is_factor(args[0][1]) or not all(is_factor(v) for _, v in vals):
        return combine(sess, call, [(name, RVector(v.type, v.data, {"names": names_of(v)} if names_of(v) is not None
                                                   else None) if is_factor(v) else v) for name, v in args])
    n = sum(len(v.data) for _, v in vals)
    k = sum(len(levels_of(v)) for _, v in vals)
    named = any(name is not None or names_of(v) is not None for name, v in vals)
    tags = sum(len(v.data) * (len(name or "") + 12) for name, v in vals)
    with mem.reserve(n, "integer", (2 * k, "character"), *([(2 * n, "character")] if named else []),
                     extra_bytes=CHAR_BYTES * tags if named else 0):
        levels = list(dict.fromkeys(l for _, v in vals for l in levels_of(v)))
        if None in levels[:-1]:
            raise NotSupported("c() of factors with an NA level before others")
        at = {l: j + 1 for j, l in enumerate(levels)}
        codes, names = [], []
        for name, v in vals:
            place = [at[l] for l in levels_of(v)]
            codes.extend(at.get(None) if c is None else place[c - 1] for c in v.data)
            if named:
                names.extend(_c_names(name, RVector(v.type, v.data, {"names": names_of(v)} if names_of(v) is not None
                                                    else None)))
        ordered = all(has_class(v, "ordered") for _, v in vals) and \
            all(list(levels_of(v)) == levels for _, v in vals)
        out = make(codes, levels, ordered, chr_(names) if named and n else None)
        # (the names come after the levels, R 4.5.3)
        out.attrs = {k: out.attrs[k] for k in ("levels", "names", "class") if k in out.attrs}
        return out




def compare_factors(sess, call, args):
    """A comparison with a factor: == and != by the labels, against strings (or values as strings) or a factor of the
    same set of levels; the order of an ordered factor's levels against one of them or an ordered factor of the same
    levels; the order of a plain factor a warning and NA."""
    from .base import _factor_ops, compare
    op = call.fn.name if isinstance(call.fn, Sym) else None
    x, y = args[0][1], args[1][1]
    ranked = op in ("<", ">", "<=", ">=")
    if op not in ("==", "!=") and not ranked:
        raise NotSupported("this comparison of a factor")
    for v in (x, y):
        if is_factor(v):
            _grouping(sess, v, "comparing")
        elif v is not NULL and (not isinstance(v, RVector) or v.attrs and not set(v.attrs) <= {"names", "dim", "dimnames"}):
            raise NotSupported("comparing a factor with this kind of value")
    both = is_factor(x) and is_factor(y)
    ordered = [has_class(v, "ordered") for v in (x, y) if is_factor(v)]
    if len(set(ordered)) > 1:
        raise NotSupported("comparing an ordered factor with a factor")
    if ranked and not ordered[0]:
        if x is NULL or y is NULL:
            raise NotSupported("the order of a factor and NULL")
        return _factor_ops(sess, call, op, [x, y])
    nx, ny = (0 if v is NULL else len(v.data) for v in (x, y))
    if nx and ny and max(nx, ny) % min(nx, ny):
        # (R warns twice, of calls of its own)
        raise NotSupported("comparing a factor with a value whose length doesn't divide")
    single = None if both or ranked else x if not is_factor(x) and nx == 1 else y if not is_factor(y) and ny == 1 else None
    if single is not None and single.attrs and "dim" in single.attrs:
        # (R compares it with the levels, whose number the array then has to have, R 4.5.3)
        raise NotSupported("comparing a factor with an array of one element")
    if both:
        a, b = list(levels_of(x)), list(levels_of(y))
        # (== and != of a first operand of one element take any second one, R 4.5.3: factor("a") == factor("b") is FALSE)
        if a != b if ranked else nx != 1 and (len(a) != len(b) or set(a) != set(b)):
            if ordered[0] and not ranked:
                raise _levels_differ("Ops.factor", call, ["Ops.ordered", "NextMethod", "Ops.factor"])
            raise _levels_differ("Ops.ordered" if ordered[0] else "Ops.factor", call, None)
    with mem.reserve(max(nx, ny), "logical", (nx + ny, "character"),
                     extra_bytes=sum(mem.text_extra(v) for v in (x, y) if isinstance(v, RVector) and not is_factor(v))):
        if ranked:
            return _compare_ranks(sess, call, op, x, y)
        # (an NA level is a value of its own beside a string, never equal to one; a missing code stays NA)
        plain = [_compared(v) if is_factor(v) else v for v in (x, y)]
        out = compare(sess, call, [(None, v[0] if isinstance(v, tuple) else _as_strings(v)) for v in plain])
        for v, w in ((plain[0], y), (plain[1], x)):
            if isinstance(v, tuple) and v[1]:
                if both:
                    raise NotSupported("comparing two factors with an NA level")
                _na_level_compared(out, v[1], w, op)
        return out if single is None or single.type != "character" else _spread(out, x if single is y else y, single)


def _spread(out, f, single):
    """== or != of factor f and one string, its names as R 4.5.3 gives them: the string is compared with the levels, and the
    result spread over the codes, so only a named string beside a factor of one level leaves its name, on each element
    that isn't missing."""
    levels, name = levels_of(f), names_of(single)
    out.attrs = None
    if name is not None and len(levels) == 1:
        if None in levels:
            raise NotSupported("comparing a factor with an NA level with this value")
        out.attrs = {"names": chr_([None if c is None else name.data[0] for c in f.data])}
    return out


def _levels_differ(method, call, frames):
    err = RError("level sets of factors are different", method_call(call, method))
    err.frames = frames
    return err


def _compared(f):
    """(f's labels, the elements at an NA level)."""
    labels = labels_of(f)
    return chr_(labels), ({i for i, c in enumerate(f.data) if c is not None and labels[i] is None}
                          if None in list(levels_of(f)) else set())


def _as_strings(v):
    if v is NULL:
        return chr_([])
    from .base import coerce
    if v.type == "character":
        return v
    out = coerce(v, "character")
    if v.type in ("double", "complex"):
        # (a NaN is missing here, never the label "NaN": factor("NaN") == NaN is NA, R 4.5.3)
        out = [None if e is not None and e != e else s for e, s in zip(v.data, out)]
    return chr_(out, v.attrs)


def _na_level_compared(out, at, other, op):
    k = len(out.data)
    if other is NULL or not k:
        return
    m, n = len(other.data), max(at) + 1
    if k % m or n > k or any(e is None or e != e for e in other.data) or m > 1:
        raise NotSupported("comparing a factor with an NA level with this value")
    for i in at:
        out.data[i] = op == "!="


def _compare_ranks(sess, call, op, x, y):
    """The order of an ordered factor's levels: a value that isn't one of them, or NA, compares as NA; without names."""
    from .base import _COMPARE
    levels = levels_of(x if is_factor(x) else y)
    at = {l: k + 1 for k, l in enumerate(levels)}
    if None in at:
        raise NotSupported("the order of a factor with an NA level")
    ranks = []
    for v in (x, y):
        if v is not NULL and v.attrs and "dim" in v.attrs:
            raise NotSupported("the order of a factor and a matrix")
        ranks.append(v.data if is_factor(v) else [at.get(s) for s in _as_strings(v).data])
    a, b = ranks
    n = max(len(a), len(b)) if len(a) and len(b) else 0
    f = _COMPARE[op]
    out = []
    for i in range(n):
        p, q = a[i % len(a)], b[i % len(b)]
        out.append(None if p is None or q is None else f(p, q))
    return lgl(out)


ENTRIES = {"split": _builtin("split", _split), "unsplit": _builtin("unsplit", _unsplit),
           "tapply": _builtin("tapply", _tapply), "by": _builtin("by", _by), "ave": _builtin("ave", _ave),
           "rowsum": _builtin("rowsum", _rowsum), "interaction": _builtin("interaction", _interaction),
           "relevel": _builtin("relevel", _relevel), "addNA": _builtin("addNA", _add_na), "levels<-": levels_assign,
           # (not builtins: base.compare and base.combine hand over factors)
           "compare": compare_factors, "c": combine_factors}
