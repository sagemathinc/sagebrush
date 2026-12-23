"""What calls rarely need, loaded at the first use: match.arg(), match.call() and on.exit() (Session._closure_special),
named empty arguments (args.py), and the text of an "unused argument" error."""

from .args import Closure, match
from .eval import (EMPTY_DOT, PRIMITIVES_WITH_CLOSURE_MATCHING, _T_F_DISTRIBUTIONS, EnvFrame, NotSupported, RError,
                   ValuesCall, _AliasCall, _condition, _Literal, _Promise)
from .values import MISSING, NULL, Lang, RVector, ShownCall, Sym, sym

# (the builtins a named empty first argument may be replaced in, setNames(object = , 1:2, "a"): none dispatches on it or
# counts its arguments, R 4.5.3: rill-tests/closures/test_6.R)
EMPTY_FIRST = {"array", "outer", "setNames", "library", "require"} | _T_F_DISTRIBUTIONS
# (R counts a named empty argument in nargs(), which these answer by: diag(x = , 3) is 1 by 1, diag(3) 3 by 3)
COUNT_ARGS = {"diag", "seq"}
# (the primitives that match as closures do here too, R 4.5.3: f <- function(...) round(...); f(1.23, digits = , 1) is 1.2)
MATCH_EMPTY = {"log", "rep", "round", "signif"}


# ---------------------------------------------------------------- arguments

def deparse_args(call, idx, multiline):
    """R's "(foo = 1, 5)": the actual arguments at idx, as the call wrote them."""
    from .fmt import deparse, deparse_call_line
    render = deparse if multiline else deparse_call_line
    args = [(tag, MISSING if v is EMPTY_DOT else v) for tag, v in (call.args[i] for i in idx)]
    # (with an empty one among them, R 4.5.3 shows them as alist()'s: f <- function() 1; f(x = ) is
    # "unused argument (alist(x = ))")
    if any(v is MISSING for _, v in args):
        return "(" + render(Lang(sym("alist"), args)) + ")"
    return render(Lang(sym("f"), args))[1:]


def _is_empty(v):
    return v is MISSING or v is EMPTY_DOT


def supplied(args, plan):
    """args and plan without the named empty arguments whose formal a later step gave to another argument."""
    placed = {f for (tag, _), f in zip(args, plan) if tag is None and f is not None}
    keep = [i for i, (tag, v) in enumerate(args) if tag is None or plan[i] not in placed or not _is_empty(v)]
    if len(keep) == len(args):
        return args, plan
    return [args[i] for i in keep], [plan[i] for i in keep]


def named_empty(name, e, sig, args, plan):
    """The call, arguments and plan of builtin `name` given a named empty argument."""
    if name in COUNT_ARGS:
        raise NotSupported("%s() with a named empty argument" % name)
    if name in PRIMITIVES_WITH_CLOSURE_MATCHING and name not in MATCH_EMPTY:
        # (these evaluate the empty argument: f <- function(...) sum(...); f(1, na.rm = , 2) is an error, R 4.5.3)
        return e, args, plan
    if not isinstance(sig, Closure):
        return e, args, plan
    first = sig.formals[0]
    kept, kept_plan = supplied(args, plan)
    if name == "rep" and _is_empty(args[0][1]):
        # (rep() evaluates the argument written first, whatever its name, being what it dispatches on: f <-
        # function(...) rep(...); f(times = , 1:2) is an error)
        return e, args, plan
    if name not in EMPTY_FIRST and plan.count(first) > kept_plan.count(first):
        # (R dispatches on the empty argument, so on the default method, whatever replaced it: f <-
        # function(...) format(...); f(x = , factor("a")) is "1")
        raise NotSupported("%s() with an empty %s = and a value for it" % (name, first))
    # (an empty argument no other replaced is one left out, R 4.5.3: f <- function(...) paste(...);
    # f("a", sep = , "b") is "a b"; the first keeps its error)
    keep = [i for i, (tag, v) in enumerate(kept) if tag is None or kept_plan[i] in (None, first) or not _is_empty(v)]
    if len(keep) == len(args):
        return e, args, plan
    args, plan = [kept[i] for i in keep], [kept_plan[i] for i in keep]
    if isinstance(e, _AliasCall):
        return _AliasCall(name, args, e.alias, e.shown), args, plan
    return ShownCall(e.fn, args, e.shown if isinstance(e, ShownCall) and e.shown is not None else e), args, plan


