"""Rill's with(data, expr) (first-hour item fh-053), as R 4.5.3 gives it (rill-tests/env/test_2.R).

What R does, observed with the corpus oracle (R 4.5.3) as a black box:

- with(data, expr) evaluates expr in a new environment holding data's variables, enclosed by the caller's (here
  the global environment): a data frame's columns or a list's named elements (the first of a repeated name; an
  unnamed element is no variable), and nothing for NULL or list().  A variable of data hides a global one of
  the same name; a function call still finds the function (with(list(sum = 3), sum(1:4)) is 10).
- Its value is expr's, visible or not as expr leaves it (with(df, z <- 5) prints nothing).  An assignment in
  expr, a replacement too, binds in that environment and is gone afterwards: data and the global environment
  are unchanged.  <<- assigns in the enclosing environments, the global one at top level.
- expr is matched as R matches a formal: an exact expr = first, then a unique partial name (ex =), then the
  first unnamed argument; two arguments for it are 'formal argument "expr" matched by multiple actual arguments'.
  Further arguments are ignored, unevaluated.
- Errors and warnings inside expr are R's eval()'s: the frames of their "Calls:" line begin with "with ->
  with.default -> eval -> eval", then the R closure whose argument was being evaluated (a generic such as mean
  or median, by its own name), then the error's own (seq -> seq.default).  A lookup that fails, and a warning
  that would name its caller's call, name eval's call, "eval(substitute(expr), data, enclos = parent.frame())",
  or the closure's call when its argument was being evaluated (In mean(log10(a))).
- data of another kind: a string or a logical is "invalid 'envir' argument of type 'character'", numbers not of
  length one "numeric 'envir' arg not of length one", in eval's call with the frames "with -> with.default ->
  eval".  with() without data is with.default()'s "argument "data" is missing, with no default"; without expr,
  eval's "argument is missing, with no default".
- break or next inside expr with no loop of its own is eval()'s "no loop for break/next, jumping to top level"
  (R's eval() is no loop boundary to jump through); ls(), rm() and exists() inside expr act on the environment
  (workspace.py).
- Refused: one number as data (R reads it as a frame number), an environment, an error or warning while the
  arguments of an R closure other than a generic are evaluated, an error R raises without a call other than a
  failed lookup, and an error whose frames its function already shortened with "..." when the longer line from
  with() would list the frames left out.  A long "Calls:" line is shortened as R does (_calls_line).

Memory (design section 8.5): the environment refers to data's own vectors, never copies; its names and bindings, one
per element of data, are reserved (as strings) for as long as expr runs.
"""

from . import mem
from .eval import LazyArg, NotSupported, RError, _LoopJump
from .values import NULL, Lang, RList, RVector, Sym, sym, plain

# (R 4.5.3's primitives among Rill's builtins and evaluator forms, recorded from the oracle with is.primitive():
# they are no frame of R's "Calls:" line, so an argument evaluated for one is evaluated in eval's own context)
PRIMITIVES = frozenset("""! != $ %% %*% %/% & * + - / : < <= == > >= Im Re [ [<- [[ [[<- ^ abs all any as.character
as.complex as.double as.integer as.logical as.numeric as.raw attr c class crossprod cummax cummin cumprod cumsum dim
dimnames invisible is.character is.complex is.double is.finite is.infinite is.integer is.list is.logical is.na is.nan
is.null is.numeric length list max min names names<- prod range rep seq_along seq_len sum tcrossprod |
( { && || <- = <<- quote ~ $<- sqrt exp expm1 log log10 log2 log1p floor ceiling trunc round signif""".split())

FRAMES = ("with", "with.default", "eval", "eval")
EVAL_CALL = Lang(sym("eval"), [(None, Lang(sym("substitute"), [(None, sym("expr"))])), (None, sym("data")),
                               ("enclos", Lang(sym("parent.frame"), []))])


def _eval_error(message):
    err = RError(message, EVAL_CALL)
    err.frames = FRAMES[:3]
    return err


# (generics by their help pages, whose own errors name no method, so base.METHODS doesn't list them)
GENERICS = frozenset(("median", "quantile"))


def _is_generic(name):
    from .base import METHODS
    return name in METHODS or name in GENERICS


def _closure_frames(calls):
    """The frames R adds for the calls whose arguments were being evaluated, outermost first: a primitive adds
    none, a generic its own name (its argument is forced where it dispatches); any other closure is refused."""
    out = []
    for c in calls:
        name = getattr(c.fn, "name", None)
        if name in PRIMITIVES:
            continue
        if not _is_generic(name):
            raise NotSupported("an error or warning inside with() while %s()'s arguments are evaluated" % name)
        out.append(name)
    return out


