"""Rill's sequences and repetition (design/rill.md A3): seq, seq_len, seq_along,
rep, rep_len and rev, as R 4.5.3 gives them (rill-tests/vec/).

What R prints, observed:

- seq(from, to, by): from + i*by for i = 0 .. n, n = floor((to - from)/by +
  1e-10) (a last step short of `to` by at most 1e-10 of a step is taken), and
  that last element is `to` itself when it overshoots; where to - from
  overflows, the same at half scale (seq(-1e308, 1e308, by = 1e308) is
  -1e308 0 1e308).  A span under 100 * 2^-52 of the larger end gives `from`;
  (to - from)/by past 2^31 - 1 is R's "'by' argument is much too small".
  Integer when from, to and by are all integer or logical, else double.  Equal ends give `from` itself
  (its type and name) for any one step but NaN or NA (seq(TRUE, 1, by = 1) is TRUE, seq(1, 1, by = Inf)
  is 1); equal zero ends give `to` itself whatever the step (seq(FALSE, 0L, by = NA) is 0L).
- seq(..., length.out =): evenly spaced, from + i*by, the last element `to`
  itself when both ends are given, and the first `from` itself (a -0 kept).
  With both ends, one or two elements are the ends themselves, in the higher
  of the ends' types (seq(TRUE, FALSE, length.out = 2) is logical); equal
  ends and more give length.out copies of `from`, in from's type.
  Integer when the ends given and by are integer or logical, and the values
  fit: with no by, length.out must be integer too, and with both ends the
  step a whole number; else double.  seq(length.out = n) is 1:n.
- seq(from, to) is from:to; seq(x) alone is 1:x for one number, else
  seq_along(x) (a logical too: seq(FALSE) is 1).
- seq's errors name seq.default, as R's seq is a function that dispatches to
  that method (Calls: seq -> seq.default).
- rep: arguments matched by name, as for a closure (rep(times = 2, x = 1:3));
  each first, then length.out (when it is given and not NA) or times, one
  count or one per element; a zero-length x filled with NA to length.out;
  NULL stays NULL.  An NA or empty each is 1, an NA length.out is ignored,
  and only their first elements are used (with R's warning).  A zero-length
  x ignores times; each = 0 to a positive length.out is an error.  Counts are
  truncated toward zero first, so -0.5 is 0 and only -1 or less is invalid.
- rep, rep_len and rev of a factor keep its levels and class (and names);
  other attributes are dropped.

Memory (design §8.5): each reserves its result (and its names) before
building anything; rep computes its length from the counts first and reads
each element's source position from them, so no index list is built.
"""

import math

from . import mem
from .eval import NotSupported, RError
from .factors import is_factor
from .values import NULL, Lang, RVector, has_class, sym

BY_FUZZ = 1e-10
INT_MAX = 2147483647
# (R 4.5.3: seq(1, 1 + 2.2e-14, by = 1e-15) is 1, with 2.25e-14 it is the sequence)
TINY_SPAN = 100 * 2.0 ** -52
ORDER = ("logical", "integer", "double")


def _arg(args, formal, default=None):
    for name, v in args:
        if name == formal:
            return v
    return default


def _len_of(v):
    return 0 if v is NULL else len(v.data) if isinstance(v, RVector) else None


def _scalar(v, what, call):
    """A seq end or step: one finite number (R's "'from' must be a finite number")."""
    if isinstance(v, RVector) and v.type in ORDER and len(v.data) == 1:
        e = v.data[0]
        if e is not None and e == e and not math.isinf(e):
            return float(e)
        raise _framed(RError("'%s' must be a finite number" % what, call))
    if isinstance(v, RVector) and len(v.data) != 1:
        raise _framed(RError("'%s' must be of length 1" % what, call))
    raise NotSupported("seq() with a %s of this type" % what)


def _by(v, call):
    """seq's by: one number, NA or NaN as NaN (the caller's "invalid '(to - from)/by'"), infinities kept."""
    if isinstance(v, RVector) and v.type in ORDER and len(v.data) == 1:
        e = v.data[0]
        return math.nan if e is None else float(e)
    return _scalar(v, "by", call)


