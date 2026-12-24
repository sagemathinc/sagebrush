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
  that would name its caller's call, show no call (R names
  one of its own code's), or name the closure's call when its argument was being evaluated (In mean(log10(a))).
- data of another kind: a string or a logical is "invalid 'envir' argument of type 'character'", numbers not of
  length one "numeric 'envir' arg not of length one", with the frames "with -> with.default ->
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
from .eval import (EMPTY_DOT, LOOP_FRAMES, NO_JUMP, PLAIN, Forcing, LazyArg, NotSupported, NullScope, RError, _dot_index,
                   _LoopJump, _own_entry, _Promise, _ReturnJump, ended, pending_calls)
from .values import MISSING, NULL, Lang, RClosure, RList, RVector, Sym

# (R 4.5.3's primitives among Rill's builtins and evaluator forms, recorded from the oracle with is.primitive():
# they are no frame of R's "Calls:" line, so an argument evaluated for one is evaluated in eval's own context)
PRIMITIVES = frozenset("""! != $ %% %*% %/% & * + - / : < <= == > >= Im Re [ [<- [[ [[<- ^ abs all any as.character
as.complex as.double as.integer as.logical as.numeric as.raw attr c class crossprod cummax cummin cumprod cumsum dim
dimnames invisible is.character is.complex is.double is.finite is.infinite is.integer is.list is.logical is.na is.nan
is.null is.numeric length list max min names names<- prod range rep seq_along seq_len sum tcrossprod |
( { && || <- = <<- quote ~ $<- sqrt exp expm1 log log10 log2 log1p floor ceiling trunc round signif if""".split())

FRAMES = ("with", "with.default", "eval", "eval")


def _eval_error(message):
    err = RError(message, PLAIN)
    err.frames = FRAMES[:3]
    return err


def _closure_frames(sess, calls):
    """The frames R adds for the calls whose arguments were being evaluated, outermost first: a primitive adds
    none, a generic or another closure its own name (its argument is forced where it dispatches)."""
    from .base import METHODS
    out = []
    for c in calls:
        if isinstance(c, Forcing):
            out.append(c.call.fn.name)
            continue
        name = getattr(c.fn, "name", None)
        if name in PRIMITIVES:
            continue
        if name not in METHODS and not sess._r_closure(name):
            raise NotSupported("an error or warning inside with() while %s()'s arguments are evaluated" % name)
        out.append(METHODS[name][0] if name in METHODS else name)
    return out


def _pending(sess, base):
    """The calls whose arguments are being evaluated, from the evaluations begun at stack depth base on."""
    return [c for konts in sess.stacks[base:] for c in pending_calls(konts)]


def warning_call(sess, scopes=None):
    """The call R names for a warning raised inside with() without a call of its own: the innermost closure whose
    argument is being evaluated, else eval's; None where a builtin forces its own formal, whose warnings are named
    as outside with() (errors.context_call)."""
    from .base import METHODS
    scopes = scopes or sess.scopes
    for c in reversed(_pending(sess, scopes[-1][1])):
        if isinstance(c, Forcing):
            return None
        name = getattr(c.fn, "name", None)
        if name in PRIMITIVES:
            continue
        if name not in METHODS and not sess._r_closure(name):
            raise NotSupported("a warning inside with() while %s()'s arguments are evaluated" % name)
        # (a copy: the generic's own call, which its method's renaming of its warnings doesn't reach)
        return Lang(c.fn, c.args)
    scope = scopes[-1][0]
    # (subset()'s scopes name their own eval() call: subset.py)
    own = getattr(scope, "eval_call", None)
    if own is not None:
        return own
    return PLAIN


def _loop_around(sess, depth):
    """Whether a loop runs in the evaluations up to stack depth depth, for a break in with(NULL, ...) to end."""
    return any(k[0] in LOOP_FRAMES for konts in sess.stacks[:depth] for k in konts)


def _loop_among(sess, variables):
    """Whether a loop runs in the environment of variables, an entry of Session.scopes whose evaluation is running."""
    if variables is None or variables[1] <= 0:
        return False
    for k in sess.stacks[variables[1]]:
        if k[0] in LOOP_FRAMES:
            return True
        if k[0] in ("closure", "closure_exit", "promise", "environment", "eval_exit"):
            break
    return False


