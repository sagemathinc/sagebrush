"""UseMethod() and NextMethod() for the user's own generics and methods (plan80 family 4, part 3), as R 4.5.3
dispatches them (rill-tests/s3/).

What R does, observed with the corpus oracle as a black box:

- UseMethod(generic) looks at the object the generic was called with (its first formal's argument, else the
  first one given, else NULL; never a default, nor a value the generic has since assigned to that name) and calls the first function named generic.class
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
  argument, or for an operator on either.  Autoprint calls print.foo(x), a list's elements too, with print's other
  arguments; format.foo and toString.foo play no part in it.
- one R writes as a function (GENERICS: mean, print, ...) matches its own formals first (rev(f, TRUE) is "unused
  argument (TRUE)" whatever rev.foo takes), then calls the method before its other arguments are evaluated, whose
  value may be invisible; a primitive (length, c, +, ...) evaluates them all first, but for f[i], f[[i]] and rep(),
  and its result is always visible ("[.foo" <- function(x, i) y <- 1; f[1] prints [1] 1).
- on an error's "Calls:" line the generic comes before the method (mean -> mean.foo), but for the operators and the
  Math, Summary and complex functions (UNFRAMED); an autoprint's or a list element's is <Anonymous> -> print.foo.
- f[i] <- v calls "[<-.foo"(`*tmp*`, i, value = v), and area(x) <- v the user's own "area<-"(`*tmp*`, value = v),
  the value evaluated first and an index when the function asks for it (replace.py).

The evaluator enters a method through _Method (methcall.py), which carries what NextMethod() needs in the frame.
"""

from .args import Closure, match
from .eval import (EMPTY_DOT, Callback, NotSupported, PlainCall, RError, ValuesCall, _DefaultCall, _Frame, _Literal,
                   _Promise)
from .errors import _alias_frames, _as_method
from .marks import CONDITION_CLASSES, R_METHOD_CLASSES
from .methcall import _Method, _Unmatched, call_args, values_call
from .values import (MISSING, NULL, Lang, RBuiltin, RClosure, RVector, Sym, chr_, int_, lgl, sym, user_marked,
                     written_args)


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
    if any(isinstance(scope.get(name), (RClosure, RBuiltin)) for scope, _ in sess.scopes):
        # (R would find it there: with(list(length.foo = sum), length(x)))
        raise NotSupported("the method %s() among with()'s data" % name)
    while True:
        f, owner = sess._binding(name, frame)
        if isinstance(f, _Promise):
            f = sess.evaluate(f)
        if isinstance(f, (RClosure, RBuiltin)):
            return f
        if owner is None:
            return sess.attached_function(name)
        frame = owner.parent


def _given(frame):
    """The argument UseMethod(generic) dispatches on: the generic's first formal's where the call gives one, else the
    first the call gives, in its order; NULL for a call without arguments.  A default is never looked at (R 4.5.3:
    f <- function(x = 1, y = 2) UseMethod("f"); f() is f.NULL's or f.default's and f(y = "a") is f.character's)."""
    formals = frame.closure.definition.args[0][1].items
    if formals:
        for (_, arg), name in zip(frame.actuals, frame.plan):
            if name == formals[0][0]:
                return arg
    return frame.actuals[0][1] if frame.actuals else NULL


