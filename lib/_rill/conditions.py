"""R's condition system: tryCatch(), withCallingHandlers(), conditions as values, signalCondition() and restarts, as R
4.5.3 gives them (black-box: R's documentation and the oracle's outputs only; rill-tests/conditions/).  A first-use
module: Rill's start doesn't carry it (base._lazy).

- A condition is a list of its message and call, and any other fields, with its classes.  The session keeps the
  handlers established (Session.handlers), innermost first; a condition is offered to each in turn whose class it has.
  An exiting handler's (tryCatch(), try()) ends the evaluation up to where it was established, on.exit() and finally
  expressions run on the way, and only then is its function called.  A calling handler's (withCallingHandlers()) is
  called where the condition was raised, with the handlers established before it, and the next is tried when it
  returns.
- Errors are offered when the evaluator first sees them (signal_error), a builtin's warnings as it raises them
  (warned: a handler then runs in an evaluation of its own, inside the builtin), and message()'s, warning()'s and
  signalCondition()'s by the steps those give.
- How deep these nest differs from R: tryCatch() inside tryCatch()'s expression takes fewer nested calls here than there,
  so a recursion of some 800 of them that R stops ("evaluation nested too deeply") can run, and sys.nframe() counts R's
  frames only where a recorded case gives the number.
- What isn't an R error in Rill, a refusal or a limit of its own, is no condition: no handler sees it, and no finally
  expression runs.  R's own limit on nested calls is caught by tryCatch(error =) and try() only.

A condition's call is given where the program wrote it: a function of its own, a primitive, message() or
withCallingHandlers().  Any other is one R's own code makes (ANONYMOUS): conditionCall(), print() and a message of it are
refused, and so is the report of an error or a warning that nothing catches."""

from . import mem
from .eval import (EMPTY_DOT, HOLDING, INSIDE_R, NESTED_TOO_DEEPLY, PLAIN, Callback, Catching, Caught, Exit, Finally, LazyArg,
                   NotSupported, RError, Running, ValuesCall, _DefaultCall, _Frame, _InEnvironment, _Literal, _Promise, plain_error)
from .values import (ANONYMOUS, INNER, NULL, UNKNOWN, HiddenCall, Lang, MISSING, RBuiltin, RClosure, RList, RVector, ShownCall, Sym, UNKNOWN_FIELD, call,
                     chr_, sym, user_marked)

from .errors import ERROR, clipped, own_frame

# (how many evaluations may be running on the host's own stack when a builtin's warning is offered to handlers, on
# another: one more than the host has room for would be an error R doesn't have.  Ours, for the host's stack: without
# it, a warning's handler that warns again, each inside the last, reaches the end at 120 to 150 in CPython, and not by
# 300 in the CLI's engine)
NESTED_HANDLERS = 100
WARNING = ("simpleWarning", "warning", "condition")
MESSAGE = ("simpleMessage", "message", "condition")
# the primitives whose own call an error or a warning of theirs names
PRIMITIVES = frozenset("""+ - * / ^ %% %/% %*% == != < > <= >= & | ! && || : ( [ [[ $ if while for switch <- c length sum prod
max min range abs sqrt exp log log2 log10 log1p expm1 sin cos tan asin acos atan sinh cosh tanh gamma lgamma digamma
trigamma floor ceiling trunc round signif cumsum cumprod cummax cummin rep seq_len seq_along names dim dimnames levels
Re Im Mod Arg Conj xtfrm any all as.integer as.double as.numeric as.character as.logical as.complex""".split())
# those of them the evaluator runs
CONTROL = frozenset(("if", "while", "for", "&&", "||", "switch"))
# the arguments of R's functions that take a function (?lapply, ?Reduce): R's own code calls it by that name
CALLED_AS = frozenset(("FUN", "f"))


class Handler:
    """A handler established for class cls: function called, where the condition is raised when token is None, else
    after leaving the Catching expression with that token; neither, suppressWarnings()'s."""
    __slots__ = ("cls", "function", "token", "index", "caught")

    def __init__(self, cls, function, token, index=0):
        self.cls = cls
        self.function = function
        self.token = token
        self.index = index
        # (the last condition on its way to it, a Caught: Session._transfer)
        self.caught = None

    def suppresses(self):
        return self.function is None and self.token is None


SUPPRESS = Handler("warning", None, None)


class Barrier(Handler):
    """Stands in front of the handlers outside a dplyr verb while it evaluates an argument: a condition of one of kinds
    doesn't reach them, the verb's own error or warning does."""
    __slots__ = ("kinds",)

    def __init__(self, *kinds):
        Handler.__init__(self, None, None, object())
        self.kinds = kinds


VERB = Barrier("error", "warning")
SELECTION = Barrier("error")


def established(sess, handlers, body):
    """Steps evaluating body with handlers established, the first innermost."""
    # (steps that Stop left can be closed when another run is under way: they change nothing then)
    outer, run = sess.handlers, sess.run
    for h in reversed(handlers):
        sess.handlers = (h, sess.handlers)
    try:
        return (yield body)
    finally:
        if sess.run is run:
            sess.handlers = outer


# ---------------------------------------------------------------- conditions as values

class Classes(tuple):
    """An error's classes where Rill knows only that they include these: its condition is a Partial."""
    __slots__ = ()


# the other classes a missing argument's error, or that of calls nested too deeply, can have (R 4.5.3)
KINDS = frozenset(("evalError", "getMissingError", "getvarError", "log1Error", "MathMissingError", "missingArgError",
                   "expressionStackOverflowError", "stackOverflowError"))


class SomeClasses:
    """The class attribute's data of a missing argument's error: known, and before them one of KINDS that Rill doesn't
    know.  R 4.5.3 gives "evalError" the first time a function runs and "getvarError" later, or at once where it has a
    loop, and others in log() and round() (rill-tests/conditions/test_8.R).  Whether it has a class is answered where
    that is sure; reading them all is refused."""
    __slots__ = ("known",)

    def __init__(self, known):
        self.known = known

    def __len__(self):
        return len(self.known) + 1

    def __contains__(self, name):
        if name in self.known:
            return True
        if name in KINDS:
            self._refuse()
        return False

    def _refuse(self, *_):
        raise NotSupported("the first class of a missing argument's error, which depends on how often its function has run")

    __iter__ = __getitem__ = __add__ = __radd__ = __mul__ = __rmul__ = _refuse


