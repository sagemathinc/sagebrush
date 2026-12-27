"""Where Rill's parts (parts/<part>/) meet Rill: the helpers their authors asked for by name, and how their functions
run.  A part imports from here what its author had from the stand-in, and nothing else of Rill but values.py's shapes.
Nothing here computes a statistic.

- The registration a part's joined.py makes: Function, with Closure or Primitive.
- enter(), run() and run_matched(): a part's function called by the evaluator (eval.py, parts/__init__.py).
- The helpers.  Those that have no session among their arguments take the running call's.
- What Rill has no equal of refuses, by name (LATER): a helper another part writes comes from that part, as soon as
  its joined.py gives it (helper(name)); until then, and for what no part writes, the call is NotSupported.
"""

import itertools
import math

from . import mem
from .args import DOTS, Closure, Primitive, check_required, match
from .eval import (EMPTY_DOT, NESTED_TOO_DEEPLY, UNFORCED, Callback, EnvFrame, Jump, LazyArg, Life, NotSupported, RError,
                   Sentence, Target, _alias_frames, _AliasCall, _aliased, _any_class, _as_method, _dollar_name, _dot_index,
                   _Element, _ErrorCondition, _Literal, _LoopJump, _named, _Promise, _ReturnJump, force_arg)
from .mem import Held, reserve
from .statjoin import QUANTILE_BYTES, as_double, has_class
from .parts import FUNCTIONS, OPS, PARTS
from .unused import spelled, unused_args
from .values import (BASE_ENV, EMPTY_ENV, GLOBAL_ENV, MISSING, NULL, Formals, Lang, PartNA, RBuiltin, RClosure, REnv,
                     RList, RVector, ShownCall, SpecialFrame, Sym, sym)

INF = math.inf
EMPTY = MISSING
# (the longest vector: what Rill's own functions take, base.INT_MAX)
length_limit = 2 ** 31 - 1
# (a Frame's own size, for the reservation of sess.running)
FRAME_BYTES = 200


# ---------------------------------------------------------------- registration

class Function:
    """A function of a part, in its joined.py's JOINED.

    signature: a Closure or Primitive, matched before anything is evaluated; None: the arguments aren't matched.
    evaluated: False: each argument comes as a Promise.  expressions: each comes as the expression that was written.
    empty: an empty argument, as in x[1, ], is passed on as EMPTY; without it a Closure takes it as not given.
    env: the function gets a fourth argument, the environment of its call.
    order: order(call, plan), asked after the matching and before anything is evaluated (it may raise), gives the places
    in call.args in the order R evaluates them, or None for the call's own; plan has the formal each argument matched,
    None for `...`.  in_order() makes one; True: the order of the formals.  An argument whose place isn't in it isn't
    evaluated and comes as a Promise."""
    __slots__ = ("signature", "evaluated", "expressions", "empty", "env", "order")

    def __init__(self, signature, evaluated=True, expressions=False, empty=False, env=False, order=None):
        self.signature, self.empty, self.env = signature, empty, env
        self.evaluated, self.expressions = evaluated and not expressions, expressions
        self.order = in_order(" ".join(signature.formals)) if order is True else order


class Order(list):
    """The places of a call's arguments in the order they are evaluated.  names: the formal each argument matched, `...`
    for one that went there; call: the call; values: formal -> value of those evaluated so far (`...`: the last)."""

    def __init__(self, places, names, call, after=None):
        list.__init__(self, places)
        self.names, self.call, self.after, self.values, self.asked = names, call, after, {}, None

    def seen(self, i, value):
        """The evaluator has the value of the i-th argument of this order, from 1."""
        if self.after is not None:
            name = self.names[self[i - 1]]
            self.values[name] = value
            self.asked(self.after, self, name, value, i)

    def where(self, name):
        """The place of the argument `name`, -1 without one."""
        return self.names.index(name) if name in self.names else -1

    def then(self, i, names):
        """From order[i] on, evaluate these (a text, as in_order's) and no others."""
        self[i:] = [j for j in _places(self.names, names) if j not in self[:i]]


def _places(formals, names):
    rank = {name: i for i, name in enumerate(names.split())}
    return sorted((j for j, name in enumerate(formals) if name in rank), key=lambda j: rank[formals[j]])


def in_order(names, after=None, check=None):
    """An `order` for Function: by formal name, a text with blanks (`...` stands for all of its arguments, which keep the
    call's order).  An argument that isn't named is never evaluated for the function, which gets its Promise.
    after(order, name, value, i): told each value as it comes; it may change what follows, order[i:].
    check(call, plan): run before anything is evaluated; it may raise."""
    def order(call, plan):
        if check is not None:
            check(call, plan)
        formals = [name or DOTS for name in plan]
        return Order(_places(formals, names), formals, call, after)
    return order


# ---------------------------------------------------------------- a call of a part's function

def _fetched(name, load):
    """load()'s value; where the browser couldn't fetch the part's group (web/lib-lazy.ts), an R error with its
    sentence, naming the function."""
    try:
        return load()
    except ImportError as e:
        err = RError(str(e).replace("This function", name + "()", 1))
        err.contextualized = True
        raise err


def _module(part, name):
    """A part's joined.py, asked for because of `name`."""
    return _fetched(name, PARTS[part])


def spec(joined):
    """joined.py's Function for a part's function or method."""
    return _module(joined.part, joined.name).JOINED[joined.name]


def found(joined):
    """The function itself, its module imported at the first call."""
    if joined.function is None:
        module = _module(joined.part, joined.name)
        joined.function = _fetched(joined.name, lambda: module.load(joined.name))
    return joined.function


def entry(joined):
    """What base's tables hold for a name of a part (parts.Table): a function's signature, or the value."""
    return spec(joined).signature if FUNCTIONS.get(joined.name) is joined else found(joined)


def _with(e, args):
    """The call e with these arguments, still named as its caller wrote it."""
    return _AliasCall(e.fn.name, args, e.alias, e.shown, e.formal) if isinstance(e, _AliasCall) else Lang(e.fn, args)


def is_empty(v):
    """Whether an argument was written empty: in the call, in the `...` it came through, or for a generic's `...`,
    which hands it to a method (_Lacking)."""
    while isinstance(v, (LazyArg, _Promise)):
        v = v.expr
    return v is MISSING or v is EMPTY_DOT or isinstance(v, _Lacking)


def match_empty(call, sig, name, options=None):
    """args.match(), where an empty argument with a name takes no place: its formal goes to the next value without a
    name, sample(5, size = , 3) (R 4.5.3).  That formal is then in the plan twice.  An empty one without a name keeps
    its place."""
    args = call.args
    if not isinstance(sig, Closure) or not any(tag is not None and is_empty(v) for tag, v in args):
        return match(call, sig, name, options)
    formals = sig.formals
    dots = DOTS in formals
    # (the names first, with their errors; an empty argument's name counts there)
    plan = match(call, sig if dots else Closure(*formals, DOTS), name, options)
    held = {f for f, (tag, v) in zip(plan, args) if tag is not None and not is_empty(v)}
    free = iter([f for f in formals[:formals.index(DOTS) if dots else None] if f not in held])
    plan = [next(free, None) if tag is None else f for f, (tag, _) in zip(plan, args)]
    if None in plan and not dots:
        raise RError("unused " + unused_args([a for a, f in zip(args, plan) if f is None], options), call)
    return plan


class _Lacking(Callback):
    """An empty argument that `...` took: R's error, in this call, whenever its value is asked for.  waits: whether the
    evaluator, which has the arguments' values before it looks for a method, is to hand it on as it is."""
    __slots__ = ("waits",)

    def __init__(self, call):
        self.frame_call, self.frame_names, self.waits = call, None, None
        self.preserve_visibility, self.jumps = True, False

    def send(self, value):
        self.waits = None
        raise StopIteration(self)

    @property
    def steps(self):
        if self.waits is not None and self.waits():
            return self
        call = self.frame_call
        err = RError("argument is missing, with no default", getattr(call, "written", call))
        err.frames = _aliased(call, (getattr(call.fn, "name", "<Anonymous>"),)) if self.frame_names is None else ()
        raise err


def _emptied(args, plan, how, call):
    """A call's arguments, each empty one as MISSING if it is a formal's or the function is given empty ones."""
    return [((tag, MISSING if how.empty or f is not None else _Lacking(call)) if is_empty(v) else (tag, v))
            for f, (tag, v) in zip(plan, args)]


def _given_alone(args, how, keep):
    """Matched arguments without the empty ones; keep: with those, but one for a formal, and none if it has a value."""
    return [args[j] for j in _given_places(args, how, keep)]


def _given_places(args, how, keep):
    """The places of _given_alone()'s arguments; args: also as (formal, argument)."""
    args = [(name, v[1] if type(v) is tuple else v) for name, v in args]
    held = {name for name, v in args if v is not MISSING}
    formals, out = getattr(how.signature, "formals", ()), []
    for j, (name, v) in enumerate(args):
        if v is not MISSING or keep and not (name in held and name in formals):
            out.append(j)
            held.add(name)
    return out


def enter(sess, name, written, e, f, konts):
    """Start a call of a part's function (parts/): its own registration, joined.py, says what eval.py's sets of
    names say for base's."""
    how = spec(f)
    sig = how.signature
    if name in ("$", "@") and how.evaluated and len(e.args) == 2:
        e = _with(e, [e.args[0], (None, _field(e.args[1][1]))])
    for _, v in e.args:
        if v is MISSING or v is EMPTY_DOT:
            some = True
            break
    else:
        some = False
    try:
        plan = [None] * len(e.args) if sig is None else (match_empty if some else match)(e, sig, name, sess.options)
        held = plan
        if some:
            # (an empty argument is a missing one, R Language Definition, 4.3.3: run() leaves it out, and a method, which
            # matches the arguments anew, has it.  One for `...` is an error if it is evaluated)
            if isinstance(sig, Closure):
                e, held = _with(e, _emptied(e.args, plan, how, e)), [f for f, (_, v) in zip(plan, e.args) if not is_empty(v)]
            elif how.empty:
                e = _with(e, [(tag, MISSING if is_empty(v) else v) for tag, v in e.args])
            elif any(v is MISSING for _, v in e.args):
                raise NotSupported("an empty argument")
        order = how.order and _order(sess, f, how, e, plan, None, _given_places(zip(plan, e.args), how, how.empty) if some else None)
        if sig is not None:
            check_required(e, sig, held)
    except RError as err:
        _as_method(e, err)
        if err.message.endswith(" is missing, with no default") and not err.frames:
            err.frames = (name,)            # (R finds it inside the function: "Calls: h -> two")
        _alias_frames(e, err)
        raise
    if not e.args:
        return sess._apply_now(f, e, [], konts)
    if not how.evaluated:
        return sess._apply_now(f, written, _named([(tag, _TaggedArg(v, tag)) for tag, v in e.args], plan), konts)
    if order is None:
        order = list(range(len(e.args))) if how.order is None else _Turn(range(len(e.args)), None, len(e.args))
    if not order:
        return sess._apply_now(f, e, _named([(tag, LazyArg(v)) for tag, v in e.args], plan), konts)
    done = []
    if some and name in sess.s3_generics and isinstance(sig, Closure):
        # (a method may have a formal for it, if there is one: once the first formal has its value, that has a class)
        first = next((k for k, j in enumerate(order) if plan[j] == sig.formals[0] and e.args[j][1] is not MISSING), 0)
        for _, v in e.args:
            if isinstance(v, _Lacking):
                v.waits = lambda: len(done) <= first or _any_class(done)
    # (the frame is one more thing that is open: a recursion through an argument, once it is deep, goes on without it)
    if how.order is not None and isinstance(sig, Closure) and sess.depth * 10 < sess.options["expressions"]:
        konts.append(order.frame(written))
        for _, v in e.args:
            if isinstance(v, _Lacking):
                v.frame_call, v.frame_names = written, ()       # (that frame has the name)
    konts.append(("args", e, f, done, 1, plan, order))
    return "eval", sess._arg(e, order[0]), None