def _plain_number(v):
    """An integer or double with no attributes."""
    return isinstance(v, RVector) and v.type in ("integer", "double") and not v.attrs


def _int_like(v):
    return isinstance(v, RVector) and v.type in ("integer", "logical")


def _method_call(call, name):
    """R's header for an error in a method: the call as written, under the method's name (seq.default(1, ...))."""
    from .values import written_args
    return Lang(sym(name), written_args(call))


def _framed(e):
    e.frames = ("seq", "seq.default")
    return e


def _seq_error(message, call):
    return _framed(RError(message, _method_call(call, "seq.default")))


def _ints(a, n):
    with mem.reserve(n, "integer"):
        return RVector("integer", list(range(a, a + n)))


def _length_out(sess, v, call):
    """length.out: a non-negative number, rounded up (R: seq(1, 10, length.out = 2.5) has 3 elements); its
    first element, with R's warning when there are more."""
    if isinstance(v, RVector) and v.type in ORDER and v.data:
        e = v.data[0]
        if e is not None and e == e and not math.isinf(e) and e >= 0:
            if len(v.data) > 1:
                sess.warn("first element used of 'length.out' argument", call)
            return int(math.ceil(e))
    if isinstance(v, RVector) and not v.data:
        raise NotSupported("seq() with an empty length.out")
    raise _seq_error("'length.out' must be a non-negative number", call)


def seq(sess, call, args):
    from_, to, by = _arg(args, "from"), _arg(args, "to"), _arg(args, "by")
    if has_class(from_ if from_ is not None else to, "Date"):
        from . import dates
        return dates.seq(sess, call, args)
    if has_class(to, "Date") or has_class(from_, "difftime") or has_class(to, "difftime"):
        raise NotSupported("seq() with these classed endpoints")
    if any(has_class(by, c) for c in ("Date", "difftime", "POSIXt")):
        # (R's arithmetic on them is an error, Ops.Date's or `/.difftime`'s; never read as plain numbers)
        raise NotSupported("seq() with a by of this class")
    lo, along = _arg(args, "length.out"), _arg(args, "along.with")
    for name, _ in args:
        if name not in ("from", "to", "by", "length.out", "along.with"):
            raise NotSupported("seq() with other arguments")
    n = None
    if along is not None:
        n = _len_of(along)
        if n is None:
            raise NotSupported("seq(along.with =) of this kind of value")
    elif lo is NULL:
        # (an explicit length.out = NULL without along.with, R 4.5.3: seq(1, 5, length.out = NULL) is an error)
        raise _seq_error("'length.out' must be of length 1", call)
    elif lo is not None:
        if has_class(lo, "factor"):
            # (R: length checks, then Math.factor's error; refused rather than read as its codes)
            raise NotSupported("seq(length.out =) of a factor")
        n = _length_out(sess, lo, call)
    given = [x is not None for x in (from_, to, by)]
    if all(given) and n is not None:
        raise _seq_error("too many arguments", call)
    mc = _method_call(call, "seq.default")
    if n is None:
        if from_ is not None and to is None and by is None:
            # seq(x): 1:x for one number, else along x
            if isinstance(from_, RVector) and len(from_.data) == 1 and from_.type in ("integer", "double"):
                _scalar(from_, "from", mc)
                return _colon(sess, from_, RVector("integer", [1]), from_, call)
            k = _len_of(from_)
            if k is None:
                raise NotSupported("seq() of this kind of value")
            return _ints(1, k)
        if by is None:
            # seq(from, to): from:to, each end checked as seq.default checks it (a missing end is 1)
            for v, what in ((from_, "from"), (to, "to")):
                if v is not None:
                    _scalar(v, what, mc)
            one = RVector("integer", [1])
            return _colon(sess, None, from_ if from_ is not None else one, to if to is not None else one, call)
        _factor_by(sess, from_, to, by, call)
        return _seq_by(from_, to, by, call)
    if along is not None and lo is NULL and n and from_ is None and to is None and by is None:
        # (an explicit length.out = NULL beside along.with gives doubles, R 4.5.3:
        # typeof(seq(length.out = NULL, along.with = 1L)) is "double"; none is integer(0))
        with mem.reserve(n, "double"):
            return RVector("double", [float(i) for i in range(1, n + 1)])
    return _seq_length(from_, to, by, lo if along is None else None, n, call)


