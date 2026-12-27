"""A1.2's builtins on atomic vectors (design/rill.md §4): length and names,
the read-only `[`, `$`'s error, the constructors, the as.* coercions, the is.*
tests and options().  What each prints, warns and refuses is R 4.5.3's
(rill-tests/access/, rill-tests/args/, rill-tests/print/); each result's
whole peak is reserved before it is built (§8.5).  Atomic vectors only:
attributes but names, classes and raw are later PRs', refused; the list forms of length, names, `[` and `$` are
lists.py's.

Each is called as f(session, call, args), args being (formal or name, value)
after R's matching (args.py; base.FORMALS holds their signatures).
"""

import math
import re

from . import mem
from .eval import NotSupported, RError
from .values import MISSING, NULL, Lang, REnv, RList, RVector, Sym, cplx_na, cplx_of, cplx_parts, has_class, sym

INT_MAX = 2147483647
TYPES = ("logical", "integer", "double", "complex", "character")


def _atomic(v, what):
    if v is NULL or isinstance(v, RVector):
        return v
    if isinstance(v, Sym) and what == "as.character()":
        return RVector("character", [v.name])
    raise NotSupported("%s of this kind of value" % what)


def _arg(args, formal, default=MISSING):
    for name, v in args:
        if name == formal:
            return v
    return default


def _names(v):
    return v.attrs.get("names") if isinstance(v, (RVector, RList)) and v.attrs else None


# the attributes an elementwise result keeps from its argument (R 4.5.3: is.na, nchar and toupper of a matrix are
# matrices, its dimnames kept)
SHAPE_ATTRS = ("names", "dim", "dimnames")


def _shape(v, names_with_dim=True):
    """v's names, dim and dimnames, the ones it has, as an elementwise result's attributes (None if none).  Some
    functions drop the names of a value with a dim (R 4.5.3: is.na, format and formatC of a matrix with names
    have none, while nchar and toupper keep them)."""
    if not isinstance(v, (RVector, RList)) or not v.attrs:
        return None
    kept = {k: v.attrs[k] for k in SHAPE_ATTRS if k in v.attrs}
    if not names_with_dim and "dim" in kept:
        kept.pop("names", None)
    return kept or None


def names_or_1d(v):
    """names(v): its names, or a one-dimensional array's (a table's) dimnames, R 4.5.3."""
    nm = _names(v)
    if nm is None and isinstance(v, RVector) and v.attrs and "dim" in v.attrs and len(v.attrs["dim"].data) == 1:
        dn = v.attrs.get("dimnames")
        if isinstance(dn, RList) and len(dn.data) == 1 and isinstance(dn.data[0], RVector):
            return dn.data[0]
    return nm


def _with_names(t, data, names):
    return RVector(t, data, {"names": names} if names is not None else None)


# ---------------------------------------------------------------- length and names

def length_(sess, call, args):
    v = args[0][1]
    if isinstance(v, REnv):
        from .envs import env_length
        return env_length(sess, v)
    if isinstance(v, RList):
        return RVector("integer", [len(v.data)])
    if isinstance(v, Lang):
        # (a call counts its function: length(y ~ x) is 3)
        return RVector("integer", [1 + len(v.args)])
    if isinstance(v, Sym):
        return RVector("integer", [1])
    v = _atomic(v, "length()")
    return RVector("integer", [0 if v is NULL else len(v.data)])


def names_(sess, call, args):
    v = args[0][1]
    if isinstance(v, REnv):
        from .envs import env_names
        return env_names(sess, v)
    if not isinstance(v, RList):
        v = _atomic(v, "names()")
    nm = names_or_1d(v)
    if nm is None:
        return NULL
    with mem.reserve(len(nm.data), "character"):
        return RVector("character", list(nm.data))


# ---------------------------------------------------------------- [ and $

# (classes whose x[] is x here: the part one-index, which reads other classes' x[], leaves them to their own code)
_WHOLE = frozenset(("Date", "difftime", "factor", "POSIXt", "Dlist"))
_PLAIN = frozenset(("names", "dim", "dimnames"))
_reader = None


def _assigning(call):
    """Whether `[` reads as a step of an assignment, whose call it then has: names(m[1:2]) <- v."""
    return isinstance(call.fn, Sym) and call.fn.name in ("<-", "<<-", "=")


def _by_part(sess, call, args, refused):
    """x[...] by the part one-index (parts/one_index/), which reads parts of matrices, arrays, one-way tables and
    vectors with other attributes.  refused: what a step of an assignment (names(m[1:2]) <- v) isn't done for."""
    if _assigning(call):
        raise NotSupported(refused)
    if args[0][1] is MISSING:
        raise RError("argument is missing, with no default")        # ("["(, 1), R 4.5.3)
    cls = (getattr(args[0][1], "attrs", None) or {}).get("class")
    for name in cls.data if isinstance(cls, RVector) else ():
        # (Rill doesn't call a program's own methods for `[` yet; its value is never replaced by another)
        if sess._binding("[." + name, sess.frame)[0] is not None:
            raise NotSupported("a method of the program's own for `[`")
    global _reader
    if _reader is None:
        from .parts import Joined
        _reader = Joined("[", "one-index", False)
    return _reader(sess, call, args)


