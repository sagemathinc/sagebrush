"""Background work: backgroundPool, parfeval, parfevalOnAll, futures (fetchOutputs, fetchNext, wait, cancel, afterEach,
afterAll) and data queues (parallel.pool.DataQueue, PollableDataQueue).

Sagebrush runs one thing at a time. The pool's one worker (NumWorkers is 1 without Parallel Computing Toolbox,
backgroundPool's page) starts a background function when it is free: inside parfeval's call, or, while another one runs,
at the first call after its turn has come that has to do with futures, queues or waiting (_begin), or asks for the time
or for a file (_ASKS), so a loop that waits for a queued function's file ends; one that is cancelled before has done
nothing. It then runs to its end at once, but on a clock of its own: the time the function took and the
pauses it made put its end, and what it sent, or took from a queue, is dated the same way. The program's own clock leaves the function's time out, so a future is 'queued', 'running' and 'finished' as if both had run
side by side, and waiting moves the clock on. pause, which returns at once here, moves the clocks too. The callbacks of
afterEach and afterAll run where a MATLAB session handles them: while it waits or pauses, at drawnow, and at the end of the
program or cell.

What only two things running at once can do is refused: a background function waiting for data that isn't there yet, and
reading data that a background function, run to its end already, takes at a later time.

Rules: the public pages of the functions named above (MathWorks, R2026b). "Not stated" marks what they leave open."""

import io as _io
import sys as _sys
import time as _time

import numpy as np

import _matlab as _m
from _matlab import Cell, Char, MException, NOVAL, Str, ValueObj, _err, _text
from _matlab_fn import bi, bs, loaded, overload

_INF = float("inf")


# ------------------------------------------------------------------ the clocks


class _Stop(BaseException):
    """ends a background function from inside, past the program's own try: why None, a pause that never ends; else what
    Sagebrush refuses"""

    def __init__(self, why=None):
        BaseException.__init__(self, why)
        self.why = why


class _Run:
    """a background function while it runs"""

    def __init__(self, task):
        self.task, self.real, self.paused = task, _time.time(), 0.0

    def offset(self):
        return max(0.0, _time.time() - self.real) + self.paused


class _State:
    def __init__(self):
        self.skew = 0.0  # the program's clock less the real one
        self.run = None  # the background function that runs now
        self.queue = []  # the pool's tasks, in the order given, without those that ended before the program's time
        self.waiting = []  # those of them that have not begun, and were not cancelled
        self.free = 0.0  # when the worker is free
        self.afters = []  # the futures of afterEach and afterAll with work to come
        self.listened = []  # the data queues with listeners
        self.sent = []  # the queues a background function has sent to, read or closed
        self.nextid = 0
        self.gen = 0  # changes whenever the end of a future does
        # (the worker's own globals, persistent variables and random stream)
        self.globals, self.persistents, self.rng = {}, {}, None
        self.pausing = None  # (its own pause('on') or pause('off'), None before it has said one)


_S = _State()


def _clock():
    return _time.time() + _S.skew


def _now():
    """the time where the code runs: the worker's in a background function, else the program's"""
    r = _S.run
    if r is None:
        _begin()
        return _clock()
    return r.task.start + r.offset()


def _to(t):
    """the program's clock moved on to t"""
    d = t - _clock()
    if d > 0:
        _S.skew += d


def _coming():
    """when the next task begins, as far as is known: inf if there is none, or if the one before it never ends"""
    return max(_S.free, _S.waiting[0].created) if _S.waiting else _INF


def _begin():
    """runs the tasks whose turn has come by the program's time, each on the clock from its start on"""
    while _S.waiting and _S.run is None and _coming() <= _clock():
        t = _S.waiting[0]
        t.start = _coming()
        del _S.waiting[0]
        try:
            _execute(t, True)
        except BaseException:
            if not t.errors:
                t.errors = [MException("", "The function was interrupted.")]
            raise
        finally:
            _S.free = t.end()
            _S.gen += 1


def _undo(tasks, since):
    """what these tasks sent, took from queues and closed after this time has not happened"""
    for q in _S.sent:
        late = [e for e in q.taken if e[0] in tasks and _at(e) > since]
        q.taken = [e for e in q.taken if not (e[0] in tasks and _at(e) > since)]
        q.inbox = [m for m in q.inbox + [e[2] for e in late] if m[0] not in tasks or _at(m) <= since]
        q.inbox.sort(key=_at)
        if q.closed is not None and q.closed[0] in tasks and _at(q.closed) > since:
            q.closed = None


# ------------------------------------------------------------------ futures

_KINDS = ("parallel.FevalFuture", "parallel.FevalOnAllFuture", "parallel.AfterEachFuture", "parallel.AfterAllFuture")


class _Task:
    """what one future stands for; every array holding the future shares it"""

    def __init__(self, kind, fcn=None, args=(), n=0, live=True):
        self.kind, self.fcn, self.args, self.n, self.live = kind, fcn, args, n, live
        if live:
            _S.nextid += 1
            self.id = _S.nextid
        self.created = _now()
        self.start = None  # when it started, and how long it took (inf: it never ends)
        self.took = 0.0
        self.cancelled = None  # when it was cancelled
        self.out, self.errors, self.diary, self.read = [], [], "", False
        # afterEach and afterAll: the futures they follow, those still to handle, whether fcn gets the future, the end
        self.sources, self.todo, self.passed, self.ended = [], [], False, None

    def end(self):
        if self.cancelled is not None:
            return self.cancelled
        if self.sources is not None and self.kind in _KINDS[2:]:
            return _INF if self.ended is None else self.ended
        return _INF if self.start is None else self.start + self.took

    def state(self):
        if not self.live:
            return "unavailable"
        t = _now()
        if self.end() <= t:
            return "finished"
        return "queued" if self.start is None or self.start > t else "running"

    def error(self):
        """the first error, or None: only of a future that has finished"""
        return self.errors[0] if self.errors else None


def _nofuture(what):
    return _err("%s: a future that was only preallocated (its State is 'unavailable') never runs. Assign one from parfeval first." % what)


