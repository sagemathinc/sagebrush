"""What calls rarely need, loaded at the first use: the calls the evaluator runs itself (closure_special), named
empty arguments (args.py), and the text of an "unused argument" error."""

from . import mem
from .args import Closure, Primitive, match
from .eval import (EMPTY_DOT, MATCH_EMPTY, PRIMITIVES_WITH_CLOSURE_MATCHING, SUBSCRIPTS, _T_F_DISTRIBUTIONS,
                   Callback, EnvFrame, NotSupported, RError, ValuesCall, _AliasCall, _condition, _dot_index, _Exits,
                   _Literal, _Promise, MaskScope)
from .values import MISSING, NULL, HiddenCall, Lang, RClosure, RList, RVector, ShownCall, Sym, lgl, sym

# (the builtins a named empty first argument may be replaced in, setNames(object = , 1:2, "a"): none dispatches on it or
# counts its arguments, R 4.5.3: rill-tests/closures/test_6.R)
EMPTY_FIRST = {"array", "outer", "setNames", "library", "require"} | _T_F_DISTRIBUTIONS
# (R counts a named empty argument in nargs(), which these answer by: diag(x = , 3) is 1 by 1, diag(3) 3 by 3)
COUNT_ARGS = {"diag", "seq"}
# (those that go on without their first: matrix(, 1, 2) is NA NA, apply/test_44.R builtin-empty-first)
FIRST_DEFAULT = {"factor", "matrix"}
# (the builtins without formals here, and those with a `...` or more after the first, that read every argument
# they are given: apply/test_44.R builtin-empty-evaluated)
EVALUATE_EMPTY = {"c", "+", "-", "*", "/", "^", "%%", "%/%", "==", "!=", "<", ">", "<=", ">=", "&", "|", "!", ":", "attr",
                  "sprintf", "structure"}

# (these do something else with one, which isn't fitted: seq() and diag() count it, the others' formals here aren't all of R's
# or miss it later)
REFUSE_EMPTY = COUNT_ARGS | {"all.equal", "expression", "levels", "prettyNum"}


# ---------------------------------------------------------------- arguments

def deparse_args(call, idx, multiline):
    """R's "(foo = 1, 5)": the actual arguments at idx, as the call wrote them, but 2L as 2 (R 4.5.3)."""
    from .deparse import deparse_lines
    render = lambda e: "\n".join(deparse_lines(e, first_only=not multiline, text="call"))
    args = [(tag, MISSING if v is EMPTY_DOT else v) for tag, v in (call.args[i] for i in idx)]
    # (with an empty one among them, R 4.5.3 shows them as alist()'s: f <- function() 1; f(x = ) is
    # "unused argument (alist(x = ))")
    if any(v is MISSING for _, v in args):
        return "(" + render(Lang(sym("alist"), args)) + ")"
    return render(Lang(sym("f"), args))[1:]


class Unused(RError):
    """R's "unused argument" error: the actual arguments at unused, whose text show_unused() makes again with the
    values of those that came through `...`."""

    def __init__(self, call, unused, multiline):
        RError.__init__(self, None, call)
        self.unused = unused
        self.show(deparse_args(call, unused, multiline))

    def show(self, text):
        self.message = "unused %s %s" % ("argument" if len(self.unused) == 1 else "arguments", text)
        self.args = (self.message,)


def show_unused(sess, err, args):
    """An "unused argument" error (Unused) with the arguments that came through `...` forced, in order, and
    shown by value (R 4.5.3: f <- function(...) toupper(...); f("a", sqrt(4)) is "unused argument (2)", and with
    an unknown variable that one's error)."""
    if any(isinstance(args[i][1], _Promise) for i in err.unused):
        from .fmt import deparse_symbol
        shown, alist = [], False
        for tag, a in (args[i] for i in err.unused):
            empty = a is MISSING or a is EMPTY_DOT or isinstance(a, _Promise) and a.expr is EMPTY_DOT
            alist = alist or empty
            text = "" if empty else _deparse_plain(sess.evaluate(a)) if isinstance(a, _Promise) else _deparse_one_line(a)
            shown.append(text if tag is None else "%s = %s" % (deparse_symbol(tag), text))
        err.show(("(alist(%s))" if alist else "(%s)") % ", ".join(shown))