def _order(sess, joined, how, call, plan, generic=None, given=None, args=None):
    """What Function's `order` says of this call.  It, and what it calls later (Order.after), runs as a part's function
    does: with the helpers, and its errors under the function's name.  given: with an empty argument in the call, the
    places of those the function is given; the order is asked for a call with these alone.  args: a method's arguments,
    of which the call may have written some as `...`: the order sees each as if it had been written out."""
    whole, count = call, len(plan)
    if args is None:
        args = call.args
    wrote = sess._expand_dots(_as_shown(call), True, generic or joined.name)
    if len(wrote) == count:
        # (the call has what was written where a generic has only the values left)
        args = [(tag, v if w is sym(DOTS) or is_empty(w) else w) for (tag, w), (_, v) in zip(wrote, args)]
    call = _with(call, [(tag, _written_out(v)) for tag, v in args])
    if given is not None:
        plan, call = [plan[j] for j in given], _with(call, [call.args[j] for j in given])

    def asked(function, *args):
        now = _began(view(sess), whole, joined, generic)
        _RUNNING.append(now)
        try:
            return function(*args)
        except RError as err:
            if err.call is call:
                err.call = whole
                if generic is not None:
                    err.call, err.frames = _named_by_r(joined, generic, whole)
            raise
        finally:
            now.life.ended = True
            _RUNNING.pop()

    order = asked(how.order, call, plan)
    if isinstance(order, Order):
        order.asked = asked
    return None if order is None else _Turn(order, given, count)


def _written_out(v):
    """An argument that came through `...` as its call would have it: its expression, its value where that isn't known."""
    while isinstance(v, (LazyArg, _Promise)):
        v = v.expr
    if isinstance(v, _Element):
        from .apply import FUN_CALL
        return FUN_CALL.args[0][1]
    return MISSING if is_empty(v) else v.value if isinstance(v, _Literal) else v


class _Turn(list):
    """What the evaluator and _in_turn() follow: a Function's order, as places among all the call's arguments (given: those
    it was asked for; the empty ones come after them).  frame(): the function's frame, for as long as they are evaluated."""

    def __init__(self, order, given, count):
        self.order, self.given, self.count, self.under = order, given, count, None
        self.spread()

    def spread(self):
        self[:] = self.order if self.given is None else \
            [self.given[j] for j in self.order] + [j for j in range(self.count) if j not in self.given]

    def seen(self, i, value):
        if isinstance(self.order, Order) and i <= len(self.order):
            self.order.seen(i, value)
            self.spread()
        if i == len(self) and self.under is not None:
            self.under.frame_call = None

    def frame(self, call):
        """An error or a warning in an argument is under this call, and its function on the line "Calls:" (R 4.5.3)."""
        self.under = Callback(self, True, getattr(call, "written", call),
                              _aliased(call, (getattr(call.fn, "name", "<Anonymous>"),)))
        return "callback", self.under

    def send(self, value):
        raise StopIteration(value)

    def close(self):
        pass


# (the calls that run now, innermost last: each a View of its session, and the call; run() makes them _Running)
_RUNNING = []


class _TaggedArg(LazyArg):
    """An unevaluated argument with the name it has in the call, which may be part of its formal's, or None."""
    __slots__ = ("tag",)

    def __init__(self, expr, tag):
        self.expr, self.tag = expr, tag


class _Running(tuple):
    """A call in _RUNNING, with what R shows of it: joined and generic as run() has them; level, how many evaluations
    ran when it began or went on; shown and names, once asked for, the call and its names on the line "Calls:";
    given, its arguments in the call's order, as pairs (formal, value) and as run() got them, and their names there if
    run() was told, or None while one of Rill's own functions works for it; life: whether the call is over, and with it
    the targets it made (jump_target); lost: a jump to somewhere further out that was raised in it."""
    lost = None

    def over(self):
        """Its end: a target it made may be kept, but not its arguments."""
        self.life.ended, self.given = True, None

    def passed(self, jump):
        if not (isinstance(jump.target, Target) and jump.target.maker is self.life):
            self.lost = jump

    def may_end(self):
        """A part may catch a jump for its last work, but has to let it go on: it can't end with a value instead."""
        if self.lost is not None:
            what = ("return()" if isinstance(self.lost, _ReturnJump) else self.lost.call.fn.name
                    if isinstance(self.lost, _LoopJump) else "a jump")
            name = getattr(getattr(self[1], "fn", None), "name", None)
            raise NotSupported(Sentence("Sagebrush's R made a mistake: %s was lost in the call of %s" %
                                        (what, name + "()" if name else "a function")))

    def named(self):
        if self.shown is UNFORCED:
            call = self[1]
            self.shown = self.names = None
            if self.generic is not None:
                self.shown, self.names = _named_by_r(self.joined, self.generic, call)
            elif isinstance(spec(self.joined).signature, Closure):
                # (under a name a Run gave, the call itself, which has it)
                self.shown = call if getattr(call, "formal", None) is not None else getattr(call, "written", call)
                self.names = _aliased(call, (getattr(call.fn, "name", "<Anonymous>"),))
        return self.shown, self.names


def _began(seen, call, joined, generic):
    out = _Running((seen, call))
    out.life = Life()
    out.joined, out.generic, out.shown, out.level, out.given = joined, generic, UNFORCED, len(seen.rill.stacks), None
    return out


def _under(expr, call):
    """expr as something to evaluate under the part's functions that run here, outside the evaluator's loop, as R has it
    under their frames; call: the call a method called by hand was given, whose own names have its generic's."""
    sess, shown, names = None, None, []
    for k in range(len(_RUNNING) - 1, -1, -1):
        now = _RUNNING[k]
        if not isinstance(now, _Running) or now.level != len(now[0].rill.stacks) or sess not in (None, now[0]):
            break
        sess = now[0]
        if now[1] is not call:
            mine, frames = now.named()
            shown, names = mine if shown is None else shown, list(frames or ()) + names
        call = now[1] if now.generic is not None else None
    return expr if shown is None else Callback(_only(expr), True, shown, names)


def _only(expr):
    return (yield expr)


def _here():
    if not _RUNNING:
        raise NotSupported("this helper outside a call")
    return _RUNNING[-1]


class View:
    """The session as the parts know it: Rill's own (eval.Session), whose attributes it shows, with the names
    their authors were given beside them."""

    __slots__ = ("rill", "own")

    def __init__(self, sess):
        object.__setattr__(self, "rill", sess)
        object.__setattr__(self, "own", {"figure": None, "handlers": [], "marks": [], "leave_frame": None,
                                         "stopped": False})

    def __getattr__(self, name):
        return self.own[name] if name in self.own else getattr(self.rill, name)

    def __setattr__(self, name, value):
        """What a part may set of Rill's session, by name; any other name is the parts' own."""
        if name == "visible":
            self.rill.visible = value
        elif name == "write_out":
            self.rill.write_out = value
        elif name == "write_err":
            self.rill.write_err = value
        elif name == "path":
            self.path[:] = value
        elif name == "leave_frame":
            self.own[name] = value
            self.rill.leave_frame = None if value is None else self._leaving
        elif name not in self.own and hasattr(self.rill, name):
            raise NotSupported("setting the session's %s" % name)
        else:
            self.own[name] = value

    @property
    def width(self):
        return self.rill.options["width"]

    def option(self, name):
        """options()'s value of this name as Rill keeps it (a number, a text, a logical value), or None."""
        return self.rill.options.get(name)

    def out(self, text):
        self.rill.write_out(text)

    def err(self, text):
        self.rill.write_err(text)

    def apply(self, function, values):
        """function called with these values, each a value or a pair (name, value)."""
        return _evaluated(self.rill, Callback.call(function, [v if type(v) is tuple else (None, v) for v in values]))

    def divert(self, sink):
        self.marks.append(self.rill.write_out)
        self.rill.write_out = sink
        return len(self.marks) - 1

    def restore(self, mark):
        if mark < len(self.marks):
            self.rill.write_out = self.marks[mark]
            del self.marks[mark:]

    def show_svg(self, text, described="a figure"):
        """A finished drawing for the host, if it shows figures."""
        if getattr(self.rill, "shows_figures", False):
            import _graphics
            _graphics.host_display(_Drawing(text, described))

    def _leaving(self, inner, outer, passing):
        """The evaluator's Callback for leave_frame(sess, frame, passing), a part's generator: it runs when a function's
        frame with a record in .on_exit ends; passing: whether a jump or an error goes on beyond the frame."""
        steps = self.own["leave_frame"](self, Frame(inner, outer, self.rill), passing)
        now = _began(self, inner.call, None, None)
        now.shown = now.names = None
        return Callback(_driven(steps, now), preserve_visibility=True, jumps=True)

    def leave_stopped(self, konts):
        """Stop goes through (design section 8.2): each frame of this evaluation whose exit code a part keeps is left,
        innermost first.  An error there ends that frame's exit code only; a second Stop ends all of it, that of the
        evaluations around this one too (own["stopped"], until the outermost has ended)."""
        import _memguard
        sess, own = self.rill, self.own
        try:
            while konts and not own["stopped"]:
                k = konts[-1]
                if k[0] == "closure" and k[1].on_exit is not None:
                    _, sess.frame, caller = k
                    # (still a running call while its exit code runs)
                    konts[-1] = ("closure_exit", sess.frame, caller, NULL, False, iter(()), None)
                    own["stopped"] = True
                    try:
                        sess.evaluate(sess.leave_frame(sess.frame, caller, True))
                    except (RError, NotSupported, Jump, _memguard.SagebrushMemoryError):
                        pass
                    own["stopped"] = False
                sess._discard_one(konts.pop())
                if k[0] in ("closure", "closure_exit"):
                    sess.frame = k[2]
        finally:
            if len(sess.stacks) == 1:
                own["stopped"] = False

    def clock(self):
        """User, system and elapsed seconds: the first two are measured apart by none of Rill's hosts, so it refuses."""
        raise NotSupported(Sentence("Sagebrush's R can't measure the session's user and system time here"))

    @property
    def running(self):
        """The Frames of the program's functions that run now, the oldest first, one evaluating an argument among them:
        a tuple, made from the evaluator's stacks each time it is asked for.  Rill's own functions have none."""
        found = [k for konts in self.rill.stacks for k in konts if k[0] in ("closure", "closure_exit")]
        with reserve(len(found), "list", extra_bytes=FRAME_BYTES * len(found)):
            return tuple([Frame(k[1], k[2], self.rill) for k in found])

    @property
    def path(self):
        """The environments between the global one and base, in search()'s order, a list that may be changed."""
        from .envs import search_path
        return search_path(self.rill)


class _Drawing:
    def __init__(self, svg, text):
        self.svg, self.text = svg, text

    def _repr_mimebundle_(self, include=None, exclude=None):
        return {"image/svg+xml": self.svg, "text/plain": self.text}

    def __repr__(self):
        return self.text


def view(sess):
    """The session's one View."""
    if isinstance(sess, View):
        return sess
    seen = getattr(sess, "part_view", None)
    if seen is None:
        seen = sess.part_view = View(sess)
    return seen


