"""Magma mode's intrinsics that reorder or change a value: Sort, ParallelSort, Prune, and the row and column
operations of matrices, as functions and with a reference argument (~).  Loaded on first use.

Rewritten from public sources: Magma 2.18's printed answers.  The merge sort is the textbook one: sorted runs of 1, 2,
4, ... elements merged pairwise, which takes at most n*ceil(log2 n) comparisons and ends whatever they answer.
"""

import array
import functools
import operator
import weakref

import _magma as _m
from _magma import (MList, MMap, MRange, MRec, MReal, MSeq, MSet, MTuple, MagmaError, RefK, _MFFMat, _MFFVec,
                    _MFinField, _MIntFact, _MMatrix, _MModMat, _MPerm, _MResElt, _MSymGroup, _MVector, _QQ, _UNASSIGNED,
                    _UNDEF, _ZZ, _Fraction, _arg_error, _bad_types, _dispatch_type, _fact_settle, _first, _int, _is_ff,
                    _is_copied, _keep_inf, _multi, _order, _own, _remember, _sa, _sffmat, _smat, _sp, _trim)


# ------------------------------------------------------------------ calls by reference

def _uninitialized(name, args):
    """Magma's error for f(~x) where x has no value: which argument it is, and the types."""
    k = next(i for i, a in enumerate(args) if a is _UNASSIGNED) + 1
    types = str(_bad_types(name, args)).split("\n", 1)[1]
    return MagmaError("Argument %d has not been initialized\n%s" % (k, types), "'%s'" % name, True)


def _first_by_ref(name, args, refs):
    """Whether the call name(args) has its first argument by reference; no other may be."""
    if refs and refs != (0,):
        raise _bad_types(name, args)
    return bool(refs)


# ------------------------------------------------------------------ the order of a sequence's elements

class _Clash(Exception):
    """Two keys that Python must not compare."""


def _real_key(x):
    """A real as (sign, place of its leading bit, its bits from there on): these compare as the numbers do, and no
    power of 2 is multiplied out."""
    if not x.m:
        return (0, 0, 0)
    a = abs(x.m)
    n, s = a.bit_length(), 1 if x.m > 0 else -1
    return (s, s * (n + x.e), s * (a << max(0, _m._bits(x.prec) - n)))


def _top_down(coeffs):
    """The key of a polynomial, or of a number field's element as a polynomial in the generator, from its coefficients,
    constant first: by degree (0 before the constants), then by the coefficients from the leading one down."""
    n = len(coeffs)
    while n and not coeffs[n - 1]:
        n -= 1
    return (n,) + tuple(coeffs[n - 1::-1]) if n else (0,)


def _by_coefficients(F):
    """Whether Magma orders the field F, of more than 2^20 elements, as polynomials in its generator over GF(p): for
    p = 2, and for p >= 5 when F has no subfield but GF(p) of at most 2^20 elements.  In the others it has an order of
    which no rule is known."""
    if F.p == 3:
        return False
    r = next(d for d in range(2, F.n + 1) if F.n % d == 0)
    return F.p == 2 or F.p ** r > _m._FF_POWERS_MAX


_LOGS = weakref.WeakKeyDictionary()  # (a field: how many logarithms were asked for, and the table of all of them)


def _logarithms(F):
    """The exponents of all the powers of F's generator w: at place sum c_i p^i the k with w^k = sum c_i w^i.  Each
    power is w times the one before: its coefficients move up by one, and the top one, times w^n, comes back in."""
    p, n, q = F.p, F.n, F.q
    _m._heap_admit(8 * q, "The logarithms of a field of %d elements" % q)
    back = [-int(c) % p for c in F.K.modulus().list()[:n]]  # (w^n in the lower powers)
    table = array.array("i", bytes(4 * q))
    if p == 2:
        low, x = sum(c << i for i, c in enumerate(back)), 1
        for k in range(q - 1):
            table[x] = k
            x <<= 1
            if x >= q:
                x ^= q ^ low
        return table
    if n == 2:
        (b0, b1), x, y = back, 1, 0
        for k in range(q - 1):
            table[x + p * y] = k
            x, y = y * b0 % p, (x + y * b1) % p
        return table
    v, places = [1] + [0] * (n - 1), [p ** i for i in range(n)]
    terms = [(i, b) for i, b in enumerate(back) if b]
    for k in range(q - 1):
        table[sum(map(operator.mul, v, places))] = k
        top = v.pop()
        v.insert(0, 0)
        if top:
            for i, b in terms:
                v[i] = (v[i] + top * b) % p
    return table


