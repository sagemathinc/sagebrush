"""gl(n, k, length = n * k, labels = seq_len(n), ordered = FALSE): a factor in a regular pattern (help page base/gl).

The value is described element by element: with n levels in groups of k, element i (counted from 0) lies in group
i // k, and the groups go round the n levels, so its code is i // k mod n + 1.  Without a level (n = 0) or with groups
of no elements (k = 0) that number doesn't exist, and the element is NA (cases n-zero, k-zero).  What is done to the
arguments before that, and in which order they are looked at, is recorded behaviour of R 4.5.3; the names in brackets
are recorded cases.  What no case shows is refused.
"""
import math

from . import mem
from .eval import PLAIN, NotSupported, RError, _condition
from .factors import is_factor, labels_of, make
from .frames import is_df
from .onneed import needed, on_need, value
from .values import MISSING, NULL, Lang, RBuiltin, RClosure, REnv, RExpr, RList, RVector, Sym, cplx_parts, has_class

# (the largest integer of R, help page base/integer; nothing larger was recorded)
LARGEST = 2 ** 31 - 1
# (the largest k recorded with levels: gl(2, 3e9, 3) is 1 1 1)
LARGEST_K = 3 * 10 ** 9
# (n * k: beyond it R has an answer or an error by a rule no case shows)
LARGEST_PATTERN = 2 ** 33
BAD_N = "argument must be coercible to non-negative integer"
BAD_K = "invalid 'times' value"
BAD_LENGTH = "invalid 'length.out' value"


def _number(sess, v, what, call):
    """The number in the one-element vector v (None: NA): a string is read as one, with R's warning when it isn't
    [n-types, k-types, length-types], a factor counts by its code [n-types]."""
    if v.type == "complex":
        if v.data[0] is None:
            raise NotSupported("gl(%s =) of a missing complex number" % what)
        re, im = cplx_parts(v.data[0])
        if re is None or im != 0 or not math.isfinite(re):
            raise NotSupported("gl(%s =) of a complex number that isn't a finite real one" % what)
        return re
    from .access import _to
    return _to(RVector(v.type, v.data), "double", call, sess, call)[0]


def _classed(v):
    """Whether v has a class whose arithmetic or value as a count isn't recorded."""
    return bool(v.attrs) and "class" in v.attrs and not is_factor(v)


def _whole(x, what, largest=LARGEST):
    """x cut to an integer [n-fraction, k-fraction, length-fraction]."""
    if x > largest:
        raise NotSupported("gl() with %s above %d" % (what, largest))
    return int(x)


def _no_number(x):
    return x is None or not math.isfinite(x)


def _levels_count(sess, n, call):
    """n as the number it holds, not cut yet; None for several values, which are _several's."""
    several = isinstance(n, (RVector, RList, RExpr)) and len(n.data) > 1
    if n is NULL or isinstance(n, REnv) or several or isinstance(n, RVector) and not n.data:
        # [n-types, n-types-more, n-long]
        sess.warn("first element used of 'length.out' argument", PLAIN)
        if several:
            return None
        raise RError(BAD_N, call)
    if isinstance(n, (Sym, RClosure)) or isinstance(n, RList) and _one_number(n):
        raise RError(BAD_N, call)       # [n-types: list(2); n-types-more: a symbol, a function]
    if not isinstance(n, RVector) or _classed(n) and not (has_class(n, "Date") or has_class(n, "difftime")):
        raise NotSupported("gl(n =) of this kind of value")
    x = _number(sess, n, "n", call)
    # (tested before it is cut: -0.5 is an error, 0.5 is 0 [n-negative, n-fraction])
    if _no_number(x) or x < 0:
        raise RError(BAD_N, call)
    return x


