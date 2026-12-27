"""timer objects: timer, start, startat, stop, wait, timerfind, timerfindall (design/matlab.md, "Adding functions").

The rules are those of the functions' documentation pages.  A program here has one thread, so callbacks run at certain
points only: in start (those due at once), pause, drawnow and wait, and when the program or cell has ended, until each
timer that has a last task has done it.  The time is the real one: pause waits while a timer runs.  A callback that is
late runs at the next such point.
"""

import sys
import time

import numpy as np

import _matlab as m
from _matlab import _err
from _matlab_fn import bs, loaded
from _matlab_fn.system_session import pausing

_CALLBACKS = ("TimerFcn", "ErrorFcn", "StartFcn", "StopFcn")
_CHOICES = {"BusyMode": ("drop", "error", "queue"), "ExecutionMode": ("singleShot", "fixedRate", "fixedDelay", "fixedSpacing"),
            "ObjectVisibility": ("on", "off")}
_READ_ONLY = ("AveragePeriod", "InstantPeriod", "Running", "TasksExecuted", "Type")
_NOT_RUNNING = ("StartDelay", "BusyMode", "ExecutionMode")  # read-only while the timer runs
_DAYS_AHEAD = 25  # startat's page: the firing time is at most this far away

_timers = []  # those not deleted, in the order made (a cleared variable's timer stays)
_made = [0, 0]  # how many this session has made (the default names), and how many starts
_inside = [0]  # how many callbacks are running, one in another