def _colon(sess, x, a, b, call):
    """a:b for seq, an error in it under R's header (seq(x) writes 1:x's header as seq's, seq(from, to) as
    from:to's)."""
    from .base import colon
    where = call if x is not None else Lang(sym(":"), [(None, sym("from")), (None, sym("to"))])
    try:
        return colon(sess, where, [(None, a), (None, b)])
    except RError as e:
        if e.call is where and x is None:
            _framed(e)
        raise


def _factor_by(sess, from_, to, by, call):
    """seq(from, to, by) with a factor by: the warning that it has no quotient, then the error for one (R 4.5.3:
    seq(1, 2, by = factor(1)) is "invalid '(to - from)/by'").  R's warning also names a call of its own; Rill's
    names none.  A factor end is refused."""
    if not any(has_class(v, "factor") for v in (from_, to, by)):
        return
    mc = _method_call(call, "seq.default")
    a = 1.0 if from_ is None else _scalar(from_, "from", mc)
    b = 1.0 if to is None else _scalar(to, "to", mc)
    if a == b == 0:
        # (zero ends come before by is used: seq(0, 0, by = factor(1)) is 0, R 4.5.3)
        return
    if has_class(from_, "factor") or has_class(to, "factor"):
        raise NotSupported("seq() with by and a factor end")
    _by(by, mc)
    sess.warn("'/' is not meaningful for ordered factors" if has_class(by, "ordered") else
              "\u2018/\u2019 not meaningful for factors", caller=False)
    raise _seq_error("invalid '(to - from)/by'", call)


def _seq_by(from_, to, by, call):
    mc = _method_call(call, "seq.default")
    a = 1.0 if from_ is None else _scalar(from_, "from", mc)
    b = 1.0 if to is None else _scalar(to, "to", mc)
    if a == b:
        # (equal ends, R 4.5.3: zero ends give `to` itself, its type, sign and name, whatever by is, even NA or of
        # length 2: seq(FALSE, 0L, by = NA) is 0L, seq(-0, 0, by = 1) +0, seq(0, -0, by = 1) -0; other equal ends
        # give `from` itself for any one by but NaN or NA: seq(TRUE, 1, by = Inf) is TRUE, seq(c(a = 1), 1, by = 1)
        # keeps "a")
        if a == 0:
            return _end(to)
        if isinstance(by, RVector) and by.type in ORDER and len(by.data) == 1:
            e = by.data[0]
            if e is None or e != e:
                raise _seq_error("invalid '(to - from)/by'", call)
            return _end(from_) if from_ is not None else _one("double", a)
    s = _by(by, mc)
    as_int = _int_like(from_) and _int_like(to) and _int_like(by)
    delta = b - a
    half = math.isinf(delta)
    if math.isinf(s) and not all(v is None or _plain_number(v) for v in (from_, to, by)):
        # (an infinite by with a logical, classed or attributed argument: R keeps from's type and by's
        # attributes, or a class's arithmetic errors; not fitted)
        raise NotSupported("seq() with an infinite by of this kind")
    # (where to - from overflows, at half scale: exact, as halving a double is)
    q = 2 * ((b / 2 - a / 2) / s) if half else (delta / s if s == s and s != 0 else math.nan)
    # (the quotient is checked first, then ends a tiny span apart give `from`, R 4.5.3: seq(1, 1 + 2^-50, by = -1)
    # is "wrong sign in 'by' argument", by = -Inf or an underflowing -1e308 gives from, by = 2^-81 is "'by'
    # argument is much too small", an NA, NaN or zero by "invalid '(to - from)/by'")
    if q != q or math.isinf(q):
        raise _seq_error("invalid '(to - from)/by'", call)
    if q < 0:
        raise _seq_error("wrong sign in 'by' argument", call)
    if q > INT_MAX:
        raise _seq_error("'by' argument is much too small", call)
    if not half and abs(delta) < TINY_SPAN * max(abs(a), abs(b)):
        return _one("double", a)
    n = int(math.floor(q + BY_FUZZ))
    if as_int:
        a, s = int(a), int(s)
        with mem.reserve(n + 1, "integer"):
            return RVector("integer", [a + i * s for i in range(n + 1)])
    with mem.reserve(n + 1, "double"):
        if half:
            a2, s2 = a / 2, s / 2
            xs = [2 * (a2 + i * s2) for i in range(n + 1)]
        else:
            xs = [a + i * s for i in range(n + 1)]
        # (the last element never passes `to`: it is `to` itself)
        if (s > 0 and xs[-1] > b) or (s < 0 and xs[-1] < b):
            xs[-1] = b
        return RVector("double", xs)


