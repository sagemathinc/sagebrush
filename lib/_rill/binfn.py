"""Rill's pmin, pmax, tabulate, findInterval, .bincode, nextn and the bitw functions (plan80 family 2), as R 4.5.3
gives them (rill-tests/math/test_6).

What R does, observed with the corpus oracle (R 4.5.3 on x86-64 glibc 2.43) as a black box:

- pmin(..., na.rm = FALSE) and pmax: one argument is returned as it is; else elementwise over the arguments recycled
  to the longest (an empty one makes the result empty), "an argument will be fractionally recycled" when a length
  doesn't divide it.  Logical and integer arguments give integer, any double double.  An element starts as the first
  argument's and is replaced only by a strictly smaller (larger) value, so pmin(0, -0) is 0; without na.rm an NA or
  NaN argument replaces it (pmax(NaN, NA) is NA, pmax(NA, NaN) NaN) and then stays; with na.rm a number replaces a
  missing value, and an element with only missing values is the last of them.  The result keeps the first argument's
  attributes when it is as long as the result.  No arguments: "no arguments".
- tabulate(bin, nbins = max(1, bin, na.rm = TRUE)): bin numeric (truncated to integers) or a factor (its codes, nbins
  the largest of them, not the number of levels); the counts of 1..nbins as integers, others ignored; anything else
  is "'bin' must be numeric or a factor".
- findInterval(x, vec, rightmost.closed, all.inside, left.open): the number of vec's values <= x (< x with left.open),
  as integers, NA for NA; rightmost.closed puts x == vec's last into the interval below it (with left.open, x == vec's
  first into the first); all.inside maps 0 to 1 and length(vec) to length(vec) - 1.  An unsorted vec or one with NA is
  "'vec' must be sorted non-decreasingly and not contain NAs".  No names.
- .bincode(x, breaks, right = TRUE, include.lowest = FALSE): the i with breaks[i] < x <= breaks[i + 1] (<= and < when
  not right), include.lowest closing the outer end; NA outside, for NA and for NaN.  Unsorted breaks: "'breaks' is not
  sorted".
- nextn(n, factors = c(2, 3, 5)): the least integer >= n (truncated, at least 1) whose only prime factors are the
  factors, as integers.  A non-numeric n is "'n' must have typeof(.) \"integer\" or \"double\"".
- bitwNot(a), bitwAnd(a, b), bitwOr and bitwXor: on integers (a double truncated), 32-bit two's complement, NA for NA,
  recycled, no names.

Memory (design section 8.5): each reserves its result before building it.
"""

import math
import bisect

from . import mem
from .eval import NotSupported, RError
from .values import NULL, RVector


def _arg(args, formal):
    for name, v in args:
        if name == formal:
            return v
    return None


def _plain(v):
    return isinstance(v, RVector) and not (v.attrs and "class" in v.attrs)


def _flag(v, what):
    if v is None:
        return False
    if not (isinstance(v, RVector) and v.type == "logical" and len(v.data) == 1 and v.data[0] is not None):
        raise NotSupported("%s with this %s" % what)
    return bool(v.data[0])


def _isnan(e):
    return e is None or e != e


def _parallel(name, better):
    def run(sess, call, args):
        na_rm = _flag(_arg(args, "na.rm"), (name + "()", "na.rm"))
        xs = [v for k, v in args if k != "na.rm"]
        if not xs:
            raise RError("no arguments", call)
        if len(xs) == 1 and _plain(xs[0]) and xs[0].type in ("logical", "integer", "double"):
            # (one argument is returned as it is, na.rm or not: R 4.5.3's pmin(TRUE) is TRUE)
            return xs[0]
        for v in xs:
            if not _plain(v) or v.type not in ("logical", "integer", "double"):
                raise NotSupported("%s() of this kind of value" % name)
        if any(not v.data for v in xs):
            # (the first argument's shape or names, when it is as empty: R 4.5.3)
            return RVector("double" if any(v.type == "double" for v in xs) else "integer", [],
                           dict(xs[0].attrs) if xs[0].attrs and not xs[0].data else None)
        n = max(len(v.data) for v in xs)
        if any(n % len(v.data) for v in xs):
            sess.warn("an argument will be fractionally recycled", call)
        typ = "double" if any(v.type == "double" for v in xs) else "integer"
        with mem.reserve(n, typ):
            out = []
            for i in range(n):
                cur = None
                started = False
                for v in xs:
                    e = v.data[i % len(v.data)]
                    if typ == "double" and e is not None:
                        e = float(e)
                    elif typ == "integer" and e is not None:
                        e = int(e)
                    if not started:
                        cur, started = e, True
                        continue
                    # (a missing value replaces the element, and stays, without na.rm; with na.rm a number replaces
                    # a missing one, and an element with only missing values is the last of them: R 4.5.3's
                    # pmax(NA, NaN, na.rm = TRUE) is NaN, pmax(NaN, NA, na.rm = TRUE) NA)
                    if _isnan(e):
                        if not na_rm or _isnan(cur):
                            cur = e
                        continue
                    if _isnan(cur):
                        if na_rm:
                            cur = e
                        continue
                    if better(e, cur):
                        cur = e
                out.append(cur)
        first = xs[0]
        attrs = dict(first.attrs) if first.attrs and len(first.data) == n else None
        return RVector(typ, out, attrs)
    return run