class Future(ValueObj):
    """an array of futures. Copies share the tasks, as MATLAB's handles do"""
    __slots__ = ("a", "shape")

    def __init__(self, tasks, shape):
        a = np.empty(len(tasks), dtype=object)
        for k, t in enumerate(tasks):
            a[k] = t
        self.a, self.shape = a, _m._canon_dims(shape)

    @property
    def mclass(self):
        kinds = set(t.kind for t in self.a)
        return kinds.pop() if len(kinds) == 1 else "parallel.Future"

    @property
    def fill(self):
        return _Task("parallel.Future", live=False)

    def _like(self, items, shape):
        return Future(list(items), shape)

    def copy(self):
        return Future(list(self.a), self.shape)

    def convert(self, v):
        if type(v) is Future:
            return v
        raise _err("Conversion to parallel.Future from %s is not possible." % _m.class_(v), "MATLAB:invalidConversion")

    def equal(self, other, nan_equal):
        return type(other) is Future and self.shape == other.shape and all(x is y for x, y in zip(self.a, other.a))

    def operator(self, name, a, b):
        if name not in ("eq", "ne") or type(a) is not Future or type(b) is not Future:
            raise _err("Operator '%s' is not supported for operands of type '%s'." % (name, self.mclass), "MATLAB:UndefinedFunction")
        x, y = list(a.a), list(b.a)
        if len(y) == 1:
            y, shape = y * len(x), a.shape
        elif len(x) == 1:
            x, shape = x * len(y), b.shape
        elif a.shape != b.shape:
            raise _err("Arrays have incompatible sizes for this operation.", "MATLAB:sizeDimensionsMustMatch")
        else:
            shape = a.shape
        same = [(p is q) == (name == "eq") for p, q in zip(x, y)]
        return _m._box(np.array(same, dtype=bool).reshape(_m._stored(shape)))

    def getprops(self, name):
        """F.name: a list, one value a future"""
        return [_prop(t, name) for t in self.a]

    def getprop(self, name):
        if len(self.a) != 1:
            _m._one_base(len(self.a), "f")
            raise _err("Expected one output from a curly brace or dot indexing expression, but there were 0 results.")
        return _prop(self.a[0], name)

    def setprop(self, name, v):
        raise _err("Setting the '%s' property of a future is not allowed: it is read-only." % name, "MATLAB:class:SetProhibited")

    def brief(self, in_cell):
        s = "%s %s" % ("x".join("%d" % d for d in self.shape), self.mclass)
        return s if in_cell else "[%s]" % s

    def blocks(self):
        name = self.mclass.split(".")[-1]
        if len(self.a) != 1:
            return ["  %s %s array" % (_m._dimstr(self.shape), name)], [], False
        t = self.a[0]
        if not t.live:
            return ["  %s with properties:" % name], ["    State: unavailable"], True
        return ["  %s with properties:" % name], [_lines([
            ("ID", "%d" % t.id),
            ("Function", _m.func2str_text(t.fcn)),
            ("CreateDateTime", _when(t.created).elem_text()),
            ("StartDateTime", _when(_started(t)).elem_text() if _started(t) is not None else ""),
            ("RunningDuration", _duration(_running(t)).elem_text()),
            ("State", t.state()),
            ("Error", t.error().message if t.error() is not None and t.state() == "finished" else "none")])], True


_m._DATE_CLASSES += ["parallel.Future"] + list(_KINDS)  # (reshape, permute: by elements)


def _lines(pairs):
    w = max(len(k) for k, _ in pairs)
    return "\n".join("    %s: %s" % (k.rjust(w), v) for k, v in pairs)


def _when(t):
    """a clock's time as a datetime; None: an empty one"""
    import _matlab_datetime as d
    if t is None:
        return d.Datetime(np.zeros(0), (0, 0))
    return d.Datetime(d._now(0.0, None, False).a + (t - _time.time()) * 1000.0, (1, 1))


def _duration(s):
    import _matlab_datetime as d
    return d.Duration(np.array([s * 1000.0]), (1, 1))


def _started(t):
    return t.start if t.start is not None and t.start <= _now() else None


def _running(t):
    s = _started(t)
    return 0.0 if s is None else max(0.0, min(t.end(), _now()) - s)


def _cells(vals, column=False):
    n = len(vals)
    return Cell(list(vals), (n, 1) if column else (1, n) if n else (0, 0))


def _prop(t, name):
    """one future's property (parallel.Future's page)"""
    if name == "State":
        if t.kind in _KINDS[2:]:
            _pump()
        return Char(t.state())
    known = ("CreateDateTime", "Diary", "Error", "FinishDateTime", "Function", "ID", "InputArguments", "NumOutputArguments",
             "OutputArguments", "Parent", "Read", "RunningDuration", "StartDateTime")
    if name not in known or name == "Diary" and t.kind in _KINDS[2:] or name in ("Read", "Parent") and t.kind != _KINDS[0]:
        raise _err("Unrecognized method, property, or field '%s' for class '%s'." % (name, t.kind), "MATLAB:noSuchMethodOrField")
    if not t.live:
        raise _nofuture(name)
    done = t.state() == "finished"
    if name == "CreateDateTime":
        return _when(t.created)
    if name == "StartDateTime":
        return _when(_started(t))
    if name == "FinishDateTime":
        return _when(t.end() if done else None)
    if name == "RunningDuration":
        return _duration(_running(t))
    if name == "Function":
        return t.fcn
    if name == "ID":
        return float(t.id)
    if name == "InputArguments":
        return _cells([_m.cp(v) for v in t.args])
    if name == "NumOutputArguments":
        return float(t.n)
    if name == "OutputArguments":
        if t.kind == _KINDS[2]:
            raise _err("OutputArguments of afterEach's future is not supported in Sagebrush: its page doesn't say how the runs' outputs are arranged.")
        return _cells([_m.cp(v) for v in t.out] if done and not t.errors else [])
    if name == "Read":
        return t.read
    if name == "Parent":
        raise _err("Parent is not available: the background pool is a thread-based environment.")
    if name == "Diary":
        if not done:
            raise _err("Diary of a function that is still running is not supported in Sagebrush: wait for it first.")
        return Char(t.diary) if t.kind == _KINDS[0] else _cells([Char(t.diary)])
    # Error
    if t.kind in (_KINDS[0], _KINDS[3]):
        return t.errors[0] if done and t.errors else _m._empty_double()
    if not done or not t.errors:
        return Cell([], (0, 0))
    if t.kind == _KINDS[2] and t.cancelled is None and (len(t.errors) != len(t.sources) or t.failed):
        # (Future's page: a cell for each run that failed; afterEach's page: one for each future, whatever the others hold)
        raise _err("Error of afterEach's future is not supported in Sagebrush when only some of the futures failed, or the callback itself did: "
                   "its documentation gives two answers. The first error is: %s" % t.errors[0].message)
    return _cells(t.errors)


