"""Built-ins that MATLAB mode computes on a sparse matrix's stored elements, so that one with too many elements to be made
full has an answer too: largest elements, mod(S, 3), sort(S), isequal(S, T), ...  For lib/_matlab_sparse.py, which
imports this file when one of them is first called with a sparse argument.

native(name, f, nargout, args) gives the result, or None where the arguments ask for something that isn't done here; the
caller then computes with f, the built-in for full matrices, as before.  Elementwise functions are computed by f itself,
on the stored elements and one zero: only if that zero's result is zero is the answer sparse.
"""

import math as _math

import numpy as np

import _matlab as _m
from _matlab import Sparse
import _matlab_sparse as _s

_I = np.int64
_CLASSES = ("double", "single", "logical")
# (the last digits of dot and of a sum of singles aren't always the full one's: only for matrices of more elements than
# this)
BIG = 1 << 22


def _nearly_full(S):
    """whether the full matrix is the faster way: few zeros, and small enough (but not so small that it doesn't matter)"""
    return 1 << 12 < S.m * S.n <= BIG and S.pr.size * 4 > S.m * S.n


def _column(vals):
    """a k-by-1 full matrix of these values"""
    return _m._box(np.array(vals).reshape((1, -1)))


def _packed(f, args):
    """f(args) for an elementwise f and sparse operands of one size, beside scalars and text; or None"""
    mats = [a for a in args if type(a) is Sparse and a.m * a.n != 1]
    if not mats or any((a.m, a.n) != (mats[0].m, mats[0].n) for a in mats):
        return None
    if any(type(a) is not Sparse and not _m._istext(a) and _m._numel(a) != 1 for a in args):
        return None
    m, n = mats[0].m, mats[0].n
    all_keys = [_s._keys(a) for a in mats]
    keys = all_keys[0] if len(mats) == 1 else np.unique(np.concatenate(all_keys))
    some = iter(all_keys)
    give = []
    for a in args:
        if type(a) is not Sparse:
            give.append(a)
        elif a.m * a.n == 1:
            give.append(_s.full(a))
        else:
            v = np.zeros(keys.size + 2, dtype=a.pr.dtype)
            v[np.searchsorted(keys, next(some))] = a.pr
            give.append(_column(v))
    r = f(1, *give)
    if type(r) is Sparse or not _m._isnumlike(r) or _m.class_(r) not in _CLASSES:
        return None
    vals = _m._arr(r).reshape(-1)
    # (two zeros: one alone could be taken for a number to reduce, or be what a reduction gives)
    if vals.size != keys.size + 2 or vals[-1] != 0:
        return None
    return _s._in_order(m, n, keys, vals[:-2])


def _dim(S, args):
    """the dimension that args, what follows S, ask for: 1, 2 or "all"; None for anything else, a wrong one too"""
    if len(args) > 1:
        return None
    if not args:
        return 2 if S.m == 1 else 1
    if _m._istext(args[0]):
        return "all" if _m._text(args[0]).lower() == "all" else None
    d = _whole(args[0])
    return d if d in (1, 2) else None


def _grouped(S, d):
    """the stored elements by group, a column for d = 1, a row for 2, all for "all": (each one's group, position in it
    and value, group by group and in order in each; the groups' own numbers; their length).  Only groups with a stored
    element are counted, so that the other rows of a very long matrix take no room"""
    if d == "all":
        g, p, v, length = np.zeros(S.pr.size, dtype=_I), _s._keys(S), S.pr, S.m * S.n
    elif d == 1:
        g, p, v, length = _s._cols(S), S.ir, S.pr, S.m
    else:
        at = np.argsort(S.ir, kind="stable")
        g, p, v, length = S.ir[at], _s._cols(S)[at], S.pr[at], S.n
    new = _starts(g)
    return np.cumsum(new) - 1, p, v, g[new], length


def _starts(g):
    """where another group than the one before begins"""
    new = np.ones(g.size, dtype=bool)
    new[1:] = g[1:] != g[:-1]
    return new


