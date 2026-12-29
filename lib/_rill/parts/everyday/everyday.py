"""identical(), union(), intersect(), setdiff(), setequal(), is.element(), as.factor(), split(), unsplit() and try(), from R's
help pages identical, sets, factor, split and try.  What those pages leave open is refused in words."""
from ...adapt import Force, Invisible, Run, Visible, is_df, is_factor, is_formula, is_ordered, lgl, make_factor, reserve
from ...eval import NotSupported, RError, _ErrorCondition
from ...frames import AUTO_ROWS
from ...values import MISSING, NULL, Lang, RBuiltin, RClosure, REnv, RList, RVector, Sym, chr_, kept


def _run(name, *args):
    """R's own function of that name, whatever the program or a package calls so."""
    return Run(RBuiltin(name), [a if type(a) is tuple else (None, a) for a in args])


def _flag(v, what):
    if isinstance(v, RVector) and v.type == "logical" and len(v.data) == 1 and v.data[0] is not None:
        return v.data[0]
    raise NotSupported("%s other than TRUE or FALSE" % what)


# ---------------------------------------------------------------- identical()

# (the arguments whose default is the only one that is here)
DEFAULTS = {"num.eq": True, "single.NA": True, "attrib.as.set": True, "ignore.bytecode": True, "ignore.environment": False,
            "ignore.srcref": True, "extptr.as.ref": False}


def identical(sess, call, args):
    given = dict(args)
    for name, usual in DEFAULTS.items():
        if name in given and _flag(given[name], "identical(%s =)" % name) is not usual:
            raise NotSupported("identical(%s = %s)" % (name, "FALSE" if usual else "TRUE"))
    unsure = None
    todo = [(given["x"], given["y"])]
    while todo:
        a, b = todo.pop()
        if a is b:
            continue
        same = _alike(a, b, todo)
        if same is False:
            return lgl([False])
        unsure = unsure or same
    if unsure:
        raise NotSupported(unsure)
    return lgl([True])


def _alike(a, b, todo):
    """False when a and b differ, None when they don't as far as this level goes (what is inside them goes to todo), or what
    can't be told, in words."""
    if hasattr(a, "same") or hasattr(b, "same"):
        # (a package's list that is written shorter than it is long: units)
        return None if type(a) is type(b) and a.same(b) else False
    if isinstance(a, (RVector, RList)):
        if type(a) is not type(b) or a.type != b.type or len(a.data) != len(b.data):
            return False
        mine, other = (dict(v.attrs or ()) for v in (a, b))
        if set(mine) != set(other):
            if set(mine) ^ set(other) == {AUTO_ROWS} and not _differ(a, b):
                # (the rows 1, 2, ... of a data frame that was given no names, and of one that got these)
                return "identical() of data frames of which one was made with the row names 1, 2, ... and one came to them"
            return False
        todo += [(mine[k], other[k]) for k in mine]
        if isinstance(a, RList):
            todo += zip(a.data, b.data)
            return None
        return False if _differ(a, b) else None
    if a is NULL or b is NULL or a is MISSING or b is MISSING or isinstance(a, REnv) or isinstance(b, REnv):
        return False
    if isinstance(a, Sym):
        return None if isinstance(b, Sym) and a.name == b.name else False
    if isinstance(a, Lang) and isinstance(b, Lang):
        if len(a.args) != len(b.args) or [n for n, _ in a.args] != [n for n, _ in b.args] or set(a.attrs or ()) != set(b.attrs or ()):
            return False
        todo.append((a.fn, b.fn))
        todo += [(v, w) for (_, v), (_, w) in zip(a.args, b.args)]
        todo += [(v, b.attrs[k]) for k, v in (a.attrs or {}).items()]
        return None
    if isinstance(a, RBuiltin) and isinstance(b, RBuiltin):
        return None if a.name == b.name else False
    if type(a) is not type(b):
        return False
    raise NotSupported("identical() of two %s" % ("functions" if isinstance(a, RClosure) else "values of this kind"))


