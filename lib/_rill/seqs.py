"""Rill's sequences and repetition (design/rill.md A3) in full: seq, seq_len, rep and rep_len, as R 4.5.3 gives them
(rill-tests/vec/).  A first-use module: Rill's start carries only their plain calls (seqrep.py), which hand every
other one to this.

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
- rep: arguments matched by name, as for a closure (rep(times = 2, x = 1:3)),
  any other evaluated and ignored; each first, then length.out (when it is given and not NA) or times, one
  count or one per element; a zero-length x filled with NA to length.out;
  NULL stays NULL.  An NA, infinite or empty each is 1, such a length.out is
  ignored, and only their first elements are used (with R's warning).  Counts
  may be strings or complex numbers, read as as.numeric() reads them.  A list
  is repeated element by element.  A zero-length
  x ignores times; each = 0 to a positive length.out is an error.  Counts are
  truncated toward zero first, so -0.5 is 0 and only -1 or less is invalid.
- seq's string ends are read as numbers; any argument but its five is
  reported, not evaluated.
- rep, rep_len and rev of a factor keep its levels and class (and names);
  other attributes are dropped.

Memory (design §8.5): each reserves its result (and its names) before
building anything; rep computes its length from the counts first and reads
each element's source position from them, so no index list is built.
"""

import math

from . import mem
from .eval import PLAIN, NotSupported, RError, _Literal, is_plain, method_call, plain_error
from .factors import is_factor
from .rare import LONGEST, first_number, framed, real_part
from .seqrep import (BY_FUZZ, INT_MAX, TINY_SPAN, _factor_extra, _ints, _keep_factor, _len_of, _names, _spaced)
from .values import NULL, Lang, RBuiltin, RClosure, RList, RVector, Sym, has_class

ORDER = ("logical", "integer", "double")
SEQ_FORMALS = ("from", "to", "by", "length.out", "along.with")


def _arg(args, formal, default=None):
    for name, v in args:
        if name == formal:
            return v
    return default


def _scalar(v, what, call):
    """A seq end or step: one finite number (R's "'from' must be a finite number")."""
    if isinstance(v, RVector) and v.type in ORDER and len(v.data) == 1:
        e = v.data[0]
        if e is not None and e == e and not math.isinf(e):
            return float(e)
        raise _framed(RError("'%s' must be a finite number" % what, call))
    if v is NULL or isinstance(v, (RVector, RList)) and len(v.data) != 1:
        raise _framed(RError("'%s' must be of length 1" % what, call))
    raise NotSupported("seq() with a %s of this type" % what)


def _by(v, call):
    """seq's by: one number, NA or NaN as NaN (the caller's "invalid '(to - from)/by'"), infinities kept."""
    if isinstance(v, (RVector, RList)) and v.attrs and "class" in v.attrs:
        # (a factor's or Date's own arithmetic, in R)
        raise NotSupported("seq() with a classed by")
    if len(v.data if isinstance(v, (RVector, RList)) else ()) == 1 and (isinstance(v, RList) or v.type == "character"):
        raise plain_error("non-numeric argument to binary operator")
    if isinstance(v, RVector) and v.type in ORDER and len(v.data) == 1:
        e = v.data[0]
        return math.nan if e is None else float(e)
    return _scalar(v, "by", call)


def _int_like(v):
    return isinstance(v, RVector) and v.type in ("integer", "logical")


def _framed(e):
    e.frames = ("seq", "seq.default")
    return e


def _seq_error(message, call):
    return _framed(RError(message, method_call(call, "seq.default")))


def _length_out(sess, v, call):
    """length.out, rounded up (R: seq(1, 10, length.out = 2.5) has 3 elements, seq(1, 3, length.out = -0.5) none):
    its first element, with R's warning when there are more, or -1 for one that is no count, an error only after the
    ends' own (seq).  It is rounded before it is checked, so a string or a list is an error of the rounding
    (R 4.5.3)."""
    if v is NULL or isinstance(v, (RVector, RList)) and not v.data:
        raise _seq_error("'length.out' must be of length 1", call)
    if _len_of(v) is None:
        raise NotSupported("seq(length.out =) of this kind of value")
    if _len_of(v) > 1:
        sess.warn("first element used of 'length.out' argument", call)
    unrounded(v)
    if not isinstance(v, RVector) or v.type not in ORDER:
        raise plain_error("unimplemented complex function" if isinstance(v, RVector) and v.type == "complex" else
                          "non-numeric argument to mathematical function")
    e = v.data[0]
    if e is None or e != e or math.isinf(e) or e <= -1:
        return -1
    return int(math.ceil(e))


