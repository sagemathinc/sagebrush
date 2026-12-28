"""numpy's functions that put values into an array, choose among several, partition it or split it, the sorts' rarer
arguments and unique's rarer forms.
numpy.__getattr__ imports this module at the first use of one of them (numpy._on_demand's way), as the ndarray methods
of these names do; they are numpy's own (their __module__ is "numpy") and read its names at each call."""
from operator import index as _as_index

import numpy as np

_int = np._builtins.int
_index = np._normalize_axis_index


def _clipmode(mode):
    if mode is None:
        return "raise"
    if isinstance(mode, bytes):
        mode = mode.decode("latin-1")
    if isinstance(mode, str):
        if mode in ("clip", "wrap", "raise"):
            return str.__str__(mode)
        if mode[:1].lower() in ("c", "w", "r"):
            raise ValueError("Use one of 'clip', 'raise', or 'wrap' for clip mode")
        raise ValueError("clipmode must be one of 'clip', 'raise', or 'wrap' (got %r)" % mode)
    try:
        if isinstance(mode, (np._builtins.bool, np.bool_)):
            raise TypeError
        n = _as_index(mode)
    except TypeError:
        raise TypeError("clipmode not understood") from None
    if not 0 <= n <= 2:
        raise ValueError("integer clipmode must be RAISE, WRAP, or CLIP from 'numpy._core.multiarray'")
    return ("clip", "wrap", "raise")[n]


def _put(self, indices, values, mode="raise"):
    # (the positions count the array's elements in C order, the values are repeated as needed. In "raise" mode the
    # elements before a bad index are written, as by NumPy's loop, when the array is C-contiguous)
    mode = _clipmode(mode)
    if not self.flags.writeable:
        raise ValueError("put: output array is read-only")
    # (an array's, scalar's or buffer's own type must fit; the numbers of a list are taken as int() takes them)
    if not isinstance(indices, (list, tuple, str, bytes, _int, np._builtins.float)):
        indices = np.asarray(indices)
        if not np.can_cast(indices.dtype, np.intp, "safe"):
            raise TypeError("Cannot cast %s from %r to dtype('int64') according to the rule 'safe'"
                            % ("array data" if indices.ndim else "scalar", indices.dtype))
    if isinstance(values, np.matrix):
        values = np.asarray(values)
    shared = [x for x in (indices, values) if isinstance(x, np.ndarray) and np._np._fp_overlaps(x, self, True)]
    ind = np.array(indices, dtype=np.intp).ravel()
    n = self.size
    if ind.size and not n:
        raise IndexError("cannot replace elements of an empty array")
    v = (values.astype(self.dtype) if isinstance(values, np.ndarray) else np.array(values, dtype=self.dtype)).ravel()
    if not v.size or not ind.size:
        return None
    err = None
    if mode == "raise":
        bad = np.flatnonzero((ind < -n) | (ind >= n))
        if bad.size:
            err = IndexError("index %d is out of bounds for axis 0 with size %d" % (ind[bad[0]], n))
            if shared or not self.flags.c_contiguous:
                raise err  # (NumPy writes into a copy then)
            ind = ind[:bad[0]]
    else:
        ind = ind % n if mode == "wrap" else np.clip(ind, 0, n - 1)
    if v.size != 1:
        v = v[np.arange(ind.size) % v.size]
    if self.flags.c_contiguous:
        self.reshape(-1)[ind] = v
    else:
        flat = self.flatten()
        flat[ind] = v
        self[...] = flat.reshape(self.shape)
    if err is not None:
        raise err


def put(a, ind, v, mode="raise"):
    if isinstance(a, np.generic):
        a = np.array(a)  # (a scalar's own put writes into a copy of it)
    elif isinstance(a, np.matrix):
        a = np.asarray(a)
    if not isinstance(a, np.ndarray):
        raise TypeError("argument 1 must be numpy.ndarray, not %s" % type(a))
    return a.put(ind, v, mode)


def put_along_axis(arr, indices, values, axis):
    if axis is None:
        arr = np.asarray(arr)
        if indices.ndim != 1:
            raise ValueError("when axis=None, `indices` must have a single dimension.")
        at = np._make_along_axis_idx((arr.size,), indices, 0)
        # (NumPy writes through np.array(arr.flat): the array itself when it is C-contiguous, else a read-only copy)
        if not arr.flags.c_contiguous:
            raise ValueError("assignment destination is read-only")
        arr.reshape(-1)[at] = values
    else:
        axis = _index(axis, arr.ndim)
        arr[np._make_along_axis_idx(arr.shape, indices, axis)] = values