def _one(rtype, a):
    with mem.reserve(1, rtype):
        return RVector(rtype, [_CONV[rtype](a)])


_CONV = {"logical": bool, "integer": int, "double": float}


def _end(v):
    """A copy of a seq end (one element), with its name."""
    nm = _names(v)
    with mem.reserve(1, v.type, *([(1, "character")] if nm is not None else [])):
        out = RVector(v.type, list(v.data))
        if nm is not None:
            out.attrs = {"names": RVector("character", list(nm.data))}
        return out


def _seq_length(from_, to, by, lo, n, call):
    """seq with n elements (length.out or along.with); lo is length.out's value, None for along.with."""
    mc = _method_call(call, "seq.default")
    if n == 0:
        # (the ends are checked first, R 4.5.3: seq(NA, 1, length.out = 0) is "'from' must be a finite number")
        for v, what in ((from_, "from"), (to, "to")):
            if isinstance(v, RVector) and v.type in ORDER:
                # (a number end only: seq("1", "2", length.out = 0) and seq(1i, length.out = 0) are integer(0))
                _scalar(v, what, mc)
        return _ints(1, 0)
    has_from, has_to, has_by = from_ is not None, to is not None, by is not None
    if not (has_from or has_to or has_by):
        return _ints(1, n)
    lo_int = lo is None or _int_like(lo)
    if has_from and has_to:
        a, b = _scalar(from_, "from", mc), _scalar(to, "to", mc)
        factors = has_class(from_, "factor") + has_class(to, "factor")
        if factors == 2 or factors and n > 2:
            # (only one factor end of two is answered, by its code, and only for one or two elements)
            raise NotSupported("seq(length.out =) with a factor end")
        if n <= 2:
            # (the ends themselves, of the higher of their types; seq(TRUE, FALSE, length.out = 2) is logical,
            # seq(1L, 5L, length.out = 2) integer, and seq(-0, 0, length.out = 2) is -0 then +0)
            rtype = max(from_.type, to.type, key=ORDER.index)
            with mem.reserve(n, rtype):
                return RVector(rtype, [_CONV[rtype](a), _CONV[rtype](b)][:n])
        if a == b:
            # (n copies of `from`, in from's type: seq(TRUE, 1L, length.out = 3) is TRUE TRUE TRUE, R 4.5.3)
            with mem.reserve(n, from_.type):
                return RVector(from_.type, [_CONV[from_.type](a)] * n)
        half = math.isinf(b - a)
        step = (b / 2 - a / 2) / (n - 1) if half else (b - a) / (n - 1)
        as_int = _int_like(from_) and _int_like(to) and lo_int and (half is False and step == int(step))
        if as_int:
            ia, istep = int(a), int(step)
            with mem.reserve(n, "integer"):
                return RVector("integer", [ia + i * istep if i < n - 1 else int(b) for i in range(n)])
        with mem.reserve(n, "double"):
            if half:
                xs = [2 * (a / 2 + i * step) for i in range(n)]
            else:
                xs = [a + i * step for i in range(n)]
            # (the ends themselves: seq(-0, 1, length.out = 3) starts at -0)
            xs[0], xs[-1] = a, b
            return RVector("double", xs)
    if has_class(by, "factor"):
        # (NA for each element in R 4.5.3, with a warning)
        raise NotSupported("seq(length.out =) with a factor by")
    for v, what in ((from_, "from"), (to, "to")):
        if has_class(v, "factor"):
            # (NA or an error in R 4.5.3, with a warning)
            _scalar(v, what, mc)
            raise NotSupported("seq(length.out =) with a factor end")
    s = 1.0 if not has_by else _scalar(by, "by", mc)
    # (with by given, its type and the end's decide; without it, length.out's too)
    step_int = _int_like(by) if has_by else lo_int
    if has_to and not has_from:
        b = _scalar(to, "to", mc)
        first = b - (n - 1) * s
        if _int_like(to) and step_int and -INT_MAX <= first <= INT_MAX:
            ib, istep = int(b), int(s)
            with mem.reserve(n, "integer"):
                return RVector("integer", [ib - (n - 1 - i) * istep for i in range(n)])
        with mem.reserve(n, "double"):
            if has_by:
                # (by given: counted back from `to`, R 4.5.3: seq(to = 1, by = 0.3, length.out = 4)[2] is
                # 0.40000000000000002)
                return RVector("double", [b - (n - 1 - i) * s for i in range(n)])
            # (no by: from = to - (n - 1) first, then from + i, the last element `to` itself, R 4.5.3:
            # seq(to = 0.1, length.out = 3)[2] is -0.89999999999999991, not -0.9)
            return RVector("double", [first + i * s for i in range(n - 1)] + [b])
    a = 1.0 if not has_from else _scalar(from_, "from", mc)
    last = a + (n - 1) * s
    if has_from and _int_like(from_) and step_int and -INT_MAX <= last <= INT_MAX:
        ia, istep = int(a), int(s)
        with mem.reserve(n, "integer"):
            return RVector("integer", [ia + i * istep for i in range(n)])
    with mem.reserve(n, "double"):
        if has_by:
            # (by given: from + 0 * by first, R 4.5.3: 1/seq(-0, by = 1, length.out = 2) is Inf 1)
            return RVector("double", [a + i * s for i in range(n)])
        # (no by: the first element is `from` itself, R 4.5.3: 1/seq(-0, length.out = 1) is -Inf)
        return RVector("double", [a] + [a + i * s for i in range(1, n)])


