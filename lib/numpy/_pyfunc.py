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
        given = f", /, out={None if nout else ()}"
        if nout > 1:
            given = f"[, {', '.join(f'out{i + 1}' for i in range(nout))}], / [, out={(None,) * nout}]"
        self.__doc__ = (f"{self.__name__}({ins}{given}, *, where=True, casting='same_kind', order='K', dtype=None, "
                        "subok=True[, signature])\n\ndynamic ufunc based on a python function")

    def __call__(self, *args, out=_omitted, **kw):
        own, got = self._read(args, out, kw)
        if not own:
            return got
        inputs, outs, where, casting, order, subok, scalar = got
        self._check_signature(kw)
        from numpy import _object_loops
        name, nin, nout, kind = self.__name__, self.nin, self.nout, np._dtype_of(_object)
        xs = _object_loops.operands(name, inputs, inputs, casting)
        for k, o in enumerate(outs):
            if o is not None and not np._can_cast_rule(kind, o.dtype, casting):
                raise np._UFuncTypeError(f"Cannot cast ufunc '{name}' output {f'{nin + k} ' if nout > 1 else ''}from "
                                         f"dtype('O') to {o.dtype!r} with casting rule '{casting}'")
        mask = None if where is True else np.array(np._where_mask(None, False if where is None else where, None), dtype=np.bool_)
        shape = np._float_out_shape([x.shape for x in xs] + [o.shape for o in outs if o is not None], None, mask)
        for o in outs:
            if o is not None and o.shape != shape:
                raise ValueError(f"non-broadcastable output operand with shape {np._shape_text(o.shape)} doesn't match "
                                 f"the broadcast shape {np._shape_text(shape)}")
        if mask is not None and not nout:
            raise ValueError("An iterator operand was flagged as the ARRAYMASK, but no WRITEMASKED operands were given to use the mask")
        if subok and inputs:
            np._ufunc_wrap(inputs)  # (NumPy looks up the hook even when out takes its place)
        # (an output of another dtype is written after the last call)
        got = _np.obj_call(self._op, xs, [
            o if o is None or o.dtype.kind == "O" else np.empty_like(o, _object) for o in outs], nout != 1, name, mask, order)
        for k, o in enumerate(outs):
            if o is not None and o.dtype.kind != "O":
                _object_loops._write(o, got[k], mask, name)
        got = [o if o is not None else np._ufunc_result(self, inputs, r, subok, scalar, k) if inputs else r[()] if scalar and not r.ndim else r
               for k, (r, o) in enumerate(zip(got, outs))]
        return got[0] if nout == 1 else tuple(got)

    def _check_signature(self, kw):
        # (one loop, of objects, whatever types are asked for: they must be types, as many as there are operands)
        if kw.get("dtype") is not None:
            np._general_dtype(kw["dtype"])
            np._dtype_of(kw["dtype"])
        if "signature" not in kw:
            return
        s, n = kw["signature"], self.nin + self.nout
        if not isinstance(s, (str, tuple)):
            raise TypeError("the signature object to ufunc must be a string or a tuple.")
        if len(s) == 1 != n:
            if s[0] is None:
                raise TypeError("a single item type tuple cannot contain None.")
            raise TypeError("Use `dtype` or  fill the tuple with more than one 'None'.")
        if isinstance(s, tuple):
            if len(s) != n:
                raise ValueError(f"a type-tuple must be specified of length {n} for ufunc '{self.__name__}'")
            for t in s:
                if t is not None:
                    np._general_dtype(t)
                    np._dtype_of(t)
            return
        left, arrow, right = s.partition("->")
        if arrow and (len(left), len(right)) != (self.nin, self.nout) or not arrow and (len(s) != 1 or self.nin):
            raise ValueError(f"a type-string for {self.__name__}, {self.nin} typecode(s) before and {self.nout} after the -> sign")
        if _builtins.any(c not in "?bhilqpBHILQPefdgFDGOSUVMmac" for c in left + right):
            raise ValueError("Invalid data-type for array")

    def _one_output(self, method):
        if self.nin != 2:
            raise ValueError(f"{method} only supported for binary functions")
        if self.nout != 1:
            raise ValueError(f"{method} only supported for functions returning a single value")

    def _acc_loop(self, dt1, dt2):
        return np._dtype_of(_object)

    def _reduce(self, a, axis, dtype, out, keepdims, initial, where):
        self._check_signature({"dtype": dtype})
        return np.ufunc._reduce(self, a.astype(_object), axis, None, out, keepdims, initial, where)

    def _accumulate(self, a, axis, dtype, out):
        self._check_signature({"dtype": dtype})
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
        shape = [1] * n
        for d in range(n):
            for i, a in enumerate(arrays):
                m = a.shape[d - n + a.ndim] if d >= n - a.ndim else 1
                if m == 1 or m == shape[d]:
                    continue
                if shape[d] != 1:
                    raise ValueError("shape mismatch: objects cannot be broadcast to a single shape.  Mismatch is between arg "
                                     f"{first} with shape {arrays[first].shape} and arg {i} with shape {a.shape}.")
                shape[d], first = m, i
        self._arrays, self._shape, self._index = arrays, tuple(shape), 0
        self._size = _product(shape)
        self._wide = None

    shape = property(lambda self: self._shape)
    ndim = nd = property(lambda self: len(self._shape))
    size = property(lambda self: self._size)
    numiter = property(lambda self: len(self._arrays))
    index = property(lambda self: self._index)
    iters = property(lambda self: tuple(self._iters()))
    __hash__ = _object.__hash__

    def _iters(self):
        # (the iterators of its own elements, which go on together)
        if self._wide is None:
            self._wide = [_np.flat_of(np.broadcast_to(a, self._shape), a) for a in self._arrays]
        return self._wide

    def reset(self):
        self._index = 0
        for w in self._iters():
            _np.flat_reset(w)

    def __iter__(self):
        return self

    def __next__(self):
        k = self._index
        if k >= self._size:
            raise StopIteration
        wide = self._iters()
        if _builtins.any(w.index >= self._size for w in wide):
            # (NumPy reads what lies past the array's end there)
            raise ValueError("an iterator of this broadcast, one of its iters, was moved on to its end: use reset()")
        self._index = k + 1
        return tuple([next(w) for w in wide])


def _product(shape):
    n = 1
    for m in shape:
        n *= m
    return n


broadcast.__module__ = "numpy"
