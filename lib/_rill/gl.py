"""gl(n, k, length = n*k, labels = seq_len(n), ordered = FALSE): a factor of n levels, each code repeated k times
in turn, the pattern recycled to `length` (rill-tests/fac/test_gl.R, R 4.5.3 as a black box).

The labels name the levels one for one: gl() doesn't take factor()'s label rules, so a single label isn't numbered
and labels given twice aren't merged; both, and labels of another length than n or with NA, are refused here.
The result's whole peak is reserved before it is built (§8.5).
"""

import math

from . import mem
from .eval import NotSupported
from .factors import _arg, _flag, _strings, is_factor, make
from .values import MISSING, NULL, RVector


def _number(v, what):
    """A length-one numeric or logical value as a finite non-negative number."""
    if (not isinstance(v, RVector) or v.type not in ("integer", "double", "logical") or len(v.data) != 1
            or v.attrs):
        raise NotSupported("gl() with this %s" % what)
    e = v.data[0]
    if e is None or (isinstance(e, float) and not math.isfinite(e)):
        raise NotSupported("gl() with a missing or infinite %s" % what)
    if e < 0:
        raise NotSupported("gl() with a negative %s" % what)
    return e


# (R 4.5.3 builds the whole pattern, n codes each k times, before cutting it to length: a pattern too long to build
# is its error, "invalid 'times' value" for gl(2, 1e20, 3) or an allocation failure for gl(2, 1e15, 3), where
# gl(2, 3e9, 3) is 1 1 1.  Rill refuses a count or a pattern past this bound rather than answer where R errors)
_LONGEST = 2 ** 33


def _count(v, what):
    """A whole count, truncated toward zero as R does (2.7 is 2)."""
    e = _number(v, what)
    if e > _LONGEST:
        raise NotSupported("gl() with a %s this large" % what)
    return int(e)


def gl(sess, call, args):
    n0 = _number(_arg(args, "n"), "n")
    k0 = _number(_arg(args, "k"), "k")
    if n0 > _LONGEST or k0 > _LONGEST or n0 * k0 > _LONGEST:
        raise NotSupported("gl() with a pattern this long")
    n, k = int(n0), int(k0)
    length = _arg(args, "length")
    # (the default length is n * k before either is truncated: gl(2, 1.9) has length 3)
    length = int(n0 * k0) if length is MISSING else _count(length, "length")
    ordered = _arg(args, "ordered")
    ordered = False if ordered is MISSING else _flag(ordered, "gl()'s ordered")
    labels = _arg(args, "labels")
    extra = 0
    if labels is not MISSING:
        if labels is NULL or not isinstance(labels, RVector) or (labels.type not in (
                "integer", "double", "logical", "character") and not is_factor(labels)):
            raise NotSupported("gl() with these labels")
        if len(labels.data) != n:
            raise NotSupported("gl() with labels of another length than n")
        extra = mem.text_extra(labels)
    # (the levels' n strings are reserved before they are made, the default ones too: n alone sizes them, so
    # gl(1e9, 0) is refused at once; the codes are reserved inside, as both are held at the end)
    with mem.reserve(n, "character", extra_bytes=extra):
        if labels is MISSING:
            text = [str(i + 1) for i in range(n)]
        else:
            text = _strings(labels, "gl()'s labels")
            if any(t is None for t in text):
                raise NotSupported("gl() with NA among the labels")
            # (the set of the labels, a table of references held while it is made: reserved as strings)
            with mem.reserve(n, "character"):
                duplicated = len(set(text)) != len(text)
            if duplicated:
                raise NotSupported("gl() with duplicated labels")
        # (the codes refer to one int object per level, made once: the length references and the n objects)
        with mem.reserve(length, "integer", (n, "integer"), (n, "list")):
            period = n * k
            # (no levels or no repeats: an empty pattern, recycled as NA, gl(2, 0, 3) is three NA)
            if period:
                level = list(range(1, n + 1))
                codes = [level[i % period // k] for i in range(length)]
            else:
                codes = [None] * length
            return make(codes, text, ordered)


ENTRIES = {"gl": gl}