def _field_key(F, x):
    """The key of an element x of the finite field F: a prime field's as an integer; else 0 first and then the powers of
    the generator by exponent, up to 2^20 elements; by coefficients in some larger fields.  None where not known."""
    if F.n == 1:
        return int(x)
    if F.explicit or F.free or not _m._ffsub.conway_ok(F.K):
        return None  # (its generator needn't be Magma's)
    if F.q <= _m._FF_POWERS_MAX:
        if not x:
            return -1
        asked, table = _LOGS.get(F, (0, None))
        if table is None and asked >= 64:
            table = _logarithms(F)  # (one logarithm by itself takes up to 20 ms, the whole table a second or two)
        _LOGS[F] = asked + 1, table
        if table is None:
            return _m._ff_key(x)
        code = 0
        for c in reversed(x.polynomial().list()):
            code = code * F.p + int(c)
        return table[code]
    return _top_down([int(c) for c in x.polynomial().list()]) if _by_coefficients(F) else None


def _element_key(x):
    """(shape, key) of a polynomial in one variable over the integers, the rationals or a finite field, of a vector over
    the first two, or of a number field's element; None for another."""
    if isinstance(x, _sp.Polynomial):
        if _m._desc(x) not in (("ZX",), ("QX",)):
            return None
        return ("p", id(x.parent())), _top_down(x.list())
    if isinstance(x, _m._MFFPoly):
        F, keys = x.R.F, []
        for c in x.p.list():
            k = _field_key(F, c)
            if k is None:
                return None
            keys.append(k)
        # (the leading coefficient isn't 0, whose key needn't be a false value)
        return ("p", id(x.R)), (len(keys),) + tuple(reversed(keys))
    if type(x) is _MVector:
        return ("v", len(x)), tuple(x)
    if isinstance(x, _m._MNFElt):
        return ("k", id(x.parent())), _top_down(x.parent()._to_user(x._c))
    return None


def _multiset_key(x):
    """(shape, key) of a multiset of numbers, strings or the like: its elements in their order, each with its number of
    times, compared one after the other."""
    shape, keys = None, []
    for y in x.items:
        p = _key(y)
        if p is None or p[0] not in (str, bool) and p[0][0] not in ("n", "q", "t"):
            return None
        shape = _meet(shape, p[0])
        keys.append((p[1], x.keys[x._item_key(y)][1]))
    return ("m", shape), tuple(sorted(keys))


@functools.total_ordering
class _RangeKey:
    """The key of a range: compared, with that of another or with a sequence's, as the numbers of the range in turn, and
    none of them is written out."""

    def __init__(self, r):
        self.size, self.of = r.size(), r

    def __eq__(self, other):
        return self._sign(other) == 0

    def __lt__(self, other):
        return self._sign(other) < 0

    def _sign(self, other):
        if isinstance(other, _RangeKey):
            return _compare_ranges(self.of, other.of)
        for i, y in enumerate(other):
            if i == self.size:
                return -1
            x = self.of.a + i * self.of.c
            if x != y:
                return 1 if x > y else -1
        return self.size > len(other)


