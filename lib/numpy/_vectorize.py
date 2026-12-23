"""np.vectorize's object (NumPy 2.5.1, numpy/lib/_function_base_impl.py, BSD-3-Clause, see NOTICE.md). numpy imports this
module at the first np.vectorize, so that a start of numpy loads none of its code."""
import re as _re

import numpy as np
from numpy import _builtins, _NoValue, asarray, empty, ndarray

_NAME = r"\w+"
_ARGUMENT = r"\((?:%s(?:,%s)*)?\)" % (_NAME, _NAME)
_ARGUMENTS = "%s(?:,%s)*" % (_ARGUMENT, _ARGUMENT)
_SIGNATURE = "^%s->%s$" % (_ARGUMENTS, _ARGUMENTS)


def _core_dims(signature):
    signature = _re.sub(r"\s+", "", signature)
    if not _re.match(_SIGNATURE, signature):
        raise ValueError("not a valid gufunc signature: %s" % signature)
    return [[tuple(_re.findall(_NAME, arg)) for arg in _re.findall(_ARGUMENT, side)] for side in signature.split("->")]


def _add_sizes(sizes, arg, dims):
    # (the sizes of one argument's core dimensions, its last ones, into sizes)
    if not dims:
        return
    if arg.ndim < len(dims):
        raise ValueError("%d-dimensional argument does not have enough dimensions for all core dimensions %r" % (arg.ndim, dims))
    for dim, size in zip(dims, arg.shape[-len(dims):]):
        if sizes.setdefault(dim, size) != size:
            raise ValueError("inconsistent size for core dimension %r: %r vs %r" % (dim, size, sizes[dim]))


_PLAIN = {int, float, complex, str, _builtins.bool}


def _objects(a):
    # (an argument's elements as Python objects; Python data's as they are)
    if type(a) is not ndarray:
        a = asarray(a, dtype=object)
    return a


def _output(values, shape, dtype):
    # (the results as an object array cast to dtype; plain Python numbers and text, whose cast is the same, at once)
    if dtype == "O" or not _PLAIN.issuperset(map(type, values)):
        out = empty(len(values), dtype=object)
        for i, v in enumerate(values):
            out[i] = v
        out = asarray(out, dtype=dtype)
    else:
        out = asarray(values, dtype=dtype)
    return out if out.shape == shape else out.reshape(shape)


def _results(func, args, otypes):
    # (the function over the arguments' elements as Python objects, as the ufunc NumPy makes of it. A call that is to
    # give several outputs and returns no tuple of that many ends the loop, the rest left None, as NumPy's)
    args = [_objects(a) for a in args]
    shape = args[0].shape
    if _builtins.any([a.shape != shape for a in args]):
        try:
            shape = np.broadcast_shapes(*[a.shape for a in args])
        except ValueError:
            raise ValueError("operands could not be broadcast together with shapes %s " % " ".join(
                "(%s)" % ",".join([str(n) for n in a.shape] + [""] * (a.ndim == 1)) for a in args)) from None
        args = [a if a.shape == shape else np.broadcast_to(a, shape) for a in args]
    flat = [a.ravel().tolist() for a in args]
    if len(otypes) == 1:
        return _output(list(map(func, *flat)), shape, otypes[0])
    outs = [[] for _ in otypes]
    for vals in zip(*flat):
        r = func(*vals)
        if not isinstance(r, tuple) or len(r) != len(otypes):
            rest = [None] * (len(flat[0]) - len(outs[0]))
            outs = [out + rest for out in outs]
            break
        for out, v in zip(outs, r):
            out.append(v)
    return tuple([_output(out, shape, t) for out, t in zip(outs, otypes)])