class Unsure(Classes):
    """Classes of an error whose condition has every field: only its first class isn't known (SomeClasses)."""
    __slots__ = ()


class Partial:
    """The condition of an error whose classes or fields Rill doesn't know: only its message is given, and the
    Classes it is known to have."""
    __slots__ = ("message", "classes")

    def __init__(self, message, classes):
        self.message, self.classes = message, classes


class Unread(Partial):
    """The condition of an error or a warning whose message Rill doesn't know in full: reading it is refused."""
    __slots__ = ("refusal",)

    def __init__(self, refusal, classes):
        self.refusal, self.classes = refusal, classes

    @property
    def message(self):
        raise self.refusal


# classes a Partial condition is known not to have
OTHERS = frozenset(WARNING + MESSAGE + ("simpleError", "simpleCondition", "interrupt")) - {"condition"}


def make(message, call, classes, fields=()):
    """A condition: message (a string or a value), call (NULL for none) and its other fields, as (name, value)."""
    names = ["message", "call"] + [n for n, _ in fields]
    return RList([chr_([message]) if isinstance(message, str) else message, call] + [v for _, v in fields],
                 {"names": chr_(names), "class": chr_(list(classes))})


def classes_of(v):
    if not (isinstance(v, RList) and v.attrs and "class" in v.attrs):
        return ()
    classes = v.attrs["class"].data
    return classes.known if type(classes) is SomeClasses else classes


def is_condition(v):
    return isinstance(v, Partial) or "condition" in classes_of(v)


def field(v, name):
    names = v.attrs.get("names")
    return next((x for x, n in zip(v.data, names.data) if n == name), NULL) if names is not None else NULL


def text(m):
    """A condition's message m as one string."""
    if isinstance(m, RVector) and m.type == "character" and len(m.data) == 1 and m.data[0] is not None:
        return m.data[0]
    raise NotSupported("a condition whose message isn't one string")


def call_of(v):
    return ANONYMOUS if isinstance(v, Partial) else field(v, "call")


# ---------------------------------------------------------------- the user's own conditionMessage() and conditionCall()

def own_method(sess, name, v, e=None):
    """The user's method of name, conditionMessage() or conditionCall(), for condition v, to enter; or None.  e: the
    program's own call of it; without one it is R's own functions that ask (signalCondition(), stop(), warning(),
    message(), try(), print() and as.character()), which see the methods bound outside functions only, and R's own for
    a "condition" before the user's (R 4.5.3)."""
    classes = v.classes if isinstance(v, Partial) else classes_of(v)
    inside = e is None or _from_inside(e)
    from .s3 import condition_method, find_method
    frame = None if inside else sess.frame
    for i, c in enumerate(classes):
        f = None if inside and c == "condition" else find_method(sess, name + "." + c, frame)
        if f is not None:
            return condition_method(sess, name, (f, name + "." + c, classes[i:]), v, e)
    return None


def _from_inside(e):
    """Whether call e of conditionMessage() or conditionCall() is one that R's own code makes, of a handler or of
    lapply()'s FUN, which sees the methods those functions do (R 4.5.3); do.call()'s is the program's."""
    if isinstance(e, ValuesCall) or isinstance(getattr(e, "shown", None), ValuesCall):
        return False
    if isinstance(e, ShownCall):
        if isinstance(e.shown, HiddenCall) or getattr(getattr(e.shown, "fn", None), "name", None) in CALLED_AS:
            return True
    return any(isinstance(a, _Literal) for _, a in e.args)


def ask_message(sess, v):
    """conditionMessage(v) as R's own functions ask it.  Steps."""
    method = own_method(sess, "conditionMessage", v)
    if method is not None:
        return (yield method)
    return chr_([v.message]) if isinstance(v, Partial) else field(v, "message")


def ask_call(sess, v):
    """conditionCall(v), the same.  Steps."""
    method = own_method(sess, "conditionCall", v)
    return call_of(v) if method is None else (yield method)


def ask(sess, v):
    """Both, the message first.  Steps."""
    return (yield from ask_message(sess, v)), (yield from ask_call(sess, v))


def asked(sess, v):
    """Both at once, for a builtin that has no steps."""
    steps, value = ask(sess, v), None
    try:
        while True:
            value = sess.evaluate(steps.send(value))
    except StopIteration as end:
        return end.value


def _plain(call):
    return type(call) is Lang and not any(isinstance(a, (_Literal, _Promise)) for _, a in call.args)


def written(sess, call, own):
    """call, a condition's, if the program wrote it, else ANONYMOUS.  own: it is the one a builtin was called by."""
    for konts in reversed(sess.stacks):
        for k in reversed(konts):
            if k[0] in ("closure", "closure_exit") and k[1].call is call:
                if isinstance(call, ValuesCall) and isinstance(call.fn, Sym):
                    # (do.call()'s: its arguments are the values themselves, R 4.5.3)
                    return Lang(call.fn, [(n, a.written if isinstance(a, _Literal) else a) for n, a in call.args])
                return call if isinstance(call.fn, (Sym, Lang)) and _plain(call) else ANONYMOUS
            if k[0] == "callback" and k[1].frame_call is call and k[1].frame_names and _plain(call):
                return call if getattr(call.fn, "name", None) == "withCallingHandlers" else ANONYMOUS
    name = getattr(getattr(call, "fn", None), "name", None)
    if name == "message" and own and _plain(call):
        return call
    if name not in PRIMITIVES or not (own or name in CONTROL):
        return ANONYMOUS
    if isinstance(call, ShownCall) and call.shown is not None:
        shown = call.shown
        dots = any(isinstance(a, Sym) and a.name == "..." for _, a in shown.args)
        if isinstance(shown, HiddenCall) or not isinstance(shown.fn, Sym) or shown.fn.name in CALLED_AS or \
                not _plain(shown) or not dots and any(isinstance(a, (_Literal, _Promise)) for _, a in call.args):
            return ANONYMOUS
        return shown
    return call if _plain(call) else ANONYMOUS


