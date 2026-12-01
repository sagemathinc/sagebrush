"""numpy's helpers that few programs reach, imported on first use (not at `import numpy`): string promotion
checks, sort kind and search side checks, comparison signature=, lexsort, repeat's counts, isin(kind=) and
isin of strings beside numbers, astype's order= and casting=, unique(axis=), NumPy 2's unique wrappers, and the
refusal of np.strings."""
import builtins as _b
import collections as _collections
import itertools as _itertools
import math as _math
import operator as _operator
import types as _types
import numpy as np

UniqueAllResult = _collections.namedtuple("UniqueAllResult", ["values", "indices", "inverse_indices", "counts"])
UniqueCountsResult = _collections.namedtuple("UniqueCountsResult", ["values", "counts"])
UniqueInverseResult = _collections.namedtuple("UniqueInverseResult", ["values", "inverse_indices"])
for _c in (UniqueAllResult, UniqueCountsResult, UniqueInverseResult):
    _c.__module__ = "numpy"


class NotImplementedError(_b.NotImplementedError, AttributeError):
    """np.strings refused: a NotImplementedError naming it that is an AttributeError too, so hasattr(np, 'strings')
    is False for code that detects the feature (as pandas refuses a name outside its subset)."""


NotImplementedError.__module__ = "numpy"


def __getattr__(name):
    if name == "strings":
        raise NotImplementedError("numpy.strings (NumPy's string functions) is not supported by sagebrush's numpy yet: "
                                  "string arrays have creation, astype, shape and indexing, comparisons, sort, unique, "
                                  "where, isin and printing")
    raise AttributeError("module 'numpy._strfuncs' has no attribute %r" % name)


# (NumPy 2's array API wrappers: NaNs each their own value)
def unique_values(x):
    return np.unique(x, sorted=False, equal_nan=False)


def unique_counts(x):
    return UniqueCountsResult(*np.unique(x, return_counts=True, equal_nan=False))


def unique_inverse(x):
    return UniqueInverseResult(*np.unique(x, return_inverse=True, equal_nan=False))


def unique_all(x):
    return UniqueAllResult(*np.unique(x, True, True, True, equal_nan=False))


def unsorted(u):
    # (NumPy's unsorted unique of integers, complex numbers and strings is its hash table's order; of the rest,
    # booleans too, sorted)
    if u.dtype.kind in "iucU" and u.size > 1:
        raise _b.NotImplementedError("np.unique(sorted=False) and np.unique_values of integers, complex numbers or "
                                  "strings (NumPy's hash table order) are not supported by sagebrush's numpy yet")
    return u


def sort_kind(kind, stable):
    # (kind read by its first letter, as NumPy's, then refused beside stable=: whether it asks for a stable sort)
    if not isinstance(kind, str):
        raise TypeError("sort kind must be str, not %s" % type(kind).__name__)
    if kind[:1].lower() not in ("q", "h", "m", "s"):
        raise ValueError("sort kind must be one of 'quick', 'heap', or 'stable' (got %r)" % kind)
    if stable is not None:
        raise ValueError("`kind` and keyword parameters can't be provided at the same time. Use only one of them.")
    return kind[:1].lower() in "ms"


def search_args(a, v, side):
    # (side checked as NumPy's; strings and numbers compared as strings, their common dtype)
    if not isinstance(side, str):
        raise TypeError("search side must be str, not %s" % type(side).__name__)
    if side[:1] not in ("l", "L", "r", "R"):
        raise ValueError("search side must be 'left' or 'right' (got %r)" % side)
    if side not in ("left", "right"):
        raise ValueError("search side must be one of 'left' or 'right'")
    vv = np.asarray(v)
    if "U" in (a.dtype.kind, vv.dtype.kind) and "O" not in (a.dtype.kind, vv.dtype.kind):
        return a.astype(str), vv.astype(str)
    return a, vv


def no_common(*xs):
    # (a Python number beside a string has no common dtype: NumPy's DTypePromotionError)
    u = [z if type(z) in np._PYNUM else np.asarray(z) for z in xs]
    if _b.any(isinstance(z, np.ndarray) and z.dtype.kind == "U" for z in u):
        np.result_type(*u)