# ---- splitting: NumPy 2.5.1's own (numpy/lib/_shape_base_impl.py, BSD-3-Clause, see NOTICE.md)

def array_split(ary, indices_or_sections, axis=0):
    a, cuts = np.asarray(ary), np._scalar_arg(indices_or_sections)
    total, axis = a.shape[axis], _as_index(axis)
    try:
        points = [0] + list(cuts) + [total]
    except TypeError:
        sections = _int(cuts)
        if sections <= 0:
            raise ValueError("number sections must be larger than 0.") from None
        each, extra = np._builtins.divmod(total, sections)
        points = [k * each + np._builtins.min(k, extra) for k in range(sections + 1)]
    before = (slice(None),) * (axis % a.ndim)
    return [a[before + (slice(i, j),)] for i, j in zip(points, points[1:])]


def split(ary, indices_or_sections, axis=0):
    a, cuts = np.asarray(ary), np._scalar_arg(indices_or_sections)
    try:
        len(cuts)
    except TypeError:
        if a.shape[axis] % cuts:
            raise ValueError("array split does not result in an equal division") from None
    return array_split(a, cuts, axis)


def _split_from(name, least, axis):
    def f(ary, indices_or_sections):
        a = np.asarray(ary)
        if a.ndim < least:
            raise ValueError("%s only works on arrays of %d or more dimensions" % (name, least))
        return split(a, indices_or_sections, axis if a.ndim > 1 else 0)
    f.__name__ = f.__qualname__ = name
    return f


hsplit = _split_from("hsplit", 1, 1)
vsplit = _split_from("vsplit", 2, 0)
dsplit = _split_from("dsplit", 3, 2)


# ---- the sorts with kind=, order= or descending=, and the partitions

def _sort_order(kind, order, stable, descending):
    # (kind by its first letter, not beside stable= or descending=; no order= without fields)
    if descending is np._NoValue:
        descending = None
    if kind is not None:
        if isinstance(kind, bytes):
            kind = kind.decode("latin-1")
        if not isinstance(kind, str):
            raise TypeError("sort kind must be str, not %s" % type(kind).__name__)
        if kind[:1].lower() not in ("q", "h", "m", "s"):
            raise ValueError("sort kind must be one of 'quick', 'heap', or 'stable' (got %r)" % kind)
        if stable is not None or descending is not None:
            raise ValueError("`kind` and keyword parameters can't be provided at the same time. Use only one of them.")
    if order is not None:
        raise ValueError("Cannot specify order when the array has no fields.")
    return np._stable(kind, stable), np._builtins.bool(descending)


def _sorted(a, axis, kind, order, stable, descending, arg):
    stable, down = _sort_order(kind, order, stable, descending)
    if not down:
        return (np._np.argsort if arg else np._np.sort)(a, axis, stable)
    if a.dtype.kind == "O":
        raise TypeError("no current %s function meets the requirements" % ("argsort" if arg else "sort"))
    if axis is None:
        a, axis = a.ravel(), 0
    axis = _index(axis if arg else _as_index(axis), a.ndim)
    # (downwards: the stable order of the reversed array, read backwards, so that equal values keep their order; the
    # NaNs last all the same, a complex number's by the part that is one)
    m = np.moveaxis(a, axis, -1)
    at = m.shape[-1] - 1 - np._np.argsort(m[..., ::-1], -1, True)[..., ::-1]
    if a.dtype.kind in "fc":
        v = np.take_along_axis(m, at, -1)
        nan = np.isnan(v) if a.dtype.kind == "f" else np.isnan(v.real) * 2 + np.isnan(v.imag)
        if nan.any():
            at = np.take_along_axis(at, np._np.argsort(nan, -1, True), -1)
    if arg:
        return np.array(np.moveaxis(at, -1, axis), order="C")
    # (a new array laid out as a is)
    order = np._iter_order(a.ndim, [a.strides])[::-1]
    r = np.moveaxis(np.take_along_axis(m, at, -1), -1, axis)
    return np.array(r.transpose(order), order="C").transpose([order.index(k) for k in range(a.ndim)])


