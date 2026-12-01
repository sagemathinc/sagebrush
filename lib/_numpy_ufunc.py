"""numpy's ufunc methods that few programs use, loaded the first time one is called (not by numpy's import, so not in
the start's bundle): ufunc.reduceat, and ufunc.reduce's masked or empty reductions of the ufuncs without a runtime
reduction of their own (gcd, the bitwise and logical ones, hypot ...)."""

import numpy as np

# (each ufunc's identity, as NumPy's reduce starts from it: a where= mask's or an empty reduction's result; the others
# have none, and those reductions need initial=)
_IDENTITY = {"add": 0, "multiply": 1, "gcd": 0, "bitwise_or": 0, "bitwise_xor": 0, "bitwise_and": -1,
             "logical_or": False, "logical_and": True, "logical_xor": False, "hypot": 0}
# (the ufuncs NumPy marks reorderable, which alone reduce over several axes at once: lcm not among them)
_REORDERABLE = {"add", "multiply", "maximum", "minimum", "fmax", "fmin", "hypot", "gcd", "bitwise_and", "bitwise_or",
                "bitwise_xor", "logical_and", "logical_or", "logical_xor", "logaddexp", "logaddexp2"}


def reduce(uf, a, axis, dt, keepdims, initial, where):
    """uf.reduce(a, axis) with a where= mask or over an empty axis, as NumPy's: from initial or the ufunc's identity
    (refused in NumPy's words without either), each element the mask keeps taken in order, in dt (the loop's dtype if
    None)"""
    m = None if where is True else np._where_mask(a, where, axis)
    start = initial if initial is not None else _IDENTITY.get(uf._op)
    if start is None and m is not None:
        raise ValueError("reduction operation '%s' does not have an identity, so to use a where mask one has to "
                         "specify 'initial'" % uf.__name__)
    # (the reduced axes, a tuple or none (a 0-d operand's) too, as one leading axis: none is one of length 1)
    axes = np._reduce_axes(a, axis)
    if len(axes) > 1 and uf._op not in _REORDERABLE:
        raise ValueError("reduction operation '%s' is not reorderable, so at most one axis may be specified" % uf.__name__)
    shape = a.shape
    keep = tuple(1 if i in axes else d for i, d in enumerate(shape))
    rest = tuple(d for i, d in enumerate(shape) if i not in axes)
    n = 1
    for i in axes:
        n *= shape[i]
    if axes:
        a = np.moveaxis(a, axes, tuple(range(len(axes))))
        m = None if m is None else np.moveaxis(m, axes, tuple(range(len(axes))))
    a = a.reshape((n,) + rest)
    m = None if m is None else m.reshape((n,) + rest)
    if a.shape[0] == 0 and start is None:
        raise ValueError("zero-size array to reduction operation %s which has no identity" % uf.__name__)
    if dt is None:
        # (add's and multiply's promote small ints, as their reductions do; another's is the loop for two of a's dtype)
        dt = (np.asarray(uf.reduce(a.ravel()[:0])).dtype if uf._op in ("add", "multiply")
              else uf._acc_loop(a.dtype, a.dtype))
    if start is None:
        acc, first = a[0].astype(dt), 1
    else:
        # (the start converted to dt as NumPy converts it: bitwise_and's -1 is 255 in uint8; but an integer initial=
        # outside an integer dt's range NumPy's OverflowError)
        if initial is not None and dt.kind in "iu" and isinstance(initial, (int, np.integer)) and not isinstance(initial, bool):
            info = np.iinfo(dt)
            if not info.min <= int(initial) <= info.max:
                raise OverflowError("Python integer %d out of bounds for %s" % (int(initial), dt.name))
        acc, first = np.broadcast_to(np.asarray(start).astype(dt), a.shape[1:]).copy(), 0
    for i in range(first, a.shape[0]):
        if m is None:
            acc = np.asarray(uf(acc, a[i]))
        else:
            uf(acc, a[i], out=acc, where=m[i])
    if keepdims:
        acc = acc.reshape(keep)
    return acc[()] if acc.ndim == 0 else acc


