"""Sets for lib/_matlab.py, loaded at their first use: union, intersect, setdiff, setxor (registered by lib/_matlab_arrays.py), unique and ismember.
"""

import math as _math

import numpy as np

import _matlab as _m
from _matlab import _bi, _box, _dims, _err, _farr, _finish, _isnumlike, _istext, _mat, _numel, _text, _unmat, Cell, Char, class_, Str, StrArr


def _set_items(op, v, rows):
    """(kind, items) of a set function's input: its elements in order, or its rows as tuples of them"""
    t = type(v)
    if t is Cell:
        if rows:
            raise _err("%s: the 'rows' option does not support cell arrays." % op)
        return "cell", [_text(e) for e in v.a]
    if t is StrArr or t is Str:
        vals = list(v.a) if t is StrArr else [v.s]
        if not rows:
            return "string", vals
        d = _dims(v)
        if len(d) != 2:
            raise _err("%s: with 'rows', the inputs must be matrices." % op)
        return "string", [tuple(vals[i + j * d[0]] for j in range(d[1])) for i in range(d[0])]
    if not _isnumlike(v):
        raise _err("%s: an input of class %s is not supported in Sagebrush." % (op, class_(v)))
    if rows:
        if len(_dims(v)) != 2:
            raise _err("%s: with 'rows', the inputs must be matrices." % op)
        return "num", [tuple(r) for r in _mat(v).tolist()]
    A = _farr(v).reshape(-1)
    return "num", A.tolist()


def _set_key1(x):
    """an element's key: equal for equal elements, in the order sort gives them, a missing one (NaN, a complex number
    with a NaN part, a missing string) after all the others"""
    t = type(x)
    if t is str:
        return (0, _m._utf16_key(x))
    if x is None or x != x:
        return (1,)
    if t is complex:
        return (0,) + _m._mod_angle(x) + (x.real, x.imag)
    return (0, x)


def _set_plain(items):
    """whether each item is a number other than NaN, or an ASCII text: equal and in order as its key is"""
    if not items:
        return True
    if type(items[0]) is float:
        return not any(x != x for x in items)
    return type(items[0]) is str and all(x is not None and x.isascii() for x in items)


def _set_keys(items, base=None, plain=False):
    """(the items' keys, whether each has a missing element); with base, an item with a missing element gets its own
    key, base + its position: missing values are distinct. plain: every item, the other input's too, is its own key"""
    if plain:
        return items, [False] * len(items)
    if items and type(items[0]) is not tuple and type(items[0]) is not str and items[0] is not None:
        keys = [(0, x) if type(x) is not complex and x == x else _set_key1(x) for x in items]
        lost = [k == (1,) for k in keys]
    else:
        keys = [tuple(_set_key1(e) for e in x) if type(x) is tuple else _set_key1(x) for x in items]
        lost = [(1,) in k if type(x) is tuple else k == (1,) for x, k in zip(items, keys)]
    if base is not None and True in lost:
        keys = [k + ((2, base + i),) if m else k for i, (k, m) in enumerate(zip(keys, lost))]
    return keys, lost


def _set_complex(A, B):
    """the items of two inputs, all made complex when either input is: a real number's key is not its complex equal's"""
    if any(type(e) is complex for v in (A, B) for x in v[:1] for e in (x if type(x) is tuple else (x,))):
        cx = lambda x: tuple(complex(e) for e in x) if type(x) is tuple else complex(x)
        return [cx(x) for x in A], [cx(x) for x in B]
    return A, B


