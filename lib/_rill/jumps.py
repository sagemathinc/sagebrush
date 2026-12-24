"""Jumps an ordinary program doesn't make, loaded at the first: a break or next evaluated outside the text of the loop it
ends, a return() with no function of its own running (in a loop of the global environment, eval()'s and with()'s), and
the end of the host's own stack in deeply nested evaluations."""

from .eval import LOOP_FRAMES, UNFORCED, EnvFrame, LazyArg, NotSupported, RError, _own_entry, _Promise, _ReturnJump
from .values import NULL, Lang, Sym

# (a return() in an argument, in a loop at top level, R 4.5.3.  Of the first, called with at least so many arguments, it
# ends the loop: for (i in 1:2) { cat(i, ""); identical(return(5), 5) } writes 1, conditions/test_4.R
# return-in-an-argument-ends-the-loop; with fewer it is an error, -of-identical.  Of the second it is always an error:
# rep(return(5)), -of-rep, -of-round, -of-signif, -of-call, -of-stop)
COMPILED_CLOSURES = {"identical": 2, "rep_len": 2, "choose": 2, "inherits": 2, "is.vector": 1, "match": 2, "nchar": 1,
                     "typeof": 1}
UNCOMPILED_CALLS = frozenset(("rep", "round", "signif", "call", "stop"))


def _needs_context(loop):
    """Whether a loop ends at a break or next from outside its text because of what its text has (R 4.5.3): a break or
    next in an argument of a call, or a call of eval(), evalq() or source() by name, in its body or a while's condition.
    With g <- function() evalq(break, parent.frame()), for (i in 1:3) { eval(1); g() } ends at 1 (lang/test_6.R
    helper-context, test_13.R loop-break-from-outside-*) and for (i in 1:3) g() is an error (helper-no-context).  Its
    nested loops and functions don't count (helper-context-not)."""
    args = [a for _, a in loop.args]
    stack = [(a, True) for a in (args[2:] if loop.fn.name == "for" else args)]
    while stack:
        e, statement = stack.pop()
        if isinstance(e, (LazyArg, _Promise)):
            e = e.expr
        if not isinstance(e, Lang):
            continue
        name = e.fn.name if isinstance(e.fn, Sym) else None
        if name in ("eval", "evalq", "source") or name in ("break", "next") and not statement:
            return True
        if name in ("for", "while", "repeat", "function"):
            continue
        statement = statement and name in ("{", "(", "if")
        stack.extend((a, statement) for _, a in e.args)
        if name is None:
            stack.append((e.fn, False))
    return False


def names_caller(sess, name):
    """Whether the error of calling a missing argument of this name is under the call of the function running, not under
    the call itself: for a primitive's name but a replacement's, in the running function's own text, where that
    function, or one whose text it is made in, has a loop's word anywhere in its body (R 4.5.3: all 488 names Rill has
    compared: f <- function(sum) { sum(1); while (FALSE) 1 }; f() is "Error in f()", lang/test_8.R
    lang-missing-function-loop, and without the loop "Error in sum(1)", syntax-shadow/test_1.R missing-sum-direct)."""
    from .callfns import _type
    if name not in sess.builtins or name.endswith("<-") or _type(sess, name) == "closure" or not _own_text(sess):
        return False
    frame, inner = sess.frame, None
    while frame is not None:
        closure = getattr(frame, "closure", None)
        if closure is not None:
            looped, within = _loops(closure.definition.args[1][1], inner)
            if inner is not None and not within:
                return False
            if looped:
                return True
            inner = closure.definition
        frame = getattr(frame, "parent", None)
    return False


def _own_text(sess):
    """Whether what is evaluated is the text of the function running, an argument it gives another included: not an
    eval()'s expression, an exit expression, a default argument's or a delayedAssign()'s (lang-missing-function-eval,
    -exit, -default, -delayed)."""
    frame = sess.frame
    for k in _outward(sess, len(sess.stacks[-1])):
        if k[0] in ("closure", "closure_exit") and k[1] is frame:
            return k[0] == "closure"
        if k[0] == "eval_exit" or k[0] == "environment" and k[5] is not None:
            return False
        if k[0] == "promise" and k[1].env is frame and frame is not None and \
                any(v is k[1] for v in frame.bindings.values()):
            return False
    return False


def _loops(body, inner):
    """Whether body has a loop's word anywhere, and whether the function definition inner is in it unquoted
    (lang/test_8.R lang-missing-function-made, -nested)."""
    looped = within = False
    stack = [(body, True)]
    while stack:
        e, code = stack.pop()
        if isinstance(e, (LazyArg, _Promise)):
            e = e.expr
        if isinstance(e, Lang):
            name = e.fn.name if isinstance(e.fn, Sym) else None
            looped = looped or name in ("for", "while", "repeat")
            within = within or e is inner and code
            code = code and name not in ("quote", "evalq", "expression", "bquote", "substitute")
            stack.append((e.fn, code))
            stack.extend((a, code) for _, a in e.args)
    return looped, within


