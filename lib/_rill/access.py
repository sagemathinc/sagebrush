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
from .eval import PLAIN, NotSupported, RError, plain_error
from .values import MISSING, NULL, Lang, RBuiltin, RClosure, REnv, RExpr, RList, RVector, Sym, cplx_na, cplx_parts, has_class, sym, unmatched, user_marked

INT_MAX = 2147483647
TYPES = ("logical", "integer", "double", "complex", "character")


def _atomic(v, what):
    if v is NULL or isinstance(v, RVector):
        return v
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
    if nm is None and isinstance(v, (RVector, RList)) and v.attrs and "dim" in v.attrs and len(v.attrs["dim"].data) == 1:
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

def index(sess, call, args):
    """x[i], read-only (`[<-` is A1.5's)."""
    from .frames import index_df, is_df
    if not args:
        # (`[`() with no argument at all, R 4.5.3)
        return NULL
    if isinstance(args[0][1], (RClosure, RBuiltin)):
        from .callfns import not_subsettable
        raise not_subsettable(sess, args[0][1], call)
    if isinstance(args[0][1], REnv):
        raise RError("object of type 'environment' is not subsettable", call)
    if is_df(args[0][1]):
        return index_df(args[0][1], args, call)
    from .mat import dims
    from .factors import is_factor
    if is_factor(args[0][1]) and dims(args[0][1]) is None:
        return _index_factor(sess, call, args)
    args = _without_drop(args, call)
    if len(args) > 2:
        x = args[0][1]
        if dims(x) is not None and set(x.attrs) <= {"dim", "dimnames"}:
            return _matrix_index(x, args[1:], call)
        if isinstance(x, RVector) and "dim" in (x.attrs or {}):
            if "class" not in x.attrs:
                # (its other attributes, such as scale()'s, don't stay: R 4.5.3)
                b = RVector(x.type, x.data, {k: a for k, a in x.attrs.items() if k in ("dim", "dimnames")})
                if dims(b) is not None:
                    return _matrix_index(b, args[1:], call)
            raise NotSupported("indexing an array")
        if x is NULL:
            # (NULL[1, 1] and NULL[list(1), 1] are NULL, R 4.5.3: drop-null-any-subscript)
            return NULL
        raise RError("incorrect number of dimensions", call)
    if isinstance(args[0][1], RList):
        from .lists import index_list
        return index_list(args[0][1], args[1][1] if len(args) > 1 else MISSING, call)
    x = _atomic(args[0][1], "`[`")
    if x is NULL:
        return NULL
    i = args[1][1] if len(args) > 1 else MISSING
    if i is MISSING:
        return x
    if x.attrs and "dim" in x.attrs and x.attrs.keys() <= {"dim", "dimnames"} and len(x.attrs["dim"].data) > 1:
        # (one subscript of a matrix or an array: its elements in column order, without names, R 4.5.3)
        whole, extents = x, x.attrs["dim"].data
        x = RVector(x.type, x.data)
        shape = i.attrs.get("dim") if isinstance(i, RVector) and i.attrs else None
        if shape is not None and len(shape.data) == 2 and shape.data[1] == len(extents):
            if i.type == "character":
                # (its rows name a cell by the dimnames)
                from .tablefns import by_coordinates
                return by_coordinates(sess, whole, i, call)
            if i.type in ("integer", "double"):
                with mem.reserve(shape.data[0], "integer"):
                    return index(sess, call, [(None, x), (None, _cells(i, extents, call))])
    if has_class(x, "Date") or has_class(x, "difftime"):
        from .dates import bare, one_extent_kept, restore
        return restore(one_extent_kept(index(sess, call, [(None, bare(x)), (None, i)]), x), x)
    x = unmatched(x)
    if x.attrs and set(x.attrs) != {"names"}:
        raise NotSupported("`[` of a vector with attributes other than names")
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