# ---------------------------------------------------------------- functions of the running call

def on_exit(sess, call):
    given, plan = supplied(call.args, match(call, Closure("expr", "add", "after"), "on.exit"))
    args = {name: value for (_, value), name in zip(given, plan) if value is not MISSING}
    if sess.frame is None:
        sess.visible = False
        return NULL
    expr = args.get("expr", MISSING)
    add = _on_exit_flag((yield args["add"]), "add", call) if "add" in args else False
    after = _on_exit_flag((yield args["after"]), "lifo", call) if "after" in args else True
    exits = sess.frame.exits
    if not add:
        exits.clear()
    if expr is not MISSING and expr is not NULL:
        exits.insert(len(exits) if after else 0, expr)
    sess.visible = False
    return NULL


def _on_exit_flag(value, label, call):
    try:
        return _condition(value, call)
    except RError:
        raise RError("invalid '%s' argument" % label, call)


def match_arg(sess, call):
    """match.arg(arg, choices, several.ok = FALSE), fitted to R 4.5.3: without choices, arg names a formal of the
    function it is called in, whose default is the choices.  NULL is the first choice, and so is arg identical
    to the choices (all of them with several.ok); else each element matches a choice exactly or by a unique
    prefix."""
    given, plan = supplied(call.args, match(call, Closure("arg", "choices", "several.ok"), "match.arg"))
    args = {name: value for (_, value), name in zip(given, plan) if value is not MISSING}
    if "arg" not in args:
        raise NotSupported("match.arg() without arg")

    def fail(message):
        err = RError(message, call)
        err.frames = ["match.arg"]
        return err
    # (R 4.5.3's order: arg first, then the choices (not at all when arg's type is wrong), then several.ok
    # (not for a NULL arg): x <- "aa"; match.arg({x <- "ab"; "a"}, c(x, "cc")) is "ab")
    v = yield args["arg"]
    if v is not NULL and not (isinstance(v, RVector) and v.type == "character"):
        raise fail("'arg' must be NULL or a character vector")
    if "choices" in args:
        choices = yield args["choices"]
    else:
        frame = sess.frame
        formal = args["arg"]
        if frame is None or isinstance(frame, EnvFrame) or not isinstance(formal, Sym) or frame.left:
            raise NotSupported("match.arg() without choices outside a function's own formal")
        defaults = dict(frame.closure.definition.args[0][1].items)
        default = defaults.get(formal.name, MISSING)
        if default is MISSING:
            raise NotSupported("match.arg() of a formal without a default")
        choices = yield default
    if not (isinstance(choices, RVector) and choices.type == "character"):
        raise NotSupported("match.arg() with choices that aren't strings")
    opts = choices.data
    cnames = choices.attrs.get("names") if choices.attrs else None

    def pick(idx):
        # (the matched choices, with their names, R 4.5.3: names(match.arg("b", c(a = "aa", b = "bb"))) is "b")
        out = RVector("character", [opts[i] for i in idx])
        if cnames is not None:
            out.attrs = {"names": RVector("character", [cnames.data[i] for i in idx])}
        return out
    if v is NULL:
        return pick([0][:len(opts)])
    several = False
    if "several.ok" in args:
        several = _condition((yield args["several.ok"]), call)
    vnames = v.attrs.get("names") if v.attrs else None
    same_names = (vnames is None and cnames is None) or (vnames is not None and cnames is not None
                                                        and list(vnames.data) == list(cnames.data))
    if list(v.data) == list(opts) and same_names and set(v.attrs or {}) <= {"names"}:
        return pick(list(range(len(opts))) if several else [0][:len(opts)])
    if not several and len(v.data) != 1:
        raise fail("'arg' must be of length 1")
    if several and not v.data:
        raise fail("'arg' must be of length >= 1")
    # (NA, an arg element or a choice, matches as the string "NA", R 4.5.3: match.arg("N", c("a", NA)) is NA)
    keys = ["NA" if c is None else c for c in opts]
    hits = []
    for s in v.data:
        s = "NA" if s is None else s
        if s == "":
            continue
        if s in keys:
            hits.append(keys.index(s))
            continue
        pre = [i for i, c in enumerate(keys) if c.startswith(s)]
        if len(pre) == 1:
            hits.append(pre[0])
    if not hits:
        left, right = ("\u201c", "\u201d") if sess.options["useFancyQuotes"] else ('"', '"')
        raise fail("'arg' should be one of " + ", ".join(left + c + right for c in keys))
    return pick(hits)