class Timer(m.HandleObj):
    _mclass = "timer"
    methods = ("start", "startat", "stop", "wait", "delete", "isvalid", "get", "set")
    nbytes = 104  # (what the pages' whos shows)

    def __init__(self):
        m.HandleObj.__init__(self)
        _made[0] += 1
        nan, text = float("nan"), m.Char
        self.props = {
            "AveragePeriod": nan, "BusyMode": text("drop"), "ErrorFcn": text(""), "ExecutionMode": text("singleShot"),
            "InstantPeriod": nan, "Name": text("timer-%d" % _made[0]), "ObjectVisibility": text("on"), "Period": 1.0,
            "Running": text("off"), "StartDelay": 0.0, "StartFcn": text(""), "StopFcn": text(""), "Tag": text(""),
            "TasksExecuted": 0.0, "TasksToExecute": float("inf"), "TimerFcn": text(""), "Type": text("timer"),
            "UserData": np.zeros((0, 0))}
        self.due = None  # when the next task was, or will be, put in the queue (time.monotonic's seconds)
        self.busy = False  # its TimerFcn is running
        self.run = 0  # which start this is
        self.waited = False  # the program's end waits for its last task
        self.first = self.last = None  # when its first and latest tasks began

    # ---- properties
    def check(self):
        if not self.valid:
            raise _err("Invalid or deleted object.", "MATLAB:class:InvalidHandle")

    def mget(self, name):
        self.check()
        if name in self.methods:
            return m._B[name].call(1, [self])
        return m.cp(self.props[self._key(name)])

    def mset(self, name, value):
        self.check()
        k = self._key(name)
        if k in _READ_ONLY:
            raise _err("timer: the property '%s' is read-only." % k)
        if k in _NOT_RUNNING and self.running():
            raise _err("timer: '%s' can't be set while the timer is running." % k)
        self.props[k] = _checked(k, value)

    def text(self, name):
        return m._text(self.props[name])

    def running(self):
        return self.text("Running") == "on"

    def endless(self):
        return self.text("ExecutionMode") != "singleShot" and self.props["TasksToExecute"] == float("inf")

    # ---- running
    def begin(self, delay):
        """Running is on and StartFcn runs; the first task is due after delay seconds from now"""
        t0 = time.monotonic()
        _made[1] += 1
        self.run = _made[1]
        self.props.update({"Running": m.Char("on"), "TasksExecuted": 0.0, "AveragePeriod": float("nan"),
                           "InstantPeriod": float("nan")})
        self.first = self.last = None
        self.due, self.waited = None, True
        run = self.run
        if self.callback("StartFcn") and self.on(run):
            self.due = t0 + delay

    def on(self, run):
        """whether it still runs, and wasn't stopped and started again since"""
        return self.valid and self.run == run and self.running()

    def end(self):
        """Running is off, then StopFcn runs (nothing for a timer that isn't running)"""
        if not self.running():
            return
        self.props["Running"] = m.Char("off")
        self.due = None
        self.callback("StopFcn")

    def callback(self, which):
        """runs a callback, and says whether it did without an error.  After an error ErrorFcn runs, then the timer stops"""
        f = self.props[which]
        if m._numel(f) == 0:
            return True
        now = m._B["clock"].call(1, [])
        event = m._struct1({"Type": m.Char(which), "Data": m._struct1({"time": now})})
        extra = []
        if type(f) is m.Cell:
            f, extra = f.a[0], [m.cp(x) for x in f.a[1:]]
        _inside[0] += 1
        try:
            f.call(0, [self, event] + extra)
            return True
        except m.Catchable as e:
            error = e
        finally:
            _inside[0] -= 1
        sys.stdout.flush()
        m._write_err("The %s of the timer '%s' stopped with an error:\n%s\n" % (which, self.text("Name"), m._message(error)))
        if which != "ErrorFcn":
            self.callback("ErrorFcn")
            if self.valid:
                self.end()
        return False

    def task(self):
        """runs TimerFcn once, and says when the next one is due"""
        p, run, added, now = self.props, self.run, self.due, time.monotonic()
        p["TasksExecuted"] += 1.0
        if self.first is None:
            self.first = now
        else:
            p["InstantPeriod"] = now - self.last
            p["AveragePeriod"] = (now - self.first) / (p["TasksExecuted"] - 1.0)
        self.last = now
        self.busy = True
        try:
            ok = self.callback("TimerFcn")
        finally:
            self.busy = False
        if not ok or not self.on(run):
            return
        mode = self.text("ExecutionMode")
        if mode == "singleShot" or p["TasksExecuted"] >= p["TasksToExecute"]:
            self.end()
            return
        done, period = time.monotonic(), p["Period"]
        if mode == "fixedSpacing":
            self.due = done + period
        elif mode == "fixedDelay":
            self.due = max(now + period, done)
        else:
            # (fixedRate: a period begins when its task is put in the queue; a task due while the one before was still
            # there is BusyMode's case: queue runs all of them, drop only one, as soon as the queue is empty)
            busy = self.text("BusyMode")
            self.due = added + period
            if self.due < done and busy == "error":
                self.callback("ErrorFcn")
                if self.on(run):
                    self.end()
            elif self.due < done and busy == "drop":
                self.due = done

    def delete(self):
        if not self.valid:
            return
        if self.running():
            m.warning_("The timer '%s' was running: it is stopped, then deleted." % self.text("Name"))
            self.end()
        self.valid = False
        if self in _timers:
            _timers.remove(self)

    # ---- display (_matlab.py _own_display)
    def show(self, objs, scalar):
        """the text of a timer's display, or of an array's; None if they aren't all timers"""
        if not all(type(o) is Timer for o in objs):
            return None
        gap = "\n\n" if m._format["spacing"] == "loose" and not m._doc_layout() else "\n"
        end = "\n" if gap == "\n" else gap
        lead = "" if gap == "\n" else "\n"
        if scalar:
            if not self.valid:
                return lead + "  handle to deleted timer" + end
            line = lambda k: "%19s: %s" % (k, _brief(self.props[k]))
            return lead + gap.join([
                "   Timer Object: " + self.text("Name"),
                "   Timer Settings\n" + "\n".join(line(k) for k in ("ExecutionMode", "Period", "BusyMode", "Running")),
                "   Callbacks\n" + "\n".join(line(k) for k in _CALLBACKS)]) + end
        row = "   %-8s%-16s%-9s%-24s%s"
        rows = [row % ("Index:", "ExecutionMode:", "Period:", "TimerFcn:", "Name:")]
        for i, o in enumerate(objs):
            rows.append(row % ((i + 1,) + tuple(_brief(o.props[k]) for k in ("ExecutionMode", "Period", "TimerFcn")) + (o.text("Name"),))
                        if o.valid else "   %-8d%s" % (i + 1, "deleted timer"))
        return lead + "Timer Object Array" + gap + "\n".join(rows) + end