def _ordered(args, sig):
    """Matched arguments in the order of the formal names, those of `...` where it stands."""
    formals = getattr(sig, "formals", None)
    if formals is None or len(args) < 2:
        return args
    at = {f: i for i, f in enumerate(formals)}
    dots = at.get(DOTS, len(formals))
    return sorted(args, key=lambda pair: at.get(pair[0], dots) if pair[0] != DOTS else dots)


def _in_turn(sess, call, args, generic, order):
    """The arguments of a method or a replacement function, evaluated in this order (Rill's own generics have the
    values already); the ones not in it come as promises of what the caller wrote."""
    out, i = list(args), 0
    while i < len(order):
        name, v = args[order[i]]
        out[order[i]] = name, v = name, _evaluated(sess, v.expr) if isinstance(v, LazyArg) else v
        i += 1
        if isinstance(order, _Turn):
            order.seen(i, v)
    if i < len(args):
        lazy = _written(sess, call, args, generic)
        out = [out[j] if j in order else lazy[j] for j in range(len(args))]
    return out


def run(joined, sess, call, args, generic=None, tags=None, empty=False, order=None):
    """A part's function applied to matched arguments: its value, or the evaluator's Callback for a generator.
    generic: for a method, and for a replacement function in a replacement, the function that was called.  tags: the
    arguments with their own names, where the call or the arguments don't have them.  empty: the function gets EMPTY whatever its
    registration says; None: there is none among the arguments.  order: the order in which to evaluate the arguments
    here, of a function whose Function has one."""
    how, function = spec(joined), found(joined)
    seen = view(sess)
    raw = args
    if how.expressions:
        args = [(name, _expression(v)) for name, v in args]
    elif not how.evaluated:
        args = [(name, _promised(seen.rill, v)) for name, v in args]
    extra = (_env_of(seen.rill),) if how.env else ()
    now, goes_on = _began(seen, call, joined, generic), False
    _RUNNING.append(now)
    try:
        if order is not None:
            args = _in_turn(seen.rill, call, args, generic, order)
        if how.evaluated and how.order is not None:
            args = [(name, _promised(seen.rill, v) if isinstance(v, LazyArg) else
                     _evaluated(seen.rill, v) if isinstance(v, _Lacking) else v) for name, v in args]
        now.given = args, raw, tags
        if empty is not None:
            for _, v in args:
                if v is MISSING:
                    args = _given_alone(args, how, empty or how.empty)
                    break
        args = _ordered(args, how.signature)
        if how.evaluated and how.order is None:
            args = [(name, _evaluated(seen.rill, v.expr) if isinstance(v, LazyArg) else
                     _evaluated(seen.rill, v) if isinstance(v, _Lacking) else v) for name, v in args]
        result = function(seen, call, args, *extra)
        goes_on = hasattr(result, "send")
        if not goes_on:
            now.may_end()
    except Jump as jump:
        result = _landed(jump, now)
    finally:
        if not goes_on:
            now.over()
        _RUNNING.pop()
    if goes_on:
        return Callback(_driven(result, now), True, *now.named(), jumps=True)
    return _given(seen.rill, result)


def as_called(call, args):
    """Arguments the part's function that runs hands to a method, back in the order and with the names they have in its
    own call: a method matches them anew (R Language Definition, 5.4).  One that isn't its own stays where it is."""
    now = _RUNNING[-1] if _RUNNING else None
    if getattr(now, "given", None) is None:
        return args
    given, raw, tags = now.given
    if tags is not None:
        tags = [tag for tag, _ in tags]
    else:
        call = now[1].args
        tags = [v.tag for _, v in raw] if raw and all(isinstance(v, _TaggedArg) for _, v in raw) else \
            [tag for tag, _ in call] if len(call) == len(raw) else [name for name, _ in raw]
    # (the same value under the same name; else the next of that name, a promise's value for the promise)
    same, named = {}, {}
    for j in range(len(given) - 1, -1, -1):
        name, v = given[j]
        same.setdefault((name, id(v)), []).append(j)
        if v is not MISSING:
            named.setdefault(name, []).append(j)
    at, used = [], set()
    for name, v in args:
        held = same.get((name, id(v)))
        at.append(held.pop() if held else None)
    used.update(at)
    out, last = [], -1
    for i, (name, v) in enumerate(args):
        j, held = at[i], named.get(name, [])
        while j is None and held:
            j = held.pop()
            if j in used:
                j = None
        out.append(((last if j is None else j, i), (name if j is None else tags[j], v)))
        used.add(j)
        last = last if j is None else j
    # (an empty argument the function wasn't given keeps its place there too)
    out.extend(((j, 0), (tags[j], v)) for j, (_, v) in enumerate(given) if v is MISSING and j not in used)
    return [pair for _, pair in sorted(out, key=lambda one: one[0])]


def run_method(joined, sess, call, args):
    """A part's S3 method called with the arguments its generic's call was given, their names as that call has them:
    its value, or a Callback as run() gives it."""
    generic = getattr(call.fn, "name", None)
    now = _RUNNING[-1] if _RUNNING else None
    if isinstance(now, _Running) and now[0] is view(sess) and now.level == len(now[0].rill.stacks):
        # (by a part's function itself, not the evaluator)
        args = as_called(call, args)
    elif len(call.args) == len(args):
        # (an operator's operands go by their places, and so does what `[` and the like take a part of: R 4.5.3)
        if generic in OPS:
            args = [(None, v) for _, v in args]
        else:
            args = [(name, v) for (name, _), (_, v) in zip(call.args, args)]
            if generic in _SUBSCRIPTS and args:
                args[0] = None, args[0][1]
    elif generic in ("$", "@") and len(args) == 1 and len(call.args) == 2:
        # (x$name evaluates x alone, and its method gets the name as a string: R 4.5.3)
        args = args + [(None, _field(call.args[1][1]))]
    return run_matched(joined, sess, call, args, generic)


_SUBSCRIPTS = frozenset("[ [[ [<- [[<-".split())


class _Unwritten(_Literal):
    """A value whose expression isn't known: its Promise gives the value and refuses .expr."""
    __slots__ = ()


def _each(call, args):
    """Whether the call's arguments, as written, are these one by one: none was empty and left out."""
    return len(call.args) == len(args) and all(not is_empty(w) or is_empty(v)
                                               for (_, w), (_, v) in zip(call.args, args))


def _as_shown(call):
    """A call's arguments; for the value lapply() or the like put there, what R shows: X[[i]]."""
    from .apply import FUN_CALL
    return FUN_CALL.args[:1] + call.args[1:] if getattr(call, "shown", None) is FUN_CALL else call.args


def _written(sess, call, args, generic):
    """The arguments of a method, or a replacement function, that takes them unevaluated: promises of what the caller
    wrote, as substitute() shows it, already evaluated (Rill's own generics evaluate their arguments first).  A Promise
    its generic was given stays as it is."""
    each = _as_shown(call) if generic is not None and _each(call, args) else None
    out = []
    for i, (name, v) in enumerate(args):
        if v is not MISSING and not isinstance(v, LazyArg):
            w = _Literal(v) if generic in ("$", "@") and i else sym(DOTS) if each is None else each[i][1]
            p = _Promise(_Unwritten(v) if w is sym(DOTS) else w, w.env if isinstance(w, _Promise) else sess.frame)
            p.value = v
            v = p
        out.append((name, v if isinstance(v, LazyArg) else LazyArg(v)))
    return out


def run_matched(joined, sess, call, args, generic=None):
    """A part's function or method for arguments as a call gives them (a replacement's, a method's), which it matches
    first: its value, or a Callback as run() gives it.  generic: the function that was called, a method's or itself."""
    how, tags, empty = spec(joined), None, None
    args = [(name, LazyArg(v.inner) if isinstance(v, Promise) else v) for name, v in args]
    for _, v in args:
        if is_empty(v):
            # (a method of `[` and the like is given x[1, ]'s empty subscript, and one whose generic is given empty
            # arguments)
            args = [(name, MISSING if is_empty(v) else v) for name, v in args]
            if any(isinstance(w, _Lacking) for _, w in call.args):
                call = _with(call, [(tag, MISSING if is_empty(w) else w) for tag, w in call.args])
            own = FUNCTIONS.get(generic)
            empty = own is None or generic in _SUBSCRIPTS or spec(own).empty
            some = True
            break
    else:
        some = False
    plan = [None] * len(args)
    if how.signature is not None:
        try:
            plan = (match_empty if some else match)(Lang(call.fn, args), how.signature, joined.name, sess.options)
        except RError as err:
            err.call = call
            raise err if generic is None else _unmatched(sess, joined, generic, call, args, err)
        held = plan
        if some and not empty:
            held = [f for f, (_, v) in zip(plan, args) if v is not MISSING]
            args = [(tag, LazyArg(v) if isinstance(v, _Lacking) else v) for tag, v in _emptied(args, plan, how, call)]
        for name in getattr(how.signature, "required", ()):
            if name not in held:
                err = RError('argument "%s" is missing, with no default' % name, call)
                if generic is not None:
                    err.call, err.frames = _named_by_r(joined, generic, call)
                raise err
        tags = args
        args = [(name or tag, v) for name, (tag, v) in zip(plan, args)]
    order = how.order and _order(sess, joined, how, call, plan, generic,
                                 _given_places(zip(plan, args), how, empty or how.empty) if some else None, tags or args)
    if not how.evaluated:
        args, order = _written(sess, call, args, generic), None
    elif how.order is not None and order is None:
        order = range(len(args))
    return run(joined, sess, call, args, generic, tags, empty, order)


# the functions whose method R 4.5.3 lists alone on the line "Calls:", without the generic: operators, and the groups
# Math and Summary (?groupGeneric); a replacement function's too
_GROUPED = frozenset("""abs sign sqrt floor ceiling trunc round signif exp log expm1 log1p cos sin tan cospi sinpi tanpi
acos asin atan cosh sinh tanh acosh asinh atanh lgamma gamma digamma trigamma cumsum cumprod cummax cummin
all any sum prod max min range""".split()) | OPS


def _named_by_r(joined, generic, call):
    """The call R makes of a method or a replacement function, and its names on the line "Calls:"."""
    args = []
    for tag, v in getattr(call, "written", call).args:
        # (what `...` brought is written as `...`)
        if not isinstance(v, _Promise):
            args.append((tag, _expression(v)))
        elif not args or args[-1][1] is not sym(DOTS):
            args.append((None, sym(DOTS)))
    alone = generic == joined.name or generic in _GROUPED or generic.endswith("<-")
    return Lang(sym(joined.name), spelled(args)), (joined.name,) if alone else _aliased(call, (generic, joined.name))


def _unmatched(sess, joined, generic, call, args, err):
    """The error `err` of matching these arguments, with those nothing takes named as R does: as the caller wrote them,
    and by its value what `...` or a function brought, and the name in x$name."""
    if err.message.startswith("unused "):
        plan = match_empty(Lang(call.fn, args), Closure(*spec(joined).signature.formals, DOTS), joined.name)
        shown = [(tag, _shown(sess, v, w, generic)) for (tag, v), w in zip(args, _arrived(call.args, len(args)))]
        err = RError("unused " + unused_args([a for a, f in zip(shown, plan) if f is None], sess.options))
    err.call, frames = _named_by_r(joined, generic, call)
    err.frames = frames[:-1]
    return err