def _deparse_plain(v):
    """A value as R's "unused argument" error shows one it has forced: its elements alone, on one line, with no
    attributes, no L and a plain NA (R 4.5.3: 2L is 2, c(a = 1) is 1, a matrix 1:4)."""
    from .fmt import deparse_constant, deparse_symbol
    if v is NULL:
        return "NULL"
    if isinstance(v, RList):
        return "list(" + ", ".join(_deparse_plain(e) for e in v.data) + ")"
    if isinstance(v, RVector):
        data = list(v.data)
        n = len(data)
        if not n:
            return ("numeric" if v.type == "double" else v.type) + "(0)"
        if v.type == "integer" and n > 1 and None not in data and data[1] - data[0] in (1, -1) and \
                all(b - a == data[1] - data[0] for a, b in zip(data, data[1:])):
            return "%d:%d" % (data[0], data[-1])
        if v.type in ("logical", "integer", "double", "character") or v.type == "complex" and all(
                e is not None and e == e for e in data):
            parts = ["NA" if e is None else "%d" % e if v.type == "integer" else deparse_constant(RVector(v.type, [e]))
                     for e in data]
            return parts[0] if n == 1 else "c(" + ", ".join(parts) + ")"
    if isinstance(v, Sym):
        return deparse_symbol(v.name)
    if isinstance(v, Lang):
        def plain(e):
            if isinstance(e, Lang):
                return Lang(plain(e.fn), [(tag, plain(a)) for tag, a in e.args])
            return "%d" % e.data[0] if isinstance(e, RVector) and e.type == "integer" and e.data[0] is not None else e
        return _deparse_one_line(plain(v))
    raise NotSupported("the error for an unused argument of this kind of value")


def _deparse_one_line(e):
    from .deparse import deparse_lines
    lines = deparse_lines(e, cutoff=float("inf"))
    if len(lines) != 1:
        raise NotSupported("the error for an unused argument of several lines")
    return lines[0]


def _is_empty(v):
    return v is MISSING or v is EMPTY_DOT


def supplied(args, plan):
    """args and plan without the named empty arguments whose formal a later step gave to another argument."""
    placed = {f for (tag, _), f in zip(args, plan) if tag is None and f is not None}
    keep = [i for i, (tag, v) in enumerate(args) if tag is None or plan[i] not in placed or not _is_empty(v)]
    if len(keep) == len(args):
        return args, plan
    return [args[i] for i in keep], [plan[i] for i in keep]


def left_out(name, e, args, plan):
    """The call, arguments and plan of `name`, one of the functions that call a function on parts of a value, with the
    empty arguments for its formals left out and those for its `...` as they are passed on (eval.APPLY_FAMILY)."""
    keep = [i for i, (_, v) in enumerate(args) if plan[i] is None or not _is_empty(v)]
    args = [(args[i][0], EMPTY_DOT if _is_empty(args[i][1]) else args[i][1]) for i in keep]
    shown = e.shown if isinstance(e, (ShownCall, _AliasCall)) and e.shown is not None else e
    call = _AliasCall(name, args, e.alias, shown, made=e.made) if isinstance(e, _AliasCall) else ShownCall(e.fn, args, shown)
    return call, args, [plan[i] for i in keep]


def passed_empty(sess, name, e, args, own):
    """The call and arguments of builtin `name` where an empty argument reached it through a `...`, that of the program's own
    function or of one like sapply() (sapply(x, `[`, , 1)): what the call written out with it takes (apply/test_44.R
    builtin-empty-*).  own: the builtin reads its arguments unevaluated and does with an empty one what it does."""
    empty = [_is_empty(v) or type(v) is _Promise and v.expr is EMPTY_DOT for _, v in args]
    # (for `[` and `[[` a subscript that takes everything, builtin-empty-subscript)
    args = [(tag, v if not gone else MISSING if name in SUBSCRIPTS else EMPTY_DOT) for (tag, v), gone in zip(args, empty)]
    sig = sess.formals.get(name)
    if name in REFUSE_EMPTY or sig is None and not own and name not in (*SUBSCRIPTS, *EVALUATE_EMPTY, "%in%"):
        named = name in COUNT_ARGS and all(tag is not None for (tag, _), gone in zip(args, empty) if gone)
        raise NotSupported("%s() with %s" % (name, "a named empty argument" if named else "an empty argument passed on"))
    # (whether the arguments are evaluated before their number is looked at: builtin-empty-evaluated-first)
    return _with_args(name, e, args), args, isinstance(sig, Primitive) or name in ("crossprod", "tcrossprod")


def _with_args(name, e, args):
    """The call e with args for its arguments, shown as it was."""
    shown = e.shown if isinstance(e, (ShownCall, _AliasCall)) and e.shown is not None else e
    return _AliasCall(name, args, e.alias, shown, made=e.made) if isinstance(e, _AliasCall) else ShownCall(e.fn, args, shown)


