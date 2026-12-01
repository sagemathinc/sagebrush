"""Model frames and model matrices (design/rill.md §4): model.frame(), model.matrix() and I(), as R 4.5.3 gives
them (rill-tests/formula/), not its source.

model.frame(formula, data, na.action) reads the formula's terms (formula.py; a `.` stands for data's other columns),
evaluates each of its variables with data's columns in front of the global variables, and returns them as a data
frame of data's rows:

- a variable that isn't data's column is looked up and evaluated as R would at the top level; its errors are R's
  under "Calls: model.frame -> model.frame.default -> eval -> eval", an unknown name's naming
  eval(predvars, data, env).  Every variable must have the first one's length, else "variable lengths differ (found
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
  each factor, as a list named by variable).
"""

from . import mem
from .eval import NotSupported, RError
from .values import MISSING, NULL, Lang, RList, RVector, cplx_na, sym

NA_ACTIONS = {"na.omit": "omit", "na.exclude": "exclude", "na.pass": None}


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
    return {"logical": "logical", "integer": "numeric", "double": "numeric", "character": "character"}.get(
        v.type, "other")


def _missing_at(v, i):
    e = v.data[i]
    if e is None:
        return True
    if v.type == "double":
        return e != e
    if v.type == "complex":
        return cplx_na(e) or e != e
    return False


def _eval_variable(sess, expr, columns):
    """One variable's value, data's columns in front of the global variables (R's eval(predvars, data, env))."""
    if isinstance(expr, type(sym("x"))) and columns is not None and expr.name in columns:
        return columns[expr.name]
    saved = sess.data_columns, sess.visible
    sess.data_columns = columns
    try:
        return sess.evaluate(expr)
    except RError as err:
        if err.call is None:
            err.call = Lang(sym("eval"), [(None, sym("predvars")), (None, sym("data")), (None, sym("env"))])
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
    from .frames import _auto_rows, is_df, make_df, nrow_of
    formula, data, action = MISSING, NULL, "na.omit"
    for name, v in args:
        if name == "formula":
            formula = v
        elif name == "data":
            data = v
        elif name == "na.action":
            if not (isinstance(v, RVector) and v.type == "character" and len(v.data) == 1 and v.data[0] in NA_ACTIONS):
                raise NotSupported("model.frame() with this na.action =")
            action = v.data[0]
        else:
            raise NotSupported("model.frame() with these arguments")
    if not is_formula(formula):
        raise NotSupported("model.frame() of this kind of value")
    if data is not NULL and not is_df(data):
        raise NotSupported("model.frame() with this data =")
    columns = dict(zip(data.attrs["names"].data, data.data)) if data is not NULL else None
    if "terms" in formula.attrs["class"].data:
        t = formula
    else:
        try:
            t = terms_formula(formula, False, Lang(sym("terms.formula"), [(None, sym("formula")), ("data", sym("data"))]),
                              sess.warn, data_names=list(columns) if columns is not None else None)
        except RError as err:
            err.frames = ["model.frame", "model.frame.default", "terms", "terms.formula"]
            raise
    exprs = [e for _, e in t.attrs["variables"].args]
    labels = [_label(e) for e in exprs]
    values = []
    for e, label in zip(exprs, labels):
        v = _eval_variable(sess, e, columns)
        f = _factors()
        if not (isinstance(v, RVector) and (not v.attrs or f.is_factor(v) or is_asis(v) or set(v.attrs) == {"names"})):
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
    rows = data.attrs["row.names"] if data is not NULL and nrow_of(data) == n else _auto_rows(n)
    kind = NA_ACTIONS[action]
    # (the rows kept, a flag each; the columns, the row names and the dropped rows' positions and names, each at
    # most n; the frame's and the terms' attribute lists)
    k = len(values)
    with mem.reserve(n, "logical", *[(n, v.type) for v in values], (2 * n, "integer"), (2 * n, "character"),
                     (2 * k + 16, "list")):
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
            rn = rows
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
    """A non-numeric variable as a factor's (codes, levels): 0-based codes, None where missing."""
    f = _factors()
    if f.is_factor(v):
        if "ordered" in v.attrs["class"].data:
            raise NotSupported("model.matrix() of an ordered factor (polynomial contrasts)")
        levels = list(f.levels_of(v))
        codes = [None if c is None else c - 1 for c in v.data]
    elif v.type == "logical":
        levels = ["FALSE", "TRUE"]
        codes = [None if e is None else int(e) for e in v.data]
    elif v.type == "character":
        levels = f._sorted_unique(v)
        at = {s: k for k, s in enumerate(levels)}
        codes = [None if e is None else at[e] for e in v.data]
    else:
        raise NotSupported("model.matrix() of a variable of this kind")
    if any(c is None for c in codes):
        raise NotSupported("model.matrix() of a factor with missing values")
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
        head = [(None, sym("object"))] + ([("data", sym("data"))] if data is not NULL else [])
        try:
            t = terms_formula(obj, False, Lang(sym("terms.formula"), head),
                              sess.warn, data_names=list(data.attrs["names"].data) if is_df(data) else None)
        except RError as err:
            err.frames = ["model.matrix", "model.matrix.default", "terms", "terms.formula"]
            raise
    try:
        return model_frame(sess, call, [("formula", t), ("data", data)])
    except RError as err:
        if err.call is call:
            err.call = Lang(sym("model.frame.default"), [(None, sym("object")), (None, sym("data")),
                                                         ("xlev", sym("xlev"))])
            err.frames = ["model.frame", "model.frame.default"]
        if err.frames and err.frames[0] == "model.frame":
            err.frames = ["model.matrix ... model.matrix.default"] + err.frames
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
    if data is not NULL and not is_df(data):
        raise NotSupported("model.matrix() with this data =")
    if data is not NULL and "terms" in data.attrs:
        mf = data
        t = obj if "terms" in obj.attrs["class"].data else data.attrs["terms"]
    else:
        mf = _matrix_frame(sess, call, obj, data)
        t = mf.attrs["terms"]
    columns = dict(zip(mf.attrs["names"].data, mf.data))
    labels = [_label(e) for _, e in t.attrs["variables"].args]
    n = len(mf.attrs["row.names"].data)
    factors = t.attrs["factors"]
    nv = len(labels)
    terms = list(t.attrs["term.labels"].data)
    intercept = t.attrs["intercept"].data[0] == 1
    # (each factor's codes and levels, an integer and a string per row at most, held while the matrix is built)
    with mem.reserve(0, "list", (n * nv, "integer"), (n * nv, "character")):
        return _model_matrix(columns, labels, n, factors, nv, terms, intercept, mf)