# the functions of R's that call a user's method for a class of the user's, as R 4.5.3 was seen to do: a method for a
# class "zzz" defined for each of Rill's builtins, and the builtin called on a value of that class
DISPATCHES = frozenset((
    "!", "!=", "$", "$<-", "%%", "%/%", "&", "*", "+", "-", "/", "<", "<=", "==", ">", ">=", "Arg", "Conj", "Im",
    "Mod", "Re", "[", "[<-", "[[", "[[<-", "^", "abs", "acos", "aggregate", "all", "all.equal", "any", "as.Date",
    "as.character", "as.complex", "as.double", "as.environment", "as.integer", "as.list", "as.logical", "as.raw",
    "as.vector", "asin", "atan", "barplot", "boxplot", "c", "cbind", "ceiling", "chol", "close", "conditionCall",
    "conditionMessage", "cos", "cospi", "crossprod", "cummax", "cummin", "cumprod", "cumsum", "cut", "diff", "dim", "dim<-", "dimnames",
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


# the ones that are functions in R, with the generic's own formals (names(formals(mean)), R 4.5.3); the rest are
# primitives
GENERICS = {n: Closure(*f.split()) for n, f in (
    ("aggregate", "x ..."), ("all.equal", "target current ..."), ("as.Date", "x ..."), ("as.list", "x ..."),
    ("as.vector", "x mode"), ("barplot", "height ..."), ("boxplot", "x ..."), ("cbind", "... deparse.level"),
    ("rbind", "... deparse.level"), ("chol", "x ..."), ("close", "con ..."), ("conditionCall", "c"),
    ("conditionMessage", "c"),
    ("cut", "x ..."), ("diff", "x ..."), ("droplevels", "x ..."), ("duplicated", "x incomparables ..."),
    ("format", "x ..."), ("formula", "x ..."), ("head", "x ..."), ("hist", "x ..."), ("julian", "x ..."),
    ("labels", "object ..."), ("levels", "x"), ("lines", "x ..."), ("mean", "x ..."), ("median", "x na.rm ..."),
    ("merge", "x y ..."), ("model.frame", "formula ..."), ("model.matrix", "object ..."), ("months", "x abbreviate"),
    ("plot", "x y ..."), ("points", "x ..."), ("pretty", "x ..."), ("print", "x ..."), ("quantile", "x ..."),
    ("rev", "x"), ("seq", "..."), ("solve", "a b ..."), ("sort", "x decreasing ..."), ("str", "object ..."),
    ("subset", "x ..."), ("summary", "object ..."), ("t", "x"), ("tail", "x ..."), ("terms", "x ..."),
    ("text", "x ..."), ("transform", "_data ..."), ("unique", "x incomparables ..."), ("units", "x"),
    ("unlist", "x recursive use.names"), ("weekdays", "x abbreviate"), ("with", "data expr ..."))}
# the generics that call the method before their other arguments are evaluated
LAZY = (frozenset(GENERICS) - {"as.vector", "unlist"}) | {"[", "[[", "rep"}
# the ones whose method's value always prints: the primitives, and these functions
VISIBLE = (DISPATCHES - frozenset(GENERICS)) | {"as.vector", "unlist", "cbind", "rbind"}
# the ones that aren't on the "Calls:" line
UNFRAMED = frozenset(GROUP) | {"Arg", "Conj", "Im", "Mod", "Re", "crossprod", "tcrossprod"}
# the primitives whose method takes more arguments than the builtin's own (length(f, 3) is length's own error, "2
# arguments passed to 'length' which requires 1", whatever length.foo takes)
OPEN = frozenset(("as.raw", "crossprod", "rep", "round", "tcrossprod", "trunc"))
# the Math functions of a number and a second argument, matched by their formals
TWO_ARGS = {"round": Closure("x", "digits", "..."), "signif": Closure("x", "digits"), "log": Closure("x", "base")}


def position(name, e):
    """The place in call e of the argument builtin name looks for a method on: the one its own first formal gets
    (print(digits = 3, f) is print.foo's), or else the first (mean(z = f)); an error of the generic's own matching."""
    if name in GENERICS or name in TWO_ARGS:
        sig = GENERICS.get(name) or TWO_ARGS[name]
        plan = match(e, sig, name)
        first = sig.formals[0] if sig.formals[0] != "..." else None
        if first in plan:
            return plan.index(first)
    if GROUP.get(name) == "Summary":
        return next((i for i, (t, _) in enumerate(e.args) if t != "na.rm"), 0)
    return 0


def unmatched_at(name, e, err):
    """Call e's arguments aren't builtin name's own to match (err): the place of the one whose class may have a
    method that takes them; or None, when the generic itself doesn't."""
    if isinstance(err, RError) and name not in GENERICS and name not in OPEN:
        return None
    at = position(name, e)
    if name == "round" and "x" not in match(e, TWO_ARGS[name], name):
        return None
    return at


def _of_class(sess, generic, c, frame, grouped=True):
    """The user's method of generic for class c, or its group's (unless grouped is False): (function, name), or None."""
    for g in (generic, GROUP.get(generic) if grouped else None):
        f = None if g is None else find_method(sess, g + "." + c, frame)
        if f is not None:
            return f, g + "." + c
    return None


def _users(sess, generic, v, inside=False):
    """The user's method of a builtin generic for v's class: (function, its name, the classes from it on), or None."""
    from .attrs import _rs_class
    if not user_marked(v) or "class" not in v.attrs:
        return shown_method(sess, generic, v, inside) if generic in SHOWN and v is not MISSING else None
    classes = v.attrs["class"].data
    # (known: a missing argument's error, conditions.SomeClasses)
    classes, passed = list(getattr(classes, "known", classes)), None
    for i, c in enumerate(classes):
        if inside and generic in SHOWN and c in _RS_METHODS[generic]:
            return None
        found = _of_class(sess, generic, c, sess.frame)
        if found is not None:
            if passed is not None:
                raise NotSupported("%s() of a %s that is also a %s" % (generic, passed, c))
            return found + (classes[i:],)
        if passed is None and (_rs_class(c) or generic in SHOWN and c in _RS_METHODS[generic]):
            # (R's own method for c comes before those of the classes after it; rle()'s value has one for print alone)
            passed = c
    # (then the user's own default, R 4.5.3: c.default <- function(...) "D"; an operator's and a group's have none)
    f = None if inside or generic in GROUP or passed is not None else \
        find_method(sess, generic + ".default", sess.frame)
    return None if f is None else (f, generic + ".default", [])


# the generics whose methods of the program's for a class of R's, and for a basic type, are used too, and the classes R
# has a method of its own for (rill-tests/s3/test_3.R; the names of R's functions: r_names.py, marks.py).  A program's
# method comes first where the program calls the generic; a function of R's calling it (lapply(x, print), print() of a
# list's element) finds R's own first, and R's default, never the program's.
SHOWN = frozenset(("print", "format", "summary"))
_RS_METHODS = {
    "print": R_METHOD_CLASSES - {"matrix", "default"} | {"noquote", "rle", "proc_time", "table", "function"},
    "format": frozenset(("AsIs", "Date", "POSIXct", "POSIXlt", "data.frame", "difftime", "factor", "hexmode",
                         "numeric_version", "octmode", "summaryDefault")),
    "summary": frozenset(("Date", "POSIXct", "POSIXlt", "aov", "connection", "data.frame", "difftime", "factor", "glm",
                          "lm", "manova", "matrix", "proc_time", "stepfun", "table", "warnings"))}
# (classes of R's that have no method of these generics)
_WITHOUT = frozenset(("ordered", "message", *CONDITION_CLASSES)) - {"condition"}


class _ShownMethod(_Method):
    """A method of the program's for a class R has a method of its own for: NextMethod() isn't R's own for it."""
    __slots__ = ()


def shown_method(sess, generic, v, inside=False):
    """The program's method of print(), format() or summary() for v, a value without a class of the program's own:
    (function, its name, the classes from it on), or None.  inside: called by a function of R's."""
    classed = "class" in (getattr(v, "attrs", None) or ())
    classes, unknown = dispatch_class(v), None
    for i, c in enumerate(classes):
        f = None if inside and c in _RS_METHODS[generic] else find_method(sess, generic + "." + c, sess.frame)
        if f is not None:
            if unknown is not None:
                raise NotSupported("%s() of a %s that is also a %s" % (generic, unknown, c))
            # (NextMethod() goes on from an implicit class too: print.matrix's to print.integer, R 4.5.3)
            return f, generic + "." + c, classes[i:]
        if c in _RS_METHODS[generic]:
            return None
        if classed and unknown is None and c not in _WITHOUT:
            unknown = c
    f = None if inside else find_method(sess, generic + ".default", sess.frame)
    if f is not None and unknown is not None:
        raise NotSupported("%s() of a %s with the program's own %s.default()" % (generic, unknown, generic))
    return None if f is None else (f, generic + ".default", [])


# (what a value of R's own class is printed by in the end: its text, or its numbers)
_TEXT = ("character", "matrix", "array")
_NUMBERS = ("numeric", "integer", "double")


def refuse_basic(sess, generic, v):
    """Refuse to print (or, generic "summary", to sum up) v, a value of a class of R's, where the program has a method
    for a basic type that R's own method for v may call (rill-tests/s3/test_3.R): Rill's calls none."""
    classes = dispatch_class(v)
    if user_marked(v) and classes != ["noquote"] or "condition" in classes or \
            classes[0] in ("formula", "function", "restart", "warnings"):
        return
    names = ["print." + c for c in _TEXT]
    if not {"data.frame", "factor", "Date", "table", "summaryDefault", "lm"}.intersection(classes):
        names += ["print." + c for c in _NUMBERS]
    if not {"factor", "Date"}.intersection(classes):
        names += ["format." + c for c in _NUMBERS + ("character", "logical", "complex", "list")]
    if generic == "summary":
        names = [g + "." + c for g in ("summary", "format") for c in _NUMBERS + ("character", "logical", "complex")]
    for name in names:
        if find_method(sess, name, None) is not None:
            raise NotSupported("%s() of a %s with the program's own %s()" % (generic, classes[0], name))


def refuse_format(sess, args):
    """Refuse format() of a factor or a difftime where the program has a method that R's own calls for its text or its
    numbers (rill-tests/s3/test_3.R)."""
    for _, v in args:
        classes = (getattr(v, "attrs", None) or {}).get("class")
        for c in () if classes is None else classes.data:
            for name in {"factor": _TEXT[:1], "difftime": _NUMBERS}.get(c, ()):
                if find_method(sess, "format." + name, None) is not None:
                    raise NotSupported("format() of a %s with the program's own format.%s()" % (c, name))


def _forced(expr, frame, value):
    p = _Promise(expr, frame)
    p.value = value
    return p


def _call(name, e, method):
    """The method's call for builtin name's call e, with the arguments as they were written."""
    return values_call(method, call_args(e))


def _inner(call):
    """The call of a method that R's own code makes: an error in it comes without the call."""
    return PlainCall(call.fn, call.args)


def _entered(sess, name, e, found, call, actuals, via=None, inside=False):
    """The _Method for the method _users found."""
    f, _, classes = found
    if via is None:
        via = () if name in UNFRAMED else (getattr(e, "alias", None) or name,)
    kind = _Method
    if name in SHOWN and not found[1].endswith(".default"):
        v = actuals[0][1].value if isinstance(actuals[0][1], _Promise) else None
        if not user_marked(v) and (name == "summary" or "class" in (getattr(v, "attrs", None) or ())):
            kind = _ShownMethod
    m = kind(f, call, actuals, name, classes, sess.frame, via, name in VISIBLE)
    m.inside = inside and name in SHOWN
    return m


def _actuals(sess, e, args):
    """The arguments of call e, evaluated to args, as promises already forced."""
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
    if name not in DISPATCHES or not args or getattr(e.fn, "name", None) in ("<-", "=", "<<-"):
        # (a replacement's method was looked for by target_method)
        return None
    inside = False
    if GROUP.get(name) == "Ops":
        found = [_users(sess, name, v) for _, v in args[:2]]
        if len(found) == 2 and found[0] and found[1] and found[0][0] is not found[1][0]:
            # (R 4.5.3 warns "Incompatible methods" and uses neither)
            raise NotSupported("%s of two values with different methods of the user's own" % name)
        found, at = next((f for f in found if f), None), 0
    else:
        at = position(name, e) if len(e.args) == len(args) else 0
        v = args[at][1]
        if name in SHOWN and not user_marked(v):
            # (the evaluator looked for the method of a call the program wrote before, first_method; and R's method for
            # a class, a table's format(), calls this one on the bare value)
            own = e.args[at][1] if len(e.args) == len(args) else None
            if type(own) is not _Literal or own.value is not v:
                return None
        inside = name in SHOWN
        found = _users(sess, name, v, inside)
    if found is None:
        return None
    call, actuals = _call(name, e, found[1]), _actuals(sess, e, args)
    if e.args and isinstance(e.args[0][1], Sym) and e.args[0][1].name == "*tmp*":
        # (x[1] of x[1][2] <- 3)
        call = _inner(call)
    if name == "$":
        # (the name after $ is given as a string)
        from .eval import _dollar_name
        field = chr_([_dollar_name(e.args[1][1])])
        return _entered(sess, name, e, found, call, [actuals[0], (None, _forced(field, sess.frame, field))])
    if name in ("as.vector", "unlist"):
        # (each passes its own formals on, their defaults too, R 4.5.3: as.vector.foo(x, mode) gets mode "any")
        given = dict(zip(match(e, GENERICS[name], name), actuals))
        out = []
        for formal in GENERICS[name].formals:
            v = chr_(["any"]) if formal == "mode" else lgl([True])
            out.append((None, given[formal][1] if formal in given else _forced(v, sess.frame, v)))
        return _entered(sess, name, e, found, _inner(Lang(sym(found[1]), [(None, sym(n)) for n in GENERICS[name].formals])),
                        out, (getattr(e, "alias", None) or name, name))
    if GROUP.get(name) == "Summary":
        # (na.rm comes last, FALSE when it wasn't given: max.foo(1, na.rm = FALSE))
        no = lgl([False])
        last = [a for a in actuals if a[0] == "na.rm"] or [("na.rm", _forced(no, sess.frame, no))]
        actuals = [a for a in actuals if a[0] != "na.rm"] + last
    elif name in ("round", "signif"):
        # (x first, by position; signif's digits too, 6 when it wasn't given)
        rest = [a for i, a in enumerate(actuals) if i != at]
        if name == "signif":
            six = int_([6])
            rest = [(None, v) for _, v in rest] or [(None, _forced(six, sess.frame, six))]
        actuals = [(None, actuals[at][1])] + rest
    elif name == "log" and at:
        # (x's value first, the names where they were: log.foo gets x = 2 from log(base = 2, x = f), R 4.5.3)
        tags, values = zip(*actuals)
        actuals = list(zip(tags, (values[at], *values[:at], *values[at + 1:])))
    elif name == "sort":
        _sort_checked(e, args)
    if GROUP.get(name) == "Summary" or name in ("round", "signif"):
        call = values_call(found[1], [(t, a if a is MISSING else _Literal(a.value)) for t, a in actuals])
    return _entered(sess, name, e, found, call, actuals, inside=inside)


def _sort_checked(e, args):
    """sort() evaluates and checks its own decreasing before the method, and no other argument (R 4.5.3)."""
    plan = match(e, GENERICS["sort"], "sort")
    if "decreasing" not in plan:
        return
    v = args[plan.index("decreasing")][1]
    if len(args) > 2 or not (isinstance(v, RVector) and v.type == "logical" and len(v.data) == 1):
        raise NotSupported("sort() of a value with a method of the user's own with these arguments")


def _from_inside(e, at):
    """Whether call e, whose argument at a method is looked for by, is made by a function of R's, as lapply()'s of its
    FUN; do.call()'s counts as the program's own (R 4.5.3)."""
    return type(e.args[at][1]) is _Literal and not isinstance(e, ValuesCall) and not getattr(e, "values", False)


def lazy_method(sess, name, e, at, x):
    """The user's method of builtin name for x, the argument of call e at place at, the others not evaluated yet;
    None for no method, or for a builtin that evaluates them all first (builtin_method's)."""
    if name not in LAZY or name not in DISPATCHES or position(name, e) != at:
        return None
    if name == "sort" and "decreasing" in match(e, GENERICS["sort"], "sort"):
        return None
    inside = name in SHOWN and _from_inside(e, at)
    found = _users(sess, name, x, inside)
    if found is None:
        return None
    own = e.args[at][1]
    actuals = [(t, _forced(own.expr if isinstance(own, _Promise) else own, sess.frame, x) if i == at else
                MISSING if a is EMPTY_DOT else sess._promise(a)) for i, (t, a) in enumerate(e.args)]
    if name in ("cbind", "rbind"):
        # (deparse.level comes first when it was given, R 4.5.3)
        actuals.sort(key=lambda a: a[0] != "deparse.level")
        return _entered(sess, name, e, found, _inner(Lang(sym(name), [(None, sym("deparse.level")), (None, sym("..."))])),
                        actuals)
    if len(actuals) == 1 and name in ("[", "[[") and not _dotted(written_args(e)):
        # (f[] has an empty index, two arguments; f[...] with nothing in ... has one, R 4.5.3)
        actuals.append((None, MISSING))
    return _entered(sess, name, e, found, _call(name, e, found[1]), actuals, inside=inside)


def _dotted(args):
    return any(isinstance(a, Sym) and a.name == "..." for _, a in args)


def target_method(sess, name, lv, x, value, written):
    """The user's method for one level of a replacement's target, x[i], x$name or names(x), to be entered before its
    arguments are evaluated: name is "[<-" with the value to store, or "[" when the level is read (value None);
    written, the level's arguments as written.  None: no method, or one that builtin_method finds."""
    if name not in DISPATCHES or value is None and name != "$" and name not in LAZY:
        return None
    if value is None and name not in ("[", "[[", "$") and position(name, lv) != 0:
        return None
    found = _users(sess, name, x)
    if found is None:
        return None
    given = [(t, MISSING if a is MISSING else sess._promise(a)) for t, a in lv.args[1:]]
    if lv.fn.name == "$":
        from .eval import _dollar_name
        field = chr_([_dollar_name(lv.args[1][1])])
        given = [(None, _forced(field, sess.frame, field))]
    elif not given and lv.fn.name in ("[", "[[") and not _dotted(written):
        # (f[] <- 3 has an empty index: three arguments, R 4.5.3)
        given = [(None, MISSING)]
    shown = [(None, sym("*tmp*"))] + written[1:]
    actuals = [(None, _forced(sym("*tmp*"), sess.frame, x))] + given
    if value is not None:
        shown.append(("value", _Literal(value)))
        actuals.append(("value", _forced(value, sess.frame, value)))
    call = values_call(found[1], shown)
    return _entered(sess, name, lv, found, _inner(call) if value is None else call, actuals)


def print_method(sess, v, given=(), inside=False):
    """Autoprint and print of a list's element: the user's print method for v (a _Method to enter), or None.  given:
    print's other arguments, which it passes on (print(list(f), digits = 6) calls print.foo(x, digits = 6)).  inside:
    for an element of a list given to print(), where R's own methods come first."""
    if not isinstance(v, RClosure) and "class" not in (getattr(v, "attrs", None) or ()):
        return None  # (printed by print.default() there)
    found = _users(sess, "print", v, inside)
    if found is None:
        return None
    x = sym("x")
    call = values_call(found[1], [(None, x)] + [(t, _Literal(a)) for t, a in given])
    actuals = [(None, _forced(x, sess.frame, v))] + [(t, _forced(a, sess.frame, a)) for t, a in given]
    return _entered(sess, "print", None, found, call, actuals, ("<Anonymous>",), inside)


class _InsideMethod(_Method):
    """A method of conditionMessage() or conditionCall() called by R's own code, which finds R's own method for a
    "condition" before the user's, from NextMethod() too."""
    __slots__ = ()


def condition_method(sess, name, found, v, e):
    """The _Method for the user's method found of name, conditionMessage() or conditionCall(), for condition v, called
    by e; or, e None, by R's own code, whose call isn't shown (conditions.own_method)."""
    f, method, classes = found
    from .conditions import _from_inside
    inside = e is None or _from_inside(e)
    if e is None:
        from .conditions import ANONYMOUS
        from .values import INNER
        return _InsideMethod(f, _inner(Lang(sym(method), [(None, ANONYMOUS)])), [(None, _forced(ANONYMOUS, None, v))], name,
                             list(classes), None, (INNER,))
    tag, own = e.args[0]
    own = own.expr if isinstance(own, _Promise) else own
    # (the generic is on the "Calls:" line already, conditions._forced's)
    return (_InsideMethod if inside else _Method)(f, _call(name, e, method), [(tag, _forced(own, sess.frame, v))], name,
                                                  list(classes), None if inside else sess.frame)


def once(method):
    """A generator, for Callback: enters method and gives its value."""
    return (yield method)


def _target(sess, generic, classes, frame, grouped=True):
    """(function, its name, the classes from it on) for the first method of generic along classes, then its default;
    None when there is none.  Rill's own method for a class of R's is reached only by a builtin of the generic's
    name, so a class of R's before any method of the user's is refused rather than passed over."""
    from .attrs import _rs_class
    base = generic in sess.builtins
    for i, c in enumerate(classes):
        found = _of_class(sess, generic, c, frame, grouped)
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
                      "list", "NULL", "name", "call", "environment",
                      # (a condition's own: Rill's functions tell them apart as R's methods do)
                      *CONDITION_CLASSES))