# ------------------------------------------------------------------ data queues


class _Queue(ValueObj):
    """a data queue: a handle, so a copy is the queue itself"""
    __slots__ = ("inbox", "taken", "listeners", "maker", "any", "closed", "shape")
    pollable = False

    def __init__(self, anyone=False):
        self.inbox = []  # [the task that sent it, or None; the time, from the task's start; the data], oldest first
        self.taken = []  # [the task that took it, the time, likewise, the item of inbox], for those that may still be undone
        self.listeners = []
        self.maker = _S.run is not None  # (made in a background function)
        self.any = anyone
        self.closed = None  # (likewise: the task, or None, and the time)
        self.shape = (1, 1)

    def copy(self):
        return self

    def equal(self, other, nan_equal):
        return self is other

    def operator(self, name, a, b):
        if name in ("eq", "ne"):
            return (a is b) == (name == "eq")
        raise _err("Operator '%s' is not supported for operands of type '%s'." % (name, self.mclass), "MATLAB:UndefinedFunction")

    def _only(self, *args):
        raise _err("Arrays of data queues are not supported in Sagebrush: use a cell array.")

    join = _only
    set_paren = _only

    def paren(self, args):
        pos, _ = _m._positions((1, 1), args)
        if pos.size != 1:
            self._only()
        return self

    def mine(self):
        return self.any or self.maker == (_S.run is not None)

    def is_closed(self):
        return self.closed is not None and _at(self.closed) <= _now()

    def due(self):
        """how many items have arrived"""
        t = _now()
        n = 0
        for m in self.inbox:
            if _at(m) > t:
                break
            n += 1
        return n

    def awaited(self):
        """the items that a background function takes from now on: for the program's clock they are still to come, or here"""
        t = _clock()
        self.taken = [e for e in self.taken if _at(e) > t]
        return [e[2] for e in self.taken if _at(e) > _at(e[2])]

    def here(self):
        """how many of these the program would find in the queue now"""
        return len([m for m in self.awaited() if _at(m) <= _clock()]) if _S.run is None else 0

    def put(self, data):
        r = _S.run
        self.inbox.append([None, _clock(), data] if r is None else [r.task, r.offset(), data])
        k = len(self.inbox) - 1
        if k and _at(self.inbox[k - 1]) > _at(self.inbox[k]):
            self.inbox.sort(key=_at)

    def setprop(self, name, v):
        raise _err("Setting the '%s' property of a data queue is not allowed: it is read-only." % name, "MATLAB:class:SetProhibited")

    def props(self):
        out = [("QueueLength", float(self.due() + self.here()) if self.mine() else 0.0)]
        return out + [("IsClosed", self.is_closed())] if self.pollable else out

    def getprop(self, name):
        for k, v in self.props():
            if k == name:
                return v
        raise _err("Unrecognized method, property, or field '%s' for class '%s'." % (name, self.mclass), "MATLAB:noSuchMethodOrField")

    def brief(self, in_cell):
        s = "1×1 %s" % self.mclass
        return s if in_cell else "[%s]" % s

    def blocks(self):
        return ["  %s with properties:" % self.mclass.split(".")[-1]], [_lines([(k, "%d" % v) for k, v in self.props()])], True


def _at(m):
    """when an item of a queue was sent"""
    return m[1] if m[0] is None else m[0].start + m[1]


class DataQueue(_Queue):
    __slots__ = ()
    mclass = "parallel.pool.DataQueue"
    methods = ("afterEach", "send")


class PollableDataQueue(_Queue):
    __slots__ = ()
    mclass = "parallel.pool.PollableDataQueue"
    methods = ("poll", "send", "close")
    pollable = True


class Listener(ValueObj):
    """what afterEach(q, fcn) returns: delete stops the callback"""
    __slots__ = ("queue", "fcn", "shape")
    mclass = "event.listener"
    methods = ("delete", "isvalid")

    def __init__(self, queue, fcn):
        self.queue, self.fcn, self.shape = queue, fcn, (1, 1)

    def copy(self):
        return self

    def equal(self, other, nan_equal):
        return self is other

    def join(self, vals, dim):
        raise _err("Arrays of listeners are not supported in Sagebrush: use a cell array.")

    def getprop(self, name):
        raise _err("The listener's property '%s' is not supported in Sagebrush." % name)

    def setprop(self, name, v):
        raise _err("The listener's property '%s' is not supported in Sagebrush." % name)

    def brief(self, in_cell):
        return "1×1 listener" if in_cell else "[1×1 listener]"

    def blocks(self):
        return ["  listener for a data queue%s" % ("" if self.queue is not None else " (deleted)")], [], True


# ------------------------------------------------------------------ what happens while the program waits


def _next():
    """(time, what to do) of the first callback to come, or None"""
    best = None
    for q in _S.listened:
        if q.inbox:
            t = _at(q.inbox[0])
            if best is None or t < best[0]:
                best = (t, q)
    for b in _S.afters:
        if b.gen != _S.gen:
            # (the next to handle last)
            b.gen = _S.gen
            b.todo.sort(key=lambda x: -x.end())
        t = max(b.created, b.todo[0 if b.kind == _KINDS[3] else -1].end())
        if best is None or t < best[0]:
            best = (t, b)
    return best


def _fire(event):
    what = event[1]
    if isinstance(what, _Queue):
        _deliver(what, what.inbox.pop(0)[2])
    else:
        _follow(what)


def _deliver(q, data):
    for h in list(q.listeners):
        if h.queue is not None:
            h.fcn.call(0, [_m.cp(data)])