def _arrived(written, count):
    """What a call has for each of the `count` arguments it brought, `...` for each that came through one; None where
    that can't be told."""
    dots = sum(w is sym(DOTS) for _, w in written)
    each, left = divmod(count - len(written) + dots, dots or 1)
    if left or each < 0 or not dots and count != len(written):
        return [None] * count
    return [w for _, w in written for _ in range(each if w is sym(DOTS) else 1)]


def _shown(sess, v, w, generic):
    """An argument in "unused argument (...)", which the call has as w (_arrived): what came through `...` or from a
    function by its value, evaluated now if it wasn't yet."""
    if v is MISSING:
        return Lang(sym("alist"), [])
    if isinstance(v, LazyArg):
        p = v.expr
        brought = isinstance(p, _Promise) and (w is sym(DOTS) or isinstance(w, _Promise) or isinstance(p.expr, _Unwritten))
        return force_arg(sess, v) if brought else _expression(v)
    return w if isinstance(w, (Sym, Lang)) and w is not sym(DOTS) and generic not in ("$", "@") else _expression(v)


def _field(arg):
    """The name in x$name as a function gets it, a string."""
    name = _dollar_name(arg.value if isinstance(arg, _Literal) else arg)
    if name is None:
        raise NotSupported("this kind of name after $ or @")
    return chr_([name])


# how many evaluations may stand inside one another where a part's function asks for a value outside the evaluator's loop
# (Promise.value(), sess.apply(), a method it calls itself).  Each takes from the host's own stack, which
# options(expressions) doesn't measure.  The command line's engine held 134 of the largest tried and 153 of the plainest
# before it has compiled them (node --no-opt), as it may on a busy machine, and 300 to 680 after
NESTED = 75


def _evaluated(sess, expr, call=None):
    """The value of expr outside the evaluator's loop, under the part's functions that asked for it (_under); R's error
    for an endless recursion past NESTED, never the host's (python3's comes at a fixed depth)."""
    level, running, reserved = sess._eval_level, len(_RUNNING), mem._open[0]
    if level >= NESTED:
        raise RError(NESTED_TOO_DEEPLY)
    # (a break or next in it looks for its loop further out: eval.Session._loop_jump)
    sess.asked.add(level + 1)
    try:
        return sess.evaluate(_under(expr, call))
    except RError as err:
        # (so that the evaluation around this one adds its functions to the line "Calls:"; one without scipen was given
        # its header elsewhere)
        err.contextualized = err.contextualized and err.scipen is None
        raise
    except Jump as jump:
        # (noted for the part's function that asked, if one did)
        if _RUNNING and getattr(_RUNNING[-1], "level", None) == level:
            _RUNNING[-1].passed(jump)
        raise
    except RecursionError:
        # (what the host had no room to give back)
        del sess.stacks[level:], _RUNNING[running:]
        sess._eval_level, mem._open[0] = level, reserved
        raise RError(NESTED_TOO_DEEPLY)
    finally:
        sess.asked.discard(level + 1)


def settled(sess, callback, call=None, own=False):
    """The value of a Callback outside the evaluator's loop; any other value as it is.  call: a method's.  own: only
    that of a part's generator."""
    if isinstance(callback, Callback) and (not own or isinstance(callback.steps, _driven)):
        return _evaluated(sess, callback, call)
    return callback


def _given(sess, result):
    """What a part's function returned, as the evaluator takes it."""
    shown = not isinstance(result, Invisible)
    result = result if shown else result.value
    sess.visible = shown and sess.visible
    if isinstance(result, RVector) and not isinstance(result.data, list) and not hasattr(result.data, "take"):
        result.data = _listed(result.data, result.type)
    return result


class _driven:
    """A part's generator as the evaluator's Callback takes it: each thing it yields is handed to the evaluator, and
    its value back.  Not a generator itself, and one that has ended isn't closed: in the browser's and the command
    line's engine the first costs some 0.02 ms a call, the second 0.05 to 0.1."""
    __slots__ = ("steps", "now", "asked")

    def __init__(self, steps, now):
        self.steps, self.now, self.asked = steps, now, None

    def send(self, value):
        """The next thing for the evaluator, given the value of the last; StopIteration with the function's value."""
        return self._goes_on(value, None)

    def throw(self, jump):
        """The same where the last thing ended in a jump or an R error, which is raised at the yield."""
        if isinstance(jump, Jump):
            self.now.passed(jump)
        return self._goes_on(None, jump)

    def _goes_on(self, value, jump):
        sess = self.now[0].rill
        self.now.level = len(sess.stacks)
        if jump is None and isinstance(self.asked, Visible):
            value = value, sess.visible
        over = close = True     # (close: after an error or Stop; not one that goes on after this or has ended)
        try:
            while True:
                _RUNNING.append(self.now)
                try:
                    step = self.steps.send(value) if jump is None else self.steps.throw(jump)
                except StopIteration as end:
                    result, close = end.value, False
                    self.now.may_end()
                    break
                except Jump as thrown:
                    close = False
                    result = _landed(thrown, self.now)
                    break
                finally:
                    _RUNNING.pop()
                jump = None
                value = _at_hand(sess, step.promise) if isinstance(step, Force) else UNFORCED
                if value is UNFORCED:
                    asked = _asked(step)
                    self.asked, over, close = step, False, False
                    return asked
                sess.visible = True
                if isinstance(step, Visible):
                    value = value, True
        finally:
            if close:
                self.steps.close()
            if over:
                self.now.over()
        sess.visible = True
        raise StopIteration(_given(sess, result))

    def close(self):
        self.now.over()
        self.steps.close()


def _at_hand(sess, promise):
    """The value of what a Force asks for if there is nothing to evaluate, else UNFORCED: a value, a promise evaluated
    before, a constant, or a variable whose value is there.  It is what the evaluator would give, without the way
    through its loop; all that can print, warn, fail or run code of the program goes that way."""
    if not isinstance(promise, Promise):
        return promise
    inner = promise.inner
    if inner.value is not UNFORCED:
        return inner.value
    if inner.forcing or inner.interrupted or sess.depth + 1 >= sess.options["expressions"]:
        # (each has a message of the evaluator's, or may have)
        return UNFORCED
    expr = inner.expr
    if isinstance(expr, _Literal):
        value = expr.value
    elif isinstance(expr, (RVector, RList, RClosure, RBuiltin)) or expr is NULL:
        value = expr
    elif isinstance(expr, Sym):
        # (a name of `...`, ..1 or ..., and a variable inside with() or a model's data are looked up elsewhere)
        if expr.name.startswith("..") or sess.scopes or sess.data_columns is not None:
            return UNFORCED
        value = sess._binding(expr.name, inner.env)[0]
        if isinstance(value, _Promise):
            value = value.value
        if value is None or value is MISSING or value is UNFORCED:
            return UNFORCED
    else:
        return UNFORCED
    inner.value = value
    return value


def jump_target():
    """A target of the running call, for `raise Jump(target, value)` in anything it runs, however deep: every frame in
    between is left as by an error.  The jump comes out of the call's yield, where it may catch it; if it doesn't,
    value is what the call gives.  Once the call is over the jump is refused, before any frame is left."""
    _here()
    return Target(_RUNNING[-1].life)


def _landed(jump, here):
    """The value of a jump that nothing in the call `here` caught, if that is where it leads."""
    if isinstance(jump.target, Target) and jump.target.maker is here.life:
        here[0].rill.visible = True
        return jump.value
    raise jump


# ---------------------------------------------------------------- what a generator yields, and arguments not evaluated

class Eval:
    """yield Eval(expression, env): the expression's value there; own_return: a return() in it ends it."""

    def __init__(self, expression, env, own_return=False):
        self.expression, self.env, self.own_return = expression, env, own_return


class Run:
    """yield Run(function, args, note, call, name): the value of the function for these pairs (name or None, value or
    Promise); its frame, if the program wrote the function, has this .note and .call, which its errors name.  name: for
    a function the user gave, the formal it came in under ("f" of uniroot()); its errors then have that name after
    "Error in" and on the "Calls:" line, and no call."""

    def __init__(self, function, args, note=None, call=None, name=None):
        self.function, self.args, self.note, self.call, self.name = function, args, note, call, name


class Force:
    """yield Force(promise): its value."""

    def __init__(self, promise):
        self.promise = promise


class Visible(Force):
    """yield Visible(promise): its value, and whether R would print it."""


class Invisible:
    """A result R doesn't print at the top level."""

    def __init__(self, value):
        self.value = value


def invisible(value=NULL):
    return Invisible(value)


class Promise:
    """An argument not yet evaluated: its expression, the environment of its call, and its value."""
    __slots__ = ("inner", "sess")

    def __init__(self, inner, sess):
        self.inner, self.sess = inner, sess

    @property
    def expr(self):
        return _expression(self.inner)

    @property
    def env(self):
        if self.sess.scopes and self.inner.env is self.sess.frame:
            raise NotSupported("the environment of an argument inside with()")
        return _env(self.inner.env)

    @property
    def done(self):
        return self.inner.value is not UNFORCED or isinstance(self.inner.expr, _Literal)

    def value(self):
        """Its value, evaluated once (a generator yields Force(p) instead)."""
        return _evaluated(self.sess, self.inner)


def _promised(sess, value):
    """A Promise for an argument as the evaluator gives it; EMPTY as it is."""
    inner = value.expr if isinstance(value, LazyArg) else _Literal(value)
    return inner if inner is MISSING else _seen(sess._promise(inner), sess)


def _seen(inner, sess):
    """The one Promise that stands for one of the evaluator's: an argument is the same object in .args and as the
    formal's binding."""
    try:
        return inner.shown
    except AttributeError:
        inner.shown = Promise(inner, sess)
        return inner.shown


def promised(sess, args):
    """Arguments of one of Rill's own functions as a part's function takes them: a Promise for each LazyArg."""
    return [(name, _promised(view(sess).rill, v) if isinstance(v, LazyArg) else v) for name, v in args]


def _expression(value):
    """An argument's expression as it was written, through a forwarded `...`."""
    while isinstance(value, (LazyArg, _Promise)):
        value = value.expr
    if isinstance(value, _Unwritten):
        raise NotSupported("the expression of this argument")
    if isinstance(value, _Lacking):
        raise NotSupported("an empty argument")
    return value.value if isinstance(value, _Literal) else value


def force(value):
    """The value of an argument, evaluated or not."""
    return value.value() if isinstance(value, Promise) else value


def left_out(value):
    """Whether an argument that isn't evaluated yet is one its caller left out and has no value for: missing() says
    that it is missing here too, however many functions handed it on, also through a default that is such an argument
    itself, and for a place beyond those `...` holds (observed, R 4.5.3)."""
    p, seen = getattr(value, "inner", None), set()
    while isinstance(p, _Promise) and isinstance(p.expr, Sym) and p.env is not None:
        if p in seen:
            return True                 # (a default that is itself: function(b = b))
        seen.add(p)
        name, frame, at = p.expr.name, p.env, _dot_index(p.expr.name)
        if at is None:
            p = frame.bindings.get(name)
        elif frame.dots is None:
            return False                # (a function without `...`: an error)
        else:
            p = frame.dots[at - 1][1] if 0 < at <= len(frame.dots) else MISSING
    return p is MISSING


def unless_left_out(function, *names):
    """function without the arguments of these names that are left_out(): for those it can do without."""
    def run(sess, call, args):
        return function(sess, call, [(name, v) for name, v in args if name not in names or not left_out(v)])
    return run


