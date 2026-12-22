"""Two-dimensional coordinate and compressed sparse arrays and matrices.

Products with dense vectors and matrices operate on stored entries only.
COO retains duplicates. Conversion to compressed form sums them. For
legacy matrix inputs todense() provides a small matrix view with matrix
multiplication and NumPy array conversion. Use toarray() for an ndarray.
"""

import operator as _operator
import numpy as _np

try:
    from _numpy import _admit_work
except ImportError:
    def _admit_work(nbytes, what):
        pass


def _unsupported(name):
    raise NotImplementedError("scipy.sparse." + name + " is not supported yet in Sagebrush")


def _shape(shape):
    if len(shape) != 2:
        _unsupported("shapes other than 2-D")
    m, n = map(_operator.index, shape)
    if m < 0 or n < 0:
        raise ValueError("negative dimensions are not allowed")
    return m, n


def _vector(x, dtype=None):
    a = _np.asarray(x, dtype=dtype)
    if a.ndim != 1:
        raise ValueError("data, indices, and indptr should be 1-D")
    return a


def _indices(x):
    a = _vector(x)
    if a.size and a.dtype.kind not in "iu":
        _unsupported("non-integer indices")
    return _np.asarray(a, dtype=_np.int64)


def _bound(idx, size):
    if idx.size and (_np.min(idx) < 0 or _np.max(idx) >= size):
        raise ValueError("sparse index out of bounds")


def _compress(major, minor, data, size):
    # Stable order within each coordinate, including cancellation to a
    # stored zero. Build pointers even for empty leading and trailing rows.
    _admit_work(128 * data.size + 16 * (size + 1), "sparse compression")
    order = _np.lexsort((minor, major))
    major, minor, data = major[order], minor[order], data[order]
    if data.size:
        first = _np.ones(data.size, dtype=bool)
        first[1:] = (major[1:] != major[:-1]) | (minor[1:] != minor[:-1])
        if not _np.all(first):
            major, minor = major[first], minor[first]
            merged = _np.zeros(major.size, dtype=data.dtype)
            _np.add.at(merged, _np.cumsum(first) - 1, data)
            data = merged
    ptr = _np.searchsorted(major, _np.arange(size + 1))
    return data, minor, ptr


class _DenseMatrix:
    """Matrix semantics for todense without a dependency on numpy.matrix."""
    __array_priority__ = 10.0
    ndim = 2

    def __init__(self, array):
        self.A = _np.atleast_2d(array)
        self.shape, self.dtype = self.A.shape, self.A.dtype

    def __array__(self, dtype=None, copy=None):
        a = _np.asarray(self.A, dtype=dtype)
        return a.copy() if copy else a

    @property
    def T(self):
        return _DenseMatrix(self.A.T)

    @property
    def A1(self):
        return self.A.ravel()

    def tolist(self):
        return self.A.tolist()

    def dot(self, other):
        return _DenseMatrix(self.A.dot(_np.asarray(other)))

    def __eq__(self, other):
        return self.A == _np.asarray(other)

    def __ne__(self, other):
        return self.A != _np.asarray(other)

    def __add__(self, other):
        return _DenseMatrix(self.A + _np.asarray(other))

    __radd__ = __add__

    def __sub__(self, other):
        return _DenseMatrix(self.A - _np.asarray(other))

    def __rsub__(self, other):
        return _DenseMatrix(_np.asarray(other) - self.A)

    def __mul__(self, other):
        if _np.isscalar(other):
            return _DenseMatrix(self.A * other)
        return _DenseMatrix(self.A @ _np.atleast_2d(_np.asarray(other)))

    def __rmul__(self, other):
        if _np.isscalar(other):
            return self * other
        return _DenseMatrix(_np.asarray(other) @ self.A)

    def __matmul__(self, other):
        return _DenseMatrix(self.A @ _np.asarray(other))

    def __rmatmul__(self, other):
        return _DenseMatrix(_np.asarray(other) @ self.A)

    def __getitem__(self, key):
        v = self.A[key]
        if _np.isscalar(v):
            return v
        if v.ndim == 1 and isinstance(key, tuple) and len(key) == 2 and _np.isscalar(key[1]):
            v = v.reshape(-1, 1)
        return _DenseMatrix(v)

    def __getattr__(self, name):
        if name.startswith("_"):
            raise AttributeError(name)
        _unsupported("todense matrix." + name)


