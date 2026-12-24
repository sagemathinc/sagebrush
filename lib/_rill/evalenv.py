"""eval(), evalq() and eval.parent(), as R 4.5.3 gives them (rill-tests/lang/test_4.R; fitted black-box, from R's
documentation and observed output only).

An evaluation runs on the evaluator's own stack (Callback.in_environment), never by host recursion: its nested calls
count against options(expressions), its loops are the evaluator's, and the memory allowance applies to all it makes.
A list or data frame is evaluated in an EnvFrame of its named elements whose parent is the enclosure; what is assigned
there is gone afterwards, unless a function made there keeps it.  The running eval() is an EvalContext."""

from . import mem
from .envs import DataFrame, HiddenFrame, _arg, _current, _env, _frame, ancestor
from .eval import (DATA_LOCAL_CALLS, PLAIN, Callback, EnvFrame, NotSupported, RError, _AliasCall, _Exits)
from .language import _children, written
from .values import (INNER, MISSING, NULL, Formals, Lang, RClosure, REnv, RExpr, RList, RVector, ShownCall, Sym)

# (sapply(exprs, eval) evaluates in a frame of lapply's own, whose variables and assignments Rill doesn't have)
_LAPPLY_LOCAL = DATA_LOCAL_CALLS | {"X", "FUN", "...", "function", "~", "parent.frame", "on.exit", "delayedAssign", "eval.parent",
                                    "list2env", "new.env", "substitute", "bquote", "missing", "nargs", "match.call"}


class EvalContext:
    """A running eval(): the frame it evaluates in (None for the global environment), its call, which names an error or
    warning there without a call of its own, and the expressions on.exit() left it."""
    __slots__ = ("frame", "call", "among", "exits")

    def __init__(self, frame, call, among=False):
        self.frame = frame
        self.call = call
        # (with()'s: its "Calls:" line has the functions whose arguments are evaluated there, errors.call_context)
        self.among = among
        self.exits = []


def own_context(sess):
    """The EvalContext evaluating in the current environment, the innermost thing running there; None where that is a
    function's call, and for the global environment itself or local()'s."""
    for konts in reversed(sess.stacks):
        for k in reversed(konts):
            if k[0] in ("closure", "closure_exit"):
                if k[1] is sess.frame:
                    return None
            elif k[0] in ("environment", "eval_exit"):
                context = k[5] if k[0] == "environment" else k[1][5]
                if context is not None and context.frame is sess.frame:
                    return context
    return None


def next_exit(sess, k, result, visible, exits, transfer, konts):
    """The next on.exit() expression of an eval() that is ending (k, its "environment" continuation), as
    Session._next_exit() runs a function's."""
    expr = sess._pop_exit(k[5], k[4], exits, transfer and transfer[0])
    if expr is not MISSING:
        sess.frame, sess.scopes, sess.data_columns = k[5].frame, [], None
        konts.append(("eval_exit", k, result, visible, exits, transfer))
        return "eval", expr, None
    sess.frame, sess.scopes, sess.data_columns = k[1:4]
    sess.visible = visible
    sess.depth -= 1
    if transfer is None:
        return "return", None, result
    return sess._transfer(*transfer, konts)


def unwind(sess, k, transfer, uncaught, konts):
    """Session._transfer()'s step past an eval() with exit expressions left: the evaluation of the next, or None."""
    if k[0] == "eval_exit":
        _, k, _, _, exits, before = k
        if before is not None and before[0] is not transfer[0]:
            from .errors import abandoned
            abandoned(before[0])
    else:
        exits, k[5].exits = _Exits(k[5].exits), []
    expr = sess._pop_exit(k[5], k[4], exits, transfer[0])
    if expr is MISSING:
        sess.frame, sess.scopes, sess.data_columns = k[1:4]
        sess.depth -= 1
        return None
    if uncaught:
        from .errors import report_first
        report_first(sess, transfer[0])
    sess.frame, sess.scopes, sess.data_columns = k[5].frame, [], None
    konts.append(("eval_exit", k, NULL, False, exits, transfer))
    return "eval", expr, None


def _shown(call):
    """(the call as its caller wrote it, the name it called the function by)."""
    shown = call.shown if isinstance(call, ShownCall) and call.shown is not None else call
    return shown, getattr(shown.fn, "name", None) or call.fn.name


def _fail(message, call, name):
    err = RError(message, call)
    err.frames = [name]
    return err