def _key(x):
    """(shape, key) of an element: the keys of two elements of one shape compare in Python as Magma's Sort compares the
    elements.  None for one whose place in Magma's order isn't known here, or that has none."""
    t = type(x)
    if t is int or t is not bool and isinstance(x, _Fraction):
        return "n", x
    if t is str or t is bool:
        return t, x
    if t is MReal:
        return ("r", x.prec), _real_key(x)
    if t is MTuple:
        parts = [_key(y) for y in x]
        return None if None in parts else (("t",) + tuple(s for s, _ in parts), tuple(k for _, k in parts))
    if t is MRange:
        return ("q", "n" if x.size() else None), _RangeKey(x)
    if t is MSeq:
        shape, keys = None, []
        for y in x:
            p = _key(y)
            if p is None:
                return None
            shape = _meet(shape, p[0])
            keys.append(p[1])
        return ("q", shape), tuple(keys)
    if _is_ff(x):
        F = _m._ffwrap(x.parent())
        k = _field_key(F, x)
        return None if k is None else (("f", id(F)), k)
    if isinstance(x, MSet):
        return _multiset_key(x) if x.kind == "multi" else None
    return _element_key(x)


def _meet(a, b):
    """The common shape of two (None: not known, an empty sequence's elements); _Clash if there is none."""
    if a is None or a == b:
        return b
    if b is None:
        return a
    if type(a) is tuple and type(b) is tuple and a[0] == b[0] and a[0] in ("q", "t", "m") and len(a) == len(b):
        return (a[0],) + tuple(_meet(x, y) for x, y in zip(a[1:], b[1:]))
    raise _Clash


def _keys(items):
    """Keys that sort items, or None where Python's comparisons don't do."""
    types = set(map(type, items))
    if types == {int} or types == {str} or all(t is int or t is not bool and issubclass(t, _Fraction) for t in types):
        return items
    shape, keys = None, []
    try:
        for x in items:
            p = _key(x)
            if p is None:
                return None
            shape = _meet(shape, p[0])
            keys.append(p[1])
    except _Clash:
        return None
    return keys


def _unordered(x):
    """Why Magma doesn't sort a sequence that holds x: "elt", its elements have no order; "universe", they are tuples
    or sequences of such; "unknown", they have one that isn't known here.  "" for elements it sorts, None where x (an
    empty sequence) doesn't tell."""
    if isinstance(x, MTuple):
        found = [_unordered(y) for y in x]
        return "unknown" if "unknown" in found else "universe" if "elt" in found or "universe" in found else ""
    if isinstance(x, MSeq):
        found = next((u for u in map(_unordered, x) if u is not None), None)
        return "universe" if found == "elt" else found
    if isinstance(x, MSet):
        return "" if x.kind == "multi" else "elt"
    if isinstance(x, (MRec, MList, MMap, _MPerm, _MFinField)) or x is _QQ or _m._user_fn(x) or _dispatch_type(x) == "FldComElt":
        return "elt"
    if x is not _ZZ and (_m._is_struct(x) or _m._is_perm_group(x)):
        return "unknown"
    return ""


def _compare_ranges(a, b):
    """The ranges a and b compared as the sequences they are, by their first two elements and their lengths."""
    n, m = a.size(), b.size()
    x, y = (min(n, 1), a.a if n else 0, min(n, 2), a.c if n > 1 else 0, n), (min(m, 1), b.a if m else 0, min(m, 2), b.c if m > 1 else 0, m)
    return (x > y) - (x < y)


def _compare(a, b):
    """-1, 0 or 1: Magma's order of two elements of one sequence."""
    if isinstance(a, MRange) and isinstance(b, MRange):
        return _compare_ranges(a, b)
    if isinstance(a, (MSeq, MRange)) and isinstance(b, (MSeq, MRange)) or isinstance(a, MTuple) and isinstance(b, MTuple) and len(a) == len(b):
        for x, y in zip(a, b):
            c = _compare(x, y)
            if c:
                return c
        n, m = (x.size() if isinstance(x, MRange) else len(x) for x in (a, b))
        return (n > m) - (n < m)
    if _is_ff(a) and _is_ff(b):
        if a == b:
            return 0
        if _m._ffwrap(a.parent()).n == 1 and _m._ffwrap(b.parent()).n == 1:
            return 1 if int(a) > int(b) else -1
    if _m._MMPoly is not None and isinstance(a, _m._MMPoly) and isinstance(b, _m._MMPoly):
        return (a > b) - (a < b)
    return _order(a, b, "lt", None)


