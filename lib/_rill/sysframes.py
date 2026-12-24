"""Rill's function-call frames as values (R-80): sys.nframe, sys.on.exit, identity, force, callCC, and the tail
calls Tailcall and Exec, as R 4.5.3 gives them (rill-tests/closures/test_7.R to test_11.R).

sys.nframe() counts R's frames from the evaluator's continuation stacks.  A builtin that is a closure in R has
frames of its own there, which Rill doesn't make: the ones counted below were each recorded from R as a black box, by
what a function called through them answers; through any other, the number is refused, never guessed."""

from .envs import _current, _frame
from .eval import (SYNTAX_CALLS, Callback, LazyArg, NotSupported, RError, _AliasCall, _InEnvironment, _Literal,
                   _missing_error, _Promise, _ReturnJump, UNFORCED)
from .values import (HIDDEN, HIDDEN_CALL, MISSING, NULL, ExitFunction, Lang, RBuiltin, RClosure, REnv, RVector, Sym,
                     chr_, sym)

# the closures of R's that force any argument of theirs in their own frame (R 4.5.3: h <- function() sys.nframe();
# paste(h(), sep = "") is 2)
ONE_FRAME = frozenset("""array as.vector cat character choose complex dbinom dexp df dnorm dpois dt dunif endsWith
factorial inherits integer is.vector isFALSE isTRUE logical match matrix nchar ncol nrow numeric outer paste paste0
pbinom pexp pf pnorm ppois pt punif qbinom qexp qf qnorm qpois qt qunif rep_len rnorm runif set.seed setNames sprintf
startsWith substr substring tolower toupper typeof unlist which.max which.min""".split())
# those that force their first argument there, and the others in a frame further on (a method's: print(1, digits =
# h()))
FIRST_IN_FRAME = frozenset("""all.equal as.Date as.list cbind cut data.frame diff droplevels duplicated factor format
formatC head is.factor mean median order plot print quantile rank rbind rev seq sort str summary t table tail unique
which""".split())
# (stop("a", h()) is 3 and stop(h()) is 2)
ALONE_IN_FRAME = frozenset(("stop", "warning"))
# builtins that aren't primitives in R, and that Session._r_closure doesn't tell from one
CLOSURES = frozenset(("bzfile", "fifo", "gzcon", "gzfile", "pipe", "stop", "unz", "url", "xzfile", "zstdfile"))
# the closure-in-R builtins whose Callback runs what it yields under the frames it names (Callback.frame_names)
NAMED_FRAMES = frozenset(("apply", "lapply", "sapply", "vapply", "Map", "mapply", "isFALSE", "do.call", "local", "eval",
                          "stopifnot", "message", "identical", "ifelse", "match.arg"))
# (of these, the ones that force an argument under other frames than they call their function: match.fun's)
APPLIES = frozenset(("apply", "lapply", "sapply", "vapply", "Map", "mapply", "isFALSE"))
# the functions the evaluator runs itself, no value of which Rill has
EVALUATED = SYNTAX_CALLS | {"missing", "on.exit", "Recall", "match.arg", "match.call"}


def _unknown(what):
    return NotSupported("sys.nframe() of a function called through %s" % what)


def _callback_frames(callback, below):
    """The frames of R's a builtin's Callback stands for, below being the continuation it runs."""
    if callback.depth is not None:
        if below[0] == "promise" and callback.frame_call is None:
            raise _unknown("an argument of this builtin")
        return callback.depth
    if callback.frame_call is HIDDEN_CALL:
        raise _unknown("callCC()")
    name = getattr(callback.frame_call and callback.frame_call.fn, "name", None)
    if name not in NAMED_FRAMES or not callback.frame_names:
        raise _unknown("%s()" % name if name else "this builtin")
    if name in APPLIES and below[0] == "promise" or name == "message" and len(callback.frame_call.args) != 1:
        raise _unknown("an argument of %s()" % name)
    return len(callback.frame_names)


def _argument_frames(sess, k):
    """The frames of R's a builtin forcing an argument stands for."""
    _, e, _, _, i, plan, order = k
    name = e.fn.name
    if not (sess._r_closure(name) or name in CLOSURES):
        return 0
    at = order[i - 1]
    if name in ONE_FRAME or name in ALONE_IN_FRAME and len(e.args) == 1:
        return 1
    if name in FIRST_IN_FRAME:
        first, formal = sess.formals[name].formals[0], plan[at]
        if formal == first or formal is None and first == "..." and (
                at == 0 and e.args[0][0] is None or name in ("data.frame", "table")):
            return 1
    raise _unknown("an argument of %s()" % name)