def _string(v, what):
    if not (isinstance(v, RVector) and v.type == "character" and len(v.data) == 1 and v.data[0] is not None):
        raise NotSupported("%s with this generic" % what)
    return v.data[0]


def use_method(sess, call):
    """UseMethod(generic, object): a generator, for Callback; the evaluator returns its value from the generic."""
    frame = sess.frame
    if not isinstance(frame, _Frame):
        raise RError("'UseMethod' used in an inappropriate fashion", call)
    args = {n: v for (_, v), n in zip(call.args, match(call, Closure("generic", "object"), "UseMethod"))}
    if "generic" not in args:
        if call.args:
            raise NotSupported("UseMethod() without generic")
        raise RError("there must be a 'generic' argument", call)
    generic = yield args["generic"]
    if not (isinstance(generic, RVector) and generic.type == "character"):
        raise RError("'generic' argument must be a character string", call)
    generic = _string(generic, "UseMethod()")
    if "object" in args:
        obj = yield args["object"]
    else:
        arg = _given(frame)
        obj = MISSING if arg is MISSING else (yield arg)
    # (an argument given as nothing, f(, 2), is R's empty symbol: f.name's or f.default's, R 4.5.3)
    classes = ["name"] if obj is MISSING else dispatch_class(obj)
    where = caller_of(sess, frame)
    found = _target(sess, generic, classes, where)
    if found is None:
        shown = "c('%s')" % "', '".join(classes) if len(classes) > 1 else classes[0]
        raise RError("no applicable method for '%s' applied to an object of class \"%s\"" % (generic, shown), call)
    f, name, rest = found
    return (yield _Method(f, values_call(name, call_args(frame.call)), frame.actuals, generic, rest, where))


