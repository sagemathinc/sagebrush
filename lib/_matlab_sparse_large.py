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
# where the last digits (dot) or a complex NaN's other part (prod) aren't the full one's: only for matrices of more
# elements than this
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
            v = np.zeros(keys.size + 1, dtype=a.pr.dtype)
            v[np.searchsorted(keys, next(some))] = a.pr
            give.append(_column(v))
    r = f(1, *give)
    if type(r) is Sparse or not _m._isnumlike(r) or _m.class_(r) not in _CLASSES:
        return None
    vals = _m._arr(r).reshape(-1)
    if vals.size != keys.size + 1 or vals[-1] != 0:
        return None
    return _s._in_order(m, n, keys, vals[:-1])


def _grouped(S, d):
    """the stored elements by group (a column for d = 1, a row for 2, all for "all"): (group, position in it, values,
    number of groups, their length), group by group and in order in each"""
    if d == "all":
        return np.zeros(S.pr.size, dtype=_I), _s._keys(S), S.pr, 1, S.m * S.n
    if d == 1:
        return _s._cols(S), S.ir, S.pr, S.n, S.m
    at = np.argsort(S.ir, kind="stable")
    return S.ir[at], _s._cols(S)[at], S.pr[at], S.m, S.n


def _first_zero(g, p, groups, count):
    """the position of each group's first element that isn't stored (its length if all are)"""
    start = np.cumsum(count) - count
    rank = np.arange(g.size, dtype=_I) - start[g]
    out = np.array(count, dtype=_I)
    off = np.flatnonzero(p != rank)  # (from the first gap on every position is past its rank)
    if off.size:
        first = np.ones(off.size, dtype=bool)
        first[1:] = g[off[1:]] != g[off[:-1]]
        out[g[off[first]]] = rank[off[first]]
    return out


def _shaped(d, groups):
    return (1, groups) if d == 1 else (groups, 1) if d == 2 else (1, 1)


def _extreme(f, nargout, S, d, least):
    """[M, I] = max(S, [], d), or min: NaN left out, the first of equal elements"""
    cls = _m.class_(f(1, _column(np.zeros(1, dtype=S.pr.dtype))))
    g, p, v, groups, length = _grouped(S, d)
    count = np.bincount(g, minlength=groups).astype(_I) if d != "all" else np.array([v.size], dtype=_I)
    ok = _s._not_nan(v)
    ga, pa, va = (g, p, v) if np.all(ok) else (g[ok], p[ok], v[ok])
    if va.dtype.kind == "c":
        order = np.lexsort((-pa if not least else pa, np.angle(va), np.abs(va), ga))
        size = np.abs(va)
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
    if nargout > 1:
        at = np.where(zero, _first_zero(g, p, groups, count), at)
    k = np.arange(groups, dtype=_I)
    m, n = _shaped(d, groups)
    r = _s._in_order(m, n, k, vals.astype(bool) if cls == "logical" else vals)
    r = _s._cast(r, cls) if cls != "logical" else r
    if nargout < 2:
        return r
    return [r, _m._box((at + 1).astype(np.float64).reshape((n, m)))]


def _max(least):
    def on(f, nargout, args):
        if len(args) == 1 or len(args) >= 2 and type(args[1]) is not Sparse and not _m._istext(args[1]) and _m._numel(args[1]) == 0:
            S = args[0]
            if type(S) is not Sparse or S.m * S.n == 0 or nargout > 2 or any(type(a) is Sparse for a in args[1:]):
                return None
            d = _s._dim_arg(S, args[2:])
            return None if d not in (1, 2, "all") else _extreme(f, nargout, S, d, least)
        return _packed(f, args) if nargout < 2 and len(args) == 2 else None
    return on


def _elementwise(f, nargout, args):
    return _packed(f, args) if nargout < 2 else None


def _prod(f, nargout, args):
    S = args[0]
    if type(S) is not Sparse or S.m * S.n == 0:
        return None
    d = _s._dim_arg(S, args[1:])
    if d not in (1, 2, "all"):
        return None
    g, p, v, groups, length = _grouped(S, d)
    count = np.bincount(g, minlength=groups) if d != "all" else np.array([v.size])
    # (an element that isn't stored makes the product 0, or NaN beside Inf or NaN)
    single = _s.class_(S) == "single"
    whole = count == length
    odd = np.zeros(v.size, dtype=bool) if v.dtype.kind == "b" else ~np.isfinite(v)
    if v.dtype.kind == "c" and np.any(odd) and S.m * S.n <= BIG:
        return None  # (which parts of the product are NaN: as the full one says)
    vals = np.where(np.bincount(g[odd], minlength=groups) > 0, np.nan, 0.0)
    if np.any(whole):
        w = v[whole[g]].reshape((-1, length))  # (stored: a column's elements side by side)
        got = _m._arr(f(1, _m._box(np.array(w)), 1.0)).reshape(-1)
        vals = vals.astype(np.complex128 if got.dtype.kind == "c" else np.float64)
        vals[whole] = got
    m, n = _shaped(d, groups)
    return _s._cast(_s._in_order(m, n, np.arange(groups, dtype=_I), vals), "single" if single else "double")


def _sum(f, nargout, args):
    """sum(S, ..., 'omitnan'): NaN left out (sum without an option is _matlab_sparse's own)"""
    S = args[0]
    if type(S) is not Sparse or len(args) < 2 or not _m._istext(args[-1]) or S.m * S.n == 0:
        return None
    word = _m._text(args[-1]).lower()
    d = _s._dim_arg(S, args[1:-1])
    if word not in ("omitnan", "includenan") or d not in (1, 2, "all"):
        return None
    if word == "omitnan" and not np.all(_s._not_nan(S.pr)):
        k = _s._not_nan(S.pr)
        S = _s.make(S.m, S.n, S.ir[k], _s._cols(S)[k], S.pr[k])
    return _s.sum_(S, d)