def _without_drop(args, call):
    """`[`'s arguments without drop = when at most one subscript is left, where it changes nothing (base/Extract.html:
    "relevant for matrices and arrays").  The first argument named drop isn't a subscript and its value isn't read: a
    string, a list, NULL, NA and an empty one all give x[2] (drop-any-value).  A later one is a subscript like any
    other: x[drop = FALSE, drop = 2] is x[2], x[2, drop = 1, drop = 2] has two subscripts (drop-repeated).  Two or more
    subscripts keep it for the matrix functions, and a vector's error is the same with it."""
    at = [k for k, (name, _) in enumerate(args) if k and name == "drop"]
    if not at:
        return args
    x = args[0][1]
    if len(at) > 1:
        for cls in ("Date", "difftime"):
            if has_class(x, cls):
                # (a Date's and a difftime's drop = is given once: drop-date, drop-difftime; a table's: tablefns.py)
                raise RError('formal argument "drop" matched by multiple actual arguments')
    rest = args[:at[0]] + args[at[0] + 1:]
    if len(rest) > 2:
        # (a vector's second subscript is the error whatever drop = is: x[1, 2, drop = TRUE])
        return args
    return rest


def drop_twice(call, x):
    """x[...] where drop = is given twice, x having run and the other arguments not yet: to a factor, a Date, a difftime,
    a table and a data frame it is a matching error, and none of their values runs (drop-factor-duplicate-unforced-effect,
    drop-twice-unforced).  In any other x a repeated drop = is an ordinary subscript; for a class not known here the
    values must be at hand."""
    if sum(name == "drop" for name, _ in call.args[1:]) < 2:
        return
    from .factors import is_factor
    if is_factor(x):
        raise _factor_drop_twice(call)
    classes = x.attrs["class"].data
    if any(cls in classes for cls in ("Date", "difftime", "table", "data.frame")):
        raise RError('formal argument "drop" matched by multiple actual arguments')
    if not user_marked(x) and "noquote" not in classes and any(_at_hand(v) is None for _, v in call.args[1:]):
        raise NotSupported("drop = given more than once beside a value that has to be computed")


def _factor_drop_twice(call):
    err = RError('formal argument "drop" matched by multiple actual arguments', Lang(sym("[.factor"), call.args))
    err.frames = ["["]
    return err


def _at_hand(v):
    """The value an argument has without running anything: a constant, a value passed on (do.call's, a promise that has
    run or stands for a constant), or MISSING; else None."""
    from .eval import UNFORCED, _Literal, _Promise
    if isinstance(v, _Literal):
        v = v.value
    if isinstance(v, _Promise):
        v = v.expr if v.value is UNFORCED else v.value
    return v if v is MISSING or v is NULL or isinstance(v, (RVector, RList)) else None


def _index_factor(sess, call, args):
    """f[i, drop = FALSE] of a factor f without dim: the map from positions to levels at the chosen positions, every
    level kept, or with drop = TRUE only those that occur (?Extract.factor; the names in parentheses are cases of
    rill-tests/fac/test_903.R)."""
    x = args[0][1]
    drop, dropped, subs = MISSING, False, []
    for name, v in args[1:]:
        if name == "x":
            # (R takes that value for the factor: S6-x-named)
            raise NotSupported("`[` of a factor with a subscript named x")
        if name != "drop":
            subs.append(v)
        elif not dropped:
            # (an empty one is given too: fr2-empty-drop-twice)
            drop, dropped = v, True
        else:
            # (the help page's method, with the arguments `[` got: drop-factor-error-duplicate)
            err = RError('formal argument "drop" matched by multiple actual arguments',
                         Lang(sym("[.factor"), call.args) if isinstance(call, Lang) else call)
            err.frames = ["["]
            raise err
    if len(subs) > 1:
        raise _default_error(RError("incorrect number of dimensions", call), call)
    out = _factor_elements(sess, call, x, subs[0] if subs else MISSING)
    if drop is MISSING:
        return out
    from .mkfactor import factor, flag
    # (drop is looked at after the subscripts, whatever they select: S7-stop)
    if not flag(drop):
        return out
    lev = x.attrs.get("levels")
    # (factor() of what is selected; a level NA stays if it is used: S10-same-as-factor, S4-na-level)
    keep_na = isinstance(lev, RVector) and None in lev.data
    # (what is selected is held meanwhile: its codes and its names)
    with mem.reserve(0 if out.data is x.data else len(out.data), "list", (len(out.data), "list")):
        return factor(sess, call, [("x", out), *([("exclude", NULL)] if keep_na else [])])