def _error_kind(sess, err):
    """An R error's classes and its condition's other fields (named, their values unknown)."""
    message = err.message
    if hasattr(err, "top_level") and err.kind is None:
        return Classes(("error", "condition")), ()
    if err.kind is not None:
        return err.kind, ()
    if message == NESTED_TOO_DEEPLY:
        return Classes(("expressionStackOverflowError", "stackOverflowError", "error", "condition")), ()
    if message == "subscript out of bounds":
        return ("subscriptOutOfBoundsError", "error", "condition"), ("object", "subscript", "index")
    if message.startswith("object of type '") and message.endswith("' is not subsettable"):
        return ("notSubsettableError", "error", "condition"), ("object",)
    if message.startswith("there is no package called "):
        return ("packageNotFoundError", "error", "condition"), ("package", "lib.loc")
    if message.startswith('argument "') and message.endswith('" is missing, with no default'):
        top = sess.stacks[-1][-1] if sess.stacks and sess.stacks[-1] else ("",)
        if sess.frame is not None and err.call is sess.frame.call and top[0] not in ("for_sequence", "while_condition") and not (
                top[0] == "args" and getattr(top[1].fn, "name", None) in ("log", "round", "signif")):
            return Unsure(("missingArgError", "error", "condition")), ()
        return Classes(("missingArgError", "error", "condition")), ()
    return ERROR, ()


def error_condition(sess, err):
    """err's condition, as its handlers get it."""
    if err.condition is None:
        classes, fields = _error_kind(sess, err)
        if err.refusal is not None:
            err.condition = Unread(err.refusal, err.kind or Classes(("error", "condition")))
        elif isinstance(classes, Classes) and not isinstance(classes, Unsure) or err.kind is not None and hasattr(err, "top_level"):
            err.condition = Partial(err.message, classes)
        else:
            call = err.call
            if err.no_call:
                call = NULL
            elif call is None:
                # (only a variable's own error names no call, and only at top level: R 4.5.3)
                call = NULL if err.message.startswith("object '") and sess._eval_level == 1 and not sess.scopes \
                    and sess.data_columns is None else ANONYMOUS
            elif call is not ANONYMOUS:
                call = written(sess, call, err.own)
                if getattr(getattr(call, "fn", None), "name", None) == "<-" and err.message == "subscript out of bounds":
                    call = ANONYMOUS
                name = getattr(getattr(err.call, "fn", None), "name", None)
                if call is ANONYMOUS and _plain(err.call) and err.message == 'could not find function "%s"' % name:
                    call = err.call
            err.condition = make(err.message, call, classes, [(n, UNKNOWN_FIELD) for n in fields])
            if isinstance(classes, Unsure):
                err.condition.attrs["class"] = RVector("character", SomeClasses(classes))
    return err.condition


# ---------------------------------------------------------------- signalling

def _next(node, classes):
    """The innermost handler on for one of classes, and the rest: (Handler, rest) or None."""
    while node is not None:
        h = node[0]
        if h.cls in classes:
            return node
        if isinstance(h, Barrier):
            if any(kind in classes for kind in h.kinds):
                return None
            node = node[1]
            continue
        if isinstance(classes, Classes) and h.cls not in OTHERS and (h.cls in KINDS or len(classes) == 2):
            # (two classes: a package's error, any of whose own it can have)
            raise NotSupported("a handler for class '%s' of this error" % h.cls)
        node = node[1]
    return None


def _call(sess, function, args, shown=ANONYMOUS):
    """The call of a handler, or of a restart's function, with args, (name, value and its expression in R's own call)."""
    if not isinstance(function, (RClosure, RBuiltin)):
        raise RError("attempt to apply non-function", ANONYMOUS)
    actual = []
    for name, value, expr in args:
        p = _Promise(expr, None)
        p.value = value
        actual.append((name, p))
    call = Callback.call(function, actual, shown)
    # (outside with()'s data, as any function's body)
    return _InEnvironment(call, sess.frame) if sess.scopes or sess.data_columns is not None else call


def _handler_call(sess, function, condition, expr=ANONYMOUS, shown=ANONYMOUS):
    return _call(sess, function, [(None, condition, expr)], shown)


def _muffle_startup(sess, node, classes):
    """What suppressPackageStartupMessages() does with a condition of the program's own of class packageStartupMessage,
    where it is before the next handler from node on: the innermost muffleMessage restart, message()'s, is invoked;
    without one the condition goes on (R 4.5.3)."""
    if not sess.suppress_startup or "packageStartupMessage" not in classes:
        return
    from .library import suppressed
    r = _muffling(sess)
    if r is not None and suppressed(sess, node, classes):
        if r.function is not None:
            raise NotSupported("suppressPackageStartupMessages() with a muffleMessage restart of the program's own")
        raise Exit(r.token, ())


def _muffling(sess):
    return next((r for r in _restarts(sess) if r.name == "muffleMessage"), None)


def _signal(sess, condition, classes, muffle=None, err=None, shown=ANONYMOUS):
    """Steps offering condition to the handlers established: an exiting one leaves these, a calling one is called, and
    they end when none is left.  muffle: the token of the muffleWarning restart, which suppressWarnings() uses; err: the
    condition's RError, which goes on to an exiting handler itself; shown: a calling handler's call."""
    outer, run = sess.handlers, sess.run
    _muffle_startup(sess, outer, classes)
    node = _next(outer, classes)
    try:
        while node is not None:
            h, rest = node
            if h.suppresses():
                if muffle is not None:
                    raise Exit(muffle, ())
            elif h.token is not None:
                h.caught = Caught(h, condition, err)
                if err is None:
                    raise Exit(h.token, h.caught)
                err.target = h
                break
            else:
                if not isinstance(h.function, (RClosure, RBuiltin)):
                    raise NotSupported("withCallingHandlers() with a handler that isn't a function")
                sess.handlers = rest
                yield _handler_call(sess, h.function, condition, shown=shown)
            _muffle_startup(sess, rest, classes)
            node = _next(rest, classes)
    finally:
        if sess.run is run:
            sess.handlers = outer
    if err is not None:
        raise err