def _model_matrix(columns, labels, n, factors, nv, terms, intercept, mf):
    # (each variable's columns: numbers as one, factors as (codes, levels), read from the frame by label)
    kinds = {}
    for j in range(len(terms)):
        for i in range(nv):
            if factors.data[j * nv + i] and i not in kinds:
                if labels[i] not in columns:
                    raise NotSupported("model.matrix() of a variable not in its data")
                v = columns[labels[i]]
                if v.attrs and "dim" in v.attrs:
                    raise NotSupported("model.matrix() of a matrix variable")
                f = _factors()
                if v.type in ("integer", "double") and not f.is_factor(v):
                    kinds[i] = None
                else:
                    kinds[i] = _codes(v, labels[i])
    # (the column plan: per term, its variables' parts, each (name, a number's index or a factor's level, or the
    # intercept), counted before anything is built)
    full_once = not intercept
    plan = [("(Intercept)", 0, [])] if intercept else []
    for j in range(len(terms)):
        parts = [[("", None)]]
        for i in range(nv):
            code = factors.data[j * nv + i]
            if not code:
                continue
            kind = kinds[i]
            if kind is None:
                parts.append([(labels[i], (i, None))])
                continue
            full = code == 2
            if code == 1 and full_once:
                full, full_once = True, False
            levels = kind[1]
            parts.append([(labels[i] + levels[k], (i, k)) for k in range(0 if full else 1, len(levels))])
        cols = [("", [])]
        for part in parts[1:]:
            cols = [((name + ":" + pn) if name else pn, picks + [pick]) for pn, pick in part for name, picks in cols]
        plan.extend((name, j + 1, picks) for name, picks in cols)
    p = len(plan)
    if p == 0:
        raise NotSupported("a model matrix of no columns")
    factor_vars = [i for i in range(nv) if kinds.get(i) is not None]
    rn = mf.attrs["row.names"].data
    # (the matrix, its row and column names, the assign vector and the contrasts' list)
    # (the matrix, a column being built and its previous step, its row and column names, the assign vector and the
    # contrasts' list)
    with mem.reserve(n * p, "double", (2 * n, "double"), (n + p + len(factor_vars), "character"), (p, "integer"),
                     (len(factor_vars) + 4, "list")):
        data_out = []
        for name, j, picks in plan:
            col = [1.0] * n
            for i, k in picks:
                if k is None:
                    v = columns[labels[i]].data
                    col = [None if (a is None or b is None) else a * float(b) for a, b in zip(col, v)]
                else:
                    codes = kinds[i][0]
                    col = [None if a is None else (a if codes[r] == k else a * 0.0) for r, a in enumerate(col)]
            data_out.extend(col)
        attrs = {"dim": RVector("integer", [n, p]),
                 "dimnames": RList([RVector("character", [str(x) for x in rn]),
                                    RVector("character", [name for name, _, _ in plan])]),
                 "assign": RVector("integer", [j for _, j, _ in plan])}
        if factor_vars:
            attrs["contrasts"] = RList([RVector("character", ["contr.treatment"]) for _ in factor_vars],
                                       {"names": RVector("character", [labels[i] for i in factor_vars])})
        return RVector("double", data_out, attrs)


ENTRIES = {"model.frame": model_frame, "model.matrix": model_matrix, "I": I}
