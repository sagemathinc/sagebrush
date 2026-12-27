"""innerjoin, outerjoin and combinations: what lib/_matlab_fn/tables_join.py calls.

Rules: MathWorks' pages of the three functions. What those show only by example was taken from results that people
printed on MATLAB Answers: the suffix of a name in both tables is the variable the table was given as (a_t1, a_t2), and
a row without a match has '' in a cell array of character vectors and [] in another cell array. What neither settles is
refused, or said to be not confirmed where it is decided here."""

import numpy as np

import _matlab as _m
from _matlab import COLON, Cell, Char, Str, StrArr, Struct, ValueObj, _err
from _matlab_fn.tables_table import PER_VARIABLE, Table, caller_names, check_names, filler, first_meta, flag, height, made, options, rows_of, texts
from _matlab_fn._table_data import column, paired, values

ROW = -1  # the names of the rows, as a key

# ------------------------------------------------------------------ the arguments


def key_places(name, t, sub):
    """a table's keys as positions, ROW for the names of its rows"""
    if type(sub) in (Char, Str, StrArr, Cell):
        c = [ROW if s not in t.names and s in (t.dims[0], "Row") else t.var_places(Str(s))[0] for s in texts(sub, name + ": a key")]
    else:
        c = t.var_places(sub)
    if not c or len(set(c)) != len(c):
        raise _err("%s: name at least one key variable, each once." % name)
    if ROW in c and t.rows is None:
        raise _err("%s: the names of the rows can be a key only of tables that have them." % name)
    return c


def keys_of(name, a, b, opts):
    """the pairs of keys: positions in a, and in b"""
    if "Keys" in opts:
        if "LeftKeys" in opts or "RightKeys" in opts:
            raise _err("%s: Keys can't be combined with LeftKeys and RightKeys." % name)
        return key_places(name, a, opts["Keys"]), key_places(name, b, opts["Keys"])
    if ("LeftKeys" in opts) != ("RightKeys" in opts):
        raise _err("%s: LeftKeys and RightKeys are given together." % name)
    if "LeftKeys" in opts:
        ka, kb = key_places(name, a, opts["LeftKeys"]), key_places(name, b, opts["RightKeys"])
        if len(ka) != len(kb):
            raise _err("%s: LeftKeys and RightKeys must name the same number of variables." % name)
        if any(i == ROW != j for i, j in zip(ka, kb)):
            raise _err("%s: the left table's row names can't be matched with a variable of the right table: make them a variable first." % name)
        return ka, kb
    both = [n for n in a.names if n in b.names]
    if not both:
        raise _err("%s: the tables have no variable name in common: name the keys with LeftKeys and RightKeys." % name)
    return [a.names.index(n) for n in both], [b.names.index(n) for n in both]


def chosen(name, t, opts, which, default):
    if which not in opts:
        return default
    c = t.var_places(opts[which])
    if len(set(c)) != len(c):
        raise _err("%s: %s names a variable twice." % (name, which))
    return c


def choice(name, opts, which, known):
    """an option whose value is one of the texts known, the first by default"""
    if which not in opts:
        return known[0]
    s = (_m._text(opts[which]) or "").lower() if _m._istext(opts[which]) else None
    if s not in known:
        raise _err("%s: %s must be %s." % (name, which, " or ".join('"%s"' % x for x in known)))
    return s

# ------------------------------------------------------------------ which rows match


def key_table(t, c, names):
    """the keys as a table, a cell array of character vectors as strings"""
    vars = [_m._strarr(list(t.rows), (t.n, 1)) if j == ROW else t.vars[j] for j in c]
    return Table([_m.string_(v) if texts_in(v) else v for v in vars], names, t.n)


def texts_in(v):
    return type(v) is Cell and all(type(x) is Char and len(_m._dims(x)) == 2 and _m._dims(x)[0] <= 1 for x in v.a)


def same_values(name, x, y, var):
    """refuses numeric keys of two classes where converting one to the other's class would change a value: the pages
    don't say in which class they are compared"""
    p, q = _m.class_(x), _m.class_(y)
    if p == q or not (_m._isnumlike(x) and _m._isnumlike(y)):
        return
    for v, c in ((x, q), (y, p)):
        if c != "logical" and not np.array_equal(_m._arr(_m._B[c].call(1, [v])), _m._arr(v), equal_nan=_m._arr(v).dtype.kind == "f" and c in ("double", "single")):
            raise _err("%s: the key '%s' is %s in one table and %s in the other, and some of its values don't exist in both classes: "
                       "convert one of them first." % (name, var, p, q))