def signal_error(sess, err):
    """Offer err, a new R error, to the handlers: sets its target, the exiting handler that takes it, or gives what
    runs the calling ones first and raises it again.  Else None."""
    err.signaled = True
    classes = classes_of(err.condition) if err.condition is not None else _error_kind(sess, err)[0]
    node = _next(sess.handlers, classes)
    while node is not None and node[0].suppresses():
        node = _next(node[1], classes)
    if node is None:
        return None
    h = node[0]
    if err.message == NESTED_TOO_DEEPLY and (h.token is None or h.cls != "error"):
        raise NotSupported("handling the error of calls nested too deeply other than by tryCatch(error =) or try()")
    stopped = err.condition is not None
    condition = error_condition(sess, err)
    if not stopped:
        sess.error_message = err.message if err.refusal is None else None
    if h.token is not None:
        err.target, h.caught = h, Caught(h, condition, err)
        return None
    # (the frames of R's a handler is called from: the function that failed, when it is a closure in R that has
    # returned here, and R's own for an error that isn't a condition's.  stop()'s hide what runs in the handler from
    # the "Calls:" line; the evaluator's and a primitive's are on it; another's aren't known)
    name = getattr(getattr(err.call, "fn", None), "name", None)
    depth, names, shown = err.depth, (), ANONYMOUS
    if depth is None:
        if len(classes) > len(ERROR) or classes[0] in ("subscriptOutOfBoundsError", "notSubsettableError") or isinstance(classes, Classes):
            # (an error of a class of its own: no frame but the handler's)
            depth, names = 0, []
        else:
            internal = name in PRIMITIVES if err.own else name in CONTROL or \
                err.message.startswith("could not find function ") or \
                err.message.startswith("object '") and err.message.endswith("' not found") and name != "get"
            depth, names = (1, (INNER,)) if internal else (None, (UNKNOWN,))
            shown = SIMPLE_CALL
    return Running(Callback(_signal(sess, condition, classes, err=err, shown=shown), frame_call=ANONYMOUS,
                            frame_names=names, depth=depth))


# R's own call of a handler for an error the evaluator or a primitive raised
SIMPLE_CALL = HiddenCall(INNER)


class Restart:
    """A restart established: its name, the token of the Catching expression it leaves for, its function (None
    for the muffling ones, which only leave), and its place in withRestarts()'s."""
    __slots__ = ("name", "token", "function", "index")

    def __init__(self, name, token, function=None, index=0):
        self.name = name
        self.token = token
        self.function = function
        self.index = index


def _muffled(sess, name, condition, classes, names, depth):
    """Steps offering condition to the handlers with restart name ("muffleWarning") established: whether one invoked
    it.  names, depth: R's frames between the function signalling and a handler (Callback)."""
    token, outer, run = object(), sess.restarts, sess.run
    sess.restarts = (Restart(name, token), outer)
    try:
        v = yield Catching(Running(Callback(_signal(sess, condition, classes, token), frame_call=ANONYMOUS,
                                            frame_names=names, depth=depth)), token)
    finally:
        if sess.run is run:
            sess.restarts = outer
    return v is not None


def handled(sess, classes):
    """Whether a handler established, or suppressPackageStartupMessages(), may take a condition of these classes."""
    return sess.handlers is not None and _next(sess.handlers, classes) is not None or \
        bool(sess.suppress_startup) and "packageStartupMessage" in classes


def exits(sess, classes):
    """Whether the handler that takes a condition of these classes first is a tryCatch()'s."""
    node = _next(sess.handlers, classes)
    return node is not None and not node[0].suppresses() and node[0].token is not None


def refuse_message(sess):
    if sess.handlers is not None and _next(sess.handlers, ("packageStartupMessage",) + MESSAGE) is not None:
        raise NotSupported("a handler for a message of R's own")


def warned(sess, message, call, no_call, classes=WARNING):
    """Offer a builtin's warning to the handlers as it is raised: whether one muffled it.  classes: other than a simple
    warning's, those of a condition Rill gives the message of alone."""
    if not handled(sess, classes):
        return False
    if no_call:
        call = NULL
    elif call is None:
        call = ANONYMOUS
    elif call is not ANONYMOUS:
        call = written(sess, call, call is sess.applying)
    if sess._eval_level > NESTED_HANDLERS:
        raise NotSupported("condition handlers nested this deeply")
    visible = sess.visible
    depth = len(sess.stacks)
    sess.nested[depth] = ()
    try:
        refusal = getattr(message, "refusal", None)
        condition = make(message, call, WARNING) if classes is WARNING else Partial(message, classes) if refusal is None \
            else Unread(refusal, classes)
        steps = _muffled(sess, "muffleWarning", condition, classes, (), None)
        return sess.evaluate(Running(Callback(steps, frame_call=ANONYMOUS, frame_names=())))
    except RecursionError:
        raise NotSupported("condition handlers nested this deeply")
    finally:
        del sess.nested[depth]
        sess.visible = visible


def warning_steps(sess, message, call, condition, depth):
    """warning()'s steps where a handler takes the condition: the warning reported unless one muffled it.  depth: R's
    frames between warning()'s and a handler's."""
    if not (yield from _muffled(sess, "muffleWarning", condition, classes_of(condition), (), depth)):
        sess.queue_warning(message, call)
    sess.visible = False
    return chr_([message])


def message_steps(sess, condition):
    """message()'s: whether a handler muffled the condition."""
    return _muffled(sess, "muffleMessage", condition, classes_of(condition),
                    (INNER,) * 4, 4)


# ---------------------------------------------------------------- tryCatch

ONE = (INNER,) * 3


def _given(args, name):
    """The arguments of tryCatch(), withCallingHandlers() or withRestarts(): the expression, finally's, and the others."""
    expr = final = None
    others = []
    for tag, a in args:
        a = a.expr if isinstance(a, LazyArg) else a
        empty = a is MISSING or a is EMPTY_DOT
        if tag == "expr":
            expr = None if empty else a
        elif tag == "finally" and name == "tryCatch":
            final = None if empty else a
        else:
            others.append((tag or "", MISSING if empty else a))
    return expr, final, others