def listed(value):
    """A vector with its data in a list (a long one's may be packed.py's, which are read only), a list with such
    elements; any other value as it is."""
    if isinstance(value, RVector):
        return value if isinstance(value.data, list) else RVector(value.type, list(value.data), value.attrs)
    if isinstance(value, RList) and any(isinstance(v, RVector) and not isinstance(v.data, list) for v in value.data):
        return RList([listed(v) for v in value.data], value.attrs)
    return value


def holding(function):
    """function(sess, call, args, held) with a Held() that is open until it returns."""
    def run(sess, call, args):
        with Held() as held:
            return function(sess, call, args, held)
    return run


def late(value, held):
    """An argument that is read late, listed() as on_lists() gives the others; held: what is reserved for the copy until
    the call ends."""
    value = force(value)
    if isinstance(value, RVector) and not isinstance(value.data, list):
        held.add(reserve(len(value.data), value.type))
    return listed(value)


def on_lists(function):
    """function with its arguments listed(), under a reservation for the copies."""
    def run(sess, call, args):
        copies = [(len(v.data), v.type) for _, arg in args for v in (arg.data if isinstance(arg, RList) else [arg])
                  if isinstance(v, RVector) and not isinstance(v.data, list)]
        if not copies:
            return function(sess, call, args)
        with reserve(*copies[0], *copies[1:]):
            return function(sess, call, [(name, listed(v)) for name, v in args])
    return run


def whole(value):
    """A complex vector with each number that has NA in one part as NA: for a part that computes with them and knows
    NA only as None.  Any other value as it is."""
    if not _half_missing(value):
        return value
    with reserve(len(value.data), value.type):
        return RVector(value.type, [None if type(z) is PartNA else z for z in value.data], value.attrs)


def _half_missing(value):
    return isinstance(value, RVector) and value.type == "complex" and any(type(z) is PartNA for z in value.data)


def whole_na(function):
    """function with its arguments whole(), under a reservation for the copies."""
    def run(sess, call, args):
        held = [(len(v.data), v.type) for _, v in args if _half_missing(v)]
        if not held:
            return function(sess, call, args)
        with reserve(*held[0], *held[1:]):
            return function(sess, call, [(name, whole(v)) for name, v in args])
    return run


def _asked(step):
    if isinstance(step, Force):
        return step.promise.inner if isinstance(step.promise, Promise) else _Literal(step.promise)
    if isinstance(step, Eval):
        if step.env is GLOBAL_ENV and not step.own_return or not isinstance(step.env, REnv):
            if not isinstance(step.env, REnv):
                raise NotSupported("evaluating in this kind of environment")
        return Callback.in_environment(step.expression, step.env, step.own_return)
    if isinstance(step, Run):
        args = [(name, v.inner if isinstance(v, Promise) else v) for name, v in step.args]
        return Callback.run(step.function, args, step.note, step.call if isinstance(step.call, Lang) else None, step.name)
    raise NotSupported("what this function asked of the evaluator")


# ---------------------------------------------------------------- environments

def _env(frame):
    from .envs import _env
    return _env(frame)


def _env_of(sess):
    """The environment a call stands in."""
    if sess.scopes:
        raise NotSupported("the environment of a call inside with()")
    return _env(sess.frame)


def _bindings(env, what):
    """The dict of an environment's bindings, a formal without a value among them as MISSING."""
    if not isinstance(env, REnv) or isinstance(env.frame, SpecialFrame) and env is not EMPTY_ENV:
        raise NotSupported("%s of this environment" % what)
    if env is EMPTY_ENV:
        return {}
    return _here()[0].globals if env.frame is None else env.frame.bindings


def _bound(value):
    return _seen(value, _here()[0].rill) if isinstance(value, _Promise) else value


def new_env(parent=GLOBAL_ENV):
    return REnv(EnvFrame(parent.frame, 29))


def names_in(env):
    """The names in an environment, in the order they were made."""
    return _listed(_bindings(env, "the names"))


def lookup(env, name):
    """What a name is bound to in that environment alone: a value, a Promise, EMPTY, the pairs of `...`, or None."""
    if name == DOTS and isinstance(env, REnv) and not isinstance(env.frame, SpecialFrame) and env.frame is not None:
        dots = env.frame.dots
        return None if dots is None else [(tag, _bound(v)) for tag, v in dots]
    if isinstance(env, REnv) and isinstance(env.frame, SpecialFrame) and env not in (BASE_ENV, EMPTY_ENV):
        from .envs import own_binding
        return _bound(own_binding(_here()[0].rill, env, name))
    return _bound(_bindings(env, "a variable").get(name))


binding = lookup


def assign(env, name, value):
    _bindings(env, "a variable")
    seen, call = _here()
    seen = seen.rill
    if env is EMPTY_ENV:
        raise RError("cannot assign values in the empty environment", call)
    value = value.inner if isinstance(value, Promise) else value
    if env.frame is None and seen.scopes:
        raise NotSupported("setting a global variable inside with()")
    seen._bind(env.frame, name, value)


bind = assign


def unbind(env, name):
    from .envs import mark_removed
    held = _bindings(env, "a variable")
    if name in held:
        del held[name]
        mark_removed(_here()[0].rill, env.frame)


def parent_of(env):
    """The next environment out: after the global one those of the search path, then base's, then the empty one."""
    if env is EMPTY_ENV:
        raise RError("the empty environment has no parent", _here()[1])
    if env is BASE_ENV:
        return EMPTY_ENV
    if env is GLOBAL_ENV or env.label is not None:
        following = _here()[0].path.after(env)
        if following is not None:
            return following
    return _env(env.frame.parent)


def locked(env, name):
    """Whether a name is locked: Rill locks none in the environments a program makes."""
    _bindings(env, "a lock")
    return False


class Frame:
    """The call of a function of the program that is running.  Two of one call are equal."""
    __slots__ = ("inner", "outer", "sess")

    def __init__(self, inner, outer, sess):
        self.inner, self.outer, self.sess = inner, outer, sess

    def __eq__(self, other):
        return isinstance(other, Frame) and other.inner is self.inner

    def __hash__(self):
        return id(self.inner)

    @property
    def call(self):
        """The call the program wrote, the one Run was given, or what R shows for a call of its own (FUN(X[[i]], ...));
        None for another call that Rill made."""
        call = self.inner.call
        return call.shown if isinstance(call, ShownCall) else call

    @property
    def args(self):
        """The pairs (name or None, Promise or EMPTY) as the caller gave them, before matching, those of its `...` one
        by one: a list of its own, of the Promises the formals are bound to.  Only while the call runs."""
        self._running("arguments")
        return [(name, v if v is MISSING else _seen(v, self.sess)) for name, v in self.inner.args]

    @property
    def note(self):
        """The note of the Run that made the call, or None; a part may set it.  Only while the call runs."""
        self._running("note")
        return self.inner.note

    @note.setter
    def note(self, value):
        self._running("note")
        self.inner.note = value

    def _running(self, what):
        if self.inner.args is None:
            raise NotSupported("the %s of a call that has ended" % what)

    @property
    def on_exit(self):
        """None, or a part's own record; with one, the session's leave_frame runs when the frame ends."""
        return self.inner.on_exit

    @on_exit.setter
    def on_exit(self, value):
        self.inner.on_exit = value

    @property
    def by_program(self):
        """Whether the program wrote the call; False for one that a function of Rill, Recall() or a Run made."""
        return not (isinstance(self.inner.call, ShownCall) or self.inner.via_recall)

    @property
    def env(self):
        return _env(self.inner)

    @property
    def function(self):
        return self.inner.closure

    @property
    def formals(self):
        return list(self.inner.closure.signature.formals)

    @property
    def formal_pairs(self):
        """The formals in order as pairs (name, default): the expression as written, or MISSING without one."""
        return list(self.inner.closure.definition.args[0][1].items)

    @property
    def caller(self):
        return _frame(self.sess, self.outer)

    def __getattr__(self, name):
        """What Rill's frames don't keep."""
        raise _refusal("frame." + name)


def frame(sess):
    """The innermost function of the program that is running, a Frame, or None."""
    rill = view(sess).rill
    return _frame(rill, rill.frame)


def _frame(rill, inner):
    if inner is None:
        return None
    for konts in reversed(rill.stacks):
        for k in reversed(konts):
            if k[0] in ("closure", "closure_exit") and k[1] is inner:
                return Frame(inner, k[2], rill)
    raise NotSupported("the running function of this environment")


# ---------------------------------------------------------------- functions

def is_function(v):
    return isinstance(v, (RClosure, RBuiltin))


def match_function(sess, value, env=None):
    """The function meant by a function, a name or a text, as match.fun() finds it from the call's environment."""
    seen, call = _here()
    if env is not None and env.frame is not seen.rill.frame:
        raise NotSupported("a function looked for from another environment")
    if isinstance(value, Sym):
        value = RVector("character", [value.name])
    return seen.callback_function(value, call)


def find_function(sess, name, env=None):
    """The function of that name seen from an environment (the call's), or None."""
    rill = view(sess).rill
    if env is not None and env.frame is not rill.frame:
        raise NotSupported("a function looked for from another environment")
    if name in rill.builtins or rill._data_function(name) is not None or rill.attached_function(name) is not None:
        return rill.callback_function(RVector("character", [name]), None)
    bound = rill._binding(name, rill.frame)[0]
    if isinstance(bound, _Promise):
        bound = _evaluated(rill, bound)
    if is_function(bound):
        return bound
    if bound is not None:
        raise NotSupported("a function behind a variable of its name")
    from .r_names import NAMES
    if name in NAMES:
        raise NotSupported("%s()" % name)
    return None


def standing_function(sess, name, call):
    """The function of that name that kronecker() finds: one of base R's, one made at top level, one of an attached
    package; never one that is local to a caller."""
    rill = view(sess).rill
    from .r_names import NAMES
    own = rill.globals.get(name)
    if isinstance(own, _Promise):
        own = rill.evaluate(own)
    if name in rill.builtins or name in NAMES:
        if is_function(own) and (name[0].isalpha() or name[0] == "."):
            # (R looks for the program's between base's and those of stats and the other packages; Rill doesn't know
            # which of them has this one)
            raise NotSupported("a function by its name, %s, which both R and this program have" % name)
        if name not in rill.builtins:
            raise NotSupported("%s()" % name)
        return RBuiltin(name)
    found = own if is_function(own) else rill.attached_function(name)
    if found is None:
        raise RError("object '%s' of mode 'function' was not found" % name, call)
    return found


def method_for(sess, generic, value):
    """The S3 method of Rill's packages and parts for generic on value's class, or None: for a generic whose arguments
    aren't evaluated, which asks itself.  m(sess, call, args) gives its value."""
    from .dispatch import method_for
    return method_for(view(sess).rill, generic, value)


def _builtin(name, args, call=None):
    """Rill's own function `name` for these pairs, under the running call."""
    seen, mine = now = _here()
    if name not in seen.builtins:
        raise NotSupported("%s()" % name)
    given = getattr(now, "given", None)
    if given is not None:
        now.given = None        # (a method it calls gets these arguments, not the running function's)
    try:
        return settled(seen.rill, seen.builtins[name](seen.rill, call or mine, args))
    finally:
        if given is not None:
            now.given = given


# ---------------------------------------------------------------- the kind and the length of any value