def _pump():
    """the callbacks that are due"""
    if _S.run is not None:
        return
    while True:
        _begin()
        e = _next()
        if e is None or e[0] > _clock():
            return
        _fire(e)


def _until(done, coming, limit, who):
    """the program waits until done(), its callbacks running meanwhile: whether that came before the time limit.
    coming(): when what it waits for happens, inf if nobody knows"""
    while not done():
        if _S.run is not None:
            raise _Stop("a background function that waits for another one is not supported: Sagebrush runs one thing at a time.")
        e = _next()
        t = coming()
        if e is not None and e[0] <= t:
            t = e[0]
        else:
            e = None
        if _coming() < t:
            # (another task first: only when it has run is it known when it ends, and what it sends)
            t, e = _coming(), None
        if t > limit:
            _to(limit)
            return False
        if t == _INF:
            raise _err("%s would wait forever: what it waits for never ends, or never comes." % who)
        _to(t)
        if e is not None:
            _fire(e)
        _begin()
    return True


def _idle():
    """the end of the program or of a cell: the session is idle, and every task and callback still to come runs"""
    while True:
        _begin()
        e = _next()
        if e is not None and e[0] <= _coming():
            if e[0] == _INF:
                return
            _to(e[0])
            _fire(e)
        elif _coming() == _INF:
            return
        else:
            _to(_coming())


_hooked = [False]
# (what asks the world outside the program something: beside exist and load, which are given the workspace)
_ASKS = ("isfile", "isfolder", "dir", "fopen", "fileread", "tic", "toc", "clock", "cputime", "now", "datetime")


def _hook():
    """pause, drawnow, the end of a program and a new session, from the first use on"""
    if _hooked[0]:
        return
    _hooked[0] = True
    end, fresh = _m.end_program, _m.fresh_session

    def end_program():
        # (after an error the callbacks still to come are left to the next cell)
        if _sys._getframe(1).f_code.co_name not in ("report", "report_cell"):
            _idle()
        end()

    def fresh_session():
        _S.__init__()
        fresh()

    _m.end_program, _m.fresh_session = end_program, fresh_session

    def before(name, f):
        b = loaded(name)
        old = _m.Builtin(b.f, b.name, (b.lo, b.hi))

        def g(nargout, *args):
            f(args)
            return old.call(nargout, args)
        g.__doc__ = b.f.__doc__
        for k in ("_takes_sparse", "_expanding", "_versions"):
            if hasattr(b.f, k):
                setattr(g, k, getattr(b.f, k))
        b.f, b.lo, b.hi = g, 0, None

    before("pause", _pause)
    before("drawnow", lambda args: _pump())
    for name in _ASKS:
        before(name, lambda args: _begin())
    ws_call = _m._ws_call

    def _ws_call(name, *args):
        if name in ("exist", "load"):
            _begin()
        return ws_call(name, *args)
    _m._ws_call = _ws_call


_UNSAID = ("whether pause('off') in the program holds for a background function's pause too is not documented: call pause('on') or "
           "pause('off') in the function itself.")


def _session():
    """pause's own file (_hook has loaded it)"""
    from _matlab_fn import system_session
    return system_session


def _pause(args):
    s = None
    if args and not _m._istext(args[0]) and _m._isnumlike(args[0]) and _m._numel(args[0]) == 1:
        s = float(_m._scalar(args[0]))
        if not s >= 0:
            return
    elif args:
        if _S.run is not None and _m._istext(args[0]):
            how = (_text(args[0]) or "").lower()
            if how == "query" and _S.pausing is None and not _session().pausing():
                raise _Stop(_UNSAID)
            if how in ("on", "off"):
                _S.pausing = how
        return
    if not _session().pausing():
        # (pause's page: the request is ignored, so no time passes)
        if _S.run is not None and _S.pausing is None:
            raise _Stop(_UNSAID)
        return
    if _S.run is not None:
        if s == _INF:
            raise _Stop()
        _S.run.paused += s or 0.0
    elif s is None or s == _INF:
        # (until a key is pressed, which nobody does here: all that is to come)
        _idle()
    else:
        limit = _clock() + s
        _until(lambda: False, lambda: _INF, limit, "pause")


# ------------------------------------------------------------------ running a function


def _outputs(fcn, args, n):
    """fcn's n outputs, as a list"""
    r = fcn.call(n, list(args))
    if n == 0:
        return []
    if n == 1:
        if type(r) is list:
            r = r[0] if r else NOVAL
        if r is NOVAL or r is None:
            raise _err("Too many output arguments.", "MATLAB:TooManyOutputs")
        return [_m.cp(r)]
    if type(r) is not list or len(r) < n or any(x is NOVAL for x in r[:n]):
        raise _err("Too many output arguments.", "MATLAB:TooManyOutputs")
    return [_m.cp(x) for x in r[:n]]


def _sendable(v, what, seen=None):
    """a value another session gets a copy of: refused where Sagebrush would hand over the object itself"""
    seen = set() if seen is None else seen
    t = type(v)
    if t in (float, bool, complex, str, int, np.ndarray, Char, Str) or v is None or id(v) in seen:
        return
    seen.add(id(v))
    if isinstance(v, _m.HandleObj) and not getattr(v, "_value_class", False) or t is _m.HandleArr:
        raise _err("%s: a handle object (%s) can't be given to the background in Sagebrush, where it would be shared, not copied." % (what, _m.class_(v)))
    if t is Future:
        raise _err("%s: futures belong to the session that made them." % what)
    if t is Cell or t is _m.ObjArr:
        for x in v.a:
            _sendable(x, what, seen)
    elif t is _m.Struct:
        for d in v.a:
            for x in d.values():
                _sendable(x, what, seen)
    elif t is _m.Obj:
        for x in v.props.values():
            _sendable(x, what, seen)
    elif t is _m.Anon:
        for x in (v.f.__kwdefaults__ or {}).values():
            _sendable(x, what, seen)