def reduceat(uf, array, indices, axis, dtype, out):
    """uf.reduceat: the reduction over each slice indices[i]:indices[i+1] along axis (the last one to the end; an index
    not below the next one gives its own element), as NumPy's loop makes it"""
    if uf.nin != 2:
        raise ValueError("reduceat only supported for binary functions")
    a = np.asarray(array)
    if a.ndim == 0:
        raise TypeError("cannot reduceat on a scalar")
    if isinstance(indices, np.ndarray) and not np._cast_rule(indices.dtype, np.dtype("int64"), "safe"):
        # (an index array is converted under 'safe', as NumPy's; a list by its values)
        raise TypeError("Cannot cast array data from %r to dtype('int64') according to the rule 'safe'" % (indices.dtype,))
    idx = np.asarray(indices)
    if idx.ndim == 0:
        raise ValueError("object of too small depth for desired array")
    if idx.ndim > 1:
        raise ValueError("setting an array element with a sequence. The requested array would exceed the maximum "
                         "number of dimension of 1.")
    ax = np._normalize_axis_index(axis, a.ndim)
    n = a.shape[ax]
    if out is not None:
        out = np._one_out(out)
        if dtype is None:
            # (into out, the loop NumPy resolves for out's dtype and the input's: divide's of two ints float64, its
            # result cast into out; none, bitwise_or's into a float out, its TypeError)
            dtype = uf._acc_loop(out.dtype, a.dtype)
    idx = [int(i) for i in idx.tolist()]
    for i in idx:
        if not 0 <= i < n:
            raise IndexError("index %d out-of-bounds in %s.reduceat [0, %d)" % (i, uf.__name__, n))

    def seg(i, j):
        key = [slice(None)] * a.ndim
        key[ax] = slice(i, j)
        return a[tuple(key)]
    if dtype is None:
        # (the reduction's loop, resolved from the dtypes, an empty input's too: add and multiply's promote small ints,
        # as reduce's; another's is accumulate's, its TypeError where it has none)
        try:
            dtype = np.asarray(uf.reduce(seg(0, 1 if n else 0), axis=ax)).dtype
        except ValueError:
            dtype = a.dtype
        if uf._op not in ("add", "multiply"):
            dtype = uf._acc_loop(a.dtype, a.dtype)
    else:
        dtype = uf._loop(dtype)
        if a.dtype != dtype and uf._op not in np._BOOL_OUT:
            a = a.astype(dtype)  # (the input cast to dtype first, as the reduction's own conversion: 1.6 is 1 in int64)

    def red(i, j):
        # (as NumPy's loop: a sum is the first element plus the pairwise sum of the rest, each lane's in its own
        # element order, a reversed view's too; another reduction element after element, its accumulation's last)
        if uf._op == "add" and j - i > 1:
            rest = np.ascontiguousarray(np.moveaxis(seg(i + 1, j), ax, -1))
            s = np.sum(rest, axis=-1, dtype=dtype, keepdims=True)
            if s.dtype.kind == "f":
                # (the pairwise sum starts from -0.0, np.sum from its identity 0.0: they differ only where every
                # element is -0.0)
                s = np.where(np.all((rest == 0) & np.signbit(rest), axis=-1, keepdims=True), s.dtype.type(-0.0), s)
            return np.add(seg(i, i + 1), np.moveaxis(s, -1, ax), dtype=dtype)
        return np.take(uf.accumulate(seg(i, j), ax, dtype), [-1], axis=ax)
    parts = [red(i, idx[k + 1] if k + 1 < len(idx) and idx[k + 1] > i else i + 1 if k + 1 < len(idx) else n)
             for k, i in enumerate(idx)]
    if parts:
        r = np.concatenate(parts, axis=ax)
    else:
        shape = list(a.shape)
        shape[ax] = 0
        r = np.zeros(shape, dtype)
    if out is not None:
        tgt = out
        if out.shape != r.shape and out.ndim == a.ndim and all(
                d == e or (i == ax and len(idx) == 1) or (i != ax and e == 1)
                for i, (d, e) in enumerate(zip(out.shape, r.shape))):
            # (NumPy's loop: the input's other axes of length 1 broadcast to out's, of length 0 too; a single index
            # along out's axis too, but only out's first element there is written, none for an empty out)
            key = [slice(None)] * out.ndim
            key[ax] = slice(0, 1 if len(idx) == 1 else None)
            tgt = out[tuple(key)]
        elif out.shape != r.shape:
            st = np._shape_text
            if a.ndim != 1 or out.ndim > 1:
                raise NotImplementedError("%s.reduceat into an out of another shape: NumPy's refusal not supported yet" % uf.__name__)
            if out.ndim == 1 and out.shape[0] < len(idx):
                raise ValueError("non-broadcastable output operand with shape %s [remapped to %s] doesn't match the "
                                 "broadcast shape %s" % (st(out.shape), st(out.shape), st(r.shape)))
            raise ValueError("operands could not be broadcast together with remapped shapes [original->remapped]: "
                             "%s->%s %s->() %s->%s " % (st(out.shape), st(out.shape), st(a.shape), st(r.shape), st(r.shape)))
        np._store(tgt, r, "reduceat")
        return out
    return r