def _evaluated(others, handlers=True):
    """The others' values, as (class or name, value), "" without one.  Steps."""
    out = []
    for tag, a in others:
        if a is MISSING:
            err = plain_error("argument is missing, with no default")
            err.kind = Unsure(("missingArgError", "error", "condition"))
            raise err
        out.append((tag, (yield a)))
    if handlers and out and not any(tag for tag, _ in out):
        # (one without a class beside others that have one is never called, R 4.5.3)
        raise plain_error("condition handlers must be specified with a condition class")
    return out


def _missing(call):
    raise RError('argument "expr" is missing, with no default', call)
    yield


def _body(expr, call):
    return Running(Callback(_missing(call))) if expr is None else expr


def try_catch(sess, call, args):
    name = getattr(call, "alias", None) or "tryCatch"
    callback = Callback(None, preserve_visibility=True, frame_call=call, frame_names=(name,), depth=1)
    callback.steps = _try_catch(sess, callback, call, args)
    return callback


def _try_catch(sess, callback, call, args):
    expr, final, others = _given(args, "tryCatch")
    body = _body(expr, call)
    if final is None or _left_out(sess, final):
        with mem.hold(mem.PART_BYTES * len(others), len(others)):
            handlers = (yield from _evaluated(others)) if others else ()
            callback.frame_call = ANONYMOUS
            return (yield from _handling(sess, callback, callback.frame_names, body, handlers))
    inner = Callback(None, preserve_visibility=True, frame_call=ANONYMOUS)
    inner.steps = _before_final(sess, callback, inner, body, others)
    with mem.hold(mem.PART_BYTES * len(others), len(others)):
        return (yield Finally(Running(inner), final))


def _left_out(sess, final):
    """Whether finally's expression is an argument of the function around that no call gave: then there is none, and no
    error (R 4.5.3: f <- function(x, end) tryCatch(x, finally = end); f(1) is 1; finally = (end) is an error)."""
    frame = sess.frame
    if isinstance(final, _Promise):
        if final.data is not None:
            return False
        final, frame = final.expr, final.env
    return isinstance(final, Sym) and isinstance(frame, _Frame) and sess._leads_to_missing(final.name, frame)


def _failed(err):
    raise err
    yield


def _exiting_call(sess, function, condition):
    """The call of an exiting handler, or what raises the error of one that isn't a function: under the handlers after
    it, as what it evaluates is."""
    try:
        return _handler_call(sess, function, condition)
    except RError as err:
        return Running(Callback(_failed(err)))


def _before_final(sess, callback, inner, body, others):
    """tryCatch()'s steps that finally's expression comes after, however they end, the handlers' own evaluation too."""
    handlers = ()
    if others:
        # (the handlers are evaluated in tryCatch()'s own frame, which is inner's meanwhile)
        own = callback.frame_call, callback.frame_names, callback.depth
        inner.frame_call, inner.frame_names, inner.depth = own
        callback.frame_call, callback.frame_names, callback.depth = None, None, 0
        try:
            handlers = yield from _evaluated(others)
        finally:
            callback.frame_call, callback.frame_names, callback.depth = own
        inner.frame_call = ANONYMOUS
    return (yield from _handling(sess, inner, (), body, handlers, True))


def _handling(sess, callback, first, body, handlers, final=False):
    """tryCatch()'s expression body under its handlers, callback's frames those of R's: first, then a call for each
    handler, the first one's innermost (R 4.5.3's "Calls:" lines and sys.nframe()).  While a handler's function runs,
    the ones after it are still established, which take what it raises (R 4.5.3: tryCatch(stop("a"), error =
    function(e) stop("b"), error = function(e) 2) is 2)."""
    n = len(handlers)
    callback.frame_names = first + (ONE * n or ONE[:1])
    callback.depth = len(callback.frame_names)
    if not n:
        return (yield body)
    outer, token, run = sess.handlers, object(), sess.run
    chain = [outer]
    for i in range(n - 1, -1, -1):
        chain.append((Handler(handlers[i][0], handlers[i][1], token, i), chain[-1]))
    sess.handlers = chain[n]
    # (a warning() directly in the single error handler's form names a call of R's own code, as try()'s does: no header)
    direct = PLAIN if n == 1 and not final and handlers[0][0] == "error" else None
    try:
        while True:
            v = yield Catching(body, token, direct)
            if not isinstance(v, Caught):
                return v
            h, direct = v.handler, None
            sess.handlers = chain[n - 1 - h.index]
            callback.frame_names = first + ONE * (n - 1 - h.index) + ONE[:2]
            callback.depth = len(callback.frame_names)
            body = _exiting_call(sess, h.function, v.condition)
            if h.index == n - 1:
                return (yield body)
    finally:
        if sess.run is run:
            sess.handlers = outer


# ---------------------------------------------------------------- withCallingHandlers

def with_calling_handlers(sess, call, args):
    name = getattr(call, "alias", None) or "withCallingHandlers"
    return Callback(_with_calling_handlers(sess, call, args), preserve_visibility=True, frame_call=call,
                    frame_names=(name,), depth=1)


def _with_calling_handlers(sess, call, args):
    expr, _, others = _given(args, "withCallingHandlers")
    with mem.hold(mem.PART_BYTES * len(others), len(others)):
        handlers = yield from _evaluated(others)
        return (yield from established(sess, [Handler(cls, f, None) for cls, f in handlers], _body(expr, call)))


# ---------------------------------------------------------------- restarts

RESTART_FIELDS = ("name", "exit", "handler", "description", "test", "interactive")
# R's own call of a restart's function
RESTART_CALL = HiddenCall(INNER)
# the restart that ends the program, always the outermost
ABORT = Restart("abort", object())


class RestartExit(HiddenCall):
    """What a restart's value has in place of R's own fields: the Restart it stands for."""
    __slots__ = ("restart",)

    def __init__(self, restart):
        HiddenCall.__init__(self, "<Anonymous>")
        self.restart = restart