def _sorted_positions(name, items, by_ref=True):
    """The positions (from 0) of items in Magma's order, equal ones as they stand; Magma's error, or a refusal, for
    elements without an order known here."""
    _m._no_made(name, items, one=True)
    why = next((u for u in map(_unordered, items) if u is not None), "")
    if why == "elt":
        raise _arg_error(name, "No comparison algorithm for sequence " + ("elements" if by_ref else "elts"))
    if why == "universe":
        raise _arg_error(name, "No comparison algorithm for this sequence universe")
    if why and len(items) > 1:
        raise _arg_error(name, "Sort of these elements is not supported yet")
    n = len(items)
    keys = _keys(items)
    if keys is not None:
        return sorted(range(n), key=keys.__getitem__)
    if n > 1 and isinstance(items[0], _m._MFFPoly):
        raise _arg_error(name, "Sort of a polynomial over a finite field (or its ring) is not supported yet")
    _m._require_order(items, name)
    try:
        return sorted(range(n), key=functools.cmp_to_key(lambda i, j: _compare(items[i], items[j])))
    except MagmaError as e:
        if e.where == "'lt'" and str(e).startswith(("Bad argument types", "No comparison algorithm")):
            raise _arg_error(name, "Sort of these elements is not supported yet")
        if e.where == "'lt'":
            raise MagmaError(str(e), "'%s'" % name, True)
        raise


# ------------------------------------------------------------------ sorting by a function of the program's

def _merge(items, f, pos):
    """The positions of items sorted by the comparison f, equal ones as they stand: of two elements the later one goes
    first only if f(later, earlier) is negative.  During f's calls no reference call and no call of Sort is this one, so
    that what f itself sorts or changes is its own; both are put back however f ends."""
    rc, calls = _m._REFCALL[0], _m._CALLPOS
    n = len(items)
    run = f.__dict__.get("_mfunc_raw", f) if type(f) is _m._FUNCTION else f
    a = b = None
    _m._REFCALL[0] = None
    depth = len(calls)
    calls.append((None, _m._IN_BODY))
    try:
        order, width = list(range(n)), 1
        while width < n:
            out = []
            for lo in range(0, n, 2 * width):
                i, mid = lo, min(lo + width, n)
                j, hi = mid, min(lo + 2 * width, n)
                while i < mid and j < hi:
                    a, b = items[order[j]], items[order[i]]
                    v = _first(run(a, b))
                    if type(v) is not int:
                        if isinstance(v, bool) or not isinstance(v, (int, _Fraction, MReal)):
                            raise _not_a_number(v, pos)
                        v = v.m if isinstance(v, MReal) else v
                    if v < 0:
                        out.append(order[j])
                        j += 1
                    else:
                        out.append(order[i])
                        i += 1
                out += order[i:mid]
                out += order[j:hi]
            order, width = out, 2 * width
        return order
    except Exception as e:
        if not (isinstance(e, MagmaError) and getattr(e, "_sort_value", False)):
            _m._call_frame(f, e, (a, b), {})
            if isinstance(e, MagmaError) and e.pos is None and getattr(e, "_mframes", None):
                e.pos = e._mbody[0]  # (in the function's body: never taken for this call's own error)
        raise
    finally:
        del calls[depth:]
        _m._REFCALL[0] = rc


