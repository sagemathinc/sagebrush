"""Model frames and model matrices (design/rill.md §4): model.frame(), model.matrix() and I(), as R 4.5.3 gives
them (rill-tests/formula/), not its source.

model.frame(formula, data, na.action) reads the formula's terms (formula.py; a `.` stands for data's other columns),
evaluates each of its variables with data's columns in front of the global variables, and returns them as a data
frame of data's rows:

- a variable that isn't data's column is looked up and evaluated as R would at the top level; its errors are R's
  under "Calls: model.frame -> model.frame.default -> eval -> eval", without the
  call.  Every variable must have the first one's length, else "variable lengths differ (found
  for 'x')".
- na.action "na.omit" (R's default) or "na.exclude" drops each row with a missing value (NA or NaN, a missing
  string or level) and records them in the na.action attribute: their positions, named by their row names, of class
  "omit" or "exclude"; "na.pass" keeps them.
- the result's attributes are names, terms, row.names, class and na.action, in that order; its terms gain predvars
  (the variables) and dataClasses ("numeric", "logical", "character", "factor" or "ordered", by variable).

model.matrix(formula, data) builds the model frame (unless data is one already, with its terms) and gives a double
matrix of a column per coefficient, rows named by the frame's rows:

- "(Intercept)", a column of ones, when the terms have one; then each term's columns, in the terms' order.
- a number is one column, named by its variable; a factor (a string or a logical one too: strings' levels in R's
  order, a logical's FALSE and TRUE) is coded by treatment contrasts, a column per level but its first, named by
  the variable and the level ("gb"), where the factors matrix codes it 1, and by a column per level where it codes it
  2; without an intercept, the first term with a factor coded 1 codes it by every level instead.
- a term's columns are the products of its variables' columns, the first variable's varying fastest ("ga:hu gb:hu
  ga:hv gb:hv"), named by joining theirs with ":".
- its attributes: dim, dimnames, assign (each column's term, 0 the intercept's) and contrasts ("contr.treatment" for
  each factor, string or logical variable of the frame but the response, in a term or not, as a list named by
  variable).
"""

from . import mem
from .eval import PLAIN, NotSupported, RError, Shortened, pipes_only
from .values import MISSING, NULL, Lang, RList, RVector, Sym, cplx_na, sym

# a number's one pick in a term's plan, shared
_NUMBER_PICK = (None,)
NA_ACTIONS = {"na.omit": "omit", "na.exclude": "exclude", "na.pass": None}
# a Python string's widest storage for one character (UCS-4)
NAME_CHAR_BYTES = 4


def _factors():
    from . import factors
    return factors


def I(sess, call, args):
    """I(x): x with "AsIs" in front of its classes."""
    x = args[0][1]
    if not isinstance(x, RVector):
        raise NotSupported("I() of this kind of value")
    attrs = dict(x.attrs or {})
    old = attrs.get("class")
    cls = ["AsIs"] + [c for c in (old.data if old is not None else []) if c != "AsIs"]
    attrs["class"] = RVector("character", cls)
    with mem.reserve(len(x.data), x.type):
        return RVector(x.type, list(x.data), attrs)


def is_asis(v):
    c = v.attrs.get("class") if isinstance(v, RVector) and v.attrs else None
    return c is not None and list(c.data) == ["AsIs"]


def _data_class(v):
    f = _factors()
    if f.is_factor(v):
        return "ordered" if "ordered" in v.attrs["class"].data else "factor"
    if _is_date(v):
        # (.MFclass's "other": is.numeric() of a Date is FALSE, R 4.5.3)
        return "other"
    return {"logical": "logical", "integer": "numeric", "double": "numeric", "character": "character"}.get(
        v.type, "other")


def _is_date(v):
    """A Date vector: a numeric vector classed "Date" and nothing else but names (R 4.5.3 keeps it a Date column)."""
    c = v.attrs.get("class") if v.attrs else None
    return (v.type in ("integer", "double") and c is not None and list(c.data) == ["Date"]
            and set(v.attrs) <= {"class", "names"})


def _missing_at(v, i):
    e = v.data[i]
    if e is None:
        return True
    if v.type == "double":
        return e != e
    if v.type == "complex":
        return cplx_na(e) or e != e
    return False