def _select(self, kth, axis, kind, order, arg):
    # (the arguments in the order NumPy reads them: the axis, the kind, order=, then the places, each within the axis)
    if axis is not None or not arg:
        if isinstance(axis, np.bool_) or arg and isinstance(axis, np._builtins.bool):
            raise TypeError("an integer is required for the axis" if arg else "'numpy.bool' object cannot be interpreted as an integer")
        if isinstance(axis, np._builtins.float) and not arg:
            raise TypeError("integer argument expected, got float")
        axis = _as_index(axis)
    if isinstance(kind, bytes):
        kind = kind.decode("latin-1")
    if not isinstance(kind, str):
        raise TypeError("select kind must be str, not %s" % type(kind).__name__)
    if kind != "introselect":
        raise ValueError("select kind must be 'introselect' (got %r)" % kind)
    if order is not None:
        raise ValueError("Cannot specify order when the array has no fields.")
    if type(kth) is _int and 2**63 <= kth < 2**64:
        kth -= 2**64  # (a uint64 to NumPy, read as intp)
    k = np.asarray(kth)
    if k.ndim > 1:
        raise ValueError("setting an array element with a sequence. The requested array would exceed the maximum number "
                         "of dimension of 1.")
    a = self
    if arg and (axis is None or not a.ndim):
        a, axis = a.ravel(), 0 if axis is None else axis
    axis = _index(axis, a.ndim)
    if not arg and not a.flags.writeable:
        raise ValueError("partition array is read-only")
    if k.dtype.kind == "b":
        raise ValueError("Booleans unacceptable as partition index")
    if k.dtype.kind not in "iu":
        raise TypeError("Partition index must be integer")
    n = a.shape[axis]
    for x in k.ravel().tolist():
        x = x + n if x < 0 else x
        if a.size and not 0 <= x < n:
            raise ValueError("kth(=%d) out of bounds (%d)" % (x, n))
    return a, axis, k.size or a.dtype.kind in "OU"  # (these NumPy sorts whole, with no place given too)


def _partition(self, kth, axis=-1, kind="introselect", order=None):
    # (sorted, every place has its value, the smaller ones before it and the larger after it)
    a, axis, some = _select(self, kth, axis, kind, order, False)
    if some:
        a[...] = np._np.sort(a, axis, True)


def _argpartition(self, kth, axis=-1, kind="introselect", order=None):
    a, axis, some = _select(self, kth, axis, kind, order, True)
    if some:
        return np._np.argsort(a, axis, True)
    return np.arange(a.shape[axis]).reshape([-1 if d == axis else 1 for d in range(a.ndim)]) + np.zeros(a.shape, np.intp)


def partition(a, kth, axis=-1, kind="introselect", order=None):
    a = np.array(a, copy=True, order="K") if axis is not None else np.asarray(a).flatten()
    a.partition(kth, -1 if axis is None else axis, kind, order)
    return a


def argpartition(a, kth, axis=-1, kind="introselect", order=None):
    return np.asarray(a).argpartition(kth, axis, kind, order)


# ---- choose, and unique's four forms of the array API standard

def choose(a, choices, out=None, mode="raise"):
    # (a row of a matrix of choices has two dimensions)
    return _choose(a, choices._a[:, None] if isinstance(choices, np._matrix_type) else choices, out, mode)


def _choose(a, choices, out, mode):
    if isinstance(choices, (dict, set, frozenset)):
        raise TypeError("dict is not a sequence" if isinstance(choices, dict) else "%r object does not support indexing" % type(choices).__name__)
    iter(choices), len(choices)  # (NumPy's errors for a number, an array of no dimensions and an iterator)
    # (the choices of an array are parts of it, an element of objects too, and keep its type, byte order and width)
    to = choices.dtype if isinstance(choices, np.ndarray) else None
    choices = list(choices) if to is None else [choices[j, ...] for j in range(len(choices))]
    if not choices:
        raise ValueError("0-length sequence.")
    a = np.asarray(a)
    if not np.can_cast(a.dtype, np.intp, "safe"):
        raise TypeError("Cannot cast %s from %r to dtype('int64') according to the rule 'safe'" % ("array data" if a.ndim else "scalar", a.dtype))
    # (a Python number takes the type of the arrays beside it)
    weak = [type(x) in (_int, np._builtins.float, complex) for x in choices]
    choices = [x if w else np.asarray(x) for x, w in zip(choices, weak)]
    kinds = {x.dtype for x, w in zip(choices, weak) if not w}
    if to is None:
        to = kinds.pop() if len(kinds) == 1 and not np._builtins.any(weak) else np.result_type(*choices)
        if to.byteorder == ">":
            to = to.newbyteorder("=")
    choices = [np.asarray(x).astype(to) for x in choices]
    shape = np.broadcast_shapes(*[x.shape for x in choices], a.shape)
    mode, n = _clipmode(mode), len(choices)
    if out is not None:
        if not isinstance(out, np.ndarray):
            raise TypeError("output must be an array")
        if out.shape != shape:
            raise TypeError("choose: invalid shape for output array.")
        if not out.flags.writeable:
            raise ValueError("output array is read-only")
    k = np.broadcast_to(a.astype(np.intp), shape)
    if mode == "raise":
        if ((k < 0) | (k >= n)).any():
            raise ValueError("invalid entry in choice array")
    else:
        k = k % n if mode == "wrap" else np.clip(k, 0, n - 1)
    r = np.broadcast_to(choices[0], shape)
    for j in range(1, n):
        r = np._np.where3(k == j, np.broadcast_to(choices[j], shape), r)
    r = np.ascontiguousarray(r).reshape(shape).astype(to)
    if out is not None:
        out[...] = r.astype(out.dtype)
        return out
    return r if shape else r[()]