def _calls_watched():
    """while a background function runs, a call of a nested function that was made before it stops it: it shares the
    variables of the function around it, which MATLAB's background gets a copy of. Returns what ends this"""
    F = _m.Function
    init, call = F.__init__, F.call
    made = set()

    def new(self, *args, **kw):
        init(self, *args, **kw)
        made.add(self)

    def watched(self, nargout, args):
        if self.f.__name__.startswith("_nf_") and self not in made:
            raise _Stop("a nested function (%s) of the program can't run in the background: it would change the variables it shares "
                        "with the function around it. Use a local function, and pass them as arguments. This is not supported." % self.name)
        return call(self, nargout, args)

    def end():
        F.__init__, F.call = init, call
    F.__init__, F.call = new, watched
    return end


def _figures():
    mod = _sys.modules.get("_matlab_plot")
    return [] if mod is None else [(f, f.dirty) for f in mod._state["figs"]]


def _execute(t, background):
    """t's function run now, its output kept as its Diary. In the background: with the worker's globals, persistent
    variables and random numbers, and without the program's figures"""
    buf = _io.StringIO()
    old = _sys.stdout, _sys.stderr
    began = _time.time()
    figs = _figures()
    if background:
        for f, _ in figs:
            f.dirty = False
        if _S.rng is None:
            # (a stream of the worker's own. Its numbers aren't MATLAB's, whose workers' default generator is Threefry)
            _S.rng = [np.random.RandomState(1), 0.0]
        kept = _m._globals, _m._persistents, _m._rng[0], _m._rng_seed[0]
        session = _session()
        setting, session._pause[0] = session._pause[0], _S.pausing or session._pause[0]
        _m._globals, _m._persistents = _S.globals, _S.persistents
        _m._rng[0], _m._rng_seed[0] = _S.rng
        unwatch = _calls_watched()
        _S.run = _Run(t)
    refused = None
    _sys.stdout = _sys.stderr = buf
    try:
        try:
            t.out = _outputs(t.fcn, t.args, t.n)
        except _Stop as e:
            if not background:
                raise
            refused = e
        except Exception as e:
            t.errors = [_m.caught(e)]
    finally:
        _sys.stdout, _sys.stderr = old
        if background:
            unwatch()
            t.took = _S.run.offset()
            _S.run = None
            _S.rng = [_m._rng[0], _m._rng_seed[0]]
            _m._globals, _m._persistents, _m._rng[0], _m._rng_seed[0] = kept
            session._pause[0] = setting
            # (the program's clock doesn't count the function's time)
            _S.skew -= max(0.0, _time.time() - began)
    t.diary = buf.getvalue()
    if background:
        now = _figures()
        drew = len(now) != len(figs) or any(d for _, d in now)
        if drew:
            _sys.modules["_matlab_plot"]._state["figs"][:] = [f for f, _ in figs]
        for f, d in figs:
            f.dirty = d
        if drew:
            refused = _Stop("graphics in a background function are not supported.")
        if refused is not None and refused.why is None:
            t.took, refused = _INF, None
    if refused is not None:
        # (its messages go with it: the function counts as never started. A future that waited has the refusal as its Error)
        _undo([t], -_INF)
        t.took = 0.0
        why = _err("%s: %s" % ("parfeval" if t.kind == _KINDS[0] else "parfevalOnAll", refused.why))
        t.out, t.errors = [], [_m.caught(why)]
        raise why


def _feval(who, kind, args):
    _hook()
    args = list(args)
    pool = args.pop(0) if args and type(args[0]) is Pool else None
    if len(args) < 2:
        raise _err("Not enough input arguments.", "MATLAB:minrhs")
    fcn, n = args[0], _count(args[1], who)
    _handle(fcn, who)
    background = pool is not None and pool.shape != (0, 0)
    for x in [fcn] + args[2:]:
        _sendable(x, who)
    t = _Task(kind, fcn, [_m.cp(x) for x in args[2:]], n)
    if not background:
        # (no pool here: "serially", parfeval's page, so before the call returns)
        t.start = _now()
        _execute(t, False)
        t.took = max(0.0, _now() - t.start)
        return Future([t], (1, 1))
    if _S.queue and _S.queue[0].end() <= t.created:
        _S.queue = [x for x in _S.queue if x.end() > t.created]
    _S.queue.append(t)
    _S.waiting.append(t)
    try:
        _begin()
    except BaseException:
        # (nobody gets this future, or, stopped in an earlier one, runs its function later)
        _S.queue.remove(t)
        if t in _S.waiting:
            _S.waiting.remove(t)
        raise
    return Future([t], (1, 1))


def _handle(f, who):
    if not _m._iscallable(f):
        raise _err("%s: the function must be a function handle, such as @magic, not %s." % (who, _m.class_(f)))


def _count(v, who):
    if _m._isnumlike(v) and not _m._istext(v) and _m._numel(v) == 1 and _m.class_(v) != "logical" and _m._arr(v).dtype.kind != "c":
        x = float(_m._scalar(v))
        if x >= 0 and x == np.floor(x) and x != _INF:
            return int(x)
    raise _err("%s: the number of outputs must be a nonnegative integer." % who)


def _seconds(v, who):
    if _m._isnumlike(v) and not _m._istext(v) and _m._numel(v) == 1 and _m._arr(v).dtype.kind != "c":
        x = float(_m._scalar(v))
        if x >= 0:
            return x
    raise _err("%s: the timeout must be a real number of seconds, at least 0." % who)


def _flag_option(args, name, default, who):
    """the value of the one option name=value that ends a call"""
    if not args:
        return default
    if len(args) != 2 or not _m._istext(args[0]) or _text(args[0]).lower() != name.lower():
        raise _err("%s: the only option is %s, true or false." % (who, name))
    v = args[1]
    if not _m._isnumlike(v) or _m._istext(v) or _m._numel(v) != 1 or _m._scalar(v) not in (0, 1):
        raise _err("%s: %s must be true or false." % (who, name))
    return bool(_m._scalar(v))


def _futures(F, who, run=True):
    if type(F) is not Future:
        raise _err("%s: the first input must be a parallel.Future, not %s." % (who, _m.class_(F)))
    if run and _S.run is not None:
        for t in F.a:
            if t.kind in _KINDS[2:]:
                raise _err("%s of a callback's future in a background function is not supported in Sagebrush." % who)
    if run:
        for t in F.a:
            if not t.live:
                raise _nofuture(who)
    return list(F.a)