def _default_error(err, call):
    """A subscript's error with the call R's header and "Calls:" name, the default method's
    (access/test_5.R drop-factor-error-extra-subscript, drop-factor-error-negative-first)."""
    from .eval import method_call
    if err.call is call and call is not None:
        err.call, err.frames = method_call(call, "[.default"), ["[", "[.factor", "NextMethod"]
    return err


def _factor_elements(sess, call, x, sub):
    """The factor x at the subscript sub, with all of its levels."""
    if sub is MISSING:
        _integer_codes(x)
        # (f[] keeps every attribute, the class last: S3-attribute-order)
        attrs = dict(x.attrs)
        attrs["class"] = attrs.pop("class")
        return RVector(x.type, x.data, attrs)
    # (subscripts of no use: S1-other-types, C5-index-types)
    kinds = ((RList, "list"), (Sym, "symbol"), (Lang, "language"), (RClosure, "closure"), (REnv, "environment"),
             (RBuiltin, "builtin"), (RExpr, "expression"))
    kind = next((word for cls, word in kinds if isinstance(sub, cls)), None)
    if isinstance(sub, RVector) and sub.type == "complex":
        kind = "complex"
    if kind is not None:
        raise _default_error(RError("invalid subscript type '%s'" % kind, call), call)
    # (the codes are chosen as an integer vector's elements, with its names; a subscript counts by its bare elements, a
    # factor by its codes: S1-other-types)
    names = _names(x)
    codes = RVector(x.type, x.data, {"names": names} if names is not None else None)
    try:
        got = index(sess, call, [(None, codes), (None, RVector(sub.type, sub.data) if isinstance(sub, RVector) else sub)])
    except RError as err:
        raise _default_error(err, call)
    _integer_codes(x)   # (after the subscript's own errors: r4-factor-of-doubles)
    attrs = dict(got.attrs or {})
    attrs.update((k, x.attrs[k]) for k in ("contrasts", "levels", "class") if k in x.attrs)  # (S3-attribute-order)
    return RVector(got.type, got.data, attrs)


def _integer_codes(x):
    if x.type != "integer":
        # (a factor divided by an ordered one: drop-float-backed-factor)
        raise plain_error('adding class "factor" to an invalid object')


def _matrix_index(x, subscripts, call):
    """m[i, j] of a matrix whose only attributes are dim and dimnames, by R 4.5.3's rules (checked as a black box):
    each subscript picks rows or columns as `[` picks elements, an empty one all of them; then drop = TRUE (the default)
    drops the extents of exactly 1, a result keeping one extent takes that extent's names, and a 1 x 1 result the one
    extent's names there are, if only one extent has any.  Tags other than the first drop = are ignored: the
    subscripts are positional (m[j = 2, i = 1] is m[2, 1]), and a second drop = is a third subscript."""
    from .mat import dims, dimnames
    drop, subs, seen = True, [], False
    for name, v in subscripts:
        if name == "drop" and not seen:
            seen = True
            if not (isinstance(v, RVector) and v.type == "logical" and len(v.data) == 1 and v.data[0] is not None):
                raise NotSupported("`[`(drop =) other than one TRUE or FALSE")
            drop = v.data[0]
        else:
            subs.append(v)
    if len(subs) < 2:
        raise NotSupported("matrix indexing with one subscript and drop =")
    if len(subs) > 2:
        raise RError("incorrect number of dimensions", call)
    i, j = subs
    nr, nc = dims(x)
    rn, cn = dimnames(x, named=True)  # (the result keeps those names itself, below)
    has_dn = x.attrs.get("dimnames") is not None
    # (the whole peak, before any position is computed: neither subscript takes more positions than its bound, read
    # without allocating, and the result and its dimnames are as long; the margin covers a position's own integer
    # and a list's growth, beyond an element's slot; §8.5)
    bi, bj = _dim_bound(i, nr), _dim_bound(j, nc)
    extra = [(bi + bj, "character")] if has_dn else []
    # (a character subscript matches through a map of its extent's names, one entry per name)
    lookup = sum(extent for sub, extent in ((i, nr), (j, nc)) if isinstance(sub, RVector) and sub.type == "character")
    # (and a negative subscript's exclusions, at most one per row or column of its extent)
    excluded = sum(extent for sub, extent in ((i, nr), (j, nc)) if _has_negative(sub))
    # (an empty subscript's positions are a range, which holds nothing)
    positions = (0 if i is MISSING else bi) + (0 if j is MISSING else bj) + excluded
    with mem.reserve(bi * bj, x.type, (positions, "integer"), (lookup, "character"), *extra,
                     extra_bytes=16 * positions + _FRAME_BYTES):
        rows = _dim_positions(i, nr, rn, has_dn, call)
        cols = _dim_positions(j, nc, cn, has_dn, call)
        data = [None] * (len(rows) * len(cols))
        k = 0
        for c in cols:
            for r in rows:
                if r is not None and c is not None:
                    data[k] = x.data[c * nr + r]
                k += 1
        part_r, part_c = _dim_names(rn, rows), _dim_names(cn, cols)
        if drop and (len(rows) == 1 or len(cols) == 1):
            if len(rows) == 1 and len(cols) == 1:
                # (a 1 x 1 result keeps the names of its one named extent, none when both or neither are named)
                only = part_r if part_c is None else part_c if part_r is None else None
                return _with_names(x.type, data, only)
            return _with_names(x.type, data, part_c if len(rows) == 1 else part_r)
        attrs = {"dim": RVector("integer", [len(rows), len(cols)])}
        if has_dn:
            dn = x.attrs["dimnames"]
            attrs["dimnames"] = RList([NULL if part_r is None else part_r, NULL if part_c is None else part_c],
                                      dict(dn.attrs) if dn.attrs else None)
        return RVector(x.type, data, attrs)


