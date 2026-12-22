"""UseMethod() and NextMethod() for the user's own generics and methods (plan80 family 4, part 3), as R 4.5.3
dispatches them (rill-tests/s3/).

What R does, observed with the corpus oracle as a black box:

- UseMethod(generic) looks at the object the generic was called with (its first argument as given, a default when it
  wasn't; not a value the generic has since assigned to that name) and calls the first function named generic.class
  along its class, then generic.default, in the generic's place: nothing after UseMethod() runs, the generic's
  on.exit expressions run once the method is done, and the method's value and visibility are the generic's.
- the method gets the generic's arguments as they were written, promises already forced keeping their values; the
  generic's local variables aren't passed on.
- without a class attribute the class is the implicit one: matrix and array for a dim, then integer, numeric for an
  integer, double, numeric for a double, and class(x) for the rest.
- a method is looked for from where the generic was called outwards (not where the generic was defined: a method
  defined beside a generic inside a function isn't found from outside); a binding that isn't a function is passed over.
- NextMethod() calls the method after the current one along the class (then the default: the implicit class isn't
  tried), or R's own function of the generic's name.  Each argument the method was given is passed on as its formal's
  value now (x <- 100; NextMethod() passes 100), those in `...` as they were; a named argument given to NextMethod()
  replaces the argument of that name, any other is added after them.  No method left is "no method to invoke".

- a builtin that is a generic in R (DISPATCHES) calls the user's method for a class of the user's: on its first
  argument, or for an operator on either; f[i] and f[[i]] before the index is evaluated.  Autoprint calls
  print.foo(x), a list's elements too; format.foo and toString.foo play no part in it.

The evaluator enters a method through _Method (eval.py), which carries what NextMethod() needs in the frame.
"""

from .eval import NotSupported, RError, _Frame, _Method, _Promise
from .values import MISSING, Lang, RBuiltin, RClosure, RVector, Sym, chr_, sym, user_marked


def dispatch_class(v):
    """The classes UseMethod() tries for v, in order, "default" not among them."""
    from .formula import class_of
    attrs = getattr(v, "attrs", None)
    if attrs and "class" in attrs:
        return list(attrs["class"].data)
    out = []
    dim = attrs.get("dim") if attrs else None
    if dim is not None:
        out = ["matrix", "array"] if len(dim.data) == 2 else ["array"]
    if isinstance(v, RVector):
        return out + {"integer": ["integer", "numeric"], "double": ["double", "numeric"]}.get(v.type, [v.type])
    if dim is not None:
        return out + ["list"]
    return class_of(v)


def caller_of(sess, frame):
    """The frame the closure of frame was called from (None: the global environment)."""
    for konts in reversed(sess.stacks):
        for k in reversed(konts):
            if k[0] in ("closure", "closure_exit") and k[1] is frame:
                return k[2]
    raise NotSupported("a method called from a function that has returned")


def find_method(sess, name, frame):
    """The function bound to name from frame outwards, or None."""
    while True:
        f, owner = sess._binding(name, frame)
        if isinstance(f, _Promise):
            f = sess.evaluate(f)
        if isinstance(f, (RClosure, RBuiltin)):
            return f
        if owner is None:
            return sess.attached_function(name)
        frame = owner.parent


def _given(frame, formal):
    """The argument frame's function was called with for formal: a promise, a value, or MISSING."""
    if formal == "...":
        return frame.dots[0][1] if frame.dots else MISSING
    for (_, arg), name in zip(frame.actuals, frame.plan):
        if name == formal:
            return arg
    # (not given: its default, which the frame still holds unless the function has assigned it)
    default = dict(frame.closure.definition.args[0][1].items).get(formal, MISSING)
    if default is MISSING:
        return MISSING
    now = frame.bindings.get(formal)
    if isinstance(now, _Promise) and now.expr is default:
        return now
    raise NotSupported("UseMethod() on an argument's default that the generic has reassigned")


