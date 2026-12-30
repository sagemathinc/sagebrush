"""probe: the code (joined.py says what for)."""
from ...adapt import (BASE_ENV, EMPTY, EMPTY_ENV, GLOBAL_ENV, NULL, Eval, Force, Jump, NotSupported, RError, RVector, Run,
                      assign, attr, binding, chr_, deparse, files, find_function, frame, int_, invisible, jump_target, lgl, make_call,
                      method_for, names_in, names_of, new_env, parent_of)


def _mine(sess):
    f = frame(sess)
    if f is None:
        raise RError("not in a function")
    return f


def _latest(targets):
    if not targets:
        raise RError("nowhere to jump to")
    return targets[-1]


def _text(value):
    return "<empty>" if value is EMPTY else deparse(value.expr) + ("!" if value.done else "")


def given(sess, call, args):
    """The caller's arguments as name=expression, "!" behind one that has been evaluated."""
    return chr_(["%s=%s" % (n or "", _text(v)) for n, v in _mine(sess).args])


def force_given(sess, call, args):
    f = _mine(sess)
    held = f.args
    for _, value in held:
        if value is not EMPTY:
            yield Force(value)
    held.clear()
    return int_([len(f.args)])


def same_args(sess, call, args):
    """Whether each formal is bound to the very object .args has."""
    f = _mine(sess)
    return lgl([any(v is binding(f.env, name) for _, v in f.args) for name in f.formals if name != "..."])


def call_shown(sess, call, args):
    shown = _mine(sess).call
    return NULL if shown is None else chr_([deparse(shown)])


def caller_call(sess, call, args):
    outer = _mine(sess).caller
    return NULL if outer is None else chr_([deparse(outer.call)])


def by_program(sess, call, args):
    return lgl([_mine(sess).by_program])


def note(sess, call, args):
    f = _mine(sess)
    was, f.note = f.note, "set"
    assert _mine(sess).note == "set" and _mine(sess) == f
    return NULL if was is None else chr_([was])


def run_noted(sess, call, args):
    f = yield Force(args[0][1])
    value = yield Run(f, args[1:], "noted", call)
    return value


def run_plain(sess, call, args):
    return (yield Run(args[0][1], args[1:]))


def running(sess, call, args):
    """The calls that run, the oldest first, "~" before one that Rill made."""
    shown = sess.running
    assert type(shown) is tuple and shown == sess.running
    return chr_([("" if f.by_program else "~") + ("-" if f.call is None else deparse(f.call)) for f in shown])


def calls_running(sess, call, args):
    """How many calls run; the innermost of them, for a call in its body, is frame(sess)."""
    shown = sess.running
    return int_([len(shown), sum(1 for f in shown if f == frame(sess)), sum(1 for f in shown if f.note == "set")])


def defaults(sess, call, args):
    """The formals of the innermost function as name=default, "-" for one without."""
    f = _mine(sess)
    assert [name for name, _ in f.formal_pairs] == f.formals
    f.formal_pairs.clear()
    return chr_(["%s=%s" % (name, "-" if d is EMPTY else deparse(d)) for name, d in f.formal_pairs])


def run_named(sess, call, args):
    return (yield Run(args[0][1], args[1:], None, call, "f"))


def run_named_plain(sess, call, args):
    return (yield Run(args[0][1], args[1:], name="f"))


def run_named_simple(sess, call, args):
    """The same in a function like R's primitives, which are no frame of their own."""
    return (yield from run_named(sess, call, args))


def solve_for(sess, call, args):
    """f at `at`, and an error of its own where that isn't a number."""
    value = yield Run(args[0][1], [(None, args[1][1])], None, call, "f")
    if not isinstance(value, RVector) or value.type != "double":
        raise RError("f gave no number", call)
    return value


def call_by(sess, call, args):
    return sess.apply(args[0][1], [])


# ---- leaving a frame