def _odd_index(i):
    return "a complex index" if isinstance(i, RVector) else "this kind of index"


def _under_class(sess, call, x, i):
    """x[i] of the numbers x under a factor, a date or a time difference: what base's own `[` doesn't read is refused,
    never read by the part, which doesn't know the class."""
    if i is not NULL and (not isinstance(i, RVector) or i.type == "complex"):
        raise NotSupported(_odd_index(i))
    if x.attrs and set(x.attrs) != {"names"}:
        raise NotSupported("`[` of a vector with attributes other than names")
    return index(sess, call, [(None, x), (None, i)])


def index(sess, call, args):
    """x[i], read-only (`[<-` is A1.5's)."""
    from .frames import index_df, is_df
    if isinstance(args[0][1], REnv):
        raise RError("object of type 'environment' is not subsettable", call)
    if is_df(args[0][1]):
        return index_df(args[0][1], args, call)
    from .mat import dims
    from .factors import is_factor
    if is_factor(args[0][1]) and dims(args[0][1]) is None:
        return _index_factor(sess, call, args)
    given = args
    if dims(args[0][1]) is None and any(name == "drop" for name, _ in args[1:]):
        # (drop = is `[`'s own argument, never a subscript: x[, drop = TRUE] of a vector is x; a factor's drop = TRUE
        # keeps only the levels its elements use.  Only the first drop = is the argument: a second is a subscript,
        # so c(10, 20)[2, drop = FALSE, drop = TRUE] has too many dimensions, R 4.5.3)
        at = next(k for k, (name, _) in enumerate(args) if k and name == "drop")
        args = args[:at] + args[at + 1:]
        # (a plain vector or a list ignores drop =, whatever it is: c(20)[drop = 1] is 20)
        # (x[, drop =]: the empty subscript left is the whole vector)
        if len(args) == 2 and args[1][1] is MISSING:
            args = args[:1]
    if len(args) > 2:
        x = args[0][1]
        if dims(x) is not None and set(x.attrs) <= {"dim", "dimnames"}:
            cell = _matrix_element(x, args[1:], call)
            return cell if cell is not None else _by_part(sess, call, given, "indexing a matrix by row and column")
        if isinstance(x, RVector) and "dim" in (x.attrs or {}):
            return _by_part(sess, call, given, "indexing an array")
        if (not isinstance(x, (RVector, RList, Lang)) or has_class(x, "table")) and not _assigning(call):
            # (NULL, a function or a name, whose rules are the part's: NULL[1, 2] is NULL; and a summary's or a table's
            # second drop =, an error of its own)
            return _by_part(sess, call, given, "`[` of this kind of value")
        raise RError("incorrect number of dimensions", call)
    if isinstance(args[0][1], RList):
        from .lists import index_list
        return index_list(args[0][1], args[1][1] if len(args) > 1 else MISSING, call)
    x = args[0][1]
    if x is NULL:
        return NULL
    if not isinstance(x, RVector):
        return _by_part(sess, call, given, "`[` of this kind of value")
    i = args[1][1] if len(args) > 1 else MISSING
    if i is MISSING:
        # (a step of an assignment, x[][1] <- v, has all of x too)
        if x.attrs and not _PLAIN.issuperset(x.attrs) and not any(has_class(x, name) for name in _WHOLE) \
                and not _assigning(call):
            return _by_part(sess, call, given, "`[` of a vector with attributes other than names")
        return x
    if has_class(x, "Date") or has_class(x, "difftime"):
        from .dates import bare, one_extent_kept, restore
        return restore(one_extent_kept(_under_class(sess, call, bare(x), i), x), x)
    if x.attrs and set(x.attrs) != {"names"}:
        return _by_part(sess, call, given, "`[` of a vector with attributes other than names")
    if i is not NULL and (not isinstance(i, RVector) or i.type == "complex"):
        return _by_part(sess, call, given, _odd_index(i))
    n = len(x.data)
    names = _names(x)
    # (the whole peak, before any position is computed: no index takes more than max(n, length(i)) positions,
    # and the result and its names are as long; §8.5, astra's subset masks)
    bound = max(n, len(i.data)) if isinstance(i, RVector) else 0
    extra = [(bound, "character")] if names is not None else []
    # (a packed vector's result is packed, reserved at its packed size; that is small enough that the positions
    # list's own slots count too: a pointer each, and up to an eighth more as append grows it)
    packed = hasattr(x.data, "take")
    # (negative subscripts first collect the positions they exclude in a set: an entry and an int each, which the
    # list result's own size covered and a packed result's doesn't)
    exclusion = packed and isinstance(i, RVector) and i.type in ("integer", "double") \
        and any(e is not None and e < 0 for e in i.data)
    with mem.reserve(bound, ("packed " + x.type) if packed else x.type, (bound, "integer"), *extra,
                     extra_bytes=(16 * bound + (64 * len(i.data) if exclusion else 0)) if packed else 0):
        picks = _positions(i, x, call)
        # (a packed vector's elements stay packed: packed.py)
        data = x.data.take(picks) if hasattr(x.data, "take") else [x.data[p] if p is not None and p < n else None
                                                                     for p in picks]
        if names is not None:
            nm = [names.data[p] if p is not None and p < n else None for p in picks]
            return _with_names(x.type, data, RVector("character", nm))
        return RVector(x.type, data)