def _several(sess, n, k, call):
    """The error of an n of several values.  The first counts, and is looked at before k [n-long, r4-gl-several-n]; k's
    error is of its "value" for each kind of k but a factor, dates or a time difference [r4-gl-several-k]."""
    if isinstance(n, (RList, RExpr)) and (is_df(n) or not _classed(n)):
        raise RError(BAD_N, call)       # (whatever it holds)
    if not isinstance(n, RVector) or _classed(n) and not _counted(n):
        raise NotSupported("gl(n =) of several values of this kind")
    x = None if n.type == "complex" and n.data[0] is None else _number(sess, RVector(n.type, n.data[:1]), "n", call)
    if _no_number(x) or x < 0:
        raise RError(BAD_N, call)
    _whole(x, "n")
    _no_vector(sess, k, call)
    plain = isinstance(k, (RList, RExpr)) and (is_df(k) or not _classed(k))
    if k is not NULL and not plain and (not isinstance(k, RVector) or _classed(k) and not _counted(k)):
        raise NotSupported("gl() with several values of n and this kind of k")
    size = 0 if k is NULL else len(k)
    own = is_factor(k) or has_class(k, "Date") or has_class(k, "difftime")
    if not size:
        if own and int(x) == 0:
            # (R's result is NA there, as for n = 0: t4-gl-several-empty-factor)
            raise NotSupported("gl() with several values of n and an empty k of this kind")
        raise RError(BAD_K, call)
    # (k is repeated by n, as rep(k, times = n) is (help page base/rep): each value of k as often as n's value at its
    # place says; that is an error, or as long as the levels, or an error later [r4-gl-several-repeated])
    from .access import _to
    with mem.reserve(size, "double", (size, "integer")):
        counts = _to(RVector(n.type, n.data), "double", PLAIN, sess, call) if size == len(n.data) else [None]
        valid = not any(_no_number(c) or c <= -1 for c in counts)
        total = sum(map(int, counts)) if valid else None
    if not valid:
        raise RError("invalid 'times' argument" if own else BAD_K, call)
    if total in (1, int(x)):
        raise NotSupported("gl() with several values of n that repeat k to as many as the levels")
    raise RError(BAD_K, call)


def _counted(v):
    """Whether v's class is one whose values count by their numbers or strings [r4-gl-several-n, r4-gl-several-k]."""
    return any(has_class(v, c) for c in ("Date", "difftime", "factor", "AsIs", "noquote", "table"))


def _no_vector(sess, k, call):
    """The error of a k that is an environment or a function [r4-gl-times-kinds]."""
    if isinstance(k, (REnv, RClosure, RBuiltin)):
        from .listops import function_type
        word = "environment" if isinstance(k, REnv) else function_type(sess, k)
        raise RError("attempt to replicate an object of type '%s'" % word, call)


def _one_number(v):
    """Whether list v is one number, as list(2) is."""
    e = v.data[0] if len(v.data) == 1 and not (v.attrs and "class" in v.attrs) else None
    return isinstance(e, RVector) and e.type in ("integer", "double") and len(e.data) == 1 and not e.attrs


def _group_size(sess, k, n, call):
    """k as the number it holds, not cut yet; None or not finite only without levels, where R takes any [k-negative,
    k-na]."""
    _no_vector(sess, k, call)
    if not n:
        if not (isinstance(k, RVector) and k.type in ("logical", "integer", "double") and len(k.data) == 1
                and not (k.attrs and "class" in k.attrs)):
            raise NotSupported("gl() without levels and with a k other than one number")
        # (however large: gl(0, 3e9, 3) is NA NA NA)
        return _number(sess, k, "k", PLAIN)
    if k is NULL:
        raise RError("unimplemented type 'NULL' in 'rep3'\n", call)     # [k-types]
    if isinstance(k, RList) and _one_number(k):
        k = k.data[0]       # [k-types: list(2) with a length]
    if not isinstance(k, RVector) or _classed(k):
        raise NotSupported("gl(k =) of this kind of value")
    if len(k.data) != 1:
        raise RError(BAD_K, call)       # [k-long]
    x = _number(sess, k, "k", PLAIN)
    # (-0.5 is cut to 0, -1 is an error [k-negative])
    if _no_number(x) or x <= -1:
        raise RError(BAD_K, call)
    _whole(x, "k", LARGEST_K)
    return x


def _default_length(sess, n, k, x, y, call):
    """n * k, of the numbers x and y that n and k hold, not cut: gl(2.5, 2) has 5 elements [n-fraction, k-fraction]."""
    factors = is_factor(n) + is_factor(k)
    plain = [isinstance(v, RVector) and v.type != "character" and not _classed(v) for v in (n, k)]
    if factors:
        if factors == 2 or not all(plain):
            raise NotSupported("gl() without length, of a factor and this kind of value")
        # [n-types, k-types, gl-ordered-factor-times]
        ordered = any(is_factor(v) and "ordered" in v.attrs["class"].data for v in (n, k))
        sess.warn("\u2018*\u2019 is not meaningful for ordered factors" if ordered else
                  "\u2018*\u2019 not meaningful for factors", PLAIN)
        return None
    if any(isinstance(v, RVector) and _classed(v) for v in (n, k)):
        raise NotSupported("gl() without length, of a number with a class")
    if not all(plain):
        raise RError("non-numeric argument to binary operator", call)   # [n-types: "2"; k-types: "2", list(2)]
    return None if x is None or y is None else x * y