# the functions of R's that call a user's method for a class of the user's, as R 4.5.3 was seen to do: a method for a
# class "zzz" defined for each of Rill's builtins, and the builtin called on a value of that class
DISPATCHES = frozenset((
    "!", "!=", "$", "$<-", "%%", "%/%", "&", "*", "+", "-", "/", "<", "<=", "==", ">", ">=", "Arg", "Conj", "Im",
    "Mod", "Re", "[", "[<-", "[[", "[[<-", "^", "abs", "acos", "aggregate", "all", "all.equal", "any", "as.Date",
    "as.character", "as.complex", "as.double", "as.environment", "as.integer", "as.list", "as.logical", "as.raw",
    "as.vector", "asin", "atan", "barplot", "boxplot", "c", "cbind", "ceiling", "chol", "close", "conditionMessage",
    "cos", "cospi", "crossprod", "cummax", "cummin", "cumprod", "cumsum", "cut", "diff", "dim", "dim<-", "dimnames",
    "droplevels", "duplicated", "exp", "expm1", "floor", "format", "formula", "gamma", "head", "hist", "is.finite",
    "is.infinite", "is.na", "is.nan", "is.numeric", "julian", "labels", "length", "levels", "lines", "log", "log10",
    "log1p", "log2", "max", "mean", "median", "merge", "min", "model.frame", "model.matrix", "months", "names",
    "names<-", "plot", "points", "pretty", "print", "prod", "quantile", "range", "rbind", "rep", "rev", "round",
    "seq", "sign", "signif", "sin", "sinpi", "solve", "sort", "sqrt", "str", "subset", "sum", "summary", "t", "tail",
    "tan", "tanpi", "tcrossprod", "terms", "text", "transform", "trunc", "unique", "units", "unlist", "weekdays",
    "with", "|"))
# the ones a group's method (Ops.foo, Math.foo, Summary.foo) serves when the function has none of its own
GROUP = {n: g for g, ns in (
    ("Ops", ("+", "-", "*", "/", "^", "%%", "%/%", "==", "!=", "<", ">", "<=", ">=", "&", "|", "!")),
    ("Math", ("abs", "sign", "sqrt", "floor", "ceiling", "trunc", "round", "signif", "exp", "log", "expm1", "log1p",
              "cos", "sin", "tan", "cospi", "sinpi", "tanpi", "acos", "asin", "atan", "log10", "log2", "gamma",
              "cumsum", "cumprod", "cummax", "cummin")),
    ("Summary", ("all", "any", "sum", "prod", "max", "min", "range"))) for n in ns}


def _of_class(sess, generic, c, frame):
    """The user's method of generic for class c, or its group's: (function, name), or None."""
    for g in (generic, GROUP.get(generic)):
        f = None if g is None else find_method(sess, g + "." + c, frame)
        if f is not None:
            return f, g + "." + c
    return None


def _users(sess, generic, v):
    """The user's method of a builtin generic for v's class: (function, its name, the classes from it on), or None."""
    from .attrs import _rs_class
    if not user_marked(v) or "class" not in v.attrs:
        return None
    classes, passed = list(v.attrs["class"].data), None
    for i, c in enumerate(classes):
        found = _of_class(sess, generic, c, sess.frame)
        if found is not None:
            if passed is not None:
                raise NotSupported("%s() of a %s that is also a %s" % (generic, passed, c))
            return found + (classes[i:],)
        if passed is None and _rs_class(c):
            passed = c
    # (then the user's own default, R 4.5.3: c.default <- function(...) "D"; an operator's and a group's have none)
    f = None if generic in GROUP or passed is not None else find_method(sess, generic + ".default", sess.frame)
    return None if f is None else (f, generic + ".default", [])


def _forced(expr, frame, value):
    p = _Promise(expr, frame)
    p.value = value
    return p


def _actuals(sess, e, args):
    """The arguments of call e, evaluated to args, as promises already forced: deparse(substitute(x)) in the method
    is what the caller wrote."""
    if len(e.args) != len(args) or any(isinstance(a, Sym) and a.name == "..." for _, a in e.args):
        return [(t, v if v is MISSING else _forced(v, sess.frame, v)) for t, v in args]
    out = []
    for (t, a), (_, v) in zip(e.args, args):
        if v is MISSING or isinstance(v, _Promise) or type(v).__name__ == "LazyArg":
            out.append((t, v if v is MISSING or isinstance(v, _Promise) else sess._promise(v.expr)))
        else:
            out.append((t, _forced(a.expr if isinstance(a, _Promise) else a, sess.frame, v)))
    return out