def unrounded(v):
    """R's error for a classed length.out whose class has no ceiling() (a difftime has one: R 4.5.3)."""
    if not (getattr(v, "attrs", None) and "class" in v.attrs) or has_class(v, "difftime"):
        return
    if has_class(v, "Date"):
        raise plain_error('ceiling not defined for "Date" objects')
    if is_factor(v):
        raise plain_error("\u2018ceiling\u2019 not meaningful for factors")
    raise NotSupported("seq(length.out =) of this kind of value")


def seq(sess, call, args):
    if args and has_class(args[0][1], "Date"):
        # (R dispatches on the call's first argument, whichever it is; seq.Date ignores arguments but its own,
        # silently and unevaluated, R 4.5.3)
        from . import dates
        return dates.seq(sess, call, [a for a in args if a[0] in SEQ_FORMALS])
    from_, to, by = _arg(args, "from"), _arg(args, "to"), _arg(args, "by")
    if has_class(from_, "difftime") or has_class(to, "difftime"):
        from .dates import sequence
        return sequence(sess, call, args)
    dated = has_class(from_, "Date"), has_class(to, "Date")
    if any(dated):
        date_from, date_to = from_, to
        from_, to = (v if v is None else _undated(v, d) for v, d in zip((from_, to), dated))
    lo, along = _arg(args, "length.out"), _arg(args, "along.with")
    n = None
    if along is not None:
        n = _len_of(along)
        if n is None:
            raise NotSupported("seq(along.with =) of this kind of value")
    elif lo is NULL:
        # (an explicit length.out = NULL without along.with, R 4.5.3: seq(1, 5, length.out = NULL) is an error)
        raise _seq_error("'length.out' must be of length 1", call)
    elif lo is not None:
        n = _length_out(sess, lo, call)
    extra = [name for name, _ in args if name not in SEQ_FORMALS]
    if extra:
        # (never evaluated, and reported before the ends are checked, R 4.5.3)
        from .deparse import deparse_lines
        head = method_call(call, "seq.default")
        if is_plain(head):
            raise NotSupported("seq() with other arguments and a value of this kind in its call")
        head = deparse_lines(_plain_constants(head))
        if len(head) > 1:
            raise NotSupported("seq() with other arguments in a call of several lines")
        # (a warning without a call, which its text names)
        sess.warn("In %s :\n extra argument%s %s will be disregarded" % (
            head[0], "s" if len(extra) > 1 else "",
            ", ".join("\u2018%s\u2019" % (name or "") for name in extra) if any(extra) else ""), None, caller=False)
    given = [x is not None for x in (from_, to, by)]
    mc = method_call(call, "seq.default")
    alone = n is None and from_ is not None and to is None and by is None and not extra
    if not alone:
        ends = [(v, what) for v, what in ((from_, "from"), (to, "to")) if v is not None]
        for v, what in ends:
            # (both ends' lengths before either's value: R 4.5.3, seq(NA, character(0)) is "'to' must be of length 1")
            if v is NULL or isinstance(v, (RVector, RList)) and len(v.data) != 1:
                _scalar(v, what, mc)
        if any(isinstance(v, RList) for v, _ in ends):
            raise NotSupported("seq() with a list end")
    if not alone and any(isinstance(v, RVector) and v.type == "character" for v in (from_, to)):
        # (a string end is read as as.numeric() reads it, from checked before to is read: R 4.5.3, seq("a", "b") has
        # one coercion warning)
        if from_ is not None:
            from_ = _string_end(sess, from_, "from", call, mc)
        if to is not None:
            to = _string_end(sess, to, "to", call, mc)
    if n is not None and (n < 0 or n and all(given)):
        # (after the ends' own checks, R 4.5.3)
        for v, what in ends:
            if isinstance(v, RVector) and v.type in ORDER:
                _scalar(v, what, mc)
        raise _seq_error("'length.out' must be a non-negative number" if n < 0 else "too many arguments", call)
    if any(dated) and by is not None and (n is None or n):
        return _dated(sess, call, date_from, date_to, by, lo if along is None else None, n, dated)
    if any(dated) and n is not None and n > 2:
        out = _dated_ends(sess, call, date_from, from_, to, n, dated)
        if out is not None:
            return out
    if n is None:
        if alone:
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
        return _seq_by(from_, to, by, call, sess)
    if (along is not None and lo is not None or extra) and n and from_ is None and to is None and by is None:
        # (any other argument beside length.out or along.with gives doubles, R 4.5.3: typeof(seq(length.out = NULL,
        # along.with = 1L)) and typeof(seq(length.out = 3, zz = 1)) are "double"; none is integer(0))
        with mem.reserve(n, "double"):
            return RVector("double", [float(i) for i in range(1, n + 1)])
    return _seq_length(from_, to, by, lo if along is None else None, n, call, sess)


