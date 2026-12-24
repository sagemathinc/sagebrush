"""system.time(), proc.time() and Sys.sleep(), as R 4.5.3 gives them (rill-tests/everyday/test_7.R, R as a black box;
the manual's pages of those names).  Loaded at the first call of one.  The times themselves are the host's, and differ
from run to run: what is R's is their shape.

- proc.time() is five numbers of class "proc_time": the seconds of processor time used (user.self; the system's
  and the children's are 0, as the host doesn't tell them apart; NA in a browser, which has no such clock) and the
  seconds on a clock that only goes forward (elapsed, from about the start of this process: never the machine's), to
  the millisecond.  system.time(expr) evaluates expr where it is written and is the difference of two; when expr is
  left by an error, a return() or a break, the times so far go to stderr.
- print() and summary() of one show user, system and elapsed, the children's times added to the first
  two.  Arithmetic and rounding keep the class; everything else sees the plain numbers with their names.
- Sys.sleep(time) waits that many seconds; Stop ends it at once.
"""

import time

from .dispatch import refuse_own_method
from .eval import NotSupported, RError, _DefaultCall, _Literal
from .onneed import flag, on_need
from .strings import _arg, _as_chars
from .values import NULL, Lang, RList, RVector, Sym, chr_, dbl

NAMES = "user_self sys_self elapsed user_child sys_child".replace("_", ".").split()
KEEPS = frozenset(("+", "-", "*", "/", "^", "round", "signif", "sqrt"))
PLAIN = frozenset(("sum", "max", "min", "mean", "range", "paste", "paste0", "cat", "as.numeric", "as.double",
                   "as.vector", "as.character", "format", "sprintf", "is.na", "==", "!=", "<", ">", "<=", ">="))

# (what R converts the value with there, when the user has a method of it)
OWN = {**dict.fromkeys(("paste", "paste0", "sprintf"), ("as.character",)), "as.numeric": ("as.double",)}


# (the zero of elapsed: as long ago as the processor time this process has used, so that it is never the smaller)
START = time.perf_counter() - time.process_time()
# (a browser tells no program its processor time: the runtime's clock stays at 0 there, which no running process has
# used.  Those times are NA then, not a 0 that says a busy loop took none)
KNOWN = time.process_time() > 0


def _less(a, b):
    return None if a is None or b is None else round(a - b, 3)


def is_proc_time(v):
    cls = v.attrs.get("class") if isinstance(v, RVector) and v.attrs else None
    return cls is not None and list(cls.data) == ["proc_time"]


def _made(data):
    return dbl(data, {"names": chr_(list(NAMES)), "class": chr_(["proc_time"])})


def _now():
    used, system = (round(time.process_time(), 3), 0.0) if KNOWN else (None, None)
    return [used, system, round(time.perf_counter() - START, 3), 0.0, 0.0]


def proc_time(sess, call, args):
    return _made(_now())


def _system_time(sess, call, args):
    given = dict(args)
    yield from flag(call, given, "gcFirst", "system.time", True)
    start, done = _now(), False
    try:
        if "expr" not in given:
            raise RError('argument "expr" is missing, with no default', call)
        yield given["expr"]
        done = True
    finally:
        # (the evaluator closes this on an error, a return() or a break in expr)
        taken = _made([_less(b, a) for a, b in zip(start, _now())])
        if not done:
            text = "Timing stopped at: %s\n" % " ".join(
                "NA" if s is None else s for s in _as_chars(shown(taken), "system.time()"))
            if sess.uncaught is not None:
                # (R 4.5.3 prints an error nothing catches first, then unwinds)
                from .errors import report_first
                report_first(sess, sess.uncaught)
            sess.write_err(text)
    # (R 4.5.3 has the class first in this one's attributes)
    return dbl(taken.data, dict(reversed(taken.attrs.items())))