def _replacement_frames(sess, k):
    _, _, st = k
    if st is not None and any(sess._r_closure(name) for lv in st["levels"] for name in (lv.fn.name, lv.fn.name + "<-")):
        raise _unknown("an argument of a replacement")
    return 0


def _frames(sess, konts, i):
    """The frames of R's that continuation konts[i] stands for."""
    k = konts[i]
    if k[0] in ("closure", "closure_exit"):
        # (Recall() has one of its own)
        return 2 if k[1].via_recall else 1
    if k[0] == "callback":
        return _callback_frames(k[1], konts[i + 1])
    if k[0] == "args":
        return _argument_frames(sess, k)
    if k[0] == "repl":
        return _replacement_frames(sess, k)
    # (Recall()'s own, left by a tail call: invocation)
    return 1 if k[0] == "recall" else 0


def _running(sess, frame):
    """Where frame's function, or the local() evaluating in it, runs: its stack's index and its place there, or
    None once it has returned."""
    for s in range(len(sess.stacks) - 1, -1, -1):
        konts = sess.stacks[s]
        for i in range(len(konts) - 1, -1, -1):
            k = konts[i]
            if k[0] in ("closure", "closure_exit") and k[1] is frame or k[0] == "environment" and k[4] is frame:
                return s, i
    return None


def nframe(sess, call, args):
    """sys.nframe(): the number of the frame it is evaluated in, a promise's being its own function's; 0 at top
    level, and in a frame that has returned (R 4.5.3)."""
    frame = _current(sess, "sys.nframe()", True)
    if sess._in_eval():
        raise NotSupported("sys.nframe() in eval")
    at = _running(sess, frame) if frame is not None else None
    if at is None:
        return RVector("integer", [0])
    s, i = at
    if s:
        # (a builtin evaluating an argument itself, whose frames nothing on the stacks tells)
        raise _unknown("a builtin's own evaluation of an argument")
    konts = sess.stacks[0]
    return RVector("integer", [sum(_frames(sess, konts, j) for j in range(i + 1))])


def on_exit(sess, call, args):
    """sys.on.exit(): the expressions on.exit() has registered in the function it is evaluated in, a promise's being
    its own function's: the one as it is, several in a {, none (or in local()) NULL."""
    frame = _current(sess, "sys.on.exit()", True)
    if sess._in_eval():
        raise NotSupported("sys.on.exit() in eval")
    exits = frame.exits if frame is not None else ()
    if not exits:
        return NULL
    return exits[0] if len(exits) == 1 else Lang(sym("{"), [(None, e) for e in exits])


def identity(sess, call, args):
    """identity(x): x, as visible as it is, forced in identity's own frame."""
    return Callback(_identity("identity", call, args), preserve_visibility=True, frame_call=call,
                    frame_names=("identity",), depth=1)


def force(sess, call, args):
    """force(x): x evaluated now and given back, the same as identity(x) (?force; R 4.5.3)."""
    return Callback(_identity("force", call, args), preserve_visibility=True, frame_call=call,
                    frame_names=("force",), depth=1)


def _identity(name, call, args):
    if not args:
        err = RError('argument "x" is missing, with no default', call)
        err.frames = [name]
        raise err
    x = args[0][1]
    # (aggregate(x, by, identity) calls it with a value)
    return (yield x.expr) if isinstance(x, LazyArg) else x


# ---------------------------------------------------------------- callCC

def callcc(sess, call, args):
    """callCC(f): f called with an exit function, whose call ends callCC() with its argument's value, from however
    deep.  How R calls f isn't modelled: what would name that call, or list its frame, is refused (HIDDEN)."""
    return Callback(_callcc(sess, args), preserve_visibility=True, frame_call=HIDDEN_CALL, frame_names=(HIDDEN,))


def _callcc(sess, args):
    if not args:
        raise NotSupported("callCC() without a function")
    f = yield args[0][1].expr
    if not isinstance(f, (RClosure, RBuiltin)):
        raise NotSupported("callCC() of anything but a function")
    leaving = ExitFunction()
    return (yield _InEnvironment(Callback.call(f, [(None, leaving)], shown=HIDDEN_CALL), _current(sess, "callCC()"),
                                 leaving))


