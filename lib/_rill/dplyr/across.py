"""across(), pick(), if_any(), if_all(), cur_column() and where() (dplyr 1.2.1, tidyselect 1.2.1), and group_modify(),
group_map() and group_walk(): what they do, observed as black boxes on R 4.5.3 (rill-tests/dplyr/test_7.R).

- across(.cols, .fns, .names =) is a tibble of the selected columns, each through each function; the verbs put an
  unnamed data frame's columns among theirs (attach.py, groups.py), all computed before any is set:
  mutate(d, across(c(x, y), ~ .x + x)) adds the x there was.
- .cols selects among the mask's columns but the grouping variables, where()'s predicate seeing whole columns, not a
  group's part.
- A formula or a function written in the call sees the columns, as rlang's quosures make it: its enclosing frame here
  is one of the mask's columns (mask.py's column_frame).  A function from a variable keeps its own environment.
"""

from ..eval import Callback, LazyArg, NotSupported, RError, _Promise
from ..fmt import deparse_symbol
from ..frames import is_df, nrow_of
from ..values import MISSING, NULL, Lang, RBuiltin, RClosure, RList, RVector, Sym
from .mask import MASKS, ColumnFrame, _call_text, column_frame, jumps
from .frame import classed, columns, take, tibble_of
from .rlang import OUTSIDE, RlangError, qualified_by
from .tidyselect import Names, SelectError, select_columns

# (the column each running function of across()'s was given, innermost last: cur_column()'s answer)
_COLUMN = []
_LAMBDA = {}


class Plan:
    """An unnamed argument across(), pick(), if_any() or if_all() that a grouped verb evaluates in each group: dplyr
    1.2.1 selects its columns and reads .names once, and computes across()'s columns one after the other, each in
    every group (a function's side effects show the order)."""

    def __init__(self, expr, whole=False):
        self.expr = expr
        # (the columns selected, .names as a function, each mask's functions; the column across() computes now, None
        # for all of them, and how many there are)
        self.chosen = self.name_of = None
        self.fns = {}
        # (what an argument that isn't a formula or a function's definition gave, by expression: evaluated once)
        self.values = {}
        self.now, self.count = None if whole else 0, 0


PLANS = []


def _plan(call):
    # (the evaluator may hand a builtin another call object, with the same arguments)
    return PLANS[-1] if PLANS and PLANS[-1] is not None and PLANS[-1].expr.args is call.args else None


def _evaluated(sess, call, e):
    plan = _plan(call)
    if plan is None:
        return sess.evaluate(e)
    if id(e) not in plan.values:
        plan.values[id(e)] = sess.evaluate(e)
    return plan.values[id(e)]


def planned(name, e, whole=False):
    return Plan(e, whole) if name is None and any(_calls(e, f) for f in ("across", "pick", "if_any", "if_all")) else None


def in_groups(count, plan, value):
    """[value(i) for each of count groups]; under a plan, across()'s columns one at a time, value(i)'s lists joined."""
    PLANS.append(plan)
    try:
        out = [value(i) for i in range(count)]
        while plan is not None and plan.now is not None and plan.now + 1 < plan.count:
            plan.now += 1
            for i in range(count):
                # (a new list: value() may have given one it keeps)
                out[i] = out[i] + value(i)
        return out
    finally:
        PLANS.pop()


def _apart(mask, call):
    return isinstance(mask.expr, Lang) and mask.expr.args is call.args


def _current(call, fn):
    if not MASKS or MASKS[-1] is None:
        raise RlangError(OUTSIDE, call, "across" if fn.startswith("if_") else fn)
    return MASKS[-1]


def _calls(e, name):
    """Whether e calls the function name, or dplyr::name."""
    return isinstance(e, Lang) and (isinstance(e.fn, Sym) and e.fn.name == name or
                                    qualified_by(e.fn, ("dplyr",)) and e.fn.args[1][1].name == name)