def _restart_value(r):
    exit_ = RestartExit(r)
    if r is ABORT:
        return RList([exit_, ANONYMOUS], {"class": chr_(["restart"])})
    return RList([NULL if r.name is None else chr_([r.name]), exit_, ANONYMOUS if r.function is None else r.function, chr_([""]), ANONYMOUS, NULL],
                 {"names": chr_(RESTART_FIELDS), "class": chr_(["restart"])})


def _restart_of(v):
    """The Restart a restart's value stands for, else None."""
    if isinstance(v, RList) and v.attrs and "class" in v.attrs and list(v.attrs["class"].data) == ["restart"]:
        return next((x.restart for x in v.data if isinstance(x, RestartExit)), None)
    return None


def shown_restart(v):
    """What print() writes."""
    r = _restart_of(v)
    if r is None or r.name is None:
        raise NotSupported("printing this value")
    return "<restart: %s >\n" % r.name


def _restarts(sess):
    """The restarts established, innermost first."""
    node, out = sess.restarts, []
    while node is not None:
        out.append(node[0])
        node = node[1]
    return out + [ABORT]


def with_restarts(sess, call, args):
    name = getattr(call, "alias", None) or "withRestarts"
    callback = Callback(None, preserve_visibility=True, frame_call=call, frame_names=(name, INNER), depth=2)
    callback.steps = _with_restarts(sess, callback, call, args)
    return callback


def _with_restarts(sess, callback, call, args):
    others = _given(args, "withRestarts")[2]
    with mem.hold(mem.PART_BYTES * len(others), len(others)):
        return (yield from _with_specs(sess, callback, call, args))


def _with_specs(sess, callback, call, args):
    expr, _, others = _given(args, "withRestarts")
    specs = yield from _evaluated(others, False)
    if specs and not any(name for name, _ in specs):
        # (no restart has a name then, not an empty one: R 4.5.3)
        specs = [(None, f) for _, f in specs]
    if any(f is NULL or isinstance(f, RVector) and f.type != "character" for _, f in specs):
        raise plain_error("not a valid restart specification")
    if any(not isinstance(f, RClosure) for _, f in specs):
        raise NotSupported("withRestarts() with a restart that isn't a function of the program's")
    callback.frame_names, callback.depth = callback.frame_names[:1], 1
    body = _body(expr, call)
    if not specs:
        return (yield body)
    names = _nested(len(specs)) + (INNER,)
    inner = Callback(None, preserve_visibility=True, frame_call=ANONYMOUS, frame_names=names, depth=len(names))
    inner.steps = _restarting(sess, inner, body, specs)
    return (yield Running(inner))


def _nested(n, i=0):
    """R's frames under withRestarts() with n restarts up to the i-th's: a call for each, the first one's innermost
    (R 4.5.3's "Calls:" lines and sys.nframe())."""
    if n == 1:
        return (INNER,)
    return (INNER,) * (3 * (n - 1 - i) + 2)


def _restarting(sess, callback, body, specs):
    token, outer, run = object(), sess.restarts, sess.run
    chain, rest = outer, []
    for i in range(len(specs) - 1, -1, -1):
        rest.insert(0, chain)
        chain = (Restart(specs[i][0], token, specs[i][1], i), chain)
    sess.restarts = chain
    try:
        while True:
            v = yield Catching(body, token)
            if not isinstance(v, Invoked):
                return v
            # (the function runs with the restarts outside its own established: another of these, or withRestarts()'s)
            i = v.restart.index
            sess.restarts = rest[i]
            callback.frame_names = _nested(len(specs), i) + (INNER, INNER)
            callback.depth = len(callback.frame_names)
            body = _call(sess, v.restart.function, v.args, RESTART_CALL)
    finally:
        if sess.run is run:
            sess.restarts = outer


class Invoked:
    """A restart invoked, as the value of the Catching expression that established it: the Restart and its
    arguments, (name, value, their expression in R's own call)."""
    __slots__ = ("restart", "args")

    def __init__(self, restart, args):
        self.restart = restart
        self.args = args


def compute_restarts(sess, call, args):
    """computeRestarts(cond): the restarts established, innermost first, and last the one that ends the program."""
    if args and args[0][1] is not NULL and not is_condition(args[0][1]):
        raise NotSupported("computeRestarts() of this kind of value")
    on = _restarts(sess)
    # (a restart's value is a list of its own with six elements, two of them strings, and its names and class)
    with mem.hold(3 * mem.PART_BYTES * len(on), len(on)):
        return RList([_restart_value(r) for r in on])


def invoke_restart(sess, call, args):
    name = getattr(call, "alias", None) or "invokeRestart"
    callback = Callback(None, frame_call=call, frame_names=(name, INNER), depth=2)
    callback.steps = _invoke_restart(sess, callback, call, args, name)
    return callback


def _invoke_restart(sess, callback, call, args, name):
    """invokeRestart(r, ...): r found first, then the others evaluated, and the evaluation up to where r was
    established left."""
    from .base import coerce
    which = yield next(a.expr for tag, a in args if tag == "r")
    callback.frame_names, callback.depth = (name,), 1
    on, restart, message = _restarts(sess), _restart_of(which), None
    if restart is not None:
        if restart not in on:
            message = "restart not on stack"
    elif on[0].name is None:
        raise NotSupported("invokeRestart() past a restart without a name")
    elif which is NULL or isinstance(which, RVector) and not which.attrs and (
            not which.data or len(which.data) == 1 and coerce(which, "character")[0] is None):
        # (a missing name, or none, is no restart's, one named "NA" neither: R 4.5.3)
        raise plain_error("missing value where TRUE/FALSE needed")
    elif isinstance(which, RVector) and len(which.data) == 1 and not which.attrs:
        text_ = coerce(which, "character")[0]
        restart = next((r for r in on if r.name == text_ or r.name is None), None)
        if restart is not None and restart.name is None:
            raise NotSupported("invokeRestart() past a restart without a name")
        if restart is None:
            message = "no 'restart' '%s' found" % text_
    else:
        raise NotSupported("invokeRestart() of this kind of value")
    if message is not None:
        err = RError(message, call)
        err.frames = (name,)
        raise err
    with mem.hold(mem.PART_BYTES * len(args), len(args)):
        given, seen = [], False
        for tag, a in args:
            if tag == "r" and not seen:
                seen = True
                continue
            given.append((tag, (yield a.expr), ANONYMOUS))
        if restart.function is None:
            if given:
                raise NotSupported("invokeRestart(\"%s\") with arguments" % restart.name)
            raise Exit(restart.token, ())
        from .args import match
        try:
            match(Lang(sym(INNER), [(tag, v) for tag, v, _ in given]), restart.function.signature, None)
        except RError:
            # (R's message shows the arguments as its own code gives them)
            raise NotSupported("a restart invoked with arguments its function doesn't take")
        raise Exit(restart.token, Invoked(restart, given))