def _cells(i, extents, call):
    """The positions, from 1, that the rows of matrix i name, a subscript for each of the extents in each row.  A row's
    subscripts are read in turn: the first that is NA makes it an NA, a zero makes it name none, a negative one or one
    past its extent is the error, whatever the ones after it are (R 4.5.3).  A number past the integers, which R takes
    as NA with a warning, is refused, wherever it stands."""
    if any(e is not None and e == e and (math.isinf(e) or abs(int(e)) > _INT_MAX) for e in i.data):
        raise NotSupported("a matrix subscript past the integer range")
    n, out = len(i.data) // len(extents), []
    for r in range(n):
        at, step = 1, 1
        for k, m in enumerate(extents):
            e = i.data[r + k * n]
            if e is None or e != e:
                out.append(None)
                break
            e = int(e)
            if not e:
                break
            if e < 0:
                raise RError("negative values are not allowed in a matrix subscript", call)
            if e > m:
                raise RError("subscript out of bounds", call)
            at += (e - 1) * step
            step *= m
        else:
            out.append(at)
    return RVector("integer", out)


def _dim_bound(sub, extent):
    """At most how many rows (or columns) a subscript picks, read without allocating: the extent for an empty, a
    logical or a negative subscript (a longer logical one is an error), else the subscript's own length."""
    if sub is NULL:
        return 0
    if not isinstance(sub, RVector) or sub.type == "logical":
        return extent
    if _has_negative(sub):
        return extent
    return len(sub.data)


def _has_negative(sub):
    """Whether a numeric subscript excludes: an element negative once truncated toward zero, as positions are read
    (-0.1 is 0, so it picks nothing and excludes nothing; NaN is NA; -Inf counts, and is refused later)."""
    return isinstance(sub, RVector) and sub.type in ("integer", "double") and any(e is not None and e <= -1 for e in sub.data)


def _dim_names(names, picks):
    """One extent's names after the pick (None: no names, as R leaves an extent picked down to nothing)."""
    if names is None or not picks:
        return None
    return RVector("character", [None if p is None else names.data[p] for p in picks])


# (the operation's own few objects beside its lists: the result's header, the ranges and the loop's integers)
_FRAME_BYTES = 4096

# (R reads subscripts as integers: past this, R 4.5.3 warns and reads NA; Rill refuses)
_INT_MAX = 2 ** 31 - 1