def _given_length(sess, v, call):
    if v is NULL or isinstance(v, RList) and _one_number(v) or isinstance(v, RVector) and len(v.data) != 1:
        raise RError(BAD_LENGTH, call)      # [length-types, length-long]
    if not isinstance(v, RVector) or _classed(v):
        raise NotSupported("gl(length =) of this kind of value")
    return _number(sess, v, "length", PLAIN)


def _levels(sess, v, call):
    """The labels as strings, whatever their number [labels-structure, labels-count, labels-types]."""
    if v is NULL:
        return []
    if isinstance(v, Sym):
        return [v.name]
    if isinstance(v, RClosure):
        raise RError("cannot coerce type 'closure' to vector of type 'character'", call)
    if isinstance(v, (RList, RExpr, Lang)):
        # (a call is its function, then its arguments [labels-types: quote(f(x)); fr2-call-labels])
        from .listops import strings_of
        return strings_of(v)
    if is_factor(v):
        return labels_of(v)
    if not isinstance(v, RVector):
        raise NotSupported("gl(labels =) of this kind of value")
    return sess.builtins["as.character"](sess, call, [("x", v)]).data


def _refuse_repeated(levels, call):
    """An error at the first label that was there before, NA too [labels-duplicated, labels-na]."""
    seen = set()
    for place, label in enumerate(levels, 1):
        if label in seen:
            raise RError("factor level [%d] is duplicated" % place, call)
        seen.add(label)


def _gl(sess, call, args):
    """Reads each argument when its turn comes: what is wrong with one is raised before the next is evaluated
    [lazy-wrong-n, lazy-wrong-k, lazy-wrong-length, lazy-wrong-labels, two-wrong]."""
    given = {name: v for name, v in args if v is not MISSING}
    n = yield from needed(given, "n", "gl", call)
    x = _levels_count(sess, n, call)
    count = None if x is None else _whole(x, "n")
    k = yield from needed(given, "k", "gl", call)
    if x is None:
        _several(sess, n, k, call)
    y = _group_size(sess, k, count, call)
    if "length" in given:
        size = _given_length(sess, (yield from value(given["length"], "gl")), call)
    else:
        size = _default_length(sess, n, k, x, y, call)
    # (cut towards 0, so -0.5 is 0 and -1 an error; 1e300 is one as Inf is [length-negative-na], and what lies
    # between R's largest integer and it isn't recorded)
    if _no_number(size) or size <= -1 or "length" in given and size >= 1e300:
        raise RError(BAD_LENGTH, call)
    size = _whole(size, "a length")
    # (without levels k isn't used)
    group = _whole(y, "k", LARGEST_K) if count else 0
    if count * group > LARGEST_PATTERN:
        raise NotSupported("gl() with n * k above 2^33")
    levels, texts = None, 0
    if "labels" in given:
        labels = yield from value(given["labels"], "gl")
        # (the strings, and the set that finds a repeated one; the texts made from other values are kept)
        m, made = len(getattr(labels, "data", ())), 0
        if isinstance(labels, RVector):
            texts = mem.text_extra(labels)
        elif isinstance(labels, (RList, RExpr, Lang)):
            from .listops import text_room
            texts, made = text_room(labels)
            m = 1 + len(labels.args) if isinstance(labels, Lang) else m
        with mem.reserve(2 * m, "character", extra_bytes=texts + made):
            levels = list(_levels(sess, labels, call))
            _refuse_repeated(levels, call)
    ordered = "ordered" in given and _condition((yield from value(given["ordered"], "gl")), call)
    # (the levels some element has: as many as there are groups begun, n at most)
    used = min(count, -(-size // group)) if group else 0
    if levels is not None and used > len(levels):
        # (R gives such a factor, whose codes have no label: droplevels() of it is an error, as.vector() has NA,
        # fr2-gl-too-few-labels)
        raise NotSupported("gl() with fewer labels than the levels its elements have")
    # (the refusal names the larger part: gl(2^31 - 1, 1, 3) is all levels)
    parts = [(size, "integer"), (count if levels is None else len(levels), "character")]
    parts.sort(reverse=True)
    # (a code's integer is made once and shared by its elements, which hold references; an integer in a list takes 40
    # bytes on the host, more than mem.ELEMENT_BYTES has for an R integer, so these are reserved as doubles)
    with mem.reserve(*parts[0], parts[1], (used, "double"), extra_bytes=texts):
        if levels is None:
            levels = [str(j) for j in range(1, count + 1)]     # [labels-default]
        code = list(range(1, used + 1))
        codes = [code[i // group % count] for i in range(size)] if group else [None] * size
        return make(codes, levels, ordered)


gl = on_need("gl", _gl)
ENTRIES = {"gl": gl}