# what R 4.5.3's typeof() says of its functions, asked of each by name: "special" of these, "builtin" of the other
# primitives (withdata.PRIMITIVES and these), "closure" of the rest.  Not known: those R wasn't asked about, among
# them every function of a package that is attached ("pkg::name")
_SPECIAL = frozenset("""$ $<- && <- <<- = @ @<- UseMethod [ [<- [[ [[<- break call expression for function if
log missing next on.exit quote rep repeat return round signif substitute switch while { || ~""".split())
_BUILTIN = frozenset("""Arg Conj Mod acos acosh anyNA as.call as.environment asin asinh atan atanh attr<-
attributes attributes<- baseenv class<- cos cosh cospi digamma dim<- dimnames<- emptyenv enc2native enc2utf8
environment<- gamma globalenv interactive is.array is.call is.environment is.expression is.function is.language
is.matrix is.name is.object is.pairlist is.raw is.symbol isS4 levels<- lgamma nargs nzchar oldClass oldClass<-
proc.time seq.int sign sin sinh sinpi standardGeneric storage.mode<- tan tanh tanpi trigamma unCfillPOSIXlt
unclass xtfrm""".split())
_UNASKED = frozenset("""? R.home body<- demo example getMethod help help.search help.start selectMethod
unlockBinding""".split())


def _function_kind(name):
    from .withdata import PRIMITIVES
    if name in _SPECIAL:
        return "special"
    if name in PRIMITIVES or name in _BUILTIN:
        return "builtin"
    if name in _UNASKED or "::" in name or name in FUNCTIONS and isinstance(spec(FUNCTIONS[name]).signature, Primitive):
        raise NotSupported("the type of %s()" % name)
    return "closure"


def type_of(v):
    """What typeof() says of any value, a string.  A Promise has none: force it first."""
    from .base import typeof_
    if isinstance(v, RBuiltin):
        return _function_kind(v.name)
    if v is MISSING:
        return "symbol"
    if isinstance(v, Formals):
        return "pairlist" if v.items else "NULL"
    if isinstance(v, _ErrorCondition):
        return "list"
    return typeof_(None, None, [(None, v)]).data[0]


def length_of(v):
    """What length() says of any value, a whole number."""
    from .access import length_
    if is_function(v) or v is MISSING:
        return 1
    if isinstance(v, Formals):
        return len(v.items)
    if _is_function_expression(v) and len(v.args) == 2:
        # (R's has a fourth element, for the source, also where it keeps none; Rill's has three)
        return 4
    sess = _here()[0].rill if isinstance(v, REnv) else None
    return length_(sess, None, [(None, v)]).data[0]


# ---------------------------------------------------------------- vectors and their classes

def _made(type, data, attrs):
    return RVector(type, data if type_is_list(data) else _listed(data, type), attrs)


def _sized(values, type="list"):
    """values as they are if they say how many they are; those of a generator or a map as a list, whose memory is
    reserved step by step before it is taken."""
    if hasattr(values, "__len__"):
        return values
    out, more = [], iter(values)
    with mem.Held() as held:
        while True:
            # (as many again as there are, as a list grows)
            step = max(16, len(out))
            held.add(reserve(step, type))
            full = len(out) + step
            out.extend(itertools.islice(more, step))
            if len(out) < full:
                return out


def _listed(values, type="list"):
    """A list of its own of these values, its memory reserved while it is made."""
    if not hasattr(values, "__len__"):
        return _sized(values, type)
    if len(values) < 16:
        return list(values)
    with reserve(len(values), type):
        return list(values)


def type_is_list(data):
    return isinstance(data, list) or hasattr(data, "take")


def lgl(data, attrs=None):
    return _made("logical", data, attrs)


def int_(data, attrs=None):
    return _made("integer", data, attrs)


def dbl(data, attrs=None):
    return _made("double", data, attrs)


def chr_(data, attrs=None):
    return _made("character", data, attrs)


def attr(value, name):
    """An attribute, or None."""
    return (getattr(value, "attrs", None) or {}).get(name)


def names_of(value):
    """The names of a vector or list as strings, or None."""
    held = attr(value, "names")
    return None if held is None else held.data


def is_factor(value):
    return isinstance(value, RVector) and has_class(value, "factor")


def is_ordered(value):
    return is_factor(value) and has_class(value, "ordered")


def is_df(value):
    return isinstance(value, RList) and has_class(value, "data.frame")


def is_env(value):
    return isinstance(value, REnv)


def is_formula(value):
    return isinstance(value, Lang) and has_class(value, "formula")


def levels_of(value):
    """A factor's levels, a list of strings of their own."""
    held = attr(value, "levels")
    if not isinstance(held, RVector) or held.type != "character":
        raise NotSupported("a factor without levels")
    with reserve(len(held.data), "list"):
        return list(held.data)


def make_factor(codes, levels, ordered=False):
    from .factors import make
    codes, levels = _sized(codes, "integer"), _sized(levels, "character")
    with reserve(len(codes), "integer", (len(levels), "list")):
        return make(list(codes), list(levels), ordered)


def make_df(columns, names, row_names=None):
    """A data frame.  row_names: a vector, a list of strings or numbers, or None for the automatic ones."""
    from . import frames
    columns = _listed(columns)
    if row_names is None or row_names is NULL:
        if not columns:
            raise NotSupported("a data frame without columns and row names")
        with reserve(len(columns[0].data), "integer"):
            row_names = frames._auto_rows(len(columns[0].data))
    elif not isinstance(row_names, RVector):
        row_names = _listed(row_names)
        row_names = RVector("character" if any(isinstance(r, str) for r in row_names) else "integer", row_names)
    return frames.make_df(columns, _listed(names), row_names)


def is_shared(value):
    """Whether another variable or value may hold the same data: Rill keeps no count, so always."""
    return True


shared = is_shared


def convert(value, type):
    """A vector as as.vector(value, type) gives it, without attributes, with its warning under the running call."""
    if value is NULL:
        return RVector(type, [])
    if type == "list":
        raise NotSupported("converting to a list here")
    return _builtin("as.vector", [("x", value), ("mode", RVector("character", [type]))])


def as_matrix(sess, value):
    """as.matrix(value), a data frame's."""
    return listed(_builtin("as.matrix", [("x", value)]))


def repeated(sess, value, times=1, each=1):
    """rep(value, times = times, each = each), by the method of its class if a part has one."""
    out = view(sess).apply(RBuiltin("rep"), [value, ("times", int_([times])), ("each", int_([each]))])
    for name in ("POSIXct", "numeric_version", "roman", "person"):
        # (R's rep() keeps these classes: observed, R 4.5.3)
        if has_class(value, name) and not has_class(out, name):
            raise NotSupported("rep() of class %s" % name)
    return out


def to_strings(value):
    """The values as as.character() gives them, None for NA."""
    if value is NULL:
        return []
    if is_factor(value):
        from .factors import labels_of
        with reserve(len(value.data), "character", (len(attr(value, "levels") or ()), "list")):
            return labels_of(value)
    return _listed(_builtin("as.character", [("x", value)]).data)


def read_double(text):
    """The nearest double to a decimal or hexadecimal number; None for a text that isn't one."""
    from .access import _parse_number
    x = _parse_number(text)
    return None if x is False else x


def common_type(vectors):
    """(type, vectors): the type c() gives plain vectors, and each of them in it."""
    from .base import RANK, coerce
    vectors = _listed(v for v in vectors if v is not NULL)
    if any(not isinstance(v, RVector) or has_class(v, "factor") for v in vectors):
        raise NotSupported("a common type with this kind of value")
    type = max((v.type for v in vectors), key=RANK.__getitem__, default="logical")
    with reserve(sum(len(v.data) for v in vectors if v.type != type), type):
        return type, [v if v.type == type else RVector(type, list(coerce(v, type)), v.attrs) for v in vectors]


def combine(values):
    """What unlist() gives for a list of plain vectors."""
    return _builtin("unlist", [("x", RList(_listed(values)))])


def value_key(value, i):
    """A key of the i-th value (from 0) for a dict or a set: equal for values of a type that match() takes as equal."""
    from .vecops import _key
    return _key(value.data[i], value.type)


def array_part(x, subscripts, drop=True):
    """x[i, j, ...] of a plain matrix or array: one subscript for each dimension, MISSING for an empty one; dimnames
    kept.  (An answer of extents 1 takes its name from the one dimension that has dimnames: observed, R 4.5.3)"""
    dim, held = attr(x, "dim"), attr(x, "dimnames")
    if not isinstance(x, (RVector, RList)) or dim is None or has_class(x, "factor"):
        raise NotSupported("part of this kind of value")
    extents = [int(e) for e in dim.data]
    call, subscripts = _here()[1], _sized(subscripts)
    if len(subscripts) != len(extents):
        raise RError("incorrect number of dimensions", call)
    labels = [NULL] * len(extents) if held is None else list(held.data)
    taken, held = [], mem.Held()
    with held:
        return _array_part(x, subscripts, drop, extents, held, labels, taken, call)


def _array_part(x, subscripts, drop, extents, reserved, labels, taken, call):
    from .access import _positions
    held = attr(x, "dimnames")
    for sub, extent, label in zip(subscripts, extents, labels):
        if sub is MISSING or sub is None:
            taken.append(range(extent))
            continue
        if isinstance(sub, RVector) and sub.type == "logical" and len(sub.data) > extent:
            raise RError("(subscript) logical subscript too long", call)
        if isinstance(sub, RVector) and sub.type == "character" and label is NULL:
            raise RError("no 'dimnames' attribute for array" if held is None else "subscript out of bounds", call)
        if isinstance(sub, RVector) and sub.type in ("integer", "double") and \
                any(e is not None and extent + 1 <= e < INF for e in sub.data):
            raise RError("subscript out of bounds", call)
        # (the places, which a logical or negative subscript takes from all; a table of the names for text)
        if isinstance(sub, RVector):
            whole = sub.type == "character" or sub.type == "logical" or any(e is not None and e < 0 for e in sub.data)
            reserved.add(mem.hold(mem.ELEMENT_BYTES["character" if sub.type == "character" else "integer"] *
                                  (len(sub.data) + whole * extent)))
        along = RVector("integer", range(extent), None if label is NULL else {"names": label})
        places = _positions(sub, along, call)
        if any(p is not None and not 0 <= p < extent or p is None and sub.type == "character" for p in places):
            raise RError("subscript out of bounds", call)
        taken.append(places)
    # (an extent of 0 leaves nothing, but not before the dimensions in front of it have been counted out)
    counts = list(itertools.accumulate((len(t) for t in taken), lambda a, b: a * b))
    size = counts[-1]
    reserved.add(reserve(size, "list" if isinstance(x, RList) else x.type, (max(counts), "integer"),
                         (sum(len(t) for t, label in zip(taken, labels) if label is not NULL), "list")))
    at, step = [0], 1
    for places, extent in zip(taken, extents):
        at = [None if o is None or a is None else a + o
              for o in (None if p is None else p * step for p in places) for a in at]
        step *= extent
    missing = NULL if isinstance(x, RList) else None
    data = [missing if a is None else x.data[a] for a in at]
    named = [label if label is NULL else RVector("character", [None if p is None else label.data[p] for p in places])
             for label, places in zip(labels, taken)]
    kept = [k for k, places in enumerate(taken) if len(places) != 1] if drop else list(range(len(taken)))
    attrs = {}
    if len(kept) > 1 or not drop:
        attrs["dim"] = RVector("integer", [len(taken[k]) for k in kept])
        whole = len(kept) == len(taken)
        if any(named[k] is not NULL and (taken[k] or whole) for k in kept):
            titles = names_of(held)
            attrs["dimnames"] = RList([named[k] if taken[k] else NULL for k in kept],
                                      None if titles is None else {"names": chr_([titles[k] for k in kept])})
    else:
        given = [named[k] for k in (kept or range(len(named))) if named[k] is not NULL]
        if len(given) == 1 and data:
            attrs["names"] = given[0]
    return RList(data, attrs or None) if isinstance(x, RList) else RVector(x.type, data, attrs or None)