def clip(a, lo, hi, kw, casting):
    """np.clip's dtype= or sig=/signature=: the loop's one type, each operand cast to it under the casting rule as the
    clip ufunc's (a Python scalar weak, its range checked); a signature of several types NumPy's TypeError"""
    name = ("clip" if hi is not None else "maximum") if lo is not None else "minimum" if hi is not None else "positive"
    # (the signature read as that ufunc's, clip's of three inputs, positive's of one with no bound: its length and
    # refusals NumPy's; dtype=None none)
    dt = kw.get("dtype", np._NoValue)
    kw = {k: tuple(np._TYPECODES.get(t, t) if isinstance(t, str) else t for t in v) if k in ("sig", "signature")
          and isinstance(v, tuple) else v for k, v in kw.items()}  # (a tuple's type codes too, as NumPy's)
    n = {"clip": 3, "positive": 1}.get(name, 2)
    fixed = np.ufunc(name, n)._signature(kw, dt)
    if fixed is None and (dt is None or dt is np._NoValue):
        return [a, lo, hi]
    types = {np._dtype_of(dt)} if fixed is None else {t for t in fixed if t is not None}
    if len(types) != 1:
        raise TypeError("No loop matching the specified signature and casting was found for ufunc %s" % name)
    t = types.pop()
    done = iter(np.ufunc(name, min(n, 2))._admit([x for x in (a, lo, hi) if x is not None], t, casting))
    return [None if x is None else (lambda y, d: y if y.dtype == d else y.astype(d))(*next(done)) for x in (a, lo, hi)]


def cast_ins(where, ins):
    """The inputs (x, y; y None for a unary) whose float32 cast overflowing raises, as NumPy's: every one unmasked; under
    a where= mask a 0-d one's alone (cast before the loop: an array's lanes masked or not, the loop raises none)"""
    if where is not True:
        ins = tuple(x if np.ndim(x) == 0 else 0.0 for x in ins)
    return ins + (None,) * (2 - len(ins))


def overlap(where, out):
    """Whether out and the where= mask share an element, as NumPy's overlap check finds it: for views of one array,
    out's elements flipped (then restored) and the mask watched; True for such an out that isn't bool or writeable"""
    if (where if where.base is None else where.base) is not (out if out.base is None else out.base):
        return False
    if out.dtype.kind != "b" or not out.flags.writeable:
        return True
    before, saved = where.copy(), out.copy()
    try:
        out[...] = ~saved
        return bool((where != before).any())
    finally:
        out[...] = saved
