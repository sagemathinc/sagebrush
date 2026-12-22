"""Two-dimensional coordinate and compressed sparse arrays and matrices.

Products with dense vectors and matrices operate on stored entries only.
COO retains duplicates. Conversion to compressed form sums them. For
legacy matrix inputs todense() provides a small matrix view with matrix
multiplication and NumPy array conversion. Use toarray() for an ndarray.
"""

import operator as _operator
import numpy as _np

try:
    from _numpy import _admit_work, _sparse_product
except ImportError:
    _sparse_product = None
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


def _bound(idx, size, axis=None):
    if not idx.size:
        return
    high, low = int(_np.max(idx)), int(_np.min(idx))
    if high >= size:
        if axis is None:
            raise ValueError(f"indices must be < {size}")
        raise ValueError(f"axis {axis} index {high} exceeds matrix dimension {size}")
    if low < 0:
        if axis is None:
            raise ValueError("indices must be >= 0")
        raise ValueError(f"negative axis {axis} index: {low}")


def _index_type(shape, count):
    return _np.int64 if max(max(shape), count) > 2147483647 else _np.int32


def _compress(major, minor, data, size, merge=True):
    # Stable order within each coordinate, including cancellation to a
    # stored zero. Build pointers even for empty leading and trailing rows.
    _admit_work(128 * data.size + 16 * (size + 1), "sparse compression")
    order = _np.lexsort((minor, major))
    major, minor, data = major[order], minor[order], data[order]
    if merge and data.size:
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

    def __str__(self):
        return str(self.A)

    def __repr__(self):
        return repr(self.A).replace("array(", "matrix(", 1).replace("\n", "\n ")

    def __eq__(self, other):
        return _DenseMatrix(self.A == _np.asarray(other))

    def __ne__(self, other):
        return _DenseMatrix(self.A != _np.asarray(other))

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
        merge = True
        if issparse(arg1):
            if arg1.format == "dia":
                arg1 = arg1.tocoo()
            merge = arg1.format == "coo"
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
                data = _np.asarray(arg1[0], dtype=dtype)
                if len(arg1[1]) != 2:
                    if shape is None:
                        _unsupported("coordinates other than 2-D")
                    raise ValueError("mismatching number of index arrays for shape; "
                                     f"got {len(arg1[1])}, expected 2")
                if data.ndim != 1 or any(_np.asarray(a).ndim != 1 for a in arg1[1]):
                    raise ValueError("coordinates and data arrays must be 1-D")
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
                if ptr.size != major + 1:
                    raise ValueError(f"index pointer size {ptr.size} should be {major + 1}")
                if ptr[0] != 0:
                    raise ValueError("index pointer should start with 0")
                if data.size != idx.size:
                    raise ValueError("indices and data should have the same size")
                if ptr[-1] > data.size:
                    raise ValueError("Last value of index pointer should be less than the size of index and data arrays")
                if _np.any(ptr[1:] < ptr[:-1]):
                    raise ValueError("indptr must be a non-decreasing sequence")
                end = int(ptr[-1])
                _bound(idx[:end], minor)
                self.shape = shape
                self._store(data[:end], idx[:end], ptr, copy)
                return
            else:
                raise TypeError("invalid input format")
        else:
            dense = _np.asarray(arg1)
            if self._matrix and dense.ndim < 2:
                dense = _np.atleast_2d(dense)
            if dense.ndim != 2:
                if self.format == "csc" and not self._matrix:
                    raise ValueError(f"CSC arrays don't support {dense.ndim}D input. Use 2D")
                if self.format == "coo" and self._matrix:
                    raise TypeError(f"expected 2D array or matrix, not {dense.ndim}D")
                _unsupported("dense inputs other than 2-D")
            if shape is not None and shape != dense.shape:
                if self.format == "coo":
                    raise ValueError(f"inconsistent shapes: {shape} != {dense.shape}")
                axis = 0 if self.format == "csr" else 1
                if shape[axis] != dense.shape[axis]:
                    raise ValueError(f"index pointer size {dense.shape[axis]+1} should be {shape[axis]+1}")
            shape = shape or dense.shape
            row, col = _np.nonzero(dense)
            data = _np.asarray(dense[row, col], dtype=dtype)
        self.shape = shape
        _bound(row, shape[0], 0)
        _bound(col, shape[1], 1)
        if self.format == "coo":
            self._store(data, row, col, copy)
        else:
            major, minor, size = (row, col, shape[0]) if self.format == "csr" else (col, row, shape[1])
            self._store(*_compress(major, minor, data, size, merge), False)

    def _store(self, data, a, b, copy):
        if data.dtype.kind not in "biufc":
            raise ValueError("unsupported sparse dtype")
        dt = _index_type(self.shape, data.size)
        a, b = _np.asarray(a, dtype=dt), _np.asarray(b, dtype=dt)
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

    def __repr__(self):
        name = {"csr": "Compressed Sparse Row", "csc": "Compressed Sparse Column",
                "coo": "COOrdinate", "dia": "DIAgonal"}[self.format]
        kind = "matrix" if self._matrix else "array"
        extra = f" ({len(self.offsets)} diagonals)" if self.format == "dia" else ""
        return (f"<{name} sparse {kind} of dtype '{self.dtype}'\n"
                f"\twith {self.nnz} stored elements{extra} and shape {self.shape}>")

    def __str__(self):
        if not self.nnz:
            return repr(self)
        a = self.tocoo()

        def rows(s):
            return "\n".join(f"  {ij}\t{v}" for ij, v in
                             zip(zip(a.row[s].tolist(), a.col[s].tolist()), a.data[s]))

        if self.nnz <= 50:
            body = rows(slice(None))
        else:
            body = rows(slice(25)) + "\n  :\t:\n" + rows(slice(-25, None))
        return repr(self) + "\n  Coords\tValues\n" + body

    def toarray(self, order=None, out=None):
        # add.at also materializes the flat indices of its destination.
        _admit_work(24 * self.shape[0] * self.shape[1] + 128 * self.nnz, "sparse toarray")
        if out is not None:
            if order is not None:
                raise ValueError("order cannot be specified if out is not None")
            if out.shape != self.shape or out.dtype != self.dtype:
                raise ValueError("out array must be same dtype and shape as sparse array")
            if not (out.flags.c_contiguous or out.flags.f_contiguous):
                raise ValueError("Output array must be C or F contiguous")
            out[...] = 0
        else:
            out = _np.zeros(self.shape, dtype=self.dtype, order=order or ("F" if self.format == "csc" else "C"))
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

    def todia(self, copy=False):
        return self._convert("dia", copy)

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
        if self.dtype.kind != "c":
            return self.copy() if copy else self
        return self._with_data(_np.conj(self.data))

    conj = conjugate

    def _product(self, x, reverse=False):
        sparse = issparse(x)
        if not sparse:
            x = _np.asarray(x)
        m, n = self.shape[::-1] if reverse else self.shape
        if x.ndim not in (1, 2):
            _unsupported("products with operands other than vectors and matrices")
        if x.shape[0] != n:
            k = x.shape[0]
            prefix = "matmul: dimension mismatch with signature "
            dim = "1?" if not sparse and (x.ndim == 1 or x.shape[1] == 1) else "m"
            raise ValueError(prefix + f"(n,k={n}),(k={k},{dim})->(n,{dim})")
        if sparse:
            return self._sparse_product(x)
        dt = _np.result_type(self.data, x)
        if self.format != "coo" and _sparse_product is not None:
            if self.dtype != dt or x.dtype != dt:
                # Count the promoted operands together with the result.
                width = x.shape[1] if x.ndim == 2 else 1
                _admit_work(16 * (self.nnz + x.size + m * width), "sparse product promotion")
            result = _sparse_product(self.indptr, self.indices, _np.asarray(self.data, dtype=dt),
                                     _np.asarray(x, dtype=dt), m, (self.format == "csc") != reverse)
            return result[0] if m == 1 and x.ndim == 1 and not self._matrix else result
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
            y = column(x)
            return y[0] if m == 1 and not self._matrix else y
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
        if other.format == "dia":
            other = other.tocoo()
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
        return self.multiply(other)

    def __rmul__(self, other):
        if _np.isscalar(other):
            return self * other
        if self._matrix:
            return self.__rmatmul__(other)
        return self.multiply(other)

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
        if not isinstance(key, tuple):
            key = key, slice(None)
        if len(key) != 2:
            _unsupported("indexing")
        coords = self._coords()
        mask = _np.ones(self.nnz, dtype=bool)
        free = []
        for axis, k in enumerate(key):
            if isinstance(k, slice):
                if k != slice(None):
                    _unsupported("partial slices")
                free.append(axis)
            elif isinstance(k, (int, _np.integer)):
                n = self.shape[axis]
                if not -n <= k < n:
                    raise IndexError(f"index ({k}) out of range")
                mask &= coords[axis] == k % n
            else:
                _unsupported("advanced indexing")
        if not free:
            return self.data[mask].sum(dtype=self.dtype)
        if len(free) == 2:
            return self.copy()
        axis = free[0]
        idx, data = coords[axis][mask], self.data[mask]
        n = self.shape[axis]
        if not self._matrix:
            return _SparseVector(idx, data, n)
        z = _np.zeros_like(idx)
        args = (idx, z) if axis == 0 else (z, idx)
        return type(self)((data, args), shape=(n, 1) if axis == 0 else (1, n))

    def copy(self):
        return type(self)(self, copy=True)

    def astype(self, dtype, casting="unsafe", copy=True):
        if self.dtype == _np.dtype(dtype):
            return self.copy() if copy else self
        data = self.data.astype(dtype, casting=casting, copy=True)
        if self.format == "dia":
            return self._with_data(data)
        # Casting precedes reduction of duplicates.
        r, c = self._coords()
        result = _type("csr" if self.format == "coo" else self.format, self._matrix)
        return result((data, (r, c)), shape=self.shape)._convert(self.format, False)

    def getnnz(self, axis=None):
        if axis is None:
            return self.nnz
        if axis not in (-2, -1, 0, 1):
            raise ValueError("axis out of bounds")
        other = 1 - axis % 2
        _admit_work(64 * (self.shape[other] + self.nnz), "sparse counts")
        return _np.bincount(self._coords()[other], minlength=self.shape[other])

    def sum(self, axis=None, dtype=None, out=None):
        if axis is None:
            return self.data.sum(dtype=dtype, out=out)
        if axis not in (-2, -1, 0, 1):
            raise ValueError("axis out of bounds")
        other = 1 - axis % 2
        dt = _np.asarray(self.data[:0].sum(dtype=dtype)).dtype
        _admit_work(64 * (self.shape[other] + self.nnz), "sparse sum")
        y = _np.zeros(self.shape[other], dtype=dt)
        _np.add.at(y, self._coords()[other], self.data)
        if self._matrix:
            y = y.reshape(1, -1) if other else y.reshape(-1, 1)
        if out is not None:
            out[...] = y
            y = out
        return _DenseMatrix(y) if self._matrix else y

    def __neg__(self):
        if self.dtype.kind == "b":
            raise NotImplementedError("negating a boolean sparse array is not supported")
        return self._with_data(-self.data)

    def __sub__(self, other):
        if issparse(other):
            if self.dtype.kind == other.dtype.kind == "b":
                # Boolean sparse subtraction is symmetric difference.
                counts = self.astype(int) + other.astype(int)
                return counts._filtered(counts.data == 1, *counts._coords())
            dt = _np.result_type(self.dtype, other.dtype)
            return self + (-other.astype(dt, copy=False))
        if _np.isscalar(other):
            if other == 0:
                return self.copy()
            _unsupported("subtraction of a nonzero scalar")
        y = self.toarray() - other
        return _DenseMatrix(y) if self._matrix else y

    def __rsub__(self, other):
        if _np.isscalar(other) and other != 0:
            _unsupported("subtraction from a nonzero scalar")
        return (-self) + other

    def __truediv__(self, other):
        if not _np.isscalar(other):
            _unsupported("division by a non-scalar")
        values = self.data if self.dtype.kind == "c" else self.data.astype(float, copy=False)
        return self._with_data(values * (1 / other))

    def __rtruediv__(self, other):
        _unsupported("division by a sparse operand")

    def _multiply_sparse(self, other):
        if self.shape != other.shape:
            raise ValueError(f"inconsistent shapes {self.shape} and {other.shape}")
        # Merge the coordinate streams after canonicalizing duplicates.
        a, b = self.tocoo().tocsr(), other.tocoo().tocsr()
        _admit_work(160 * (a.nnz + b.nnz), "sparse elementwise product")
        r, c = a._coords()
        i, j = b._coords()
        n = self.shape[1]
        left = r.astype(_np.int64) * n + c
        right = i.astype(_np.int64) * n + j
        pos = _np.searchsorted(right, left)
        valid = pos < b.nnz
        pos = pos[valid]
        match = left[valid] == right[pos]
        vals = a.data[valid][match] * b.data[pos[match]]
        return self._filtered(vals, r[valid][match], c[valid][match])

    def _filtered(self, vals, r, c, shape=None):
        keep = vals != 0
        cls = _type("csc" if self.format == "csc" else "csr", self._matrix)
        return cls((vals[keep], (r[keep], c[keep])), shape=shape or self.shape)

    def multiply(self, other):
        if _np.isscalar(other):
            return self * other
        if issparse(other):
            return self._multiply_sparse(other)
        r, c = self._coords()
        vals = self.data * _np.broadcast_to(_np.asarray(other), self.shape)[r, c]
        return _type("coo", self._matrix)((vals, (r, c)), shape=self.shape)

    def _sparse_product(self, other):
        a, b = self.tocsr(), other.tocsr()
        shape = a.shape[0], b.shape[1]
        _admit_work(128 * a.nnz, "sparse product counts")
        starts = b.indptr[a.indices].astype(_np.int64)
        counts = b.indptr[a.indices + 1] - starts
        size = int(counts.sum())
        _admit_work(192 * size + 32 * (a.nnz + shape[0]), "sparse product terms")
        # Expand each stored A[i,k] against just row k of B.
        terms = _np.arange(size)
        ends = _np.cumsum(counts)
        entry = _np.searchsorted(ends, terms, side="right")
        pos = terms + (starts - (ends - counts))[entry]
        args = a.data[entry] * b.data[pos], (a._coords()[0][entry], b.indices[pos])
        result = _type("csr", self._matrix)(args, shape=shape)
        return self._filtered(result.data, *result._coords(), shape=shape)