NO_DATE_DIVIDE = '/ not defined for "Date" objects'
NO_DATE_FROM = 'can only subtract from "Date" objects'


def _undated(v, dated=True):
    """A Date as its days."""
    if not dated:
        return v
    nm = _names(v)
    return RVector(v.type, v.data, {"names": nm} if nm is not None else None)


def _dated(sess, call, date_from, date_to, by, lo, n, dated):
    """seq.default of an end that is a Date, where the call's first argument isn't one, with by: R's own arithmetic on
    it.  With a length the result is Dates; without one it is an error, once the ends and by have been checked,
    except where both ends are day 0 (R 4.5.3)."""
    from .dates import restore
    from_, to = (v if v is None else _undated(v, d) for v, d in zip((date_from, date_to), dated))
    if n is not None:
        return restore(_seq_length(from_, to, by, lo, n, call, sess), date_from if dated[0] else date_to)
    mc = method_call(call, "seq.default")
    a, b = (1.0 if v is None else _scalar(v, what, mc) for v, what in ((from_, "from"), (to, "to")))
    if dated[0] and not dated[1]:
        raise plain_error(NO_DATE_FROM)
    if a == b == 0:
        return restore(_end(to), date_to)
    if _len_of(by) != 1:
        raise _seq_error("'by' must be of length 1", call)
    if not dated[0]:
        raise plain_error(NO_DATE_DIVIDE)
    _check_by(a, b, _by(by, mc), call)
    raise plain_error('abs not defined for "Date" objects')


def _dated_ends(sess, call, date_from, from_, to, n, dated):
    """seq.default(from, to, length.out = n) and its kin, n past 2, with no by and an end that is a Date, not the first
    argument: whole days from from, as doubles, or where the ends are equal n copies of from (R 4.5.3)."""
    from .dates import restore
    if from_ is not None and to is not None:
        mc = method_call(call, "seq.default")
        if _scalar(from_, "from", mc) == _scalar(to, "to", mc):
            if not dated[0]:
                return None
            nm = _names(from_)
            with mem.reserve(n, from_.type, *([(n, "character")] if nm is not None else [])):
                out = RVector(from_.type, list(from_.data) * n)
                if nm is not None:
                    out.attrs = {"names": RVector("character", list(nm.data) * n)}
                return restore(out, date_from)
        if not all(dated):
            raise plain_error(NO_DATE_FROM if dated[0] else NO_DATE_DIVIDE)
        if n <= LONGEST:
            # (each date between is from plus a time, which is rounded to days, halves to even: R 4.5.3, from day 1 to
            # day 4 in five dates is 1 2 3 3 4)
            a, b = float(from_.data[0]), float(to.data[0])
            step = (b - a) / (n - 1)
            with mem.reserve(n, "double"):
                return RVector("double", [a, *(a + round(i * step) for i in range(1, n - 1)), b])
    ends = (v if v is None else RVector("double", [float(e) if e is not None else None for e in v.data])
            for v in (from_, to))
    return _seq_length(*ends, None, None, n, call, sess)


def _plain_constants(e, depth=0):
    """A call as seq.default's warning writes it: an integer constant without its L, any NA as NA (R 4.5.3: seq(5L,
    zz = NA_character_) is "In seq.default(5, zz = NA) :")."""
    if isinstance(e, Lang):
        if depth > 50:
            raise NotSupported("seq() with other arguments in a call this deep")
        return Lang(_plain_constants(e.fn, depth + 1), [(k, _plain_constants(v, depth + 1)) for k, v in e.args], e.attrs)
    if isinstance(e, _Literal):
        # (a value do.call() put in the call)
        e = e.value
    if isinstance(e, RVector):
        if len(e.data) != 1 or e.attrs or e.type == "integer" and e.data[0] is not None and abs(e.data[0]) >= 100000:
            raise NotSupported("seq() with other arguments and a value of this kind in its call")
        if e.data[0] is None:
            return RVector("logical", [None])
        return RVector("double", [float(e.data[0])]) if e.type == "integer" else e
    if e is NULL or isinstance(e, Sym):
        return e
    raise NotSupported("seq() with other arguments and a value of this kind in its call")