def _set_class(op, a, b):
    """the class of a set function's result, as the pages say: with a double, the other numeric class or char, but
    double for logical; a string array with other text. Other pairs don't combine"""
    ca, cb = class_(a), class_(b)
    if ca == cb:
        return ca
    if op == "setdiff" and "double" in (ca, cb) and (cb if ca == "double" else ca) in ("logical", "char", "single") + tuple(_m._INTS):
        # (C has A's class, as setdiff's page says: A's values as they are)
        return ca
    if "string" in (ca, cb) and {ca, cb} <= {"string", "cell", "char"}:
        return "string"
    if {ca, cb} == {"cell", "char"}:
        return "cell"
    if "double" in (ca, cb):
        o = cb if ca == "double" else ca
        if o == "logical":
            return "double"
        if o == "char" or o == "single" or o in _m._INTS:
            return o
    raise _err("%s: inputs of class %s and %s don't combine: they must have the same class, or one be double." % (op, ca, cb))


def _set_result(items, cls, row, ncols=None, cplx=False):
    """the set function's C of class cls from its elements, or its rows of ncols elements"""
    n = len(items)
    if cls in ("cell", "string"):
        if ncols is not None:
            flat, d = [r[j] for j in range(ncols) for r in items], (n, ncols)
        else:
            flat, d = items, (1, n) if row else (n, 1)
        return Cell([Char(k) for k in flat], d) if cls == "cell" else _m._strarr(flat, d) if flat else StrArr([], d)
    if cls in ("int64", "uint64"):
        # (the elements as they are, saturated ones too: no arithmetic rounded them)
        lo, hi = _m._INTS[cls][1:]
        flat = [min(max(int(v), lo), hi) for r in items for v in (r if ncols is not None else (r,))]
        M = np.array(flat, dtype=np.int64 if cls == "int64" else np.uint64)
        return _m._canon(_m._contig(M.reshape((n, ncols)).T) if ncols is not None else M.reshape((n, 1) if row else (1, n)))
    dt = np.complex128 if cplx else np.float64
    if ncols is not None:
        out = _farr(_unmat(np.array(items, dtype=dt).reshape((n, ncols))))
    else:
        out = np.array(items, dtype=dt).reshape((n, 1) if row else (1, n))
    return Char(out) if cls == "char" else _finish(out, cls)