class _Sparse:
    __array_priority__ = 10.1
    ndim = 2
    _matrix = False

    def __init__(self, arg1, shape=None, dtype=None, copy=False, *, maxprint=None):
        if maxprint is not None:
            _unsupported("maxprint")
        if shape is not None:
            shape = _shape(shape)
        if issparse(arg1):
            if shape is not None and shape != arg1.shape:
                _unsupported("reshape in constructor")
            shape = arg1.shape
            if self.format == arg1.format and self.format != "coo":
                self.shape = shape
                self._store(_np.asarray(arg1.data, dtype=dtype), arg1.indices, arg1.indptr, copy)
                return
            row, col = arg1._coords()
            data = _np.asarray(arg1.data, dtype=dtype)
        elif isinstance(arg1, tuple):
            if all(_np.isscalar(k) for k in arg1):
                shape = _shape(arg1)
                data = _np.empty(0, dtype=dtype)
                row = col = _np.empty(0, dtype=int)
            elif len(arg1) == 2:
                data = _vector(arg1[0], dtype)
                if len(arg1[1]) != 2:
                    _unsupported("coordinates other than 2-D")
                row, col = map(_indices, arg1[1])
                if row.size != data.size or col.size != data.size:
                    raise ValueError("all index and data arrays must have the same length")
                if shape is None:
                    if not row.size:
                        raise ValueError("cannot infer dimensions from zero sized index arrays")
                    shape = int(_np.max(row)) + 1, int(_np.max(col)) + 1
            elif len(arg1) == 3 and self.format in ("csr", "csc"):
                data = _vector(arg1[0], dtype)
                idx, ptr = map(_indices, arg1[1:])
                if shape is None:
                    if not idx.size:
                        raise ValueError("unable to infer matrix dimensions")
                    shape = ptr.size - 1, int(_np.max(idx)) + 1
                    if self.format == "csc":
                        shape = shape[::-1]
                major, minor = shape if self.format == "csr" else shape[::-1]
                if ptr.size != major + 1 or not ptr.size or ptr[0] != 0 or _np.any(ptr[1:] < ptr[:-1]):
                    raise ValueError("invalid index pointer")
                if data.size != idx.size or ptr[-1] > data.size:
                    raise ValueError("indices and data should have the same size and fit indptr")
                end = int(ptr[-1])
                _bound(idx[:end], minor)
                self.shape = shape
                self._store(data[:end], idx[:end], ptr, copy)
                return
            else:
                raise ValueError("invalid input format")
        else:
            dense = _np.asarray(arg1, dtype=dtype)
            if self._matrix and dense.ndim < 2:
                dense = _np.atleast_2d(dense)
            if dense.ndim != 2:
                _unsupported("dense inputs other than 2-D")
            if shape is not None and shape != dense.shape:
                raise ValueError("inconsistent shapes")
            shape = dense.shape
            row, col = _np.nonzero(dense)
            data = dense[row, col]
        self.shape = shape
        _bound(row, shape[0])
        _bound(col, shape[1])
        if self.format == "coo":
            self._store(data, row, col, copy)
        else:
            major, minor, size = (row, col, shape[0]) if self.format == "csr" else (col, row, shape[1])
            self._store(*_compress(major, minor, data, size), False)

    def _store(self, data, a, b, copy):
        if data.dtype.kind not in "biufc":
            raise ValueError("unsupported sparse dtype")
        if copy:
            data, a, b = data.copy(), a.copy(), b.copy()
        self.data = data
        if self.format == "coo":
            self.row, self.col = a, b
        else:
            self.indices, self.indptr = a, b

    def _coords(self):
        if self.format == "coo":
            return self.row, self.col
        major = _np.searchsorted(self.indptr, _np.arange(self.nnz), side="right") - 1
        if self.format == "csr":
            return major, self.indices
        return self.indices, major

    @property
    def nnz(self):
        return self.data.size

    @property
    def dtype(self):
        return self.data.dtype

    def toarray(self, order=None, out=None):
        # add.at also materializes the flat indices of its destination.
        _admit_work(24 * self.shape[0] * self.shape[1] + 128 * self.nnz, "sparse toarray")
        if out is not None:
            if order is not None or out.shape != self.shape or out.dtype != self.dtype:
                raise ValueError("out array must be same dtype and shape, with no order specified")
            out[...] = 0
        else:
            out = _np.zeros(self.shape, dtype=self.dtype, order=order or "C")
        if self.nnz:
            _np.add.at(out, self._coords(), self.data)
        return out

    def todense(self, order=None, out=None):
        a = self.toarray(order=order, out=out)
        return _DenseMatrix(a) if self._matrix else a

    def _convert(self, fmt, copy):
        if fmt == self.format and not copy:
            return self
        return _type(fmt, self._matrix)(self, copy=copy)

    def tocsr(self, copy=False):
        return self._convert("csr", copy)

    def tocsc(self, copy=False):
        return self._convert("csc", copy)

    def tocoo(self, copy=False):
        return self._convert("coo", copy)

    def transpose(self, axes=None, copy=False):
        if axes is not None and tuple(axes) != (1, 0):
            _unsupported("transpose axes")
        fmt = {"csr": "csc", "csc": "csr", "coo": "coo"}[self.format]
        if fmt == "coo":
            args = self.data, (self.col, self.row)
        else:
            args = self.data, self.indices, self.indptr
        return _type(fmt, self._matrix)(args, shape=self.shape[::-1], copy=copy)

    @property
    def T(self):
        return self.transpose()

    def _with_data(self, data):
        if self.format == "coo":
            args = data, (self.row, self.col)
        else:
            args = data, self.indices, self.indptr
        return type(self)(args, shape=self.shape)

    def conjugate(self, copy=True):
        return self._with_data(_np.conj(self.data))

    conj = conjugate

    def _product(self, x, reverse=False):
        if issparse(x):
            _unsupported("sparse-sparse products")
        x = _np.asarray(x)
        m, n = self.shape[::-1] if reverse else self.shape
        if x.ndim not in (1, 2):
            _unsupported("products with operands other than vectors and matrices")
        if x.shape[0] != n:
            raise ValueError("matmul: dimension mismatch")
        dt = _np.result_type(self.data, x)
        _admit_work(128 * (m + self.nnz) + 16 * m * (1 if x.ndim == 1 else x.shape[1]),
                    "sparse matrix product")
        row, col = self._coords()
        if reverse:
            row, col = col, row

        def column(v):
            values = self.data * v[col]
            if dt == _np.float64:
                return _np.bincount(row, weights=values, minlength=m).astype(dt)
            if dt == _np.complex128:
                y = _np.zeros(m, dtype=dt)
                y.real = _np.bincount(row, weights=values.real, minlength=m)
                y.imag = _np.bincount(row, weights=values.imag, minlength=m)
                return y
            y = _np.zeros(m, dtype=dt)
            _np.add.at(y, row, values)
            return y

        if x.ndim == 1:
            return column(x)
        out = _np.empty((m, x.shape[1]), dtype=dt)
        for j in range(x.shape[1]):
            out[:, j] = column(x[:, j])
        return out

    def __matmul__(self, other):
        return self._product(other)

    def __rmatmul__(self, other):
        return self._product(_np.asarray(other).T, True).T

    def dot(self, other):
        return self * other if _np.isscalar(other) else self @ other

    def __add__(self, other):
        if not issparse(other):
            if _np.isscalar(other):
                if other == 0:
                    return self._convert(self.format, True)
                _unsupported("addition of a nonzero scalar")
            total = self.toarray() + other
            return _DenseMatrix(total) if self._matrix else total
        if self.shape != other.shape:
            raise ValueError("inconsistent shapes")
        r, c = self._coords()
        i, j = other._coords()
        args = (_np.concatenate((self.data, other.data)), (_np.concatenate((r, i)), _np.concatenate((c, j))))
        cls = _type("csc" if self.format == "csc" else "csr", self._matrix)
        result = cls(args, shape=self.shape)
        keep = result.data != 0
        if not _np.all(keep):
            r, c = result._coords()
            result = cls((result.data[keep], (r[keep], c[keep])), shape=self.shape)
        return result

    __radd__ = __add__

    def __mul__(self, other):
        if _np.isscalar(other):
            return self._with_data(self.data * other)
        if self._matrix:
            return self @ other
        _unsupported("elementwise multiplication")

    def __rmul__(self, other):
        if _np.isscalar(other):
            return self * other
        if self._matrix:
            return self.__rmatmul__(other)
        _unsupported("elementwise multiplication")

    def __getattr__(self, name):
        if name.startswith("_"):
            raise AttributeError(name)
        _unsupported(type(self).__name__ + "." + name)

    def __bool__(self):
        if self.shape == (1, 1):
            return self.nnz != 0
        raise ValueError("The truth value of an array with more than one element is ambiguous. Use a.any() or a.all().")

    def __eq__(self, other):
        _unsupported("comparison")

    __ne__ = __eq__

    def __getitem__(self, key):
        _unsupported("indexing")