# R's `[.factor` (R 4.5.3, checked as a black box), step by step: its arguments are matched (drop = once, x = would
# name the factor itself); NextMethod picks the codes (`[.default`'s errors); the class is put back (codes that aren't
# integers are an invalid object); `if (drop)` is evaluated; then factor() remakes the levels (codes past them are a
# malformed factor).  Each error has R's call and its "Calls:" frames.
_IF_DROP = "if (drop) factor(y, exclude = if (anyNA(levels(x))) NULL else NA) else y"


def _index_factor(sess, call, args):
    from .eval import _condition
    from .factors import make
    from .parse import parse
    from .values import Lang, sym
    x = args[0][1]
    rest = args[1:]
    if any(name == "x" for name, _ in rest):
        raise NotSupported("`[` of a factor with an argument named x")
    drops = [v for name, v in rest if name == "drop"]
    if len(drops) > 1:
        err = RError('formal argument "drop" matched by multiple actual arguments', Lang(sym("[.factor"), call.args))
        err.frames = ["["]
        raise err
    subs = [v for name, v in rest if name != "drop"]
    if len(subs) == 1 and subs[0] is MISSING:
        subs = []
    default_call = Lang(sym("[.default"), call.args)
    if len(subs) > 1:
        err = RError("incorrect number of dimensions", default_call)
        err.frames = ["[", "[.factor", "NextMethod"]
        raise err
    i = subs[0] if subs else MISSING
    # (drop's condition is read now, so its reservation can be taken first, but its error raised in R's order)
    if_drop = parse(_IF_DROP)[0]
    drop, drop_err = False, None
    if drops and drops[0] is not MISSING:
        try:
            drop = _condition(drops[0], if_drop)
        except RError as e:
            drop_err = e
    levels = x.attrs["levels"].data
    names = {"names": x.attrs["names"]} if "names" in x.attrs else None
    n = len(x.data)
    # (drop = TRUE: the whole peak, before any new work: the new codes, as long as the elements picked (at most
    # max(n, length(i)), as `[` itself bounds them), and the used codes' set, their sorted list, their remap and the
    # new levels, at most one each per level)
    bound = n if i is MISSING else max(n, len(i.data)) if isinstance(i, RVector) else n
    k = min(bound, len(levels)) if drop else 0
    with mem.reserve(bound if drop else 0, "integer", (3 * k, "integer"), (k, "character")):
        if i is MISSING:
            picked = RVector("integer", x.data, names)
        else:
            try:
                picked = _under_class(sess, call, RVector("integer", x.data, names), i)
            except RError as err:
                if err.call is call:
                    err.call = default_call
                    err.frames = ["[", "[.factor", "NextMethod"]
                raise
        if x.type != "integer":
            err = RError('adding class "factor" to an invalid object', parse("class(y) <- oldClass(x)")[0])
            err.frames = ["[", "[.factor"]
            raise err
        if drop_err is not None:
            drop_err.frames = ["[", "[.factor"]
            raise drop_err
        ordered = "ordered" in x.attrs["class"].data
        picked_names = picked.attrs.get("names") if picked.attrs else None
        if not drop:
            if i is MISSING:
                return x
            return make(picked.data, list(levels), ordered, picked_names)
        codes = picked.data
        if any(c is not None and not 1 <= c <= len(levels) for c in codes):
            err = RError("malformed factor", parse("as.character.factor(x)")[0])
            err.frames = ["[ ... [.factor", "factor", "as.character", "as.character.factor"]
            raise err
        # (only the levels the elements use, in level order; NA stays NA)
        used = sorted({c for c in codes if c is not None})
        remap = {c: j + 1 for j, c in enumerate(used)}
        return make([None if c is None else remap[c] for c in codes], [levels[c - 1] for c in used], ordered,
                    picked_names)


def _matrix_element(x, subscripts, call):
    """m[i, j] for one cell, named by two numbers; None for any other part of a matrix."""
    from .mat import dims
    if len(subscripts) != 2 or any(name is not None for name, _ in subscripts):
        return None
    row, col = (v for _, v in subscripts)
    if not all(isinstance(v, RVector) and v.type in ("integer", "double") and len(v.data) == 1
               and v.data[0] is not None and 1 <= v.data[0] <= INT_MAX for v in (row, col)):
        return None
    i, j = int(row.data[0]), int(col.data[0])
    nr, nc = dims(x)
    if i > nr or j > nc:
        raise RError("subscript out of bounds", call)
    with mem.reserve(1, x.type):
        cell = RVector(x.type, [x.data[(j - 1) * nr + i - 1]])
    labels = x.attrs.get("dimnames")
    if labels is not None:
        # (a cell keeps its label if only the rows or only the columns have labels: cbind(a = 1:2, b = 3:4)[1, 2] is
        # named b, and with both it has no name; R 4.5.3, and help(drop), Value)
        rows, cols = labels.data
        if (rows is NULL) != (cols is NULL):
            cell.attrs = {"names": RVector("character", [cols.data[j - 1] if rows is NULL else rows.data[i - 1]])}
    return cell