def match_call(sess, call):
    """match.call() in a function: its call as written, each argument named by the formal it matched, in the
    formals' order, with the ... arguments in place (R 4.5.3: h(y = 3, 1) is h(x = 1, y = 3))."""
    if call.args:
        raise NotSupported("match.call() with arguments")
    frame = sess.frame
    if frame is None or isinstance(frame, EnvFrame):
        raise NotSupported("match.call() outside a function")
    written = frame.call
    if not isinstance(written, ValuesCall) and any(isinstance(a, _Literal) for _, a in written.args):
        # (a builtin's call of the function: R shows its own code's expressions, lapply's FUN(x = X[[i]]),
        # Map's dots[[1L]][[1L]], and do.call(quote = TRUE)'s base::quote(1), R 4.5.3; Rill makes no such call)
        raise NotSupported("match.call() of a call a builtin made")
    if isinstance(written, ValuesCall):
        # (do.call()'s values are the call's own arguments, R 4.5.3: is.numeric(do.call("f", list(1))[[2]]) is
        # TRUE; Rill shows a single plain value as R does, not yet a vector, a list or an attributed value)
        for _, a in written.args:
            if isinstance(a, _Literal) and not (isinstance(a.value, RVector) and len(a.value) == 1
                                                and not a.value.attrs):
                raise NotSupported("match.call() of do.call() with an argument other than a single plain value")
        written = Lang(written.fn, [(tag, a.value if isinstance(a, _Literal) else a) for tag, a in written.args])
    actuals = [(tag, a.expr if isinstance(a, _Promise) else a) for tag, a in written.args]
    if any(isinstance(a, Sym) and a.name == "..." for _, a in actuals) or frame.via_recall:
        raise NotSupported("match.call() of a call forwarding ...")
    plan = match(Lang(written.fn, actuals), frame.closure.signature, None, multiline=True)
    formals = [name for name, _ in frame.closure.definition.args[0][1].items]
    out = []
    for f in formals:
        if f == "...":
            out.extend((tag, a) for (tag, a), p in zip(actuals, plan) if p is None)
        else:
            # (an empty argument matched to a formal is left out, R 4.5.3: f <- function(x, y) match.call();
            # f(, 2) is f(y = 2), and f(x = , 2) is f(x = 2); in ... it stays, f(1, , 3) with function(x, ...) is
            # f(x = 1, , 3))
            out.extend((f, a) for (_, a), p in zip(actuals, plan) if p == f and a is not MISSING)
    return Lang(written.fn, out)
    yield


def unbound(sess, var):
    """The error of x[i] <<- v for an x bound nowhere <<- looks."""
    # (R names the call of the enclosing function while it runs, else none, R 4.5.3:
    # f <- function() { g <- function() x[1] <<- 3; g() }; f() is "Error in f() :")
    outer = sess.frame.parent if sess.frame is not None else None
    err = RError("object '%s' not found" % var)
    if isinstance(outer, EnvFrame) or outer is not None and any(
            k[0] == "closure" and k[1] is outer for konts2 in sess.stacks for k in konts2):
        err.call = outer.call
    err.contextualized = err.call is None
    return err


# (typeof(), R 4.5.3, of the builtins that aren't what Session._r_closure() says)
_TYPES = dict.fromkeys("log rep round signif Exec Tailcall quote".split(), "special") | {"interactive": "builtin"} | \
    dict.fromkeys("bzfile fifo gzcon gzfile pipe stop unz url xzfile zstdfile".split(), "closure")


def locked(sess, err, call, var, getter):
    """The error of x[i] <<- v for a locked x: err, unless x is a function, whose replacement fails first."""
    err.call = call
    if var not in sess.builtins:
        return err
    if getter == "names":
        return RError("names() applied to a non-vector", call)
    if getter not in ("[", "[[", "$") or not (var[0].isalpha() or var[0] == "."):
        return NotSupported("%s<- of a function" % getter)
    kind = _TYPES.get(var) or ("closure" if sess._r_closure(var) else "builtin")
    return RError("object of type '%s' is not subsettable" % kind, call)