def _check_environment(sess, formula, fn):
    """Refuse what R evaluates in an environment Rill doesn't have: a call inside with() (R looks a variable up in
    the formula's environment, not the caller's), or a formula made inside with() (R's environment is with()'s)."""
    from .formula import GLOBAL_ENV, LEXICAL_ENV
    made = formula.attrs.get(".Environment", GLOBAL_ENV)
    if not pipes_only(sess.frame):
        raise NotSupported("%s() inside a user closure" % fn)
    if sess.scopes:
        # (with(NULL, ...) too: its assignments go where R's don't, and a nested model frame's lookups differ)
        raise NotSupported("%s() inside with()" % fn)
    if made is LEXICAL_ENV:
        raise NotSupported("%s() of a formula made in a non-global environment" % fn)
    if made is not GLOBAL_ENV and made.frame is None:
        raise NotSupported("%s() of a formula made inside with()" % fn)
    check_pipes(sess, made, fn, lambda: _looked_up(formula, fn))


def check_pipes(sess, made, fn, looked_up):
    """Refuse a formula whose environment, made, isn't the one looked_up()'s names are looked up in.
    (Its variables are looked up where the call runs: a pipe between there and where the formula was made must not
    # have one of them: v <- 1:4; f <- v ~ k; d %>% { v <- .$p; aggregate(f, ., sum) } takes the first v, R 4.5.3.)"""
    frame, names = sess.frame, None
    while frame is not made.frame:
        if frame is None:
            raise NotSupported("%s() of a formula made in another pipe" % fn)
        names = looked_up() if names is None else names
        if any(n in names for n in frame.bindings):
            raise NotSupported("%s() of a formula made outside the pipe that has its variables" % fn)
        frame = frame.parent


def _looked_up(formula, fn):
    """The names formula's evaluation may look up: but for a "." that is a term by itself on the right, or all of
    aggregate()'s left side, which stands for data's other columns."""
    from .formula import FORMULA_OPS

    def names(e, terms):
        if isinstance(e, Sym):
            return set() if terms and e.name == "." else {e.name}
        if not isinstance(e, Lang):
            return set()
        terms = terms and isinstance(e.fn, Sym) and e.fn.name in FORMULA_OPS
        return names(e.fn, False).union(*(names(a, terms) for _, a in e.args))

    sides = [a for _, a in formula.args]
    found = names(sides[-1], True)
    if len(sides) == 2 and not (fn == "aggregate" and isinstance(sides[0], Sym) and sides[0].name == "."):
        found |= names(sides[0], False)
    return found


def _eval_variable(sess, expr, columns):
    """One variable's value, data's columns in front of the global variables."""
    if isinstance(expr, type(sym("x"))) and columns is not None and expr.name in columns:
        return columns[expr.name]
    saved = sess.data_columns, sess.visible
    # (an empty mapping, not None, for a frame without data: the guard on assignments stays on, R 4.5.3 keeps a
    # nested model.frame()'s assignments local too)
    sess.data_columns = columns if columns is not None else {}
    try:
        return sess.evaluate(expr)
    except RError as err:
        if err.call is None:
            err.call = PLAIN
        if err.frames is not None:
            # (R lists the functions below eval, and shortens a long line: not fitted yet)
            raise NotSupported("an error inside a function a model frame's variable calls")
        err.frames = ["model.frame", "model.frame.default", "eval", "eval"]
        raise
    finally:
        sess.data_columns, sess.visible = saved