def builtin_method(sess, name, e, args):
    """The user's method a call e of builtin name, its arguments evaluated to args, goes to (a _Method), or None."""
    if name not in DISPATCHES or not args:
        return None
    if GROUP.get(name) == "Ops":
        found = [_users(sess, name, v) for _, v in args[:2]]
        if len(found) == 2 and found[0] and found[1] and found[0][0] is not found[1][0]:
            # (R 4.5.3 warns "Incompatible methods" and uses neither)
            raise NotSupported("%s of two values with different methods of the user's own" % name)
        found = next((f for f in found if f), None)
    else:
        from .attrs import dispatched
        found = _users(sess, name, dispatched(name, args, sess.formals.get(name)))
    if found is None:
        return None
    f, method, classes = found
    actuals = _actuals(sess, e, args)
    if name == "$":
        # (the name after $ is given as a string)
        from .eval import _dollar_name
        actuals = [actuals[0], (None, chr_([_dollar_name(e.args[1][1])]))]
        actuals[1] = (None, _forced(actuals[1][1], sess.frame, actuals[1][1]))
    return _Method(f, Lang(sym(method), e.args), actuals, name, classes, sess.frame)


def index_method(sess, name, e, x):
    """The user's method of builtin name for x, the first argument of call e, the others not evaluated yet; or None."""
    found = _users(sess, name, x)
    if found is None:
        return None
    f, method, classes = found
    rest = [(t, a if a is MISSING else sess._promise(a)) for t, a in e.args[1:]]
    if not rest and name in ("[", "[["):
        # (f[] has an empty index: two arguments, R 4.5.3)
        rest = [(None, MISSING)]
    return _Method(f, Lang(sym(method), e.args), [(e.args[0][0], _forced(e.args[0][1], sess.frame, x))] + rest, name,
                   classes, sess.frame)


def replacement_method(sess, lv, x, args, value):
    """The user's method for a replacement: lv is the target call (x[i], x$name, names(x)), or None."""
    name = lv.fn.name + "<-"
    found = _users(sess, name, x) if name in DISPATCHES else None
    if found is None:
        return None
    f, method, classes = found
    if lv.fn.name == "$":
        from .eval import _dollar_name
        args = [(None, chr_([_dollar_name(lv.args[1][1])]))]
    given = [(None, x)] + list(args) + [("value", value)]
    return _Method(f, Lang(sym(method), [(None, sym("*tmp*"))] + list(lv.args[1:]) + [("value", value)]),
                   [(t, v if v is MISSING else _forced(sym("*tmp*") if i == 0 else v, sess.frame, v))
                    for i, (t, v) in enumerate(given)], name, classes, sess.frame)


def print_method(sess, v):
    """Autoprint and print of a list's element: the user's print method for v is called on it, True; or False."""
    found = _users(sess, "print", v)
    if found is None:
        return False
    f, method, classes = found
    sess.evaluate(_Method(f, Lang(sym(method), [(None, sym("x"))]), [(None, _forced(sym("x"), sess.frame, v))],
                          "print", classes, sess.frame))
    return True


def once(method):
    """A generator, for Callback: enters method and gives its value."""
    return (yield method)


def _target(sess, generic, classes, frame):
    """(function, its name, the classes from it on) for the first method of generic along classes, then its default;
    None when there is none.  Rill's own method for a class of R's is reached only by a builtin of the generic's
    name, so a class of R's before any method of the user's is refused rather than passed over."""
    from .attrs import _rs_class
    base = generic in sess.builtins
    for i, c in enumerate(classes):
        found = _of_class(sess, generic, c, frame)
        if found is not None:
            return found + (classes[i:],)
        if base and c not in IMPLICIT and _rs_class(c):
            raise NotSupported("%s() of a %s from a generic of the user's own" % (generic, c))
    f = find_method(sess, generic + ".default", frame)
    if f is not None:
        return f, generic + ".default", []
    if base:
        return RBuiltin(generic), generic, []
    return None