# the with(NULL, ...) calls running: (Session.frame, the entry of Session.scopes) of the environment around each
NULLS = []


def no_jump_through(sess, entry, variables):
    """Whether entry (of Session.scopes) is with()'s, whose eval() ends a break or next: an error under the call it is
    an argument of (R 4.5.3, "Error in f(break) :").  A dplyr verb's lets one written outside it through, and with()'s
    one written among the data variables (an entry too) around it, to a loop there."""
    from .dplyr.mask import MASKS
    if variables is not entry and (_loop_among(sess, variables) or variables is None and type(entry[0]) is dict and
                                      _loop_around(sess, entry[1])):
        # (written where there is no data, in the environment of a loop around with(): for (i in 1:3) { h <- F(break);
        # with(list(x = 4), h()) } ends the loop, R 4.5.3)
        return False
    if type(entry[0]) is NullScope or any(e is entry for e in MASKS):
        return not _loop_around(sess, entry[1])
    return type(entry[0]) is dict


def in_function(sess, scopes):
    """Whether a function of the user's called since the data scopes is running: a warning there is under its call, one
    in an argument written among the data too (R 4.5.3, with(list(y = "a"), f(as.integer(y))): "In f(as.integer(y))")."""
    return any(k[0] in ("closure", "closure_exit") for konts in sess.stacks[scopes[-1][1]:] for k in konts)


def _scope(data):
    if data is NULL:
        return NullScope()
    if isinstance(data, RList):
        names = data.attrs.get("names") if data.attrs else None
        scope = {}
        if names is not None:
            for n, v in zip(names.data, data.data):
                n = "NA" if n is None else n
                if n and n not in scope:
                    scope[n] = v
        return scope
    if isinstance(data, RVector) and not data.attrs:
        if data.type in ("character", "logical", "complex"):
            raise _eval_error("invalid 'envir' argument of type '%s'" % data.type)
        if data.type in ("integer", "double") and len(data.data) != 1:
            raise _eval_error("numeric 'envir' arg not of length one")
    raise NotSupported("with() of this kind of value")


# (the variables of R's functions that call a callback, which its expression would see: lapply(d, with, X) gives lapply's)
_CALLER_NAMES = frozenset(("X", "FUN", "FUN.VALUE", "USE.NAMES", "simplify", "i", "..."))


def forwarded(sess, call, expr):
    """expr, an argument unevaluated: where a function of the user's hands on its own `...` in the call it wrote, f <-
    function(d, ...) subset(d, ...), the expression as it was first written, which R evaluates among the data and then
    where subset() is called, never where it was written (env/test_13.R)."""
    shown = getattr(call, "shown", None)
    if not isinstance(expr, _Promise) or shown is None or not any(
            isinstance(a, Sym) and a.name == "..." for _, a in shown.args) or not any(
            v is expr for _, v in sess._dots(sess.frame) or ()):
        return expr
    while isinstance(expr, _Promise):
        expr = expr.expr
    return expr


def _own_expression(sess, expr, data, what):
    """An expression with() or transform() evaluates.  One that came through a callback's `...`, sapply(frames, with,
    sum(v)), reaches every call as one promise, but R evaluates it afresh in each, among that frame's columns: here
    its expression, where the callback was given at top level and names none of the calling function's own
    variables, which R would find (lapply's X); else it is refused."""
    if not isinstance(expr, _Promise) or not isinstance(expr.expr, (Sym, Lang, _Promise)):
        return expr
    while isinstance(expr.expr, _Promise):
        expr = expr.expr
    if not isinstance(expr.expr, (Sym, Lang)):
        return expr
    columns = data.attrs.get("names") if isinstance(data, RList) and data.attrs else None
    if expr.env is not None or sess.frame is not None or _uses(expr.expr, _CALLER_NAMES - set(columns.data if columns else ())):
        raise NotSupported("%s() called by lapply() or another function's callback" % what)
    return expr.expr


