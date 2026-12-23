"""f(x, ...) <- value with functions of the user's own: area(x) <- 16 for `area<-` <- function(x, value) ..., a method
for a class of the user's ("[<-.foo"), and the targets Session._replace leaves to it (x$a[2] <- v, x[...] <- v)."""

from .eval import SYNTAX_CALLS, Callback, NotSupported, RError, _dollar_name, _later, _Literal, _missing_error, _Promise
from .methcall import _Method, values_call
from .values import (MISSING, NULL, Lang, RBuiltin, RClosure, RList, RVector, Sym, has_class, sym,
                     user_marked)

RESUMED = "resumed"


def replace(sess, e, st, val, konts):
    """Session._replace's whole work, one step of it: st as there, or RESUMED in "at" where that has handed over
    before a step."""
    if st is None:
        levels, written, t = [], [], e.args[0][1]
        while isinstance(t, Lang):
            if not isinstance(t.fn, Sym) or not t.args:
                raise NotSupported("this replacement target")
            written.append(t.args)
            levels.append(Lang(t.fn, t.args[:1] + sess._expand_dots(t.args[1:])))
            t = t.args[0][1]
        if isinstance(t, Sym):
            var = t.name
        elif isinstance(t, RVector) and t.type == "character" and len(t.data) == 1:
            # (R 4.5.3: names("y") <- "a" names no variable, though "y" <- 1 does)
            raise RError("target of assignment expands to non-language object", e)
        else:
            raise RError("invalid (do_set) left-hand side to assignment", e)
        for lv in levels:
            if lv.fn.name == "$" and (len(lv.args) != 2 or _dollar_name(lv.args[1][1]) is None):
                raise NotSupported("this replacement target")
            name = lv.fn.name + "<-"
            if name not in sess.builtins and _later(name) and user_function(sess, name) is None:
                # (a replacement function R has and Rill doesn't yet: refused before anything runs)
                raise RError('could not find function "%s"' % name + _later(name), e)
        n = len(levels)
        # levels[0] is the outermost call, levels[-1] the one on x itself; objs[k] is what level k works on
        objs = [None] * n
        superassign = e.fn.name == "<<-"
        frame = sess._assignment_frame(var, superassign)
        if superassign:
            binding, _ = sess._binding(var, frame)
            if binding is None:
                raise RError("object '%s' not found" % var, e)
            if binding is MISSING:
                raise _missing_error(var)
            objs[-1] = sess.evaluate(binding) if isinstance(binding, _Promise) else binding
        else:
            objs[-1] = sess.lookup(var)
        steps = [("get", k) for k in range(n - 1, 0, -1)] + [("set", k) for k in range(n)]
        st = {"value": val, "new": val, "levels": levels, "setter": None, "var": var, "objs": objs, "frame": frame,
              "steps": steps, "cur": None, "pending": [], "args": [], "at": None, "written": written, "full": True}
    elif st["at"] is RESUMED:
        st["at"] = None
        st["written"] = [lv.args for lv in st["levels"]]
    elif st["at"] is None:
        # (the value of a function of the user's this step entered: _enter)
        _done(st, val)
    else:
        k, j = st["at"]
        st["args"].append((st["levels"][k].args[j][0], val))
    while True:
        nxt = sess._repl_next(st)
        if nxt is not None:
            konts.append(("repl", e, st))
            return nxt, st
        if st["cur"] is not None:
            what, k = st["cur"]
            lv, args = st["levels"][k], [(None, st["objs"][k])] + st["args"]
            if what == "set":
                v = sess._apply(st["setter"], e, args + [("value", st["new"])])
            else:
                if getattr(args[0][1], "attrs", None):
                    if user_marked(args[0][1]):
                        from .s3 import builtin_method
                        method = builtin_method(sess, lv.fn.name, lv, args)
                        if method is not None:
                            konts.append(("repl", e, st))
                            return method, st
                # (under the getter's own call, on R's *tmp*: "Error in `*tmp*`[[3]] : subscript out of bounds")
                got = Lang(lv.fn, [(None, sym("*tmp*"))] + st["written"][k][1:])
                v = sess._apply(sess.builtins[st["getter"].name] if st.get("getter") else sess.function(lv.fn.name, e), got, args)
            if isinstance(v, Callback):
                raise NotSupported("this replacement target")
            _done(st, v)
        if not st["steps"]:
            sess._bind(st["frame"], st["var"], st["new"])
            return None, st
        st["cur"] = st["steps"].pop(0)
        what, k = st["cur"]
        method = _enter(sess, e, st, what, k)
        if method is not None:
            st["pending"], st["at"] = [], None
            konts.append(("repl", e, st))
            return method, st
        if what == "set" and st["levels"][k].fn.name == "[" and has_class(st["objs"][k], "Date") and \
                (st["new"] is NULL or (isinstance(st["new"], (RVector, RList)) and not st["new"].data)) and \
                not any(name in ("x", "value") for name, _ in st["levels"][k].args[1:]):
            # (`[<-.Date` returns x for a value of length zero before its subscripts are forced, R 4.5.3:
            # d[stop("e")] <- numeric(0) and d[2] <- list() leave d)
            st["new"], st["cur"] = st["objs"][k], None
            continue
        st["pending"] = list(range(1, len(st["levels"][k].args)))
        st["args"] = []