def _assigned(e, inner=False):
    """The names an inline function's body assigns: a column's name assigned changes what .x is in R, which computes
    the body with the column's own name for it.  (A function inside that names .x doesn't find it there.)"""
    if isinstance(e, Sym):
        if inner and e.name in (".x", ".", "..1"):
            raise NotSupported("%s in a function inside across()'s function" % e.name)
        return
    if not isinstance(e, Lang):
        return
    if _calls(e, "function"):
        names = {nm for nm, _ in e.args[0][1].items}
        if not names & {".x", "."}:
            for _ in _assigned(e.args[1][1], True):
                pass
        return
    fn = e.fn.name if isinstance(e.fn, Sym) else None
    if fn in ("<<-", "->>", "assign", "delayedAssign", "makeActiveBinding"):
        raise NotSupported("%s in across()'s function" % fn)
    if fn in ("<-", "=", "for") and e.args and not inner:
        to = e.args[0][1]
        while isinstance(to, Lang) and to.args:
            to = to.args[0][1]
        yield to.name if isinstance(to, Sym) else to.data[0] if isinstance(to, RVector) else None
    if isinstance(e.fn, Lang):
        yield from _assigned(e.fn, inner)
    for _, a in e.args:
        yield from _assigned(a, inner)


# (what a running function says of its own call: R computes these as part of the verb's argument)
_OF_THE_CALL = {"nargs", "missing", "Recall", "environment", "parent.frame", "on.exit", "match.arg", "match.call"} | \
    {"sys." + k for k in ("call", "function", "frame", "nframe")}


def _mentions(e, names):
    """Whether e names one of names, outside the functions it defines."""
    return isinstance(e, Sym) and e.name in names or isinstance(e, Lang) and not _calls(e, "function") and \
        (_mentions(e.fn, names) or any(_mentions(a, names) for _, a in e.args))


def _data_of_column(e):
    # (.data[[cur_column()]] is an error in dplyr 1.2.1)
    return isinstance(e, Lang) and (_calls(e, "[[") and _mentions(e.args[0][1], {".data"}) and
                                    _mentions(e, {"cur_column"}) or any(_data_of_column(a) for _, a in e.args))


def _inline(e, mask):
    """e, a function written in the call, refused where R's rewriting of it shows."""
    body = e.args[1][1] if _calls(e, "function") else e.args[-1][1] if e.args else None
    if _mentions(body, _OF_THE_CALL) or _data_of_column(body):
        raise NotSupported("this function in across()")
    for name in _assigned(body):
        if name in mask.cols:
            raise NotSupported("assigning a column's name in across()'s function")


def _lambda(sess, body, frame, form="function(..., .x = ..1, .y = ..2, . = ..1) NULL"):
    """rlang's function of a one-sided formula: .x, . and ..1 are its first argument, .y and ..2 its second."""
    if form not in _LAMBDA:
        from ..parse import parse
        _LAMBDA[form] = parse(form)[0]
    made = _LAMBDA[form]
    return _closure(sess, Lang(made.fn, [made.args[0], (None, body)]), frame)


def _closure(sess, e, frame):
    from ..args import Closure
    names = tuple(nm for nm, _ in e.args[0][1].items)
    sess.note_bindings(names)
    return RClosure(e, Closure(*names), frame)


def function_of(sess, e, frame, other=None, mask=None, call=None):
    """The function expression e gives: a formula or a function's definition made in frame, or a variable's value.
    Anything else is other's error, or refused without one."""
    while _calls(e, "(") and len(e.args) == 1:
        e = e.args[0][1]
    if mask is not None and (_calls(e, "~") or _calls(e, "function")):
        _inline(e, mask)
    if _calls(e, "~") and "~" not in sess.shadowed:
        if len(e.args) != 1:
            raise NotSupported("a two-sided formula as a function")
        body = e.args[0][1]
        if mask is not None and _mentions(body, {"..."}):
            # (the caller's own ... , not the formula's arguments)
            if _mentions(body, {"..1", "..2", ".y"}):
                raise NotSupported("... with ..1 or .y in across()'s function")
            return _lambda(sess, body, frame, "function(.x, . = .x) NULL")
        return _lambda(sess, body, frame)
    if _calls(e, "function"):
        return _closure(sess, e, frame)
    if _calls(e, "{"):
        # (dplyr evaluates it once, not in each group)
        raise NotSupported("across() with a block as .fns")
    v = sess.evaluate(e) if call is None else _evaluated(sess, call, e)
    if mask is not None and isinstance(e, Sym) and e.name in mask.cols and not isinstance(v, (RClosure, RBuiltin)):
        # (a column doesn't hide a function: mutate(d, mean = x, across(y, mean)))
        held = sess.frame
        while isinstance(sess.frame, ColumnFrame):
            sess.frame = sess.frame.parent
        try:
            v = call_function(sess, None, (), e)
        except RError:
            raise other
        finally:
            sess.frame = held
    return _function_value(v, other)