# (the small host frames a deeply nested evaluate() needs left, to begin: CPython has 1,000; the compiled engine runs on
# the JavaScript host's stack, about 4,600 of them, whose end is less exact)
HEADROOM = 60


def headroom(n=HEADROOM):
    """RecursionError unless the host's stack has n small frames left: a nested evaluate() has them before it begins, so
    that ending it (Session._discard) never runs out of stack itself."""
    if n:
        headroom(n - 1)


class Nested(list):
    """The continuations of a deeply nested evaluate(), with the session's state as it begins (abandon)."""
    __slots__ = ("state",)

    def __init__(self, sess):
        from . import mem
        list.__init__(self)
        self.state = (sess.frame, sess.depth, sess._eval_level, sess.scopes, len(sess.scopes), sess.data_columns,
                      len(sess._bodies), mem._open[0], sess.handlers, sess.restarts, sess.applying)

    def restore(self, sess):
        from . import mem
        sess.frame, sess.depth, sess._eval_level, sess.scopes, scopes, sess.data_columns, bodies, \
            mem._open[0], sess.handlers, sess.restarts, sess.applying = self.state
        del sess.scopes[scopes:]
        del sess._bodies[bodies:]
        for level in [n for n in sess.nested if n >= len(sess.stacks)]:
            del sess.nested[level]


def abandon(sess, konts):
    """End the evaluations nested in konts's that the end of the host's stack left unfinished: the compiled engine
    can go past a frame's finally there."""
    while sess.stacks[-1] is not konts:
        inner = sess.stacks[-1]
        sess._discard(inner, 0)
        sess.stacks.pop()
        inner.restore(sess)


def _outward(sess, i):
    """The continuations running outside the innermost stack's i-th, the nearest first."""
    for s in range(len(sess.stacks) - 1, -1, -1):
        konts = sess.stacks[s]
        for j in range(len(konts) - 1 if s < len(sess.stacks) - 1 else i - 1, -1, -1):
            yield konts[j]


def has_context(sess, loop, scope, i):
    """Whether loop, running in scope at the innermost stack's i-th place, catches a break or next from outside
    its own code.  R 4.5.3: one in eval() in an environment other than the global one, in local() or in
    on.exit() does (lang/test_6.R helper-eval-env); one at top level, in a function's own text or in eval() in the
    global environment only for what its text has (_needs_context; helper-no-context, helper-no-context-function,
    helper-eval-global)."""
    if _needs_context(loop):
        return True
    compiled = _compiled(sess, scope, i)
    if compiled is None:
        # (R 4.5.3's answer changes with the calls: with g as in _needs_context and f <- local(function() { for (i in
        # 1:3) g(); i }), the first f() is 1 and the second an error.  Refused: test/rill.test.ts)
        raise NotSupported("break or next, evaluated elsewhere, for a loop of a function made in local() or new.env()")
    return not compiled


def _compiled(sess, scope, i):
    """Whether the loop at the innermost stack's i-th place, running in scope, is one of those that a break or next from
    outside ends only for what their text has (has_context: lang/test_6.R helper-no-context, helper-eval-env); None
    where that depends on the calls so far."""
    local, looped = False, True
    for k in _outward(sess, i):
        kind = k[0]
        if local:
            local = False
            if not (kind == "callback" and k[1].inline):
                return False
        elif kind in ("closure", "closure_exit"):
            if k[1] is scope:
                owner = k[1].closure.enclosing
                while owner is not None and not isinstance(owner, EnvFrame):
                    owner = owner.parent
                return None if owner is not None else kind == "closure"
        elif kind in ("environment", "eval_exit"):
            kont = k if kind == "environment" else k[1]
            if kont[5] is not None:
                if kont[5].frame is scope:
                    return scope is None and looped
            elif kont[4] is scope:
                # (local(): with the code that calls it, in a function or a global loop)
                scope, local, looped = kont[1], True, False
        elif scope is None and (kind in LOOP_FRAMES or kind == "for_sequence"):
            looped = True
    return scope is None and looped