class _SparseVector(_Sparse):
    """A one-dimensional sparse row or column selection."""
    ndim = 1
    format = "coo"

    def __init__(self, idx, data, size):
        self.col, self.data, self.shape = idx, data, (size,)

    def copy(self):
        return _SparseVector(self.col.copy(), self.data.copy(), self.shape[0])

    def _with_data(self, data):
        return _SparseVector(self.col, data, self.shape[0])

    def astype(self, dtype, casting="unsafe", copy=True):
        return self._with_data(self.data.astype(dtype, casting=casting, copy=copy))

    def __str__(self):
        return repr(self)

    def _coords(self):
        return (self.col,)

    def getnnz(self, axis=None):
        if axis not in (None, 0, -1):
            raise ValueError("axis out of bounds")
        return self.nnz

    def sum(self, axis=None, dtype=None, out=None):
        return self.data.sum(axis=axis, dtype=dtype, out=out)

    def toarray(self, order=None, out=None):
        y = _np.zeros(self.shape, dtype=self.dtype)
        _np.add.at(y, self.col, self.data)
        if out is None:
            return y
        out[...] = y
        return out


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
    if fmt not in ("csr", "csc", "coo", "dia"):
        _unsupported("format %r" % fmt)
    return globals()[fmt + ("_matrix" if matrix else "_array")]