def _differ(a, b):
    """Whether two vectors of one type and length have different elements: 0 and -0 are equal, NA is NA and NaN is NaN."""
    if a.type == "complex":
        return any(v != w and (v is None or w is None or _parts(v) != _parts(w)) for v, w in zip(a.data, b.data))
    return any(v != w and (v == v or w == w or v is None or w is None) for v, w in zip(a.data, b.data))


def _parts(z):
    from ...values import cplx_parts
    return ["NA" if v is None else "NaN" if v != v else v for v in cplx_parts(z)]


# ---------------------------------------------------------------- the sets

def _members(x, y, what):
    """x and y as ?sets says: two of one kind as they are, else as.vector() of each."""
    for v in (x, y):
        if v is not NULL and not isinstance(v, RVector):
            raise NotSupported("%s() of %s" % (what, "data frames" if is_df(v) else "lists" if isinstance(v, RList) else "this kind of value"))
    kinds = [_kind(v, what) for v in (x, y)]
    if x is NULL or y is NULL or kinds[0] == kinds[1] != "matrix":
        return x, y
    if any(kept(v) for v in (x, y)):
        raise NotSupported("%s() of values with units and values without" % what)
    if "Date" in kinds:
        raise NotSupported("%s() of Dates and something else" % what)
    out = []
    for v, kind in zip((x, y), kinds):
        out.append((yield _run("as.vector", v)) if kind else v)
    return out


def _kind(v, what):
    cls = v.attrs.get("class") if v is not NULL and v.attrs else None
    if cls is None:
        return "matrix" if v is not NULL and v.attrs and "dim" in v.attrs else None
    if kept(v) or is_factor(v) or list(cls.data) == ["Date"]:
        return cls.data[-1]
    raise NotSupported("%s() of values of class %s" % (what, cls.data[0]))


def _together(x, y):
    """c(x, y); of two factors, a factor with the levels of both (?factor)."""
    if not (is_factor(x) and is_factor(y)):
        return (yield _run("c", x, y))
    if is_ordered(x) or is_ordered(y):
        raise NotSupported("the sets of ordered factors")
    mine, other = x.attrs["levels"].data, y.attrs["levels"].data
    with reserve(len(x.data) + len(y.data), "integer", (len(mine) + len(other), "character")):
        at = {v: k for k, v in enumerate(dict.fromkeys([*mine, *other]), 1)}
        return make_factor(list(x.data) + [None if k is None else at[other[k - 1]] for k in y.data], list(at))


def union(sess, call, args):
    x, y = yield from _members(args[0][1], args[1][1], "union")
    return (yield _run("unique", (yield from _together(x, y))))


def intersect(sess, call, args):
    x, y = yield from _members(args[0][1], args[1][1], "intersect")
    if x is NULL or y is NULL:
        return NULL
    common = yield _run("[", x, (yield _run("%in%", x, y)))
    # ("a vector of a common mode or class": the type, or the levels, of both)
    return (yield _run("unique", (yield from _together(common, (yield _run("[", y, RVector("integer", [0])))))))


def setdiff(sess, call, args):
    x, y = yield from _members(args[0][1], args[1][1], "setdiff")
    if x is NULL:
        return NULL
    common = yield _run("%in%", x, y)
    return (yield _run("unique", (yield _run("[", x, lgl([not v for v in common.data])))))


def setequal(sess, call, args):
    x, y = yield from _members(args[0][1], args[1][1], "setequal")
    for a, b in ((x, y), (y, x)):
        if a is not NULL and not all((yield _run("%in%", a, b)).data):
            return lgl([False])
    return lgl([True])


def is_element(sess, call, args):
    x, y = yield from _members(args[0][1], args[1][1], "is.element")
    return lgl([]) if x is NULL else (yield _run("%in%", x, y))


# ---------------------------------------------------------------- as.factor(), split() and unsplit()

def as_factor(sess, call, args):
    x = args[0][1]
    return x if is_factor(x) else (yield _run("factor", x))