def _codes(bin_):
    """tabulate's bin as integers (None for NA) and the default nbins."""
    if isinstance(bin_, RVector) and bin_.attrs and "class" in bin_.attrs:
        cls = list(bin_.attrs["class"].data)
        if "factor" not in cls:
            raise NotSupported("tabulate() of a classed value")
        # (its codes, and nbins the largest of them, not its number of levels: R 4.5.3's
        # tabulate(factor("a", levels = c("a", "b"))) is 1)
        codes = list(bin_.data)
        return codes, max([1] + [c for c in codes if c is not None])
    if isinstance(bin_, RVector) and bin_.type in ("integer", "double"):
        codes = []
        for e in bin_.data:
            if e is None or e != e:
                codes.append(None)
            elif math.isinf(e) or abs(e) >= 2 ** 31:
                raise NotSupported("tabulate() of a value beyond the integer range")
            else:
                codes.append(int(e))
        return codes, max([1] + [c for c in codes if c is not None])
    return None, None


def tabulate(sess, call, args):
    b = _arg(args, "bin")
    with mem.reserve(0, "integer", (len(b.data) if isinstance(b, RVector) else 0, "integer")):
        codes, nbins = _codes(b)
        return _tabulate(sess, call, args, codes, nbins)


def _tabulate(sess, call, args, codes, nbins):
    if codes is None:
        raise RError("'bin' must be numeric or a factor", call)
    nb = _arg(args, "nbins")
    if nb is not None:
        if not (isinstance(nb, RVector) and nb.type in ("integer", "double") and len(nb.data) == 1
                and nb.data[0] is not None and nb.data[0] == nb.data[0] and 0 <= nb.data[0] < 2 ** 31 and not nb.attrs):
            raise NotSupported("tabulate() with this nbins")
        nbins = int(nb.data[0])
    with mem.reserve(nbins, "integer"):
        out = [0] * nbins
        for c in codes:
            if c is not None and 1 <= c <= nbins:
                out[c - 1] += 1
        return RVector("integer", out)


def _copies(typ, *vals):
    """The reservations for the copies of these arguments a function makes (_doubles, _ints) and holds while it runs:
    each as long as the argument (design section 8.5)."""
    return [(len(v.data), typ) for v in vals if isinstance(v, RVector)]


def _doubles(v, what):
    """v's values as floats (None for NA): a copy the caller reserved."""
    if not (_plain(v) and v.type in ("logical", "integer", "double")):
        raise NotSupported("%s of this kind of value" % what)
    return [None if e is None else float(e) for e in v.data]


def _sorted(vs):
    return all(vs[i] <= vs[i + 1] for i in range(len(vs) - 1))


def findInterval(sess, call, args):
    xv, vv = _arg(args, "x"), _arg(args, "vec")
    with mem.reserve(0, "double", *_copies("double", xv, vv)):
        return _find_interval(sess, call, args, _doubles(xv, "findInterval()"), _doubles(vv, "findInterval()"))


def _find_interval(sess, call, args, x, vec):
    rc = _flag(_arg(args, "rightmost.closed"), ("findInterval()", "rightmost.closed"))
    ai = _flag(_arg(args, "all.inside"), ("findInterval()", "all.inside"))
    lo = _flag(_arg(args, "left.open"), ("findInterval()", "left.open"))
    for formal in ("checkSorted", "checkNA"):
        if _arg(args, formal) is not None:
            raise NotSupported("findInterval() with %s" % formal)
    if any(e is None or e != e for e in vec) or not _sorted(vec):
        raise RError("'vec' must be sorted non-decreasingly and not contain NAs", call)
    nv = len(vec)
    if ai and nv < 2:
        raise NotSupported("findInterval() with all.inside and fewer than two values in vec")
    with mem.reserve(len(x), "integer"):
        out = []
        for e in x:
            if e is None or e != e:
                out.append(None)
                continue
            if lo:
                i = bisect.bisect_left(vec, e)
                if rc and nv and e == vec[0]:
                    i = 1
            else:
                i = bisect.bisect_right(vec, e)
                if rc and nv and e == vec[-1]:
                    i = nv - 1
            if ai:
                i = min(max(i, 1), nv - 1)
            out.append(i)
        return RVector("integer", out)