def _finish(tasks, limit, who):
    """waits for all of them"""
    left = [t for t in tasks if t.state() != "finished"]
    _pump()

    def done():
        while left and left[-1].state() == "finished":
            left.pop()
        return not left
    # (an afterEach future ends by its callbacks, which _until runs)
    return _until(done, lambda: left[-1].end(), limit, who)


def _follow(b):
    """a callback of afterEach (for the next future to have finished) or afterAll, at its time"""
    if b.start is None:
        b.start = _clock()
    if b.kind == _KINDS[2]:
        s = b.todo.pop()
        if not b.todo:
            _S.afters.remove(b)
        if s.errors and not b.passed:
            b.errors.append(s.errors[0])
        else:
            _callback(b, [Future([s], (1, 1))] if b.passed else [_m.cp(v) for v in s.out])
        if b.todo:
            return
    else:
        b.todo = []
        _S.afters.remove(b)
        bad = [s for s in b.sources if s.errors]
        if b.passed:
            _callback(b, [Future(b.sources, b.shape)])
        elif bad:
            # (identifier, message and cause as afterAll's page describes them)
            e = MException("MATLAB:parallel:future:PrecedingExecutionErrors",
                           "The preceding futures with IDs: %s resulted in an error." % ",".join("%d" % s.id for s in bad))
            e.cause = _cells([s.errors[0] for s in bad], True)
            b.errors.append(e)
        else:
            try:
                args = _joined([s.out for s in b.sources], "afterAll")
            except Exception as e:
                b.errors.append(_m.caught(e))
            else:
                _callback(b, args)
    if b.cancelled is None:
        b.ended = _clock()
        _S.gen += 1


def _callback(b, args):
    try:
        b.out = _outputs(b.fcn, args, b.n)
    except Exception as e:
        b.failed = True
        b.errors.append(_m.caught(e))


def _joined(outs, who):
    """the j-th outputs of all, one above the other"""
    if len(set(len(o) for o in outs)) > 1:
        raise _err("%s: the futures have different numbers of outputs." % who)
    if len(outs) == 1:
        return [_m.cp(v) for v in outs[0]]
    return [_m._B["vertcat"].call(1, [o[j] for o in outs]) for j in range(len(outs[0]))]


def _after(who, kind, args):
    _hook()
    if _S.run is not None:
        raise _err("%s of futures in a background function is not supported in Sagebrush." % who)
    F = args[0]
    tasks = _futures(F, who)
    if len(args) < 3:
        raise _err("Not enough input arguments.", "MATLAB:minrhs")
    _handle(args[1], who)
    n = _count(args[2], who)
    if not tasks:
        raise _err("%s of an empty array of futures is not supported in Sagebrush." % who)
    b = _Task(kind, args[1], [F.copy()], n)
    b.passed = _flag_option(args[3:], "PassFuture", False, who)
    b.sources, b.todo, b.shape, b.failed, b.gen = tasks, tasks[::-1], F.shape, False, -1
    _S.afters.append(b)
    return Future([b], (1, 1))


# ------------------------------------------------------------------ the pool


class Pool(ValueObj):
    """backgroundPool: one object however often it is asked for; empty in a background function"""
    __slots__ = ("shape",)
    mclass = "parallel.BackgroundPool"
    methods = ("parfeval", "parfevalOnAll")

    def __init__(self, shape=(1, 1)):
        self.shape = shape

    def copy(self):
        return self

    def equal(self, other, nan_equal):
        return type(other) is Pool and self.shape == other.shape

    def getprop(self, name):
        if self.shape == (0, 0):
            raise _err("backgroundPool is empty in a background function: it has no %s." % name)
        if name == "NumWorkers":
            return 1.0
        if name == "Busy":
            return any(t.state() != "finished" for t in _S.queue)
        if name == "FevalQueue":
            return FevalQueue()
        raise _err("Unrecognized method, property, or field '%s' for class '%s'." % (name, self.mclass), "MATLAB:noSuchMethodOrField")

    def setprop(self, name, v):
        raise _err("Setting the '%s' property of the background pool is not allowed: it is read-only." % name, "MATLAB:class:SetProhibited")

    def brief(self, in_cell):
        s = "%s BackgroundPool" % _m._dimstr(self.shape)
        return s if in_cell else "[%s]" % s

    def blocks(self):
        if self.shape == (0, 0):
            return ["  0×0 empty BackgroundPool array"], [], False
        return ["  BackgroundPool with properties:"], [_lines([
            ("FevalQueue", "[1×1 parallel.FevalQueue]"), ("NumWorkers", "1"), ("Busy", "%d" % self.getprop("Busy"))])], True


class FevalQueue(ValueObj):
    """the pool's queue: what waits and what runs, looked up when asked"""
    __slots__ = ("shape",)
    mclass = "parallel.FevalQueue"
    methods = ("cancelAll",)

    def __init__(self):
        self.shape = (1, 1)

    def copy(self):
        return self

    def equal(self, other, nan_equal):
        return type(other) is FevalQueue

    def getprop(self, name):
        state = {"QueuedFutures": "queued", "RunningFutures": "running"}.get(name)
        if state is None:
            raise _err("Unrecognized method, property, or field '%s' for class '%s'." % (name, self.mclass), "MATLAB:noSuchMethodOrField")
        f = [t for t in _S.queue if t.state() == state]
        return Future(f, (1, len(f)) if f else (0, 0))

    def setprop(self, name, v):
        raise _err("Setting the '%s' property of the queue is not allowed: it is read-only." % name, "MATLAB:class:SetProhibited")

    def brief(self, in_cell):
        return "1×1 parallel.FevalQueue" if in_cell else "[1×1 parallel.FevalQueue]"

    def blocks(self):
        return ["  FevalQueue with properties:"], [_lines([(k, self.getprop(k).brief(False)) for k in ("QueuedFutures", "RunningFutures")])], True


_POOL = Pool()


# ------------------------------------------------------------------ the functions


@bs("backgroundPool")
def background_pool():
    """p = backgroundPool: the pool parfeval runs functions on in the background"""
    _hook()
    return _POOL if _S.run is None else Pool((0, 0))


@bs("canUseParallelPool")
def can_use_parallel_pool():
    """canUseParallelPool: false, as without Parallel Computing Toolbox"""
    return False