def arith(op, a, b):
    return _builtin(op, [(None, a), (None, b)], Lang(sym(op), [(None, a), (None, b)]))


compare = arith


def places(i, n, names=None):
    """The places (from 1) a subscript asks for in a plain vector of length n; None for NA or past the end."""
    with reserve(n, "integer"):
        x = RVector("integer", list(range(1, n + 1)), None if names is None else {"names": chr_(_listed(names))})
        return _listed(_builtin("[", [(None, x), (None, i)]).data)


def take(value, places):
    """The values of a vector, factor, Date or time difference at these places (from 1), with names; None gives NA."""
    places = _sized(places, "integer")
    if not isinstance(value, RVector) or attr(value, "dim") is not None:
        raise NotSupported("some values of this kind of value")
    kept = {k: v for k, v in (value.attrs or {}).items() if k in ("levels", "class", "units", "tzone")}
    with reserve(len(places), value.type):
        names = names_of(value)
        if names is not None:
            fill = None if is_factor(value) or value.type == "character" else "<NA>"
            kept["names"] = RVector("character", [fill if p is None else names[p - 1] for p in places])
        return RVector(value.type, [None if p is None else value.data[p - 1] for p in places], kept or None)


def take_rows(df, places):
    """The rows of a data frame at these places (from 1), with their row names."""
    places = _listed(places, "integer")
    if any(p is None for p in places):
        raise NotSupported("rows of a data frame at a missing place")
    return _builtin("[", [(None, df), (None, RVector("integer", places)), (None, MISSING),
                          ("drop", RVector("logical", [False]))])


def put(value, places, new):
    """value with the values of new at these places (from 1), in their common type, new repeated as needed."""
    places = _listed(places, "integer")
    if any(p is None for p in places):
        raise NotSupported("putting values at a missing place")
    return _builtin("[<-", [(None, value), (None, RVector("integer", places)), ("value", new)])


def factor_codes(sess, value, exclude=None):
    """(codes, levels) of a vector as factor() makes them."""
    given = [("x", value)] if exclude is None else [("x", value), ("exclude", exclude)]
    made = _builtin("factor", given)
    return _listed(made.data), levels_of(made)


def sort_strings(strings):
    """Strings (no NA) in sort()'s order, those the order doesn't tell apart as they came."""
    from .statjoin import sort_strings
    return sort_strings(_sized(strings, "character"))


def sorted_unique(value):
    """The distinct values without missing ones, in R's order: a vector's or a factor's as strings, a Python list's as
    they are."""
    from .factors import _sorted_unique
    plain, factor = not isinstance(value, RVector), is_factor(value)
    value = _sized(value, "double") if plain else value
    # (the distinct values, their places in a set and in a list, and for a vector their texts)
    with reserve(len(value) if plain else len(value.data), "double" if plain or factor else "character"):
        if plain:
            held = {v for v in value if v is not None and v == v}
            return sort_strings(list(held)) if any(isinstance(v, str) for v in held) else sorted(held)
        if factor:
            held = {c for c in value.data if c is not None}
            return [s for i, s in enumerate(levels_of(value), 1) if i in held]
        return list(_sorted_unique(value))


# ---------------------------------------------------------------- order

class collate:
    """R's order of strings."""

    @staticmethod
    def key(text):
        from .collate import key
        return key(text)


def text_key(sess=None):
    """A function that gives the sort key of a text."""
    from .collate import key
    return key


def sort_order(sess, columns):
    """The places (from 1) of the rows sorted by several columns, stable, NA last."""
    out = None
    for column in reversed(_listed(columns)):
        # (the last key first, each pass leaving equal rows as the pass before it had them)
        now = column if out is None else take(column, out)
        by = _builtin("order", [(None, now)]).data
        with reserve(len(by), "list"):
            out = list(by) if out is None else [out[p - 1] for p in by]
    return out


def order_values(sess, x, decreasing=False):
    """The places (from 1) of the values in order, stable, NAs left out."""
    return _listed(_builtin("order", [(None, x), ("na.last", RVector("logical", [None])),
                                   ("decreasing", RVector("logical", [bool(decreasing)]))]).data)


def sorted_places(knots, values):
    """For each value, how many of the sorted knots aren't above it."""
    import bisect
    knots, values = _sized(knots, "double"), _sized(values, "double")
    with reserve(len(values), "integer"):
        return [None if v is None or v != v else bisect.bisect_right(knots, v) for v in values]


def ranks(values):
    """Ranks from 1 of plain numbers without missing ones, ties sharing their mean."""
    ranked = _builtin("rank", [("x", dbl(values))]).data
    with reserve(len(ranked), "double"):
        return [float(r) for r in ranked]


# ---------------------------------------------------------------- numbers

def exact_sum(values):
    """The sum of doubles rounded once."""
    values = _listed(values)
    odd = [v for v in values if v != v or v in (INF, -INF)]
    if odd:
        return sum(odd)
    try:
        return math.fsum(values)
    except OverflowError:
        total = sum(_ratio(v) for v in values)
        return round_fraction(total.numerator, total.denominator)


def _ratio(x):
    import fractions
    return fractions.Fraction(x)


def round_fraction(num, den):
    """The nearest double to num / den, whole numbers."""
    try:
        return num / den
    except OverflowError:
        return INF if (num > 0) == (den > 0) else -INF


def rounded(x, digits=0):
    """round() of one number."""
    from .parts.rounding.edges import _rounder
    return _rounder(digits)(x)


def mean_and_var(values):
    """(mean, variance) of plain numbers, each rounded once."""
    values = _sized(values, "double")
    if any(v is None or v != v or v in (INF, -INF) for v in values):
        # (no fraction: what mean() and var() give for them)
        x = dbl(values)
        return _builtin("mean", [("x", x)]).data[0], _builtin("var", [("x", x)]).data[0]
    # (a fraction: its two whole numbers and itself)
    with reserve(len(values), "list", (4 * len(values), "integer")):
        x = [_ratio(v) for v in values]
        if len(x) < 2:
            raise NotSupported("the variance of fewer than two numbers here")
        mean = sum(x) / len(x)
        spread = sum((v - mean) ** 2 for v in x) / (len(x) - 1)
    return tuple(round_fraction(v.numerator, v.denominator) for v in (mean, spread))


def median_values(values):
    """The median of floats without NA or NaN; the mean of the two middle ones for an even number."""
    from .median import median
    values = _sized(values, "double")
    with reserve(len(values), "double"):
        return float(median(_here()[0].rill, _here()[1], [("x", dbl(values))]).data[0])


def quantile_values(values, probs, type=7):
    from .quantiles import quantile_values
    values, probs = _sized(values, "double"), _sized(probs, "double")
    # (a copy, and a sorted one: statjoin.QUANTILE_BYTES)
    with reserve(len(probs), "double", (len(values), "list"), extra_bytes=QUANTILE_BYTES * len(values)):
        return quantile_values(list(values), list(probs), type)


def quantile_value(x, p):
    return quantile_values(x, [p])[0]


def fivenum_values(x):
    return list(_builtin("fivenum", [("x", dbl(x))]).data)


def pretty_values(lo, hi, n=5):
    from .pretty import pretty_values
    # (R gives twice as many at most)
    with reserve(2 * max(0, int(n)) + 2, "double"):
        return list(pretty_values(lo, hi, n))


def _distribution(name, args, tail):
    given = [(formal, dbl([float(v)])) for formal, v in args] + (
        [("lower.tail", RVector("logical", [False]))] if tail else [])
    return _builtin(name, given).data[0]


def tail_t(t, df):
    return _distribution("pt", [("q", t), ("df", df)], True)


def tail_f(f, df1, df2):
    return _distribution("pf", [("q", f), ("df1", df1), ("df2", df2)], True)


def tail_norm(z):
    return _distribution("pnorm", [("q", z)], True)


def quantile_t(p, df):
    return _distribution("qt", [("p", p), ("df", df)], False)


def tail_chisq(x, df):
    if "pchisq" not in _here()[0].builtins:
        raise _refusal("tail_chisq")
    return _distribution("pchisq", [("q", x), ("df", df)], True)


def matmul(a, b, reserved=False):
    """The product of two matrices of doubles, lists of columns, in the engine.  reserved: the caller has reserved it."""
    import array
    import _numpy
    rows, inner = len(a[0]) if a else 0, len(a)
    if any(len(c) != inner for c in b):
        raise NotSupported("the product of matrices that don't fit")
    if not (rows and inner and b):
        return [[0.0] * rows for _ in b]
    if any(None in c for m in (a, b) for c in m):
        raise NotSupported("the product of matrices with missing values")

    def held(columns, height):
        flat = array.array("d", [e for c in columns for e in c])
        return _numpy.frombuffer(flat.tobytes(), "float64").reshape((len(columns), height))
    with reserve(0 if reserved else rows * len(b), "double", (0 if reserved else rows * inner + inner * len(b), "list")):
        # (rows of the transposes: the product of the columns of b, as rows, and those of a)
        return _numpy.matmul(held(b, inner), held(a, rows)).tolist()


def qr_solve(columns, y):
    """(coefficients, residuals, rank, pivot) of the least-squares fit of y on these columns, by lm()'s Householder QR:
    coefficients in the order of the columns, None for one left out; pivot from 1."""
    from . import qr
    columns, y = _sized(columns), _sized(y, "double")
    # (the decomposition's columns, and the effects and residuals)
    with reserve(len(y), "double", ((len(columns) + 2) * len(y), "double")):
        q = qr.decompose(columns, len(y))
        effects = qr.qty(q, y)
        given = dict(zip(q.pivot, qr.coef(q, effects)))
        return [given[j + 1] for j in range(len(columns))], qr.residuals(q, effects), q.rank, q.pivot


# ---------------------------------------------------------------- random numbers

class rng:
    """The session's stream, each draw moving .Random.seed on."""

    @staticmethod
    def _drawn(draw):
        from .rng import _State
        seen, call = _here()
        state = _State(seen.rill, call)
        out = draw(state)
        state.put()
        return out

    @staticmethod
    def uniform():
        return rng._drawn(lambda state: state.unif())

    @staticmethod
    def uniforms(k):
        with reserve(k, "double"):
            return rng._drawn(lambda state: [state.unif() for _ in range(k)])

    @staticmethod
    def normal():
        return rng._drawn(lambda state: state.norm())

    @staticmethod
    def state():
        """.Random.seed's numbers, None where there is no seed yet."""
        held = _here()[0].globals.get(".Random.seed")
        return None if held is None else list(held.data)


def uniform(sess=None):
    return rng.uniform()


def uniforms(sess, k):
    return rng.uniforms(k)


def normal(sess=None):
    return rng.normal()


class drawing:
    """`with drawing(sess):` around many draws.  Each still moves the seed on by itself."""

    def __init__(self, sess=None):
        pass

    def __enter__(self):
        return self

    def __exit__(self, *error):
        return False


# ---------------------------------------------------------------- text

def deparse(expression):
    """An expression as R writes it, one string (its lines joined by newlines)."""
    from .fmt import deparse
    return deparse(expression, _scipen())


def deparse_lines(expression):
    from .fmt import deparse_lines
    return deparse_lines(expression, scipen=_scipen())


