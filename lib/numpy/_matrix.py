"""numpy.matrix, and what numpy's functions do with one: loaded by the first use of np.matrix or np.asmatrix, so that a
program without a matrix doesn't carry it. numpy/__init__.py keeps the test for one (_matrix_type)."""

import numpy
from numpy import (
    _argument, _around0, _builtins, _no_matrix, _stands_for_c, _unmatrix, all, amax, amin, any, argmax, argmin,
    array, asarray, asmatrix, broadcast_to, dot, expand_dims, full, hstack, isscalar, linalg, matmul, mean,
    ndarray, ndim, prod, ptp, std, sum, take, trace, var, vstack)


def _as_matrix(r):
    # NumPy's matrix.__array_finalize__: one dimension is a row, and more than two lose their unit axes.
    if isinstance(r, ndarray):
        if r.ndim > 2:
            shape = [n for n in r.shape if n > 1]
            if len(shape) > 2:
                raise ValueError("shape too large to be a matrix.")
            r = r.reshape([1] * (2 - len(shape)) + shape)
        m = matrix.__new__(matrix)
        m._a = r if r.ndim == 2 else r.reshape(1, -1)
        return m
    if isinstance(r, (list, tuple)):
        items = [_as_matrix(x) for x in r]
        return type(r)(*items) if hasattr(r, "_fields") else type(r)(items)
    return r


def kept(m, r):
    """np.asanyarray of m, or np.array(m, subok=True), where r is what m's array became: m itself, or a matrix of its class"""
    if r is m._a:
        return m
    x, t = _as_matrix(r), type(m)
    if t is not matrix:
        a, x = x._a, matrix.__new__(t)
        x._a = a
        x.__array_finalize__(m)
    return x