def leave(sess, f, passing):
    sess.out("<%s" % ("passing" if passing else "ending"))
    while f.on_exit:
        try:
            yield Eval(f.on_exit.pop(0), f.env)
        except Jump:
            sess.out(" jumped>\n")
            raise
    sess.out(">\n")


def leave_quietly(sess, f, passing):
    while f.on_exit:
        yield Eval(f.on_exit.pop(0), f.env)


def start_quiet(sess, call, args):
    sess.leave_frame = leave_quietly
    return invisible()


def start_leaving(sess, call, args):
    sess.leave_frame = leave
    return invisible()


def leave_checked(sess, f, passing):
    """The frame that is left is the current function's, in the exit code itself too."""
    now = frame(sess)
    sess.out("left %s, in %s\n" % (deparse(f.call), "none" if now is None else deparse(now.call)))
    yield from leave_quietly(sess, f, passing)


def start_checked(sess, call, args):
    sess.leave_frame = leave_checked
    return invisible()


def stop_leaving(sess, call, args):
    sess.leave_frame = None
    return invisible()


def leaving(sess, call, args):
    f = _mine(sess)
    f.on_exit = (f.on_exit or []) + [args[0][1].expr]
    return invisible()


def escape(sess, call, args):
    sess.handlers.append(jump_target())
    try:
        return (yield Force(args[0][1]))
    finally:
        sess.handlers.pop()


def escape_now(sess, call, args):
    """escape() of a function that is no generator, and asks for the value at once."""
    sess.handlers.append(jump_target())
    try:
        return args[0][1].value()
    finally:
        sess.handlers.pop()


def stop_here(sess, call, args):
    """An error in the name of the program's function that called it, as stop() raises one."""
    raise RError(args[0][1].data[0], _mine(sess).call)


def escape_apply(sess, call, args):
    """f called at once in a generator's first step, where a jump to its target may come."""
    sess.handlers.append(jump_target())
    try:
        value = sess.apply(args[0][1], [])
    finally:
        sess.handlers.pop()
    return (yield Force(value))


def print_probed(sess, call, args):
    """Calls the program's function hook()."""
    return (yield Run(find_function(sess, "hook"), []))


def escape_caught(sess, call, args):
    target = jump_target()
    sess.handlers.append(target)
    try:
        return (yield Force(args[0][1]))
    except Jump as jump:
        if jump.target is not target:
            raise
        return (yield Eval(make_call("c", chr_(["caught"]), jump.value), GLOBAL_ENV))
    finally:
        sess.handlers.pop()
        sess.late = [target]


def leap(sess, call, args):
    raise Jump(_latest(sess.handlers), args[0][1])


def leap_late(sess, call, args):
    raise Jump(_latest(getattr(sess, "late", None)), args[0][1])


def last_of(sess, call, args):
    try:
        value = yield Force(args[0][1])
    except Jump:
        yield Force(args[1][1])
        raise
    yield Force(args[1][1])
    return value


def keep_target(sess, call, args):
    """A target of a call that isn't a generator's, over as soon as it has been made."""
    sess.late = [jump_target()]
    return invisible()


# ---- return(), break and next through a part: it may do its last work, and has to let them go on

def plain(sess, call, args):
    return (yield Force(args[0][1]))


def at_once(sess, call, args):
    """The same without a yield, outside the evaluator's loop."""
    return args[0][1].value()


def lose(sess, call, args):
    """A mistake: the jump ends here, and the call has a value."""
    try:
        return (yield Force(args[0][1]))
    except Jump:
        return chr_(["lost"])


def lose_closing(sess, call, args):
    """The same mistake, in a part that asks for something more, with its last work in finally."""
    try:
        yield Force(args[0][1])
    except Jump:
        yield Eval(make_call("c", lgl([True])), GLOBAL_ENV)
    finally:
        sess.out("closed ")
    return chr_(["lost"])


def lose_at_once(sess, call, args):
    try:
        return args[0][1].value()
    except Jump:
        return chr_(["lost"])