class vectorize:
    def __init__(self, pyfunc=_NoValue, otypes=None, doc=None, excluded=None, cache=False, signature=None):
        if pyfunc is not _NoValue and not callable(pyfunc):
            raise TypeError("When used as a decorator, only accepts keyword arguments.")
        self.pyfunc = pyfunc
        self.cache = cache
        self.signature = signature
        if hasattr(pyfunc, "__name__"):
            self.__name__ = pyfunc.__name__
        self._doc = doc
        self.__doc__ = pyfunc.__doc__ if doc is None and pyfunc is not _NoValue else doc
        if otypes is None:
            pass
        elif isinstance(otypes, str):
            for char in otypes:
                if char not in np.typecodes["All"]:
                    raise ValueError("Invalid otype specified: %s" % char)
        elif np.iterable(otypes):
            # (a string or bytes dtype keeps only its kind)
            otypes = [d.char if d.char in "SU" else d for d in map(np.dtype, otypes)]
        else:
            raise ValueError("Invalid otype specification")
        self.otypes = otypes
        self.excluded = set() if excluded is None else set(excluded)
        self._in_and_out_core_dims = None if signature is None else _core_dims(signature)

    def __call__(self, *args, **kwargs):
        if self.pyfunc is _NoValue:
            return self._decorate(*args, **kwargs)
        func, excluded = self.pyfunc, self.excluded
        if kwargs or excluded:
            names = [n for n in kwargs if n not in excluded]
            inds = [i for i in range(len(args)) if i not in excluded]
            the_args = list(args)

            def func(*vargs):
                for i, v in zip(inds, vargs):
                    the_args[i] = v
                kwargs.update(zip(names, vargs[len(inds):]))
                return self.pyfunc(*the_args, **kwargs)
            args = [args[i] for i in inds] + [kwargs[n] for n in names]
        if self.signature is not None:
            return self._with_signature(func, args)
        return self._elementwise(func, args) if args else func()

    def _decorate(self, pyfunc):
        self.__name__ = pyfunc.__name__
        self.pyfunc = pyfunc
        self.__doc__ = pyfunc.__doc__ if self._doc is None else self._doc
        return self

    def _elementwise(self, func, args):
        otypes, called = self.otypes, func
        if otypes is None:
            # (the number and types of the outputs from a call with the arguments' first elements, NumPy scalars; the
            # loop calls the function for them again unless cache is true)
            first = [asarray(a) for a in args]
            if _builtins.any(a.size == 0 for a in first):
                raise ValueError("cannot call `vectorize` on size 0 inputs unless `otypes` is set")
            outputs = func(*[a.flat[0] for a in first])
            if self.cache:
                cached = [outputs]

                def called(*vals):
                    return cached.pop() if cached else func(*vals)
            otypes = [asarray(v).dtype.char for v in (outputs if isinstance(outputs, tuple) else (outputs,))]
        return _results(called, args, otypes)

    def _with_signature(self, func, args):
        ins, outs = self._in_and_out_core_dims
        if len(args) != len(ins):
            raise TypeError("wrong number of positional arguments: expected %r, got %r" % (len(ins), len(args)))
        args = [asarray(a) for a in args]
        sizes = {}
        for a, dims in zip(args, ins):
            _add_sizes(sizes, a, dims)
        shape = np.broadcast_shapes(*[a.shape[:a.ndim - len(dims)] for a, dims in zip(args, ins)])
        args = [np.broadcast_to(a, shape + tuple(sizes[d] for d in dims)) for a, dims in zip(args, ins)]
        nout, otypes, outputs = len(outs), self.otypes, None

        def made(results):
            return [empty(shape + tuple(sizes[d] for d in dims), t if t is not None else asarray(r).dtype)
                    for dims, t, r in zip(outs, otypes or [None] * nout, results)]
        for index in np.ndindex(*shape):
            r = func(*[a[index] for a in args])
            n = len(r) if isinstance(r, tuple) else 1
            if n != nout:
                raise ValueError("wrong number of outputs from pyfunc: expected %r, got %r" % (nout, n))
            if nout == 1:
                r = (r,)
            if outputs is None:
                for v, dims in zip(r, outs):
                    _add_sizes(sizes, v, dims)
                outputs = made(r)
            for out, v in zip(outputs, r):
                out[index] = v
        if outputs is None:
            if otypes is None:
                raise ValueError("cannot call `vectorize` on size 0 inputs unless `otypes` is set")
            if _builtins.any(d not in sizes for dims in outs for d in dims):
                raise ValueError("cannot call `vectorize` with a signature including new output dimensions on size 0 inputs")
            outputs = made([None] * nout)
        return outputs[0] if nout == 1 else tuple(outputs)
