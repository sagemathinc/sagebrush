"""form: the code of a small part."""
from ...adapt import (EMPTY, NULL, Eval, Force, NotSupported, RError, Run, RVector, Visible, attr, chr_, dbl, deparse,
                      has_class, int_, invisible, lgl, reserve, to_strings)


def clamp(sess, call, args):
    given = dict(args)
    x = given["x"]
    if has_class(x, "factor"):
        raise NotSupported("clamp() of a factor")
    if not isinstance(x, RVector) or x.type not in ("integer", "double"):
        raise RError("'x' must be numeric", call)
    lo = given["lo"].data[0] if "lo" in given else float("-inf")
    hi = given["hi"].data[0] if "hi" in given else float("inf")
    with reserve(len(x.data), "double"):
        return dbl([None if v is None else float(min(max(v, lo), hi)) for v in x.data])


def written(sess, call, args):
    given = dict(args)
    times = 1
    if "times" in given:
        times = int((yield Force(given["times"])).data[0])
    expr = given["expr"]
    try:
        for _ in range(times):
            value = yield Eval(expr.expr, expr.env)
    finally:
        sess.out("evaluated %s\n" % deparse(expr.expr))
    return value


def twice(sess, call, args):
    given = dict((n, v) for n, v in args if n in ("f", "x"))
    more = [(n, v) for n, v in args if n not in ("f", "x")]
    value = yield Run(given["f"], [(None, given["x"])] + more)
    return (yield Run(given["f"], [(None, value)] + more))


def mark(sess, call, args):
    return attr(args[0][1], "mark") or chr_([None])


def set_mark(sess, call, args):
    given = dict(args)
    x = given["x"]
    if not isinstance(x, RVector):
        raise NotSupported("mark<- on this kind of value")
    return RVector(x.type, x.data, {**(x.attrs or {}), "mark": given["value"], "class": chr_(["marked"])})


def set_mark_again(sess, call, args):
    given = dict(args)
    x = given["x"]
    return RVector(x.type, x.data, {**x.attrs, "mark": chr_(to_strings(x.attrs["mark"]) + to_strings(given["value"]))})


def settings(sess, call, args):
    return chr_([name or "" for name, _ in args])


def hidden(sess, call, args):
    return invisible(args[0][1])


def cell(sess, call, args):
    return int_([sum(1 for _, v in args if v is EMPTY)])


def forces(sess, call, args):
    """Each argument forced twice, and whether it was evaluated before and after each time."""
    value = NULL
    with reserve(1000, "double"):
        for name, p in args * 2:
            before = p.done
            value = yield Force(p)
            sess.out("%s %s %s %s\n" % (name, before, p.done, deparse(value) if isinstance(value, RVector) else "-"))
    return value


def shows(sess, call, args):
    """Whether R would print each argument, asked twice."""
    out = []
    for _, p in args:
        for _ in range(2):
            _, shown = yield Visible(p)
            out.append(shown)
    return lgl(out)


def idle(sess, call, args):
    """Forces its argument until Stop."""
    sess.err("started\n")
    with reserve(1000, "double"):
        while True:
            yield Force(args[0][1])


def print_marked(sess, call, args):
    x = dict(args)["x"]
    sess.out("<%s: %s>\n" % (", ".join(to_strings(x.attrs["mark"])), " ".join(to_strings(RVector(x.type, x.data)))))
    return invisible(x)


def summary_marked(sess, call, args):
    return chr_(["a marked %s of %d" % (args[0][1].type, len(args[0][1].data))])


FUNCTIONS = {"clamp": clamp, "written": written, "twice": twice, "mark": mark, "mark<-": set_mark,
             "mark<-.marked": set_mark_again, "settings": settings, "hidden": hidden, "cell": cell,
             "forces": forces, "shows": shows, "idle": idle,
             "print.marked": print_marked, "summary.marked": summary_marked}
OBJECTS = {"golden": dbl([1.618033988749895])}