@bs("parallel.Future")
def future_():
    """parallel.Future: a future that never runs, to preallocate an array with"""
    return Future([_Task("parallel.Future", live=False)], (1, 1))


@bs("parallel.FevalFuture")
def feval_future():
    """parallel.FevalFuture: a future that never runs, to preallocate an array with"""
    return Future([_Task(_KINDS[0], live=False)], (1, 1))


@bi("parfeval")
def parfeval_(nargout, *args):
    """F = parfeval(backgroundPool, fcn, n, X1, ...): fcn(X1, ...) with n outputs in the background; without a pool, at once"""
    return _feval("parfeval", _KINDS[0], args)


@bi("parfevalOnAll")
def parfeval_on_all(nargout, *args):
    """F = parfevalOnAll(backgroundPool, fcn, n, X1, ...): fcn on every worker of the pool, which has one"""
    return _feval("parfevalOnAll", _KINDS[1], args)


@bi("fetchOutputs")
def fetch_outputs(nargout, F, *args):
    """[Y1, ...] = fetchOutputs(F): waits for the futures; their j-th outputs one above the other, or in a cell array"""
    tasks = _futures(F, "fetchOutputs")
    uniform = _flag_option(args, "UniformOutput", True, "fetchOutputs")
    for t in tasks:
        if t.n < nargout:
            raise _err("fetchOutputs: %d outputs asked for, but a future has %d (NumOutputArguments)." % (nargout, t.n))
    if not tasks:
        raise _err("fetchOutputs of an empty array of futures is not supported in Sagebrush.")
    _finish(tasks, _INF, "fetchOutputs")
    for t in tasks:
        t.read = True
    bad = [t for t in tasks if t.errors]
    if bad:
        raise _failed(bad)
    m = max(nargout, 1 if min(t.n for t in tasks) else 0)
    if m == 0:
        return NOVAL
    if any(t.kind == _KINDS[2] and len(t.sources) > 1 for t in tasks):
        raise _err("fetchOutputs of afterEach's future is not supported in Sagebrush for several futures: the documentation doesn't say how the "
                   "runs' outputs are arranged. Use afterAll, or keep them in the callback.")
    outs = [t.out[:m] for t in tasks]
    r = _joined(outs, "fetchOutputs") if uniform else [_cells([_m.cp(o[j]) for o in outs], True) for j in range(m)]
    return r if nargout > 1 else r[0]


def _failed(bad):
    """fetchOutputs' error for futures that failed: its cause has the errors (the wording is ours)"""
    first = bad[0].errors[0].message
    text = ("The future with ID %d ended with an error: %s" % (bad[0].id, first) if len(bad) == 1 else
            "%d futures ended with an error. The first, with ID %d: %s" % (len(bad), bad[0].id, first))
    e = _err(text, "MATLAB:parallel:future:ExecutionErrors")
    m = MException(e.identifier, text)
    m.thrown = True
    m.cause = _cells([x for t in bad for x in t.errors], True)
    e._mexc = m
    return e


@bi("fetchNext")
def fetch_next(nargout, F, *args):
    """[k, Y1, ...] = fetchNext(F, timeout): the outputs of the next future to finish that wasn't read, and its index"""
    tasks = _futures(F, "fetchNext")
    if len(args) > 1:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    if any(t.kind != _KINDS[0] for t in tasks):
        raise _err("fetchNext takes futures made by parfeval only.")
    limit = _now() + _seconds(args[0], "fetchNext") if args else _INF
    m = max(0, nargout - 1)
    unread = [t for t in tasks if not t.read]
    if not unread:
        raise _err("fetchNext: every one of the futures has been read.")
    _pump()
    first = lambda: min(t.end() for t in unread)
    if first() > _now() and not _until(lambda: first() <= _now(), first, limit, "fetchNext"):
        return [_m._empty_double() for _ in range(m + 1)] if m else _m._empty_double()
    t = min(unread, key=lambda t: t.end())
    if t.n < m and not t.errors:
        raise _err("fetchNext: %d outputs asked for, but the next future has %d (NumOutputArguments)." % (m, t.n))
    t.read = True
    if t.errors:
        e = _err(t.errors[0].message, t.errors[0].identifier)
        e._mexc = t.errors[0]
        raise e
    k = float(next(i for i, x in enumerate(tasks) if x is t) + 1)
    return [k] + [_m.cp(v) for v in t.out[:m]] if m else k


@bi("wait")
def wait_(nargout, F, *args):
    """tf = wait(F, state, timeout): waits until every future is "finished" (or has started, "running")"""
    if type(F) is not Future:
        # (wait(t): a timer)
        from _matlab_fn import time_timer
        if args:
            raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
        time_timer.wait_(F)
        return NOVAL
    tasks = _futures(F, "wait")
    if len(args) > 2:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    state = "finished"
    if args:
        state = _text(args[0]) if _m._istext(args[0]) else ""
        if state not in ("finished", "running"):
            raise _err("wait: the state must be \"finished\" or \"running\".")
    limit = _now() + _seconds(args[1], "wait") if len(args) == 2 else _INF
    if state == "finished":
        ok = _finish(tasks, limit, "wait")
    else:
        if any(t.kind in _KINDS[2:] for t in tasks):
            raise _err("wait for a callback's future to be running is not supported in Sagebrush.")
        begun = lambda t: t.end() if t.start is None else min(t.start, t.end())
        last = lambda: max([begun(t) for t in tasks] + [0.0])
        ok = _until(lambda: last() <= _now(), last, limit, "wait")
    return ok if nargout else NOVAL


def _cancel(tasks):
    now = _now()
    again = False
    dropped = set()
    for t in tasks:
        if not t.live or t.state() == "finished":
            continue
        if t in _S.waiting:
            _S.waiting.remove(t)
        t.cancelled = now if t.start is None else max(now, t.start)
        t.out = []
        # (the page says that Error tells of the cancellation, not its identifier; the words are ours)
        t.errors = [MException("", "The future was cancelled before it finished.")]
        if t.kind in _KINDS[2:]:
            t.todo = []
            if t in _S.afters:
                _S.afters.remove(t)
        else:
            again = True
            dropped.add(t)
    _S.gen += 1
    if not again:
        return
    # (what a cancelled function would have done to the queues after this moment has not happened)
    _undo(dropped, now)
    _S.free = max([t.end() for t in _S.queue if t.start is not None] + [0.0])


