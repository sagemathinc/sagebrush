"""NumPy's array manipulation with its argument checks: take and put (and along an axis), joining and splitting,
searchsorted, sorting and partitioning. numpy/__init__.py's functions and methods of these names call here; the module
is loaded the first time one is used, so it isn't part of the startup bundle."""
import builtins as _b
import operator as _op
import warnings as _warnings
import _numpy as _np
import numpy as np

_index = np._normalize_axis_index


def _cast_error(src, dst, casting, scalar=False):
    return TypeError("Cannot cast %s from %r to %r according to the rule %r" % ("scalar" if scalar else "array data", src, dst, casting))


def _parse(value, what, choices, inexact, default=None):
    # (NumPy's string converters for clipmode, side and kind: str or bytes, read by its first letter in either case,
    # anything else not understood; a letter's word not spelled exactly is inexact's error when there is one)
    if isinstance(value, bytes):
        value = value.decode("latin-1")
    if not isinstance(value, str):
        raise TypeError("%s must be str, not %s" % (what, type(value).__name__))
    word = choices.get(value[:1].lower())
    if word is None:
        raise ValueError("%s must be %s (got %r)" % (what, default, value))
    if inexact and value != word:
        raise ValueError(inexact)
    return word


def _clipmode(mode):
    # (PyArray_ClipmodeConverter: None is 'raise'; an integer is CLIP (0), WRAP (1) or RAISE (2))
    if mode is None:
        return "raise"
    if isinstance(mode, (str, bytes)):
        return _parse(mode, "clipmode", {"c": "clip", "w": "wrap", "r": "raise"}, "Use one of 'clip', 'raise', or 'wrap' for clip mode",
                      "one of 'clip', 'raise', or 'wrap'")
    try:
        n = _op.index(mode)
    except TypeError:
        raise TypeError("clipmode not understood") from None
    if not 0 <= n <= 2:
        raise ValueError("integer clipmode must be RAISE, WRAP, or CLIP")
    return ("clip", "wrap", "raise")[n]


def _intp(indices, rule):
    # (indices as take (same_kind) and put (safe) convert them: an array or NumPy scalar cast to intp under the rule, a
    # bool as 1 or 0, never a mask; any other value as np.array(x, intp) converts it, 1.5 as 1)
    if isinstance(indices, np.ndarray):
        if not _can_cast(indices.dtype, np.dtype(np.intp), rule):
            raise TypeError("Cannot cast %s from %r to dtype('int64') according to the rule %r"
                            % ("scalar" if indices.ndim == 0 else "array data", indices.dtype, rule))
        return indices.astype(np.intp)
    return np.asarray(indices).astype(np.intp) if isinstance(indices, np.generic) else np.array(indices, dtype=np.intp)


def _axis_arg(axis):
    # (PyArray_AxisConverter: None is every axis, flattened; a bool refused; else an index that fits a C int)
    if axis is None:
        return None
    if isinstance(axis, (_b.bool, np.bool_)):
        raise TypeError("an integer is required for the axis")
    axis = _op.index(axis)
    if not -2 ** 63 <= axis < 2 ** 63:
        raise OverflowError("Python int too large to convert to C long")
    if not -2 ** 31 <= axis < 2 ** 31:
        raise ValueError("integer won't fit into a C int")
    return axis


# ------------------------------------------------------------------ take and put