def _setfn(nargout, op, a, b, opts):
    # (the options these functions take; another word, or a name=value they don't have,
    # is refused rather than ignored)
    flags = []
    distinct = True
    missing_opt = False
    o = list(opts)
    i = 0
    while i < len(o):
        if _istext(o[i]):
            t = _text(o[i]).lower()
            if t == "treatmissingasdistinct" and op == "unique" and i + 1 < len(o):
                missing_opt = True
                v = o[i + 1]
                distinct = _text(v).lower() == "true" if _istext(v) else bool(np.all(_farr(v) != 0))
                i += 2
                continue
            if t not in ("rows", "stable", "sorted", "legacy") + (("first", "last") if op == "unique" else ()):
                raise _err("%s: unsupported option '%s'." % (op, _text(o[i])))
            flags.append(t)
        else:
            raise _err("%s: options must be text; a %s option is not supported." % (op, class_(o[i])))
        i += 1
    if missing_opt and "legacy" in flags:
        # (unique's page: TreatMissingAsDistinct is not supported with 'legacy')
        raise _err("unique: TreatMissingAsDistinct cannot be used with 'legacy'.")
    rows = "rows" in flags
    stable = "stable" in flags
    legacy = "legacy" in flags
    cls = class_(a) if b is None else _set_class(op, a, b)
    if op in ("union", "setxor") and class_(a) != class_(b) and (cls == "single" or cls in _m._INTS):
        # (both sets in C's class first: a double that C rounds is the element it rounds to)
        a, b = (v if class_(v) == cls else _finish(_farr(v), cls) for v in (a, b))

    def items(v):
        if cls in ("cell", "string") and type(v) is Char:
            # (a char array with a cell or string array: each of its rows, trailing blanks removed)
            if rows and cls == "cell":
                raise _err("%s: the 'rows' option does not support cell arrays." % op)
            r = [x.rstrip(" ") for x in v.rows()] if v.a.size else [_text(v)]
            return [(x,) for x in r] if rows else r
        return _set_items(op, v, rows)[1]
    A = items(a)
    B = items(b) if b is not None else []
    if rows and b is not None and _dims(a)[1] != _dims(b)[1] and (0, 0) not in (_dims(a), _dims(b)):
        raise _err("%s: with 'rows', the inputs must have the same number of columns." % op)
    if op == "setdiff" and not (_isnumlike(a) and _farr(a).dtype.kind == "c"):
        # (a real A stays real, in the order sort gives real numbers: only B's real elements can be in it)
        if _isnumlike(b) and _farr(b).dtype.kind == "c":
            B = [tuple(complex(e).real for e in x) if rows else complex(x).real for x in B
                 if all(complex(e).imag == 0 for e in (x if rows else (x,)))]
    elif op == "intersect" and cls in ("int64", "uint64"):
        # (the integers exactly, not as complex doubles; an element that isn't real is in no intersection with them, as a
        # NaN isn't)
        real = lambda e: (e.real if e.imag == 0 else _math.nan) if type(e) is complex else e
        A, B = ([tuple(real(e) for e in x) if rows else real(x) for x in X] for X in (A, B))
    else:
        A, B = _set_complex(A, B)
    plain = _set_plain(A) and _set_plain(B)
    KA, ma = _set_keys(A, 0 if distinct else None, plain)
    KB, mb = _set_keys(B, len(A), plain)
    # (the first occurrence, as since R2013a; 'legacy' and unique's 'last': the last)
    first_a, last_a, first_b, last_b = {}, {}, {}, {}
    for K, first, last in ((KA, first_a, last_a), (KB, first_b, last_b)):
        for i, k in enumerate(K):
            first.setdefault(k, i)
            last[k] = i
    pick_a = last_a if legacy or "last" in flags else first_a
    pick_b = last_b if legacy else first_b
    if op == "union":
        keys = list(dict.fromkeys(KA + KB))
    elif op == "intersect":
        keys = [k for k in first_a if k in first_b]
    elif op == "setdiff":
        keys = [k for k in first_a if k not in first_b]
    elif op == "setxor":
        keys = [k for k in first_a if k not in first_b] + [k for k in first_b if k not in first_a]
    else:
        keys = list(first_a)
    if not stable:
        keys.sort()
    # (the element at the index given: two equal ones may differ, as 0 and -0 do)
    vals = [B[pick_b[k]] if k not in first_a or legacy and op == "union" and k in first_b else A[pick_a[k]] for k in keys]
    if op == "setxor":
        outs = [[pick_a[k] for k in keys if k in first_a], [pick_b[k] for k in keys if k not in first_a]]
        row = _set_isrow(a) and _set_isrow(b)
    elif op == "union":
        if legacy:
            # (R2012b's union: a value in both comes from B, each at its last occurrence)
            outs = [[pick_a[k] for k in keys if k not in first_b], [pick_b[k] for k in keys if k in first_b]]
        else:
            outs = [[pick_a[k] for k in keys if k in first_a], [pick_b[k] for k in keys if k not in first_a]]
        row = _set_isrow(a) and _set_isrow(b)
    elif op == "intersect":
        outs = [[pick_a[k] for k in keys], [pick_b[k] for k in keys]]
        row = _set_isrow(a) and _set_isrow(b)
    elif op == "setdiff":
        outs = [[pick_a[k] for k in keys]]
        row = _set_isrow(a)
    else:
        pos = {k: j for j, k in enumerate(keys)}
        outs = [[pick_a[k] for k in keys], [pos[k] for k in KA]]
        d = _dims(a)
        row = len(d) == 2 and d[0] == 1 and not rows
        if d == (0, 0) and cls not in ("cell", "string") and not rows:
            empty = _m._empty_like(a) if type(a) is not np.ndarray else np.zeros((0, 0), dtype=_m._arr(a).dtype)
            return empty if nargout <= 1 else [empty, np.zeros((0, 1)), np.zeros((0, 1))][:nargout]
    if nargout > len(outs) + 1:
        raise _err("Too many output arguments.", "MATLAB:maxlhs")
    if rows:
        row = False
    cplx = any(type(e) is complex for v in vals for e in (v if type(v) is tuple else (v,)))
    ncols = _dims(a if b is None or _numel(a) else b)[1] if rows else None
    C = _set_result(vals, cls, row, ncols, cplx)
    if nargout <= 1:
        return C
    if legacy:
        # (R2012b's index vectors follow the inputs: rows for row vectors, else columns; stored
        # transposed, as every 2-D array here: a MATLAB row is an (n, 1) array)
        shp = (lambda n: (n, 1)) if row else (lambda n: (1, n))
        return [C] + [_box(np.array([float(i + 1) for i in v]).reshape(shp(len(v)))) if v else np.zeros(shp(0)) for v in outs[:nargout - 1]]
    return [C] + [_colvec([i + 1 for i in v]) for v in outs[:nargout - 1]]