class csr_array(_Sparse):
    format = "csr"


class csc_array(_Sparse):
    format = "csc"


class coo_array(_Sparse):
    format = "coo"


class spmatrix(_Sparse):
    _matrix = True


class csr_matrix(spmatrix):
    format = "csr"


class csc_matrix(spmatrix):
    format = "csc"


class coo_matrix(spmatrix):
    format = "coo"


def _type(fmt, matrix):
    if fmt not in ("csr", "csc", "coo"):
        _unsupported("format %r" % fmt)
    return globals()[fmt + ("_matrix" if matrix else "_array")]


def issparse(x):
    return isinstance(x, _Sparse)


def _diagonal(diagonals, offsets, shape, fmt, dtype):
    m, n = shape
    rows, cols, data = [], [], []
    total = 0
    if len(set(offsets)) != len(offsets):
        raise ValueError("offset array contains duplicate values")
    for k, d in zip(offsets, diagonals):
        start = max(0, -k)
        length = min(m, n - k) - start
        if length < 0:
            raise ValueError("Offset %d out of bounds" % k)
        if d.size != 1 and d.size < length:
            raise ValueError("Diagonal length does not agree with array size")
        total += length
        _admit_work(64 * total, "sparse diagonals")
        r = _np.arange(start, start + length)
        v = _np.full(length, d[0], dtype=dtype) if d.size == 1 else d[:length].astype(dtype)
        keep = v != 0
        rows.append(r[keep])
        cols.append(r[keep] + k)
        data.append(v[keep])
    args = _np.concatenate(data), (_np.concatenate(rows), _np.concatenate(cols))
    # The default format is implementation-dependent. Choose compressed
    # rows so banded problems go straight into the iterative solvers.
    return _type("csr" if fmt is None else fmt, True)(args, shape=shape)