def m_take(self, indices, axis=None, out=None, mode="raise"):
    # (PyArray_TakeFrom: a new array, never a view; out= written only once every index is checked)
    ax = _axis_arg(axis)
    if out is not None and not isinstance(out, np.ndarray):
        raise TypeError("output must be an array")
    mode = _clipmode(mode)
    a = self.ravel() if ax is None else self.reshape(1) if self.ndim == 0 else self
    ax = _index(0 if ax is None else ax, a.ndim)
    ind = _intp(indices, "same_kind")
    n = a.shape[ax]
    shape = a.shape[:ax] + ind.shape + a.shape[ax + 1:]
    if out is not None:
        if out.shape != shape:
            raise ValueError("output array does not match result of ndarray.take")
        if not out.flags.writeable:
            raise ValueError("WRITEBACKIFCOPY base is read-only")
        if out.dtype != a.dtype:
            # (NumPy takes into a copy of out in the array's dtype, then writes it back: out's values are cast to that
            # dtype first, so one that can't be ('x' into int64) is an error before any index is checked)
            if not _can_cast(a.dtype, out.dtype, "same_kind"):
                _warnings.warn("Implicit casting of output to a different kind is deprecated. In a future version, this "
                               "will result in an error. (Deprecated NumPy 2.5)", DeprecationWarning, stacklevel=3)
            out.astype(a.dtype)
    size = 1
    for k in shape:
        size *= k
    # (an empty axis refused only when the result has elements: NumPy's check is on the result's size)
    if n == 0 and size:
        raise IndexError("cannot do a non-empty take from an empty axes.")
    flat = ind.ravel()
    if mode == "raise":
        bad = (flat < -n) | (flat >= n)
        # (NumPy's loop checks the indices once per slice before the axis: none, none checked)
        if bad.any() and 0 not in a.shape[:ax]:
            raise IndexError("index %d is out of bounds for axis %d with size %d" % (flat[bad][0], ax, n))
    if not size:
        r = np.empty(shape, a.dtype)
    else:
        if mode != "raise":
            flat = flat % n if mode == "wrap" else np.clip(flat, 0, n - 1)
        r = a[(slice(None),) * ax + (flat,)].reshape(shape)
    if out is None:
        return r[()] if r.ndim == 0 else r
    if out.dtype != a.dtype:
        _write_back(out, r)
    else:
        np._store(out, r, "cast")
    return out


def _write_back(out, r):
    # (r cast into out's dtype as NumPy's writeback casts it, element by element in out's memory order (its axes by
    # decreasing stride, a negative stride walked backwards, as PyArray_AssignArray goes): the elements before one
    # that can't be cast ('1a' into int64) are written, then its error raised. A source whose itemsize isn't 1, 2, 4, 8
    # or 16 bytes ('<U3') is cast through a buffer of 128 elements, so only the whole buffers before the failing one
    # are written, the run counted from the start of the inner loop: out's innermost axes coalesced as NumPy's raw
    # iterator coalesces them with the C-ordered copy)
    try:
        v = r.astype(out.dtype)
    except (ValueError, TypeError, OverflowError):
        if out.ndim == 0:
            raise
        perm = sorted(range(out.ndim), key=lambda d: -abs(out.strides[d]))
        rev = tuple(slice(None, None, -1) if out.strides[d] < 0 else slice(None) for d in range(out.ndim))
        pos = np.arange(out.size).reshape(out.shape)[rev].transpose(perm).reshape(-1)
        flat = r[rev].transpose(perm).reshape(-1)
        lo, hi = 0, flat.size  # (the longest prefix that casts: lo casts, hi doesn't)
        while hi - lo > 1:
            mid = (lo + hi) // 2
            try:
                flat[:mid].astype(out.dtype)
                lo = mid
            except (ValueError, TypeError, OverflowError):
                hi = mid
        done = lo
        if r.dtype.itemsize not in (1, 2, 4, 8, 16):
            csz, c = [1] * out.ndim, 1
            for d in range(out.ndim - 1, -1, -1):
                csz[d], c = c, c * out.shape[d]
            ax = [d for d in reversed(perm) if out.shape[d] != 1]
            run = out.shape[ax[0]] if ax else 1
            for d in ax[1:]:
                sb = -csz[ax[0]] if out.strides[ax[0]] < 0 else csz[ax[0]]
                if abs(out.strides[ax[0]]) * run != abs(out.strides[d]) or sb * run != (-csz[d] if out.strides[d] < 0 else csz[d]):
                    break
                run *= out.shape[d]
            done = lo - lo % run + (lo % run) // 128 * 128
        if done:
            m_put(out, pos[:done], flat[:done].astype(out.dtype))
        # (the error of the first element that fails in that order)
        flat[lo:lo + 1].astype(out.dtype)
        raise
    np._store(out, v, "cast")


