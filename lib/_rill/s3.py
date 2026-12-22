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

The evaluator enters a method through _Method (eval.py), which carries what NextMethod() needs in the frame.
"""

from .eval import NotSupported, RError, _Frame, _Method, _Promise
from .values import MISSING, Lang, RBuiltin, RClosure, RVector, sym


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


def _target(sess, generic, classes, frame):
    """(function, its name, the classes from it on) for the first method of generic along classes, then its default;
    None when there is none.  Rill's own method for a class of R's is reached only by a builtin of the generic's
    name, so a class of R's before any method of the user's is refused rather than passed over."""
    from .attrs import _rs_class
    base = generic in sess.builtins
    for i, c in enumerate(classes):
        f = find_method(sess, generic + "." + c, frame)
        if f is not None:
            return f, generic + "." + c, classes[i:]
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
        raise RError("no method to invoke", call)
    f, name, rest = found
    shown = [(t, a) for t, a in frame.call.args if t is None or t not in [x for x, _ in added]] + added
    return (yield _Method(f, Lang(sym(name), shown), actuals, m.generic, rest, m.frame))