def eye(m, n=None, k=0, dtype=float, format=None):
    shape = _shape((m, m if n is None else n))
    return _diagonal([_np.ones(1)], [_operator.index(k)], shape, format, dtype)


def identity(n, dtype="d", format=None):
    return eye(n, dtype=dtype, format=format)


_default = object()


def diags(diagonals, offsets=0, shape=None, format=None, dtype=_default):
    if _np.isscalar(offsets):
        if len(diagonals) and not _np.isscalar(diagonals[0]):
            raise ValueError("Different number of diagonals and offsets.")
        diagonals, offsets = [diagonals], [offsets]
    if len(diagonals) != len(offsets) or not len(offsets):
        raise ValueError("Different number of diagonals and offsets.")
    offsets = [_operator.index(k) for k in offsets]
    ds = [_np.atleast_1d(d) for d in diagonals]
    if any(d.ndim != 1 for d in ds):
        raise ValueError("Diagonals must be one-dimensional")
    if shape is None:
        n = ds[0].size + abs(offsets[0])
        shape = n, n
    if dtype is _default or dtype is None:
        if dtype is _default and any(d.dtype.kind in "biu" for d in ds):
            dtype = _np.result_type(_np.float64, *ds)
        else:
            dtype = _np.result_type(*ds)
    return _diagonal(ds, offsets, _shape(shape), format, dtype)


def random(m, n, density=0.01, format="coo", dtype=None, *args, rng=None, data_rvs=None, random_state=None):
    # The sixth positional argument still uses the legacy RandomState
    # stream in SciPy 1.18. An integer passed by keyword rng uses PCG64.
    if args:
        if len(args) > 2 or rng is not None or random_state is not None:
            raise TypeError("invalid random state arguments")
        random_state = args[0]
        if len(args) == 2:
            if data_rvs is not None:
                raise TypeError("multiple values for data_rvs")
            data_rvs = args[1]
    m, n = _shape((m, m if n is None else n))
    if not 0 <= density <= 1:
        raise ValueError("density expected to be 0 <= density <= 1")
    if rng is not None and random_state is not None:
        raise TypeError("Specify only one of rng and random_state")
    if random_state is not None:
        rng = _np.random.RandomState(random_state) if isinstance(random_state, (int, _np.integer)) else random_state
    elif rng is None:
        rng = _np.random
    else:
        rng = _np.random.default_rng(rng)
    count = int(round(density * (m * n)))
    # The legacy shuffle holds the full population and its permutation.
    legacy = rng is _np.random or isinstance(rng, _np.random.RandomState)
    work = 32 * m * n if legacy and count else 0
    _admit_work(128 * count + work, "sparse random sample")
    positions = rng.choice(m * n, size=count, replace=False) if count else _np.empty(0, dtype=int)
    dt = _np.dtype(float if dtype is None else dtype)
    if data_rvs is not None:
        data = data_rvs(count)
    elif dt.kind in "iu":
        draw = rng.integers if hasattr(rng, "integers") else rng.randint
        bounds = _np.iinfo(dt)
        data = draw(bounds.min, bounds.max, size=count, dtype=dt)
    else:
        data = rng.uniform(size=count)
        if dt.kind == "c":
            data = data + 1j * rng.uniform(size=count)
    r, c = (positions % m, positions // m) if count else (positions, positions)
    return _type(format or "coo", True)((data, (r, c)), shape=(m, n), dtype=dt)


def __getattr__(name):
    if name == "linalg":
        __import__("scipy.sparse.linalg")
        return globals()[name]
    if name.startswith("_"):
        raise AttributeError(name)
    _unsupported(name)


try:
    __import__("_not_yet").install(__name__)
except ImportError:
    pass