def take(a, indices, axis=None, out=None, mode="raise"):
    return m_take(a if isinstance(a, np.ndarray) else np.asarray(a), indices, axis, out, mode)


def m_put(self, indices, values, mode="raise"):
    # (PyArray_PutTo: the flat positions of the array in C order, the values repeated as needed; in 'raise' mode the
    # elements before a bad index are written, as NumPy's loop writes them, when the array is C-contiguous)
    mode = _clipmode(mode)
    if not self.flags.writeable:
        raise ValueError("put: output array is read-only")
    ind = _intp(indices, "safe").ravel()
    if ind.size and self.size == 0:
        raise IndexError("cannot replace elements of an empty array")
    v = (values.astype(self.dtype) if isinstance(values, np.ndarray) else np.array(values, dtype=self.dtype)).ravel()
    if v.size == 0 or ind.size == 0:
        return None
    n = self.size
    err = None
    if mode == "raise":
        bad = np.flatnonzero((ind < -n) | (ind >= n))
        if bad.size:
            err = IndexError("index %d is out of bounds for axis 0 with size %d" % (ind[bad[0]], n))
            if not self.flags.c_contiguous:
                raise err
            ind = ind[:bad[0]]
    else:
        ind = ind % n if mode == "wrap" else np.clip(ind, 0, n - 1)
    vals = v[np.arange(ind.size) % v.size]
    if self.flags.c_contiguous:
        self.reshape(-1)[ind] = vals
    else:
        flat = self.ravel()
        flat[ind] = vals
        self[...] = flat.reshape(self.shape)
    if err is not None:
        raise err
    return None


def put(a, ind, v, mode="raise"):
    if not isinstance(a, np.ndarray):
        raise TypeError("argument 1 must be numpy.ndarray, not %s" % type(a))
    return m_put(a, ind, v, mode)


def _along_axis(arr_shape, indices, axis):
    # (NumPy's _make_along_axis_idx: the indices at the axis, an arange broadcast along every other)
    if indices.dtype.kind not in "iu":
        raise IndexError("`indices` must be an integer array")
    if len(arr_shape) != indices.ndim:
        raise ValueError("`indices` and `arr` must have the same number of dimensions")
    ones = (1,) * indices.ndim
    return tuple(indices if d == axis else np.arange(n).reshape(ones[:d] + (-1,) + ones[d + 1:]) for d, n in enumerate(arr_shape))


def take_along_axis(arr, indices, axis=-1):
    if axis is None:
        if indices.ndim != 1:
            raise ValueError("when axis=None, `indices` must have a single dimension.")
        arr = arr.flatten()
        axis = 0
    else:
        axis = _index(axis, arr.ndim)
    return arr[_along_axis(arr.shape, indices, axis)]


def put_along_axis(arr, indices, values, axis):
    if axis is None:
        if indices.ndim != 1:
            raise ValueError("when axis=None, `indices` must have a single dimension.")
        idx = _along_axis((arr.size,), indices, 0)
        # (NumPy writes through np.array(arr.flat): into the array when it is C-contiguous, else into nothing writeable)
        if not arr.flags.c_contiguous:
            raise ValueError("assignment destination is read-only")
        arr.reshape(-1)[idx] = values
        return
    axis = _index(axis, arr.ndim)
    arr[_along_axis(arr.shape, indices, axis)] = values


# ------------------------------------------------------------------ joining