def _position(sess, n, call, name):
    """The frame of a function by its number: from the outermost, 1, or back from the current one, below 0."""
    if n == 0:
        return None
    running, exact = [], True
    for konts in sess.stacks:
        for k in konts:
            if k[0] in ("closure", "closure_exit"):
                if exact:
                    running.append(k[1])
            elif k[0] in ("promise", "environment", "eval_exit", "callback") or \
                    k[0] == "args" and sess._r_closure(k[1].fn.name):
                # (R numbers its own functions' frames too)
                exact = False
    if 0 < n <= len(running):
        return running[n - 1]
    if exact and n > len(running) + 1:
        raise _fail("not that many frames on the stack", call, name)
    if exact and n < 0 and len(running) + 1 + n >= 0 and sess.frame is (running[-1] if running else None):
        return running[n] if n >= -len(running) else None
    raise NotSupported("this frame number as envir in eval")


def _names_used(expr):
    stack, out = list(expr.data) if isinstance(expr, RExpr) else [expr], set()
    while stack:
        v = stack.pop()
        if isinstance(v, Sym):
            out.add(v.name)
        elif isinstance(v, (Lang, Formals)):
            stack.extend(a for _, a in _children(v))
    return out


def _from_lapply(call):
    from .apply import FUN_CALL
    return isinstance(call, _AliasCall) and call.shown is FUN_CALL


def _enclosure(sess, call, expr):
    """The enclosure, by default the environment eval() is called from."""
    if isinstance(call, _AliasCall) and not isinstance(getattr(call.shown, "fn", None), Sym):
        raise NotSupported("%s() called by a builtin or other than by its name" % call.fn.name)
    if _from_lapply(call):
        # (what the expression calls can reach the frame too, as its parent.frame(): HiddenFrame)
        if not _LAPPLY_LOCAL.isdisjoint(_names_used(expr)):
            raise NotSupported("sapply(, eval) of an expression that uses the environment it runs in")
        return HiddenFrame(sess)
    return _current(sess, "%s()" % call.fn.name)


def _type(v):
    from .withdata import PRIMITIVES
    if isinstance(v, RClosure):
        return "closure"
    if isinstance(v, Sym):
        return "symbol"
    if isinstance(v, Lang):
        return "language"
    if isinstance(v, RExpr):
        return "expression"
    name = getattr(v, "name", None)
    if name is not None and name not in PRIMITIVES:
        return "closure"
    raise NotSupported("this kind of value as envir in eval")


def _where(sess, call, expr, envir, enclos):
    """(the frame to evaluate in, its enclosure and the data to bind there first, or None)."""
    shown, name = _shown(call)
    if enclos is NULL:
        raise NotSupported("enclos = NULL in eval")
    if enclos is not None and not isinstance(enclos, REnv):
        # (R 4.5.3 says 'NULL' whatever it is)
        raise _fail("invalid 'enclos' argument of type 'NULL'", shown, name)
    if envir is None:
        return _enclosure(sess, call, expr), None
    if isinstance(envir, REnv):
        return _frame(sess, envir, shown, "eval"), None
    if envir is NULL or isinstance(envir, RList):
        parent = _enclosure(sess, call, expr) if enclos is None else _frame(sess, enclos, shown, "eval")
        # (in NULL's case the enclosure itself: R 4.5.3, eval(quote(y <- 1), NULL) binds y there)
        return parent, None if envir is NULL else envir
    if not isinstance(envir, RVector):
        raise _fail("invalid 'envir' argument of type '%s'" % _type(envir), shown, name)
    if envir.attrs and "class" in envir.attrs:
        raise NotSupported("this kind of value as envir in eval")
    if envir.type in ("integer", "double"):
        if len(envir.data) != 1:
            raise _fail("numeric 'envir' arg not of length one", shown, name)
        n = envir.data[0]
        if n is not None and n == n:
            if abs(n) >= 2 ** 31:
                raise NotSupported("this frame number as envir in eval")
            return _position(sess, int(n), shown, name), None
    raise _fail("invalid 'envir' argument of type '%s'" % envir.type, shown, name)


def _bound(sess, parent, data):
    """An environment of data's named elements, the first of a repeated name.  (Rill lists an unhashed one's names
    from the last bound, R data's own order: names(environment()) in list(b = 1, a = 2) is "b" "a".)"""
    names = data.attrs.get("names") if data.attrs else None
    first, older = {}, {}
    for n, v in zip(names.data if names is not None else (), data.data):
        # (a missing name is the variable NA, R 4.5.3)
        n = "NA" if n is None else n
        if n and n not in first:
            first[n] = v
        elif n:
            # (rm() uncovers the next: R 4.5.3, eval(quote({ rm(a); a }), list(a = 1, a = 3)) is 3)
            older.setdefault(n, []).insert(0, v)
    frame = DataFrame(parent, older) if older else EnvFrame(parent, None)
    for n in reversed(list(first)):
        frame.bindings[n] = first[n]
    sess.note_bindings(first)
    return frame