class matrix:
    """Two-dimensional array with matrix multiplication for * and matrix powers for **."""

    __array_priority__ = 10.0
    __hash__ = None
    # (ndarray * matrix asks matrix.__rmul__, as for NumPy's subclass, not the multiply ufunc)
    _reflected_first = True

    def __init__(self, data, dtype=None, copy=True):
        if isinstance(data, str):
            # Matrix strings contain numeric literals only. Never evaluate them.
            def number(s):
                if s.strip("+-")[:1].lower() in ("n", "i"):
                    raise ValueError("malformed number in a matrix string: %r" % s)
                try:
                    return int(s)
                except ValueError:
                    return complex(s) if "j" in s.lower() else float(s)
            data = [[number(s) for s in row.replace(",", " ").split()]
                    for row in data.strip().strip("[]").split(";")]
        given, data = data, _unmatrix(data)
        # (an array copied is laid out by rows, one converted, or a matrix's, as it was)
        rows = isinstance(given, ndarray) and (dtype is None or given.dtype == dtype)
        a = array(data, dtype, order="C" if rows else "K") if copy else asarray(data, dtype)
        if a.dtype.kind in "UO":
            raise NotImplementedError("numpy.matrix of strings or objects")
        if a.ndim > 2 and not isinstance(data, ndarray):
            raise ValueError("matrix must be 2-dimensional")
        r = _as_matrix(a)._a
        # (a view of the array given, or of the one made of other data, as NumPy's; a copy or a conversion of an array is
        # the matrix's own)
        own = isinstance(data, ndarray) and a is not data
        if own:
            self._a = r if r is a else numpy._np._own(r, True)
        else:
            self._a = r if given is not data else numpy._np._over(r.view(), a)
        if type(self) is not matrix:
            # (as NumPy makes it: of nothing, or a view of the array, and its copy of that view)
            if own and given is data:
                given = matrix.__new__(type(self))
                given._a = data
                given.__array_finalize__(data)
            self.__array_finalize__(given if isinstance(given, (ndarray, matrix)) else None)

    # (NumPy's pickle of one, which names the class and has the elements as an ndarray's: numpy._core.multiarray)
    def __reduce__(self):
        from numpy._core.multiarray import _array_state, _reconstruct
        return _reconstruct, (type(self), (0,), b"b"), _array_state(self._a)

    def __reduce_ex__(self, protocol):
        return self.__reduce__()

    def __setstate__(self, state):
        from numpy._core.multiarray import _state_array
        self._a = _state_array(state)

    def __copy__(self):
        return kept(self, self._a.copy())

    def __deepcopy__(self, memo):
        from copy import deepcopy
        return kept(self, deepcopy(self._a, memo))

    def __array_finalize__(self, obj):
        pass

    @property
    def A(self):
        return self.__array__()

    @property
    def A1(self):
        return self.__array__().ravel()

    def __array__(self, dtype=None, copy=None):
        r = array(self._a, dtype, copy=copy)
        return numpy._np._over(r.view(), self) if r is self._a else r  # (an array of its own, on the matrix's memory)

    def __array_ufunc__(self, uf, method, *inputs, **kw):
        out = kw.get("out")
        if out is not None:
            kw["out"] = tuple(_unmatrix(x) for x in out)
        if "where" in kw:
            kw["where"] = _unmatrix(kw["where"])
        if method == "outer":
            raise TypeError("%s.outer() was passed a numpy matrix as %s argument. Special handling of matrix is removed. Convert to a "
                            "ndarray via 'matrix.A' " % (uf.__name__, "first" if isinstance(inputs[0], matrix) else "second"))
        if out is not None and method == "__call__" and uf is not matmul:
            nd = _builtins.max([ndim(_unmatrix(x)) for x in inputs])
            for x in out:
                if x is not None and x.ndim < nd:
                    raise ValueError("non-broadcastable output operand with shape %s doesn't match the broadcast shape"
                                     % (x.shape,))
        r = getattr(uf, method)(*[_unmatrix(x) for x in inputs], **kw)
        if out is None and not _builtins.any(isinstance(x, matrix) for x in inputs):
            return r  # (where= alone is a matrix)
        if out is None and method == "__call__" and not kw.get("subok", True):
            return r
        if out is None:
            return _as_matrix(asarray(r) if method == "reduce" else r)
        if len(out) == 1:
            return out[0]
        # (an output not given is a matrix where an operand is)
        r = _as_matrix(r) if _builtins.any(isinstance(x, matrix) for x in inputs) else r
        return tuple(x if o is None else o for o, x in zip(out, r))

    def __len__(self):
        return len(self._a)

    def __iter__(self):
        return (self[i] for i in range(len(self)))

    def __contains__(self, x):
        return _unmatrix(x) in self._a

    def __bool__(self):
        return _builtins.bool(self._a)

    def __float__(self):
        return _builtins.float(self._a)

    def __int__(self):
        return _builtins.int(self._a)

    def __complex__(self):
        return _builtins.complex(self.item())

    def __getitem__(self, key):
        key = _unmatrix(key)
        a = self._a[key]
        if not isinstance(a, ndarray):
            return a
        if a.ndim > 2:
            raise NotImplementedError("a matrix index with more than two result dimensions")
        if a.ndim == 0:
            return a[()]
        if a.ndim == 1 and isinstance(key, tuple) and len(key) > 1 and isscalar(key[1]):
            a = a[:, None]
        return _as_matrix(a)

    def __setitem__(self, key, value):
        key = _unmatrix(key)
        # (a number is checked against the matrix's type, in a list too, as an ndarray's assignment does: 300 isn't an
        # int8)
        if isinstance(value, (list, tuple)):
            value = array(_unmatrix(value), self.dtype)
        elif isinstance(value, str) or value is not None and not isscalar(value):
            value = asarray(value)
        parts = key if isinstance(key, tuple) else (key,)
        if isinstance(value, ndarray) and value.ndim and not _builtins.any(
                isinstance(k, list) or isinstance(k, ndarray) and k.ndim for k in parts):
            # The target of a basic index keeps both axes, so one-dimensional data never fills a column.
            target = self[key]
            if not isinstance(target, matrix):
                raise ValueError("setting an array element with a sequence.")
            value = broadcast_to(value, target.shape).reshape(self._a[key].shape)
        self._a[key] = value

    @property
    def T(self):
        return _as_matrix(self._a.T)

    @property
    def H(self):
        return _as_matrix(self._a.conj().T)

    @property
    def I(self):
        inverse = linalg.inv if self.shape[0] == self.shape[1] else linalg.pinv
        if self._a.dtype.kind == "c":
            # The real representation preserves inverses and adjoints.
            x, y = self._a.real, self._a.imag
            r = inverse(vstack((hstack((x, -y)), hstack((y, x)))))
            m, n = self.shape
            return asmatrix(r[:n, :m] + 1j * r[n:, :m], self.dtype)
        return _as_matrix(inverse(self._a))

    def getA(self):
        return self.A

    def getA1(self):
        return self.A1

    def getT(self):
        return self.T

    def getH(self):
        return self.H

    def getI(self):
        return self.I

    def __mul__(self, other):
        if isinstance(other, (matrix, ndarray, list, tuple)):
            return _as_matrix(dot(self._a, asmatrix(other)._a))
        if isscalar(other) or not hasattr(other, "__rmul__"):
            return _as_matrix(dot(self._a, other))
        return NotImplemented

    def __rmul__(self, other):
        return _as_matrix(dot(other, self._a))

    def __imul__(self, other):
        self[:] = self * other
        return self

    def __pow__(self, other):
        return _as_matrix(linalg.matrix_power(self._a, _unmatrix(other)))

    def __ipow__(self, other):
        self[:] = self ** other
        return self

    def __rpow__(self, other):
        return NotImplemented

    # Reductions keep both axes, so the result is a matrix and never a one-dimensional array.
    def _reduce(self, f, axis, out, kw):
        r = f(self._a, axis=axis, out=_unmatrix(out), keepdims=True, **{k: _unmatrix(v) for k, v in kw.items()})
        if out is not None:
            r = out
        return r[0, 0] if axis is None else r if r is out else _as_matrix(r)

    def _align(self, f, axis, out):
        if axis is None:
            return f(self._a, None, _unmatrix(out))
        if out is not None:
            raise NotImplementedError("numpy.matrix.%s with axis and out" % f.__name__)
        r = _as_matrix(f(self._a, axis))
        if axis not in (0, 1):
            raise ValueError("unsupported axis")
        return r if axis == 0 else r.T

    def sum(self, axis=None, dtype=None, out=None):
        return self._reduce(sum, axis, out, {"dtype": dtype})

    def prod(self, axis=None, dtype=None, out=None):
        return self._reduce(prod, axis, out, {"dtype": dtype})

    def mean(self, axis=None, dtype=None, out=None):
        return self._reduce(mean, axis, out, {"dtype": dtype})

    def std(self, axis=None, dtype=None, out=None, ddof=0):
        return self._reduce(std, axis, out, {"dtype": dtype, "ddof": ddof})

    def var(self, axis=None, dtype=None, out=None, ddof=0):
        return self._reduce(var, axis, out, {"dtype": dtype, "ddof": ddof})

    def any(self, axis=None, out=None):
        return self._reduce(any, axis, out, {})

    def all(self, axis=None, out=None):
        return self._reduce(all, axis, out, {})

    def max(self, axis=None, out=None):
        return self._reduce(amax, axis, out, {})

    def min(self, axis=None, out=None):
        return self._reduce(amin, axis, out, {})

    def argmax(self, axis=None, out=None):
        return self._align(argmax, axis, out)

    def argmin(self, axis=None, out=None):
        return self._align(argmin, axis, out)

    def ptp(self, axis=None, out=None):
        return self._align(ptp, axis, out)

    def take(self, indices, axis=None):
        return take(self, indices, axis)

    def round(self, decimals=0, out=None):
        r = _around0(self._a, decimals, _unmatrix(out))
        if out is not None:
            return out
        # (rounded to other than integers, NumPy's result is a plain array)
        kind = self._a.dtype.kind
        return r if decimals < 0 and kind != "c" or decimals > 0 and kind == "f" else _as_matrix(r)

    def trace(self, offset=0, axis1=0, axis2=1, dtype=None, out=None):
        return _as_matrix(asarray(trace(self._a, offset, axis1, axis2, dtype, _unmatrix(out))))

    def nonzero(self):
        return self._a.nonzero()

    def view(self):
        return _as_matrix(self._a.view())

    @property
    def mT(self):
        return self.T

    def tolist(self):
        return self.__array__().tolist()

    def item(self, *args):
        return self._a.item(*args)

    def __str__(self):
        return str(self._a)

    def __repr__(self):
        return "matrix" + repr(self._a)[5:].replace("\n", "\n ")