class _DataScope:
    """scope, a data argument's values, as the innermost scope while its expression runs.  A callback's (alone) is
    enclosed by the global environment, as lapply's own frame is: with(batch, sapply(frames, with, sum(x > cutoff)))
    finds the global cutoff, never batch's (R 4.5.3), nor a model's data (rill-tests/env/test_12.R).  The depth of the
    evaluations kept with the scope: a warning inside names no call that with() stands in (warning_call)."""
    __slots__ = ("sess", "scope", "alone", "held")

    def __init__(self, sess, scope, alone):
        self.sess, self.scope, self.alone = sess, scope, alone

    def __enter__(self):
        sess = self.sess
        self.held = sess.scopes, sess.data_columns
        if self.alone:
            sess.scopes, sess.data_columns = [], None
        sess.scopes.append([self.scope, len(sess.stacks)])

    def __exit__(self, *error):
        ended(self.sess.scopes.pop())
        self.sess.scopes, self.sess.data_columns = self.held


def _uses(e, names):
    """Whether e has a symbol among names, or one like ..1."""
    if isinstance(e, Lang):
        return _uses(e.fn, names) or any(_uses(a, names) for _, a in e.args)
    return isinstance(e, Sym) and (e.name in names or _dot_index(e.name) is not None)


def _match_expr(call, rest):
    """with()'s expr among the arguments after data, matched as R matches a formal: an exact name first, then a
    unique partial one, then the first unnamed argument; a formal matched twice is R's error in the call.  The
    others are `...`, ignored and never evaluated."""
    unnamed = [e for n, e in rest if n is None]
    for hits in ([e for n, e in rest if n == "expr"],
                 [e for n, e in rest if n and n != "expr" and "expr".startswith(n)]):
        if len(hits) > 1:
            raise RError('formal argument "expr" matched by multiple actual arguments', call)
        if hits and not (hits[0] is EMPTY_DOT and unnamed):
            # (a named empty one leaves its place to the first unnamed: R 4.5.3, f <- function(...) with(d, ...);
            # f(expr = , a))
            return hits[0]
    return unnamed[0] if unnamed else None


def relay(sess, err, own):
    """err, raised by an expression among data evaluated under own, R's functions there: with the frames of R's "Calls:"
    line, and its call.  One without a call of its own is shown by its message alone where R's call is one of its own
    code (stop() directly in with()'s expression: env/test_14.R)."""
    if err.outside and err.call is None and err.message.startswith("object '"):
        return
    pending = getattr(err, "pending", None) or ()
    frames = list(own) + _closure_frames(sess, pending)
    if err.call is None and not err.no_call and not err.callless:
        err.call = PLAIN
    frames += _called(err, pending)
    frames += list(err.frames or ())
    from .errors import frame_names
    outer, whole = frame_names(sess, sess.stacks[-1])
    # (under suppressWarnings() and in a running handler R's line stops above with(): call_context)
    frames = outer if whole else outer + frames
    from .errors import _calls_line
    if _calls_line(frames) is None:
        raise NotSupported("an already shortened \"Calls:\" line inside with()")
    err.frames = tuple(frames)
    err.pending = None


def _called(err, pending):
    """The frame of the function whose call err is under, where Rill leaves it to the call: none or its name."""
    if not err.no_call and not err.callless and err.call is not None and err.call is not PLAIN and err.frames is None:
        # (Rill leaves frames unset where R's only frame is the call's function: a closure is one, a
        # primitive none, and a function that isn't found none)
        name = getattr(err.call.fn, "name", None)
        if name not in PRIMITIVES and not hasattr(err, "unused") and not err.message.startswith(
                "could not find function") and not any(
                c is err.call or getattr(c, "written", None) is err.call for c in pending):
            # (a stop() in an argument is under the call it is the argument of, pending already)
            return [name]
    return []


def among_frames(sess, err, konts):
    """The frames of an error raised directly in with()'s expression, evaluated in an environment of its own
    (evalenv.among), after with()'s: the functions whose arguments were being evaluated, and the call's."""
    for i in range(len(konts) - 1, -1, -1):
        k = konts[i]
        if k[0] in ("closure", "closure_exit"):
            return []
        if k[0] == "environment" and k[5] is not None:
            if not k[5].among:
                return []
            pending = pending_calls(konts[i:])
            try:
                return _closure_frames(sess, pending) + _called(err, pending)
            except NotSupported:
                # (R has a frame there whose name Rill doesn't know)
                return []
    return []


# (calls that make or ask for the environment they are evaluated in)
_ENVIRONMENT = frozenset(("function", "local", "eval", "evalq", "environment", "get", "get0", "mget", "exists",
                          "assign", "ls"))