def _each(f, g, v, count, p=None, length=0):
    """f(A) for the groups' values, those of groups with equally many as the rows of one A.  With the positions p in
    groups of this length, zeros stand for the elements that aren't stored: two for any longer run, as a third one
    changes no product"""
    if p is None:
        at = np.arange(g.size, dtype=_I) - (np.cumsum(count) - count)[g]
        size = count
    else:
        new = _starts(g)
        gap = np.array(p, dtype=_I)
        gap[1:] = np.where(new[1:], p[1:], p[1:] - p[:-1] - 1)
        at = np.cumsum(1 + np.minimum(gap, 2))
        end = np.cumsum(count) - 1
        at = at - np.concatenate([np.zeros(1, dtype=_I), at[end[:-1]]])[g] - 1
        size = at[end] + 1 + np.minimum(length - 1 - p[end], 2)
    out = np.zeros(count.size)
    order = np.argsort(size[g], kind="stable")
    sizes = size[g][order]
    for k in np.unique(size).tolist():
        rows = np.flatnonzero(size == k)
        on = order[np.searchsorted(sizes, k):np.searchsorted(sizes, k, side="right")]
        A = np.zeros((rows.size, k), dtype=np.float64 if v.dtype.kind == "b" else v.dtype)
        A[np.searchsorted(rows, g[on]), at[on]] = v[on]
        with np.errstate(invalid="ignore", over="ignore"):
            r = np.asarray(f(A))
        out = out.astype(np.complex128) if r.dtype.kind == "c" else out
        out[rows] = r
    return out


def _result(S, d, ids, vals, cls):
    """the reduction with these values for the groups ids, and zero for the others"""
    m, n = (1, S.n) if d == 1 else (S.m, 1) if d == 2 else (1, 1)
    with np.errstate(over="ignore"):
        return _s._cast(_s._in_order(m, n, ids, vals), cls)


def _size_angle(v):
    """what complex values are ordered by: their magnitude, then their angle in (-pi, pi]"""
    turn = np.angle(v)
    return np.abs(v), np.where(turn == -np.pi, np.pi, turn)


def _first_zero(g, p, count):
    """the position of each group's first element that isn't stored (its length if all are)"""
    rank = np.arange(g.size, dtype=_I) - (np.cumsum(count) - count)[g]
    out = np.array(count, dtype=_I)
    off = np.flatnonzero(p != rank)  # (from the first gap on every position is past its rank)
    first = _starts(g[off])
    out[g[off[first]]] = rank[off[first]]
    return out


def _extreme(f, nargout, S, d, least):
    """[M, I] = max(S, [], d), or min: NaN left out, the first of equal elements"""
    cls = _m.class_(f(1, _column(np.zeros(1, dtype=S.pr.dtype))))
    g, p, v, ids, length = _grouped(S, d)
    groups = ids.size
    count = np.bincount(g, minlength=groups).astype(_I)
    ok = _s._not_nan(v)
    ga, pa, va = (g, p, v) if np.all(ok) else (g[ok], p[ok], v[ok])
    if va.dtype.kind == "c":
        size, turn = _size_angle(va.astype(np.complex128))
        order = np.lexsort((-pa if not least else pa, turn, size, ga))
    else:
        size = va.astype(np.float64)
        order = np.lexsort((-pa if not least else pa, size, ga))
    pick = np.zeros(0, dtype=_I)
    if order.size:
        gs = ga[order]
        edge = np.ones(order.size, dtype=bool)
        if least:
            edge[1:] = gs[1:] != gs[:-1]
        else:
            edge[:-1] = gs[1:] != gs[:-1]
        pick = order[edge]
    vals = np.full(groups, np.nan, dtype=np.float64 if va.dtype.kind == "b" else S.pr.dtype)
    best = np.full(groups, np.nan)
    at = np.zeros(groups, dtype=_I)
    vals[ga[pick]], best[ga[pick]], at[ga[pick]] = va[pick], size[pick], pa[pick]
    # (an element that isn't stored is a zero)
    zero = (count < length) & (np.isnan(best) | (best > 0 if least else best < 0))
    vals[zero] = 0
    none = np.flatnonzero((count == length) & np.isnan(best))
    if none.size:
        # (all of them NaN: the first one, with the imaginary part it has)
        vals[none] = v[(np.cumsum(count) - count)[none]]
    vals = vals.astype(bool) if cls == "logical" else vals
    r = _s._in_order(*((1, S.n) if d == 1 else (S.m, 1) if d == 2 else (1, 1)), ids, vals)
    r = r if cls == "logical" else _s._cast(r, cls)
    if nargout < 2:
        return r
    where = np.ones(r.m * r.n)
    where[ids] = np.where(zero, _first_zero(g, p, count), at) + 1
    return [r, _m._box(where.reshape((r.n, r.m)))]


def _max(least):
    def on(f, nargout, args):
        k = 1
        while k < len(args) and not _m._istext(args[k]):
            k += 1
        nums, words = args[1:k], [_m._text(a).lower() if _m._istext(a) else "" for a in args[k:]]
        if nums and _m._numel(nums[0]) != 0:
            return _packed(f, args) if nargout < 2 and len(nums) == 1 and words in ([], ["includenan"], ["omitnan"]) else None
        # (max(S, []) compares S with an empty matrix; beside an option or a dimension [] only holds the place)
        S = args[0]
        if type(S) is not Sparse or S.m * S.n == 0 or nargout > 2 or len(nums) > 2 or \
                nums and (len(args) == 2 or type(nums[0]) is Sparse or _m._dims(nums[0]) != (0, 0)):
            return None
        if len(nums) == 1 and words[:1] == ["all"]:
            nums, words = args[1:3], words[1:]
        d = _dim(S, nums[1:])
        return None if d is None or words not in ([], ["omitnan"]) else _extreme(f, nargout, S, d, least)
    return on


