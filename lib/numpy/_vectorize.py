"""The loop of np.vectorize over its arguments' elements (NumPy 2.5.1, numpy/lib/_function_base_impl.py, BSD-3-Clause, see
NOTICE.md). numpy imports this module at the first call of a vectorize, so that a start of numpy loads none of its code."""
import math as _math

import numpy as np
from numpy import _builtins, _np, asarray, empty, ndarray

# (the codes of a call's outputs: of the types an array of one always has)
_CHARS = {float: "d", str: "U", _builtins.bool: "?", np.float64: "d", np.int64: "l"}
_PLAIN = {int, float, complex, str, _builtins.bool}


def _output(values, shape, dtype, axes):
    # (the results as an object array cast to dtype; plain Python numbers and text, whose cast is the same, at once)
    if dtype == "O" or not _PLAIN.issuperset(map(type, values)):
        out = empty(len(values), dtype=object)
        for i, v in enumerate(values):
            out[i] = v
        out = asarray(out, dtype=dtype)
    else:
        out = asarray(values, dtype=dtype)
    if axes is not None:
        out = out.reshape([shape[i] for i in axes])
        return asarray(_np._own(out.transpose(sorted(range(len(axes)), key=axes.__getitem__)), True), dtype=dtype)
    return out if len(shape) == 1 else _np._own(out.reshape(shape), True)


def _axes(arrays, shape):
    # (the axes from the outermost to the innermost as NumPy's iterator orders them, by the operands' strides
    # (npyiter_find_best_axis_ordering, numpy/_core/src/multiarray/nditer_constr.c), or None for C order)
    n = len(shape)
    strides = [[0] * (n - a.ndim) + [0 if m == 1 else _builtins.abs(s) for m, s in zip(a.shape, a.strides if o else _copied(a))]
               for a, o in arrays]
    order = []
    for j in range(n - 1, -1, -1):
        at = len(order)
        for i in range(len(order) - 1, -1, -1):
            ambiguous, swap = True, False
            for s in strides:
                if s[j] and s[order[i]]:
                    if s[order[i]] <= s[j]:
                        swap = False
                    elif ambiguous:
                        swap = True
                    ambiguous = False
            if not ambiguous:
                if not swap:
                    break
                at = i
        order.insert(at, j)
    order.reverse()
    return None if order == list(range(n)) else order


def _copied(a):
    # (the strides of a copy as objects, laid out in the array's own order: by its strides, 0 along a broadcast axis)
    if a.flags.c_contiguous:
        return a.strides
    out, size = [0] * a.ndim, 1
    for i in sorted(range(a.ndim), key=lambda i: (_builtins.abs(a.strides[i]), -i)):
        out[i], size = size, size * a.shape[i]
    return out


def _array(a, dtype=None):
    try:
        return asarray(a, dtype)
    except NotImplementedError:
        # (a pandas column of text and the like, from its values)
        from numpy._creation import pandas_values
        v = pandas_values(a)
        if v is None:
            if type(a).__module__ != "pandas":
                raise
            v = asarray(a)
        return asarray(v, dtype)


def _results(func, args, otypes):
    # (the function over the arguments' elements as Python objects, as the ufunc NumPy makes of it. A call that is to
    # give several outputs and returns no tuple of that many ends the loop, the rest left None, as NumPy's)
    given = args
    args = [a if type(a) is ndarray or type(a) is int or type(a) is float else _array(a, object) for a in args]
    arrays = [a for a in args if type(a) is ndarray]
    shape, axes = arrays[0].shape if arrays else (), None
    if _builtins.any([a.shape != shape for a in arrays]):
        try:
            shape = np.broadcast_shapes(*[a.shape for a in arrays])
        except ValueError:
            raise ValueError("operands could not be broadcast together with shapes %s " % " ".join(
                "(%s)" % ",".join([str(n) for n in a.shape] + [""] * (a.ndim == 1)) if type(a) is ndarray else "()"
                for a in args)) from None
    if len(shape) > 1 and not _builtins.all([a.flags.c_contiguous for a in arrays]):
        axes = _axes([(a, a is g and a.dtype == "O") for a, g in zip(args, given) if type(a) is ndarray], shape)
    size = _math.prod(shape)
    flat = []
    for a in args:
        if type(a) is not ndarray:
            flat.append([a] * size)
        elif a.ndim == 0:
            flat.append([a.item()] * size)
        else:
            if a.shape != shape:
                a = np.broadcast_to(a, shape)
            flat.append((a if axes is None else a.transpose(axes)).ravel().tolist())
    if len(otypes) == 1:
        if len(flat) == 1:
            values = [func(x) for x in flat[0]]
        elif len(flat) == 2:
            values = [func(x, y) for x, y in zip(*flat)]
        else:
            values = [func(*vals) for vals in zip(*flat)]
        return _output(values, shape, otypes[0], axes)
    outs, done = [[] for _ in otypes], 0
    for vals in zip(*flat):
        r = func(*vals)
        if not isinstance(r, tuple) or len(r) != len(otypes):
            if r is None and not otypes:
                continue
            outs = [out + [None] * (size - done) for out in outs]
            break
        done += 1
        for out, v in zip(outs, r):
            out.append(v)
    return tuple([_output(out, shape, t, axes) for out, t in zip(outs, otypes)])


def elementwise(func, args, otypes, cache):
    called = func
    if otypes is None:
        # (the number and types of the outputs from a call with the arguments' first elements, NumPy scalars; the
        # loop calls the function for them again unless cache is true)
        first = [_array(a) for a in args]
        if _builtins.any([a.size == 0 for a in first]):
            raise ValueError("cannot call `vectorize` on size 0 inputs unless `otypes` is set")
        outputs = func(*[a.flat[0] for a in first])
        if cache:
            cached = [outputs]

            def called(*vals):
                return cached.pop() if cached else func(*vals)
        otypes = [_CHARS.get(type(v)) or asarray(v).dtype.char
                  for v in (outputs if isinstance(outputs, tuple) else (outputs,))]
    return _results(called, args, otypes)