def _positions(i, x, call):
    """The 0-based positions x[i] takes (None: NA), by R's rules for logical, numeric and character indices."""
    n = len(x.data)
    if i is NULL:
        return []
    if not isinstance(i, RVector):
        raise NotSupported("this kind of index")
    if i.type == "logical":
        m = max(n, len(i.data))
        if not i.data:
            return []
        out = []
        for k in range(m):
            f = i.data[k % len(i.data)]
            if f is None:
                out.append(None)
            elif f:
                out.append(k)
        return out
    if i.type in ("integer", "double"):
        pos, neg, has_na = [], set(), False
        for e in i.data:
            if e is None or (isinstance(e, float) and (e != e or math.isinf(e))):
                # (R reads NaN and +-Inf subscripts as NA: x[Inf] and x[-Inf] are NA)
                has_na = True
                pos.append(None)
                continue
            k = int(e)  # (toward zero: 2.9 is 2)
            if k > 0:
                pos.append(k - 1)
            elif k < 0:
                neg.add(-k - 1)
        if neg and (any(p is not None for p in pos) or has_na):
            raise RError("only 0's may be mixed with negative subscripts", call)
        if neg:
            return [k for k in range(n) if k not in neg]
        return pos
    if i.type == "character":
        names = _names(x)
        where = {}
        if names is not None:
            for k, nm in enumerate(names.data):
                # (an empty name never matches, not even "": list(a = 1, 2)[""] is $<NA> NULL, R 4.5.3)
                if nm and nm not in where:
                    where[nm] = k
        return [where.get(s) if s is not None else None for s in i.data]
    raise NotSupported("a %s index" % i.type)


def dollar(sess, call, args):
    x = args[0][1]
    if x is NULL:
        return NULL
    if isinstance(x, RVector):
        raise RError("$ operator is invalid for atomic vectors", call)
    if isinstance(x, REnv):
        f = call.args[1][1]
        name = getattr(f, "name", None) or (f.data[0] if isinstance(f, RVector) and f.type == "character" and len(f.data) == 1 else None)
        if name is None:
            raise NotSupported("$ with this name")
        from .envs import env_dollar
        return env_dollar(sess, x, name)
    if isinstance(x, RList):
        from .frames import dollar_df, is_df
        if is_df(x):
            f = call.args[1][1]
            name = getattr(f, "name", None) or (f.data[0] if isinstance(f, RVector) and f.type == "character" and len(f.data) == 1 else None)
            if name is None:
                raise NotSupported("$ with this name")
            return dollar_df(x, name)
        from .lists import dollar_list
        return dollar_list(x, call)
    raise NotSupported("$ on this kind of value")


# ---------------------------------------------------------------- constructors

def _length_arg(v, call):
    """A constructor's length: one number (a string is read as one), at least 0 (R 4.5.3)."""
    if isinstance(v, RVector) and len(v.data) == 1 and v.type in ("integer", "double", "character"):
        e = v.data[0]
        if v.type == "character":
            e = _parse_number(e)
        if e is not None and e == e and not math.isinf(e) and e > -1:
            return int(e)  # (truncated toward zero: numeric(-0.5) is numeric(0), R 4.5.3)
    raise RError("invalid 'length' argument", call)


ZERO = {"logical": False, "integer": 0, "double": 0.0, "complex": complex(0.0, 0.0), "character": ""}


def _constructor(rtype):
    def make(sess, call, args):
        v = _arg(args, "length", None)
        n = 0 if v is None else _length_arg(v, call)
        with mem.reserve(n, rtype):
            return RVector(rtype, [ZERO[rtype]] * n)
    return make


def complex_(sess, call, args):
    out_len = _arg(args, "length.out", None)
    n0 = 0 if out_len is None else _length_arg(out_len, call)
    polar = _arg(args, "modulus", None) is not None or _arg(args, "argument", None) is not None
    pairs = (("modulus", 1.0), ("argument", 0.0)) if polar else (("real", 0.0), ("imaginary", 0.0))
    given = [_arg(args, formal, None) for formal, _ in pairs]
    for v in given:
        if v is not None and (not isinstance(v, RVector) or v.type in ("character", "complex")):
            raise NotSupported("complex() with character or complex parts")
    n = max([n0] + [len(v.data) for v in given if v is not None])
    # (the result and both parts as doubles: the whole peak, before either part is converted: §8.5)
    with mem.reserve(n, "complex", (n, "double"), (n, "double")):
        parts = [[default] if v is None or not v.data else _doubles(v) for v, (_, default) in zip(given, pairs)]
        out = []
        for k in range(n):
            a, b = parts[0][k % len(parts[0])], parts[1][k % len(parts[1])]
            if (a is None and b is None) or (polar and (a is None or b is None)):
                out.append(None)
            elif a is None or b is None:
                # (one part missing is kept: R 4.5.3, Im(complex(real = NA, imaginary = 1)) is 1)
                out.append(cplx_of(a, b))
            elif polar:
                out.append(complex(a * math.cos(b), a * math.sin(b)))
            else:
                out.append(complex(a, b))
        return RVector("complex", out)