def _done(st, v):
    """The current step's value: what the next level reads, or the value the next one stores."""
    what, k = st["cur"]
    if what == "get":
        st["objs"][k - 1] = v
    else:
        st["new"] = v
    st["cur"] = None


def _enter(sess, e, st, what, k):
    """The user's own function for this step, to enter in the evaluator's own loop, or None for a builtin: a
    function of the user's of that name (area(x, 2) <- 16 calls `area<-`(`*tmp*`, 2, value = 16), its arguments
    evaluated when it asks for them, R 4.5.3), or the user's method for a class of the user's."""
    lv, x = st["levels"][k], st["objs"][k]
    name = lv.fn.name + "<-" if what == "set" else lv.fn.name
    f = user_function(sess, name)
    value = st["new"] if what == "set" else None
    if isinstance(f, RClosure):
        if sess.scopes or sess.data_columns is not None:
            raise NotSupported("a user closure called inside a data environment")
        tmp = _Promise(sym("*tmp*"), sess.frame)
        tmp.value = x
        actuals = [(None, tmp)] + [(t, sess._promise(a)) for t, a in lv.args[1:]]
        shown = [(None, sym("*tmp*"))] + st["written"][k][1:]
        if value is not None:
            actuals.append(("value", _Promise(value, sess.frame)))
            actuals[-1][1].value = value
            shown.append(("value", _Literal(value)))
        return _Method(f, values_call(name, shown), actuals, None, (), sess.frame)
    if what == "set":
        st["setter"] = sess.builtins.get(f.name if isinstance(f, RBuiltin) else name)
        if st["setter"] is None:
            raise RError('could not find function "%s"' % name, e)
    elif name in SYNTAX_CALLS:
        raise NotSupported("this replacement target")
    else:
        # (g <- names; g(x)[2] <- "b" reads x's names: R 4.5.3)
        st["getter"] = f if isinstance(f, RBuiltin) else None
    if getattr(x, "attrs", None):
        if user_marked(x):
            from .s3 import target_method
            return target_method(sess, f.name if isinstance(f, RBuiltin) else name, lv, x, value, st["written"][k])
    return None


def user_function(sess, name):
    """The function bound to name outside base, from where the evaluator is outwards; or None."""
    f = sess._data_function(name)
    frame = sess.frame
    while f is None:
        f, owner = sess._binding(name, frame)
        if isinstance(f, _Promise):
            f = sess.evaluate(f)
        if isinstance(f, (RClosure, RBuiltin)):
            return f
        if owner is None:
            return sess.attached_function(name)
        f, frame = None, owner.parent
    return f