def next_method(sess, call):
    """NextMethod(generic = NULL, object = NULL, ...): a generator, for Callback."""
    frame = sess.frame
    m = getattr(frame, "s3", None)
    if m is None or m.generic is None:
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
    # (from a method of the function's own R 4.5.3 looks for no group's: sum.foo's NextMethod() passes Summary.bar over,
    # as Summary.foo's doesn't)
    grouped = m.classes and getattr(m.call.fn, "name", "").startswith(GROUP.get(m.generic, m.generic) + ".")
    rest = m.classes[1:]
    if type(m) is _InsideMethod and "condition" in rest:
        own = rest.index("condition")
        found = _target(sess, m.generic, rest[:own], None, grouped)
        found = found[:2] + (found[2] + rest[own:],) if found is not None and found[2] else (RBuiltin(m.generic), m.generic, [])
    else:
        found = _target(sess, m.generic, rest, m.frame, grouped)
        if m.generic in ("conditionMessage", "conditionCall") and "condition" not in rest and found is not None and \
                isinstance(found[0], RBuiltin) and found[0].name == found[1]:
            # (R's own is a method for a "condition", not a default)
            found = None
    if found is None:
        err = RError("no method to invoke", call)
        err.frames = ["NextMethod"]
        raise err
    f, name, rest = found
    if type(m) is _ShownMethod and isinstance(f, RBuiltin):
        raise NotSupported("NextMethod() from the program's own %s()" % m.call.fn.name)
    if m.inside and name == m.generic + ".default" and not isinstance(f, RBuiltin):
        raise NotSupported("NextMethod() to the program's own %s() from a function of R's" % name)
    shown = [(t, a) for t, a in call_args(frame.call) if t is None or t not in [x for x, _ in added]] + added
    kind = _InsideMethod if type(m) is _InsideMethod else _Method
    then = kind(f, values_call(name, shown), actuals, m.generic, rest, m.frame)
    then.inside = m.inside
    return (yield then)


