"""The calls of the user's own methods (s3.py) and replacement functions (replace.py) as the evaluator enters them,
loaded at the first one, or at the first builtin call whose arguments could be a method's."""

from .eval import EMPTY_DOT, PLAIN, UNFORCED, NotSupported, ValuesCall, _DefaultCall, _Entry, _Literal, _Promise
from .values import MISSING, NULL, Lang, RClosure, RList, RVector, ShownCall, SpecialFrame, Sym, sym, written_args


class _Method(_Entry):
    """A method to enter as UseMethod() or NextMethod() does (s3.py): the function, the call that names it, the
    generic's arguments (promises), and what NextMethod() needs from it: the generic, the classes from this method's
    on ([] for a default) and the frame methods are looked for from.  via: the frames of a builtin generic it was
    called from, on an error's "Calls:" line; visible: its value prints even when it is invisible, as a primitive's
    does.  generic None: no method, but a user's own replacement function (replace.py).  inside: whether a function of
    R's called the generic, which has no default of the program's then (s3.shown_method).  made: whether one of
    R's functions made the call of a builtin generic (sapply(x, length)): its frame is the method's parent.frame();
    None for UseMethod()'s and NextMethod()'s, whose is the generic's caller."""
    __slots__ = ("target", "call", "actuals", "generic", "classes", "frame", "via", "visible", "inside", "made")

    def __init__(self, target, call, actuals, generic, classes, frame, via=(), visible=False):
        self.target, self.call, self.actuals, self.generic = target, call, actuals, generic
        self.classes, self.frame, self.via, self.visible, self.inside = classes, frame, via, visible, False
        self.made = False

    def written(self, actuals):
        """actuals, those the generic wasn't given through `...` as their expressions, as an "unused argument" error
        shows them (R 4.5.3: g(x, sqrt(4)) is "unused argument (sqrt(4))", and "(2)" through `...`)."""
        args = self.call.args
        dots = [i for i, (_, a) in enumerate(args) if isinstance(a, Sym) and a.name == "..."]
        first, last = (dots[0], len(actuals) - len(args) + 1 + dots[-1]) if dots else (len(actuals), 0)
        return [(t, a.expr if isinstance(a, _Promise) and (i < first or i >= last) else a)
                for i, (t, a) in enumerate(actuals)]

    def enter(self, sess, konts):
        """(mode, expr, val) for the evaluator's loop."""
        if self.visible:
            konts.append(("paren", None))
            sess.depth += 1
        if isinstance(self.target, RClosure):
            return sess._enter_closure(self.target, self.call, konts, method=self)
        # (the generic's own builtin, its default; or another the user bound to the method's name, c.foo <- rev, which
        # is called as itself)
        name = self.target.name
        own = name == self.generic
        # (`[`'s own error after a NextMethod() comes without its call)
        shown = PLAIN if own and name in ("[", "[[") else values_call(name, call_args(self.call))
        return sess._enter_builtin(name, (_DefaultCall if own else ShownCall)(sym(name), self.actuals, shown), konts)


class _Unmatched:
    """In a builtin's place when its arguments aren't its own to match (err) but may be a user's method's, once all of
    them are evaluated, as a primitive's are: no method, and err is raised."""
    __slots__ = ("err",)

    def __init__(self, err):
        self.err = err

    def __call__(self, sess, call, args):
        raise self.err


class _MethodCall(ShownCall):
    """A method's call with values (_Literal) among its arguments: R shows each as its deparse, without its attributes
    but its names (print.foo(1), Summary.foo(1:2, 3, na.rm = FALSE)); written only when an error needs it, and
    match.call() refuses it."""
    __slots__ = ()

    def __init__(self, fn, args):
        Lang.__init__(self, fn, args)

    @property
    def shown(self):
        from .sumfactor import _CALL_CODES, _call_value
        out = []
        for t, a in self.args:
            v = a.value if isinstance(a, _Literal) else None
            if isinstance(v, (RVector, RList)):
                names = {"names": v.attrs["names"]} if v.attrs and "names" in v.attrs else None
                try:
                    a = _call_value(RList(v.data, names) if isinstance(v, RList) else RVector(v.type, v.data, names),
                                    [_CALL_CODES], top=True)
                except NotSupported:
                    pass
            out.append((t, a))
        return Lang(self.fn, out)


# (an argument R names by its own code's expression, Map's dots[[1L]][[1L]], which Rill doesn't make: an error that
# would show it is refused, fmt.warning_call)
_UNSHOWN = _Literal(UNFORCED)


def call_args(call):
    """call's arguments for the call of a method it goes to: as written, or do.call()'s values."""
    if isinstance(call, (_MethodCall, ValuesCall)) or getattr(call, "values", False):
        return call.args
    args = written_args(call)
    return [(None, _UNSHOWN)] if any(isinstance(a, _Literal) for _, a in args) else args


def values_call(name, args):
    """The call of function name with args, some of them values (_Literal)."""
    args = [(t, a.value) if isinstance(a, _Literal) and _plain_scalar(a.value) else (t, a) for t, a in args]
    return (_MethodCall if any(isinstance(a, _Literal) for _, a in args) else Lang)(sym(name), args)


def _plain_scalar(v):
    return v is NULL or isinstance(v, RVector) and not v.attrs and len(v.data) == 1


def has_methods(sess, name):
    """Whether the user has bound a name that could be a method of builtin name (print.foo), at top level or in
    the function being run."""
    dot, frame = name + ".", sess.frame
    while frame is not None and not isinstance(frame, SpecialFrame):
        if any(k.startswith(dot) for k in frame.bindings):
            break
        frame = frame.parent
    else:
        if not any(k.startswith(dot) for k in sess._bindings(None)):
            return False
    from .s3 import DISPATCHES
    return name in DISPATCHES


def unmatched(sess, name, e, err, konts):
    """Call e's arguments aren't builtin name's to match (err), but may be a user's method's: print(f, n = 5), when the
    generic itself takes them and the class of the one it dispatches on has a method.  The expression to evaluate
    next, its continuation on konts; or None."""
    if type(e) is _DefaultCall or not has_methods(sess, name):
        return None
    from .s3 import LAZY, unmatched_at
    args = e.args
    at = unmatched_at(name, e, err)
    if at is None or args[at][1] is MISSING:
        return None
    if name in LAZY:
        konts.append(("method_or", name, e, err, at))
        return args[at][1]
    if any(a is EMPTY_DOT for _, a in args):
        # (evaluated, an empty argument passed on would be an error of its own)
        return None
    konts.append(("args", e, _Unmatched(err), [], 1, None, list(range(len(args)))))
    return args[0][1]


def reordered(sess, name, e, order):
    """order with the argument a method is chosen by evaluated first: mean(trim = stop("e"), x = f), R 4.5.3."""
    if type(e) is _DefaultCall or name not in ("print", "summary") and not has_methods(sess, name):
        return order
    from .s3 import LAZY, position
    at = position(name, e) if name in LAZY else order[0]
    return [at] + [j for j in order if j != at] if at in order else order