def _count(v, warn=None):
    """seq_len's length: the first element (a warning when there are more), at least 0."""
    if isinstance(v, RVector) and v.type in ("logical", "integer", "double", "character") and v.data:
        e = v.data[0]
        if v.type == "character":
            # (read as R reads a number: "0x2" is 2, "1_0" and "2L" are NA with the coercion warning)
            from .access import _parse_number
            e = _parse_number(e)
            if e is False:
                if warn is not None:
                    warn("NAs introduced by coercion", None)
                e = None
        if e is not None and e == e and not math.isinf(e) and e >= 0:
            return int(e)
    return None


def seq_len(sess, call, args):
    v = args[0][1]
    if isinstance(v, RVector) and len(v.data) > 1:
        # (before the coercion warning, R 4.5.3: seq_len(c("1_0", "2")))
        sess.warn("first element used of 'length.out' argument", call)
    n = _count(v, sess.warn)
    if n is None:
        raise RError("argument must be coercible to non-negative integer", call)
    return _ints(1, n)


def seq_along(sess, call, args):
    k = _len_of(args[0][1])
    if k is None:
        raise NotSupported("seq_along() of this kind of value")
    return _ints(1, k)


# ---------------------------------------------------------------- rep

def _number(e):
    """A count's element as a number, None for NA or NaN."""
    if e is None or e != e:
        return None
    return e


def _counts_ok(v, what, call):
    """rep's times: non-negative counts (2.9 is 2), R's "invalid 'times' argument" otherwise; checked without
    copying them."""
    if not isinstance(v, RVector) or v.type not in ORDER:
        if isinstance(v, RVector) and v.type == "character":
            raise NotSupported("rep() with character counts")
        raise RError("invalid '%s' argument" % what, call)
    for e in v.data:
        e = _number(e)
        if e is None or math.isinf(e) or e <= -1:
            raise RError("invalid '%s' argument" % what, call)