def _groups(f, n, drop, what):
    """The levels of f and the places, from 1, of the n elements in each."""
    if isinstance(f, RList):
        raise NotSupported("%s() by a list of factors" % what)
    if not isinstance(f, RVector):
        raise NotSupported("%s() by this kind of value" % what)
    f = f if is_factor(f) else (yield _run("factor", f))
    levels, m = f.attrs["levels"].data, len(f.data)
    if n and (not m or n % m):
        raise NotSupported("%s() of %d elements by %d" % (what, n, m))
    with reserve(n, "integer", (len(levels), "list")):
        places = [[] for _ in levels]
        for i in range(n):
            k = f.data[i % m]
            if k is not None:
                places[k - 1].append(i + 1)
    if drop:
        levels, places = [v for v, at in zip(levels, places) if at], [at for at in places if at]
    return levels, places


def _drop(given, what):
    return "drop" in given and _flag(given["drop"], "%s(drop =)" % what)


def split(sess, call, args):
    if any(name not in ("x", "f", "drop") for name, _ in args):
        raise NotSupported("split() with further arguments")
    given = dict(args)
    x, f, drop = given["x"], given["f"], _drop(given, "split")
    if not isinstance(x, (RVector, RList)) or isinstance(x, RVector) and x.attrs and "dim" in x.attrs:
        raise NotSupported("split() of this kind of value")
    frame = is_df(x)
    if is_formula(f):
        by = f.args[-1][1]
        if not frame or len(f.args) != 1 or not isinstance(by, Sym) or by.name not in x.attrs["names"].data:
            raise NotSupported("split() by a formula other than ~ and a column's name")
        f = x.data[list(x.attrs["names"].data).index(by.name)]
    levels, places = yield from _groups(f, len(x.attrs["row.names"].data) if frame else len(x.data), drop, "split")
    out = []
    with reserve(len(levels), "list", (len(levels), "character")):
        for at in places:
            i = RVector("integer", at)
            out.append((yield _run("[", x, i, MISSING, ("drop", lgl([False])))) if frame else (yield _run("[", x, i)))
        return RList(out, {"names": chr_(list(levels))})


def unsplit(sess, call, args):
    given = dict(args)
    value, f = given["value"], given["f"]
    if not isinstance(value, RList) or is_df(value) or not all(isinstance(v, RVector) for v in value.data):
        raise NotSupported("unsplit() of something other than a list of vectors")
    if not isinstance(f, RVector):
        raise NotSupported("unsplit() by this kind of value")
    n = len(f.data)
    levels, places = yield from _groups(f, n, _drop(given, "unsplit"), "unsplit")
    if [len(v.data) for v in value.data] != [len(at) for at in places]:
        raise NotSupported("unsplit() of pieces of other lengths than the groups of f")
    if not n or not value.data:
        raise NotSupported("unsplit() of nothing")
    every = yield _run("c", *value.data)
    with reserve(n, "integer"):
        at, k = [None] * n, 0
        for group in places:
            for i in group:
                k += 1
                at[i - 1] = k
        return (yield _run("[", every, RVector("integer", at)))


# ---------------------------------------------------------------- try()

def try_(sess, call, args):
    given = dict(args)
    if "outFile" in given:
        raise NotSupported("try(outFile =)")
    try:
        value, shown = yield Visible(given["expr"])
        return value if shown else Invisible(value)
    except RError as e:
        err = e
    silent = "silent" in given and _flag((yield Force(given["silent"])), "try(silent =)")
    from ... import _error_text
    # (the message as the top level writes it, without the calls that led there)
    text = (err.top_level() if hasattr(err, "top_level") else _error_text(err.message, err.call)) + "\n"
    if not silent and sess.option("show.error.messages") is not False:
        sess.err(text)
    return Invisible(RVector("character", [text], {"class": chr_(["try-error"]), "condition": _ErrorCondition(err.message)}))


TABLE = {"identical": identical, "union": union, "intersect": intersect, "setdiff": setdiff, "setequal": setequal,
         "is.element": is_element, "as.factor": as_factor, "split": split, "unsplit": unsplit, "try": try_}