def row_keys(name, a, b, ka, kb):
    """a key for each row of a, and of b: equal for rows that match, in ascending order"""
    names = ["Key%d" % (i + 1) for i in range(len(ka))]
    said = ["Row" if j == ROW else a.names[j] for j in ka]
    x, y = key_table(a, ka, names), key_table(b, kb, names)
    for v, w, n in zip(x.vars, y.vars, said):
        same_values(name, v, w, n)
    if len(set(said)) == len(said):
        x.names, y.names = said, list(said)
    keys, _ = paired(name, x, y)
    left, right = keys[:a.n], keys[a.n:]
    # (whether two missing keys match isn't said on the pages: refused where it would matter)
    cells = [i != ROW and type(a.vars[i]) is Cell or j != ROW and type(b.vars[j]) is Cell for i, j in zip(ka, kb)]
    if a.n and b.n and blanks(x, cells, left) & blanks(y, cells, right):
        raise _err("%s: both tables have a row whose key is missing (NaN, NaT, <missing> or ''), and MATLAB's documentation doesn't say "
                   "whether they match: remove those rows first (rmmissing)." % name)
    return left, right


def blanks(t, cells, keys):
    """the keys of the rows with a missing value, None in its place; cells: which keys are a cell array in one of the
    tables, where '' is missing"""
    gone = []
    for v, empty, n in zip(t.vars, cells, t.names):
        for j in range(_m._prod(_m._dims(v)[1:])):
            xs, g = values(_m.index(v, [COLON, float(j + 1)]), n)
            gone.append([h or empty and len(x) == 0 for x, h in zip(xs, g)] if empty else g)
    return {tuple(None if g[i] else k for g, k in zip(gone, keys[i])) for i in range(t.n) if any(g[i] for g in gone)}


def matches(left, right, kind, stable):
    """the pairs of rows, -1 for none; kind: inner, full, left or right"""
    if kind == "right":
        return [(i, j) for j, i in matches(right, left, "left", True)] if stable else by_key(matches(left, right, "right", True), left, right)
    at = {}
    for j, k in enumerate(right):
        at.setdefault(k, []).append(j)
    none = [] if kind == "inner" else [-1]
    out = [(i, j) for i, k in enumerate(left) for j in at.get(k, none)]
    if kind == "full":
        have = set(left)
        out += [(-1, j) for j, k in enumerate(right) if k not in have]
    return out if stable else by_key(out, left, right)


def by_key(pairs, left, right):
    """in the keys' order; rows with the same key by their place in the left table, then in the right one (not confirmed
    where several rows of both match)"""
    return sorted(pairs, key=lambda p: (left[p[0]] if p[0] >= 0 else right[p[1]], p))

# ------------------------------------------------------------------ the result


def missing_row(name, v, var):
    """one row of missing values for a variable like v"""
    d = (1,) + tuple(_m._dims(v)[1:])
    if type(v) is Cell and v.a:
        text = all(type(x) is Char for x in v.a)
        return Cell([Char("") if text else _m._empty_double() for _ in range(_m._prod(d))], d)
    if type(v) in (Str, StrArr) or isinstance(v, ValueObj) and type(v) is not Table and hasattr(v, "fill"):
        return filler(v, 1)
    if type(v) not in (Char, Cell, Struct, Table) and _m._isnumlike(v) and _m._arr(v).dtype.kind in "fc":
        return _m._box(np.full(_m._stored(d), np.nan, dtype=_m._arr(v).dtype))
    raise _err("%s: some rows have no match, and MATLAB's documentation doesn't say what the variable '%s' of type %s holds there%s."
               % (name, var, _m.class_(v), ": convert it to double first" if _m._isnumlike(v) and type(v) is not Char else ""))


def taken(name, v, k, var):
    """the rows k of a variable, a missing value where k is -1"""
    if -1 not in k:
        return rows_of(v, k)
    gap, n = missing_row(name, v, var), height(v)
    return rows_of(_m.vcat([v, gap]) if n else gap, [n if i < 0 else i for i in k])


def merged(name, x, y, k, var):
    """a pair of keys as one variable: the left table's value, or the right one's in a row the left has no part in"""
    if all(i >= 0 for i, _ in k):
        return rows_of(x, [i for i, _ in k])
    if _m.class_(x) != _m.class_(y):
        raise _err("%s: merging the key '%s', %s in one table and %s in the other, is not supported in Sagebrush: convert one of them first."
                   % (name, var, _m.class_(x), _m.class_(y)))
    n = height(x)
    return rows_of(_m.vcat([x, y]) if n else y, [i if i >= 0 else n + j for i, j in k])


def row_names(name, a, b, ka, kb, k):
    """the names of the result's rows: none unless names of rows are a key and the left table has them"""
    if ROW not in kb or a.rows is None:
        return None
    if ROW not in ka and any(i < 0 for i, _ in k):
        raise _err("%s: the names of rows that only the right table has, where the left table's row names aren't a key, are not supported "
                   "in Sagebrush." % name)
    rows = [a.rows[i] if i >= 0 else b.rows[j] for i, j in k]
    if len(set(rows)) != len(rows):
        raise _err("%s: the result would have two rows of the same name: make the row names a variable first." % name)
    return rows