def other_way_out(sess, call, args):
    """An error in place of the jump: no value, so no mistake."""
    try:
        return (yield Force(args[0][1]))
    except Jump:
        raise RError("no way out", call)


# ---- where a function was called

def called_from(sess, call, args):
    """The variable `who` of the environment n calls further out, as parent.frame(n) would find it."""
    at = frame(sess)
    for _ in range(int(args[0][1].data[0])):
        if at is None:
            break
        if not at.by_program:
            raise NotSupported("the place of a call that Rill made")
        at = at.caller
    return binding(GLOBAL_ENV if at is None else at.env, "who")


# ---- what else a part is given

def in_order(sess, call, args):
    return chr_(["%s=%s" % (name, _text(v)) for name, v in args])


def with_return(sess, call, args):
    """expr in the global environment; own: whether a return() in it ends only it."""
    held = dict(args)
    return (yield Eval(held["expr"].expr, frame(sess).env, held["own"].value().data[0]))


def is_done(sess, call, args):
    return lgl([args[0][1].done])


def its_env(sess, call, args):
    return lgl([args[0][1].env is GLOBAL_ENV])


def sizes(sess, call, args):
    return attr(args[0][1], "dim")


def kept_frame(sess, call, args):
    """A Frame a part has kept, asked for its arguments or note, now or once its call has ended."""
    what = args[0][1].data[0]
    if what == "keep":
        sess.kept = _mine(sess)
        return invisible()
    if getattr(sess, "kept", None) is None:
        raise RError("no frame is kept")
    if what == "note":
        return lgl([sess.kept.note is None])
    if what == "set":
        sess.kept.note = 1
        return invisible()
    return int_([len(sess.kept.args)])


def probed(sess, call, args):
    return chr_(["a", "b"], {"class": chr_(["probed"])})


def summary_probed(sess, call, args):
    return chr_(["%s=%d" % (name, len(v.data)) for name, v in args])


# (a method that asks for the arguments of the function it is called in; not in names.py, but in one test's own)
summary_data_frame = given


def hand_on(sess, call, args):
    """f called with x's value and with `late`, which hasn't been evaluated."""
    held = dict(args)
    sess.late_one = held["late"]
    return (yield Run(held["f"], [("x", held["x"]), ("late", held["late"])]))


def handed(sess, call, args):
    """Whether hand_on()'s own Promise is among the arguments kept for the running function."""
    return lgl([any(v is sess.late_one for _, v in _mine(sess).args)])


def keep_checking(sess, call, args):
    return args[0][1]


def leap_kept(sess, call, args):
    from .joined import KEPT
    raise Jump(KEPT[-1], NULL)


# ---- what the check of a method sees

def kinds(sess, call, args):
    return chr_(["own"])


literal = kinds


def kinds_lazy(sess, call, args):
    """Hands the values of its arguments to the method of kinds()."""
    values = []
    for name, p in args:
        values.append((name, (yield Force(p))))
    return method_for(sess, "kinds", dict(values)["x"])(sess, call, values)


def kinds_probed(sess, call, args):
    from .joined import SEEN
    return chr_(list(SEEN))


def literal_probed(sess, call, args):
    return dict(args)["beta"]


def kinds_set(sess, call, args):
    return args[0][1]


kinds_set_probed = kinds_probed


# ---- errors at a yield

def caught(sess, call, args):
    """expr's value, or the message of the error it ended in."""
    try:
        return (yield Force(args[0][1]))
    except RError as err:
        return chr_(["caught " + err.message])


def caught_other(sess, call, args):
    """Another error in place of expr's."""
    message = yield Force(args[1][1])
    if not isinstance(message, RVector) or message.type != "character" or not message.data:
        raise RError("the message isn't text", call)
    try:
        return (yield Force(args[0][1]))
    except RError as err:
        raise RError(message.data[0] + err.message, call)