def _first_count(sess, v, what, call):
    """each or length.out: the first element, truncated (None for NA or none), R's warning for more or none;
    a negative one is R's "invalid '<what>' argument"."""
    if not isinstance(v, RVector) or v.type not in ORDER:
        raise NotSupported("rep() with this %s" % what)
    if len(v.data) != 1:
        sess.warn("first element used of '%s' argument" % what, call)
    if not v.data:
        return None
    e = _number(v.data[0])
    if e is None:
        return None
    if math.isinf(e):
        raise NotSupported("rep() with an infinite %s" % what)
    if e <= -1:
        raise RError("invalid '%s' argument" % what, call)
    # (truncated toward zero, so -0.5 is 0: R 4.5.3's rep(1, times = -0.5) is numeric(0))
    return int(e)


def _names(v):
    if not v.attrs:
        return None
    # (imported only for a value with attributes: a first import inside an operation is held memory its
    # reservation doesn't count, as rep(1L, n) would otherwise load the dates module)
    from .dates import one_extent_names
    return one_extent_names(v)


def _keep_factor(out, x, names, after_names=("class", "levels")):
    """out with x's names (when given), then, for a factor, its class and levels in R's order: rep and rep_len
    keep them as names, class, levels; rev, as `[` does, names, levels, class (R 4.5.3).  Other attributes
    are dropped."""
    attrs = {}
    if names is not None:
        attrs["names"] = names
    if is_factor(x):
        for k in after_names:
            attrs[k] = RVector("character", list(x.attrs[k].data))
    if attrs:
        out.attrs = attrs
    return out


def _factor_extra(x):
    """The reservation for the copies of a factor's levels and class (none for any other x)."""
    if not is_factor(x):
        return []
    return [(len(x.attrs["levels"].data) + len(x.attrs["class"].data), "character")]


def rep(sess, call, args):
    for name, _ in args:
        if name not in ("x", "times", "each", "length.out"):
            raise NotSupported("rep() with other arguments")
    x = _arg(args, "x")
    if x is None:
        raise NotSupported("rep() without x")
    times, each, lo = _arg(args, "times"), _arg(args, "each"), _arg(args, "length.out")
    out_len = None
    if lo is not None:
        out_len = _first_count(sess, lo, "length.out", call)
    if x is NULL:
        if out_len:
            sess.warn("'x' is NULL so the result will be NULL", call)
        return NULL
    if not isinstance(x, RVector):
        raise NotSupported("rep() of this kind of value")
    k = 1
    if each is not None:
        c = _first_count(sess, each, "each", call)
        k = 1 if c is None else c
    if x.data and k == 0 and out_len:
        # (nothing to repeat to a positive length, R 4.5.3; a zero-length x is filled with NA instead)
        raise RError("invalid 'each' argument", call)
    m = len(x.data) * k
    # (each first, then length.out or times: the result's length from the counts, before anything is built; a
    # zero-length x ignores times, R 4.5.3)
    per = None
    if out_len is not None:
        n = out_len
    elif times is not None and x.data:
        _counts_ok(times, "times", call)
        if len(times.data) == 1:
            n = int(times.data[0]) * m
        elif len(times.data) == m:
            per = times.data
            n = sum(int(t) for t in per)
        else:
            raise RError("invalid 'times' argument", call)
    else:
        n = m
    nm = _names(x)
    extra = ([(n, "character")] if nm is not None else []) + _factor_extra(x)
    def positions():
        # (each result element's position in x, computed as it is read: no index list)
        if per is not None:
            for p, t in enumerate(per):
                for _ in range(int(t)):
                    yield p // k
        else:
            for j in range(n):
                yield (j % m) // k
    with mem.reserve(n, x.type, *extra):
        if not m and n:
            # (a zero-length x to a positive length: NA, as x[1] is; names ""; a Date stays one)
            out = _keep_factor(RVector(x.type, [None] * n), x, RVector("character", [""] * n) if nm is not None else None)
            if has_class(x, "Date") or has_class(x, "difftime"):
                from .dates import restore
                return restore(out, x)
            return out
        out = RVector(x.type, [x.data[i] for i in positions()])
        out = _keep_factor(out, x, RVector("character", [nm.data[i] for i in positions()]) if nm is not None else None)
        if has_class(x, "Date") or has_class(x, "difftime"):
            # (rep() keeps a Date's or difftime's class and units, R 4.5.3: rep(as.Date(0), 2) is two Dates)
            from .dates import restore
            return restore(out, x)
        return out