def select_check(choicelist, default):
    choices = [np.asarray(c) for c in choicelist]
    if _b.any(c.dtype.kind == "U" for c in choices):
        try:
            np.result_type(*choices, default)
        except TypeError as e:
            raise TypeError("Choicelist and default value do not have a common dtype: %s" % e) from None


def no_str_loop(name, a, b):
    # (an integer ufunc has no loop for strings: NumPy's UFuncTypeError)
    if "U" in (a.dtype.kind, b.dtype.kind):
        raise np._UFuncTypeError("ufunc '%s' did not contain a loop with signature matching types (%r, %r) -> None"
                                 % (name, a.dtype, b.dtype))


def isin_kind(kind, element, test_elements):
    if kind not in ("sort", "table"):
        raise ValueError("Invalid kind: '%s'. Please use None, 'sort' or 'table'." % (kind,))
    if kind == "table" and not (np.asarray(element).dtype.kind in "biu" and np.asarray(test_elements).dtype.kind in "biu"):
        raise ValueError("The 'table' method is only supported for boolean or integer arrays. Please select 'sort' or None for kind.")


def repeat_counts(repeats, n):
    # (as NumPy's: one count for every element, else one each, never negative)
    r = np.asarray(repeats)
    if isinstance(repeats, np.ndarray) and not np.can_cast(r.dtype, np.int64):
        raise TypeError("Cannot cast %s from %r to dtype('int64') according to the rule 'safe'" % ("array data" if r.ndim else "scalar", r.dtype))
    if r.ndim > 1:
        raise ValueError("setting an array element with a sequence. The requested array would exceed the maximum number of dimension of 1.")
    reps = [int(x) for x in r.ravel().tolist()]
    if len(reps) == 1:
        if reps[0] < 0 and n:
            raise ValueError("negative dimensions are not allowed")
        return reps * n
    if len(reps) != n:
        raise ValueError("operands could not be broadcast together with shape (%d,) (%d,)" % (n, len(reps)))
    if reps and _b.min(reps) < 0:
        raise ValueError("repeats may not contain negative values.")
    return reps