def _not_a_number(v, pos):
    what = "nothing" if v is None or v is _m._NOVAL else "a value of type %s" % _m._ext_type(v)
    e = MagmaError("The comparison function must return an integer, a rational or a real number, not " + what, "'Sort'", True, pos)
    e._sort_value = True  # (not an error of the function's own: no frame of it)
    return e


def _comparison(name, f):
    """f, checked to be a function of two arguments, in Sagebrush's words."""
    g = _m._program_of(f)
    if g._mproc or len(g._mparams) != 2 or any(p.startswith("~") for p in g._mparams):
        raise _arg_error(name, "The comparison function must be a function of two arguments")
    return f


# ------------------------------------------------------------------ Sort and ParallelSort

def _reversed_range(r):
    return MRange(r.b, r.a, -r.c)


def _elements(name, s):
    """The elements of a sequence or an indexed set, in a list: their memory, and the sort's own, asked for first."""
    n = s.size() if isinstance(s, MRange) else len(s)
    if n > _m._COLLECT_MAX:
        raise _m._collect_refusal()
    if n >= 4096:
        _m._heap_admit(160 * n, "%s of %d elements" % (name, n))
    if isinstance(s, MSet):
        return s.items
    if isinstance(s, MSeq):
        _m._complete(s, name)
        return s
    return list(s)


def _like(s, items):
    """items, elements of s in another order or fewer, as a sequence or an indexed set that knows of its universe
    what s does."""
    if items and _is_copied(items[0]):
        items = [_own(x) for x in items]
    if isinstance(s, MSet):
        t = MSet((), "indexed", s.universe)
        t.items, t.keys = list(items), dict(s.keys)
        first = s.items
    else:
        t = MSeq(items, getattr(s, "universe", None), getattr(s, "sample", None))
        first = s
    if isinstance(s, MRange):
        t._inf = _ZZ
    else:
        _keep_inf(t, s, first[0] if len(first) else _UNDEF)
    return t


def _permutation(order):
    """The permutation p with sorted[i] = S[i^p], an element of Sym(#S) (of Sym(1) for an empty S, as Magma's)."""
    return _MPerm(_MSymGroup(max(len(order), 1)), [i + 1 for i in order] or [1])


def sort(args, refs):
    name, n = "Sort", len(args)
    s, rest = (args[0], args[1:]) if args else (None, ())
    if refs and refs != (0,) and refs != (0, n - 1):
        raise _bad_types(name, args)
    p_wanted = len(refs) == 2
    fs = rest[:-1] if p_wanted else rest
    if len(fs) > 1 or fs and not _m._user_fn(_m._program_of(fs[0])) or not args or (
            s is not _UNASSIGNED and not isinstance(s, (MSeq, MRange)) and not (isinstance(s, MSet) and s.kind == "indexed")):
        raise _bad_types(name, args)
    if s is _UNASSIGNED:
        raise _uninitialized(name, args)
    f = fs[0] if fs else None
    if f is None and isinstance(s, MRange) and not p_wanted:
        # (a range is never walked)
        t = s if s.c > 0 or s.size() < 2 else _reversed_range(s)
        return t
    pos = _m._located(name)
    # (Magma's errors name ParallelSort where the permutation is asked for by reference)
    items = _elements("ParallelSort" if p_wanted and f is None else name, s)
    if f is not None:
        order = _merge(items, _comparison(name, f), pos) if len(items) > 1 else list(range(len(items)))
    elif isinstance(s, MRange):
        order = list(range(len(items)))
        if s.c < 0:
            order.reverse()
    else:
        if not p_wanted and isinstance(s, MSeq) and s and set(map(type, s)) == {int}:
            return _kept_type(s, _like(s, sorted(s)))
        order = _sorted_positions("ParallelSort" if p_wanted else name, items, bool(refs))
    if isinstance(s, MRange) and (f is None or order == list(range(len(order)))):
        # (a range put in order stays one; one a function leaves as it is, too)
        t = s if f is not None or s.c > 0 else _reversed_range(s)
    else:
        t = _like(s, [items[i] for i in order])
        if f is None:
            t = _kept_type(s, t)
    if p_wanted:
        return RefK([t, _permutation(order)])
    if f is not None and not refs and not isinstance(s, MSet):
        return _multi([t, _permutation(order)])
    return t