def absent_as_empty(sess, name, args):
    """The arguments of builtin `name`, one of MATCH_EMPTY, those written as a formal of the running function that was itself
    left out as empty ones: (function(x, d) round(x, d))(1.26) is 1 (apply/test_44.R formal-left-out).  rep() evaluates
    its first argument whatever it is."""
    if not any(type(v) is Sym and sess._leads_to_missing(v.name, sess.frame) for _, v in args):
        return args
    from .methcall import has_methods
    if has_methods(sess, name):
        if name == "rep":
            # (its method gets the argument as it is: method-formal-left-out)
            return args
        raise NotSupported("%s() with an argument left out where it has a method of the program's own" % name)
    # (log() leaves out only a named one: sapply(3:4, function(x, d) log(x, d)) is d's error, log-formal-left-out)
    return [(tag, EMPTY_DOT if type(v) is Sym and (i or name != "rep") and (tag is not None or name != "log") and
             sess._leads_to_missing(v.name, sess.frame) else v) for i, (tag, v) in enumerate(args)]


def empty_left_out(sess, name, e, sig, args, plan, own):
    """The call, arguments and plan of builtin `name`, matched, without the empty arguments for its formals.  One matched by
    name leaves its formal to an argument matched by position (args.match), one matched by position takes it: rep(x, times
    = , 2) is rep(x, 2), rep(x, , 2) is rep(x, length.out = 2) (apply/test_44.R builtin-empty-named, builtin-empty-formal)."""
    if name in COUNT_ARGS:
        raise NotSupported("%s() with a named empty argument" % name)
    if name in PRIMITIVES_WITH_CLOSURE_MATCHING and name not in MATCH_EMPTY or name in EVALUATE_EMPTY:
        # (these evaluate the empty argument: f <- function(...) sum(...); f(1, na.rm = , 2) is an error, R 4.5.3)
        return e, args, plan
    if not isinstance(sig, Closure):
        return e, args, plan
    first = sig.formals[0]
    if name == "rep" and _is_empty(args[0][1]):
        # (rep() evaluates the argument written first, whatever its name, being what it dispatches on: f <-
        # function(...) rep(...); f(times = , 1:2) is an error)
        return e, args, plan
    if name not in EMPTY_FIRST and plan.count(first) > 1:
        # (R dispatches on the empty argument, so on the default method, whatever replaced it: f <-
        # function(...) format(...); f(x = , factor("a")) is "1")
        raise NotSupported("%s() with an empty %s = and a value for it" % (name, first))
    from .methcall import has_methods
    if any(tag is None and _is_empty(v) for tag, v in args) and has_methods(sess, name):
        # (a method of the program's own may count or place its arguments otherwise: refusal, not recorded)
        raise NotSupported("%s() with an empty argument passed on where it has a method of the program's own" % name)
    keep, given = [], any(p == first and not _is_empty(v) for (_, v), p in zip(args, plan))
    for i, (tag, v) in enumerate(args):
        if not _is_empty(v):
            keep.append(i)
        elif name in ("with", "within") and plan[i] is None:
            # (what neither evaluates, or an empty expr: withdata.py, dfassign.py)
            keep.append(i)
        elif plan[i] is None and first != "..." and (not own or name in ("aggregate", "sweep")):
            # (one for the `...` of a function that has a first argument of its own may never be read; head() and
            # tail() have their n there, builtin-empty-head)
            if name not in ("head", "tail") or tag != "n" and (tag is not None or i + 1 < len(args)):
                raise NotSupported("%s() with an empty argument passed on" % name)
        elif plan[i] is None or own and name != "outer" and plan[i] == first and not given:
            keep.append(i)
        elif plan[i] == first and (first not in sig.required or name == "sort") and name not in EMPTY_FIRST | FIRST_DEFAULT:
            raise NotSupported("%s() with an empty first argument passed on" % name)
    if len(keep) == len(args):
        return e, args, plan
    args, plan = [args[i] for i in keep], [plan[i] for i in keep]
    return _with_args(name, e, args), args, plan


# ---------------------------------------------------------------- functions of the running call