def _run(sess, expr, frame, data, call, among=False):
    """Steps evaluating expr in frame, or in an environment of data over it, under call."""
    if expr is MISSING:
        raise NotSupported("evaluating the empty symbol")
    if not isinstance(expr, (Lang, Sym, RExpr)) or isinstance(expr, RExpr) and not expr.data:
        sess.visible = True
        return NULL if isinstance(expr, RExpr) else expr
    sess.eval_used = True
    n = len(data.data) if data is not None else 0
    parts = len(expr.data) if isinstance(expr, RExpr) else 0
    # (an expression vector's elements as the arguments of one call: admitted here, not held while they run, which would
    # have every operation of theirs read the host's memory)
    with mem.reserve(n, "character", extra_bytes=(mem.PAIR_BYTES + 2 * mem.ELEMENT_BYTES["list"]) * parts):
        pass
    with mem.reserve(n, "character", (parts, "list")):
        if data is not None:
            frame = _bound(sess, frame, data)
        env = REnv(frame) if isinstance(frame, HiddenFrame) else _env(frame)
        return (yield Callback.in_environment(expr, env, returns=True, context=EvalContext(frame, call, among)))


def among(sess, expr, data, frames):
    """The Callback evaluating expr in an environment of data over the current one, under frames, R's functions on the
    "Calls:" line: with()."""
    callback = Callback(None, preserve_visibility=True, frame_call=PLAIN, frame_names=frames, depth=len(frames))
    callback.steps = _run(sess, expr, sess.frame, None if data is NULL else data, PLAIN, True)
    return callback


def eval_(sess, call, args):
    return _forced(sess, call, args, _eval)


def evalq(sess, call, args):
    return _forced(sess, call, args, _evalq)


def _forced(sess, call, args, steps):
    """The Callback of steps, whose arguments are forced under eval()'s first frame, before its second."""
    shown, name = _shown(call)
    callback = Callback(None, preserve_visibility=True, frame_call=shown, frame_names=(name,), depth=1)
    callback.steps = steps(sess, callback, call, args)
    return callback


def _force(args, formals):
    out = []
    for f in formals:
        a = _arg(args, f)
        out.append(None if a is None else (yield a.expr))
    return out


def _eval(sess, callback, call, args):
    expr, envir, enclos = yield from _force(args, ("expr", "envir", "enclos"))
    frame, data = _where(sess, call, expr, envir, enclos)
    callback.frame_names *= 2
    callback.depth = 2
    return (yield from _run(sess, expr, frame, data, callback.frame_call))


def _evalq(sess, callback, call, args):
    envir, enclos = yield from _force(args, ("envir", "enclos"))
    expr = _arg(args, "expr")
    expr = MISSING if expr is None else written(expr)
    frame, data = _where(sess, call, expr, envir, enclos)
    callback.frame_names *= 2
    callback.depth = 2
    if expr is MISSING:
        err = RError("argument is missing, with no default", callback.frame_call)
        err.frames = callback.frame_names
        raise err
    return (yield from _run(sess, expr, frame, data, callback.frame_call))


def eval_parent(sess, call, args):
    if _arg(args, "expr") is None:
        err = RError('argument "expr" is missing, with no default', call)
        err.frames = ["eval.parent", INNER]
        raise err
    name = _shown(call)[1]
    # (R names an error there by a call of eval.parent()'s own, which Rill doesn't show: PLAIN)
    callback = Callback(None, preserve_visibility=True, frame_call=PLAIN, frame_names=(name, INNER))
    callback.steps = _eval_parent(sess, callback, call, args)
    return callback


def _eval_parent(sess, callback, call, args):
    n = _arg(args, "n")
    if isinstance(call, _AliasCall) and not isinstance(getattr(call.shown, "fn", None), Sym):
        raise NotSupported("eval.parent() called by a builtin or other than by its name")
    if _from_lapply(call):
        raise NotSupported("sapply(, eval.parent)")
    here = _current(sess, "eval.parent()", True)
    if n is not None:
        n = yield n.expr
        if not (isinstance(n, RVector) and n.type in ("integer", "double") and len(n.data) == 1 and not n.attrs
                and n.data[0] is not None and 1 <= n.data[0] < 2 ** 31 and n.data[0] == int(n.data[0])):
            raise NotSupported("eval.parent(n =) other than a whole number from 1")
    frame = ancestor(sess, here, 1 if n is None else int(n.data[0]))
    callback.frame_names = (callback.frame_names[0], INNER)
    expr = yield _arg(args, "expr").expr
    callback.frame_names += (INNER,)
    return (yield from _run(sess, expr, frame, None, PLAIN))


ENTRIES = {"eval": eval_, "evalq": evalq, "eval.parent": eval_parent}