def get_err_message(sess, call, args):
    """geterrmessage(): the last error's text as it was, or would be, written; the message alone for one of stop()'s
    or a builtin's that a handler has taken."""
    if sess.error_message is None:
        raise NotSupported("the text of an error that R reports under a call of its own code")
    return chr_([sess.error_message])


# ---------------------------------------------------------------- showing conditions

def line(call, first_only=False):
    """" in <call>" for print() and as.character(), "" for a condition without a call."""
    if call is NULL:
        return ""
    from .deparse import deparse_lines
    lines = deparse_lines(call)
    return " in " + (lines[0] if first_only else "".join(lines))


def _joined(m, what, before="", after=""):
    """The elements of a condition's message m, a vector, joined between before and after."""
    from .strings import CHAR_BYTES, _as_chars
    # (its elements as strings, where they aren't, then the text)
    made = 0 if m.type == "character" else mem.ELEMENT_BYTES["character"] * len(m.data) + mem.text_extra(m)
    with mem.hold(made + 3 * mem.ELEMENT_BYTES["list"] * len(m.data)):
        parts = [before] + ["NA" if s is None else s for s in _as_chars(m, what)] + [after]
        with mem.hold(CHAR_BYTES * sum(map(len, parts))):
            return "".join(parts)


def shown(sess, v):
    """What print() writes."""
    if isinstance(v, Partial):
        raise NotSupported("printing this condition")
    if type(v.attrs["class"].data) is SomeClasses:
        # (its first class is what is written)
        v.attrs["class"].data._refuse()
    # (whether print() asks a method of the user's has no source: refused wherever one is bound)
    from .s3 import find_method
    for name in ("conditionMessage", "conditionCall"):
        if any(find_method(sess, name + "." + c, sess.frame) is not None for c in classes_of(v)):
            raise NotSupported("printing a condition with a %s() method of the user's own" % name)
    m, call = asked(sess, v)
    if not isinstance(m, RVector) or None in m.data:
        raise NotSupported("printing a condition whose message isn't a string")
    return _joined(m, "print()", "<%s%s: " % (classes_of(v)[0], line(call)), ">\n")


def as_text(v):
    """as.character(v)."""
    if isinstance(v, Partial):
        raise NotSupported("the text of this condition")
    from . import _RUNNING
    m, call = asked(_RUNNING[0][-1], v)
    kind = "Error" if "error" in classes_of(v) else classes_of(v)[0]
    text(m)
    return _joined(m, "as.character()", "%s%s: " % (kind, line(call, True)), "\n")


def _forced(steps, name):
    """A builtin of one argument, forced in its own frame, whose value steps gives."""
    def run(sess, call, args):
        callback = Callback(None, frame_call=call, frame_names=(getattr(call, "alias", None) or name,), depth=1)
        callback.steps = steps(sess, call, args[0][1].expr)
        return callback
    return run


def _users_method(sess, name, call, v):
    """The user's own conditionMessage() or conditionCall() method for v (s3.py), to enter; or None."""
    if type(call) is _DefaultCall:
        return None
    if is_condition(v):
        return own_method(sess, name, v, call)
    if not user_marked(v):
        return None
    from .s3 import lazy_method
    method = lazy_method(sess, name, call, 0, v)
    if method is not None:
        # (the generic is on the "Calls:" line already, _forced's)
        method.via = ()
    return method


def _condition_message(sess, call, arg):
    v = yield arg
    method = _users_method(sess, "conditionMessage", call, v)
    if method is not None:
        return (yield method)
    if not is_condition(v):
        raise NotSupported("conditionMessage on this kind of value")
    if isinstance(v, Partial):
        return chr_([v.message])
    return field(v, "message")


def _condition_call(sess, call, arg):
    v = yield arg
    method = _users_method(sess, "conditionCall", call, v)
    if method is not None:
        return (yield method)
    if not is_condition(v) or isinstance(v, Partial):
        raise NotSupported("conditionCall() of this kind of value")
    return field(v, "call")


# ---------------------------------------------------------------- making conditions

def print_try_error(sess, v, digits):
    """print() of try()'s value; its condition's text first, which may be refused."""
    from .base import print_value
    condition = shown(sess, v.attrs["condition"])
    print_value(sess, RVector(v.type, v.data), digits)
    sess.write_out('attr(,"class")\n[1] "try-error"\nattr(,"condition")\n')
    sess.write_out(condition)


def as_vector(v, what):
    """An argument of stop(), warning() or message() as a vector as.character() gives its text of: a list's elements
    of length one, a symbol's name."""
    if v is NULL:
        return RVector("character", [])
    if isinstance(v, Sym):
        return chr_([v.name])
    if isinstance(v, RList) and not is_condition(v) and not set(v.attrs or ()) - {"names"}:
        from .base import coerce
        if any(not isinstance(e, RVector) or len(e.data) != 1 or e.attrs or e.type == "raw" for e in v.data):
            raise NotSupported("%s of this list" % what)
        return chr_([coerce(e, "character")[0] for e in v.data])
    if not isinstance(v, RVector) and not (isinstance(v, RList) and is_condition(v)):
        raise NotSupported("%s of this kind of value" % what)
    return v


