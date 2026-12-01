"""Sequences with an explicit step and repetition of atomic vectors."""

import math

from . import mem
from .access import _names, _to, _with_names
from .eval import NotSupported, RError
from .values import Lang, NULL, RVector, sym


def _seq_error(message, call):
    return RError(message, call, ("seq", "seq.default"))


def _step_arg(value, name, call, finite=True):
    if not isinstance(value, RVector) or value.type not in ("logical", "integer", "double"):
        raise NotSupported("seq() with a nonnumeric %s" % name)
    if len(value.data) != 1:
        raise _seq_error("'%s' must be of length 1" % name, call)
    x = value.data[0]
    if finite and (x is None or not math.isfinite(x)):
        raise _seq_error("'%s' must be a finite number" % name, call)
    return x


def seq(sess, call, args):
    from .base import colon
    values = dict(args)
    if set(values) - {"from", "to", "by"} or "to" not in values or "from" not in values:
        raise NotSupported("seq() without both endpoints or with additional options")
    method = Lang(sym("seq.default"), call.args)
    first, last = values["from"], values["to"]
    a = _step_arg(first, "from", method)
    b = _step_arg(last, "to", method)
    if "by" not in values:
        return colon(sess, call, [(None, first), (None, last)])
    if a == b == 0:
        return last
    step = _step_arg(values["by"], "by", method, finite=False)
    if step is None or step != step:
        raise _seq_error("invalid '(to - from)/by'", method)
    if a == b:
        return first
    if math.isinf(step):
        return RVector("double", [math.nan])
    if step == 0:
        raise _seq_error("invalid '(to - from)/by'", method)
    delta = b - a
    half = math.isinf(delta)
    q = 2 * ((b / 2 - a / 2) / step) if half else delta / step
    if not math.isfinite(q):
        raise _seq_error("invalid '(to - from)/by'", method)
    if q < 0:
        raise _seq_error("wrong sign in 'by' argument", method)
    # (endpoints equal to within 100 ulps of the larger: the sequence is from alone, as R 4.5.3)
    if not half and abs(delta) / max(abs(a), abs(b)) < 100 * 2.0 ** -52:
        return first
    n = math.floor(q + 1e-10) + 1
    # (a logical step counts as an integer one: seq(1L, 5L, by=TRUE) is integer, as R 4.5.3)
    integral = first.type == "integer" and last.type == "integer" and values["by"].type in ("integer", "logical")
    kind = "integer" if integral else "double"
    with mem.reserve(n, kind):
        if integral:
            return RVector(kind, [a + step * i for i in range(n)])
        a, b, step = float(a), float(b), float(step)
        data = [2 * (a / 2 + (step / 2) * i) if half else a + step * i for i in range(n)]
        if (step > 0 and data[-1] > b) or (step < 0 and data[-1] < b):
            data[-1] = b
        return RVector(kind, data)


def rep(sess, call, args):
    values = dict(args)
    x = values["x"]
    if "each" in values or "length.out" in values:
        raise NotSupported("rep() with each or length.out")
    if x is NULL:
        return NULL
    if not isinstance(x, RVector):
        raise NotSupported("rep() of this kind of value")
    times = values.get("times")
    if times is None or not x.data:
        return x
    if not isinstance(times, RVector) or times.type not in ("logical", "integer", "double", "character", "complex"):
        raise RError("invalid 'times' argument", call)
    names = _names(x)
    with mem.reserve(len(times.data), "double"):
        # (the counts are coerced first, with R's warnings, then checked: rep(1, times=c("x","2")) warns, then
        # refuses; a complex count keeps its real part, with R's warning)
        if times.type == "complex":
            if any(t is not None and t.imag != 0 for t in times.data):
                sess.warn("imaginary parts discarded in coercion")
            counts = [None if t is None else t.real for t in times.data]
        else:
            counts = _to(times, "double", call, sess)
        if len(counts) not in (1, len(x.data)):
            raise RError("invalid 'times' argument", call)
        if any(t is None or not math.isfinite(t) or t <= -1 for t in counts):
            raise RError("invalid 'times' argument", call)
        n = int(counts[0]) * len(x.data) if len(counts) == 1 else sum(int(t) for t in counts)
        extra = [(n, "character")] if names is not None else []
        with mem.reserve(n, x.type, *extra):
            if len(counts) == 1:
                data = x.data * int(counts[0])
                nm = names.data * int(counts[0]) if names is not None else None
            else:
                data = [v for v, t in zip(x.data, counts) for _ in range(int(t))]
                nm = [v for v, t in zip(names.data, counts) for _ in range(int(t))] if names is not None else None
            return _with_names(x.type, data, RVector("character", nm) if nm is not None else None)