def leave(sess, target, call, args):
    """The call of a callCC()'s exit function."""
    if len(args) != 1 or args[0][0] is not None or args[0][1] is MISSING:
        raise NotSupported("calling %s with anything but one unnamed argument" % target.name)
    return Callback(_leave(sess, target, call, args[0][1]), frame_call=HIDDEN_CALL, frame_names=(HIDDEN,))


def _leave(sess, target, call, arg):
    value = yield arg
    if target.used:
        # (R 4.5.3's warning at each call after the first, under the call as written; a builtin's own call isn't shown)
        written = isinstance(call.fn, (Sym, Lang)) and getattr(call, "shown", None) is None
        sess.warn("restarting interrupted promise evaluation", call if written else HIDDEN_CALL)
    target.used = True
    if all(sess._landing(konts, target) is None for konts in sess.stacks):
        raise RError("no function to return from, jumping to top level", HIDDEN_CALL)
    raise _ReturnJump(target, value, True)


# ---------------------------------------------------------------- Tailcall and Exec

class _Invocation:
    """target, a function a builtin has found, called by call; with tail, Tailcall()'s or Exec()'s call, made from
    frame in place of the builtin and, at the end of a function's body, of that function (invocation)."""
    __slots__ = ("target", "call", "frame", "tail")

    def __init__(self, target, call, frame=None, tail=False):
        self.target = target
        self.call = call
        self.frame = frame
        self.tail = tail


def _ends(konts):
    """Where the function runs that a call evaluated now is the end of, as the value of its body, of a { there or of
    an if's branch, with no exit expressions; None elsewhere: at top level, in an argument, in return()."""
    i = len(konts) - 1
    while i >= 0 and (konts[i][0] == "if_branch" or konts[i][0] == "brace" and konts[i][2] == len(konts[i][1].args)):
        i -= 1
    return i if i >= 0 and konts[i][0] == "closure" and not konts[i][1].exits else None


def invocation(sess, e, konts):
    """Call e.target (_Invocation).  A tail call that is all its function has left to do (_ends) takes the
    function's place: its frame goes, and the call runs from where the function was called, its arguments still the
    function's (R 4.5.3: f <- function(n) if (n == 0) sys.nframe() else Tailcall(f, n - 1); f(5) is 1, and
    return(Tailcall(f, n - 1)) is an ordinary call: 6).  Recall()'s own frame stays where the function was called by
    it (f <- function(n) if (n) Recall(n - 1) else Tailcall(sys.nframe) is f, Recall, then the call)."""
    if not isinstance(e, _Invocation):
        raise NotSupported("evaluating this kind of value")
    target, call = e.target, e.call
    if not e.tail:
        return sess._invoke(target, call, konts)
    if isinstance(target, ExitFunction):
        raise NotSupported("a tail call of " + target.name)
    konts.pop()[1].steps.close()
    size = len(konts) + 1
    i = _ends(konts)
    back = sess.frame
    ends = i is not None
    if ends:
        _, left, back = konts[i]
        left.left = True
        sess.tail_calls += 1
        if sess.tail_calls % 1024 == 0:
            # (arguments never forced keep every frame they came from, as R's do: the memory allowance bounds
            # them, read here since no step of such a loop asks for enough itself)
            from .mem import SMALL_BYTES, reserve
            with reserve(0, "list", extra_bytes=SMALL_BYTES + 1):
                pass
        del konts[i:]
        if left.via_recall:
            konts.append(("recall",))
    if e.frame is not back and not (ends and konts and konts[-1][0] == "environment"):
        # (the frame to go on in; one that is already there does for a chain of tail calls)
        konts.append(("environment", back, sess.scopes, sess.data_columns, UNFORCED, None))
    sess.frame = e.frame
    sess.depth += len(konts) - size
    if target is None:
        return "eval", call, None
    if ends and isinstance(target, RBuiltin) and target.name != "ifelse" and not sess._r_closure(target.name):
        # (R names a primitive's call there by the primitive: "Error in .Primitive("sum")("a") : ...")
        shown = Lang(Lang(sym(".Primitive"), [(None, chr_([target.name]))]), call.args)
        return sess._enter_builtin(target.name, _AliasCall(target.name, call.args, "<Anonymous>", shown), konts)
    return sess._invoke(target, call, konts)