def suffixed(name, parts, said):
    """the variables' names, one that is in both tables with the name of its table's variable put to it"""
    sides = [{n for _, n, s in parts if s == q} for q in (0, 1)]
    twice = sides[0] & sides[1]
    if not twice:
        return [n for _, n, _ in parts]
    if len(said) < 2 or "" in said[:2] or said[0] == said[1]:
        raise _err("%s: '%s' is a name in both tables, and is told apart by the names of the tables: assign the two tables to "
                   "variables of different names first." % (name, sorted(twice)[0]))
    out = ["%s_%s" % (n, said[s]) if n in twice else n for _, n, s in parts]
    if len(set(out)) != len(out):
        raise _err("%s: a variable is already named as one that is in both tables would be: rename it first." % name)
    return out


def joined(name, nargout, a, b, args, more):
    said = caller_names()
    if type(a) is not Table or type(b) is not Table:
        raise _err("%s: both inputs must be tables, not %s and %s." % (name, _m.class_(a), _m.class_(b)))
    if nargout > 3:
        raise _err("Too many output arguments.", "MATLAB:maxlhs")
    opts = options(name, args, ("Keys", "LeftKeys", "RightKeys", "LeftVariables", "RightVariables", "RowOrder") + more)
    inner = name == "innerjoin"
    kind = "inner" if inner else choice(name, opts, "Type", ("full", "left", "right"))
    stable = choice(name, opts, "RowOrder", ("sorted", "stable")) == "stable"
    merge = "MergeKeys" in opts and flag(opts["MergeKeys"], name + ": MergeKeys")
    ka, kb = keys_of(name, a, b, opts)
    ca = chosen(name, a, opts, "LeftVariables", list(range(len(a.vars))))
    cb = chosen(name, b, opts, "RightVariables", [j for j in range(len(b.vars)) if not inner or j not in kb])
    one = {}
    if merge:
        for i, j in zip(ka, kb):
            if i == ROW:
                continue
            if j in cb and i not in ca:
                raise _err("%s: MergeKeys with a key that only RightVariables has is not supported in Sagebrush: name it in LeftVariables." % name)
            if i in ca:
                right_name = b.dims[0] if j == ROW else b.names[j]
                if a.names[i] != right_name:
                    raise _err("%s: MATLAB's documentation doesn't say how a merged key is named whose variables are '%s' and '%s': give them the "
                               "same name first%s." % (name, a.names[i], right_name, ", the row names as a variable" if j == ROW else ""))
                one[i] = j
        cb = [j for j in cb if j not in kb]
    left, right = row_keys(name, a, b, ka, kb)
    k = matches(left, right, kind, stable)
    ia, ib = [i for i, _ in k], [j for _, j in k]
    parts = [(i, a.names[i], 0) for i in ca] + [(j, b.names[j], 1) for j in cb]
    names = suffixed(name, parts, said)
    rows = row_names(name, a, b, ka, kb, k)
    vars = [merged(name, a.vars[j], key_table(b, [one[j]], [""]).vars[0] if one[j] == ROW else b.vars[one[j]], k, n) if s == 0 and j in one else
            taken(name, (b if s else a).vars[j], ib if s else ia, n) for j, n, s in parts]
    t = Table(vars, names, len(k), rows)
    # (the variables' units and descriptions stay with them, and the rest is as after [Tleft Tright], which the pages
    # call the result: not confirmed)
    for p in PER_VARIABLE:
        ma, mb = (x.meta.get(p) or [""] * len(x.vars) for x in (a, b))
        if any(ma) or any(mb):
            if any(ma[i] != mb[j] for i, j in one.items() if j != ROW):
                raise _err("%s: merging keys with different %s is not supported in Sagebrush: give them the same first." % (name, p))
            t.meta[p] = [(mb if s else ma)[j] for j, _, s in parts]
    first_meta([a, b], t)
    check_names(names, len(names), t.dims)
    return [t, column([i + 1 for i in ia]), column([j + 1 for j in ib])][:nargout] if nargout > 1 else t


def combinations(args):
    said = caller_names()
    for v in args:
        if not (_m._isnumlike(v) or type(v) in (Char, Str, StrArr, Cell, Struct) or isinstance(v, ValueObj) and hasattr(v, "fill")) or type(v) in (Table, _m.Sparse):
            raise _err("combinations: an input of type %s is not supported." % ("sparse" if type(v) is _m.Sparse else _m.class_(v)))
    sizes = [_m._numel(v) for v in args]
    total = _m._prod(sizes)
    vars, inner = [], total
    for v, n in zip(args, sizes):
        inner = inner // n if n else 0
        k = np.tile(np.repeat(np.arange(n, dtype=np.float64), inner), total // (n * inner)) if total else np.zeros(0)
        vars.append(rows_of(_m.index(v, [COLON]), k))
    return made(vars, [(said[j] if j < len(said) else "") or "Var%d" % (j + 1) for j in range(len(args))], {})