def _is_fn(v):
    return m.class_(v) == "function_handle"


def _brief(v):
    """a property in a timer's display"""
    if type(v) is float:
        return "%g" % v
    if type(v) is m.Char:
        s = m._text(v)
        return s if s in _CHOICES["ExecutionMode"] + _CHOICES["BusyMode"] + ("on", "off") else "'%s'" % s
    return "%s %s array" % ("x".join(str(d) for d in m._dims(v)), m.class_(v))


def _number(k, v):
    if m._istext(v) or not m._isnumlike(v) or m.class_(v) == "logical" or m._numel(v) != 1 or m._arr(v).dtype.kind == "c":
        raise _err("timer: %s must be a real numeric scalar." % k)
    return float(m._scalar(v))


def _checked(k, v):
    """a value for the property k, as it is kept"""
    if k in _CHOICES:
        s = m._text(v) if m._istext(v) else ""
        for c in _CHOICES[k]:
            if c.lower() == s.lower():
                return m.Char(c)
        raise _err("timer: %s must be one of: %s." % (k, ", ".join(_CHOICES[k])))
    if k in ("Name", "Tag"):
        if not m._istext(v) or type(v) is m.Str and v.s is None:
            raise _err("timer: %s must be a character vector or a string scalar." % k)
        return m.Char(m._text(v))
    if k in _CALLBACKS:
        if m._isnumlike(v) and m._numel(v) == 0:
            return m.Char("")
        if m._istext(v) and not (type(v) is m.Str and v.s is None):
            return m.Char(m._text(v))
        if _is_fn(v) or type(v) is m.Cell and v.a and (_is_fn(v.a[0]) or m._istext(v.a[0])):
            return v
        raise _err("timer: %s must be a function handle, text, or a cell array that starts with a function handle." % k)
    if k == "UserData":
        return v
    x = _number(k, v)
    if k == "Period" and not 0.001 < x < float("inf"):
        raise _err("timer: Period must be a finite number greater than 0.001.")
    if k == "StartDelay" and not 0 <= x < float("inf"):
        raise _err("timer: StartDelay must be a finite number, 0 or greater.")
    if k == "TasksToExecute" and not (x > 0 and (x == float("inf") or x == int(x))):
        raise _err("timer: TasksToExecute must be a whole number greater than 0, or Inf.")
    return x


# ------------------------------------------------------------------ the queue

def _next():
    """the timer whose task is due first, or None"""
    ready = [t for t in _timers if t.due is not None and not t.busy]
    return min(ready, key=lambda t: (t.due, t.run)) if ready else None


def _sleep_until(when):
    while True:
        left = when - time.monotonic()
        if left <= 0:
            return
        time.sleep(left)


def _pass():
    """the tasks that are due now, one of each timer"""
    now = time.monotonic()
    for t, run in sorted(((t, t.run) for t in _timers if t.due is not None and not t.busy and t.due <= now),
                         key=lambda x: (x[0].due, x[1])):
        if t.on(run) and not t.busy and t.due is not None:
            t.task()


def _until(deadline):
    """the tasks due up to deadline, each at its time; it ends early when no timer has a task left"""
    while True:
        t = _next()
        if t is None:
            return
        if t.due > deadline:
            _sleep_until(deadline)
            return
        _sleep_until(t.due)
        t.task()