def _doubles(v):
    return [None if e is None else float(e) for e in v.data]


# ---------------------------------------------------------------- coercions

# (R's number syntax for as.numeric, R 4.5.3: decimal or hex, with an exponent (a hex one in binary, p); Inf,
# infinity and NaN in any case; ASCII spaces before; after, those and the Unicode spaces R strips there (not
# U+00A0, U+2007, U+202F or U+0085).  "NA" isn't one: as.numeric("NA") warns.  An empty or all-space string is NA
# without a warning)
_LEAD_SPACE = " \t\n\v\f\r"
_TRAIL_SPACE = _LEAD_SPACE + "\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2008\u2009\u200a\u2028\u2029\u205f\u3000"
_DECIMAL = re.compile(r"(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:[eE][+-]?[0-9]+)?\Z")
_HEX = re.compile(r"0[xX]([0-9a-fA-F]*)(\.[0-9a-fA-F]*)?(?:[pP]([+-]?[0-9]+))?\Z")
_NAMED = {"inf": math.inf, "infinity": math.inf, "nan": math.nan}


def _parse_number(s):
    """A string as R reads a number (None: NA; a float otherwise), or False where it isn't one."""
    if s is None:
        return None
    t = s.lstrip(_LEAD_SPACE).rstrip(_TRAIL_SPACE)
    if not t:
        return None if not s.strip(_TRAIL_SPACE) else False
    neg = t[0] == "-"
    body = t[1:] if t[0] in "+-" else t
    if body.lower() in _NAMED:
        x = _NAMED[body.lower()]
    elif _DECIMAL.match(body):
        x = float(body)
    else:
        m = _HEX.match(body)
        if not m or (not m.group(1) and m.group(2) is None and m.group(3) is None):
            return False
        x = _hex_value(m.group(1), (m.group(2) or ".")[1:], int(m.group(3) or 0))
    return -x if neg else x


def _ld(m, e):
    """m * 2**e rounded to a 64-bit significand, ties to even (R reads hex digits in 80-bit extended precision)."""
    b = m.bit_length()
    if b <= 64:
        return m, e
    sh = b - 64
    q, r = m >> sh, m & ((1 << sh) - 1)
    half = 1 << (sh - 1)
    if r > half or (r == half and q & 1):
        q += 1
    return q, e + sh


def _ld_add(m, e, d, de):
    """(m * 2**e) + (d * 2**de), rounded as _ld."""
    if e > de:
        m, e = m << (e - de), de
    elif de > e:
        d <<= de - e
    return _ld(m + d, e)


def _hex_value(ip, fp, p):
    """A hex number's value, as R 4.5.3 gives it: the digits read one at a time in extended precision, each
    fraction digit added as d / 16**k; then scaled by 2**p, exactly for p >= 0 (as.numeric("0x.8p1024") is 2^1023)
    and as a division by the double 2**-p otherwise, which is infinite past 1023 (as.numeric("0x1p-1074") is 0, as R
    gives it); rounded to a double once."""
    m, e = 0, 0
    for c in ip:
        m, e = _ld_add(m, e + 4, int(c, 16), 0)
    for k, c in enumerate(fp, 1):
        m, e = _ld_add(m, e, int(c, 16), -4 * k)
    if m == 0:
        return 0.0
    if p <= -1024:
        return 0.0
    e += p
    if e + m.bit_length() > 1025:
        return math.inf  # (past the double range, decided before any shift: "0x1p2147483647" is Inf)
    if e >= 0:
        try:
            return float(m << e)
        except OverflowError:
            return math.inf
    return m / (1 << -e)


def _to(v, to, call, sess, warn_call=None):
    """v's elements as type `to`, with R's warnings (NAs introduced by coercion [to integer range]): without a call
    of their own, as the primitive as.<type>() gives them, or naming warn_call (a closure's, as.vector's)."""
    frm = v.type
    bad = [False, False]
    out = []
    for e in v.data:
        out.append(_elt(e, frm, to, bad))
    if bad[0]:
        sess.warn("NAs introduced by coercion", warn_call)
    if bad[1]:
        sess.warn("NAs introduced by coercion to integer range", warn_call)
    return out