_CASTINGS = ("no", "equiv", "safe", "same_kind", "unsafe")
# (the characters a number of each type needs as a string, NumPy's: for a safe cast to a string dtype)
_WEAK = {int: "iufc", float: "fc", complex: "c"}
_KIND = {"b": 0, "u": 1, "i": 1, "f": 2, "c": 3}
_STRLEN = {"b": 5, "i1": 4, "u1": 3, "i2": 6, "u2": 5, "i4": 11, "u4": 10, "i8": 21, "u8": 20, "f": 32, "c": 64}


def _can_cast(src, dst, casting):
    # (np.can_cast's rules for dtypes: same_kind is a safe cast or one within a kind, unsigned into signed too; a number
    # becomes a string safely when the string is long enough for any of its values)
    if casting == "unsafe" or src == dst:
        return True
    if casting in ("no", "equiv"):
        return False
    sk, dk = src.kind, dst.kind
    # (anything becomes an object safely; an object becomes nothing else but unsafely, a string neither)
    if "O" in (sk, dk):
        return dk == "O"
    if "U" in (sk, dk):
        if dk != "U":
            return False
        need = src.itemsize // 4 if sk == "U" else _STRLEN.get(sk, _STRLEN.get(sk + str(src.itemsize), 0))
        return casting == "same_kind" or dst.itemsize == 0 or need <= dst.itemsize // 4
    if casting == "same_kind" and (_KIND[sk] < _KIND[dk] or sk == dk or (sk, dk) == ("u", "i")):
        return True
    return _np.result_type(src, dst) == dst


def _is_seq(x):
    return hasattr(x, "__getitem__") and not isinstance(x, dict)