def model_frame(sess, call, args):
    """model.frame(formula, data = NULL, na.action): see the module's docstring."""
    from .formula import is_formula, terms_formula
    from .frames import _auto_rows, is_df, make_df, make_unique, nrow_of
    from .lists import names_of
    formula, data, action = MISSING, NULL, "na.omit"
    for name, v in args:
        if name == "formula":
            formula = v
        elif name == "data":
            data = v
        elif name == "na.action":
            if v is NULL:
                # (no action: every row kept, R 4.5.3)
                action = "na.pass"
                continue
            if not (isinstance(v, RVector) and v.type == "character" and len(v.data) == 1 and v.data[0] in NA_ACTIONS):
                raise NotSupported("model.frame() with this na.action =")
            action = v.data[0]
        else:
            raise NotSupported("model.frame() with these arguments")
    if not is_formula(formula):
        raise NotSupported("model.frame() of this kind of value")
    _check_environment(sess, formula, "model.frame")
    if data is not NULL and not is_df(data):
        raise NotSupported("model.frame() with this data =")
    columns = _columns(data) if data is not NULL else None
    if "terms" in formula.attrs["class"].data:
        t = formula
    else:
        try:
            t = terms_formula(formula, False, PLAIN,
                              sess.warn, data_names=list(data.attrs["names"].data) if columns is not None else None)
        except RError as err:
            err.frames = ["model.frame", "model.frame.default", "terms", "terms.formula"]
            raise
    exprs = [e for _, e in t.attrs["variables"].args]
    labels = [_label(e) for e in exprs]
    values = []
    for e, label in zip(exprs, labels):
        v = _eval_variable(sess, e, columns)
        f = _factors()
        if not (isinstance(v, RVector) and (not v.attrs or f.is_factor(v) or is_asis(v) or set(v.attrs) == {"names"}
                                            or _is_date(v))):
            raise NotSupported("a model frame's variable of this kind")
        if values and len(v.data) != len(values[0].data):
            raise RError("variable lengths differ (found for '%s')" % label, call)
        values.append(v)
    if values:
        n = len(values[0].data)
    elif data is not NULL:
        n = nrow_of(data)
    else:
        n = 0
    data_rows = data is not NULL and nrow_of(data) == n
    kind = NA_ACTIONS[action]
    # (the rows kept, a flag each; the columns, the row names and the dropped rows' positions and names, each at
    # most n; the frame's and the terms' attribute lists)
    k = len(values)
    with mem.reserve(n, "logical", *[(n, v.type) for v in values], (2 * n, "integer"), (5 * n, "character"),
                     (2 * k + 16, "list")):
        # (the frame's own row names, 1..n, built within the reservation)
        own = names_of(values[0]) if data is NULL and values and t.attrs["response"].data[0] else None
        if own is not None:
            # (without data, a response's names are the rows', R 4.5.3)
            rows = RVector("character", make_unique(["NA" if s is None else s for s in own.data]))
        else:
            rows = data.attrs["row.names"] if data_rows else _auto_rows(n)
        keep = [True] * n
        if kind is not None:
            for v in values:
                for i in range(n):
                    if keep[i] and _missing_at(v, i):
                        keep[i] = False
        dropped = [i for i in range(n) if not keep[i]]
        if dropped:
            cols = [_take(v, keep) for v in values]
            rn = RVector(rows.type, [x for x, kp in zip(rows.data, keep) if kp])
        else:
            cols = values
            # (never automatic ones: data.frame(m, w = c(a = 1, b = 2, c = 3)) keeps m's 1 2 3, R 4.5.3)
            rn = RVector(rows.type, rows.data)
        tattrs = dict(t.attrs)
        tattrs["predvars"] = t.attrs["variables"]
        tattrs["dataClasses"] = RVector("character", [_data_class(v) for v in values],
                                        {"names": RVector("character", list(labels))})
        df = make_df(cols, list(labels), rn)
        attrs = {"names": df.attrs["names"], "terms": Lang(t.fn, t.args, tattrs), "row.names": rn,
                 "class": df.attrs["class"]}
        if dropped:
            attrs["na.action"] = RVector("integer", [i + 1 for i in dropped], {
                "names": RVector("character", [str(rows.data[i]) for i in dropped]),
                "class": RVector("character", [kind])})
        return RList(df.data, attrs)


def _columns(df):
    """A data frame's columns by name, the first of a repeated name (R 4.5.3: with two columns x, x is the
    first)."""
    columns = {}
    for name, col in zip(df.attrs["names"].data, df.data):
        if name not in columns:
            columns[name] = col
    return columns


def _label(e):
    from . import fmt
    return fmt.deparse(e)


def _take(v, keep):
    attrs = None
    if v.attrs:
        attrs = dict(v.attrs)
        nm = attrs.get("names")
        if nm is not None:
            attrs["names"] = RVector("character", [x for x, kp in zip(nm.data, keep) if kp])
    return RVector(v.type, [x for x, kp in zip(v.data, keep) if kp], attrs)