def _string_end(sess, v, what, call, mc):
    """A seq end, a string made the double it reads as; checked as every end is."""
    if isinstance(v, RVector) and v.type == "character" and len(v.data) == 1:
        with mem.reserve(1, "double"):
            v = RVector("double", [first_number(sess, v, call)])
    if v is NULL or isinstance(v, RVector) and v.type in ORDER or isinstance(v, RVector) and len(v.data) != 1:
        _scalar(v, what, mc)
    return v


def _colon(sess, x, a, b, call):
    """a:b for seq, an error in it under R's header (seq(x) writes 1:x's header as seq's, seq(from, to) as
    from:to's)."""
    from .base import colon
    where = call if x is not None else PLAIN
    try:
        return colon(sess, where, [(None, a), (None, b)])
    except RError as e:
        if e.call is where and x is None:
            _framed(e)
        raise


def _plain_ends(*ends):
    for v in ends:
        if isinstance(v, RVector) and v.attrs and "class" in v.attrs:
            # (a factor's own arithmetic, in R)
            raise NotSupported("seq() with a classed end")


def _seq_by(from_, to, by, call, sess=None):
    if sess is not None and is_factor(by):
        from .vecchecks import factor_by
        factor_by(sess, from_, to, by, call)
    _plain_ends(from_, to)
    mc = method_call(call, "seq.default")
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
    q, delta, half = _check_by(a, b, s, call)
    if not half and abs(delta) < TINY_SPAN * max(abs(a), abs(b)):
        # (from itself, its type and name: seq(TRUE, 1 + 1e-15, by = 1) is TRUE, R 4.5.3)
        return _end(from_) if from_ is not None else _one("double", a)
    n = int(math.floor(q + BY_FUZZ))
    if as_int:
        a, s = int(a), int(s)
        with mem.reserve(n + 1, "integer"):
            return _one_named(RVector("integer", [a + i * s for i in range(n + 1)]), from_, by, sess)
    with mem.reserve(n + 1, "double"):
        if half:
            a2, s2 = a / 2, s / 2
            xs = [2 * (a2 + i * s2) for i in range(n + 1)]
        else:
            xs = [a + i * s for i in range(n + 1)]
        # (the last element never passes `to`: it is `to` itself)
        if (s > 0 and xs[-1] > b) or (s < 0 and xs[-1] < b):
            xs[-1] = b
        return _one_named(RVector("double", xs), from_, by, sess)


def _check_by(a, b, s, call):
    """(to - from)/by, to - from and whether that overflows, or R's error for a by that can't lead from a to b."""
    delta = b - a
    half = math.isinf(delta)
    # (where to - from overflows, at half scale: exact, as halving a double is)
    q = math.nan if s != s or s == 0 else 2 * ((b / 2 - a / 2) / s) if half else delta / s
    # (the quotient is checked first, then ends a tiny span apart give `from`, R 4.5.3: seq(1, 1 + 2^-50, by = -1)
    # is "wrong sign in 'by' argument", by = -Inf or an underflowing -1e308 gives from, by = 2^-81 is "'by'
    # argument is much too small", an NA, NaN or zero by "invalid '(to - from)/by'")
    if q != q or math.isinf(q):
        raise _seq_error("invalid '(to - from)/by'", call)
    if q < 0:
        raise _seq_error("wrong sign in 'by' argument", call)
    if q > INT_MAX:
        raise _seq_error("'by' argument is much too small", call)
    return q, delta, half


def _one_named(out, end, by, sess=None):
    """out, a seq from `end` in steps of by, with the name of its only element: end's, else by's, as R's end + 0 * by
    has it (R 4.5.3: seq(c(a = 1), 5, by = 10) is named a); a longer one has none.  A matrix gives an only element its
    shape, and a longer sequence R's warnings of the arithmetic that drops it."""
    shaped = [v is not None and v.attrs is not None and "dim" in v.attrs for v in (by, end)]
    if any(shaped):
        if len(out.data) == 1:
            out.attrs = {k: v for k, v in (end if shaped[1] else by).attrs.items() if k in ("dim", "dimnames")}
            return out
        for order in ("vector-array", "array-vector")[out.type == "integer" or not shaped[0]:1 + shaped[1]]:
            sess.warn("Recycling array of length 1 in %s arithmetic is deprecated.\n  Use c() or as.vector() instead."
                      % order, None, caller=False)
        return out
    if len(out.data) == 1:
        for v in (end, by):
            nm = None if v is None else _names(v)
            if nm is not None:
                with mem.reserve(1, "character"):
                    out.attrs = {"names": RVector("character", list(nm.data))}
                break
    return out


