"""Rill's sequences and repetition (design/rill.md A3), the plain calls every program makes: seq() of one to three
finite numbers, rep() of a bare vector, seq_len, seq_along and rev.  Every other form, its refusals and R's errors
are seqs.py's, imported at the first one; so are the rules (rill-tests/vec/).

Memory (design §8.5): each reserves its result before building anything.
"""

from . import mem
from .eval import NotSupported
from .factors import is_factor
from .values import NULL, Lang, RBuiltin, RClosure, RList, RVector, Sym, has_class

BY_FUZZ = 1e-10
INT_MAX = 2147483647
# (R 4.5.3: seq(1, 1 + 2.2e-14, by = 1e-15) is 1, with 2.25e-14 it is the sequence)
TINY_SPAN = 100 * 2.0 ** -52


def _len_of(v):
    """length(v), or None for a value whose length isn't modelled here (an environment)."""
    if v is NULL:
        return 0
    if isinstance(v, (RVector, RList)):
        return len(v.data)
    if isinstance(v, Lang):
        return 1 + len(v.args)
    return 1 if isinstance(v, (Sym, RClosure, RBuiltin)) else None


def _ints(a, n):
    with mem.reserve(n, "integer"):
        return RVector("integer", list(range(a, a + n)))


def _plain_seq(args):
    """seq(x), seq(from, to), seq(from, to, by) and seq(from, to, length.out) of plain finite numbers, the usual calls,
    or None for anything else (an error, a refusal or a special case, which seq() then works out).  A short path only:
    seqs.seq() gives the same value for each call answered here, and its limits only say what is left to that: ends
    below 1e15 are exact to a whole number and a tenth (a double is exact to 2^53, 9e15), and 1e8 elements bound the
    list built here."""
    k = len(args)
    if not 0 < k < 4 or args[0][0] != "from" or k > 1 and args[1][0] != "to":
        return None
    for _, v in args:
        if type(v) is not RVector or v.attrs or len(v.data) != 1 or v.type != "double" and v.type != "integer":
            return None
        e = v.data[0]
        if e is None or not -1e15 < e < 1e15:
            return None
    f = args[0][1]
    a = f.data[0]
    if k == 1:
        a, b = 1, a
    else:
        t = args[1][1]
        b = t.data[0]
    if k < 3:
        # (whole numbers in the integer range; to need not be, so it is left to `:`)
        if a != int(a) or b != int(b) or abs(a) > INT_MAX or abs(b) > INT_MAX:
            return None
        a, b = int(a), int(b)
        step = 1 if a <= b else -1
        with mem.reserve(abs(b - a) + 1, "integer"):
            return RVector("integer", list(range(a, b + step, step)))
    if args[2][0] == "length.out":
        n = args[2][1].data[0]
        if not 3 <= n < 1e8 or n != int(n) or a == b or f.type == t.type == "integer":
            return None
        n = int(n)
        with mem.reserve(n, "double"):
            return RVector("double", _spaced(float(a), float(b), n))
    if args[2][0] == "by":
        by = args[2][1]
        s = by.data[0]
        if a == b or s == 0:
            return None
        q = (b - a) / s
        if not 0 < q < 1e8 or abs(b - a) < TINY_SPAN * max(abs(a), abs(b)):
            return None
        n = int(q + BY_FUZZ) + 1
        if f.type == t.type == by.type == "integer":
            with mem.reserve(n, "integer"):
                return RVector("integer", list(range(a, a + n * s, s)))
        a, s = float(a), float(s)
        with mem.reserve(n, "double"):
            xs = [a + i * s for i in range(n)]
            if xs[-1] > b if s > 0 else xs[-1] < b:
                xs[-1] = float(b)
            return RVector("double", xs)
    return None


def seq(sess, call, args):
    plain = _plain_seq(args)
    if plain is not None:
        return plain
    from . import seqs
    return seqs.seq(sess, call, args)


def _spaced(a, b, n):
    """n doubles a step apart with no by given: the far end is worked out first, a whole number away, then the step is
    the rounded span over n - 1, so the ends are exact and what lies between them carries that rounding (fitted to
    R 4.5.3: seq(0.3, length.out = 3)[2] is 1.2999999999999998)."""
    if n == 1:
        return [a if b != b or a == b else b]
    step = (b - a) / (n - 1)
    xs = [a + i * step for i in range(n)]
    xs[0], xs[-1] = a, b
    return xs


def seq_len(sess, call, args):
    v = args[0][1]
    if type(v) is RVector and len(v.data) == 1 and (v.type == "integer" or v.type == "double"):
        e = v.data[0]
        if e is not None and 0 <= e <= INT_MAX:
            return _ints(1, int(e))
    from . import seqs
    return seqs.seq_len(sess, call, args)


def seq_along(sess, call, args):
    k = _len_of(args[0][1])
    if k is None:
        raise NotSupported("seq_along() of this kind of value")
    return _ints(1, k)


# ---------------------------------------------------------------- rep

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
    if len(args) == 2 and args[0][0] == "x" and args[1][0] in ("times", "each"):
        # (a plain vector so many times over, or each element of it, the usual calls.  A short path only: seqs.rep()
        # gives the same value; a count of 1e9 and more, near the integer range, where R has its own errors, is left
        # to that)
        x, t = args[0][1], args[1][1]
        if (type(x) is RVector and not x.attrs and type(t) is RVector and not t.attrs and len(t.data) == 1
                and (t.type == "double" or t.type == "integer")):
            t = t.data[0]
            if t is not None and 0 <= t < 1e9:
                t = int(t)
                with mem.reserve(t * len(x.data), x.type):
                    if args[1][0] == "each":
                        return RVector(x.type, [e for e in x.data for _ in range(t)])
                    return RVector(x.type, x.data * t)
    from . import seqs
    return seqs.rep(sess, call, args)


def rep_len(sess, call, args):
    from . import seqs
    return seqs.rep_len(sess, call, args)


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
    if has_class(x, "summaryDefault"):
        # (rev() asks for its length, a dim and the elements: "r8-own-rev", "r10-own-rev"; a method of its own is seen in
        # the function that calls it too: "r12-own-rev-local")
        from .dispatch import refuse_own_method
        from .stats import refuse_own
        kinds = (*x.attrs["class"].data, "default")
        refuse_own_method(sess, "rev", kinds)
        refuse_own(sess, [g + "." + k for g in ("length", "dim") for k in kinds] +
                   ["[.default", "[.summaryDefault"], "rev() of a summary")
    if has_class(x, "summaryDefault") and "table" in x.attrs["class"].data:
        # (what is left is a table without a dim, which prints text without quotes and an NA as a blank: "r8-rev-text",
        # "r9-rev-class")
        with mem.reserve(len(x.data), x.type, (len(x.data), "character")):
            names = {"names": RVector("character", x.attrs["names"].data[::-1])} if "names" in x.attrs else {}
            return RVector(x.type, x.data[::-1], {**names, "class": RVector("character", ["table"])})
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