def returned(sess, e, val, konts):
    """The return() call e, its value evaluated: to the function or eval() of its environment.  In the global
    environment one written in a loop ends the outermost loop around it instead, whose value is NULL (R 4.5.3:
    for (i in 1:3) return(i); 5 prints 5); not one in a promise (an argument of a function that is an R closure),
    nor in a loop that is itself in a promise inside a loop's text, nor where a loop around it keeps a context
    (_needs_context: for (i in 1) { eval(1); return(5) } is an error in return(5))."""
    if sess.frame is not None and sess.frame.left:
        from .errors import context_call
        raise RError("no function to return from, jumping to top level", context_call(sess))
    jump = _ReturnJump(sess.frame, val, sess.visible)
    jump.written = _own_entry(sess.scopes)
    if sess.masked():
        # (the call its error in a dplyr verb's argument is under: dplyr/mask.py's jumps)
        from .errors import context_call
        jump.call = context_call(sess, body=False)
    if jump.written is not None:
        if jump.written[1]:
            raise jump
        # (written in a with() that has ended, R 4.5.3: h <- with(list(y = 2), F(return(y))); h() is an error in h())
        raise RError("no function to return from, jumping to top level", _argument_call(sess, konts))
    if sess.data_columns is not None:
        # (by_eval and in_variable end it)
        raise jump
    if sess.frame is None:
        outer, i, context = None, len(konts) - 1, False
        while i >= 0 and not _promised(sess, konts[i]):
            if konts[i][0] in LOOP_FRAMES or konts[i][0] == "for_sequence":
                outer = i
                context = context or konts[i][0] != "for_sequence" and _needs_context(konts[i][1])
            i -= 1
        if outer is not None and not context and not _within_loop(konts[outer][1], konts, i):
            return sess._transfer(_ReturnJump(None, NULL, False), outer, None, konts)
    else:
        context = False
    for k in _outward(sess, len(konts)):
        if (k[1] if k[0] in ("closure", "closure_exit") else k[4] if k[0] == "environment" else
                k[1][4] if k[0] == "eval_exit" else UNFORCED) is sess.frame:
            raise jump
    from .withdata import NULLS
    if (sess.frame, None) in NULLS:
        # (a with(NULL, ...) that runs in the environment the return() is written in ends with it)
        raise jump
    raise RError("no function to return from, jumping to top level", _argument_call(sess, konts) or (e if context else None))


def by_eval(sess, expr):
    """expr's value where R's own code evaluates it with eval(), a formula's subset =: a return() in it ends it with its
    value, and a break or next finds no loop (R 4.5.3, rill-tests/ctrl/ subset-*)."""
    from .eval import PLAIN, _LoopJump
    frame, entry = sess.frame, _own_entry(sess.scopes)
    try:
        return sess.evaluate(expr)
    except _ReturnJump as jump:
        if jump.frame is not frame or jump.written is not entry:
            # (an argument's of the function around, f(return(1)): it leaves the caller)
            raise
        return jump.value
    except _LoopJump as jump:
        if jump.scope[0] is not frame or jump.scope[1] is not entry:
            # (one of the caller's: h <- function(s) xtabs(~ g, d, subset = s); h(break) leaves the caller's loop)
            raise
        raise RError("no loop for break/next, jumping to top level", PLAIN)


def in_variable(sess, expr):
    """expr's value, a variable of a model frame's.  A return() in it would end the list of them all (R 4.5.3: "invalid
    variables"): refused, as a break or next is."""
    from .eval import _LoopJump
    frame = sess.frame
    try:
        return sess.evaluate(expr)
    except _LoopJump:
        raise NotSupported("break or next in a model formula's variable")
    except _ReturnJump as jump:
        if jump.frame is not frame:
            raise
        raise NotSupported("return() in a model formula's variable")


def _compiled_call(call):
    least = COMPILED_CLOSURES.get(getattr(call.fn, "name", None))
    return least is not None and len(call.args) >= least


def _promised(sess, k):
    """Whether what runs under continuation k is an R promise's or an environment's, apart from the code
    around."""
    if k[0] == "args":
        fn = k[1].fn.name
        return fn in UNCOMPILED_CALLS or sess._r_closure(fn) and not _compiled_call(k[1])
    if k[0] == "callback" and k[1].frame_call is not None:
        return not _compiled_call(k[1].frame_call)
    return k[0] in ("promise", "closure", "closure_exit", "environment", "eval_exit", "callback", "catching", "finally",
                    "finally_exit")


def _within_loop(inner, konts, i):
    """Whether the loop inner is part of the text of a loop running outside konts[i], in the same evaluation."""
    for j in range(i, -1, -1):
        k = konts[j]
        if k[0] in ("environment", "eval_exit"):
            return False
        if k[0] in LOOP_FRAMES or k[0] == "for_sequence":
            stack = [k[1]]
            while stack:
                e = stack.pop()
                if e is inner:
                    return True
                if isinstance(e, Lang):
                    stack.extend(a for _, a in e.args)
                    stack.append(e.fn)
    return False


def _argument_call(sess, konts):
    """The call of the R function whose argument is being evaluated, or that is running."""
    for k in _outward(sess, len(konts)):
        if k[0] in ("closure", "closure_exit"):
            return k[1].call
        if k[0] == "callback" and k[1].frame_call is not None:
            return k[1].frame_call
        if k[0] == "args" and (k[1].fn.name == "stop" or sess._r_closure(k[1].fn.name)):
            return k[1]
    return None