_choose = np._keeps_matrix(_choose, first=True)
_results = {}


def _result(name, *fields):
    t = _results.get(name)
    if t is None:
        from collections import namedtuple
        t = _results[name] = namedtuple("Unique%sResult" % name, fields)
        t.__module__ = "numpy.lib._arraysetops_impl"
    return t


def unique_all(x):
    return _result("All", "values", "indices", "inverse_indices", "counts")(*np.unique(x, True, True, True, equal_nan=False))


def unique_counts(x):
    return _result("Counts", "values", "counts")(*np.unique(x, return_counts=True, equal_nan=False))


def unique_inverse(x):
    return _result("Inverse", "values", "inverse_indices")(*np.unique(x, return_inverse=True, equal_nan=False))


def unique_values(x):
    return np.unique(x, equal_nan=False)


for _n in ("argpartition", "array_split", "choose", "dsplit", "hsplit", "partition", "put", "put_along_axis", "split", "unique_all", "unique_counts",
           "unique_inverse", "unique_values", "vsplit"):
    _f = globals()[_n]
    _f.__module__ = "numpy"
    if _n[:3] not in ("cho", "put", "uni"):
        globals()[_n] = np._keeps_matrix(_f, first=True)
del _n, _f


def _reduceat(uf, a, indices, axis, dtype, out):
    """ufunc.reduceat: at each index i of indices, the reduction from there to the next index, or the element alone
    where the next one is no larger"""
    name = uf.__name__
    if uf.nin != 2:
        raise ValueError("reduceat only supported for binary functions")
    r = np._method_override(uf, "reduceat", (a, indices), (("axis", axis), ("dtype", dtype), ("out", out)))
    if r is not np._NOOVR:
        return r
    given, a = a, np.asarray(a)
    operand = a
    if np.ndim(indices) == 0:
        raise ValueError("object of too small depth for desired array")
    ind = indices if isinstance(indices, np.ndarray) else np.asarray(indices, dtype=np.int64)
    if ind.ndim > 1:
        raise ValueError("object too deep for desired array")
    if ind.dtype.kind not in "iub" or ind.dtype == np.uint64:
        raise TypeError(f"Cannot cast array data from {ind.dtype!r} to dtype('int64') according to the rule 'safe'")
    ind, ind_stride = [int(i) for i in ind], ind.strides[0]
    if a.ndim == 0:
        raise TypeError("cannot reduceat on a scalar")
    axis = 0 if axis is np._omitted else axis
    axes = np._reduce_axes(a, axis)
    if len(axes) != 1:
        raise ValueError("reduceat does not allow multiple axes")
    axis = axes[0]
    dtype = None if dtype is np._omitted else dtype
    if dtype is not None:
        np._general_dtype(dtype)
    out = None if out is np._omitted or out is None or out is Ellipsis else np._one_out(out)
    n = a.shape[axis]
    for i in ind:
        if not 0 <= i < n:
            raise IndexError(f"index {i} out-of-bounds in {name}.reduceat [0, {n})")
    a = np.moveaxis(a, axis, 0)
    shape = (len(ind),) + a.shape[1:]
    want = shape[1:axis + 1] + shape[:1] + shape[axis + 1:]
    # (out may be larger where the operand has one element or one section is asked for: the sums are repeated along the
    # one, only the first place is written along the other, as NumPy's iterator does)
    if out is not None and (out.ndim != len(want) or any([m != k and k != 1 for m, k in zip(out.shape, want)])):
        raise ValueError("provided out is the wrong size for the reduction." if out.ndim == len(want) else
                         f"output parameter for reduction operation {name} has the wrong number of dimensions: "
                         f"Found {out.ndim} but expected {len(want)}")
    # (the loop is that of accumulate: asked with an empty operand)
    none = np.empty((0,), a.dtype)
    if uf._op in np._BOOL_OUT and uf._op[:8] != "logical_" and a.dtype.kind == "O" and dtype is None:
        raise np._UFuncTypeError("ufunc '%s' did not contain a loop with signature matching types (<class 'numpy.dtypes.BoolDType'>, "
                                 "<class 'numpy.dtypes.ObjectDType'>, <class 'numpy.dtypes.BoolDType'>) -> None" % name)
    if a.dtype.kind == "U":
        try:
            uf.accumulate(none, 0, dtype)
        except TypeError as e:
            raise TypeError(str(e).replace(".accumulate", ".reduceat")) from None
    if out is None:
        loop = uf.accumulate(none, 0, dtype).dtype
    elif dtype is None and uf._op in ("logical_or", "logical_and", "logical_xor"):
        loop = np.dtype("O" if "O" in (a.dtype.char, out.dtype.char) else "?")
    else:
        loop = dtype if dtype is not None else uf._acc_loop(out.dtype, a.dtype)
        uf.accumulate(none, 0, loop, np.empty((0,), out.dtype))
        loop = uf.accumulate(none, 0, loop).dtype
    if out is not None and out.shape[axis] > len(ind) and loop.kind == "b" and out.dtype.kind != "b":
        # (NumPy turns what stands in the places after the first into 0 and 1)
        raise NotImplementedError(f"{name}.reduceat with an out longer than its one section is only supported for an out of booleans")
    ends = [j if j > i else i + 1 for i, j in zip(ind, ind[1:] + [n])]
    # (the result's axes lie in memory as NumPy's iterator orders them: the operand's strides decide, but for the axis
    # of the sections, over which only the indices move)
    order = np._iter_axes([0 if k == axis else m for k, m in enumerate(operand.strides)],
                          [ind_stride if k == axis else 0 for k in range(operand.ndim)]) if a.ndim > 1 else [0]
    a = a.astype(loop) if a.dtype != loop else a

    def compute():
        res = _sections(uf, a, ind, ends, loop, [k - (k > axis) for k in order if k != axis])
        if not (isinstance(res, np.ndarray) and res.ndim > 1):
            return res
        return np.ascontiguousarray(np.moveaxis(res, 0, axis).transpose(order)).transpose(np.argsort(order))
    held = ()
    if np._fp_watch and uf._op not in np._FP_QUIET and loop.kind in "fciu":
        res, held = np._np._fp_catch(compute)
        if loop.kind in "fc" and uf._op == "add" and not np.isfinite(res).all():
            # (the errors met on the way to a sum that is no finite number)
            _, held = np._np._fp_catch(lambda: [uf.reduce(a[i:j], 0, loop) for i, j in zip(ind, ends) if j - i > 1])
    else:
        res = compute()
    if out is None:
        res = np._reduction_result(given, res, None)
    else:
        to = np.moveaxis(out, axis, 0)[:len(ind)]
        np._store(to, np.broadcast_to(np.moveaxis(res, axis, 0), to.shape), "reduceat")
        res = out
    if held:
        np._np._fp_say([(k, "reduceat") for k, _ in held])
    return res


