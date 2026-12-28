"""np.frompyfunc, a ufunc made of a Python function, and np.broadcast: loaded by the first use of one of them. After NumPy
2.5.1 (numpy/_core/src/umath/umathmodule.c and multiarray/iterators.c, BSD-3-Clause, see NOTICE.md)."""
import builtins as _builtins
import operator

import numpy as np
from numpy import _more_ufuncs, _np, _omitted

_object = _builtins.object


def frompyfunc(func, /, nin, nout, **kw):
    for k in kw:
        if k != "identity":
            raise TypeError(f"frompyfunc() got an unexpected keyword argument {k!r}")
    nin, nout = operator.index(nin), operator.index(nout)
    if not callable(func):
        raise TypeError("function must be callable")
    if nin < 0 or nout < 0:
        raise ValueError(f"a ufunc can't have {nin} inputs and {nout} outputs")
    if nin + nout > 64:
        raise ValueError("Cannot construct a ufunc with more than 64 operands (requested number were: "
                         f"inputs = {nin} and outputs = {nout})")
    return _PyFunc(func, nin, nout, kw.get("identity", _omitted))


class _PyFunc(_more_ufuncs._Loops):
    """np.frompyfunc's ufunc: one loop, of Python objects, func called with an element of each input"""

    def __init__(self, func, nin, nout, identity):
        name = getattr(func, "__name__", None)
        np.ufunc.__init__(self, f"{name if isinstance(name, str) else '?'} (vectorized)", nin, "frompyfunc")
        # (a function of our own around it: one that can't be hashed is a function too)
        self._op = lambda *x: func(*x)
        self.nout, self._plain, self._one = nout, False, None
        self.identity = None if identity is _omitted else identity
        # (NumPy's: with an identity given, None too, the order of a reduction doesn't matter)
        self._any_order = identity is not _omitted
        self.nargs, self.ntypes, self.signature = nin + nout, 1, None
        self.types = ["O" * nin + "->" + "O" * nout]
        ins = ", ".join(f"x{i + 1}" for i in range(nin)) if nin > 1 else "x" * nin
        outs = "".join(f"[, out{i + 1}" for i in range(nout)) + "]" * _builtins.bool(nout) if nout > 1 else ""
        given = "out=None" if nout == 1 else f"out={(None,) * nout}"
        self.__doc__ = (f"{self.__name__}({ins}{', ' if ins and outs else ''}{outs.replace('[, ', '[', 1) if not ins else outs}"
                        f"{', ' if ins or outs else ''}/, {given}, *, where=True, casting='same_kind', order='K', dtype=None, "
                        "subok=True[, signature])\n\ndynamic ufunc based on a python function")

    def __call__(self, *args, out=_omitted, **kw):
        own, got = self._read(args, out, kw)
        if not own:
            return got
        inputs, outs, where, casting, order, subok, scalar = got
        from numpy import _object_loops
        mask = True if where is True else np.array(np._where_mask(None, False if where is None else where, None), dtype=np.bool_)
        if self.nout == 1 and inputs:
            return _object_loops.call(self, inputs, inputs, outs[0], mask, casting, order, subok, scalar)
        # (several outputs, or none: the function's answers first, each a tuple, then one array of each place)
        if self.nout == 1:
            r = np._object0(self._op())
            answers = [r]
        else:
            n, f = self.nout, self._op

            def each(*x):
                r = f(*x)
                if n and not (isinstance(r, tuple) and len(r) == n):
                    # (NumPy gives None in every output, the function's answer lost)
                    raise TypeError(f"{self.__name__}: the function must return a tuple of its {n} outputs, not "
                                    + (f"one of {len(r)}" if isinstance(r, tuple) else type(r).__name__))
                return r
            if inputs:
                r = _object_loops.call(self, (), inputs, None, mask, casting, order, False, False, op=each)
            else:
                r = np._object0(each())
            answers = [_np.obj_loop(lambda t, k=k: None if t is None else t[k], [r], None, None, "K") for k in range(n)]
        got = []
        for k, (r, o) in enumerate(zip(answers, outs)):
            if o is None:
                if not inputs:
                    got.append(r[()] if scalar else r)
                    continue
                got.append(np._ufunc_result(self, inputs, r, subok, scalar, k))
                continue
            if not np._can_cast_rule(np._dtype_of(_object), o.dtype, casting):
                raise np._UFuncTypeError(f"Cannot cast ufunc '{self.__name__}' output {f'{self.nin + k} ' if self.nout > 1 else ''}from "
                                         f"dtype('O') to {o.dtype!r} with casting rule '{casting}'")
            np._float_out_shape([r.shape], o, None if mask is True else mask)
            _object_loops._write(o, np.broadcast_to(r, o.shape), None if mask is True else mask, self.__name__)
            got.append(o)
        return got[0] if self.nout == 1 else tuple(got)

    def _one_output(self, method):
        if self.nin != 2:
            raise ValueError(f"{method} only supported for binary functions")
        if self.nout != 1:
            raise ValueError(f"{method} only supported for functions returning a single value")

    def _reduce(self, a, axis, dtype, out, keepdims, initial, where):
        return np.ufunc._reduce(self, a.astype(_object), axis, None, out, keepdims, initial, where)

    def _accumulate(self, a, axis, dtype, out):
        return np.ufunc._accumulate(self, a.astype(_object), axis, None, out)

    def reduce(self, *args, **kw):
        self._one_output("reduce")
        return np.ufunc.reduce(self, *args, **kw)

    def accumulate(self, *args, **kw):
        self._one_output("accumulate")
        return np.ufunc.accumulate(self, *args, **kw)

    def reduceat(self, array, *args, **kw):
        self._one_output("reduceat")
        if _np._no_override(array) and not isinstance(array, np._matrix_type):
            array = np.asarray(array).astype(_object)
        return np.ufunc.reduceat(self, array, *args, **kw)

    def at(self, *args, **kw):
        if self.nout != 1:
            raise ValueError("Only single output ufuncs supported at this time")
        return np.ufunc.at(self, *args, **kw)