def _one(rtype, a):
    with mem.reserve(1, rtype):
        return RVector(rtype, [_CONV[rtype](a)])


_CONV = {"logical": bool, "integer": int, "double": float}


def _end(v):
    """A copy of a seq end (one element), with its name or its shape."""
    nm = _names(v)
    with mem.reserve(1, v.type, *([(1, "character")] if nm is not None else [])):
        out = RVector(v.type, list(v.data))
        if v.attrs and "dim" in v.attrs:
            # (a one-cell matrix stays one: seq(matrix(1), 1, by = 1), R 4.5.3)
            out.attrs = {k: a for k, a in v.attrs.items() if k in ("dim", "dimnames")}
            return out
        if nm is not None:
            out.attrs = {"names": RVector("character", list(nm.data))}
        return out


def _seq_length(from_, to, by, lo, n, call, sess=None):
    """seq with n elements (length.out or along.with); lo is length.out's value, None for along.with."""
    mc = method_call(call, "seq.default")
    if n == 0:
        # (the ends are checked first, R 4.5.3: seq(NA, 1, length.out = 0) is "'from' must be a finite number")
        for v, what in ((from_, "from"), (to, "to")):
            if v is NULL or isinstance(v, RVector) and v.type in ORDER:
                # (a number end only: seq(1i, length.out = 0) is integer(0))
                _scalar(v, what, mc)
        return _ints(1, 0)
    _plain_ends(from_, to)
    has_from, has_to, has_by = from_ is not None, to is not None, by is not None
    if n > LONGEST:
        ends = [_scalar(v, what, mc) for v, what in ((from_, "from"), (to, "to"))
                if isinstance(v, RVector) and v.type in ORDER]
        raise plain_error("invalid 'times' value" if len(ends) == 2 and ends[0] == ends[1] else
                          "result would be too long a vector")
    if not (has_from or has_to or has_by):
        return _ints(1, n)
    lo_int = lo is None or _int_like(lo)
    if has_from and has_to:
        a, b = _scalar(from_, "from", mc), _scalar(to, "to", mc)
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
    if has_by:
        end = to if has_to else from_
        if isinstance(end, RVector) and end.type in ORDER:
            # (the end is checked before by is used, R 4.5.3)
            _scalar(end, "to" if has_to else "from", mc)
        if not isinstance(by, (RVector, RList)) or by.attrs and not set(by.attrs) <= {"names", "dim", "dimnames"}:
            # (a NULL by gives numeric(0) in R 4.5.3, a class its own arithmetic)
            raise NotSupported("seq(length.out =) with this kind of by")
        if isinstance(by, RList) or by.type == "character":
            raise plain_error("non-numeric argument to binary operator")
        if len(by.data) != 1:
            # (recycled in R: seq(1, by = c(1, 2), length.out = 4) is 1 3 3 7)
            raise NotSupported("seq(length.out =) with by of more or less than one element")
    if has_by:
        if by.type not in ORDER:
            raise NotSupported("seq(length.out =) with this kind of by")
        # (not checked to be finite, R 4.5.3: seq(1, by = Inf, length.out = 2) is NaN Inf)
        s = by.data[0]
        if s is None or s != s or math.isinf(s):
            return _no_step(from_, to, by, s, n, mc, sess)
        s = float(s)
    else:
        s = 1.0
    # (with by given, its type and the end's decide; without it, length.out's too)
    step_int = _int_like(by) if has_by else lo_int
    if has_to and not has_from:
        b = _scalar(to, "to", mc)
        first = b - (n - 1) * s
        if _int_like(to) and step_int and -INT_MAX <= first <= INT_MAX:
            ib, istep = int(b), int(s)
            with mem.reserve(n, "integer"):
                out = RVector("integer", [ib - (n - 1 - i) * istep for i in range(n)])
                return _one_named(out, to, by, sess) if has_by else out
        with mem.reserve(n, "double"):
            if has_by:
                # (by given: counted back from `to`, R 4.5.3: seq(to = 1, by = 0.3, length.out = 4)[2] is
                # 0.40000000000000002)
                return _one_named(RVector("double", [b - (n - 1 - i) * s for i in range(n)]), to, by, sess)
            return RVector("double", _spaced(first, b, n))
    a = 1.0 if not has_from else _scalar(from_, "from", mc)
    last = a + (n - 1) * s
    if has_from and _int_like(from_) and step_int and -INT_MAX <= last <= INT_MAX:
        ia, istep = int(a), int(s)
        with mem.reserve(n, "integer"):
            out = RVector("integer", [ia + i * istep for i in range(n)])
            return _one_named(out, from_, by, sess) if has_by else out
    with mem.reserve(n, "double"):
        if has_by:
            # (by given: from + 0 * by first, R 4.5.3: 1/seq(-0, by = 1, length.out = 2) is Inf 1)
            return _one_named(RVector("double", [a + i * s for i in range(n)]), from_, by, sess)
        return RVector("double", _spaced(a, last, n))