# (and those that ask for the function they are in, which there is one of R's own: refused as before)
_FUNCTION = frozenset(("parent.frame", "sys.call", "sys.function", "sys.nframe", "sys.frame", "sys.frames", "sys.calls",
                       "sys.parent", "sys.parents", "sys.on.exit", "match.call", "match.arg", "nargs", "on.exit", "eval.parent", "Recall",
                       "UseMethod", "NextMethod", "standardGeneric"))


# (those a function called from the expression asks for the expression's environment)
_CALLER = frozenset(("parent.frame", "eval.parent"))
_ASKED = _CALLER | {"UseMethod"}


def _asks(expr):
    """Whether expr calls one of _FUNCTION, or has it as a value: not a variable of its own by that name, a formal or
    one it assigns.  parent.frame() in a function expr makes is that function's caller, no question of expr's."""
    from .language import _children
    from .values import Formals
    called, named, bound, stack = set(), set(), set(), [(expr, False)]
    while stack:
        v, inner = stack.pop()
        if isinstance(v, Sym):
            named.add(v.name)
        elif isinstance(v, Formals):
            bound.update(n for n, _ in v.items)
            stack.extend((a, inner) for _, a in v.items)
        elif isinstance(v, Lang):
            f = v.fn.name if isinstance(v.fn, Sym) else None
            if f is not None and not (inner and f in _CALLER):
                called.add(f)
            if f in ("<-", "=") and v.args and isinstance(v.args[0][1], Sym):
                bound.add(v.args[0][1].name)
            inner = inner or f == "function"
            stack.extend((a, inner) for _, a in _children(v)[f is not None:])
    return not _FUNCTION.isdisjoint(called) or not _FUNCTION.isdisjoint(named - bound)


def own_environment(sess, expr):
    """Whether expr, an expression among data, is evaluated in an environment of its own, as eval() of a list does
    (evalenv.py), not over the data as Session.scopes: where it makes a function or asks for its environment."""
    if not isinstance(expr, Lang) or sess.data_columns is not None or sess._own_scopes():
        return False
    from .evalenv import _names_used
    names = _names_used(expr)
    if _ENVIRONMENT.isdisjoint(names) and not _called_ask(sess, expr):
        return False
    return _FUNCTION.isdisjoint(names) or not _asks(expr)


def _called_ask(sess, expr):
    """Whether a function of the user's that expr names asks for the environment it is called from, or may have a
    method that does."""
    from .evalenv import _names_used
    for name in _names_used(expr):
        f = _function(sess, name)
        if f is not None and not _ASKED.isdisjoint(_names_used(f.definition)):
            return True
    return False


def _function(sess, name):
    """The user's function name is in the environment around the data, or None."""
    frame = sess.frame
    while frame is not None:
        v = frame.bindings.get(name) if type(frame.bindings) is dict else None
        if isinstance(v, RClosure):
            return v
        frame = frame.parent
    v = sess.globals.get(name)
    return v if isinstance(v, RClosure) else None


class Enclosed:
    """An environment of data's variables over the current one (evalenv._bound) as the current one, while an expression
    that own_environment() names is evaluated: subset(), within() and transform()."""
    __slots__ = ("sess", "data", "held")

    def __init__(self, sess, data):
        self.sess, self.data = sess, data

    def __enter__(self):
        from .evalenv import _bound
        sess = self.sess
        self.held = sess.frame, sess.scopes, sess.data_columns
        sess.eval_used = True
        sess.frame, sess.scopes, sess.data_columns = _bound(sess, sess.frame, self.data), [], None
        return sess.frame

    def __exit__(self, *error):
        self.sess.frame, self.sess.scopes, self.sess.data_columns = self.held


def _in_place(sess, expr, data):
    """Whether with() evaluates expr as eval() does though it asks for no environment: for NULL, in the function around
    it, where that lacks an argument; and where it may remove a name that data repeats."""
    if not isinstance(expr, (Lang, Sym)) or sess.data_columns is not None or sess._own_scopes():
        return False
    if data is NULL:
        return not _jumps(expr) and sess.frame is not None and (
            bool(sess.frame.missing) or any(v is MISSING for v in sess.frame.bindings.values()))
    names = data.attrs.get("names") if isinstance(data, RList) and data.attrs else None
    if names is None or len({"NA" if n is None else n for n in names.data}) == len(names.data):
        return False
    from .evalenv import _names_used
    return "rm" in _names_used(expr) and not _asks(expr)