def concatenate(arrays, axis=0, out=None, dtype=None, casting="same_kind"):
    # (PyArray_ConcatenateInto: each input cast into the result by casting (into out=, or dtype=), input by input, so a
    # bool becomes 'True' in a string result; with axis=None a Python number is weak (NEP 50), as NumPy's)
    if out is None and dtype is None and casting == "same_kind" and type(axis) is int and -2 ** 31 <= axis < 2 ** 31 \
            and isinstance(arrays, (list, tuple)):
        return _np.concatenate(list(arrays), axis)
    axis = _axis_arg(axis)
    if dtype is not None:
        dtype = np.dtype(dtype)
    # (str or bytes, spelled exactly)
    rule = casting.decode("latin-1") if isinstance(casting, bytes) else casting
    if not isinstance(rule, str):
        raise TypeError("casting must be str, not %s" % type(casting).__name__)
    if rule not in _CASTINGS:
        raise ValueError("casting must be one of 'no', 'equiv', 'safe', 'same_kind', 'unsafe' (got %r)" % casting)
    casting = rule
    if out is not None and not isinstance(out, np.ndarray):
        raise TypeError("'out' must be an array")
    if out is not None and dtype is not None:
        raise TypeError("concatenate() only takes `out` or `dtype` as an argument, but both were provided.")
    try:
        iter(arrays)
    except TypeError:
        raise TypeError("dispatcher for __array_function__ did not return an iterable") from None
    if not _is_seq(arrays):
        raise TypeError("The first input argument needs to be a sequence")
    items = list(arrays)
    if not items:
        raise ValueError("need at least one array to concatenate")
    for x in items:
        if type(x) is int and not -2 ** 63 <= x < 2 ** 64:
            raise OverflowError("Python int too large to convert to C long")
    arrs = [x if isinstance(x, np.ndarray) else np.asarray(x) for x in items]
    weak = [type(x) in (int, float, complex) for x in items] if axis is None else []
    # (a weak number stays weak into an object result, 12 into one under casting='no'; among strings with no dtype=
    # or out=, it is left to the join, which finds no common dtype)
    kinds = {x.dtype.kind for x in arrs}
    if not _b.any(weak) or (out is None and dtype is None and "U" in kinds and "O" not in kinds):
        weak = []
    if out is None and dtype is None and not weak:
        r = _np.concatenate(items, axis)
        if casting in ("no", "equiv"):
            for x in arrs:
                if not _can_cast(x.dtype, r.dtype, casting):
                    raise _cast_error(x.dtype, r.dtype, casting, x.ndim == 0)
        # (laid out as the dtype= path lays it out; the call without casting= is the fast path above)
        return r if axis is None else _laid_out(r, _multi_perm(arrs))
    scalar = [x.ndim == 0 for x in arrs]
    if axis is None:
        shape, ax = (_b.sum(x.size for x in arrs),), 0
        if out is not None:
            if out.ndim != 1:
                raise ValueError("Output array must be 1D")
            if out.size != shape[0]:
                raise ValueError("Output array is the wrong size")
        arrs = [x.ravel() for x in arrs]
    else:
        shape, ax = _np._concat_shape([x.shape for x in arrs], axis)
        if out is not None:
            if out.ndim != len(shape):
                raise ValueError("Output array has wrong dimensionality")
            if out.shape != tuple(shape):
                raise ValueError("Output array is the wrong shape")
    if dtype is not None and dtype.kind == "U" and not dtype.itemsize and "O" in kinds:
        # (an unsized string dtype is sized from the inputs, and an object array has no string length to give)
        raise TypeError("cannot cast dtype object to <class 'numpy.dtypes.StrDType'>.")
    target = out.dtype if out is not None else dtype if dtype is not None else np.result_type(*[x if w else y for x, y, w in zip(items, arrs, weak)])
    parts, at = [], 0
    for i, x in enumerate(arrs):
        # (a weak Python number casts by its kind, whatever the rule but unsafe: an int into any number but bool, a
        # float into a float or complex, a complex into a complex, any into an object; its value is wrapped, as
        # NumPy's can_cast_pyscalar_scalar_to. Into a string, as its default dtype (int64, float64, complex128) casts)
        if weak and weak[i]:
            ok = casting == "unsafe" or target.kind in _WEAK[type(items[i])] + "O" or (target.kind == "U" and _can_cast(x.dtype, target, casting))
        else:
            ok = _can_cast(x.dtype, target, casting)
        if not ok:
            # (an unsized string target named as the input's cast sizes it, <U21 for int64)
            raise _cast_error(x.dtype, x.astype(target).dtype if target.kind == "U" and not target.itemsize else target, casting, scalar[i])
        if out is None:
            parts.append(x.astype(target))
            continue
        # (each input written into out as it comes, so one that overlaps out reads what the inputs before it wrote, and
        # an input that can't be cast leaves those before it written, as NumPy's)
        n = x.shape[ax]
        np._store(out[(slice(None),) * ax + (slice(at, at + n),)], x.astype(target), "cast")
        at += n
    return out if out is not None else _laid_out(_np.concatenate(parts, ax), _multi_perm(arrs))


def _multi_perm(arrs):
    # (PyArray_CreateMultiSortedStridePerm: the axes from the largest stride to the smallest, as every input's strides
    # agree, an axis of length 1 in an input no evidence, an ambiguous pair left in order; a new array is laid out so)
    perm = list(range(arrs[0].ndim))
    for i0 in range(1, len(perm)):
        ipos, j0 = i0, perm[i0]
        for i1 in range(i0 - 1, -1, -1):
            j1, ambig, swap = perm[i1], True, False
            for x in arrs:
                if x.shape[j0] != 1 and x.shape[j1] != 1:
                    if abs(x.strides[j0]) <= abs(x.strides[j1]):
                        swap = False
                    elif ambig:
                        swap = True
                    ambig = False
            if not ambig:
                if not swap:
                    break
                ipos = i1
        perm[ipos + 1:i0 + 1] = perm[ipos:i0]
        perm[ipos] = j0
    return perm


def _laid_out(r, perm):
    # (r's values in a new array whose axes are laid out in perm's order, the last the fastest; it owns its data, as
    # NumPy's result does)
    if perm == sorted(perm):
        return r
    o = np.empty(tuple(r.shape[d] for d in perm), r.dtype).transpose([perm.index(d) for d in range(len(perm))])
    o[...] = r
    return _np._own(o)