def sleep(sess, call, args):
    v = _arg(args, "time")
    s = v.data[0] if isinstance(v, RVector) and v.data else None
    if isinstance(v, RVector) and v.type == "character" and s is not None:
        from .access import _parse_number
        s = _parse_number(s)
        if s is False:
            s = None
            sess.warn("NAs introduced by coercion", call)
    if isinstance(v, RVector) and v.type == "complex":
        raise NotSupported("Sys.sleep() of a complex number")
    if s is None or s != s or s < 0:
        raise RError("invalid 'time' value", call)
    if s > 0:
        # (at most what the host's wait takes: about 292 years)
        time.sleep(min(float(s), 9.2e9))
    sess.visible = False
    return NULL


def shown(v):
    """The three times print() shows."""
    d = v.data
    if len(d) != 5 or v.type not in ("double", "integer"):
        raise NotSupported("printing this value of class \"proc_time\"")
    def with_child(a, b):
        return a if b is None or b != b or a is None else a + b
    return dbl([with_child(d[0], d[3]), with_child(d[1], d[4]), d[2]], {"names": chr_(["user", "system", "elapsed"])})


def apply(sess, f, name, args, e):
    """Builtin name of args, one of them of class "proc_time": the arguments to give it, or its value (None: neither,
    the value is treated as one with a class of the user's own)."""
    if name == "summary":
        return shown(args[0][1])
    if name not in KEEPS and name not in PLAIN or any(
            isinstance(v, (RVector, RList)) and "class" in (v.attrs or ()) and not is_proc_time(v) for _, v in args):
        return None
    for generic in OWN.get(name, ()):
        refuse_own_method(sess, generic, ["proc_time"])
    plain = [(k, RVector(v.type, v.data, {"names": v.attrs["names"]} if "names" in v.attrs else None)
              if is_proc_time(v) else v) for k, v in args]
    if name in PLAIN:
        return plain
    longest = max(len(v.data) for _, v in args if isinstance(v, RVector))
    if any(is_proc_time(v) and len(v.data) != longest for _, v in args) or (
            name in ("round", "signif") and not is_proc_time(args[0][1])):
        raise NotSupported('%s() of a value of class "proc_time" this way' % name)
    out = sess._apply(f, e, plain)
    if not out.data:
        # (R 4.5.3: proc.time() + NULL is a plain numeric(0))
        return out
    kind, first, others = {"class": chr_(["proc_time"])}, args[0][1], args[1:]
    if is_proc_time(first) and next(iter(first.attrs)) == "names" and (
            not others or name in ("round", "signif") or not is_proc_time(others[0][1]) and
            len(others[0][1].data) == 1 and _fresh(e.args[0][1])):
        # (the class comes first where R makes a new vector: of a variable's, or of two values as long, R 4.5.3)
        return RVector(out.type, out.data, {**(out.attrs or {}), **kind})
    return RVector(out.type, out.data, {**kind, **(out.attrs or {})})


def _fresh(expr):
    """Whether expr's value is one no variable has: a call of proc.time() or of a function that keeps the class."""
    while isinstance(expr, Lang) and isinstance(expr.fn, Sym) and expr.fn.name == "(":
        expr = expr.args[0][1]
    if not isinstance(expr, Lang) or not isinstance(expr.fn, Sym):
        return False
    if expr.fn.name == "proc.time":
        return True
    # (p * 2 made a new one already, with the class first)
    return expr.fn.name in KEEPS


def without_others(e, at, name, v):
    """In place of call e, print() or summary() of v, a value of class "proc_time": R's methods for one read no other
    argument (print(proc.time(), digits = stop("D")) shows the times, R 4.5.3)."""
    if name not in ("print", "summary") or len(e.args) < 2 or not is_proc_time(v):
        return None
    return _DefaultCall(e.fn, [(None, _Literal(v))], e)


ENTRIES = {"proc.time": proc_time, "system.time": on_need("system.time", _system_time), "Sys.sleep": sleep}