@bs("cancel")
def cancel_(F):
    """cancel(F): ends the futures that haven't finished; their Error tells"""
    _cancel(_futures(F, "cancel", run=False))


@bs("cancelAll")
def cancel_all(q):
    """cancelAll(p.FevalQueue): ends all that the pool runs or has waiting"""
    if type(q) is not FevalQueue:
        raise _err("cancelAll: the input must be the pool's FevalQueue, not %s." % _m.class_(q))
    _cancel(list(_S.queue))


@bi("afterEach")
def after_each(nargout, A, *args):
    """afterEach(q, fcn): fcn(data) for all that a data queue gets; B = afterEach(F, fcn, n): fcn for each future that finishes"""
    if type(A) is not DataQueue:
        return _after("afterEach", _KINDS[2], (A,) + args)
    if len(args) != 1:
        raise _err("afterEach: a data queue takes the queue and a function handle.")
    _handle(args[0], "afterEach")
    if not A.mine():
        raise _err("afterEach: only the session that made a data queue can handle its data.")
    _hook()
    h = Listener(A, args[0])
    A.listeners.append(h)
    if _S.run is None and A not in _S.listened:
        _S.listened.append(A)
    # (what is in the queue already: at once)
    for _ in range(A.due()):
        if A.inbox:
            _deliver(A, A.inbox.pop(0)[2])
    return h


@bi("afterAll")
def after_all(nargout, A, *args):
    """B = afterAll(F, fcn, n): fcn once with the outputs of all the futures, when they have finished"""
    return _after("afterAll", _KINDS[3], (A,) + args)


@bs("parallel.pool.DataQueue")
def data_queue():
    """q = parallel.pool.DataQueue: a queue whose data afterEach handles"""
    _hook()
    return DataQueue()


@bs("parallel.pool.PollableDataQueue")
def pollable_data_queue(*args):
    """q = parallel.pool.PollableDataQueue(Destination=d): a queue read with poll, by its maker or (d = "any") by anyone"""
    _hook()
    d = "creator"
    if args:
        if len(args) != 2 or not _m._istext(args[0]) or _text(args[0]).lower() != "destination":
            raise _err("parallel.pool.PollableDataQueue: the only option is Destination.")
        d = _text(args[1]) if _m._istext(args[1]) else ""
        if d not in ("creator", "any"):
            raise _err("parallel.pool.PollableDataQueue: Destination must be \"creator\" or \"any\".")
    return PollableDataQueue(d == "any")


def _is_queue(q, who, kinds):
    if type(q) not in kinds:
        raise _err("%s: the first input must be a %s, not %s." % (who, " or a ".join(k.mclass for k in kinds), _m.class_(q)))


@bs("send")
def send_(q, data):
    """send(q, data): puts data into a data queue"""
    _is_queue(q, "send", (DataQueue, PollableDataQueue))
    _sendable(data, "send")
    if q.is_closed():
        raise _err("Failed to send data because the DataQueue has been closed.")
    data = _m.cp(data)
    if _S.run is not None and q not in _S.sent:
        _S.sent.append(q)
    q.put(data)
    if q.listeners and q.maker == (_S.run is not None):
        # (sent where it is handled: at once, after what came before it)
        while q.inbox and q.due():
            _deliver(q, q.inbox.pop(0)[2])


@bi("poll")
def poll_(nargout, q, *args):
    """[data, tf] = poll(q, timeout): the oldest data in the queue, [] and false if there is none in time"""
    _is_queue(q, "poll", (PollableDataQueue,))
    if len(args) > 1:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    if not q.mine():
        raise _err("poll: only the session that made this queue can read it (Destination is \"creator\").")
    seconds = _seconds(args[0], "poll") if args else 0.0
    taken = lambda: _S.run is None and q.here() > 0
    if not q.due() and not q.is_closed() and not taken():
        if _S.run is not None:
            raise _Stop("a background function that reads a queue before its data is there is not supported: Sagebrush runs one thing at a time. "
                        "Send the data before parfeval.")
        if args:
            coming = lambda: min([_at(m) for m in (q.inbox[:1] + q.awaited() + ([] if q.closed is None else [q.closed]))] + [_INF])
            _until(lambda: q.due() or q.is_closed() or taken(), coming, _clock() + seconds, "poll")
    if taken():
        raise _err("poll: a background function takes the oldest data of this queue at a later time, and in Sagebrush it has already run to its "
                   "end: reading it before is not supported. Wait for the function first, or cancel it.")
    got = q.due() > 0
    if got and _S.run is not None:
        q.taken.append([_S.run.task, _S.run.offset(), q.inbox[0]])
        if q not in _S.sent:
            _S.sent.append(q)
    v = q.inbox.pop(0)[2] if got else _m._empty_double()
    return [v, got] if nargout > 1 else v


@overload(PollableDataQueue, "close")
def close_(nargout, *args):
    """close(q): nothing more can be sent to the queue"""
    q = args[0]
    if len(args) != 1:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    if q.is_closed():
        return NOVAL
    if _S.run is None:
        now = _clock()
        if any(m[0] is not None and _at(m) > now for m in q.inbox):
            raise _err("close: a background function still sends to this queue, and in Sagebrush it has already run to its end: that it "
                       "fails from now on is not supported. Wait for it first.")
        q.closed = [None, now]
    else:
        q.closed = [_S.run.task, _S.run.offset()]
        if q not in _S.sent:
            _S.sent.append(q)
    return NOVAL


@overload(Listener, "delete")
def delete_(nargout, *args):
    for h in args:
        if type(h) is not Listener:
            raise _err("delete: a listener and other values in one call are not supported in Sagebrush.")
        if h.queue is not None:
            h.queue.listeners.remove(h)
            if not h.queue.listeners and h.queue in _S.listened:
                _S.listened.remove(h.queue)
            h.queue = None
    return NOVAL


@overload(Listener, "isvalid")
def isvalid_(nargout, h):
    return h.queue is not None