def issparse(x):
    return isinstance(x, _Sparse)


class dia_array(_Sparse):
    format = "dia"

    def __init__(self, arg1, shape=None, dtype=None, copy=False):
        if issparse(arg1) and arg1.format == "dia":
            shape = arg1.shape
            data, offsets = arg1.data, arg1.offsets
        elif isinstance(arg1, tuple):
            if all(_np.isscalar(k) for k in arg1):
                shape = arg1
                data, offsets = _np.empty((0, 0), dtype=dtype), []
            else:
                if shape is None:
                    raise ValueError("expected a shape argument")
                data, offsets = arg1
        else:
            a = coo_array(arg1, shape=shape, dtype=dtype).tocsr()
            shape = a.shape
            row, col = a._coords()
            keys = col - row
            offsets = _np.unique(keys)
            width = int(_np.max(col)) + 1 if a.nnz else 0
            _admit_work(16 * len(offsets) * width, "sparse diagonal storage")
            data = _np.zeros((len(offsets), width), dtype=a.dtype)
            data[_np.searchsorted(offsets, keys), col] = a.data
        self.shape = _shape(shape)
        self.data = _np.atleast_2d(_np.asarray(data, dtype=dtype))
        self.offsets = _np.atleast_1d(_np.asarray(offsets, dtype=_index_type(self.shape, 0)))
        if self.offsets.ndim != 1:
            raise ValueError("offsets array must have rank 1")
        if self.data.ndim != 2:
            raise ValueError("data array must have rank 2")
        if len(self.data) != len(self.offsets):
            raise ValueError(f"number of diagonals ({len(self.data)}) does not match the "
                             f"number of offsets ({len(self.offsets)})")
        if len(_np.unique(self.offsets)) != len(self.offsets):
            raise ValueError("offset array contains duplicate values")
        if copy:
            self.data, self.offsets = self.data.copy(), self.offsets.copy()

    @property
    def nnz(self):
        m, n = self.shape
        n = min(n, self.data.shape[1])
        return sum(max(0, min(m + k, n) - max(k, 0)) for k in self.offsets.tolist())

    def tocoo(self, copy=False):
        _admit_work(96 * self.data.size, "sparse diagonal coordinates")
        band, col = _np.nonzero(self.data)
        row = col - self.offsets[band]
        keep = (row >= 0) & (row < self.shape[0]) & (col < self.shape[1])
        args = self.data[band[keep], col[keep]], (row[keep], col[keep])
        return _type("coo", self._matrix)(args, shape=self.shape)

    def toarray(self, order=None, out=None):
        return self.tocoo().toarray(order, out)

    def _with_data(self, data):
        return type(self)((data, self.offsets), shape=self.shape)

    def transpose(self, axes=None, copy=False):
        if axes is not None and tuple(axes) != (1, 0):
            _unsupported("transpose axes")
        m, n = self.shape
        # Re-align the bands, including any stored padding, by rotating
        # their column numbers in the enclosing square.
        width = max(m, n)
        _admit_work(64 * len(self.offsets) * width, "sparse diagonal transpose")
        data = _np.zeros((len(self.offsets), m), dtype=self.dtype)
        for i, k in enumerate(self.offsets.tolist()):
            if m:
                col = (_np.arange(m) + k) % width
                keep = col < self.data.shape[1]
                data[i, keep] = self.data[i, col[keep]]
        return type(self)((data, -self.offsets), shape=(n, m))

    def _product(self, x, reverse=False):
        if issparse(x):
            return self.tocsr()._product(x, reverse)
        # Each diagonal is a contiguous slice of the right operand. Do
        # not rebuild a compressed matrix on every preconditioner call.
        v = _np.asarray(x)
        m, n = self.shape[::-1] if reverse else self.shape
        if v.ndim not in (1, 2) or v.shape[0] != n:
            return self.tocsr()._product(v, reverse)
        _admit_work(48 * m * (v.shape[1] if v.ndim == 2 else 1), "diagonal product")
        out = _np.zeros((m,) + v.shape[1:], dtype=_np.result_type(self.data, v))
        for i, k in enumerate(self.offsets.tolist()):
            start = max(0, k)
            stop = min(self.shape[0] + k, self.shape[1], self.data.shape[1])
            if stop <= start:
                continue
            r, c = slice(start-k, stop-k), slice(start, stop)
            if reverse:
                r, c = c, r
            d = self.data[i, start:stop]
            out[r] += (d[:, None] if v.ndim == 2 else d) * v[c]
        return out[0] if m == 1 and v.ndim == 1 and not self._matrix else out

    def __getitem__(self, key):
        return self.tocsr()[key]

    def __add__(self, other):
        return self.tocsr() + other

    __radd__ = __add__

    def multiply(self, other):
        return self.tocsr().multiply(other)

    def sum(self, axis=None, dtype=None, out=None):
        return self.tocoo().sum(axis, dtype, out)

    def getnnz(self, axis=None):
        if axis is not None:
            _unsupported("DIA counts by axis")
        return self.nnz


class dia_matrix(dia_array, spmatrix):
    _matrix = True


def _diagonal(diagonals, offsets, shape, fmt, dtype):
    m, n = shape
    width = max(0, max(min(m + k, n - k) + max(0, k) for k in offsets))
    _admit_work(16 * len(offsets) * width, "sparse diagonals")
    data = _np.zeros((len(offsets), width), dtype=dtype)
    for i, (k, d) in enumerate(zip(offsets, diagonals)):
        start = max(0, k)
        length = min(m + k, n - k, m, n)
        if length < 0:
            raise ValueError(f"Offset {k} (index {i}) out of bounds")
        if d.size != 1 and d.size < length:
            raise ValueError("Diagonal length does not agree with array size")
        data[i, start:start+length] = d[0] if d.size == 1 else d[:length]
    return dia_matrix((data, offsets), shape=shape)._convert(fmt or "dia", False)


def eye(m, n=None, k=0, dtype=float, format=None):
    m, n = _shape((m, m if n is None else n))
    k = _operator.index(k)
    data = _np.ones((1, max(0, min(m + k, n))), dtype=dtype)
    return dia_matrix((data, [k]), shape=(m, n))._convert(format or "dia", False)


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
    _sparse_product = None
    pass