def signature(uf, sig, args, casting, dtype, out=None, where=True):
    """A comparison's signature= ('OO->O', a tuple of types or None): an object input or output is NumPy's object
    loop, each operand an object array, each pair by Python's operator; another input type checked as its cast;
    the output type, bool or object, is the result's dtype. A loop NumPy's comparisons don't have, two input
    types that differ (but int64 beside uint64) or an output neither bool nor the object loop's, is its TypeError.
    The object loop with an object output computed here, each pair's result itself (dtype False: the result)"""
    if dtype is not None:
        raise TypeError("cannot specify both 'signature' and 'dtype'")
    if isinstance(sig, str):
        if "->" not in sig:
            raise TypeError("Use `dtype` or  fill the tuple with more than one 'None'.")
        sig = tuple(sig.replace("->", ""))
    ts = [None if t is None else np.dtype(t) for t in sig]
    # (an object output with no input types: the object loop's inputs)
    if ts[2] is not None and ts[2].kind == "O" and ts[0] is ts[1] is None:
        ts[0] = ts[1] = ts[2]
    a, b, o = ts
    if (a is not None and b is not None and a != b and {a.name, b.name} != {"int64", "uint64"}
            or o is not None and o.kind != "b" and not (o.kind == "O" and (a is None or a == o) and (b is None or b == o))):
        raise TypeError("No loop matching the specified signature and casting was found for ufunc %s" % uf.__name__)
    res, given = [], []
    for i, (x, t) in enumerate(zip(args, ts)):
        # (a Python int, float or complex is weak: converted into the loop's type by value, as NumPy's, 257 into
        # int8 its OverflowError, under any casting rule)
        if type(x) in np._PYNUM and t is not None and t.kind not in "UO":
            res.append(np.asarray(x, t))
            continue
        a = np.asarray(x)
        given.append(a)
        if t is not None and not np.can_cast(a.dtype, t, casting):
            raise np._UFuncTypeError("Cannot cast ufunc '%s' input %d from %r to %r with casting rule '%s'" % (uf.__name__, i, a.dtype, t, casting))
        # (each input in the loop's type: an object loop's elements as a U array holds them, NULs dropped)
        res.append(x if t is None or t.kind == "U" else a.astype(t))
    if o is not None and o.kind == "O" and where is True:
        f = getattr(_operator, {"equal": "eq", "not_equal": "ne", "less": "lt", "less_equal": "le", "greater": "gt",
                                "greater_equal": "ge"}[uf._op])
        # (as NumPy's: out's cast checked before any element's call, then its shape in the broadcast, every lane of
        # out computed)
        o1 = None if out is None else out[0] if isinstance(out, tuple) else out
        if o1 is not None and not np.can_cast(np.dtype(object), o1.dtype, casting):
            raise np._UFuncTypeError("Cannot cast ufunc '%s' output from dtype('O') to %r with casting rule '%s'"
                                     % (uf.__name__, o1.dtype, casting))
        xs = [np.asarray(z, object) for z in res]
        shapes = [z.shape for z in xs] + ([] if o1 is None else [o1.shape])
        shape = _bshape(shapes)
        if shape is None:
            raise ValueError("operands could not be broadcast together with shapes %s "
                             % " ".join(map(_fmt_shape, shapes)))
        if o1 is not None and shape != o1.shape:
            raise ValueError("non-broadcastable output operand with shape %s doesn't match the broadcast shape %s"
                             % (_fmt_shape(o1.shape), _fmt_shape(shape)))
        # (the lanes in NumPy's iterator order: the axes as its K order sorts them by the operands' strides (args as
        # given, out too), an axis flipped where out is given and every operand's stride along it is negative or 0;
        # a result made here laid out in that order. An input not object, 0-d or 1-d of at most NumPy's default
        # buffer size, 8192, is first cast into a new contiguous array by check_for_trivial_loop, its strides those
        # of the copy; it copies the inputs in turn and stops at the first other one that needs a cast)
        sts, cp = [], True
        for z in given:
            if cp and z.dtype.kind != "O":
                cp = z.ndim == 0 or z.ndim == 1 and z.shape[0] <= 8192
                if cp:
                    z = np.empty(z.shape, object)
            sts.append(_bstrides(z, len(shape)))
        if o1 is not None:
            sts.append(_bstrides(o1, len(shape)))
        outer = _iter_axes(sts, len(shape))
        flip = [o1 is not None and _b.any(s[k] < 0 for s in sts) and _b.all(s[k] <= 0 for s in sts) for k in range(len(shape))]
        r = np.empty(tuple(shape[k] for k in outer), object).transpose([outer.index(k) for k in range(len(shape))])
        lanes = []
        for jx in _itertools.product(*(range(shape[k] - 1, -1, -1) if flip[k] else range(shape[k]) for k in outer)):
            ix = [0] * len(shape)
            for k, j in zip(outer, jx):
                ix[k] = j
            ix = tuple(ix)
            p, q = (z[tuple(k if d > 1 else 0 for k, d in zip(ix[len(ix) - z.ndim:], z.shape))] for z in xs)
            r[ix] = f(p, q)
            lanes.append(ix)
        if o1 is not None:
            if o1.dtype.kind == "O":
                o1[...] = r
            else:
                # (each result cast into out in turn, as NumPy's buffer is written back: a failed cast leaves the
                # earlier lanes written; into a U array as NumPy's UNICODE_setitem)
                e = np.empty(1, object)
                for ix in lanes:
                    if o1.dtype.kind == "U":
                        o1[ix] = _ustr(r[ix])
                    else:
                        e[0] = r[ix]
                        o1[ix] = e.astype(o1.dtype)[0]
            return o1, False
        return (r[()] if r.ndim == 0 and not _b.any(isinstance(z, np.ndarray) for z in args) else r), False
    return tuple(res), o


def _bstrides(a, nd):
    # (a's strides broadcast to nd axes: 0 along an axis it has length 1 in or lacks)
    st = [0] * nd
    for k, (d, s) in enumerate(zip(a.shape, a.strides)):
        if d != 1:
            st[nd - a.ndim + k] = s
    return st


def _iter_axes(sts, nd):
    # (NumPy's npyiter_find_best_axis_ordering: an insertion sort of the axes, innermost first, an axis moved
    # inward past another only when every operand with a nonzero stride along both has a smaller one along it;
    # the axes returned outermost first)
    order = list(range(nd - 1, -1, -1))
    for i0 in range(1, nd):
        a0, pos = order[i0], i0
        for i1 in range(i0 - 1, -1, -1):
            a1, ambig, swap = order[i1], True, False
            for s in sts:
                if s[a0] and s[a1]:
                    if _b.abs(s[a1]) <= _b.abs(s[a0]):
                        swap = False
                    elif ambig:
                        swap = True
                    ambig = False
            if not ambig:
                if not swap:
                    break
                pos = i1
        if pos != i0:
            del order[i0]
            order.insert(pos, a0)
    return order[::-1]