IMPLICIT = frozenset(("matrix", "array", "integer", "double", "numeric", "function", "character", "logical", "complex",
                      "list", "NULL", "name", "call", "environment"))


def _string(v, what):
    if not (isinstance(v, RVector) and v.type == "character" and len(v.data) == 1 and v.data[0] is not None):
        raise NotSupported("%s with this generic" % what)
    return v.data[0]


def use_method(sess, call):
    """UseMethod(generic, object): a generator, for Callback; the evaluator returns its value from the generic."""
    from .args import Closure, match
    frame = sess.frame
    if not isinstance(frame, _Frame):
        raise RError("'UseMethod' used in an inappropriate fashion", call)
    args = {n: v for (_, v), n in zip(call.args, match(call, Closure("generic", "object"), "UseMethod"))}
    if "generic" not in args:
        raise RError("'generic' argument required", call) if not call.args else NotSupported("UseMethod() without generic")
    generic = yield args["generic"]
    if not (isinstance(generic, RVector) and generic.type == "character"):
        raise RError("'generic' argument must be a character string", call)
    generic = _string(generic, "UseMethod()")
    if "object" in args:
        obj = yield args["object"]
    else:
        formals = frame.closure.definition.args[0][1].items
        arg = _given(frame, formals[0][0]) if formals else MISSING
        obj = MISSING if arg is MISSING else (yield arg)
    # (nothing to look at goes straight to the default, R 4.5.3)
    classes = [] if obj is MISSING else dispatch_class(obj)
    where = caller_of(sess, frame)
    found = _target(sess, generic, classes, where)
    if found is None:
        if obj is MISSING:
            raise NotSupported("UseMethod() of a missing argument with no default method")
        shown = "c('%s')" % "', '".join(classes) if len(classes) > 1 else classes[0]
        raise RError("no applicable method for '%s' applied to an object of class \"%s\"" % (generic, shown), call)
    f, name, rest = found
    return (yield _Method(f, Lang(sym(name), frame.call.args), frame.actuals, generic, rest, where))


def next_method(sess, call):
    """NextMethod(generic = NULL, object = NULL, ...): a generator, for Callback."""
    frame = sess.frame
    m = getattr(frame, "s3", None)
    if m is None:
        raise NotSupported("NextMethod() in a function that UseMethod() didn't call")
    actuals = [(t, a if a is MISSING or f is None else _Promise(sym(f), frame))
               for (t, a), f in zip(frame.actuals, frame.plan)]
    extra = list(call.args)
    for formal in ("generic", "object"):
        # (R 4.5.3 takes neither into account when the method came from UseMethod())
        i = next((i for i, (t, _) in enumerate(extra) if t == formal), None)
        if i is None:
            i = next((i for i, (t, _) in enumerate(extra) if t is None), None)
        if i is not None:
            extra.pop(i)
    added = []
    for tag, arg in sess._expand_dots(extra):
        arg = sess._promise(arg)
        at = [i for i, (t, _) in enumerate(actuals) if t is not None and t == tag]
        if at:
            actuals[at[0]] = (tag, arg)
        else:
            # (one given by position before stays too, and goes to the next formal: q(x, 4) with NextMethod(n = 9)
            # has 4 in q.default's `...`, R 4.5.3)
            actuals.append((tag, arg))
        added.append((tag, arg.expr if isinstance(arg, _Promise) else arg))
    found = _target(sess, m.generic, m.classes[1:], m.frame)
    if found is None:
        err = RError("no method to invoke", call)
        err.frames = ["NextMethod"]
        raise err
    f, name, rest = found
    shown = [(t, a) for t, a in frame.call.args if t is None or t not in [x for x, _ in added]] + added
    return (yield _Method(f, Lang(sym(name), shown), actuals, m.generic, rest, m.frame))