def _elt(e, frm, to, bad):
    from .base import coerce_elt
    if e is None:
        return coerce_elt(e, frm, to) if frm != "character" else None
    if frm == "character" and to in ("integer", "double", "complex"):
        x = _parse_number(e)
        if x is False and to == "complex" and "i" in e:
            # (R reads complex syntax such as "1+2i" here; a string without an i that isn't a number is NA, recorded)
            raise NotSupported("coercing this string to complex")
        if x is False:
            bad[0] = True
            return None
        if x is None:
            return None
        e, frm = x, "double"
    if frm == "complex" and to in ("integer", "double", "logical"):
        if cplx_na(e):
            return None  # (a part missing is NA, without a warning: R 4.5.3)
        raise NotSupported("coercing complex to %s" % to)
    if to == "integer":
        if frm == "double":
            if e != e:
                return None
            if math.isinf(e) or abs(e) >= INT_MAX + 1:
                bad[1] = True
                return None
            return int(e)
        return int(e)
    if to == "logical":
        if frm == "character":
            return {"TRUE": True, "true": True, "T": True, "True": True,
                    "FALSE": False, "false": False, "F": False, "False": False}.get(e)
        if frm == "double" and e != e:
            return None
        return bool(e)
    return coerce_elt(e, frm, to)


def _date_digits_once(extra, method):
    """as.character() of a Date passes its further arguments on to as.character.POSIXt(x, digits, OutDec, ...): a
    formal two of them match, exactly or by unique partial names (a formal an exact name took is no candidate for
    a partial one), is R's error, raised before the ignored-format warning (R 4.5.3:
    as.character(as.Date(0), digits = 1, digits = 2, format = "%Y") and dig = 1, di = 2 are errors,
    dig = 1, digits = 2 is not)."""
    formals = ("digits", "OutDec")
    exact = [name for name, _ in extra if name in formals]
    taken = set(exact)
    hits = exact + [f for name, _ in extra if name and name not in formals
                    for f in formals if f not in taken and f.startswith(name)]
    for f in formals:
        if hits.count(f) > 1:
            err = RError('formal argument "%s" matched by multiple actual arguments' % f, method)
            err.frames = ("as.character", "as.character.Date", "as.character")
            raise err


def _coercion(to):
    def conv(sess, call, args):
        if not args:
            return RVector(to, [])
        v = _atomic(args[0][1], "as.%s()" % to)
        if v is NULL:
            return RVector(to, [])
        if to == "character" and has_class(v, "Date"):
            from .dates import text_of
            method = Lang(sym("as.character.POSIXt"), [(None, Lang(sym("as.POSIXlt"), [(None, sym("x"))])),
                                                       (None, sym("..."))])
            _date_digits_once(args[1:], method)
            if any(name == "format" for name, _ in args[1:]):
                # (a format argument, whatever its value and even NULL, is ignored with a warning; a partial name
                # such as form= is not: R 4.5.3)
                sess.warn("as.character(td, ..) no longer obeys a 'format' argument; use format(td, ..) ?", method)
            return RVector("character", text_of(v))
        if to == "character" and has_class(v, "difftime"):
            raise NotSupported("as.character() of a difftime value")
        from .factors import is_factor, labels_of
        if is_factor(v):
            # (a factor's labels to character and logical, its codes to numbers: R 4.5.3)
            if to == "complex":
                raise NotSupported("as.complex() of a factor")
            try:
                # (codes keep their storage: arithmetic between factor kinds leaves doubles, which as.integer truncates)
                v = RVector("character", labels_of(v)) if to in ("character", "logical") else RVector(v.type, v.data)
            except RError as err:
                # (a malformed factor: R names the call's own argument, as.character.factor(<it>))
                err.call = Lang(sym("as.%s.factor" % to), call.args)
                raise
        with mem.reserve(len(v.data), to):
            data = list(v.data) if v.type == to else _to(v, to, call, sess)
            return RVector(to, data)
    return conv


# ---------------------------------------------------------------- tests

def _type_test(test):
    def f(sess, call, args):
        return RVector("logical", [test(args[0][1])])
    return f


def _is_type(*types, excluded=("factor",)):
    # (a factor is an integer vector, but is.numeric, is.integer and the rest say FALSE for it; a table's counts
    # are TRUE, R 4.5.3; is.numeric is FALSE for a Date or a difftime too, while is.double stays TRUE)
    return _type_test(lambda v: isinstance(v, RVector) and v.type in types
                      and not (v.attrs and "class" in v.attrs and any(c in excluded for c in v.attrs["class"].data)))


def _elementwise(test):
    """is.na and kin: one logical per element, the names, dim and dimnames kept (R 4.5.3: a matrix's test is a
    matrix with its dimension names, and an array's names attribute isn't kept)."""
    def f(sess, call, args):
        v = _atomic(args[0][1], "this is.*() test")
        if v is NULL:
            return RVector("logical", [])
        with mem.reserve(len(v.data), "logical"):
            attrs = {k: a for k, a in (v.attrs or {}).items() if k in ("names", "dim", "dimnames")}
            if "dim" in attrs:
                attrs.pop("names", None)
            return RVector("logical", [test(e, v.type) for e in v.data], attrs or None)
    return f


def _na(e, t):
    return e is None or (t == "double" and e != e) or (t == "complex" and (e.real != e.real or e.imag != e.imag))


def _nan(e, t):
    # (a complex part that is NA isn't NaN: R 4.5.3, is.nan(complex(real = NA, imaginary = 1)) is FALSE)
    return e is not None and ((t == "double" and e != e) or
                              (t == "complex" and any(p is not None and p != p for p in cplx_parts(e))))