def _codes(v, label):
    """A non-numeric variable as a factor's (codes, levels): 0-based codes, None where missing (its row is NA in
    every column the variable is part of, R 4.5.3 with a frame kept by na.pass)."""
    f = _factors()
    if f.is_factor(v):
        if "ordered" in v.attrs["class"].data:
            raise NotSupported("model.matrix() of an ordered factor (polynomial contrasts)")
        # (NA as a level names its columns "NA", R 4.5.3)
        levels = ["NA" if l is None else l for l in f.levels_of(v)]
        codes = [None if c is None else c - 1 for c in v.data]
    elif v.type == "logical":
        levels = ["FALSE", "TRUE"]
        codes = [None if e is None else int(e) for e in v.data]
    elif v.type == "character":
        # (sorted by their collation keys as collate.Sorting admits them: held when they fit, else built two at a
        # time, R 4.5.3 sorts long accented strings in a small heap)
        from .collate import Sorting
        strings = (e for e in v.data if e is not None)
        with Sorting(lambda extra: mem.reserve(0, "list", extra_bytes=extra), strings) as skey:
            levels = f._sorted_unique(v, skey)
        at = {s: k for k, s in enumerate(levels)}
        codes = [None if e is None else at[e] for e in v.data]
    else:
        raise NotSupported("model.matrix() of a variable of this kind")
    if len(levels) < 2:
        raise NotSupported("model.matrix() of a factor of one level")
    return codes, levels


def _matrix_frame(sess, call, obj, data):
    """model.matrix.default's model frame: the terms (with data), then model.frame() of them, its errors under R's
    frames (R 4.5.3 shortens the line to "model.matrix ... model.matrix.default")."""
    from .formula import terms_formula
    from .frames import is_df
    t = obj
    if "terms" not in obj.attrs["class"].data:
        try:
            t = terms_formula(obj, False, PLAIN,
                              sess.warn, data_names=list(data.attrs["names"].data) if is_df(data) else None)
        except RError as err:
            err.frames = ["model.matrix", "model.matrix.default", "terms", "terms.formula"]
            raise
    try:
        return model_frame(sess, call, [("formula", t), ("data", data)])
    except RError as err:
        if err.call is call:
            err.call = PLAIN
            err.frames = ["model.frame", "model.frame.default"]
        if err.frames and err.frames[0] == "model.frame":
            err.frames = [Shortened("model.matrix ... model.matrix.default")] + err.frames
        raise