def _ustr(v):
    # (an object as a U element, as NumPy's UNICODE_setitem: a 0-d array its item, bytes decoded as ASCII, a
    # sequence other than str or bytes its ValueError, another object str of it)
    if isinstance(v, np.ndarray) and v.ndim == 0:
        v = v.item()
    if isinstance(v, bytes):
        return bytes.decode(v, "ascii")
    if isinstance(v, str):
        return v
    # (PySequence_Check: a dict, a mapping proxy or a generic alias has no sq_item, a class with __getitem__ has)
    if isinstance(v, np.ndarray) or not isinstance(v, (dict, _types.MappingProxyType, _types.GenericAlias)) \
            and hasattr(type(v), "__getitem__"):
        raise ValueError("setting an array element with a sequence")
    return str(v)


def _bshape(shapes):
    # (the broadcast shape of several, None where they don't broadcast)
    nd = _b.max(len(s) for s in shapes)
    r = []
    for k in range(nd):
        ds = {s[k - nd + len(s)] for s in shapes if k - nd + len(s) >= 0} - {1}
        if len(ds) > 1:
            return None
        r.append(ds.pop() if ds else 1)
    return tuple(r)


def _fmt_shape(s):
    # (a shape in NumPy's error text: (2,3), (2,), ())
    return "(%s%s)" % (",".join(map(str, s)), "," if len(s) == 1 else "")


def lexsort(keys, axis):
    # (NumPy's: an array's keys along its first axis, each a 0-d one for a 1-D array; keys of one shape; sorted
    # stably along axis by each key in turn, the last the primary one; 0-d keys a 0-d result, np.int64(0))
    if isinstance(keys, np.ndarray) and keys.ndim == 0:
        keys = ()
    keys = [np.asarray(k) for k in keys]
    if not keys:
        raise TypeError("need sequence of keys with len > 0 in lexsort")
    shape = keys[0].shape
    if _b.any(k.shape != shape for k in keys):
        raise ValueError("all keys need to be the same shape")
    if not shape:
        return np.int64(0)
    # (the axis checked first, an empty array's too)
    axis = _operator.index(axis)
    ax = axis + len(shape) if axis < 0 else axis
    if not 0 <= ax < len(shape):
        raise np.exceptions.AxisError(axis, len(shape))
    if 0 in shape:
        return np.zeros(shape, np.int64)
    keys = [np.moveaxis(k, ax, -1).reshape(-1, shape[ax]) for k in keys]
    out = np.empty(keys[0].shape, np.int64)
    for r in range(out.shape[0]):
        idx = np.arange(shape[ax])
        for k in keys:
            idx = idx[np.argsort(k[r][idx], kind="stable")]
        out[r] = idx
    return np.moveaxis(out.reshape(shape[:ax] + shape[ax + 1:] + (shape[ax],)), -1, ax)