def _whole(x):
    """a real scalar's integer value; None for anything else"""
    if not _m._isnumlike(x) or type(x) is Sparse or type(x) is _m.Char or _m._numel(x) != 1 or _m._arr(x).dtype.kind == "c":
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
    p = [float(x) for x in np.real(_m._arr(args[1])).reshape(-1)]
    if p[2:] != [float(x) for x in range(3, len(p) + 1)]:
        return None
    return S if p[:2] == [1.0, 2.0] else _s.transpose(S) if p[:2] == [2.0, 1.0] else None


def _squeeze(f, nargout, args):
    return args[0] if len(args) == 1 else None


def _dot(f, nargout, args):
    if not 2 <= len(args) <= 3 or any(type(a) is not Sparse for a in args[:2]):
        return None
    a, b = args[:2]
    if (a.m, a.n) != (b.m, b.n) or a.m * a.n <= BIG:
        return None
    d = _s._dim_arg(a, args[2:])
    return None if d not in (1, 2) else _s.sum_(_s.binop("times", _conj(a), b), d)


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
    d = _s._dim_arg(S, args[1:])
    if d not in (1, 2):
        return None
    g, p, v, groups, length = _grouped(S, d)
    if v.dtype.kind == "c":
        return None if S.m * S.n <= BIG else _sort_complex(S, d, g, v, groups, length, down)
    x = v.astype(np.float64)
    order = np.lexsort((-x if down else x, g))
    # (NaN after the others going up, before them going down)
    nan = np.isnan(x)
    if down and np.any(nan):
        order = np.lexsort((np.where(nan, 0.0, -x), ~nan, g))
    return _placed(S, d, g, v[order], groups, length, ~nan[order] & (x[order] > 0 if not down else x[order] < 0) | (nan[order] & (not down)))


def _sort_complex(S, d, g, v, groups, length, down):
    nan = ~_s._not_nan(v)
    size, turn = np.where(nan, 0.0, np.abs(v)), np.where(nan, 0.0, np.angle(v))
    order = np.lexsort((-turn, -size, ~nan, g)) if down else np.lexsort((turn, size, nan, g))
    return _placed(S, d, g, v[order], groups, length, np.full(v.size, not down))


def _placed(S, d, g, v, groups, length, late):
    """the sorted values of each group in their places, the late ones after its zeros"""
    count = np.bincount(g, minlength=groups).astype(_I)
    rank = np.arange(g.size, dtype=_I) - (np.cumsum(count) - count)[g]
    p = rank + np.where(late, (length - count)[g], 0)
    return _s.make(S.m, S.n, p, g, v) if d == 1 else _s.make(S.m, S.n, g, p, v)


def _unique(f, nargout, args):
    S = args[0]
    if type(S) is not Sparse or len(args) != 1 or nargout > 1 or S.m * S.n == 0:
        return None
    v = S.pr if S.pr.size == S.m * S.n else np.concatenate([S.pr, np.zeros(1, dtype=S.pr.dtype)])
    r = f(1, _m._box(np.array(v).reshape((-1, 1) if S.m == 1 else (1, -1))))
    return _s.from_full(r)


def _accumarray(f, nargout, args):
    """accumarray(subs, vals, [m n], fun, 0, true): each place that has a value computed by the full one, as an element of
    a column, and put where it belongs"""
    if len(args) != 6 or any(type(a) is Sparse for a in args) or not _m._isnumlike(args[0]) or type(args[0]) is _m.Char:
        return None
    subs = _m._arr(args[0])
    size = _m._arr(args[2]).reshape(-1) if _m._isnumlike(args[2]) else np.zeros(0)
    if subs.ndim != 2 or subs.shape[0] != 2 or subs.dtype.kind == "c" or size.size not in (0, 2) or subs.shape[1] < 2:
        return None
    if _m._numel(args[4]) != 0 and (_m._numel(args[4]) != 1 or _m._scalar(args[4]) != 0):
        return None
    i, j = subs[0].astype(np.float64), subs[1].astype(np.float64)
    if not (np.all(i == np.floor(i)) and np.all(j == np.floor(j)) and np.all(i >= 1) and np.all(j >= 1)):
        return None
    m, n = (int(size[0]), int(size[1])) if size.size else (int(np.max(i)), int(np.max(j)))
    if np.max(i) > m or np.max(j) > n:
        return None
    keys, at = np.unique((j.astype(_I) - 1) * m + i.astype(_I) - 1, return_inverse=True)
    r = f(1, _column(np.asarray(at).reshape(-1) + 1.0), args[1], _m._box(np.array([[float(keys.size)], [1.0]])), args[3])
    if not _m._isnumlike(r) or _m.class_(r) not in _CLASSES or _m._numel(r) != keys.size:
        return None
    return _s._in_order(m, n, keys, _m._arr(r).reshape(-1))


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
       "permute": _permute, "squeeze": _squeeze, "dot": _dot, "trace": _trace, "sort": _sort, "unique": _unique,
       "accumarray": _accumarray}


def native(name, f, nargout, args):
    if name != "trace" and any(type(a) is Sparse and _nearly_full(a) for a in args):
        return None
    return _ON.get(name, _elementwise)(f, nargout, args)