def _no_step(from_, to, by, s, n, mc, sess):
    """seq(length.out = n) in steps of an NA, NaN or infinite by: R's arithmetic, end + i * by."""
    end, sign, steps = (to, -1, range(n - 1, -1, -1)) if to is not None else (from_, 1, range(n))
    a = 1.0 if end is None else _scalar(end, "from" if to is None else "to", mc)
    if s is None and end is not None and _int_like(end) and _int_like(by):
        with mem.reserve(n, "integer"):
            return _one_named(RVector("integer", [None] * n), end, by, sess)
    with mem.reserve(n, "double"):
        return _one_named(RVector("double", [None if s is None else a + sign * (i * s) for i in steps]), end, by, sess)


def seq_len(sess, call, args):
    v = args[0][1]
    if _len_of(v) != 1 and (v is NULL or isinstance(v, (RVector, RList))):
        # (before the coercion warning, R 4.5.3: seq_len(c("1_0", "2")); and for no element at all)
        sess.warn("first element used of 'length.out' argument", call)
    n = first_number(sess, v)
    if n is None or math.isinf(n) or n < 0:
        raise RError("argument must be coercible to non-negative integer", call)
    if n > LONGEST:
        raise RError("result would be too long a vector", call)
    return _ints(1, int(n))


# ---------------------------------------------------------------- rep

def _bad_count(e):
    """Whether a count is one R refuses: NA, NaN, infinite, -1 or less, or past the longest vector.  (Truncated toward
    zero first, so -0.5 is 0: R 4.5.3's rep(1, times = -0.5) is numeric(0).)"""
    return e is None or e != e or not -1 < e <= LONGEST


def _times(sess, v):
    """rep's times as numbers, every one coerced (with one warning, however many it is for) before any is checked;
    numbers as they are, uncopied.  Strings, complex numbers and a list of single values, each coerced alone, are read
    as as.numeric() reads them (R 4.5.3: rep(1:2, c("1", "2")) is 1 2 2)."""
    if v is NULL or isinstance(v, RVector) and v.type in ORDER:
        return () if v is NULL else v.data
    if isinstance(v, RVector) and v.type in ("character", "complex"):
        parts = [v]
    elif isinstance(v, RList) and all(isinstance(e, (RVector, RList, RBuiltin, RClosure)) or e is NULL for e in v.data):
        for e in v.data:
            if not isinstance(e, (RVector, RList)) or len(e.data) > 1:
                raise plain_error("'list' object cannot be coerced to type 'double'")
        # (an element that is itself a list, or of length 0, is an NA: R 4.5.3)
        parts = [e if isinstance(e, RVector) and e.data else RVector("logical", [None]) for e in v.data]
    elif isinstance(v, (RBuiltin, RClosure)):
        raise plain_error("cannot coerce type '%s' to vector of type 'double'" % (
            "closure" if isinstance(v, RClosure) else v.typeof if hasattr(v, "typeof") else "builtin"))
    else:
        raise NotSupported("rep() with this kind of times")
    from .errors import signalled_after
    out = []
    for p in parts:
        with signalled_after(sess):
            seen = len(sess.warnings)
            if p.type == "character":
                out.extend(first_number(sess, RVector("character", [e])) for e in p.data)
            elif p.type == "complex":
                out.extend(real_part(sess, e) for e in p.data)
            else:
                out.append(p.data[0])
            del sess.warnings[seen + 1:]
    return out