def _function_value(v, other):
    if isinstance(v, (RClosure, RBuiltin)):
        return v
    if isinstance(v, Lang):
        # (a formula from a variable has the environment it was made in)
        raise NotSupported("a formula from a variable as a function")
    if other is not None:
        raise other
    raise NotSupported("this kind of value as a function")


def call_function(sess, fn, values, call=None, known=True):
    """fn of values, outside the verb's data mask: a function sees the columns only through its own environment."""
    held = sess.scopes, sess.data_columns
    sess.scopes, sess.data_columns = [], None
    try:
        return jumps(sess, call or Callback.call(fn, [(None, v) for v in values]), known)
    finally:
        sess.scopes, sess.data_columns = held


# ---------------------------------------------------------------- the arguments

def _arguments(args, formals, fn):
    """args by formal, each an expression: the named ones by their whole names, the others in formals' order."""
    out, rest = {}, []
    for name, a in args:
        e = a.expr if isinstance(a, LazyArg) else a
        if isinstance(e, _Promise):
            raise NotSupported("%s() of forwarded arguments" % fn)
        if name is None:
            rest.append(e)
        elif name in formals and name not in out:
            out[name] = e
        else:
            raise NotSupported("%s(%s =)" % (fn, name))
    free = [f for f in formals if f not in out and f != ".names"]
    if len(rest) > len(free):
        raise NotSupported("%s() with arguments for its functions" % fn)
    out.update(zip(free, rest))
    if ".cols" not in out or out[".cols"] is MISSING:
        raise NotSupported("%s() without .cols" % fn)
    return out


def _selected(sess, mask, dots, fn, plan=None):
    """[(name, the column's own name, the mask's column)] dots select, as select() does, among the columns that aren't
    grouping variables."""
    if plan is not None and plan.chosen is not None:
        return [(new, k, mask.cols[k]) for new, k in plan.chosen]
    names = [k for k in mask.order if k not in mask.keys]
    full = mask.cols if mask.full is None else mask.full
    try:
        chosen = select_columns(sess, dots, Names(names, [full[k] for k in names], sess.frame))
    except SelectError as err:
        # (dplyr selects once, before the groups)
        failed = RError(err.message, Lang(Sym(fn), []))
        failed.ungrouped = True
        raise failed
    if fn == "pick" and any(new != names[i] for new, i in chosen):
        raise RError("Can't rename variables in this context.", Lang(Sym(fn), []))
    if plan is not None:
        plan.chosen = [(new, names[i]) for new, i in chosen]
    return [(new, names[i], mask.cols[names[i]]) for new, i in chosen]


def _planned_functions(sess, mask, e, fn, plan, call):
    """_functions(), once for each mask of a plan."""
    if plan is None:
        return _functions(sess, mask, e, fn, call)
    if mask not in plan.fns:
        plan.fns[mask] = _functions(sess, mask, e, fn, call)
    return plan.fns[mask]


def _spread(e):
    """c(a = x, y) as the arguments of a selection, where a name renames."""
    return list(e.args) if _calls(e, "c") else [(None, e)]


def _functions(sess, mask, e, fn, call):
    """(None for no function, else [(name, function)]; whether they came in a list)."""
    if e is None or e is MISSING or isinstance(e, Sym) and e.name == "NULL" or e is NULL:
        if e is None:
            return None, False
        raise _not_functions(fn)
    frame = column_frame(sess, mask)
    wrong = _not_functions(fn)
    if _calls(e, "list") and "list" not in sess.shadowed:
        made = [(n, function_of(sess, a, frame, wrong, mask, call)) for n, a in e.args]
    elif isinstance(e, Lang) and not (_calls(e, "~") or _calls(e, "function") or _calls(e, "(") or _calls(e, "{")) \
            or isinstance(e, Sym):
        v = _evaluated(sess, call, e)
        if not isinstance(v, RList) or is_df(v):
            return [("1", function_of(sess, e, frame, wrong, mask, call) if isinstance(e, Sym) else
                     _function_value(v, wrong))], False
        names = v.attrs["names"].data if v.attrs and "names" in v.attrs else [None] * len(v.data)
        made = [(n, _function_value(f, wrong)) for n, f in zip(names, v.data)]
    else:
        return [("1", function_of(sess, e, frame, wrong, mask, call))], False
    # (an empty list is no function)
    return [(n or str(i + 1), f) for i, (n, f) in enumerate(made)] or None, bool(made)