def model_matrix(sess, call, args):
    """model.matrix(object, data): see the module's docstring."""
    from .formula import is_formula
    from .frames import is_df
    obj, data = MISSING, NULL
    for name, v in args:
        if name == "object":
            obj = v
        elif name == "data":
            data = v
        else:
            raise NotSupported("model.matrix() with these arguments")
    if not is_formula(obj):
        raise NotSupported("model.matrix() of this kind of value")
    _check_environment(sess, obj, "model.matrix")
    if data is not NULL and not is_df(data):
        raise NotSupported("model.matrix() with this data =")
    if data is not NULL and "terms" in data.attrs:
        # (a model frame is used as it is, its columns read by the terms of the object given: R 4.5.3,
        # model.matrix(y ~ z, m) of a frame of y ~ x + z has the columns (Intercept) and z)
        mf = data
        if "terms" in obj.attrs["class"].data:
            t = obj
        else:
            from .formula import terms_formula
            try:
                t = terms_formula(obj, False, PLAIN,
                                  sess.warn, data_names=list(data.attrs["names"].data))
            except RError as err:
                err.frames = ["model.matrix", "model.matrix.default", "terms", "terms.formula"]
                raise
    else:
        mf = _matrix_frame(sess, call, obj, data)
        t = mf.attrs["terms"]
    columns = _columns(mf)
    exprs = [e for _, e in t.attrs["variables"].args]
    labels = [_label(e) for e in exprs]
    here = Lang(sym("model.matrix.default"), list(call.args))
    if any(label not in columns for label in labels):
        # (a model frame given as data must hold every variable, the response's too: R 4.5.3,
        # model.matrix(z ~ x, m) of a frame of y ~ x)
        err = RError("model frame and formula mismatch in model.matrix()", here)
        err.frames = ["model.matrix", "model.matrix.default"]
        raise err
    n = len(mf.attrs["row.names"].data)
    factors = t.attrs["factors"]
    nv = len(labels)
    terms = list(t.attrs["term.labels"].data)
    intercept = t.attrs["intercept"].data[0] == 1
    # (a term that is the response alone is dropped, its columns none, with R's two warnings: R 4.5.3,
    # model.matrix(y ~ y + x, d) has (Intercept) and x, assign 0 2; an interaction with the response is kept)
    response = t.attrs["response"].data[0] if "response" in t.attrs else 0
    dropped = None
    if response:
        for j in range(len(terms)):
            if [i for i in range(nv) if factors.data[j * nv + i]] == [response - 1]:
                dropped = j
                sess.warn("the response appeared on the right-hand side and was dropped", here)
                sess.warn("problem with term %d in model.matrix: no columns are assigned" % (j + 1), here)
    # (each used variable's levels, counted without building them: a factor's may outnumber the rows; a variable
    # no kept term uses, the response's, costs nothing, R 4.5.3 builds y ~ x of a 12,000-level response)
    f = _factors()
    levels = 0
    for i in range(nv):
        v = columns[labels[i]]
        if not isinstance(v, RVector) or not any(factors.data[j * nv + i] for j in range(len(terms)) if j != dropped):
            continue
        levels += len(v.attrs["levels"].data) if f.is_factor(v) else 2 if v.type == "logical" else (
            len(v.data) if v.type == "character" else 0)
    # (each term's plan: a list of its parts, a tuple and a range for each variable in it; counted from the factors
    # matrix without building anything, R 4.5.3 builds (g0 + ... + g139)^2's 9,870 terms)
    entries = sum(1 for c in factors.data if c)
    # (each factor's codes and levels, an integer and a string per row at most and a level each, held while the
    # matrix is built, and the terms' plans; a term's picks of the levels are ranges, built as the columns are)
    with mem.reserve(0, "list", (n * nv, "integer"), (n * nv + levels, "character"),
                     (8 * len(terms) + 24 * entries, "list")):
        return _model_matrix(columns, exprs, labels, n, factors, nv, terms, intercept, mf, dropped, response)