def _kept_type(s, t):
    """t, s changed: an integer's factorization if s is one and t still is."""
    if type(s) is not _MIntFact or type(t) is not MSeq:
        return t
    u = _MIntFact(t, t.universe, t.sample)
    _keep_inf(u, t, t[0] if len(t) else _UNDEF)
    return _fact_settle(u)


def parallel_sort(args, refs):
    name = "ParallelSort"
    if refs != (0, 1) or len(args) != 2 or not all(a is _UNASSIGNED or isinstance(a, (MSeq, MRange)) for a in args):
        raise _bad_types(name, args)
    if any(a is _UNASSIGNED for a in args):
        raise _uninitialized(name, args)
    s, t = args
    n, m = (x.size() if isinstance(x, MRange) else len(x) for x in args)
    if n != m:
        raise _arg_error(name, "Lengths of sequence arguments should be the same")
    if isinstance(s, MRange) and (s.c > 0 or isinstance(t, MRange)):
        # (by the ends of the ranges: neither is walked)
        if isinstance(t, MSeq):
            _m._complete(t, name)
        return RefK([s, t] if s.c > 0 else [_reversed_range(s), _reversed_range(t)])
    second = _elements(name, t)
    if isinstance(s, MRange):
        return RefK([_reversed_range(s), _like(t, second[::-1])])
    first = _elements(name, s)
    order = _sorted_positions(name, first)
    return RefK([_like(s, [first[i] for i in order]), _like(t, [second[i] for i in order])])


# ------------------------------------------------------------------ Prune

def prune(args, refs):
    name = "Prune"
    _first_by_ref(name, args, refs)
    s = args[0] if len(args) == 1 else None
    if s is _UNASSIGNED:
        raise _uninitialized(name, args)
    if isinstance(s, MRange):
        if not s.size():
            raise _arg_error(name, "Sequence argument 1 must be non-empty")
        return MRange(s.a, s.b - s.c, s.c)
    if isinstance(s, MSeq):
        if not s:
            raise _arg_error(name, "Sequence argument 1 must be non-empty")
        t = _m._target(_m.Prune, s)
        _remember(t)
        t.pop()
        return _m._taken_out(_trim(t))
    if isinstance(s, MList):
        if not s:
            raise _arg_error(name, "Argument 1 is not non-empty")
        t = _m._target(_m.Prune, s)
        t.pop()
        return _m._done(t)
    if type(s) is MTuple:
        if not s:
            raise _arg_error(name, "Length of argument 1 must be greater than 0")
        return MTuple([_own(x) for x in s[:-1]])
    if type(s) is str:
        return s[:-1]
    raise _bad_types(name, args)


# ------------------------------------------------------------------ rows and columns

def _entry(R, c):
    """The scalar c as an element of R (the integers, the rationals or a finite field), by value as Magma takes it
    here, or None."""
    if type(c) is int:
        return R.K(c) if isinstance(R, _MFinField) else c
    if isinstance(c, _m._MFFPoly) or isinstance(c, _sp.Polynomial):
        # (a constant polynomial: its coefficient)
        cs = list(c.p.list()) if isinstance(c, _m._MFFPoly) else c.list()
        return None if len(cs) > 1 else _entry(R, _m._m_num(cs[0]) if cs and not _is_ff(cs[0]) else cs[0] if cs else 0)
    c = _m._rational(c)
    if isinstance(c, _MResElt):
        # (a class modulo m: the integer it lifts to, or its image in a field of characteristic dividing m)
        if isinstance(R, _MFinField):
            return R.K(c.v) if c.R.m % R.p == 0 else None
        return c.v if R is _ZZ else None
    if not (_is_ff(c) or isinstance(c, (int, _Fraction, MReal))) or isinstance(c, bool):
        return None
    if isinstance(c, MReal) and R is not _ZZ:
        return None  # (2.0 goes into the integers, not into the rationals)
    y = _m._ff_into(R, c) if isinstance(R, _MFinField) else _m._coerce_struct(c, R)
    return None if y is _m._NOCOERCE else y