def on_exit(sess, call):
    given, plan = supplied(call.args, match(call, Closure("expr", "add", "after"), "on.exit"))
    args = {name: value for (_, value), name in zip(given, plan) if value is not MISSING}
    # (the eval() running there, else the function: R 4.5.3, f <- function() { eval(quote(on.exit(cat("a")))); cat("b") }
    # writes ab)
    owner = sess.frame
    if sess._in_eval():
        from .evalenv import own_context
        owner = own_context(sess)
    if owner is None:
        sess.visible = False
        return NULL
    expr = args.get("expr", MISSING)
    add = _on_exit_flag((yield args["add"]), "add", call) if "add" in args else False
    after = _on_exit_flag((yield args["after"]), "lifo", call) if "after" in args else True
    exits = owner.exits
    if type(exits) is _Exits:
        exits = owner.exits = list(exits)
    if not add:
        exits.clear()
    if expr is MISSING:
        expr = NULL
    # (on.exit(NULL) registers nothing; with add = TRUE a NULL is registered like any expression, alone too, as
    # sys.on.exit() shows once there are others: { NULL; cat("a\n") }, R 4.5.3)
    if expr is not NULL or add:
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
        if sess.scopes:
            # (R 4.5.3 finds no choices there: f <- function(d, type = c("u", "v")) with(d, match.arg(type)) is an error)
            raise NotSupported("match.arg() without choices inside with() or a dplyr verb")
        if frame is None or isinstance(frame, EnvFrame) or not isinstance(formal, Sym) or frame.left or \
                sess._in_eval():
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
    if isinstance(written, ShownCall) and isinstance(written.shown, HiddenCall):
        raise NotSupported("match.call() of a call a builtin made")
    if not isinstance(written, ValuesCall) and any(isinstance(a, _Literal) for _, a in written.args):
        # (a builtin's call of the function: R shows its own code's expressions, lapply's FUN(x = X[[i]]),
        # Map's dots[[1L]][[1L]], R 4.5.3; Rill makes no such call)
        raise NotSupported("match.call() of a call a builtin made")
    n = len(written.args)
    # (the arguments' pairs as written, as expressions and in the formals' order, and the formal of each)
    with mem.hold((3 * mem.PAIR_BYTES + 5 * mem.ELEMENT_BYTES["list"]) * n, n):
        return _matched(frame, written)
    yield


def _matched(frame, written):
    if isinstance(written, ValuesCall):
        # (do.call()'s values are the call's own arguments, R 4.5.3: is.numeric(do.call("f", list(1))[[2]]) is
        # TRUE)
        written = Lang(written.fn, [(tag, a.written if isinstance(a, _Literal) else a) for tag, a in written.args])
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


def unbound(sess, var):
    """The error of x[i] <<- v for an x bound nowhere <<- looks."""
    # (R names the call of the enclosing function while it runs, else none, R 4.5.3:
    # f <- function() { g <- function() x[1] <<- 3; g() }; f() is "Error in f() :")
    outer = sess.frame.parent if sess.frame is not None else None
    err = RError("object '%s' not found" % var)
    if isinstance(outer, EnvFrame) or outer is not None and any(
            k[0] == "closure" and k[1] is outer for konts2 in sess.stacks for k in konts2):
        err.call = outer.call
    err.callless = err.call is None
    return err


# (typeof(), R 4.5.3, of the builtins that aren't what Session._r_closure() says: all 488 compared)
_TYPES = dict.fromkeys("log rep round signif Exec Tailcall quote substitute expression call [ [[ $ [<- [[<- $<-".split(), "special") | \
    {"interactive": "builtin"} | dict.fromkeys(
        "bzfile fifo gzcon gzfile pipe stop unz url xzfile zstdfile alist colnames<- rownames<- row.names<- sink setwd dir.create "
        "file.rename help ? example demo help.start help.search".split(), "closure")


def locked(sess, err, call, var, getter):
    """The error of x[i] <<- v for a locked x: err, unless x is a function, whose replacement fails first."""
    err.call = call
    if var not in sess.builtins:
        return err
    if getter == "names":
        return RError("names() applied to a non-vector", call)
    if getter not in ("[", "[[", "$") or not (var[0].isalpha() or var[0] == "."):
        return NotSupported("%s<- of a function" % getter)
    return RError("object of type '%s' is not subsettable" % _type(sess, var), call)


def _type(sess, name):
    return _TYPES.get(name) or ("closure" if sess._r_closure(name) else "builtin")


def not_subsettable(sess, f, call):
    """The error of f[i], f[[i]] or f$a for a function f (R 4.5.3, rill-tests/lang/test_8.R)."""
    return RError("object of type '%s' is not subsettable" % (f.type if isinstance(f, RClosure) else _type(sess, f.name)), call)