def _not_functions(fn):
    return RError("`.fns` must be a function, a formula, or a list of functions/formulas.", Lang(Sym(fn), []))


def _glue(sess, e, in_list):
    """.names as a function of a column's and a function's names: its {.col} and {.fn} (or {col} and {fn}) alone."""
    if e is None or e is NULL:
        return (lambda col, fn: "%s_%s" % (col, fn)) if in_list else (lambda col, fn: col)
    v = sess.evaluate(e)
    if not (isinstance(v, RVector) and v.type == "character" and len(v.data) == 1 and v.data[0]):
        raise NotSupported("across(.names =) other than one string")
    import re
    parts = re.split(r"\{(\.?col|\.?fn)\}", v.data[0])
    if any("{" in p or "}" in p for p in parts[::2]):
        raise NotSupported("across(.names =) with other code than {.col} and {.fn}")
    return lambda col, fn: "".join(p if i % 2 == 0 else col if p.endswith("col") else fn for i, p in enumerate(parts))


def _own(sess, err, call):
    """Whether err's call is the running function's own, call: raised by its stop() or a lookup (no call)."""
    return err.call is None or err.call is call or err.call is sess.stop_call() or \
        isinstance(err.call, Lang) and isinstance(err.call.fn, (RClosure, RBuiltin))


def predicate(sess, f, column):
    """f(column) for where(): an error of f's own is predicate()'s, tidyselect 1.2.1."""
    call = Callback.call(f, [(None, column)])
    try:
        return call_function(sess, f, (), call)
    except RError as err:
        if not MASKS or MASKS[-1] is None:
            raise NotSupported("an error in where()'s function outside a verb of values")
        if err.call is not None and _own(sess, err, call):
            err.call = Lang(Sym("predicate"), [])
        raise


def _with_column(e, body, names, col):
    """The failing call e as R shows it: one written in the inline function's body has the column's name for .x."""
    def inside(b):
        return b is e or isinstance(b, Lang) and not _calls(b, "function") and \
            (inside(b.fn) or any(inside(a) for _, a in b.args))

    def put(b):
        if isinstance(b, Sym):
            return Sym(col) if b.name in names else b
        return Lang(put(b.fn), [(n, put(a)) for n, a in b.args]) if isinstance(b, Lang) and not _calls(b, "function") else b
    return put(e) if inside(body) else e


def _computed(sess, fn, col, value, f, name, apart):
    """f(value) for column col; an error in it says which output, dplyr 1.2.1, and is fn()'s own unless dplyr took
    the across() apart."""
    call = Callback.call(f, [(None, value)])
    _COLUMN.append(col)
    try:
        return call_function(sess, f, (), call)
    except RlangError:
        raise NotSupported("a dplyr error inside %s()'s function" % fn)
    except RError as err:
        own = _own(sess, err, call)
        inline = apart and isinstance(f, RClosure) and isinstance(f.enclosing, ColumnFrame)
        if not own and inline:
            made = f.definition
            err.call = _with_column(err.call, made.args[1][1], [nm for nm, _ in made.args[0][1].items][:1] + [".x", "."], col)
        if apart and fn != "across" and MASKS[-1].verb == "filter":
            # (dplyr takes filter()'s if_any() apart into conditions, which keep their own errors)
            by_stop = inline and err.call is not None and not (err.message.startswith("object '") and
                                                               err.message.endswith(" not found"))
            raise RError(err.message, err.call if not own else Lang(Sym("stop"), []) if by_stop else None)
        where = "" if own and apart else "fn()" if own else _call_text(err.call)
        raise RError("Can't compute column `%s`.\nCaused by error%s:\n! %s"
                     % (name, " in `%s`" % where if where else "", err.message), Lang(Sym(fn), []))
    finally:
        _COLUMN.pop()