def _copy_k(a):
    # (a.copy(order="K"), as PyArray_NewLikeArray lays it out: C order when a is C-contiguous, F order when it is
    # F-contiguous, else its axes by decreasing stride, ties in order)
    if a.flags.c_contiguous or a.ndim < 2:
        return np.array(a)
    perm = list(range(a.ndim))[::-1] if a.flags.f_contiguous else sorted(range(a.ndim), key=lambda d: -abs(a.strides[d]))
    return _laid_out(a, perm) if perm != sorted(perm) else np.array(a)


def _stack_seq(arrays):
    if not hasattr(arrays, "__getitem__"):
        raise TypeError('arrays to stack must be passed as a "sequence" type such as list or tuple.')


def stack(arrays, axis=0, out=None, dtype=None, casting="same_kind"):
    _stack_seq(arrays)
    arrays = [np.asarray(a) for a in arrays]
    if not arrays:
        raise ValueError("need at least one array to stack")
    if len({a.shape for a in arrays}) != 1:
        raise ValueError("all input arrays must have the same shape")
    axis = _index(axis, arrays[0].ndim + 1)
    sl = (slice(None),) * axis + (None,)
    return concatenate([a[sl] for a in arrays], axis, out, dtype, casting)


def vstack(tup, dtype=None, casting="same_kind"):
    _stack_seq(tup)
    return concatenate([np.atleast_2d(a) for a in tup], 0, None, dtype, casting)


def hstack(tup, dtype=None, casting="same_kind"):
    _stack_seq(tup)
    arrs = [np.atleast_1d(a) for a in tup]
    return concatenate(arrs, 0 if arrs and arrs[0].ndim == 1 else 1, None, dtype, casting)


def dstack(tup):
    _stack_seq(tup)
    return concatenate([np.atleast_3d(a) for a in tup], 2)


# ------------------------------------------------------------------ splitting (NumPy's own, numpy/lib/_shape_base_impl.py)

def array_split(ary, indices_or_sections, axis=0):
    try:
        total = ary.shape[axis]
    except AttributeError:
        total = len(ary)
    try:
        sections = len(indices_or_sections) + 1
        points = [0] + list(indices_or_sections) + [total]
    except TypeError:
        sections = int(indices_or_sections)
        if sections <= 0:
            raise ValueError("number sections must be larger than 0.") from None
        each, extras = divmod(total, sections)
        points = np.array([0] + extras * [each + 1] + (sections - extras) * [each], dtype=np.intp).cumsum()
    sary = np.swapaxes(ary, axis, 0)
    return [np.swapaxes(sary[points[i]:points[i + 1]], axis, 0) for i in range(sections)]


def split(ary, indices_or_sections, axis=0):
    try:
        len(indices_or_sections)
    except TypeError:
        if ary.shape[axis] % indices_or_sections:
            raise ValueError("array split does not result in an equal division") from None
    return array_split(ary, indices_or_sections, axis)


def hsplit(ary, indices_or_sections):
    if np.ndim(ary) == 0:
        raise ValueError("hsplit only works on arrays of 1 or more dimensions")
    return split(ary, indices_or_sections, 1 if ary.ndim > 1 else 0)


def vsplit(ary, indices_or_sections):
    if np.ndim(ary) < 2:
        raise ValueError("vsplit only works on arrays of 2 or more dimensions")
    return split(ary, indices_or_sections, 0)


def dsplit(ary, indices_or_sections):
    if np.ndim(ary) < 3:
        raise ValueError("dsplit only works on arrays of 3 or more dimensions")
    return split(ary, indices_or_sections, 2)


# ------------------------------------------------------------------ searching