def with_(sess, call, args):
    data = None
    rest = []
    for name, v in args:
        if name == "data":
            data = v
        elif isinstance(v, LazyArg):
            rest.append((name, forwarded(sess, call, v.expr)))
    expr = _match_expr(call, rest)
    if data is None:
        raise NotSupported("with() without data")
    given, expr = expr, _own_expression(sess, expr, data, "with")
    if expr is EMPTY_DOT:
        given = expr = None
    if expr is given and (_in_place(sess, expr, data) or isinstance(data, RList) and own_environment(sess, expr)):
        from .evalenv import among
        return among(sess, expr, data, FRAMES)
    # (its environment: a name and a binding per element of data, the vectors themselves shared, never copied;
    # reserved while expr runs, as it lives that long)
    with mem.reserve(len(data.data) if isinstance(data, RList) else 0, "character"):
        scope = _scope(data)
        if expr is None:
            raise RError("argument is missing, with no default", PLAIN)
        if isinstance(scope, dict):
            # (an element named like syntax is a binding R's call lookup sees: eval.SYNTAX_CALLS)
            sess.note_bindings(scope)
        null, alone = type(scope) is NullScope, expr is not given
        if null:
            # (lapply(list(NULL), with, f()): in lapply()'s frame)
            scope.made = getattr(call, "made", False)
        around = sess.frame, None if alone else _own_entry(sess.scopes)
        if null:
            NULLS.append(around)
        entry = None
        try:
            with _DataScope(sess, scope, alone):
                entry = sess.scopes[-1]
                return sess.evaluate(expr)
        except _ReturnJump as jump:
            # (return() ends R's eval() with its value: R 4.5.3, with(list(a = 1), return(a)); 5 prints 1 and 5.  One
            # written elsewhere goes on to where it was written: F <- function(x) function() x; with(list(y = 2), {
            # g <- F(return(y)); with(list(), g()); 9 }) is 2.  with(NULL, ...) runs in the environment around it)
            if jump.written is not (around[1] if null else entry) or null and jump.frame is not around[0]:
                raise
            sess.visible = jump.visible
            return jump.value
        except (RError, _LoopJump) if expr is not given else ():
            # (R's frames begin with the callback's: lapply -> FUN -> with.default)
            raise NotSupported("an error inside with() called by lapply() or another function's callback")
        except _LoopJump as jump:
            if jump.scope[1] is not entry and (_loop_among(sess, jump.scope[1]) or jump.scope[1] is None and not null and
                                                 _loop_around(sess, len(sess.stacks))):
                raise
            if isinstance(scope, NullScope) and _loop_around(sess, len(sess.stacks)):
                # (evaluated in the loop's own environment: R 4.5.3, for (i in 1:3) with(NULL, break) ends the loop)
                closure, sequence, opaque, uncalled, _ = jump.state or NO_JUMP
                jump.state = closure or PLAIN, sequence, opaque, uncalled, True
                raise
            # (break or next with no loop inside expr: R's eval() has none to jump to)
            raise RError("no loop for break/next, jumping to top level", PLAIN)
        except RError as err:
            relay(sess, err, FRAMES)
            raise
        finally:
            if null:
                NULLS.pop()


# ---------------------------------------------------------------- transform()

def _syntactic(name):
    from .readcsv import _make_name
    return _make_name(name) == name


# (data.frame()'s own arguments: given to transform() they are options, not columns)
_FRAME_OPTIONS = frozenset(("row.names", "check.rows", "check.names", "fix.empty.names", "stringsAsFactors"))


def _jumps(e):
    """Whether expression e calls return, break or next outside a function it defines."""
    if isinstance(e, Lang):
        name = getattr(e.fn, "name", None)
        if name in ("return", "break", "next"):
            return True
        if name == "function":
            return False
        return _jumps(e.fn) or any(_jumps(a) for _, a in e.args)
    return getattr(e, "name", None) in ("break", "next")