def _elementwise(f, nargout, args):
    return _packed(f, args) if nargout < 2 else None


def _prod(f, nargout, args):
    S = args[0]
    d = None if type(S) is not Sparse or S.m * S.n == 0 else _dim(S, args[1:])
    if d is None:
        return None
    g, p, v, ids, length = _grouped(S, d)
    count = np.bincount(g, minlength=ids.size).astype(_I)
    single = _s.class_(S) == "single"
    # an element that isn't stored makes the product 0, unless an infinite factor, or a product so large before it,
    # makes it NaN: those are multiplied out, as whole groups are
    size = np.abs(v.astype(np.complex128 if v.dtype.kind == "c" else np.float64))
    odd = ~np.isfinite(size)
    up = np.bincount(g, weights=np.log2(np.where(odd, 1.0, np.maximum(size, 1.0))) + (v.dtype.kind == "c"), minlength=ids.size)
    out = (count == length) | (np.bincount(g[odd], minlength=ids.size) > 0) | (up > (120 if single else 1000))
    on = out[g]
    vals = np.zeros(0)
    if np.any(out):
        vals = _each(lambda A: _m._prod_axis(A, 1), (np.cumsum(out) - 1)[g[on]], v[on], count[out], p[on], length)
    return _result(S, d, ids[out], vals, "single" if single else "double")


def _total(S, d):
    """the sums of the stored elements: single ones added in single, as the full matrix's are"""
    g, p, v, ids, length = _grouped(S, d)
    if _s.class_(S) == "single":
        return _result(S, d, ids, _each(lambda A: np.sum(A, axis=1), g, v, np.bincount(g, minlength=ids.size).astype(_I)), "single")
    return _result(S, d, ids, _s._group_sum(g, v.astype(np.float64) if v.dtype.kind == "b" else v, ids.size), "double")


def _sum(f, nargout, args):
    """sum(S, ..., 'omitnan'): NaN left out (sum without an option is _matlab_sparse's own)"""
    S = args[0]
    if type(S) is not Sparse or len(args) < 2 or not _m._istext(args[-1]) or S.m * S.n == 0:
        return None
    word = _m._text(args[-1]).lower()
    d = _dim(S, args[1:-1])
    if word not in ("omitnan", "includenan") or d is None or _s.class_(S) == "single" and S.m * S.n <= BIG:
        return None
    k = _s._not_nan(S.pr)
    if word == "omitnan" and not np.all(k):
        S = _s.make(S.m, S.n, S.ir[k], _s._cols(S)[k], S.pr[k])
    return _total(S, d)


def _whole(x):
    """a real scalar's integer value; None for anything else"""
    if not _m._isnumlike(x) or type(x) is Sparse or _m._istext(x) or _m._numel(x) != 1 or _m._arr(x).dtype.kind == "c":
        return None
    v = float(_m._scalar(x))
    return int(v) if _math.isfinite(v) and v == _math.floor(v) else None


def _circshift(f, nargout, args):
    S = args[0]
    if type(S) is not Sparse or not 2 <= len(args) <= 3 or S.m * S.n == 0:
        return None
    by = [0, 0]
    k = _whole(args[1])
    if len(args) == 3:
        d = _whole(args[2])
        if k is None or d not in (1, 2):
            return None
        by[d - 1] = k
    elif k is not None:
        by[1 if S.m == 1 else 0] = k
    else:
        if type(args[1]) is Sparse or not _m._isnumlike(args[1]) or _m._numel(args[1]) != 2:
            return None
        by = [_whole(float(x)) for x in np.real(_m._arr(args[1])).reshape(-1)]
        if None in by or _m._arr(args[1]).dtype.kind == "c":
            return None
    return _s.make(S.m, S.n, (S.ir + by[0] % S.m) % S.m, (_s._cols(S) + by[1] % S.n) % S.n, S.pr)


def _rot90(f, nargout, args):
    S = args[0]
    k = 1 if len(args) == 1 else _whole(args[1]) if len(args) == 2 else None
    if type(S) is not Sparse or k is None:
        return None
    k %= 4
    if k % 2:
        return _s.flip(_s.transpose(S), k == 3)
    return S if k == 0 else _s.flip(_s.flip(S, True), False)