def astype(a, dtype, order, casting, copy):
    # (ndarray.astype's order= and casting=, as NumPy's: for copy=False the array itself when it has the dtype and
    # its layout is the order's, unchecked; else the cast checked by the casting rule, then made, F-contiguous for
    # F, or for A from an array only F-contiguous)
    import _numpy as _np
    # (order a str or bytes, any case, None K; another type NumPy's TypeError)
    if order is not None and not isinstance(order, (str, bytes)):
        raise TypeError("order must be str, not %s" % type(order).__name__)
    o = "K" if order is None else (order.decode("latin1") if isinstance(order, bytes) else order).upper()
    if o not in ("K", "A", "C", "F"):
        raise ValueError("order must be one of 'C', 'F', 'A', or 'K' (got %r)" % (order,))
    if casting not in ("no", "equiv", "safe", "same_kind", "unsafe", "same_value"):
        raise ValueError("casting must be one of 'no', 'equiv', 'safe', 'same_kind', 'unsafe', 'same_value' (got %r)"
                         % (casting,))
    if casting == "same_value":
        raise _b.NotImplementedError("astype(casting='same_value') is not supported by sagebrush's numpy yet")
    c, f = a.flags.c_contiguous, a.flags.f_contiguous
    if not copy and (o == "K" or o == "A" and (c or f) or o == "C" and c or o == "F" and f):
        r = _np.astype(a, dtype, False)
        if r is a:
            return a
    if not np.can_cast(a, dtype, casting):
        raise TypeError("Cannot cast %s from %r to %r according to the rule %r"
                        % ("scalar" if a.ndim == 0 else "array data", a.dtype, np.dtype(dtype), casting))
    if o == "K" and not c and a.ndim > 1:
        if f:
            o = "F"
        else:
            # (K of neither layout, as NumPy's PyArray_NewLikeArray: the axes by stride, largest first, ties in order)
            ax = _b.sorted(range(a.ndim), key=lambda i: -_b.abs(a.strides[i]))
            inv = [0] * a.ndim
            for i, p in enumerate(ax):
                inv[p] = i
            return np.transpose(_np.astype(np.transpose(a, ax), dtype, True), inv)
    r = _np.astype(a, dtype, True)
    return np.asfortranarray(r) if o == "F" or o == "A" and f and not c else r


def isin(e, t, invert):
    # (a string array beside a numeric one, as NumPy's _in1d: few test elements, len(t) < 10 * len(e) ** 0.145,
    # compared one by one with ==, a string equal to no number; more, both sorted together in their common dtype,
    # U, so that a number's text matches: np.isin(['1'], np.arange(64)) is [True]. Each side first made unique in
    # its own dtype, as NumPy's, so of equal numbers one text is left: of 0.0 and -0.0 the first, as a stable sort
    # keeps it (np.isin(['-0.0'], [0.0, -0.0] * 16) is [False]; NumPy's own sort of floats can be a SIMD one, not
    # stable, which zero it keeps then its dispatch's: 16 float32 ones on AVX512 (X86_V4) keep -0.0, a KNOWN row,
    # numpy-tests/test_b155_known.py))
    a1, a2 = e.ravel(), t.ravel()
    if a2.size < 10 * a1.size ** 0.145:
        r = np.zeros(a1.size, bool)
    else:
        dt = np.result_type(a1, a2)
        s = set(_texts(a2, dt))
        r = np.array([v in s for v in _texts(a1, dt)], bool)
    r = r.reshape(e.shape)
    return ~r if invert else r


def _texts(a, dt):
    # (each element in dt, U; of equal elements, 0.0 and -0.0, the first one's text)
    first = {}
    return [first.setdefault(v, x) for v, x in zip(a.tolist(), a.astype(dt).tolist())]


def unique_axis(ar, axis, return_index, return_inverse, return_counts):
    # (np.unique(axis=), as NumPy's: the sub-arrays along the axis, each flattened to a row; the rows sorted
    # lexicographically and stably (a stable argsort of each column, the last first; NumPy's order, NaN last), and
    # adjacent equal rows merged. A row holding a NaN equals no other, NaN != NaN, whatever equal_nan says)
    if ar.dtype.kind == "O":
        raise TypeError(f"The axis argument to unique is not supported for dtype {ar.dtype}")
    a = np.ascontiguousarray(np.moveaxis(ar, axis, 0))
    shape = a.shape
    n = shape[0]
    m = 1
    for k in shape[1:]:
        m *= k
    rows = a.reshape(n, m)
    order = np.arange(n)
    for j in range(rows.shape[1] - 1, -1, -1):
        order = order[np.argsort(rows[order, j], stable=True)]
    s = rows[order]
    flags = np.concatenate([np.ones(_b.min(n, 1), np.bool_), (s[1:] != s[:-1]).any(axis=1)]) if n else np.zeros(0, np.bool_)
    u = np.moveaxis(a[order[flags]].reshape((int(flags.sum()),) + shape[1:]), 0, axis)
    if not (return_index or return_inverse or return_counts):
        return u
    res = [u]
    starts = np.flatnonzero(flags)
    if return_index:
        res.append(order[starts])
    if return_inverse:
        inv = np.zeros(n, np.int64)
        inv[order] = np.cumsum(flags) - 1
        res.append(inv)
    if return_counts:
        res.append(np.diff(np.concatenate([starts, np.array([n])])))
    return tuple(res)