def transform_(sess, call, args):
    """transform(`_data`, ...) of a data frame at top level, as R 4.5.3 gives it: each named argument evaluated as
    with() evaluates (in an environment of the frame's original columns, so a later one doesn't see an earlier
    one's value); a name the frame has replaces that column in place, the others are added after, in order; a value
    of length one, or one dividing the rows, is recycled (a factor too); the result, always visible, is a plain data
    frame keeping the row names (without arguments, the data as they are). Refused: unnamed arguments, repeated or non-
    syntactic names, data.frame()'s options (row.names =, stringsAsFactors = and the rest), values with element names
    (R takes row names from them, or warns), values that aren't plain atomic vectors or factors, lengths that don't fit
    (any value for a frame of no rows), return, break or next, and an error inside an argument."""
    from .factors import is_factor
    from .frames import _auto_rows, _is_time_column, data_frame, is_df, make_df, nrow_of
    data = next((v for n, v in args if n == "_data"), None)
    if data is None:
        raise NotSupported("transform() without data")
    if not is_df(data):
        raise NotSupported("transform() of something other than a data frame")
    dots = [(n, forwarded(sess, call, v.expr) if isinstance(v, LazyArg) else v) for n, v in args if n != "_data"]
    given, dots = dots, [(n, _own_expression(sess, e, data, "transform")) for n, e in dots]
    alone = any(a is not b for (_, a), (_, b) in zip(given, dots))
    names = list(data.attrs["names"].data)
    if any(n is None for n, _ in dots):
        raise NotSupported("transform() with an unnamed argument")
    tags = [n for n, _ in dots]
    if any(t in _FRAME_OPTIONS for t in tags):
        raise NotSupported("transform() with data.frame()'s options")
    if len(set(tags)) != len(tags) or not all(_syntactic(n) for n in tags + names) or len(set(names)) != len(names):
        raise NotSupported("transform() with repeated or non-syntactic names")
    if any(_jumps(e) for _, e in dots):
        raise NotSupported("return, break or next inside transform()")
    n = nrow_of(data)
    with mem.reserve(len(data.data), "character"):
        scope = _scope(data)
        try:
            with Enclosed(sess, data) if not alone and any(own_environment(sess, e) for _, e in dots) else \
                    _DataScope(sess, scope, alone):
                values = [(tag, sess.evaluate(e) if not isinstance(e, (RVector, RList)) else e) for tag, e in dots]
        except _LoopJump:
            raise NotSupported("return, break or next inside transform()")
        except RError as err:
            if alone:
                raise NotSupported("an error inside transform() called by lapply() or another function's callback")
            relay(sess, err, ("transform",))
            raise
    cols, cnames, added, gone = list(data.data), list(names), [], set()
    for tag, v in values:
        if tag in cnames and v is NULL:
            gone.add(tag)
            continue
        if tag not in names:
            # (data.frame()'s argument: a list or a matrix gives several columns, a named vector the row names)
            added.append((tag, v))
            continue
        if not isinstance(v, RVector) or (v.attrs and not is_factor(v) and set(v.attrs) - (
                {"names", "class", "units"} if _is_time_column(v) else {"names"})):
            raise NotSupported("transform() with a value that isn't an atomic vector or a factor")
        if v.attrs and v.attrs.get("names") is not None:
            raise NotSupported("transform() with a value that has element names")
        k = len(v.data)
        if n == 0 or k == 0 or n % k:
            raise NotSupported("transform() with a value whose length doesn't fit the rows")
        with mem.reserve(n, v.type):
            data_n = list(v.data) if k == n else [v.data[i % k] for i in range(n)]
            col = RVector(v.type, data_n, dict(v.attrs) if v.attrs else None)
        cols[cnames.index(tag)] = col
    sess.visible = True
    if gone:
        cols, cnames = [c for c, k in zip(cols, cnames) if k not in gone], [k for k in cnames if k not in gone]
    if not values:
        return data
    # (no rows: no row names either, not even the type of their own, R 4.5.3)
    out = make_df(cols, cnames, data.attrs["row.names"] if n else _auto_rows(0))
    if not added:
        return out
    from .dfops import _plainly
    from .values import Lang, sym
    with _plainly(sess):
        # (the new columns' names as they are, not made syntactic or unique, R 4.5.3)
        return data_frame(sess, Lang(sym("data.frame"), [(None, sym("x"))] * (len(added) + 2)),
                          [(None, out)] + added + [("check.names", RVector("logical", [False]))])


ENTRIES = {"with": with_, "transform": transform_}