def searchsorted(a, v, side="left", sorter=None):
    # (PyArray_SearchSorted: a and v in their common dtype, searched in NumPy's order, NaN last and complex values
    # by real then imaginary part)
    right = _parse(side, "search side", {"l": "left", "r": "right"}, "search side must be one of 'left' or 'right'",
                   "'left' or 'right'") == "right"
    a = np.asarray(a)
    v = np.asarray(v)
    ka, kv = a.dtype.kind, v.dtype.kind
    if "O" in (ka, kv):
        a, v = a.astype(object), v.astype(object)
    elif "U" in (ka, kv):
        a, v = a.astype("U"), v.astype("U")
    else:
        dt = np.promote_types(a.dtype, v.dtype)
        a, v = a.astype(dt), v.astype(dt)
    if a.ndim != 1:
        raise ValueError("object of too small depth for desired array" if a.ndim == 0 else "object too deep for desired array")
    if sorter is not None:
        sorter = np.asarray(sorter)
        if sorter.ndim != 1:
            raise TypeError("could not parse sorter argument")
        if sorter.dtype.kind not in "iu":
            raise TypeError("sorter must only contain integers")
        if sorter.dtype.kind == "u" and sorter.dtype.itemsize == 8:
            raise ValueError("could not parse sorter argument")
        if sorter.size != a.size:
            raise ValueError("sorter.size must equal a.size")
    r = _np._searchsorted(a, v, right, sorter)
    return r[()] if r.ndim == 0 else r


# ------------------------------------------------------------------ sorting and partitioning

def _sort_flags(kind, order, stable, descending):
    # (the sort methods' arguments as NumPy reads them: kind by its first letter, not with stable= or descending=; no
    # order= without fields)
    if kind is not None:
        kind = _parse(kind, "sort kind", {"q": "quick", "h": "heap", "m": "stable", "s": "stable"}, None,
                      "one of 'quick', 'heap', or 'stable'")
    if descending is np._NoValue:
        descending = None
    if kind is not None and (stable is not None or descending is not None):
        raise ValueError("`kind` and keyword parameters can't be provided at the same time. Use only one of them.")
    if order is not None:
        raise ValueError("Cannot specify order when the array has no fields.")
    return kind == "stable" or _b.bool(stable), _b.bool(descending)


def _desc(a, axis, what):
    # (descending: the order reversed, ties in their input order, NaNs still last, a complex NaN's kinds in NumPy's
    # ascending order; an object array has no such sort)
    if a.dtype.kind == "O":
        raise TypeError("no current %s function meets the requirements" % what)
    axis = _index(axis, a.ndim)
    m = np.moveaxis(a, axis, -1)
    idx = (m.shape[-1] - 1) - _np.argsort(m[..., ::-1], -1, True)[..., ::-1]
    if a.dtype.kind in "fc":
        v = take_along_axis(m, idx, -1)
        key = np.isnan(v) if a.dtype.kind == "f" else np.isnan(v.real) * 2 + np.isnan(v.imag)
        idx = take_along_axis(idx, _np.argsort(key, -1, True), -1)
    return np.moveaxis(idx, -1, axis)


def sort(a, axis=-1, kind=None, order=None, stable=None, descending=None):
    a = np.asarray(a)
    stable, descending = _sort_flags(kind, order, stable, descending)
    if not descending:
        return _np.sort(a, axis, stable)
    if axis is None:
        a, axis = a.ravel(), 0
    return take_along_axis(a, _desc(a, axis, "sort"), axis)


def argsort(a, axis=-1, kind=None, order=None, stable=None, descending=None):
    # (the axis read first, as PyArray_AxisConverter reads it: None, or an integer but not a bool)
    a = np.asarray(a)
    axis = _axis_arg(axis)
    stable, descending = _sort_flags(kind, order, stable, descending)
    if not descending:
        return _np.argsort(a, axis, stable)
    if axis is None or a.ndim == 0:
        # (a 0-d array argsorted as its 1-d form, NumPy's)
        a, axis = a.reshape(-1), 0 if axis is None else axis
    return _desc(a, axis, "argsort")