def run_out():
    """after a program or cell (_matlab.py end_program): the tasks of the timers that have a last one, and those of the
    others until then"""
    if sys.exc_info()[0] is not None:
        return  # (it stopped with an error)
    try:
        while any(t.waited and t.due is not None and not t.endless() for t in _timers):
            t = _next()
            _sleep_until(t.due)
            t.task()
    except BaseException:
        # (interrupted: the end of the next cell doesn't wait for them again)
        for t in _timers:
            t.waited = False
        raise
    for t in _timers:
        if t.waited and t.due is not None:
            t.waited = False
            m.warning_("the timer '%s' is still running and has no last task. In Sagebrush its callbacks run during pause, "
                       "drawnow and wait, not after the end of a program or cell." % t.text("Name"), note=True)


def reset():
    """a new session (_matlab.py fresh_session)"""
    for t in _timers:
        t.valid, t.due = False, None
    del _timers[:]
    _made[:] = [0, 0]


# ------------------------------------------------------------------ the functions

def _given(name, v):
    """the timers of an argument; none for []"""
    if type(v) is Timer or type(v) is m.HandleArr and all(type(o) is Timer for o in v.a):
        objs = m._handles(v)
        for o in objs:
            o.check()
        return objs
    if m._isnumlike(v) and not m._istext(v) and m._numel(v) == 0:
        return []
    raise _err("Undefined function '%s' for input arguments of type '%s'." % (name, m.class_(v)), "MATLAB:UndefinedFunction")


def _array(objs):
    if not objs:
        return np.zeros((0, 0))
    return objs[0] if len(objs) == 1 else m.HandleArr(objs, (1, len(objs)))


def _pairs(what, args):
    if len(args) % 2:
        raise _err("%s: properties are given as pairs of a name and a value." % what)
    for k in args[::2]:
        if not m._istext(k):
            raise _err("%s: a property's name must be text." % what)
    return [(m._text(k), v) for k, v in zip(args[::2], args[1::2])]


@bs("timer")
def timer_(*args):
    """timer, timer(Name, Value, ...): a timer object, which calls functions at set times once it is started"""
    pairs = _pairs("timer", args)
    t = Timer()
    try:
        for k, v in pairs:
            t.mset(k, m.cp(v))
    except m.Catchable:
        _made[0] -= 1
        raise
    _timers.append(t)
    return t


def _start(name, objs, delays):
    for t in objs:
        if t.running() or objs.count(t) > 1:
            raise _err("%s: the timer '%s' is already running." % (name, t.text("Name")))
        if m._numel(t.props["TimerFcn"]) == 0:
            raise _err("%s: set the TimerFcn of the timer '%s' first." % (name, t.text("Name")))
        for k in _CALLBACKS:
            f = t.props[k]
            if type(f) is m.Cell and not _is_fn(f.a[0]) or type(f) is m.Char and m._numel(f):
                raise _err("%s: the %s of the timer '%s' is text, which is not supported in Sagebrush: use a function handle, "
                           "such as @(~,~) disp('text')." % (name, k, t.text("Name")))
    for t, d in zip(objs, delays):
        # (the StartFcn of one before may have started or deleted it)
        if t.valid and not t.running():
            t.begin(d)
    if not _inside[0]:
        _pass()


@bs("start")
def start_(t):
    """start(t): starts a timer, or each of an array: StartFcn runs, and TimerFcn after StartDelay seconds"""
    objs = _given("start", t)
    _start("start", objs, [o.props["StartDelay"] for o in objs])