def _colvec(vals):
    return _box(np.array([float(v) for v in vals]).reshape((1, len(vals)))) if vals else np.zeros((1, 0))


def _set_isrow(v):
    d = _dims(v)
    return len(d) == 2 and d[0] == 1 and _numel(v) > 0 or (type(v) is Char and d[0] == 1)


@_bi("union")
def union_s(nargout, a, b, *opts):
    return _setfn(nargout, "union", a, b, opts)


@_bi("intersect")
def intersect_s(nargout, a, b, *opts):
    return _setfn(nargout, "intersect", a, b, opts)


@_bi("setdiff")
def setdiff_s(nargout, a, b, *opts):
    return _setfn(nargout, "setdiff", a, b, opts)


@_bi("unique")
def unique_s(nargout, a, *opts):
    return _setfn(nargout, "unique", a, None, opts)


@_bi("ismember")
def ismember_s(nargout, a, s, *opts):
    flags = [_text(o).lower() if _istext(o) else None for o in opts]
    if any(f not in ("rows", "legacy") for f in flags):
        raise _err("ismember: the options are 'rows' and 'legacy'.")
    rows = "rows" in flags
    _set_class("ismember", a, s)
    if type(a) in (Cell, StrArr, Str) or type(s) in (Cell, StrArr, Str):
        # (a char array with other text is one text)
        text = lambda v: [(_text(v),) if rows else _text(v)] if type(v) is Char else _set_items("ismember", v, rows)[1]
        A, S = text(a), text(s)
        shape = (1, 1) if type(a) is Char or type(a) is Str else a.shape
        if rows and "cell" in (class_(a), class_(s)):
            raise _err("ismember: the 'rows' option does not support cell arrays.")
    else:
        A, S = _set_items("ismember", a, rows)[1], _set_items("ismember", s, rows)[1]
        shape = _dims(a)
    if rows:
        shape = (len(A), 1)
        if _dims(a)[1] != _dims(s)[1] and (0, 0) not in (_dims(a), _dims(s)):
            raise _err("ismember: with 'rows', the inputs must have the same number of columns.")
    A, S = _set_complex(A, S)
    plain = _set_plain(A) and _set_plain(S)
    KA, ma = _set_keys(A, None, plain)
    KS, ms = _set_keys(S, None, plain)
    # (Locb: the lowest index, or with "legacy" the highest, as R2012b gave; a missing value is a member of nothing)
    pos = {}
    for i, k in enumerate(KS):
        if not ms[i] and ("legacy" in flags or k not in pos):
            pos[k] = i + 1
    loc = [0 if m else pos.get(k, 0) for k, m in zip(KA, ma)]
    tf = _box(np.array([p > 0 for p in loc], dtype=bool).reshape(_m._stored(shape)))
    return tf if nargout <= 1 else [tf, _box(np.array(loc, dtype=np.float64).reshape(_m._stored(shape)))]


# (loaded lazily: wrapped for sparse arguments as the start's built-ins are, if sparse matrices are already active)
_m._lazy_loaded(__name__)