def _dim_positions(sub, extent, names, has_dimnames, call):
    """The 0-based rows (or columns) one matrix subscript picks (None: NA): all of them for an empty subscript;
    a logical one recycled to the extent, an error when longer; numbers past the extent are out of bounds, except
    negative ones, which drop nothing; character ones match the extent's names, first match."""
    if sub is MISSING:
        return range(extent)
    if sub is NULL:
        return []
    # (a subscript's names and shape don't matter: a matrix subscript is read as its elements, R 4.5.3)
    if not isinstance(sub, RVector) or (sub.attrs and not set(sub.attrs) <= {"names", "dim", "dimnames"}):
        raise NotSupported("this kind of matrix subscript")
    if sub.type == "logical":
        if len(sub.data) > extent:
            raise RError("(subscript) logical subscript too long", call)
        if not sub.data:
            return []
        out = []
        for k in range(extent):
            f = sub.data[k % len(sub.data)]
            if f is None:
                out.append(None)
            elif f:
                out.append(k)
        return out
    if sub.type in ("integer", "double"):
        # (a first pass that allocates nothing: an element past the extent is out of bounds before signs are
        # compared, wherever it stands, R 4.5.3)
        has_pos = has_neg = has_na = False
        for e in sub.data:
            if e is None or (isinstance(e, float) and e != e):
                has_na = True
                continue
            if math.isinf(e):
                raise NotSupported("a matrix subscript past the integer range")
            k = int(e)  # (toward zero: 2.9 is 2; truncated before the range is checked, as R does)
            if abs(k) > _INT_MAX:
                raise NotSupported("a matrix subscript past the integer range")
            if k > extent:
                raise RError("subscript out of bounds", call)
            has_pos = has_pos or k > 0
            has_neg = has_neg or k < 0
        if has_neg and (has_pos or has_na):
            raise RError("only 0's may be mixed with negative subscripts", call)
        if has_neg:
            # (only the exclusions inside the extent are kept: at most one per row or column)
            out = set()
            for e in sub.data:
                k = -int(e) - 1
                if 0 <= k < extent:
                    out.add(k)
            return [k for k in range(extent) if k not in out]
        return [None if e is None or (isinstance(e, float) and e != e) else int(e) - 1
                for e in sub.data if e is None or (isinstance(e, float) and e != e) or int(e) != 0]
    if sub.type == "character":
        if not has_dimnames:
            raise RError("no 'dimnames' attribute for array", call)
        if names is None:
            # (an extent without names, in a matrix with dimnames: no name matches)
            if sub.data:
                raise RError("subscript out of bounds", call)
            return []
        where = {}
        for k, nm in enumerate(names.data):
            if nm and nm not in where:
                where[nm] = k
        out = []
        for s_ in sub.data:
            if s_ is None or s_ not in where:
                raise RError("subscript out of bounds", call)
            out.append(where[s_])
        return out
    raise NotSupported("a %s matrix subscript" % sub.type)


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
    if isinstance(x, (RClosure, RBuiltin)):
        from .callfns import not_subsettable
        raise not_subsettable(sess, x, call)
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

def _length_arg(sess, v, call):
    """A constructor's length: one number, at least 0, a fraction truncated; any other is R's error (rare.py)."""
    if type(v) is RVector and len(v.data) == 1 and (v.type == "integer" or v.type == "double"):
        e = v.data[0]
        if e is not None and -1 < e <= 4503599627370496:
            return int(e)
    from .rare import length_arg
    return length_arg(sess, v, call)


ZERO = {"logical": False, "integer": 0, "double": 0.0, "complex": complex(0.0, 0.0), "character": ""}


def _constructor(rtype):
    def make(sess, call, args):
        v = _arg(args, "length", None)
        n = 0 if v is None else _length_arg(sess, v, call)
        with mem.reserve(n, rtype):
            return RVector(rtype, [ZERO[rtype]] * n)
    return make


# ---------------------------------------------------------------- coercions