def _date_numbers(args):
    """startat's firing times as serial date numbers"""
    num = lambda *a: m._farr(m._B["datenum"].call(1, list(a))).reshape(-1).tolist()
    if len(args) > 1:
        if len(args) not in (3, 6):
            raise _err("startat: give a firing time, or Y, M, D, or Y, M, D, H, MI, S.")
        a = [_number("each part of the date", x) for x in args]
        if not all(np.isfinite(a)):
            raise _err("startat: each part of the date must be finite.")
        a[1] = max(a[1], 1.0)
        return num(*a)
    v = args[0]
    if isinstance(v, m.ValueObj):
        if m.class_(v) != "datetime":
            raise _err("startat: the firing time must be a datetime, a date number, a date vector or text.")
        if m._numel(v.getprop("TimeZone")):
            raise _err("startat: a datetime with a time zone is not supported in Sagebrush.")
        return num(v)
    if m._istext(v) or type(v) in (m.StrArr, m.Cell):
        import re
        for s in ([m._text(v)] if m._istext(v) else [m._text(x) if type(v) is m.Cell else x or "" for x in v.a]):
            if not re.search(r"\d[-/ ][A-Za-z0-9]+[-/ ]\d", s):
                raise _err("startat: text without a full date (day, month and year) is not supported in Sagebrush.")
        return num(v)
    if not m._isnumlike(v) or m._arr(v).dtype.kind == "c":
        raise _err("startat: the firing time must be a datetime, a date number, a date vector or text.")
    a = m._farr(v)
    # (date vectors have the year first: a date number of these centuries is far larger)
    if a.ndim == 2 and a.shape[0] in (3, 6) and a.size and (a[0] < 10000).all():
        return num(v)
    return a.reshape(-1).tolist()


@bs("startat")
def startat_(t, *when):
    """startat(t, time), startat(t, Y, M, D), startat(t, Y, M, D, H, MI, S): starts a timer, whose TimerFcn first runs at
    that time"""
    objs = _given("startat", t)
    if not when:
        raise _err("Not enough input arguments.", "MATLAB:minrhs")
    dates = _date_numbers(when)
    now = m._farr(m._B["now"].call(1, [])).reshape(-1).tolist()[0]
    if len(dates) == 1:
        dates = dates * len(objs)
    if len(dates) != len(objs):
        raise _err("startat: give one firing time, or one for each timer.")
    for d in dates:
        if not d >= now:
            raise _err("startat: the firing time is in the past.")
        if d - now > _DAYS_AHEAD:
            raise _err("startat: the firing time must be within %d days from now." % _DAYS_AHEAD)
    _start("startat", objs, [(d - now) * 86400.0 for d in dates])


@bs("stop")
def stop_(t):
    """stop(t): stops a timer, or each of an array, and runs its StopFcn"""
    for o in _given("stop", t):
        if o.valid:
            o.end()


def wait_(t):
    """wait(t): waits until the timer, or every one of an array, has stopped; the callbacks run meanwhile"""
    objs = _given("wait", t)
    while any(o.valid and o.running() for o in objs):
        for o in objs:
            if o.valid and o.running() and (o.busy or o.due is None):
                raise _err("wait: a callback of the timer '%s' can't wait for that timer to stop." % o.text("Name"))
        n = _next()
        _sleep_until(n.due)
        n.task()


def _find(name, objs, args):
    if len(args) == 1 and type(args[0]) is m.Struct:
        if len(args[0].a) != 1:
            raise _err("%s: the structure must be a scalar." % name)
        pairs = list(args[0].a[0].items())
    else:
        if args and not m._istext(args[0]):
            objs = [o for o in _given(name, args[0]) if o in objs]
            args = args[1:]
            if args and type(args[0]) is m.Struct:
                raise _err("%s: timers together with a structure are not supported in Sagebrush: give names and values." % name)
        pairs = _pairs(name, args)
    out = []
    known = Timer.__new__(Timer)
    known.props = dict.fromkeys(("Name", "Tag", "Type", "UserData", "Period", "StartDelay", "TasksToExecute") + _CALLBACKS
                                + tuple(_CHOICES) + _READ_ONLY)
    pairs = [(known._key(k), v) for k, v in pairs]
    for o in objs:
        if all(m._numel(v) == 0 == m._numel(o.props[k]) or m._B["isequal"].call(1, [o.props[k], v]) for k, v in pairs):
            out.append(o)
    return _array(out)