def enter(sess, name, call, konts):
    """A call of UseMethod() or NextMethod(): (mode, expr, val) for the evaluator's loop."""
    if sess._in_eval():
        # (R 4.5.3 gives errors of its own for a quoted NextMethod() evaluated there)
        raise NotSupported("%s() evaluated as quoted code" % name)
    if name == "UseMethod":
        # (its value is returned from the generic: nothing after it runs)
        konts.append(("return_value",))
        return sess._resume(Callback(use_method(sess, call), preserve_visibility=True), None, konts)
    return sess._resume(Callback(next_method(sess, call), preserve_visibility=True, frame_call=call,
                                 frame_names=("NextMethod",)), None, konts)


def method_variable(frame, name):
    """.Generic or .Class, which UseMethod() leaves in its method's frame, from frame outwards; None outside one."""
    while frame is not None and (getattr(frame, "s3", None) is None or frame.s3.generic is None):
        frame = getattr(frame, "parent", None)
    if frame is None:
        return None
    if name == ".Generic":
        return chr_([frame.s3.generic])
    if not frame.s3.classes:
        raise NotSupported(".Class in a default method")
    return chr_(list(frame.s3.classes))


def first_method(sess, e, f, at, x):
    """lazy_method for call e of builtin f, when it isn't already a method's default."""
    if type(e) is _DefaultCall or type(f) is _Unmatched:
        return None
    return lazy_method(sess, e.fn.name, e, at, x)