def closure_special(sess, name, call, konts):
    """The next step of a call the evaluator runs itself: ifelse(), Recall(), match.arg(), match.call(), on.exit(),
    missing()."""
    if name == "ifelse":
        from .apply import ifelse
        # (a closure in R: its arguments' errors and call-less warnings are under its call, R 4.5.3)
        return sess._resume(Callback(ifelse(sess, call), frame_call=getattr(call, "written", call),
                                     frame_names=("ifelse",)), None, konts)
    if name in ("Recall", "match.call") and sess.frame is not None and sess.scopes:
        # (what runs there is the evaluation of the data's expression, not the function: errors in R 4.5.3)
        raise NotSupported("%s() inside with() or a dplyr verb" % name)
    if name == "Recall":
        if sess._in_eval():
            err = RError("'Recall' called from outside a closure", call)
            err.frames = ["Recall"]
            raise err
        if isinstance(sess.frame, EnvFrame):
            # (local()'s environment: R's error at top level, R 4.5.3, under Recall on the "Calls:" line; inside
            # a function, R's Recall finds that function, which Rill doesn't)
            if any(k[0] in ("closure", "closure_exit") for konts_ in sess.stacks for k in konts_):
                raise NotSupported("Recall() in local() inside a function")
            err = RError("'Recall' called from outside a closure", call)
            err.frames = ["Recall"]
            raise err
        if sess.frame is None:
            raise RError("'Recall' called from outside a closure", call)
        frame = sess.frame
        if frame.left:
            raise NotSupported("Recall() in an argument of Tailcall() or Exec()")
        return sess._enter_closure(frame.closure, frame.call, konts, recall=call)
    if name == "match.arg":
        # (a closure in R: an error or call-less warning while its arguments are forced names its call)
        return sess._resume(Callback(match_arg(sess, call), frame_call=call, frame_names=("match.arg",)), None,
                            konts)
    if name == "match.call":
        if sess.frame is not None and sess.frame.left:
            raise NotSupported("match.call() in an argument of Tailcall() or Exec()")
        return sess._resume(Callback(match_call(sess, call)), None, konts)
    if name == "on.exit":
        if isinstance(sess.frame, EnvFrame) and not sess._in_eval():
            # (R runs it when local()'s eval() ends; Rill keeps exit expressions for functions only)
            raise NotSupported("on.exit() in local()")
        if sess.scopes:
            # (it runs when with()'s eval() ends, or a dplyr verb's)
            raise NotSupported("on.exit() inside with()'s data")
        return sess._resume(Callback(on_exit(sess, call), preserve_visibility=True), None, konts)
    args = call.args
    if len(args) != 1:
        raise RError("%d arguments passed to 'missing' which requires 1" % len(args), call)
    arg = args[0][1]
    if isinstance(arg, RVector) and arg.type == "character" and len(arg) == 1 and arg.data[0] is not None:
        arg = sym(arg.data[0])
    if not isinstance(arg, Sym):
        raise RError("invalid use of 'missing'", call)
    if not arg.name:
        raise RError("attempt to use zero-length variable name", call)
    # (the name as it is: missing("a b") and missing(`a b`) too, R 4.5.3)
    unfound = "'missing(%s)' did not find an argument" % ("..." if _dot_index(arg.name) is not None else arg.name)
    own = sess._own_scopes()
    if own or sess.data_columns is not None:
        # (among data the environment is the data's, whose variables aren't missing, R 4.5.3: with(list(y = 1),
        # missing(y)) is FALSE; it is a dplyr verb's own, above its columns, dplyr 1.2.1: eval.MaskScope)
        here = own[-1] if own else sess.data_columns
        if arg.name in here and (type(here) is not MaskScope or arg.name in here.made):
            sess.depth -= 1
            sess.visible = True
            return "return", None, lgl([False])
        from .errors import context_call
        raise RError(unfound, context_call(sess))
    frame = sess.frame
    if frame is None and arg.name in sess.globals:
        # (R 4.5.3: x <- 1; missing(x) is FALSE, and TRUE where x is the empty symbol)
        if isinstance(sess.globals[arg.name], _Promise):
            raise NotSupported("missing() of a delayed assignment")
        sess.depth -= 1
        sess.visible = True
        return "return", None, lgl([sess.globals[arg.name] is MISSING])
    if frame is None:
        raise RError(unfound)
    if isinstance(frame, EnvFrame) and arg.name not in frame.bindings and (frame.masked or sess._in_eval()):
        raise RError(unfound)
    if arg.name not in frame.bindings and not (frame.dots is not None and
                                              (arg.name == "..." or _dot_index(arg.name) is not None)):
        # (named by the function's own call, R 4.5.3: f <- function() missing(zz); f() is "Error in f() :")
        raise RError(unfound)
    sess.depth -= 1
    sess.visible = True
    return "return", None, lgl([sess._is_missing(arg.name, frame)])