def _sections(uf, a, ind, ends, loop, order=()):
    # (reduceat along a's first axis, in the loop's type; order the axes in the iterator's order, for the calls of a
    # loop of objects)
    if loop.kind == "O":
        return np.moveaxis(np._np.obj_sections(uf._op, np.moveaxis(a, 0, -1), ind, ends, order), -1, 0)
    if uf._op == "add" and loop.kind in "fc":
        return np.moveaxis(np._np.sum_sections(np.ascontiguousarray(np.moveaxis(a, 0, -1)), ind, ends), -1, 0)
    res = a[ind]
    longest = max([j - i for i, j in zip(ind, ends)], default=1)
    single = uf._op == "multiply" and loop == np.complex64
    if single or longest <= max(8, len(ind)):
        # (step by step for all sections at once)
        at, end = np.array(ind, dtype=np.int64), np.array(ends, dtype=np.int64)
        for k in range(1, longest):
            here = np.flatnonzero(at + k < end)
            x, y = res[here], a[at[here] + k]
            if single:
                # (a reduction rounds each part's products to float32, which a call of multiply doesn't)
                re, im = x.real * y.real - x.imag * y.imag, x.real * y.imag + x.imag * y.real
                x.real, x.imag = re, im
                res[here] = x
            else:
                res[here] = uf(x, y)
    else:
        for k, (i, j) in enumerate(zip(ind, ends)):
            if j - i > 1:
                res[k] = uf.reduce(a[i:j], 0, loop)
    return res