# (R's number syntax for as.numeric, R 4.5.3: decimal or hex, with an exponent (a hex one in binary, p); Inf,
# infinity and NaN in any case; ASCII spaces before; after, those and the Unicode spaces R strips there (not
# U+00A0, U+2007, U+202F or U+0085).  "NA" isn't one: as.numeric("NA") warns.  An empty or all-space string is NA
# without a warning)
_LEAD_SPACE = " \t\n\v\f\r"
_TRAIL_SPACE = _LEAD_SPACE + "\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2008\u2009\u200a\u2028\u2029\u205f\u3000"
# (each string matches in one way: a number with a wrong end takes time by its length)
_DECIMAL = re.compile(r"(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?\Z")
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
        # (the double nearest the decimal, ties to even: IEEE 754-2019, section 5.12.2.  R 4.5.3 gives another
        # double for a few decimals: design/rill.md section 14, rill-tests/arith/test_10.R)
        x = float(body)
    else:
        m = _HEX.match(body)
        if not m or (not m.group(1) and m.group(2) is None and m.group(3) is None):
            return False
        x = _hex_value(m.group(1), (m.group(2) or ".")[1:], _hex_exponent(m.group(3)))
    return -x if neg else x


def _hex_exponent(t):
    """A hex number's binary exponent from its digits; one of more than 18, which no length of digits before it makes
    up for, as 10**18 or its negative."""
    if not t:
        return 0
    neg = t[0] == "-"
    d = t.lstrip("+-").lstrip("0") or "0"
    p = 10 ** 18 if len(d) > 18 else int(d)
    return -p if neg else p


def _hex_value(ip, fp, p):
    """The double nearest the hex number ip.fp times 2**p, ties to even (IEEE 754-2019, section 5.12.3): its digits
    are a whole number, scaled by a power of two and rounded once.  R 4.5.3 gives some another value, 0 for
    as.numeric("0x1p-1074") (design/rill.md section 14, rill-tests/arith/test_10.R)."""
    m, e = int(ip + fp or "0", 16), p - 4 * len(fp)
    top = e + m.bit_length()  # (m * 2**e is less than 2**top, and at least half of that)
    if not m or top < -1074:
        return 0.0
    if top > 1024:
        return math.inf
    try:
        # (Python's quotient of two whole numbers, and a whole number as a float, are rounded to nearest, ties to even)
        return float(m << e) if e >= 0 else m / (1 << -e)
    except OverflowError:
        return math.inf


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
        v = args[0][1]
        if to == "character" and isinstance(v, RList) and v.attrs and "class" in v.attrs and \
                "condition" in v.attrs["class"].data:
            from .conditions import as_text
            return RVector("character", [as_text(v)])
        v = _atomic(v, "as.%s()" % to)
        if v is NULL:
            return RVector(to, [])
        if to == "character" and has_class(v, "Date"):
            from .dates import text_of
            method = PLAIN
            _date_digits_once(args[1:], method)
            if any(name == "format" for name, _ in args[1:]):
                # (a format argument, whatever its value and even NULL, is ignored with a warning; a partial name
                # such as form= is not: R 4.5.3)
                sess.warn("as.character(td, ..) no longer obeys a 'format' argument; use format(td, ..) ?", method)
            return RVector("character", text_of(v))
        if to == "character" and has_class(v, "difftime"):
            if len(args) > 1:
                raise NotSupported("as.character() of a time difference with more arguments")
            v = RVector(v.type, v.data)  # (its numbers, R 4.5.3)
        if to == "double" and len(args) > 1 and has_class(v, "difftime"):
            from .dates import difftime_numbers
            with mem.reserve(len(v.data), to):
                return difftime_numbers(call, v, args[1:])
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
        # (numbers as text: long at a large scipen, mem.text_extra)
        with mem.reserve(len(v.data), to, extra_bytes=mem.text_extra(v, to)):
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
    from .summary import options_changed
    _options_checked(args)
    for name, v in args:
        if name is None:
            raise NotSupported("options() with an unnamed argument")
        if name == "digits":
            sess.digits_set = True
            sess.options["digits"] = _digits_option(v, call, sess)
            options_changed(sess)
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
            # (?options: from -9 to 9999.  R 4.5.3: options(scipen = 9999) is kept and 10000
            # becomes 9999, -9 is kept and -10 becomes -9: rill-tests/access/test_7.R)
            used = 0 if k is None else max(-9, min(9999, k))
            if used != k:
                sess.warn("invalid 'scipen' %d, used %d" % (-2147483648 if k is None else k, used), call)
            sess.digits_set = True
            sess.options["scipen"] = used
            options_changed(sess)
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