def _pending(sess, base):
    """The calls whose arguments are being evaluated, from the evaluations begun at stack depth base on, each with its
    frame if it is a part's (adapt._Turn) that has one."""
    return [(k[1], getattr(k[-1], "under", None)) for konts in sess.stacks[base:] for k in konts if k[0] == "args"]


def warning_call(sess):
    """The call R names for a warning raised inside with() without a call of its own: the innermost closure whose
    argument is being evaluated, else eval's."""
    for c, frame in reversed(_pending(sess, sess.scopes[-1][1])):
        if frame is not None:
            return Lang(c.fn, c.args)
        name = getattr(c.fn, "name", None)
        if name in PRIMITIVES:
            continue
        if not _is_generic(name):
            raise NotSupported("a warning inside with() while %s()'s arguments are evaluated" % name)
        # (a copy: the generic's own call, which its method's renaming of its warnings doesn't reach)
        return Lang(c.fn, c.args)
    return EVAL_CALL


class NullScope(dict):
    """with(NULL, ...)'s scope: no variables, and R evaluates in the enclosing (global) environment itself, so a
    formula made there keeps the global environment (R 4.5.3: with(NULL, y ~ x) prints y ~ x)."""


def own_scopes(sess):
    """The with() scopes that are an environment of their own (not NULL data's)."""
    return [s for s, _ in sess.scopes if not isinstance(s, NullScope)]


def _scope(data):
    if data is NULL:
        return NullScope()
    if isinstance(data, RList):
        names = data.attrs.get("names") if data.attrs else None
        scope = {}
        if names is not None:
            for n, v in zip(names.data, data.data):
                if n and n not in scope:
                    scope[n] = v
        return scope
    if isinstance(data, RVector) and plain(data):
        if data.type in ("character", "logical", "complex"):
            raise _eval_error("invalid 'envir' argument of type '%s'" % data.type)
        if data.type in ("integer", "double") and len(data.data) != 1:
            raise _eval_error("numeric 'envir' arg not of length one")
    raise NotSupported("with() of this kind of value")


def _match_expr(call, rest):
    """with()'s expr among the arguments after data, matched as R matches a formal: an exact name first, then a
    unique partial one, then the first unnamed argument; a formal matched twice is R's error in the call.  The
    others are `...`, ignored and never evaluated."""
    for hits in ([e for n, e in rest if n == "expr"],
                 [e for n, e in rest if n and n != "expr" and "expr".startswith(n)]):
        if len(hits) > 1:
            raise RError('formal argument "expr" matched by multiple actual arguments', call)
        if hits:
            return hits[0]
    unnamed = [e for n, e in rest if n is None]
    return unnamed[0] if unnamed else None


def with_(sess, call, args):
    data = None
    rest = []
    for name, v in args:
        if name == "data":
            data = v
        elif isinstance(v, LazyArg):
            rest.append((name, v.expr))
    expr = _match_expr(call, rest)
    if data is None:
        raise NotSupported("with() without data")
    # (its environment: a name and a binding per element of data, the vectors themselves shared, never copied;
    # reserved while expr runs, as it lives that long)
    with mem.reserve(len(data.data) if isinstance(data, RList) else 0, "character"):
        scope = _scope(data)
        if expr is None:
            err = RError("argument is missing, with no default", EVAL_CALL)
            err.frames = FRAMES
            raise err
        if isinstance(scope, dict):
            # (an element named like syntax is a binding R's call lookup sees: eval.SYNTAX_CALLS)
            sess.note_bindings(scope)
        sess.scopes.append((scope, len(sess.stacks)))
        try:
            return sess.evaluate(expr)
        except _LoopJump:
            # (break or next with no loop inside expr: R's eval() has none to jump to)
            err = RError("no loop for break/next, jumping to top level", EVAL_CALL)
            err.frames = FRAMES
            raise err
        except RError as err:
            if err.bare:
                raise
            frames = list(FRAMES) + _closure_frames(getattr(err, "pending", None) or ())
            if err.call is None:
                if not err.message.startswith("object '"):
                    raise NotSupported("this error inside with()")
                err.call = EVAL_CALL
            elif err.frames is None and not isinstance(err.call, Sym):
                # (Rill leaves frames unset where R's only frame is the call's function: a closure is one, a
                # primitive none, and a function that isn't found none)
                name = getattr(err.call.fn, "name", None)
                if name not in PRIMITIVES and not err.message.startswith("could not find function"):
                    frames.append(name)
            frames += list(err.frames or ())
            from . import _calls_line
            if _calls_line(frames) is None:
                raise NotSupported("an already shortened \"Calls:\" line inside with()")
            err.frames = tuple(frames)
            err.pending = None
            raise
        finally:
            sess.scopes.pop()


ENTRIES = {"with": with_}