def m_sort(self, axis=-1, kind=None, order=None, stable=None, descending=None):
    # (the axis read first, as an int (PyArray_PythonPyIntFromInt): the method has no axis=None; checked against the
    # shape after the kind)
    if isinstance(axis, float):
        raise TypeError("integer argument expected, got float")
    axis = _op.index(axis)
    stable, descending = _sort_flags(kind, order, stable, descending)
    _index(axis, self.ndim)
    if not self.flags.writeable:
        raise ValueError("sort array is read-only")
    self[...] = sort(self, axis, stable=stable or None, descending=descending or None)


def _select(axis, kind, order, kth, method):
    # (the partition methods' arguments, in NumPy's order: the axis (partition's an integer, argpartition's None too),
    # the kind, order=, then kth, a scalar or 1-D)
    if method == "partition" or axis is not None:
        if isinstance(axis, float):
            raise TypeError("'float' object cannot be interpreted as an integer")
        axis = _op.index(axis)
    if isinstance(kind, bytes):
        kind = kind.decode("latin-1")
    if not isinstance(kind, str):
        raise TypeError("select kind must be str, not %s" % type(kind).__name__)
    if kind != "introselect":
        raise ValueError("select kind must be 'introselect' (got %r)" % kind)
    if order is not None:
        raise ValueError("Cannot specify order when the array has no fields.")
    k = np.asarray(kth)
    if k.ndim > 1:
        raise ValueError("setting an array element with a sequence. The requested array would exceed the maximum number "
                         "of dimension of 1.")
    return axis, k


def _kth(k, a, axis):
    # (partition_prep_kth_array: integers only, each in bounds after a negative one counts from the end)
    if k.dtype.kind == "b":
        raise ValueError("Booleans unacceptable as partition index")
    if k.dtype.kind not in "iu":
        raise TypeError("Partition index must be integer")
    n = a.shape[axis]
    for x in k.ravel().tolist():
        x = x - 2 ** 64 if x >= 2 ** 63 else x  # (as a C intp holds it)
        x = x + n if x < 0 else x
        if a.size and not 0 <= x < n:
            raise ValueError("kth(=%d) out of bounds (%d)" % (x, n))


def m_partition(self, kth, axis=-1, kind="introselect", order=None):
    # (any order that puts each kth element where a sort would, with no larger one before it and no smaller one after,
    # is NumPy's partition: a stable sort is one)
    axis, k = _select(axis, kind, order, kth, "partition")
    axis = _index(axis, self.ndim)
    if not self.flags.writeable:
        raise ValueError("partition array is read-only")
    _kth(k, self, axis)
    if k.size:
        self[...] = _np.sort(self, axis, True)


def m_argpartition(self, kth, axis=-1, kind="introselect", order=None):
    axis, k = _select(axis, kind, order, kth, "argpartition")
    a = self
    if axis is None:
        a, axis = self.ravel(), 0
    elif a.ndim == 0:
        a = a.reshape(1)
    axis = _index(axis, a.ndim)
    _kth(k, a, axis)
    if not k.size:
        # (no kth: nothing moves, each index where it is)
        return np.zeros(a.shape, np.intp) + np.arange(a.shape[axis]).reshape([-1 if d == axis else 1 for d in range(a.ndim)])
    return _np.argsort(a, axis, True)


def partition(a, kth, axis=-1, kind="introselect", order=None):
    # (a copy laid out as the array is, NumPy's copy(order="K"))
    if axis is None:
        a, axis = np.asarray(a).flatten(), -1
    else:
        a = _copy_k(np.asarray(a))
    m_partition(a, kth, axis, kind, order)
    return a


def argpartition(a, kth, axis=-1, kind="introselect", order=None):
    return m_argpartition(np.asarray(a), kth, axis, kind, order)