def _constructor(name, classes, coerced=True):
    """simpleError() and the rest: message (as.character() of it, where coerced) and call; for errorCondition() and
    warningCondition(), other fields and more classes, before the others."""
    def construct(sess, call, args):
        return Callback(steps(sess, call, args), frame_call=ANONYMOUS, depth=2,
                        frame_names=(getattr(call, "alias", None) or name, INNER))

    def steps(sess, call, args):
        # (R 4.5.3 forces message first, then call, then the others, class last)
        order = {"message": 0, "call": 1, "class": 3}
        message, given, own, fields = None, NULL, (), []
        for tag, a in sorted(args, key=lambda x: order.get(x[0], 2)):
            v = yield a.expr
            if tag == "message":
                message = v
            elif tag == "call":
                given = v
            elif tag == "class" and name in FIELDS:
                if v is not NULL and not (isinstance(v, RVector) and v.type == "character" and None not in v.data):
                    raise NotSupported("%s(class =) of this kind of value" % name)
                own = () if v is NULL else v.data
            else:
                fields.append((tag or "", v))
        if message is None:
            err = RError('argument "message" is missing, with no default', call)
            err.frames = (getattr(call, "alias", None) or name, INNER)
            raise err
        if coerced:
            from .strings import _as_chars
            message = as_vector(message, "%s()" % name)
            # (strings already are copied by their places only)
            n, kind = len(message.data), "list" if message.type == "character" else "character"
            with mem.hold(mem.ELEMENT_BYTES[kind] * n + (mem.text_extra(message) if isinstance(message, RVector) else 0), n):
                message = chr_(list(_as_chars(message, "%s()" % name)))
        return make(message, given, tuple(own) + classes, fields)
    return construct


FIELDS = ("errorCondition", "warningCondition")


def as_error(condition, message, named):
    """The error stop(condition) is, message and named being its message and call, as ask() gives them."""
    if not (named is NULL or isinstance(named, (Lang, HiddenCall))):
        raise NotSupported("an error whose condition's call isn't a call")
    err = RError(text(message), None if named is NULL else named)
    err.no_call, err.condition = named is NULL, condition
    return err


def stop_condition(sess, call, args, condition):
    """stop(condition)'s error."""
    if len(args) > 1:
        sess.warn("additional arguments ignored in stop()", call if _plain(call) else ANONYMOUS)
    if sess.suppress_startup and "packageStartupMessage" in classes_of(condition) and _muffling(sess) is not None:
        raise NotSupported("stop() of a packageStartupMessage in a handler of a message")
    err = as_error(condition, *asked(sess, condition))
    err.depth = 1
    err.frames = own_frame(call)
    return err


def message_text(m):
    """What message(cond) writes: the elements of its message m, joined."""
    if not isinstance(m, RVector):
        raise NotSupported("message() of this condition")
    return _joined(m, "message()")


def _past_verbs(sess, v, classes):
    """signalCondition()'s steps for an error or a warning in a dplyr verb's argument (dplyr 1.2.1).  An error no handler
    in the argument takes is the verb's; a warning is one of the verb's warnings, and then goes to the handlers around
    it."""
    handlers, warnings, run, holding = sess.handlers, sess.warnings, sess.run, list(HOLDING)
    message, call = asked(sess, v)
    try:
        while True:
            while HOLDING and HOLDING[-1][1] is None and "error" not in classes:
                # (a selection has none: its warnings are those of the code around)
                HOLDING.pop()
            if handled(sess, classes):
                yield Running(Callback(_signal(sess, v, classes), frame_call=ANONYMOUS, frame_names=[], depth=0))
            if not HOLDING:
                break
            if "error" in classes:
                err = as_error(v, message, call)
                err.signaled = True
                raise err
            node = sess.restarts
            while node is not None:
                if node[0].name == "muffleWarning":
                    raise NotSupported("signalCondition() of a warning with a muffleWarning restart in a dplyr verb's argument")
                node = node[1]
            as_error(v, message, call)
            words = text(message)
            if len(HOLDING) < len(holding):
                # (a verb around another names an argument that isn't always its own, dplyr 1.2.1)
                from .dplyr.mask import VerbWarning
                words = VerbWarning(words)
            sess.warnings.append((None if call is NULL else call, words))
            sess.handlers, sess.warnings = HOLDING.pop()[:2]
    finally:
        if sess.run is run:
            HOLDING[:] = holding
            sess.handlers, sess.warnings = handlers, warnings
    sess.visible = True
    return NULL


def _signal_condition(sess, call, arg):
    v, made = (yield arg), None
    if not is_condition(v):
        if not isinstance(v, RVector) or v.attrs:
            raise NotSupported("signalCondition() of this kind of value")
        from .strings import _as_chars
        v = made = make(chr_(list(_as_chars(v, "signalCondition()"))), NULL, ("simpleCondition", "condition"))
    if isinstance(v, Partial):
        raise NotSupported("signalCondition() of this condition")
    if made is None:
        yield from ask(sess, v)
    if HOLDING and ("error" in classes_of(v) or "warning" in classes_of(v)):
        return (yield from _past_verbs(sess, v, classes_of(v)))
    if handled(sess, classes_of(v)):
        # (no frame of its own, and none hidden)
        yield Running(Callback(_signal(sess, v, classes_of(v)), frame_call=ANONYMOUS, frame_names=[], depth=0))
    sess.visible = True
    return NULL


ENTRIES = {
    "tryCatch": try_catch, "conditionMessage": _forced(_condition_message, "conditionMessage"),
    "conditionCall": _forced(_condition_call, "conditionCall"), 
    "simpleCondition": _constructor("simpleCondition", ("simpleCondition", "condition")),
    "simpleError": _constructor("simpleError", ERROR), "simpleWarning": _constructor("simpleWarning", WARNING),
    "simpleMessage": _constructor("simpleMessage", MESSAGE, coerced=False),
    "errorCondition": _constructor("errorCondition", ("error", "condition")),
    "warningCondition": _constructor("warningCondition", ("warning", "condition")),
    "signalCondition": _forced(_signal_condition, "signalCondition"), "withCallingHandlers": with_calling_handlers,
    "withRestarts": with_restarts, "computeRestarts": compute_restarts, "invokeRestart": invoke_restart,
    "geterrmessage": get_err_message}