def _function_named(sess, name, frame, call):
    """Steps finding the function `name` from frame, as a call of it would; None for one the evaluator runs itself."""
    while True:
        value, owner = sess._binding(name, frame)
        if value is MISSING:
            raise _missing_error(name)
        if isinstance(value, _Promise):
            value = yield value
        if isinstance(value, (RClosure, RBuiltin)):
            return value
        if owner is None or value is None:
            break
        frame = owner.parent
    value = sess.attached_function(name)
    while isinstance(value, _Promise):
        yield value
        value = sess.attached_function(name)
    if value is not None:
        return value
    if name in EVALUATED:
        return None
    if name not in sess.builtins and name != "ifelse":
        from .errors import _lacking
        raise _lacking('could not find function "%s"' % name, name, call)
    return RBuiltin(name)


def tailcall(sess, call, args):
    return Callback(_tailcall(sess, call), preserve_visibility=True)


def _tailcall(sess, call):
    """Tailcall(FUN, ...): FUN(...), in place of the function calling it where it is what that function ends with
    (invocation).  FUN is the first argument, whatever its name; a symbol names a function, and so does a string or
    a symbol FUN evaluates to, but only there: elsewhere it is an ordinary call, of a value that is no function
    (R 4.5.3: f <- function() Tailcall("sum", 1); f() is 1, return(Tailcall("sum", 1)) an error)."""
    if not call.args:
        raise RError('argument "FUN" is missing, with no default')
    frame = _current(sess, "Tailcall()")
    fun, args = call.args[0][1], call.args[1:]
    if fun is MISSING or isinstance(fun, (_Literal, _Promise)) or isinstance(fun, Sym) and fun.name == "...":
        raise NotSupported("Tailcall() with FUN empty, from ... or passed by a builtin")
    target = None
    if isinstance(fun, Sym):
        name = fun.name
    else:
        name, target = None, (yield fun)
        if _ends(sess.stacks[-1]) is None:
            if not isinstance(target, (RClosure, RBuiltin)):
                raise RError("attempt to apply non-function")
        elif isinstance(target, Sym):
            fun, name = target, target.name
        elif isinstance(fun, RVector) and fun.type == "character":
            name = "NA" if fun.data[0] is None else fun.data[0]
    if name is not None:
        target = yield from _function_named(sess, name, frame, call)
        if target is None:
            raise NotSupported("Tailcall() of %s()" % name)
    if isinstance(fun, Lang) and isinstance(fun.fn, Sym) and fun.fn.name in ("function", "if", "for", "while", "repeat"):
        # (as R deparses the call: (function(x) x)(1))
        fun = Lang(sym("("), [(None, fun)])
    return (yield _Invocation(target, Lang(fun, args), frame, True))


def exec_(sess, call, args):
    return Callback(_exec(sess, call, dict(args)), preserve_visibility=True)


def _exec(sess, call, args):
    """Exec(expr, envir): the call expr's value is, evaluated in envir as Tailcall() calls a function where it is
    what the function calling Exec() ends with; elsewhere envir's value isn't used, and the call is evaluated where
    Exec() is (R 4.5.3: f <- function() { x <- 9; return(Exec(quote(x + 0), e)) } is 9 whatever e holds)."""
    if "expr" not in args:
        raise RError('argument "expr" is missing, with no default')
    frame = _current(sess, "Exec()")
    expr = yield args["expr"].expr
    env = (yield args["envir"].expr) if "envir" in args else None
    if not isinstance(expr, Lang):
        raise RError('"expr" must be a call expression')
    if env is not None and _ends(sess.stacks[-1]) is not None:
        if env is NULL:
            raise RError("use of NULL environment is defunct")
        if not isinstance(env, REnv):
            raise NotSupported("Exec(envir =) other than an environment")
        frame = _frame(sess, env, call, "Exec()")
        # (its refusal of an environment Rill's lookup can't end at)
        Callback.in_environment(expr, env)
    target = None
    if isinstance(expr.fn, RVector) and expr.fn.type == "character":
        # (R reads "sum"(1) as sum(1))
        expr = Lang(sym(expr.fn.data[0]), expr.args)
    if isinstance(expr.fn, Sym):
        target = yield from _function_named(sess, expr.fn.name, frame, call)
    # (no target: the evaluator runs expr itself)
    return (yield _Invocation(target, expr, frame, True))


ENTRIES = {"sys.nframe": nframe, "sys.on.exit": on_exit, "identity": identity, "force": force,
           "callCC": callcc, "Tailcall": tailcall, "Exec": exec_}