def bincode(sess, call, args):
    xv, bv = _arg(args, "x"), _arg(args, "breaks")
    with mem.reserve(0, "double", *_copies("double", xv, bv)):
        return _bincode(sess, call, args, _doubles(xv, ".bincode()"), _doubles(bv, ".bincode()"))


def _bincode(sess, call, args, x, breaks):
    right = _arg(args, "right")
    right = True if right is None else _flag(right, (".bincode()", "right"))
    low = _flag(_arg(args, "include.lowest"), (".bincode()", "include.lowest"))
    if any(e is None or e != e for e in breaks):
        raise NotSupported(".bincode() with NA breaks")
    if not _sorted(breaks):
        raise RError("'breaks' is not sorted", call)
    nb = len(breaks)
    with mem.reserve(len(x), "integer"):
        out = []
        for e in x:
            code = None
            if e is not None and e == e and nb >= 2:
                if right:
                    i = bisect.bisect_left(breaks, e)
                    if 1 <= i <= nb - 1:
                        code = i
                    elif i == 0 and low and e == breaks[0]:
                        code = 1
                else:
                    i = bisect.bisect_right(breaks, e)
                    if 1 <= i <= nb - 1:
                        code = i
                    elif i == nb and low and e == breaks[-1]:
                        code = nb - 1
            out.append(code)
        return RVector("integer", out)


def nextn(sess, call, args):
    n = _arg(args, "n")
    if not (isinstance(n, RVector) and n.type in ("integer", "double")):
        raise RError("'n' must have typeof(.) \"integer\" or \"double\"", call)
    if not _plain(n):
        raise NotSupported("nextn() of a classed value")
    f = _arg(args, "factors")
    factors = [2, 3, 5]
    if f is not None:
        if not (_plain(f) and f.type in ("integer", "double") and f.data
                and all(e is not None and math.isfinite(e) and e == int(e) and 2 <= e < 2 ** 31 for e in f.data)):
            raise NotSupported("nextn() with these factors")
        factors = [int(e) for e in f.data]
    with mem.reserve(len(n.data), "integer"):
        out = []
        for e in n.data:
            if e is None or e != e or math.isinf(e) or abs(e) >= 2 ** 31:
                raise NotSupported("nextn() of NA or a value beyond the integer range")
            k = max(1, int(e))
            while True:
                m = k
                for p in factors:
                    while m % p == 0:
                        m //= p
                if m == 1:
                    break
                k += 1
                if k >= 2 ** 31:
                    raise NotSupported("nextn() beyond the integer range")
            out.append(k)
        return RVector("integer", out)


def _ints(v, name):
    if not (_plain(v) and v.type in ("integer", "double")):
        raise NotSupported("%s() of this kind of value" % name)
    out = []
    for e in v.data:
        if e is None or e != e:
            out.append(None)
        elif math.isinf(e) or not -2 ** 31 < e < 2 ** 31:
            raise NotSupported("%s() of a value beyond the integer range" % name)
        else:
            out.append(int(e))
    return out


def _signed32(r):
    r &= 0xFFFFFFFF
    return r - 2 ** 32 if r >= 2 ** 31 else r


def bitwNot(sess, call, args):
    av = _arg(args, "a")
    with mem.reserve(len(av.data) if isinstance(av, RVector) else 0, "integer", *_copies("integer", av)):
        a = _ints(av, "bitwNot")
        out = [None if e is None else _signed32(~e) for e in a]
        # (~2147483647 is the integer NA's bits)
        return RVector("integer", [None if r == -2 ** 31 else r for r in out])


def _bitw2(name, op):
    def run(sess, call, args):
        av, bv = _arg(args, "a"), _arg(args, "b")
        with mem.reserve(0, "integer", *_copies("integer", av, bv)):
            return _bitw(name, op, _ints(av, name), _ints(bv, name))
    return run


def _bitw(name, op, a, b):
    n = 0 if not a or not b else max(len(a), len(b))
    with mem.reserve(n, "integer"):
        out = []
        for i in range(n):
            x, y = a[i % len(a)], b[i % len(b)]
            r = None if x is None or y is None else _signed32(op(x, y))
            if r == -2 ** 31:
                r = None
            out.append(r)
        return RVector("integer", out)


ENTRIES = {"pmin": _parallel("pmin", lambda e, cur: e < cur), "pmax": _parallel("pmax", lambda e, cur: e > cur),
           "tabulate": tabulate, "findInterval": findInterval, ".bincode": bincode, "nextn": nextn,
           "bitwNot": bitwNot, "bitwAnd": _bitw2("bitwAnd", lambda x, y: x & y),
           "bitwOr": _bitw2("bitwOr", lambda x, y: x | y), "bitwXor": _bitw2("bitwXor", lambda x, y: x ^ y)}