def method_or(sess, k, x):
    """The method for x, the argument of k's call a generic dispatches on; or k's error, the builtin's own."""
    _, name, e, err, at = k
    method = lazy_method(sess, name, e, at, x)
    if method is None:
        if isinstance(err, RError):
            _as_method(e, err)
            _alias_frames(e, err)
        raise err
    return method


_BUILTIN_NAMES = {}


def _builtin_name(sess, f):
    """The name a replacement function (names<-) is registered under: a replacement call applies it as <-."""
    if not _BUILTIN_NAMES:
        _BUILTIN_NAMES.update((id(g), n) for n, g in sess.builtins.items())
    return _BUILTIN_NAMES.get(id(f))


def _condition_only(sess, args):
    """Whether the user-marked values among args are conditions (conditions.py) that R's own code, seeing them as any
    other condition, calls no method of the user's for."""
    from .base import _is_condition
    return all(_is_condition(v) and set(v.attrs) == {"names", "class"} and
               not any(_users(sess, g, v) for g in ("as.character", "format", "length", "names", "$", "[["))
               for _, v in args if getattr(v, "attrs", None) and user_marked(v))


def checked(sess, f, name, args, e):
    """A value with attributes or a class of the user's own (values.user_marked) goes to the user's method when R would
    call one (builtin_method: returned as a Callback that enters it); else it reaches only the builtins R 4.5.3 was
    checked to treat as Rill does (attrs.USER_OK).  Else the arguments, with those the builtin ignores taken off
    (attrs.stripped_args: x[i] and c(x) see only names, dim and dimnames)."""
    from .attrs import USER_OK, stripped_args
    from .noquote import apply, is_noquote
    if name in ("<-", "=", "<<-") and not isinstance(f, RBuiltin):
        name = _builtin_name(sess, f) or name
    if type(e) is not _DefaultCall:
        method = builtin_method(sess, name, e, args)
        if method is not None:
            return Callback(once(method), preserve_visibility=True)
    if any(is_noquote(v) for _, v in args):
        done = apply(sess, f, name, args, e)
        if done is not None:
            return done
    if name not in USER_OK and not _condition_only(sess, args):
        raise NotSupported("%s() of a value with attributes or a class of its own" % name)
    return stripped_args(name, args)