def deparse_name(expression):
    """The text of an argument's expression as a name: its first line."""
    return expression.name if isinstance(expression, Sym) else deparse_lines(expression)[0]


def show_call(call):
    """A call as one line, as the header of a message shows it."""
    from .fmt import deparse_call_line
    return deparse_call_line(call, _scipen())


def _scipen():
    return _RUNNING[-1][0].options["scipen"] if _RUNNING else None


# the longest text the host makes: a JavaScript engine's largest string (V8's, 2**29 - 24 characters)
LONGEST_TEXT = 2 ** 29 - 24


def _digits(n, texts=0):
    """The reservation for writing numbers with n digits, more than R's 22: the text and its copies while it is made
    (3 bytes a digit measured in the CLI's engine), and what `texts` of them keep, which end in no zeros (a double has
    767 digits at most)."""
    if not n or n <= 22:
        return mem.NOTHING
    if n > LONGEST_TEXT:
        import _memguard
        refused = _memguard.memory_guard("A text of %d digits" % n, n, LONGEST_TEXT, "one text", fixed=True)
        refused.r_bytes = n
        raise refused
    return reserve(0, "character", extra_bytes=4 * n + texts * min(n, 800))


def format_numbers(values, digits=7):
    """Numbers in their common form with this many significant digits, padded to one width."""
    from .fmt import format_real
    values = _sized(values, "double")
    with reserve(len(values), "character"), _digits(digits, len(values)):
        return format_real(list(values), digits, _scipen())


def format_common(values):
    """Numbers as text in their common form with 15 digits at most, not padded."""
    values = _sized(values, "double")
    with reserve(len(values), "character"):
        return [t.strip() for t in format_numbers(values, 15)]


def numbers_as_text(values, digits):
    """Each number for itself, with up to this many significant digits."""
    from .fmt import format_real
    values = _sized(values, "double")
    with reserve(len(values), "character"), _digits(digits, len(values)):
        return [str(v) if type(v) is int else format_real([v], digits, _scipen())[0] for v in values]


def format_pval(p, digits=7, eps=2.220446049250313e-16):
    given = [("pv", dbl(p)), ("digits", RVector("integer", [digits])), ("eps", dbl([eps]))]
    return _listed(_builtin("format.pval", given).data)


def formatted(x, n):
    """formatC(x, digits = n, width = 1)'s text."""
    return _builtin("formatC", [("x", dbl([x])), ("digits", RVector("integer", [n])),
                                ("width", RVector("integer", [1]))]).data[0]


def exact_decimal(x, n):
    """(digits, exponent): |x| rounded once to n significant digits, half to even, as d.ddd times 10**exponent."""
    if n > 1000:
        # (counted; few digits cost no reservation)
        with _digits(n):
            mantissa, exponent = ("%.*e" % (n - 1, abs(x))).split("e")
            return mantissa.replace(".", ""), int(exponent)
    mantissa, exponent = ("%.*e" % (n - 1, abs(x))).split("e")
    return mantissa.replace(".", ""), int(exponent)


significant_digits = exact_decimal


def fixed_digits(x, places):
    """The exact value rounded once to this many places, without exponent."""
    if places > 1000:
        # (and up to 309 digits before the point)
        with _digits(places + 309):
            return "%.*f" % (places, x)
    return "%.*f" % (places, x)


def display_width(text):
    from .fmt import width
    return width(text)


def column_widths(texts):
    texts = _sized(texts, "character")
    with reserve(len(texts), "integer"):
        return [display_width(t) for t in texts]


def make_names(names, unique=False):
    from .frames import make_name, make_unique
    names = _sized(names, "character")
    # (unique: each name again, and its places in a set and a dict)
    with reserve(len(names), "character", (len(names) if unique else 0, "character")):
        out = [make_name(n) for n in names]
        return make_unique(out) if unique else out


def unique_names(names, sep="."):
    if sep != ".":
        raise NotSupported("make.unique() with another separator")
    from .frames import make_unique
    names = _sized(names, "character")
    with reserve(len(names), "character"):
        return make_unique(list(names))


def print_value(sess, value, *more):
    from .base import print_value
    print_value(view(sess).rill, value, *more)


# ---------------------------------------------------------------- language objects

class _Shape(type):
    """A name for a shape Rill has: isinstance() tests the shape, a call makes one."""

    def __instancecheck__(cls, value):
        return cls.holds(value)

    def __call__(cls, *args, **more):
        return cls.make(*args, **more)


def _is_function_expression(value):
    return (isinstance(value, Lang) and isinstance(value.fn, Sym) and value.fn.name == "function"
            and len(value.args) > 1 and isinstance(value.args[0][1], Formals))


class Name(metaclass=_Shape):
    """Name(text): Rill's symbol, whose text is .name."""
    holds = staticmethod(lambda v: isinstance(v, Sym))
    make = staticmethod(sym)


class Call(metaclass=_Shape):
    """Call(function, args): Rill's Lang, whose function is .fn."""
    holds = staticmethod(lambda v: isinstance(v, Lang) and not _is_function_expression(v))

    @staticmethod
    def make(function, args, attrs=None):
        return Lang(function, list(args), attrs)


class Const(metaclass=_Shape):
    """Const(value): in Rill a constant stands in an expression as the value itself."""
    holds = staticmethod(lambda v: v is NULL or isinstance(v, (RVector, RList, RClosure, RBuiltin, REnv)))
    make = staticmethod(lambda value: value)


class FunctionExpr(metaclass=_Shape):
    """FunctionExpr(formals, body, source): Rill's call of `function`, whose first argument is Formals (.items) and
    whose second is the body.  Rill keeps no source text."""
    holds = staticmethod(_is_function_expression)

    @staticmethod
    def make(formals, body, source=None):
        return Lang(sym("function"), [(None, Formals(list(formals))), (None, body)])


def make_call(name, *arguments):
    """A call: name a text or a symbol; an argument an expression or a pair (name, expression)."""
    return Lang(sym(name) if isinstance(name, str) else name,
                [a if type(a) is tuple else (None, a) for a in arguments])


def parse(text):
    """The expressions in a text; raises ParseError."""
    from .parse import parse
    return parse(text)


def parse_text(sess, text):
    return parse(text)


# (eval.py's own import order: parse.py needs eval.py loaded first)
from .parse import ParseError  # noqa: E402


# ---------------------------------------------------------------- formulas and models

def tilde(lang):
    from .formula import tilde
    return tilde(lang)


def terms_formula(formula, keep_order=False, call=None, warn=None, data_names=None):
    from .formula import terms_formula
    return terms_formula(formula, keep_order, call, warn, data_names)


def variable_value(sess, expression, data=None):
    """The value of a formula's variable, the data frame's columns in front of the global variables."""
    from .models import _eval_variable
    columns = None if data is None or data is NULL else dict(zip(names_of(data), data.data))
    return _eval_variable(view(sess).rill, expression, columns)


def formula_frame(sess, formula, data=NULL, subset=None, na_action=None):
    """The variables of a formula as a data frame (model.frame())."""
    if subset is not None and subset is not NULL:
        raise NotSupported("a formula's variables with subset")
    given = [("formula", formula), ("data", NULL if data is None else data)]
    return _builtin("model.frame", given if na_action is None else given + [("na.action", na_action)])


class packages:
    """The registry of R's packages."""

    @staticmethod
    def known(name):
        from . import packages
        return name in packages.PACKAGES or name in packages.DEFAULT

    @staticmethod
    def attached():
        """search()'s names, in order."""
        from .packages import search
        seen, call = _here()
        return list(search(seen.rill, call, []).data)

    @staticmethod
    def attach(name):
        """Attached; the text it writes on attaching, "" for none."""
        from .library import attach
        return attach(_here()[0].rill, name)


class datasets:
    """The data sets Rill has."""

    @staticmethod
    def names():
        from .eval import FRAME_DATASETS
        from .data_index import SETS
        return sorted(FRAME_DATASETS | SETS)

    @staticmethod
    def load(name):
        """The data set as an R value, or None."""
        from .datasets import value
        return value(name)


def make_htest(statistic=NULL, parameter=NULL, p_value=NULL, conf_int=NULL, estimate=NULL, null_value=NULL,
               alternative=NULL, method=NULL, data_name=NULL):
    """A value of class "htest", of those given (values of R, or a text for the last three)."""
    given = (("statistic", statistic), ("parameter", parameter), ("p.value", p_value), ("conf.int", conf_int),
             ("estimate", estimate), ("null.value", null_value), ("alternative", alternative), ("method", method),
             ("data.name", data_name))
    held = [(n, chr_([v]) if isinstance(v, str) else v) for n, v in given if v is not NULL and v is not None]
    return RList([v for _, v in held], {"names": chr_([n for n, _ in held]), "class": chr_(["htest"])})


# ---------------------------------------------------------------- what refuses

def _refusal(name, part=None):
    return NotSupported("this call, which needs %s%s" % (name, " of the part %s" % part if part else ""))


# helper -> the part that writes it, or None for one nobody writes: Rill itself has to learn it first.  A helper is
# that part's own as soon as the part is joined and its joined.py has helper(name), which gives the Python object
LATER = {
    "solve_monotone": "roots", "find_root": "roots", "optimize_search": "roots", "minimize": "optim",
    "tail_tukey": "dist-ranks", "quantile_tukey": "dist-ranks", "wilcoxon_tail": "dist-ranks",
    "signrank_tail": "dist-ranks", "gamma_ratio": "dist-t", "beta_ratio": "dist-t", "transform": "fourier",
    "gradient": "calculus", "exponential": "random", "sample_places": "sample", "factor_lu": "linear",
    "svd_values": "decomp", "eigen_pairs": "decomp", "solve_qr": "decomp", "design_matrix": "formulas", "coef_table": "lm", "summary_value": "means",
    "summary_counts": "means", "summary_parts": "means", "str_number": "numbers", "match_pattern": "patterns",
    "text_width": "plots", "draw": "plots",
    "replace_part": "part-assign", "groups_of": "verbs", "with_groups": "verbs", "signal": "conditions",
    "with_muffled": "conditions", "Leave": "conditions", "new_target": "conditions", "text_to_date": "dates",
    "Expressions": "language", "new_connection": "files", "connection_of": "files", "curve_through": "interp",
    "rounded_complex": "rounding", "read_number": "conversion", "zone_rules": "datetimes",
    "compile_pattern": None, "matcher": None, "same": None,
    "pnorm_interval": "distributions", "pbinom_interval": "distributions", "ppois_interval": "distributions",
}


class _Later:
    """A helper of another part: that part's, or a refusal."""
    __slots__ = ("name", "part")

    def __init__(self, name, part):
        self.name, self.part = name, part

    def _found(self):
        helper = getattr(_module(self.part, self.name), "helper", None) if self.part in PARTS else None
        if helper is None:
            raise _refusal(self.name, self.part)
        return _fetched(self.name, lambda: helper(self.name))

    def __call__(self, *args, **more):
        return self._found()(*args, **more)

    def __getattr__(self, name):
        return getattr(self._found(), name)


def __getattr__(name):
    """A helper of LATER, imported from here by its name."""
    if name in LATER:
        return _Later(name, LATER[name])
    raise AttributeError(name)


def _no_file(sess, name, mode):
    raise NotSupported(Sentence("reading and writing files isn't available in R yet"))


class files:
    """The files a program may reach: none yet."""
    open = staticmethod(_no_file)


UNIT_SECONDS = {"secs": 1, "mins": 60, "hours": 3600, "days": 86400, "weeks": 604800}