def _finite(e, t):
    if e is None or t == "character":
        return False
    if t == "complex":
        return math.isfinite(e.real) and math.isfinite(e.imag)
    return t in ("logical", "integer") or math.isfinite(e)


def _infinite(e, t):
    if e is None or t not in ("double", "complex"):
        return False
    if t == "complex":
        return math.isinf(e.real) or math.isinf(e.imag)
    return math.isinf(e)


def is_vector(sess, call, args):
    x = _arg(args, "x")
    if x is MISSING:
        raise RError('argument "x" is missing, with no default', call)
    mode = _arg(args, "mode", None)
    m = "any" if mode is None else (mode.data[0] if isinstance(mode, RVector) and mode.type == "character" and len(mode.data) == 1 else None)
    if m is None:
        raise RError("invalid 'mode' argument", call)
    if isinstance(x, RList):
        # (a list is a vector, names its only allowed attribute: is.vector(list(a = 1), mode = "list"), R 4.5.3)
        return RVector("logical", [m in ("any", "list") and not (x.attrs and set(x.attrs) != {"names"})])
    if not isinstance(x, RVector) or (x.attrs and set(x.attrs) != {"names"}):
        return RVector("logical", [False])
    want = {"any": TYPES, "numeric": ("integer", "double"), "double": ("double",), "integer": ("integer",),
            "logical": ("logical",), "character": ("character",), "complex": ("complex",)}.get(m, ())
    return RVector("logical", [x.type in want])


# ---------------------------------------------------------------- options

SIGNIF_OPTIONS = ("show.signif.stars", "show.coef.Pvalues", "useFancyQuotes")
SETTABLE_OPTIONS = ("digits", "scipen", "width", "max.print", "OutDec", "expressions", "warnPartialMatchArgs") + SIGNIF_OPTIONS
# (R's own options: every name ?options documents (an item may name two) and every one a vanilla R 4.5.3 session
# sets, rill-tests/check-option-names.py. Each changes what R does, so one Rill doesn't implement is refused, never
# stored and ignored)
R_OPTIONS = frozenset((
    "add.smooth", "askYesNo", "BioC_mirror", "bitmapType", "browser", "browserNLdisabled", "catch.script.errors",
    "CBoundsCheck", "ccaddress", "check.bounds", "checkPackageLicense", "citation.bibtex.max", "conflicts.policy",
    "continue", "contrasts", "de.cellwidth", "defaultPackages", "demo.ask", "deparse.cutoff", "deparse.max.lines",
    "device", "device.ask.default", "digits", "digits.secs", "download.file.extra", "download.file.method",
    "dvipscmd", "echo", "editor", "encoding", "error", "example.ask", "expressions", "help.htmlmath", "help.htmltoc",
    "help.ports", "help.search.types", "help.try.all.packages", "help_type", "HTTPUserAgent", "install.lock",
    "install.packages.check.source", "install.packages.compile.from.source", "internet.info", "interrupt",
    "keep.parse.data", "keep.parse.data.pkgs", "keep.source", "keep.source.pkgs", "locatorBell", "mailer", "matprod",
    "max.contour.segments", "max.print", "mc.cores", "menu.graphics", "na.action", "Ncpus", "nwarnings", "OutDec",
    "pager", "papersize", "PCRE_limit_recursion", "PCRE_study", "PCRE_use_JIT", "pdfviewer", "pkgType", "printcmd",
    "prompt", "repos", "rl_word_breaks", "save.defaults", "save.image.defaults", "scipen", "setWidthOnResize",
    "show.coef.Pvalues", "show.error.locations", "show.error.messages", "show.nls.convergence", "show.signif.stars",
    "showErrorCalls", "showNCalls", "showWarnCalls", "str", "str.dendrogram.last", "SweaveHooks", "SweaveSyntax",
    "texi2dvi", "timeout", "topLevelEnvironment", "traceback.max.lines", "ts.eps", "ts.S.compat", "unzip",
    "url.method", "useFancyQuotes", "verbose", "warn", "warn.FPU", "warning.expression", "warning.length",
    "warnPartialMatchArgs", "warnPartialMatchAttr", "warnPartialMatchDollar", "width", "windowsTimeouts"))
# (the Jupyter R kernel's options, jupyter.* and repr.*, change what a notebook shows, which Rill's notebook display
# doesn't read: refused like R's own; jupyter.pager_classes only when it names a class, _options_checked)
DISPLAY_PREFIXES = ("jupyter.", "repr.")


def option_refused(name):
    """Whether options(name =) is refused by its name: an R or display option Rill doesn't implement. Any other
    name (a user's own, or a package's Rill doesn't provide) is only stored, as R stores it."""
    if name in SETTABLE_OPTIONS or name == "jupyter.pager_classes":
        return False
    return name in R_OPTIONS or name.startswith(DISPLAY_PREFIXES)


def _options_checked(args):
    # (the kernel's pager takes values of the classes jupyter.pager_classes names; with none named, every value
    # shows inline, as Rill shows it: refused otherwise, before any option is set)
    for name, v in args:
        if name == "jupyter.pager_classes" and not (v is NULL or (isinstance(v, RVector) and v.type == "character"
                                                                  and not v.data)):
            raise NotSupported("options(jupyter.pager_classes =) naming a class")