_PyFunc.__name__ = _PyFunc.__qualname__ = "ufunc"
_PyFunc.__module__ = "numpy"


class broadcast:
    """The arrays given, broadcast against each other: an iterator over the tuples of their elements, C order"""

    def __init__(self, *args, **kw):
        if kw:
            raise ValueError("keyword arguments not accepted.")
        arrays = []
        for a in args:
            arrays += a._arrays if isinstance(a, broadcast) else [np.asarray(a)]
        if len(arrays) > 64:
            raise ValueError("Need at least 0 and at most 64 array objects.")
        n = _builtins.max([a.ndim for a in arrays], default=0)
        shape, first = [1] * n, [0] * n
        for i, a in enumerate(arrays):
            for d, m in enumerate(a.shape, n - a.ndim):
                if shape[d] == 1:
                    shape[d], first[d] = m, i
                elif m != 1 and m != shape[d]:
                    j = first[d]
                    raise ValueError("shape mismatch: objects cannot be broadcast to a single shape.  Mismatch is between arg "
                                     f"{j} with shape {np._shape_text(arrays[j].shape)} and arg {i} with shape "
                                     f"{np._shape_text(a.shape)}.")
        self._arrays, self._shape, self._index = arrays, tuple(shape), 0
        self._size = _product(shape)
        self._wide = None

    shape = property(lambda self: self._shape)
    ndim = nd = property(lambda self: len(self._shape))
    size = property(lambda self: self._size)
    numiter = property(lambda self: len(self._arrays))
    index = property(lambda self: self._index)
    iters = property(lambda self: tuple([np.broadcast_to(a, self._shape).flat for a in self._arrays]))
    __hash__ = _object.__hash__

    def reset(self):
        self._index = 0

    def __iter__(self):
        return self

    def __next__(self):
        k = self._index
        if k >= self._size:
            raise StopIteration
        if self._wide is None:
            self._wide = [np.broadcast_to(a, self._shape).flat for a in self._arrays]
        self._index = k + 1
        return tuple([w[k] for w in self._wide])


def _product(shape):
    n = 1
    for m in shape:
        n *= m
    return n


broadcast.__module__ = "numpy"