def caught_then(sess, call, args):
    """then's value where expr ends in an error."""
    try:
        return (yield Force(args[0][1]))
    except RError:
        return (yield Force(args[1][1]))


def caught_again(sess, call, args):
    """expr's error again, once then has been evaluated."""
    try:
        return (yield Force(args[0][1]))
    except RError:
        yield Force(args[1][1])
        raise


def closing(sess, call, args):
    try:
        return (yield Force(args[0][1]))
    except RError:
        sess.out("error ")
        raise
    finally:
        sess.out("closed ")


def seen_replaced(sess, call, args):
    """seen(x) <- f: x is f's value, or the message of its error.  (A replacement runs outside the evaluator's loop.)"""
    try:
        return (yield Run(args[1][1], []))
    except RError as err:
        return chr_(["seen " + err.message])


# ---- the search path

def path_labels(sess, call, args):
    return chr_([place.label for place in sess.path])


def put_on(sess, call, args):
    held = dict(args)
    place = new_env(BASE_ENV)
    place.label = held["name"].data[0]
    for name, value in zip(names_of(held["what"]) or [], held["what"].data):
        assign(place, name, value)
    sess.path.insert(int(held["pos"].data[0]) - 2 if "pos" in held else 0, place)
    return invisible()


def _place(sess, label):
    for place in sess.path:
        if place.label == label:
            return place
    raise RError("nothing of that name on the search path")


def take_off(sess, call, args):
    sess.path.remove(_place(sess, args[0][1].data[0]))
    return invisible()


def put_made(sess, call, args):
    """An environment whose enclosure was the global one, put first on the path: the environment itself."""
    place = new_env()
    place.label = args[0][1].data[0]
    sess.path.insert(0, place)
    return place


def first_on(sess, call, args):
    return sess.path[0]


def first_off(sess, call, args):
    return sess.path.pop(0)


def parent_label(sess, call, args):
    around = parent_of(args[0][1])
    return chr_([around.label or ("global" if around is GLOBAL_ENV else "base" if around is BASE_ENV else "none")])


def path_set(sess, call, args):
    assign(_place(sess, args[0][1].data[0]), args[1][1].data[0], args[2][1])
    return invisible()


def path_bad(sess, call, args):
    """Changes that are refused, each from the list as it was."""
    was = list(sess.path)
    how = args[0][1].data[0]
    if how == "own out":
        change = lambda: sess.path.pop()
    elif how == "clear":
        change = lambda: sess.path.clear()
    elif how == "turned":
        change = lambda: sess.path.reverse()
    elif how == "no label":
        change = lambda: sess.path.append(new_env(BASE_ENV))
    elif how == "twice":
        change = lambda: sess.path.extend([sess.path[0]])
    elif how == "global":
        change = lambda: sess.path.insert(0, GLOBAL_ENV)
    else:
        change = lambda: sess.path.insert(0, 1)
    try:
        change()
    except NotSupported as e:
        assert was == list(sess.path)
        return chr_([e.what])


def parents(sess, call, args):
    """From the global environment on, each environment's parent."""
    out, env = [], GLOBAL_ENV
    while env is not BASE_ENV:
        env = parent_of(env)
        out.append(env.label or "base")
    return chr_(out)


def path_renewed(sess, call, args):
    """The path as a whole, set to itself without its first entry."""
    sess.path = sess.path[1:]
    return invisible()


def beyond_base(sess, call, args):
    return lgl([parent_of(BASE_ENV) is EMPTY_ENV])


def seen_on(sess, call, args):
    """What binding() and names_in() say of an entry of the path."""
    place = _place(sess, args[0][1].data[0])
    found = binding(place, args[1][1].data[0])
    try:
        count = len(names_in(place))
    except NotSupported:
        count = None
    return chr_(["nothing" if found is None else "found", "names refused" if count is None else str(count)])


def open_file(sess, call, args):
    return files.open(sess, args[0][1].data[0], args[1][1].data[0])


def read_clock(sess, call, args):
    return sess.clock()