def options(sess, call, args):
    """options(name = value, ...): sets supported print options; returns the old values invisibly
    (printing that list is A1.6's)."""
    if not args:
        raise NotSupported("listing every option with options()")
    from .base import _digits_integer, _digits_option
    _options_checked(args)
    for name, v in args:
        if name is None:
            raise NotSupported("options() with an unnamed argument")
        if name == "digits":
            sess.options["digits"] = _digits_option(v, call, sess)
        elif name == "expressions":
            from .base import _integer_scalar
            n, warning = _integer_scalar(v)
            if warning or n is None or not 25 <= n <= 500000:
                raise RError("invalid 'expressions' parameter, allowed 25...500000", call)
            sess.options[name] = n
        elif name == "warnPartialMatchArgs":
            if not isinstance(v, RVector) or v.type != "logical" or len(v) != 1 or v.data[0] is None:
                raise NotSupported("options(warnPartialMatchArgs =) other than one logical value")
            sess.options[name] = v.data[0]
        elif name == "scipen":
            if v is NULL:
                raise RError("option 'scipen' cannot be deleted", call)
            from .factors import is_factor
            if not (isinstance(v, RVector) and len(v.data) == 1 and v.type in ("logical", "integer", "double")
                    and not is_factor(v)):
                raise RError("invalid 'scipen'", call)
            e = v.data[0]
            if e is None or e != e:
                k = None
            elif abs(e) >= 2147483648:
                raise RError("setting scipen=%g is out of range" % e, call)
            else:
                k = int(e)
            used = 0 if k is None else max(-9, min(9999, k))
            if used != k:
                sess.warn("invalid 'scipen' %d, used %d" % (-2147483648 if k is None else k, used), call)
            sess.options["scipen"] = used
        elif name in ("width", "max.print"):
            if v is NULL:
                raise RError("option '%s' cannot be deleted" % name, call)
            k, warning = _digits_integer(v)
            if warning:
                sess.warn(warning, call)
            if name == "width" and (k is None or not 10 <= k <= 10000):
                raise RError("invalid 'width' parameter, allowed 10...10000", call)
            if name == "max.print" and (k is None or k < 1):
                raise RError("invalid value for 'max.print'", call)
            sess.options[name] = k
        elif name in SIGNIF_OPTIONS:
            if isinstance(v, RVector) and v.type == "logical" and len(v.data) == 1 and v.data[0] is not None:
                sess.options[name] = v.data[0]
            elif name != "useFancyQuotes":
                sess.options[name] = None
            else:
                raise NotSupported("options(%s =) other than one logical value" % name)
        elif name == "OutDec":
            # (printing reads only ".", so any other mark is refused rather than silently ignored)
            if not (isinstance(v, RVector) and v.type == "character" and len(v.data) == 1 and v.data[0] == "."):
                raise NotSupported('options(OutDec =) other than "."')
            sess.options[name] = v.data[0]
        elif option_refused(name):
            raise NotSupported("options(%s =)" % name)
        elif name == "par.ask.default":
            # (R 4.5.3 checks these two when they are set, though ?options names neither)
            raise RError('"par.ask.default" has been replaced by "device.ask.default"', call)
        elif name == "stringsAsFactors" and v is not NULL:
            if not (isinstance(v, RVector) and v.type == "logical" and len(v.data) == 1 and v.data[0] is not None):
                raise RError("invalid value for 'stringsAsFactors'", call)
            if v.data[0]:
                sess.warn("'options(stringsAsFactors = TRUE)' is deprecated and will be disabled", call)
            sess.options[name] = v
        elif v is NULL:
            sess.options.pop(name, None)
        else:
            sess.options[name] = v
    sess.visible = False
    return OLD_OPTIONS


class _OldOptions:
    """options()'s result: a list, which Rill doesn't print until A1.6."""
    __slots__ = ()


OLD_OPTIONS = _OldOptions()


def refuse_raw(sess, call, args):
    # (unreached: base._preflight_raw refuses raw() and as.raw() before their arguments run)
    raise NotSupported("raw vectors")


# ---------------------------------------------------------------- the functions base.py registers, by name

logical_ = _constructor("logical")
integer_ = _constructor("integer")
double_ = _constructor("double")
character_ = _constructor("character")
as_logical = _coercion("logical")
as_integer = _coercion("integer")
as_double = _coercion("double")
as_character = _coercion("character")
as_complex = _coercion("complex")
is_numeric = _is_type("integer", "double", excluded=("factor", "Date", "difftime"))
is_character = _is_type("character")
is_logical = _is_type("logical")
is_integer = _is_type("integer")
is_double = _is_type("double")
is_complex = _is_type("complex")
is_null = _type_test(lambda v: v is NULL)
is_na = _elementwise(_na)
is_nan = _elementwise(_nan)
is_finite = _elementwise(_finite)
is_infinite = _elementwise(_infinite)