# ---------------------------------------------------------------- across(), pick(), if_any(), if_all()

def across_(sess, call, args):
    mask = _current(call, "across")
    given = _arguments(args, (".cols", ".fns", ".names"), "across")
    plan = _plan(call)
    chosen = _selected(sess, mask, _spread(given[".cols"]), "across", plan)
    fns, in_list = _planned_functions(sess, mask, given.get(".fns"), "across", plan, call)
    if plan is None or plan.name_of is None:
        name_of = _glue(sess, given.get(".names"), in_list)
        names = [name_of(new, label) for new, _, _ in chosen for label, _ in fns or [("1", None)]]
        if len(set(names)) != len(names):
            raise NotSupported("across() giving two columns one name")
        if plan is not None:
            plan.name_of, plan.count = name_of, len(names)
    else:
        name_of = plan.name_of
    out, now = [], -1
    for new, col, value in chosen:
        for label, f in fns or [("1", None)]:
            now += 1
            if plan is not None and plan.now is not None and plan.now != now:
                continue
            name = name_of(new, label)
            v = value if f is None else _computed(sess, "across", col, value, f, name, _apart(mask, call))
            if v is NULL:
                raise NotSupported("across() whose function gives NULL")
            if not isinstance(v, RVector) or v.attrs and "dim" in v.attrs:
                raise NotSupported("across() whose function gives something other than a vector")
            if v.attrs and "names" in v.attrs:
                v = RVector(v.type, v.data, {k: a for k, a in v.attrs.items() if k != "names"} or None)
            out.append((name, v))
    return _tibble(out, mask, "across")


def _tibble(cols, mask, fn):
    """cols as a tibble: values of length one recycled to the others'."""
    sizes = {len(v.data) for _, v in cols}
    n = mask.size if not cols else max(sizes)
    if len(sizes - {1}) > 1 or 0 in sizes and len(sizes) > 1:
        raise NotSupported("%s() giving columns of different lengths" % fn)
    if len(sizes) > 1:
        cols = [(k, v if len(v.data) == n else take(v, [0] * n)) for k, v in cols]
    return tibble_of(cols, n or 0)


def pick_(sess, call, args):
    mask = _current(call, "pick")
    dots = [(n, a.expr if isinstance(a, LazyArg) else a) for n, a in args]
    if not dots or any(isinstance(e, _Promise) for _, e in dots):
        raise NotSupported("pick() with these arguments")
    return _tibble([(k, v) for k, _, v in _selected(sess, mask, dots, "pick", _plan(call))], mask, "pick")


def _if(fn, start, join):
    def run(sess, call, args):
        mask = _current(call, fn)
        given = _arguments(args, (".cols", ".fns", ".names"), fn)
        if ".names" in given:
            raise NotSupported("%s(.names =)" % fn)
        plan = _plan(call)
        chosen = _selected(sess, mask, _spread(given[".cols"]), fn, plan)
        fns, _ = _planned_functions(sess, mask, given.get(".fns"), fn, plan, call)
        n = mask.size
        out = [start] * n
        for new, col, value in chosen:
            for _, f in fns or [(None, None)]:
                v = value if f is None else _computed(sess, fn, col, value, f, new, _apart(mask, call))
                if not (isinstance(v, RVector) and v.type == "logical" and not set(v.attrs or ()) - {"names"}
                        and len(v.data) in (1, n)):
                    raise NotSupported("%s() of something other than logical vectors of the data's length" % fn)
                vals = v.data if len(v.data) == n else [v.data[0]] * n
                out = [join(a, b) for a, b in zip(out, vals)]
        return RVector("logical", out)
    run.unevaluated = True
    return run


def _or(a, b):
    return True if a or b else None if a is None or b is None else False


def _and(a, b):
    return False if a is False or b is False else None if a is None or b is None else True


def cur_column_(sess, call, args):
    if args:
        raise NotSupported("cur_column() with arguments")
    if not _COLUMN:
        text = "Must only be used inside `across()`."
        raise RError(text, call) if MASKS else RlangError(text, call, "cur_column")
    return RVector("character", [_COLUMN[-1]])


# ---------------------------------------------------------------- group_modify(), group_map(), group_walk()