@bs("timerfind")
def timerfind_(*args):
    """timerfind, timerfind(Name, Value, ...), timerfind(t, Name, Value, ...), timerfind(S): the timers whose
    ObjectVisibility is on, with these properties; [] when there is none"""
    return _find("timerfind", [t for t in _timers if t.text("ObjectVisibility") == "on"], args)


@bs("timerfindall")
def timerfindall_(*args):
    """timerfindall, with timerfind's arguments: all timers, also those whose ObjectVisibility is off"""
    return _find("timerfindall", list(_timers), args)


# ------------------------------------------------------------------ built-ins that exist, once there are timers

def _before(name, f):
    """f(old, nargout, *args) in the place of the built-in name, whose own function is old(nargout, *args)"""
    b = loaded(name)
    old = m.Builtin(b.f, name, (b.lo, b.hi))

    def g(nargout, *args):
        return f(lambda n, *a: old.call(n, a), nargout, *args)
    g.__doc__ = b.f.__doc__
    for k in ("_takes_sparse", "_expanding", "_versions"):
        if hasattr(b.f, k):
            setattr(g, k, getattr(b.f, k))
    b.f, b.lo, b.hi = g, 0, None


def _pause(old, nargout, *args):
    r = old(nargout, *args)
    if not pausing():
        # (pause's page: the request is ignored, so nothing runs meanwhile)
        return r
    if len(args) == 1 and m._isnumlike(args[0]) and not m._istext(args[0]) and m._numel(args[0]) == 1:
        s = float(m._scalar(args[0]))
        if s > 0:
            _until(time.monotonic() + s)
            return r
    if not args or not m._istext(args[0]):
        _pass()
    return r


def _drawnow(old, nargout, *args):
    r = old(nargout, *args)
    _pass()
    return r


def _all_timers(args):
    return bool(args) and (type(args[0]) is Timer or type(args[0]) is m.HandleArr and args[0].a and all(type(o) is Timer for o in args[0].a))


def _get(old, nargout, *args):
    if not _all_timers(args):
        return old(nargout, *args)
    objs = _given("get", args[0])
    if len(args) == 1:
        keys = list(objs[0].props)
        return m.Struct([{k: o.mget(k) for k in keys} for o in objs], (len(objs), 1), keys)
    if len(args) > 2:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    if type(args[1]) is m.Cell:
        names = [m._text(x) for x in args[1].a]
        return m.Cell([o.mget(n) for n in names for o in objs], (len(objs), len(names)))
    n = m._text(args[1])
    return objs[0].mget(n) if len(objs) == 1 else m.Cell([o.mget(n) for o in objs], (len(objs), 1))


def _set(old, nargout, *args):
    if not _all_timers(args):
        return old(nargout, *args)
    objs, rest = _given("set", args[0]), args[1:]
    if len(rest) == 1 and type(rest[0]) is m.Struct and len(rest[0].a) == 1:
        # (get's structure restores a timer: what can't be set is left out)
        pairs = [(k, v) for k, v in rest[0].a[0].items() if objs[0]._key(k) not in _READ_ONLY]
    elif len(rest) < 2 or type(rest[0]) is m.Cell:
        raise _err("set: for timers only names with values, or a structure, are supported in Sagebrush.")
    else:
        pairs = _pairs("set", rest)
    for o in objs:
        for k, v in pairs:
            o.mset(k, m.cp(v))
    return m.NOVAL


def _delete(old, nargout, *args):
    # (delete(timerfind) when there is no timer)
    if len(args) == 1 and m._isnumlike(args[0]) and not m._istext(args[0]) and m._numel(args[0]) == 0:
        return m.NOVAL
    return old(nargout, *args)


for _n, _f in (("pause", _pause), ("drawnow", _drawnow), ("get", _get), ("set", _set), ("delete", _delete)):
    _before(_n, _f)