def _model_matrix(columns, exprs, labels, n, factors, nv, terms, intercept, mf, dropped, response):
    # (each variable's columns: numbers as one, factors as (codes, levels), read from the frame by label)
    kinds = {}
    for j in range(len(terms)):
        if j == dropped:
            continue
        for i in range(nv):
            if factors.data[j * nv + i] and i not in kinds:
                v = columns[labels[i]]
                if v.attrs and "dim" in v.attrs:
                    raise NotSupported("model.matrix() of a matrix variable")
                f = _factors()
                if v.type in ("integer", "double") and not f.is_factor(v):
                    kinds[i] = None
                else:
                    kinds[i] = _codes(v, labels[i])
    # (each term's parts: per variable, the columns it contributes, as (label, level) pairs.  Without an intercept,
    # the first term holding a factor codes a factor coded 1 by every level; after it, contrasts again, R 4.5.3:
    # g:h + g - 1, in that order, has gb but not ga)
    full_once = not intercept
    term_parts = []
    for j in range(len(terms)):
        if j == dropped:
            term_parts.append(None)
            continue
        parts = []
        has_factor = False
        for i in range(nv):
            code = factors.data[j * nv + i]
            if not code:
                continue
            kind = kinds[i]
            if kind is None:
                parts.append((i, _NUMBER_PICK))
                continue
            # (a factor other than the response uses up the full coding: R 4.5.3, after the response's x:g in
            # g ~ g + x:g + h - 1 (keep.order) h still has hv and hw)
            has_factor = has_factor or i != response - 1
            # (nor is the response coded by every level for want of an intercept: R 4.5.3, g ~ x + g:x - 1 has gb:x)
            full = code == 2 or (code == 1 and full_once and i != response - 1)
            parts.append((i, range(0 if full else 1, len(kind[1]))))
        if has_factor:
            full_once = False
        term_parts.append(parts)
    # (the columns counted before any is planned: the plan holds a name, a term and its picks per column)
    # (and the characters of their names, each a part's name per variable joined by ":", and the parts' own names:
    # a level's name may be long)
    p = (1 if intercept else 0)
    chars = 0
    for parts in term_parts:
        if parts is None:
            continue
        k = 1
        for _, picks in parts:
            k *= len(picks)
        p += k
        for i, picks in parts:
            part_chars = sum(len(labels[i]) + (0 if c is None else len(kinds[i][1][c])) for c in picks)
            # (each of this part's names in k // len(picks) columns, and once as the part's own name)
            chars += part_chars * (k // len(picks) + 1) + k
    # (the contrasts list every factor but the response: R 4.5.3, g ~ g + x:g + h - 1 lists h alone)
    # (every factor, string or logical variable of the frame but the response, whether a term holds it or not: R 4.5.3,
    # y ~ y:x + x:h - x:h lists h)
    f = _factors()
    factor_vars = [i for i in range(nv) if i != response - 1 and (kinds.get(i) is not None or (
        i not in kinds and isinstance(columns[labels[i]], RVector) and (
            f.is_factor(columns[labels[i]]) or columns[labels[i]].type in ("logical", "character"))))]
    # (an ordered factor's contrasts are contr.poly, R 4.5.3; one in no term is only named.  A factor or strings of
    # one level in no term is R's contrasts error, refused as one in a term is)
    contrast_names = []
    for i in factor_vars:
        v = columns[labels[i]]
        if i not in kinds and v.type != "logical":
            # (strings: whether a second distinct one is there, read until it is; nothing is built)
            if f.is_factor(v):
                levels = len(v.attrs["levels"].data)
            else:
                strings = (e for e in v.data if e is not None)
                first = next(strings, None)
                levels = (first is not None) + any(e != first for e in strings)
            if levels < 2:
                raise NotSupported("model.matrix() of a factor of one level")
        cls = v.attrs.get("class") if v.attrs else None
        contrast_names.append("contr.poly" if cls is not None and "ordered" in cls.data else "contr.treatment")
    rn = mf.attrs["row.names"].data
    # (the matrix, a column being built and its previous step, its row and column names, the assign vector, the
    # contrasts' list, and the plan: a slot, a name and a list of picks per column)
    with mem.reserve(n * p, "double", (2 * n, "double"), (n + 2 * p + len(factor_vars), "character"),
                     (p, "integer"), (len(factor_vars) + 4 + 2 * p + nv * p, "list"),
                     extra_bytes=NAME_CHAR_BYTES * chars):
        plan = [("(Intercept)", 0, [])] if intercept else []
        for j, parts in enumerate(term_parts):
            if parts is None:
                continue
            cols = [("", [])]
            for i, picks in parts:
                part = [(labels[i] if k is None else labels[i] + kinds[i][1][k], (i, k)) for k in picks]
                cols = [((name + ":" + pn) if name else pn, ps + [pick]) for pn, pick in part for name, ps in cols]
            plan.extend((name, j + 1, ps) for name, ps in cols)
        data_out = []
        for name, j, picks in plan:
            col = [1.0] * n
            for i, k in picks:
                if k is None:
                    v = columns[labels[i]].data
                    col = [None if (a is None or b is None) else a * float(b) for a, b in zip(col, v)]
                else:
                    codes = kinds[i][0]
                    col = [None if (a is None or codes[r] is None) else (a if codes[r] == k else a * 0.0)
                           for r, a in enumerate(col)]
            data_out.extend(col)
        # (no rows: NULL row names; no columns: NULL column names, R 4.5.3)
        attrs = {"dim": RVector("integer", [n, p]),
                 "dimnames": RList([RVector("character", [str(x) for x in rn]) if n else NULL,
                                    RVector("character", [name for name, _, _ in plan]) if p else NULL]),
                 "assign": RVector("integer", [j for _, j, _ in plan])}
        if factor_vars:
            # (named by the variable: a name as it is, without the backticks or escapes its columns' names keep,
            # R 4.5.3)
            names = [exprs[i].name if isinstance(exprs[i], Sym) else labels[i] for i in factor_vars]
            attrs["contrasts"] = RList([RVector("character", [c]) for c in contrast_names],
                                       {"names": RVector("character", names)})
        return RVector("double", data_out, attrs)


ENTRIES = {"model.frame": model_frame, "model.matrix": model_matrix, "I": I}