def _first_count(sess, v, what, call):
    """each or length.out: the first element, truncated (None for NA, an infinity or none, which R ignores), its
    coercion's warning, then R's for more or fewer than one; an invalid one is R's "invalid '<what>' argument"."""
    k = _len_of(v)
    if k is None or isinstance(v, Lang):
        raise NotSupported("rep() with this %s" % what)
    e = first_number(sess, v)
    if k != 1:
        sess.warn("first element used of '%s' argument" % what, call)
    if e is None or math.isinf(e):
        return None
    if _bad_count(e):
        raise RError("invalid '%s' argument" % what, call)
    return int(e)


def rep(sess, call, args):
    """rep(x, times, length.out, each, ...): its other arguments are evaluated and ignored, as R's primitive does.
    (A factor's, Date's or difftime's errors and warnings name rep itself, not R's method for it.)"""
    x = _arg(args, "x")
    if (isinstance(x, RVector) and x.attrs and "class" in x.attrs and x is not args[0][1]
            and not (getattr(args[0][1], "attrs", None) and "class" in args[0][1].attrs)):
        # (R dispatches on the call's first argument: a factor or Date that isn't it is repeated as its codes or
        # days, R 4.5.3: rep(times = 2, x = factor("u")) is 1 1)
        nm = _names(x)
        x = RVector(x.type, x.data, {"names": nm} if nm is not None else None)
    elif is_factor(x) and x is not args[0][1] and (has_class(args[0][1], "Date") or has_class(args[0][1], "difftime")):
        # (the first argument's method drops the levels and keeps the class, a factor R can't print)
        raise NotSupported("rep() of a factor given after a Date or difftime")
    if x is None:
        if not args:
            return NULL
        raise RError("attempt to replicate an object of type 'symbol'", call)
    times, each, lo = _arg(args, "times"), _arg(args, "each"), _arg(args, "length.out")
    out_len = None
    if lo is not None:
        out_len = _first_count(sess, lo, "length.out", call)
    k = 1
    if each is not None:
        c = _first_count(sess, each, "each", call)
        k = 1 if c is None else c
    if x is NULL:
        if out_len:
            sess.warn("'x' is NULL so the result will be NULL", call)
        return NULL
    if isinstance(x, (Sym, Lang, RClosure)):
        kind = "symbol" if isinstance(x, Sym) else "language" if isinstance(x, Lang) else "closure"
        raise RError("attempt to replicate an object of type '%s'" % kind, call)
    if not isinstance(x, RVector):
        from .frames import is_df
        if not isinstance(x, RList) or x.attrs and "class" in x.attrs and not is_df(x):
            raise NotSupported("rep() of this kind of value")
    if x.data and k == 0 and out_len:
        # (nothing to repeat to a positive length, R 4.5.3; a zero-length x is filled with NA instead)
        raise RError("invalid 'each' argument", call)
    if times is None or not x.data or out_len is not None:
        # (a zero-length x or a length.out ignores times, unread, R 4.5.3)
        return _repeated(x, k, None, out_len)
    held = 0 if isinstance(times, RVector) and times.type in ORDER else _len_of(times) or 0
    with mem.reserve(held, "double"):
        counts = _times(sess, times)
        m = len(x.data) * k
        if len(counts) not in (1, m) or any(map(_bad_count, counts)):
            raise RError("invalid 'times' argument", call)
        if len(counts) == 1:
            n = int(counts[0]) * m
        else:
            n = sum(map(int, counts))
        if n > LONGEST:
            raise RError("invalid 'times' argument", call)
        return _repeated(x, k, None if len(counts) == 1 else counts, n)