def _matrix_members():
    import operator

    def forward(name):
        op = getattr(operator, name, None) or getattr(_builtins, name.strip("_"))

        def f(self, other):
            if not isinstance(other, (matrix, ndarray)) and getattr(other, "__array_ufunc__", None) is None \
                    and getattr(other, "__array_priority__", 0) > self.__array_priority__:
                return NotImplemented  # (the other one's own operator, as NumPy defers: a sparse array's)
            r = op(self._a, asarray(other) if isinstance(other, (matrix, list, tuple, range)) else other)
            # (== and != None or a string: one answer for every element)
            return _as_matrix(full(self.shape, r) if type(r) is _builtins.bool else r)
        return f

    def reflected(name):
        op = getattr(operator, name, None) or (lambda x, y: (x // y, x % y))  # (divmod)

        def f(self, other):
            # (a Python number stays one: converted, it would be int64 or float64, not of the matrix's type)
            return _as_matrix(op(asarray(other) if isinstance(other, (list, tuple, range)) else other, self._a))
        return f

    def inplace(name):
        op = getattr(operator, name)

        def f(self, other):
            op(self._a, asarray(other) if isinstance(other, (matrix, list, tuple, range)) else other)
            return self
        return f

    def unary(name):
        op = getattr(operator, name)

        def f(self):
            if name == "__invert__" and self._a.dtype.kind not in "bui":
                raise TypeError("ufunc 'invert' not supported for the input types")
            return _as_matrix(op(self._a))
        return f

    def method(name):
        def f(self, *args, **kw):
            r = getattr(self._a, name)(*[_unmatrix(x) for x in args], **{k: _unmatrix(v) for k, v in kw.items()})
            for x in (*args, *kw.values()):
                # (out=, given back)
                if isinstance(x, (matrix, ndarray)) and r is _unmatrix(x):
                    return x
            return _as_matrix(r)
        f.__name__ = name
        return f

    names = ["add", "sub", "truediv", "floordiv", "mod", "matmul", "and", "or", "xor", "lshift", "rshift"]
    for n in names:
        for made, name in ((forward, "__%s__"), (reflected, "__r%s__"), (inplace, "__i%s__")):
            setattr(matrix, name % n, made("__%s__" % n if made is reflected else name % n))
    matrix.__divmod__, matrix.__rdivmod__ = forward("__divmod__"), reflected("__divmod__")
    for n in ("eq", "ne", "lt", "le", "gt", "ge"):
        setattr(matrix, "__%s__" % n, forward("__%s__" % n))
    for n in ("neg", "pos", "abs", "invert"):
        setattr(matrix, "__%s__" % n, unary("__%s__" % n))
    for n in ("astype", "clip", "conj", "conjugate", "copy", "cumprod", "cumsum", "diagonal", "dot", "flatten",
              "argsort", "byteswap", "choose", "compress", "fill", "partition", "put", "ravel", "repeat", "reshape", "sort",
              "squeeze", "swapaxes", "tobytes", "tofile", "transpose"):
        setattr(matrix, n, method(n))
    for n in ("shape", "dtype", "size", "ndim", "nbytes", "itemsize", "strides", "flags", "flat"):
        setattr(matrix, n, property(lambda self, n=n: getattr(self._a, n)))
    for n in ("real", "imag"):
        setattr(matrix, n, property(lambda self, n=n: _as_matrix(getattr(self._a, n))))


_matrix_members()


def along(r, args, kw, position, default):
    # (a reduction without a matrix method: the reduced axis stays, with one element)
    axis = _argument(args, kw, position, "axis", default)
    if isinstance(r, tuple):
        return tuple(along(x, args, kw, position, default) for x in r)
    if isinstance(axis, (tuple, list, ndarray)):
        axis, r = tuple(axis), asarray(r)
    if isinstance(r, ndarray) and r.ndim == 1 and axis is not None:
        r = expand_dims(r, axis)
    return _as_matrix(r)


def each(r, args, kw):
    # (one result for each operand, a matrix where that operand is)
    if not isinstance(r, (list, tuple)):
        return _as_matrix(r)
    return type(r)([_as_matrix(x) if isinstance(a, matrix) else x for x, a in zip(r, args)])


def call(f, name, wrap, first, nested, args, kw):
    # (a function numpy._keeps_matrix wraps, called with a matrix)
    if nested == "rows" and args and isinstance(args[0], matrix):
        args = (list(args[0]),) + args[1:]
    r = f(*[_unmatrix(x) for x in args], **{k: _unmatrix(v) for k, v in kw.items()})
    out = kw.get("out")
    if out is not None:
        if r is not _unmatrix(out):
            _no_matrix(f.__name__ + " (with out=)")
        return out
    for x in args:
        # (an operand given back, or an out= given by position)
        if isinstance(x, (matrix, ndarray)) and r is _unmatrix(x):
            return x
    if nested == "rows":
        # (an operand that is a list of matrices is data, an array of three dimensions)
        given = args[0] if args else kw.get(name)
        if not isinstance(given, matrix) and not _builtins.any([isinstance(x, matrix) for x in given]):
            return r
    if kw.get("subok", True) is False or first and not isinstance(args[0] if args else kw.get(name), matrix):
        return r
    return wrap(r, args, kw)


# (NumPy has no such frame: a warning's stacklevel doesn't count it)
call = _stands_for_c(call, None)
matrix.__module__ = "numpy"
numpy.matrix = numpy._matrix_type = matrix
numpy._as_matrix = _as_matrix


def _rows_of(text, gdict, ldict):
    # (bmat's string: names of arrays, separated by spaces or commas, their rows by semicolons)
    rows = []
    for row in text.split(";"):
        found = []
        for name in row.replace(",", " ").split():
            if name in ldict:
                found.append(ldict[name])
            elif name in gdict:
                found.append(gdict[name])
            else:
                raise NameError(f"name {name!r} is not defined")
        rows.append(numpy.concatenate(found, axis=-1))
    return numpy.concatenate(rows, axis=0)


def bmat(obj, ldict=None, gdict=None):
    if isinstance(obj, str):
        if gdict is not None and ldict is None:
            raise TypeError("'NoneType' object is not subscriptable")
        if gdict is None:
            import sys
            frame = sys._getframe().f_back
            if frame.f_code.co_name != "<module>":
                # (a function's own variables can't be read from outside it here)
                raise NotImplementedError("np.bmat of a string can't see the variables of the function that calls it here: give them, "
                                          "np.bmat(%r, locals(), globals()), or the matrices, np.bmat([[A, B], [C, D]])" % obj)
            gdict = ldict = frame.f_globals
        return matrix(_rows_of(obj, gdict, ldict))
    if isinstance(obj, (tuple, list)):
        rows = []
        for row in obj:
            if isinstance(row, (ndarray, matrix)):
                return matrix(numpy.concatenate(obj, axis=-1))
            rows.append(numpy.concatenate(row, axis=-1))
        return matrix(numpy.concatenate(rows, axis=0))
    if isinstance(obj, (ndarray, matrix)):
        return matrix(obj)
