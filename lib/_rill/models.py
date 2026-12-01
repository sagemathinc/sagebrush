"""Model frames (design/rill.md §4): model.frame() and I(), as R 4.5.3 gives them (rill-tests/formula/), not its
source.  model.matrix() follows here.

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
                              list(columns) if columns is not None else None)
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


ENTRIES = {"model.frame": model_frame, "I": I}