def _grouped(fn):
    def run(sess, call, args):
        formals = (".tbl" if fn == "group_map" else ".data", ".f", ".keep")
        given, rest = {}, []
        for name, a in args:
            if name is None:
                rest.append(a)
            elif name in formals + ((".x",) if fn == "group_walk" else ()) and name not in given:
                given[name] = a
            else:
                raise NotSupported("%s(%s =)" % (fn, name))
        free = [f for f in formals[:2] if f not in given]
        if len(rest) != len(free):
            raise NotSupported("%s() with arguments for its function" % fn)
        given.update(zip(free, rest))
        data = given[formals[0]]
        data = (yield data.expr) if isinstance(data, LazyArg) else data
        if not is_df(data):
            raise NotSupported("%s() of something other than a data frame" % fn)
        keep = False
        if ".keep" in given:
            v = yield given[".keep"].expr
            if not (isinstance(v, RVector) and v.type == "logical" and len(v.data) == 1 and v.data[0] is not None):
                raise NotSupported("%s(.keep =) other than TRUE or FALSE" % fn)
            keep = v.data[0]
        f = function_of(sess, given[".f"].expr, sess.frame)
        out = _modify(sess, call, fn, data, f, keep)
        # (group_walk() gives its data invisibly)
        sess.visible = fn != "group_walk"
        return out
    return run


def _modify(sess, call, fn, data, f, keep):
    from .groups import combine, group_vars_of, regroup, split_rows
    names = group_vars_of(data)
    cols = columns(data)
    if not names:
        if fn == "group_modify":
            if keep:
                raise NotSupported("group_modify(.keep = TRUE) of ungrouped data")
            out = call_function(sess, f, [data, tibble_of([], 1)], known=False)
            if not is_df(out):
                raise NotSupported("group_modify() whose function gives something other than a data frame")
            return out
        raise NotSupported("%s() of ungrouped data" % fn)
    split = split_rows(data, names)
    if not split:
        raise NotSupported("%s() of data with no groups" % fn)
    shown = [(k, c) for k, c in cols if keep or k not in names]
    keys, parts = [], []
    for first, rows in split:
        key = tibble_of([(k, take(c, [first])) for k, c in ((k, dict(cols)[k]) for k in names)], 1)
        keys.append(key)
        parts.append(call_function(sess, f, [tibble_of([(k, take(c, rows)) for k, c in shown], len(rows)), key], known=False))
    if fn == "group_walk":
        return data
    if fn == "group_map":
        return RList(parts)
    if not all(is_df(p) for p in parts):
        raise RlangError("The result of `.f` must be a data frame.", call, "group_modify") \
            if not any(is_df(p) for p in parts) else NotSupported("group_modify() with only some data frames")
    heads = [list(p.attrs["names"].data) for p in parts]
    if any(classed(p, "grouped_df") for p in parts) or any(h != heads[0] for h in heads) or \
            len(set(heads[0])) != len(heads[0]) or set(heads[0]) & set(names):
        raise NotSupported("group_modify() whose function gives these columns")
    rows_of, n = [], 0
    for p in parts:
        k = nrow_of(p)
        rows_of.append(list(range(n, n + k)))
        n += k
    if any(not isinstance(c, RVector) or c.attrs and "dim" in c.attrs for p in parts for c in p.data):
        raise NotSupported("group_modify() giving a list or matrix column")
    out = [(k, take(dict(cols)[k], [first for (first, _), rs in zip(split, rows_of) for _ in rs])) for k in names]
    for j, k in enumerate(heads[0]):
        filled = [(p.data[j], rs) for p, rs in zip(parts, rows_of) if rs] or [(parts[0].data[j], [])]
        out.append((k, combine([c for c, _ in filled], [rs for _, rs in filled], n)))
    return regroup(tibble_of(out, n), names)


across_.unevaluated = pick_.unevaluated = True


def entries(trampolined):
    return {"across": across_, "pick": pick_, "if_any": _if("if_any", False, _or), "if_all": _if("if_all", True, _and),
            "cur_column": cur_column_, "group_modify": trampolined(_grouped("group_modify")),
            "group_map": trampolined(_grouped("group_map")),
            "group_walk": trampolined(_grouped("group_walk"), preserve_visibility=True)}