def _permute(f, nargout, args):
    S = args[0]
    if type(S) is not Sparse or len(args) != 2 or type(args[1]) is Sparse or not _m._isnumlike(args[1]):
        return None
    p = _m._dim_list(args[1], "permute")
    if p[2:] != list(range(3, len(p) + 1)):
        return None
    return S if p[:2] == [1, 2] else _s.transpose(S) if p[:2] == [2, 1] else None


def _squeeze(f, nargout, args):
    return args[0] if len(args) == 1 else None


def _dot(f, nargout, args):
    if not 2 <= len(args) <= 3 or any(type(a) is not Sparse for a in args[:2]):
        return None
    a, b = args[:2]
    if (a.m, a.n) != (b.m, b.n) or a.m * a.n <= BIG:
        return None
    d = _dim(a, args[2:])
    return None if d not in (1, 2) else _total(_s.binop("times", _conj(a), b), d)


def _conj(S):
    if S.pr.dtype.kind != "c":
        return S
    return _s._new(S.m, S.n, S.jc, S.ir, _m._cplx(S.pr.real, -S.pr.imag).astype(S.pr.dtype))


def _trace(f, nargout, args):
    S = args[0]
    if type(S) is not Sparse or len(args) != 1 or S.m != S.n or S.m == 0:
        return None
    return _s.full(_s.sum_(_s.diag_(S), 1))


def _sort(f, nargout, args):
    """sort(S), sort(S, dim), sort(..., 'descend'), without the order: the negative elements, the zeros, the rest"""
    S = args[0]
    if type(S) is not Sparse or nargout > 1 or S.m * S.n == 0:
        return None
    down = False
    if len(args) > 1 and _m._istext(args[-1]):
        word = _m._text(args[-1]).lower()
        if word not in ("ascend", "descend"):
            return None
        down, args = word == "descend", args[:-1]
    d = _dim(S, args[1:])
    if d not in (1, 2):
        return None
    g, p, v, ids, length = _grouped(S, d)
    if v.dtype.kind == "c":
        return _sort_complex(S, d, g, v, ids, length, down)
    x = v.astype(np.float64)
    order = np.lexsort((-x if down else x, g))
    # (NaN after the others going up, before them going down)
    nan = np.isnan(x)
    if down and np.any(nan):
        order = np.lexsort((np.where(nan, 0.0, -x), ~nan, g))
    return _placed(S, d, g, v[order], ids, length, ~nan[order] & (x[order] > 0 if not down else x[order] < 0) | (nan[order] & (not down)))


def _sort_complex(S, d, g, v, ids, length, down):
    nan = ~_s._not_nan(v)
    size, turn = (np.where(nan, 0.0, x) for x in _size_angle(v))
    order = np.lexsort((-turn, -size, ~nan, g)) if down else np.lexsort((turn, size, nan, g))
    return _placed(S, d, g, v[order], ids, length, np.full(v.size, not down))


def _placed(S, d, g, v, ids, length, late):
    """the sorted values of each group in their places, the late ones after its zeros"""
    count = np.bincount(g, minlength=ids.size).astype(_I)
    rank = np.arange(g.size, dtype=_I) - (np.cumsum(count) - count)[g]
    p = rank + np.where(late, (length - count)[g], 0)
    return _s.make(S.m, S.n, p, ids[g], v) if d == 1 else _s.make(S.m, S.n, ids[g], p, v)


def _unique(f, nargout, args):
    S = args[0]
    if type(S) is not Sparse or len(args) != 1 or nargout > 1 or S.m * S.n == 0:
        return None
    v = S.pr if S.pr.size == S.m * S.n else np.concatenate([S.pr, np.zeros(1, dtype=S.pr.dtype)])
    r = f(1, _m._box(np.array(v).reshape((-1, 1) if S.m == 1 else (1, -1))))
    return _s.from_full(r)


def same(a, b, nan_equal):
    """isequal of two sparse matrices of one size (isequaln: a NaN equal to a NaN in the same part)"""
    if a.pr.size != b.pr.size or not np.array_equal(a.jc, b.jc) or not np.array_equal(a.ir, b.ir):
        return False
    x, y = _s._fvals(a), _s._fvals(b)
    if not nan_equal:
        return bool(np.all(x == y))
    part = lambda u, w: (u == w) | (np.isnan(u) & np.isnan(w))
    return bool(np.all(part(np.real(x), np.real(y)) & part(np.imag(x), np.imag(y))))


_ON = {"max": _max(False), "min": _max(True), "prod": _prod, "sum": _sum, "circshift": _circshift, "rot90": _rot90,
       "permute": _permute, "squeeze": _squeeze, "dot": _dot, "trace": _trace, "sort": _sort, "unique": _unique}


def native(name, f, nargout, args):
    if name != "trace" and any(type(a) is Sparse and _nearly_full(a) for a in args):
        return None
    return _ON.get(name, _elementwise)(f, nargout, args)