# name: (what it works on, 0 rows or 1 columns; how many positions follow; whether a scalar comes before them)
_LINES = {
    "SwapRows": (0, 2, False), "SwapColumns": (1, 2, False), "AddRow": (0, 2, True), "AddColumn": (1, 2, True),
    "MultiplyRow": (0, 1, True), "MultiplyColumn": (1, 1, True), "RemoveRow": (0, 1, False), "RemoveColumn": (1, 1, False),
}
_LIN = (_smat.Matrix, _MFFMat, _MVector, _MFFVec)
_NO_SCALAR = (MSeq, MRange, MSet, MTuple, MList, MRec, MMap, str, bool, _MPerm, _MVector, _MFFVec)


def lines(name, args, refs):
    """The row and column operations: args as the program gives them."""
    columns, count, scalar = _LINES[name]
    by_ref = _first_by_ref(name, args, refs)
    A = args[0] if args else None
    c, at = (args[1] if len(args) > 1 else None, args[2:]) if scalar else (None, args[1:])
    if len(args) != 1 + scalar + count or not (A is _UNASSIGNED or isinstance(A, _LIN)) or not all(_int(i) for i in at) or (
            scalar and (isinstance(c, _NO_SCALAR) or c is _UNASSIGNED or _m._is_ring(c) or _m._is_struct(c) or _m._is_perm_group(c) or
                        isinstance(c, _smat.Matrix) and c.nrows() != c.ncols())):
        raise _bad_types(name, args)
    if A is _UNASSIGNED:
        raise _uninitialized(name, args)
    import _magma_matrix
    base, rows, n = _magma_matrix.rows_of(name, A)
    m = len(rows)
    size = n if columns else m
    if scalar:
        k = _entry(base if isinstance(base, _MFinField) else _ZZ if base is _sa.ZZ else _QQ, c)
        if k is None:
            raise _arg_error(name, "Arguments are not compatible\n" + str(_bad_types(name, args)).split("\n", 1)[1])
    for j, i in enumerate(at, 1):
        if not 1 <= i <= size:
            if name.startswith("Remove"):
                raise _arg_error(name, "Argument 2 (%d) should be in the range [1 .. %d]" % (i, size))
            raise _arg_error(name, "Value for %s number%s (%d) should be in the range [1..%d]" % (
                "column" if columns else "row", " %d" % j if count > 1 else "", i, size))
    i, j = at[0] - 1, at[-1] - 1
    rows = [list(r) for r in rows]
    if name == "SwapRows":
        rows[i], rows[j] = rows[j], rows[i]
    elif name == "AddRow":
        rows[j] = [y + k * x for x, y in zip(rows[i], rows[j])]
    elif name == "MultiplyRow":
        rows[i] = [k * x for x in rows[i]]
    elif name == "RemoveRow":
        del rows[i]
    else:
        for r in rows:
            if name == "SwapColumns":
                r[i], r[j] = r[j], r[i]
            elif name == "AddColumn":
                r[j] += k * r[i]
            elif name == "MultiplyColumn":
                r[i] *= k
            else:
                del r[i]
        n -= name == "RemoveColumn"
    # (changed by reference a matrix that is in no matrix algebra stays in its module, also when it becomes square;
    # the function's square results are the algebra's)
    algebra = isinstance(A, _smat.Matrix) and A.nrows() == A.ncols() and not isinstance(A, _MModMat) or isinstance(A, _MFFMat) and A.is_algebra()
    return _magma_matrix.made(base, rows, n, by_ref and not algebra)