def _repeated(x, k, per, n):
    """x's elements each k times, then each of those per[i] times, or all of them over and over to n elements (once
    through for None).  The result's length is known before anything is built."""
    m = len(x.data) * k
    if n is None:
        n = m
    is_list = isinstance(x, RList)
    nm = (x.attrs or {}).get("names") if is_list else _names(x)
    extra = ([(n, "character")] if nm is not None else []) + _factor_extra(x)
    make = RList if is_list else lambda data: RVector(x.type, data)

    def positions():
        # (each result element's position in x, computed as it is read: no index list)
        if per is not None:
            for p, t in enumerate(per):
                for _ in range(int(t)):
                    yield p // k
        else:
            for j in range(n):
                yield (j % m) // k
    with mem.reserve(n, "list" if is_list else x.type, *extra):
        if not m and n:
            # (a zero-length x to a positive length: NA, or NULL in a list, as x[1] is; names ""; a Date stays one)
            out = _keep_factor(make([NULL if is_list else None] * n), x,
                               RVector("character", [""] * n) if nm is not None else None)
        else:
            if m and per is None and k == 1 and not n % m:
                def pick(data):
                    return data * (n // m)
            else:
                def pick(data):
                    return [data[i] for i in positions()]
            out = _keep_factor(make(pick(x.data)), x, RVector("character", pick(nm.data)) if nm is not None else None)
        if has_class(x, "Date") or has_class(x, "difftime"):
            # (rep() keeps a Date's or difftime's class and units, R 4.5.3: rep(as.Date(0), 2) is two Dates)
            from .dates import restore
            return restore(out, x)
        return out


def rep_len(sess, call, args):
    x, lo = _arg(args, "x"), _arg(args, "length.out")
    one = isinstance(lo, RVector) and len(lo.data) == 1 and lo.type in ORDER
    dated = False
    if is_factor(x):
        e = first_number(sess, lo, call) if isinstance(lo, RVector) and len(lo.data) == 1 else None
        if e is None or math.isinf(e) or _bad_count(e):
            # (a factor's rep_len is rep(x, length.out =), R 4.5.3: an NA, NaN or infinite length is ignored, giving x
            # itself; rep's other cases, its warnings and errors under rep.default, aren't modelled yet)
            if not one or (e is not None and not math.isinf(e)):
                raise NotSupported("rep_len() of a factor with this length.out")
            extra = [(len(v.data), "character") for v in x.attrs.values()]
            with mem.reserve(len(x.data), x.type, *extra):
                return RVector(x.type, list(x.data), {k: RVector("character", list(v.data)) for k, v in x.attrs.items()})
        n = int(e)
    else:
        if _len_of(x) is None or isinstance(x, (Lang, Sym, RClosure, RBuiltin)):
            raise NotSupported("rep_len() of this kind of value")
        if isinstance(lo, (Sym, Lang)) or lo is not NULL and not isinstance(lo, (RVector, RList)) and has_class(x, "Date"):
            raise NotSupported("rep_len() with this kind of length.out")
        e = first_number(sess, lo, call) if _len_of(lo) == 1 else None
        dated = has_class(x, "Date") or has_class(x, "difftime")
        if _bad_count(e):
            if dated and one and (e is None or math.isinf(e)):
                # (such a length is ignored, R 4.5.3)
                return _repeated(x, 1, None, None)
            if dated and lo is not NULL:
                # (rep's own rules, under its method, as a factor's)
                raise NotSupported("rep_len() of a Date with this length.out")
            raise framed(RError("invalid 'length.out' value", call), call)
        n = int(e)
    if x is NULL:
        if n:
            raise framed(RError("cannot replicate NULL to a non-zero length", call), call)
        return NULL
    is_list = isinstance(x, RList)
    if is_list and x.attrs and set(x.attrs) != {"names"}:
        raise NotSupported("rep_len() of a list with attributes other than names")
    m = len(x.data)
    if not n and not m and not (x.attrs and "class" in x.attrs) and not (x.attrs and "dim" in x.attrs):
        # (an empty vector to length 0 is itself, its names kept, R 4.5.3)
        return x
    # (no names, R 4.5.3, except a factor's, which keeps its names, class and levels; a zero-length x gives NA)
    if dated and not x.data and n == 0:
        # (an empty Date to length 0 is itself, its dim kept: rep_len(as.Date(0) + array(integer(0), 0), 0) has
        # dim 0, R 4.5.3)
        return x
    # (a Date keeps its names too, a one-extent one's from its dimnames, and its class, R 4.5.3: rep_len(d, 3) of
    # Dates made from a table is labelled a b a)
    nm = _names(x) if is_factor(x) or dated or not m else None
    extra = ([(n, "character")] if nm is not None else []) + _factor_extra(x)
    with mem.reserve(n, "list" if is_list else x.type, *extra):
        data = [x.data[i % m] for i in range(n)] if m else [NULL if is_list else None] * n
        if is_list:
            return RList(data, None if nm is None else {"names": RVector("character", [""] * n)})
        out = RVector(x.type, data)
        keep = None if nm is None else RVector("character", [nm.data[i % m] for i in range(n)] if m else [""] * n)
        out = _keep_factor(out, x, keep)
        if dated:
            from .dates import restore
            return restore(out, x)
        return out