def rep_len(sess, call, args):
    x, lo = _arg(args, "x"), _arg(args, "length.out")
    one = isinstance(lo, RVector) and len(lo.data) == 1 and lo.type in ORDER
    e = _number(lo.data[0]) if one else None
    if is_factor(x) and (e is None or math.isinf(e) or e <= -1):
        # (a factor's rep_len is rep(x, length.out =), R 4.5.3: an NA, NaN or infinite length is ignored, giving x
        # itself; rep's other cases, its warnings and errors under rep.default, aren't modelled yet)
        if not one or (e is not None and not math.isinf(e)):
            raise NotSupported("rep_len() of a factor with this length.out")
        extra = [(len(v.data), "character") for v in x.attrs.values()]
        with mem.reserve(len(x.data), x.type, *extra):
            return RVector(x.type, list(x.data), {k: RVector("character", list(v.data)) for k, v in x.attrs.items()})
    n = None
    if isinstance(lo, RVector) and len(lo.data) == 1 and lo.type in ORDER:
        e = _number(lo.data[0])
        if e is not None and not math.isinf(e) and e > -1:
            n = int(e)
    elif isinstance(lo, RVector) and lo.type == "character":
        raise NotSupported("rep_len() with a character length.out")
    if n is None:
        raise RError("invalid 'length.out' value", call)
    if x is NULL:
        if n:
            raise RError("cannot replicate NULL to a non-zero length", call)
        return NULL
    if not isinstance(x, RVector):
        raise NotSupported("rep_len() of this kind of value")
    m = len(x.data)
    # (no names, R 4.5.3, except a factor's, which keeps its names, class and levels; a zero-length x gives NA)
    dated = has_class(x, "Date") or has_class(x, "difftime")
    if dated and not x.data and n == 0:
        # (an empty Date to length 0 is itself, its dim kept: rep_len(as.Date(0) + array(integer(0), 0), 0) has
        # dim 0, R 4.5.3)
        return x
    # (a Date keeps its names too, a one-extent one's from its dimnames, and its class, R 4.5.3: rep_len(d, 3) of
    # Dates made from a table is labelled a b a)
    nm = _names(x) if is_factor(x) or dated else None
    extra = ([(n, "character")] if nm is not None else []) + _factor_extra(x)
    with mem.reserve(n, x.type, *extra):
        out = RVector(x.type, [x.data[i % m] for i in range(n)] if m else [None] * n)
        keep = None if nm is None else RVector("character", [nm.data[i % m] for i in range(n)] if m else [""] * n)
        out = _keep_factor(out, x, keep)
        if dated:
            from .dates import restore
            return restore(out, x)
        return out


def rev(sess, call, args):
    x = args[0][1]
    if x is NULL:
        return NULL
    if not isinstance(x, RVector):
        raise NotSupported("rev() of this kind of value")
    if not x.data:
        # (an empty x is returned as it is, its attributes kept: rev(matrix(logical(0), 0, 1)) is a 0 x 1 matrix,
        # R 4.5.3)
        return x
    nm = _names(x)
    extra = ([(len(x.data), "character")] if nm is not None else []) + _factor_extra(x)
    with mem.reserve(len(x.data), x.type, *extra):
        out = RVector(x.type, x.data[::-1])
        names = RVector("character", nm.data[::-1]) if nm is not None else None
        out = _keep_factor(out, x, names, ("levels", "class"))
        # (an array of one extent stays one, as x[length(x):1] does, R 4.5.3; one of three and more doesn't)
        from .dates import one_extent_kept, restore
        out = one_extent_kept(out, x)
        if has_class(x, "Date") or has_class(x, "difftime"):
            return restore(out, x)
        return out
