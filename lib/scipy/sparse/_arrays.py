"""Sparse storage. Work with (row, column, value) triples between formats.
The public buffers themselves are authoritative, including unsorted indices,
explicit zeros and duplicates. A vector uses row zero internally.
"""
import numpy as np
import operator
import warnings
from bisect import bisect_left


class SparseWarning(Warning):
    """Base class for sparse matrix warnings."""


class SparseEfficiencyWarning(SparseWarning):
    """An operation would be more efficient in another format."""


def _unsupported(what):
    raise NotImplementedError(what + " is not in Sagebrush's scipy yet")


def _shape(shape):
    shape = tuple(operator.index(n) for n in shape)
    if len(shape) not in (1, 2):
        _unsupported("sparse arrays of this rank")
    if min(shape) < 0:
        raise ValueError("'shape' elements cannot be negative")
    return shape


def _combine(entries):
    values = {}
    for i, j, v in entries:
        key = (i, j)
        values[key] = values[key] + v if key in values else v
    return values


def _ordered(entries, column=False):
    return sorted(entries, key=lambda t: (t[1], t[0]) if column else t[:2])


def _coalesce(entries):
    return [(i, j, v) for (i, j), v in _combine(entries).items()]


def _index(n, k):
    k = operator.index(k)
    if k < -n or k >= n:
        raise IndexError("index (%d) out of range" % k)
    return k % n


def _pairs(rows, cols):
    if len(rows) == 1:
        return [(rows[0], j) for j in cols]
    if len(cols) == 1:
        return [(i, cols[0]) for i in rows]
    if len(rows) != len(cols):
        raise ValueError("shape mismatch: objects cannot be broadcast to a single shape")
    return list(zip(rows, cols))


def _idx(shape, large=False):
    return np.int64 if large or max(shape) > 2147483647 else np.int32


def _workspace(what, need):
    # Array buffers have NumPy's own admission checks. Check Python lists
    # made from a shape (rather than the input buffers) before building them.
    from _capacity import capacity, effective_guard_bytes
    from _memguard import memory_guard
    record = capacity()
    room = effective_guard_bytes(record)
    if room is not None and need > room:
        raise memory_guard(what, need, room, "sparse workspace", record=record)


def _new(fmt, matrix, shape, dtype, entries, index=None, canonical=False, raw=False):
    cls = globals().get(fmt + ("_matrix" if matrix else "_array"))
    if cls is None:
        if fmt == "bsr":
            _unsupported("general BSR construction")
        raise ValueError("Format %s is unknown." % fmt)
    obj = object.__new__(cls)
    obj._setup(shape, dtype, index)
    obj._store(list(entries), canonical, raw)
    return obj


class matrix:
    """2-D result of a legacy sparse matrix reduction or dense conversion."""
    def __init__(self, a):
        self.A = a

    def __array__(self, dtype=None, copy=None):
        return self.A.astype(dtype) if dtype is not None else self.A

    def __repr__(self):
        return "matrix(" + repr(self.A)[6:].replace("\n", "\n ")

    def __str__(self):
        return str(self.A)

    def __getitem__(self, key):
        result = self.A[key]
        if result.ndim == 1:
            column = isinstance(key, tuple) and isinstance(key[0], slice)
            result = result.reshape((-1, 1) if column else (1, -1))
        return matrix(result) if result.ndim else result

    @property
    def T(self):
        return matrix(self.A.T)

    def __getattr__(self, name):
        if name in ("tolist", "shape", "dtype", "ndim", "size", "item"):
            return getattr(self.A, name)
        raise AttributeError(f"'matrix' object has no attribute '{name}'")


class _Sparse:
    __array_priority__ = 10.1
    _matrix = False
    _names = {"coo": "COOrdinate", "csr": "Compressed Sparse Row", "csc": "Compressed Sparse Column",
              "dia": "DIAgonal", "lil": "List of Lists", "dok": "Dictionary Of Keys", "bsr": "Block Sparse Row"}

    @property
    def dtype(self):
        if self.format not in ("lil", "dok") and hasattr(self, "data"):
            return self.data.dtype
        return self._dtype

    def _setup(self, shape, dtype, index=None):
        self.shape = _shape(shape)
        self.ndim = len(shape)
        if self.ndim == 1 and (self._matrix or self.format not in ("csr", "coo", "dok")):
            if self.format == "csc" and not self._matrix:
                raise ValueError("CSC arrays don't support 1D input. Use 2D")
            _unsupported("1D " + type(self).__name__)
        half = isinstance(dtype, str) and dtype in ("float16", "f2", "e")
        if not half:
            self._dtype = np.dtype(dtype if dtype is not None else float)
        if half or self.dtype.kind not in "biufc" or self.dtype.name == "float16":
            raise ValueError("scipy.sparse does not support dtype %s. The only supported types are: "
                             "bool, int8, uint8, int16, uint16, int32, uint32, int64, uint64, "
                             "longlong, ulonglong, float32, float64, longdouble, complex64, "
                             "complex128, clongdouble." % ("float16" if half else self.dtype))
        self._index = _idx(shape, index is not None and np.dtype(index).itemsize > 4 and not self._matrix)
        self.maxprint = 50

    def __init__(self, arg1, shape=None, dtype=None, copy=False, *, maxprint=None):
        if self.format == "lil" and isinstance(arg1, tuple):
            if len(arg1) != 2 or not all(np.isscalar(i) for i in arg1):
                raise TypeError("unrecognized lil_array constructor usage")
            if any(isinstance(i, (float, np.floating)) for i in arg1):
                raise ValueError("Inexact indices into sparse matrices are not allowed")
        if issparse(arg1):
            self._setup(arg1.shape, arg1.dtype if dtype is None else dtype, arg1._index)
            if arg1.format == self.format and not copy and (
                    self.dtype == arg1.dtype or self.format in ("csr", "csc", "coo")):
                target = self.dtype
                self.__dict__.update(arg1.__dict__)
                if target != arg1.dtype:
                    self.data = arg1.data.astype(target)
            elif arg1.format in ("csr", "csc") and self.format == "coo":
                self._from_compressed(arg1, copy)
            elif arg1.format in ("csr", "csc") and self.format in ("csr", "csc"):
                entries = list(arg1._entries())
                if self.format != arg1.format:
                    entries = _ordered(entries, self.format == "csc")
                self._store(entries, raw=True)
            else:
                self._store(list(arg1._entries()), arg1._canonical_coo())
            if shape is not None and self.format in ("csr", "csc"):
                self.shape = _shape(shape)
                self.ndim = len(self.shape)
                if len(self.indptr) != self._major() + 1:
                    raise ValueError("index pointer size %d should be %d" % (len(self.indptr), self._major() + 1))
                if self.nnz and self.indices.max() >= self.shape[0 if self.format == "csc" else -1]:
                    _unsupported("truncating compressed input in sparse construction")
        elif isinstance(arg1, tuple) and all(np.isscalar(i) for i in arg1):
            self._setup(arg1, dtype)
            self._store([], True)
        elif isinstance(arg1, tuple):
            data = np.asarray(arg1[0], dtype=dtype)
            if self.format == "dia":
                self._dia(data, arg1[1], shape)
            elif len(arg1) == 3 and self.format in ("csr", "csc"):
                self._compressed(data, arg1[1], arg1[2], shape, copy)
            elif len(arg1) == 2 and self.format in ("coo", "csr", "csc"):
                coords = tuple(np.asarray(x) for x in arg1[1])
                if not shape:
                    if not coords or any(x.size == 0 for x in coords):
                        raise ValueError("cannot infer dimensions from zero sized index arrays")
                    shape = tuple(int(x.max()) + 1 for x in coords)
                self._setup(shape, data.dtype, _idx(shape, any(x.dtype.itemsize > 4 for x in coords)))
                if len(coords) != self.ndim:
                    raise ValueError("mismatching number of index arrays for shape; got %d, expected %d" %
                                     (len(coords), self.ndim))
                if any(x.size != data.size for x in coords):
                    raise ValueError("all index and data arrays must have the same length")
                if any(x.ndim != 1 for x in coords + (data,)):
                    raise ValueError("coordinates and data arrays must be 1-D")
                for axis, x in enumerate(coords):
                    if x.size and x.max() >= shape[axis]:
                        raise ValueError("axis %d index %d exceeds matrix dimension %d" % (axis, x.max(), shape[axis]))
                    if x.size and x.min() < 0:
                        raise ValueError("negative axis %d index: %d" % (axis, x.min()))
                rows = coords[0] if self.ndim == 2 else np.zeros(data.size, dtype=self._index)
                self._store([(int(i), int(j), v) for i, j, v in zip(rows, coords[-1], data)])
                if self.format == "coo" and not copy:
                    self.data = data
                    self.row, self.col = np.asarray(rows, dtype=self._index), np.asarray(coords[-1], dtype=self._index)
            else:
                _unsupported("this sparse constructor")
        else:
            a = np.asarray(arg1, dtype=dtype)
            if not self._matrix and a.ndim == 0:
                raise ValueError("scipy sparse array classes do not support instantiation from a scalar")
            if self._matrix and a.ndim < 2:
                a = a.reshape(1, -1)
            self._setup(a.shape, a.dtype)
            if self.format != "lil" and shape is not None and tuple(shape) != a.shape:
                if self.format not in ("csr", "csc"):
                    raise ValueError("inconsistent shapes: %s != %s" % (shape, a.shape))
                old = self._major()
                self._setup(shape, a.dtype)
                if old != self._major():
                    raise ValueError("index pointer size %d should be %d" % (old + 1, self._major() + 1))
                if len(shape) != a.ndim or any(x < y for x, y in zip(shape, a.shape)):
                    _unsupported("truncating dense input in sparse construction")
            if a.ndim == 1:
                a = a.reshape(1, -1)
            self._store([(int(i), int(j), a[i, j]) for i, j in zip(*np.nonzero(a))], True)
        self.maxprint = 50 if maxprint is None else maxprint

    def _from_compressed(self, source, copy):
        major = np.empty(source.nnz, dtype=self._index)
        for i in range(source._major()):
            major[int(source.indptr[i]):int(source.indptr[i + 1])] = i
        minor = (source.indices.astype(self._index) if copy or source.indices.dtype != self._index
                 else source.indices)
        self.row, self.col = (minor, major) if source.format == "csc" else (major, minor)
        self.data = source.data.astype(self.dtype) if copy or source.dtype != self.dtype else source.data
        self._canonical = source._canonical_coo()

    def _compressed(self, data, indices, indptr, shape, copy):
        idx, ptr = np.asarray(indices), np.asarray(indptr)
        if shape is None:
            if not idx.size:
                raise ValueError("unable to infer matrix dimensions")
            shape = (len(ptr) - 1, int(idx.max()) + 1)
            if self.format == "csc":
                shape = shape[::-1]
        self._setup(shape, data.dtype, _idx(shape, max(idx.dtype.itemsize, ptr.dtype.itemsize) > 4))
        n = self._major()
        if len(ptr) != n + 1:
            raise ValueError("index pointer size %d should be %d" % (len(ptr), n + 1))
        if ptr[0] != 0:
            raise ValueError("index pointer should start with 0")
        if len(idx) != len(data):
            raise ValueError("indices and data should have the same size")
        if ptr[-1] > len(idx):
            raise ValueError("Last value of index pointer should be less than the size of index and data arrays")
        if any(x > y for x, y in zip(ptr, ptr[1:])) or (idx.size and (
                idx.min() < 0 or idx.max() >= self.shape[0 if self.format == "csc" else -1])):
            _unsupported("invalid compressed indices")
        self.data = data[:int(ptr[-1])]
        self.indices = np.asarray(idx[:int(ptr[-1])], dtype=self._index)
        self.indptr = np.asarray(ptr, dtype=self._index)
        if copy:
            self.data, self.indices, self.indptr = self.data.copy(), self.indices.copy(), self.indptr.copy()

    def _major(self):
        return self.shape[1] if self.format == "csc" else (self.shape[0] if self.ndim == 2 else 1)

    def _dia(self, data, offsets, shape):
        if shape is None:
            raise ValueError("expected a shape argument")
        self._setup(shape, data.dtype)
        self.offsets = np.atleast_1d(np.asarray(offsets, dtype=self._index))
        self.data = np.atleast_2d(data)
        if len(set(self.offsets.tolist())) != len(self.offsets):
            raise ValueError("offset array contains duplicate values")
        if len(self.offsets) != len(self.data):
            raise ValueError("number of diagonals (%d) does not match the number of offsets (%d)" %
                             (len(self.data), len(self.offsets)))

    def _store(self, entries, canonical=False, raw=False):
        fmt = self.format
        if fmt == "coo":
            self.row = np.array([i for i, j, v in entries], dtype=self._index)
            self.col = np.array([j for i, j, v in entries], dtype=self._index)
            self.data = np.array([v for i, j, v in entries], dtype=self.dtype)
            self._canonical = canonical
            return
        if not raw and not canonical:
            entries = _coalesce(entries)
        if fmt in ("csr", "csc"):
            col = fmt == "csc"
            if not raw:
                entries = _ordered(entries, col)
            self.data = np.array([v for i, j, v in entries], dtype=self.dtype)
            self.indices = np.array([i if col else j for i, j, v in entries], dtype=self._index)
            self.indptr = np.zeros(self._major() + 1, dtype=self._index)
            for i, j, v in entries:
                self.indptr[(j if col else i) + 1] += 1
            self.indptr = self.indptr.cumsum(dtype=self._index)
        elif fmt == "dok":
            self._dict = {(self._index(i), self._index(j)): self.dtype.type(v) for i, j, v in entries}
        elif fmt == "lil":
            _workspace("Sparse row lists", 128 * self.shape[0])
            self.rows = np.empty(self.shape[0], dtype=object)
            self.data = np.empty(self.shape[0], dtype=object)
            for i in range(self.shape[0]):
                self.rows[i], self.data[i] = [], []
            for i, j, v in _ordered(entries):
                self.rows[i].append(j)
                self.data[i].append(v if raw else self.dtype.type(v).item())
        elif fmt == "dia":
            offsets = sorted(set(j - i for i, j, v in entries))
            width = max((j + 1 for i, j, v in entries), default=0)
            self.offsets = np.array(offsets, dtype=_idx(self.shape))
            self.data = np.zeros((len(offsets), width), dtype=self.dtype)
            pos = {k: t for t, k in enumerate(offsets)}
            for i, j, v in entries:
                self.data[pos[j - i], j] = v

    def _entries(self):
        if self.format == "coo":
            for i, j, v in zip(self.row, self.col, self.data):
                yield int(i), int(j), v
        elif self.format in ("csr", "csc"):
            for i in range(self._major()):
                for t in range(int(self.indptr[i]), int(self.indptr[i + 1])):
                    j = int(self.indices[t])
                    yield (j, i, self.data[t]) if self.format == "csc" else (i, j, self.data[t])
        elif self.format == "dok":
            for (i, j), v in self._dict.items():
                yield int(i), int(j), v
        elif self.format == "lil":
            for i, row in enumerate(self.rows):
                for j, v in zip(row, self.data[i]):
                    yield i, j, self.dtype.type(v)
        elif self.format == "dia":
            entries = []
            for k, row in zip(self.offsets, self.data):
                for j, v in enumerate(row):
                    i = j - int(k)
                    if v != 0 and 0 <= i < self.shape[0] and j < self.shape[1]:
                        entries.append((i, j, v))
            yield from _ordered(entries)

    @property
    def coords(self):
        return (self.row, self.col) if self.ndim == 2 else (self.col,)

    @property
    def nnz(self):
        if self.format == "dia":
            n = min(self.shape[1], self.data.shape[1])
            return sum(max(0, min(n, self.shape[0] + int(k)) - max(int(k), 0)) for k in self.offsets)
        if self.format == "dok":
            return len(self._dict)
        if self.format == "lil":
            return sum(len(row) for row in self.rows)
        return self.data.size

    @property
    def size(self):
        return self.nnz

    def __repr__(self):
        extra = ""
        if self.format == "dia":
            extra = " (%d diagonals)" % len(self.offsets)
        if self.format == "bsr":
            extra = " (blocksize=%dx%d)" % self.blocksize
        return ("<%s sparse %s of dtype '%s'\n\twith %d stored elements%s and shape %s>" %
                (self._names[self.format], "matrix" if self._matrix else "array",
                 self.dtype, self.nnz, extra, self.shape))

    def __str__(self):
        if not self.nnz:
            return repr(self)
        lines = ["  %s\t%s" % ((i, j) if self.ndim == 2 else (j,), v) for i, j, v in self._entries()]
        if self.nnz > self.maxprint:
            n = self.maxprint // 2
            lines = lines[:n] + ["  :\t:"] + lines[n - self.maxprint:]
        return repr(self) + "\n  Coords\tValues\n" + "\n".join(lines)

    def __bool__(self):
        if any(n != 1 for n in self.shape):
            raise ValueError("The truth value of an array with more than one element is ambiguous. Use a.any() or a.all().")
        return self.nnz != 0

    def __len__(self):
        raise TypeError("sparse array length is ambiguous; use getnnz() or shape[0]")

    def toarray(self, order=None, out=None):
        """Return a dense ndarray, adding repeated coordinates."""
        if out is None:
            out = np.zeros(self.shape, dtype=self.dtype, order=order or "C")
        else:
            if order is not None:
                raise ValueError("order cannot be specified if out is not None")
            if out.shape != self.shape or out.dtype != self.dtype:
                raise ValueError("out array must be same dtype and shape as sparse array")
            out[...] = 0
        for i, j, v in self._entries():
            if self.format == "lil":
                out[i, j] = v
            else:
                out[(i, j) if self.ndim == 2 else j] += v
        return out

    def todense(self, order=None, out=None):
        a = self.toarray(order, out)
        return matrix(a) if self._matrix else a

    def _canonical_coo(self):
        if self.format == "coo":
            return self._canonical
        return self.format in ("lil", "dok", "dia") or (self.format == "csr" and self.has_canonical_format)

    def asformat(self, format, copy=False):
        if format is None or format == self.format:
            return self.copy() if copy else self
        if self.ndim == 1 and format in ("lil", "csc"):
            raise ValueError("Cannot convert a 1d sparse array to %s format" % format)
        if self.ndim == 1 and format == "dia":
            raise ValueError("Cannot convert. DIA format must be 2D. Got 1D")
        if self.format in ("csr", "csc") and format in ("csr", "csc", "coo"):
            cls = globals()[format + ("_matrix" if self._matrix else "_array")]
            return cls(self, copy=copy)
        if self.format == "coo" and format in ("dia", "dok"):
            self.sum_duplicates()
        return _new(format, self._matrix, self.shape, self.dtype, self._entries(),
                    self._index, self._canonical_coo())

    def tocsr(self, copy=False):
        return self.asformat("csr", copy)

    def tocsc(self, copy=False):
        return self.asformat("csc", copy)

    def tocoo(self, copy=None):
        # CSC.tocoo defaults to a copy, unlike the COO constructor.
        return self.asformat("coo", self.format == "csc" if copy is None else copy)

    def todia(self, copy=False):
        return self.asformat("dia", copy)

    def tolil(self, copy=False):
        return self.asformat("lil", copy)

    def todok(self, copy=False):
        return self.asformat("dok", copy)

    def copy(self):
        if self.format == "lil":
            return self[:, :]
        if self.format == "dia":
            return type(self)((self.data.copy(), self.offsets.copy()), shape=self.shape)
        return _new(self.format, self._matrix, self.shape, self.dtype, self._entries(), self._index, raw=True)

    def astype(self, dtype, casting="unsafe", copy=True):
        if self.dtype == np.dtype(dtype):
            return self.copy() if copy else self
        if self.format in ("coo", "csr", "csc", "dia"):
            result = self.copy()
            result.data = self.data.astype(dtype, casting=casting)
            if self.format != "dia":
                result.sum_duplicates()
            return result
        return _new(self.format, self._matrix, self.shape, dtype, self._entries(), self._index)

    @property
    def T(self):
        return self.transpose()

    def transpose(self, axes=None, copy=False):
        if self.ndim == 1:
            return self.copy() if copy else self
        if axes is not None and tuple(axes) != (1, 0):
            raise ValueError("Sparse arrays/matrices do not support an 'axes' parameter because swapping dimensions is the only logical permutation.")
        fmt = {"csr": "csc", "csc": "csr"}.get(self.format, self.format)
        if fmt in ("csr", "csc", "coo"):
            other = self.copy() if copy else self
            result = object.__new__(globals()[fmt + ("_matrix" if self._matrix else "_array")])
            result._setup(self.shape[::-1], self.dtype, self._index)
            result.data = other.data
            if fmt == "coo":
                result.row, result.col, result._canonical = other.col, other.row, False
            else:
                result.indices, result.indptr = other.indices, other.indptr
            return result
        if fmt == "dia":
            data = np.zeros((len(self.offsets), self.shape[0]), dtype=self.dtype)
            for t, k in enumerate(self.offsets):
                for j, v in enumerate(self.data[t]):
                    i = j - int(k)
                    if 0 <= i < self.shape[0] and j < self.shape[1]:
                        data[t, i] = v
            return type(self)((data, -self.offsets), shape=self.shape[::-1])
        return _new(fmt, self._matrix, self.shape[::-1], self.dtype,
                    ((j, i, v) for i, j, v in self._entries()), self._index)

    def _selection(self, key, assigning=False):
        if not isinstance(key, tuple):
            key = (key,)
        if len(key) > self.ndim:
            raise IndexError("Only %dD arrays supported" % self.ndim)
        key += (slice(None),) * (self.ndim - len(key))
        if self.format == "lil" and all(isinstance(k, (int, np.integer)) for k in key):
            for axis, k, n in zip(("row", "column"), key, self.shape):
                if k < -n or k >= n:
                    raise IndexError("%s index (%d) out of bounds" % (axis, k))
        axes, shape = [], []
        for k, n in zip(key, self.shape):
            if isinstance(k, slice):
                r = range(*k.indices(n))
                shape.append(len(r))
            elif np.isscalar(k):
                i = _index(n, k)
                r = range(i, i + 1)
                if self._matrix:
                    shape.append(1)
            elif assigning or self.format == "lil" and self._matrix:
                idx = np.asarray(k)
                if assigning and idx.ndim == 1 and idx.dtype.kind == "b":
                    if idx.size != n:
                        raise IndexError("boolean index does not match array shape")
                    idx = np.nonzero(idx)[0]
                if idx.ndim != 1 or idx.dtype.kind not in "iu" and idx.size:
                    _unsupported("sparse indexing beyond integer vectors")
                r = idx.tolist()
                if r and (max(r) >= n or min(r) < -n):
                    bad = max(r) if max(r) >= n else min(r)
                    if self.format != "lil":
                        raise IndexError("index (%d) out of range" % bad)
                    raise ValueError("%s index %d out of bounds" % ("column" if axes else "row", bad))
                r = [i % n for i in r]
                shape.append(len(r))
            else:
                _unsupported("sparse fancy indexing")
            axes.append(r)
        if self.ndim == 1:
            axes.insert(0, range(1))
        return axes[0], axes[1], tuple(shape), isinstance(key[-1], slice)

    def __getitem__(self, key):
        if self.format == "dia" or (self._matrix and self.format == "coo"):
            raise TypeError("'%s' object is not subscriptable" % type(self).__name__)
        rows, cols, shape, last = self._selection(key)
        if not shape or (self._matrix and isinstance(key, tuple) and len(key) == 2
                         and all(np.isscalar(k) for k in key)):
            i, j = rows[0], cols[0]
            if self.format == "dok":
                return self._dict.get((i, j), self.dtype.type(0))
            if self.format == "lil":
                row = self.rows[i]
                pos = bisect_left(row, j)
                return self.dtype.type(self.data[i][pos] if pos < len(row) and row[pos] == j else 0)
            total = self.dtype.type(0)
            for x, y, v in self._entries():
                if x == i and y == j:
                    total += v
            return total
        if self.format == "lil" and len(shape) == 2:
            if isinstance(cols, list):
                if isinstance(rows, list):
                    pairs = _pairs(rows, cols)
                    entries = [(0, y, self[i, j].item()) for y, (i, j) in enumerate(pairs)]
                    shape = (1, len(pairs))
                else:
                    _workspace("LIL selection", 96 * len(rows) * len(cols))
                    entries = [(x, y, self[i, j].item()) for x, i in enumerate(rows) for y, j in enumerate(cols)]
                return _new("lil", True, shape, self.dtype, (e for e in entries if e[2] != 0), raw=True)
            # Work in stored coordinates even for a slice spanning billions of columns.
            entries = []
            for x, i in enumerate(rows):
                for j, v in zip(self.rows[i], self.data[i]):
                    if j in cols:
                        entries.append((x, (j - cols.start) // cols.step, v))
            return _new("lil", self._matrix, shape, self.dtype, entries, raw=True)
        entries = []
        for i, j, v in self._entries():
            if i in rows and j in cols:
                x, y = rows.index(i), cols.index(j)
                entries.append((x, y, v) if len(shape) == 2 else (0, y if last else x, v))
        return _new("coo" if len(shape) != self.ndim else self.format, self._matrix,
                    shape, self.dtype, entries, self._index)

    def _lil_insert(self, i, j, v):
        row, data = self.rows[i], self.data[i]
        pos = bisect_left(row, j)
        if pos < len(row) and row[pos] == j:
            if v == 0:
                row.pop(pos)
                data.pop(pos)
            else:
                data[pos] = v
        elif v != 0:
            row.insert(pos, j)
            data.insert(pos, v)

    def _sparse_updates(self, value, target, vector):
        # Broadcast stored coordinates only. A one-dimensional RHS acts
        # like a row, except that COO squeezes either end of a vector.
        m, n = target
        r, c = (1, value.shape[0]) if value.ndim == 1 else value.shape
        transpose = False
        if self.format == "coo" and vector and 1 in (r, c):
            transpose = (m != 1 and r == 1) or (m == 1 and c == 1)
            if transpose:
                r, c = c, r
        if r not in (1, m) or c not in (1, n):
            raise ValueError("shape mismatch in assignment")
        copies = (m if r == 1 else 1) * (n if c == 1 else 1)
        _workspace("Sparse slice assignment", 128 * copies * value.nnz)
        for (i, j), v in _combine(value._entries()).items():
            if transpose:
                i, j = j, i
            for x in (range(m) if r == 1 else (i,)):
                for y in (range(n) if c == 1 else (j,)):
                    yield x, y, self.dtype.type(v)

    def _dense_updates(self, value, shape, target):
        a = np.asarray(value, dtype=self.dtype)
        if self.format == "coo":
            if a.shape != shape:
                a = np.broadcast_to(a.squeeze(), shape)
        elif self.ndim == 1:
            # Vector indexing broadcasts to one axis. DOK also accepts
            # a row or column matching the length of the selection.
            if a.size == target[1] == 1 or self.format == "dok" and a.squeeze().shape == shape:
                a = a.reshape(target)
            else:
                a = np.broadcast_to(a, (target[1],))
        if a.squeeze().shape == tuple(n for n in target if n != 1):
            a = a.reshape(target)
        else:
            a = np.broadcast_to(a, target)
        if np.isscalar(value) and value == 0 and self.format in ("lil", "dok", "coo") and shape:
            return
        _workspace("Sparse slice assignment", 128 * target[0] * target[1])
        for i in range(target[0]):
            for j in range(target[1]):
                yield i, j, a[i, j]

    def __setitem__(self, key, value):
        if self.format == "dia" or (self.format == "coo" and self._matrix):
            if self.format == "dia" and isinstance(key, np.ndarray) and key.ndim:
                raise TypeError("only integer scalar arrays can be converted to a scalar index")
            raise TypeError("'%s' object does not support item assignment" % type(self).__name__)
        if not isinstance(key, tuple):
            if isinstance(key, np.ndarray) and key.ndim == 2 and key.dtype.kind == "b":
                if key.shape != self.shape:
                    raise IndexError("boolean index does not match array shape")
                key = np.nonzero(key)
            else:
                key = (key,)
        # A column of row indices and a vector of columns form an outer
        # selection (including np.ix_), unlike a pair of index vectors.
        outer = False
        if len(key) == 2 and all(not isinstance(k, slice) and not np.isscalar(k) for k in key):
            row, col = map(np.asarray, key)
            if row.ndim == 2 and row.shape[1] == 1 and (col.ndim == 1 or col.ndim == 2 and col.shape[0] == 1):
                key = row.ravel(), col.ravel()
                outer = True
        rows, cols, shape, _ = self._selection(key, assigning=True)
        single = len(key) == self.ndim and all(np.isscalar(k) for k in key)
        if self.format == "lil":
            if (issparse(value) and len(key) == 2 and all(isinstance(k, slice) and k == slice(None) for k in key)
                    and value.shape == self.shape):
                other = type(self)(value, dtype=self.dtype)
                self.rows, self.data = other.rows, other.data
                return
            if single:
                if issparse(value):
                    value = value.toarray()
                if isinstance(value, np.ndarray):
                    value = value.item()
                if self.dtype.kind in "iu" and isinstance(value, (complex, np.complexfloating)):
                    value = int(value)
                v = self.dtype.type(value)
                if isinstance(v, np.ndarray) and v.size > 1:
                    raise ValueError("Trying to assign a sequence to an item")
                self._lil_insert(rows[0], cols[0], v)
                return
        if single and self.format != "coo" and not np.isscalar(value):
            a = value.toarray() if issparse(value) else np.asarray(value, dtype=self.dtype)
            if a.size != 1:
                raise ValueError("Trying to assign a sequence to an item")
            value = a.item()
        if self.format in ("csr", "csc") and np.isscalar(value) and len(rows) == len(cols) == 1:
            major, minor = (cols[0], rows[0]) if self.format == "csc" else (rows[0], cols[0])
            positions = [t for t in range(int(self.indptr[major]), int(self.indptr[major+1]))
                         if self.indices[t] == minor]
            if len(positions) == 1:
                self.data[positions[0]] = value
                return
            if not positions:
                warnings.warn("Changing the sparsity structure of a %s is expensive. "
                              "lil and dok are more efficient." % type(self).__name__,
                              SparseEfficiencyWarning, stacklevel=2)

        # Without a slice, integer arrays select pairs, not a rectangle.
        paired = (self.ndim == len(key) == 2 and not single and not outer
                  and not any(isinstance(k, slice) for k in key))
        if paired:
            pairs = _pairs(rows, cols)
            selected = set(pairs)
            target = (1, len(pairs))
        else:
            target = (len(rows), len(cols))

        def contains(i, j):
            return (i, j) in selected if paired else i in rows and j in cols

        vector = paired or len(shape) == 1
        if self.ndim == 1 and self.format != "coo" and issparse(value):
            # CSR and DOK vectors use the dense assignment rules.
            value = value.toarray()
        if issparse(value):
            if 0 in value.shape:
                return
            if self.format == "coo" and len(shape) == 2 and not paired and value.ndim == 1:
                # SciPy 1.18.1 fails when adding a leading COO coordinate.
                raise AttributeError("module 'numpy' has no attribute 'zeroslike'")
            if self.format in ("csr", "csc") and 0 in target:
                raise ValueError("zero-size array to reduction operation maximum which has no identity")
            changes = self._sparse_updates(value, target, vector)
        else:
            if self.format == "coo" and not np.isscalar(value) and not np.asarray(value).size:
                return
            changes = self._dense_updates(value, (len(pairs),) if paired else shape, target)

        # Snapshot before clearing any entries (the RHS may share storage).
        # LIL and DOK apply even implicit zeros at repeated indices, so
        # only the final occurrence of each destination can contribute.
        last = {}
        if issparse(value) and self.format in ("lil", "dok"):
            if paired:
                last = {pos: y for y, pos in enumerate(pairs)}
            else:
                for axis, indices in enumerate((rows, cols)):
                    if isinstance(indices, list):
                        last.update({(axis, i): t for t, i in enumerate(indices)})
        updates = {}
        for x, y, v in changes:
            pos = pairs[y] if paired else (rows[x], cols[y])
            if last:
                if paired and last[pos] != y:
                    continue
                if not paired and (last.get((0, pos[0]), x) != x or last.get((1, pos[1]), y) != y):
                    continue
            if self.format == "coo":
                if issparse(value) or single or v != 0:
                    updates.setdefault(pos, v)
            else:
                updates[pos] = v
        if self.format == "coo":
            entries = [(i, j, v) for i, j, v in self._entries() if not contains(i, j)]
            entries.extend((i, j, updates[i, j]) for i, j in sorted(updates))
            self._store(entries, self._canonical and vector and not updates)
        elif self.format == "lil":
            if issparse(value) or not updates:
                for i in rows:
                    for j in self.rows[i][:]:
                        if contains(i, j):
                            self._lil_insert(i, j, 0)
            for (i, j), v in updates.items():
                self._lil_insert(i, j, v.item())
        elif self.format == "dok":
            if issparse(value) or not updates:
                for i, j in list(self._dict):
                    if contains(i, j):
                        del self._dict[i, j]
            for pos, v in updates.items():
                if v == 0:
                    self._dict.pop(pos, None)
                else:
                    self._dict[pos] = v
        else:
            self._assign_compressed(contains, updates)

    def _assign_compressed(self, contains, updates):
        # Retain overwritten slots as explicit zeros. Only a duplicate
        # among the selected coordinates requires canonicalizing the input.
        if not self.has_canonical_format:
            seen = set()
            for i, j, v in self._entries():
                if contains(i, j):
                    if (i, j) in seen:
                        self.sum_duplicates()
                        break
                    seen.add((i, j))
        # Write through to transposes and COO views before any reallocation.
        for t, (i, j, v) in enumerate(self._entries()):
            if contains(i, j):
                self.data[t] = updates.pop((i, j), 0)
        if updates:
            entries = [(i, j, v) for (i, j), v in updates.items()]
            entries.extend(self._entries())
            if self.has_sorted_indices:
                self._store(entries, True)
            else:
                major = 1 if self.format == "csc" else 0
                self._store(sorted(entries, key=lambda e: e[major]), raw=True)

    def diagonal(self, k=0):
        if self.ndim != 2:
            _unsupported("sparse vector diagonal")
        i, j = max(0, -k), max(0, k)
        a = np.zeros(max(0, min(self.shape[0] - i, self.shape[1] - j)), dtype=self.dtype)
        for x, y, v in self._entries():
            if y - x == k:
                a[x - i] += v
        return a

    def setdiag(self, values, k=0):
        if not -self.shape[0] < k < self.shape[1]:
            raise ValueError("k exceeds array dimensions")
        i, j = max(0, -k), max(0, k)
        n = min(self.shape[0] - i, self.shape[1] - j)
        a = np.asarray(values, dtype=self.dtype)
        if a.ndim:
            n = min(n, len(a))
        _workspace("Sparse diagonal entries", 96 * n)
        if self.format == "lil":
            for t in range(n):
                self[i + t, j + t] = a[t] if a.ndim else values
            return
        if self.format in ("csr", "csc"):
            positions = [t for t, (x, y, v) in enumerate(self._entries()) if y - x == k and x < i + n]
            if len(positions) == n and self.has_canonical_format:
                self.data[positions] = a[:n] if a.ndim else a.item()
                return
        entries = [(x, y, v) for x, y, v in self._entries() if y - x != k or x >= i + n]
        for t in range(n):
            v = a[t] if a.ndim else a.item()
            if v != 0 or self.format not in ("lil", "dok"):
                entries.append((t + i, t + j, v))
        self._store(entries)

    def resize(self, *shape):
        if len(shape) == 1 and not np.isscalar(shape[0]):
            shape = shape[0]
        shape = _shape(shape)
        if len(shape) != self.ndim:
            _unsupported("sparse resize changing rank")
        entries = [(i, j, v) for i, j, v in self._entries()
                   if (self.ndim == 1 or i < shape[0]) and j < shape[-1]]
        self.shape = shape
        self._store(entries, raw=self.format in ("csr", "csc"))

    def reshape(self, *shape, order="C", copy=False):
        if len(shape) == 1 and not np.isscalar(shape[0]):
            shape = tuple(shape[0])
        size = self.shape[-1] * (self.shape[0] if self.ndim == 2 else 1)
        if shape.count(-1) > 1:
            raise ValueError("can only specify one unknown dimension")
        if -1 in shape:
            dim = 1 if len(shape) == 1 else -shape[0] * shape[1]
            if dim:
                shape = tuple(size // dim if n == -1 else n for n in shape)
        if len(shape) not in (1, 2):
            _unsupported("sparse reshape rank")
        m, n = (1, shape[0]) if len(shape) == 1 else shape
        if m * n != size:
            raise ValueError("cannot reshape array of size %d into shape %s" % (size, shape))
        if self.shape == shape:
            return self.copy() if copy else self
        entries = []
        for i, j, v in self._entries():
            if order == "C":
                x, y = divmod(i * self.shape[-1] + j, n)
            elif order == "F":
                y, x = divmod(j * (self.shape[0] if self.ndim == 2 else 1) + i, m)
            else:
                raise ValueError("'order' must be 'C' or 'F'")
            entries.append((x, y, v))
        result = _new("lil" if self.format == "lil" else "coo", self._matrix, shape, self.dtype, entries, self._index)
        if not copy and self.format in ("csr", "csc", "coo"):
            result.data = self.data
        return result

    def _axis(self, axis):
        if axis is None:
            return None
        if isinstance(axis, tuple):
            if not axis:
                raise ValueError("sparse does not accept 0D axis (). Either use toarray (for dense) or copy (for sparse).")
            axes = [self._axis(k) for k in axis]
            if len(set(axes)) != len(axes):
                raise ValueError("duplicate value in axis")
            return axes[0] if len(axes) == 1 else None
        try:
            axis = operator.index(axis)
        except TypeError:
            raise TypeError("axis must be an integer/tuple of ints, not %s" % type(axis))
        if not -self.ndim <= axis < self.ndim:
            raise ValueError("axis out of range for ndim")
        return axis % self.ndim if self.ndim == 2 else None

    def _reduce_result(self, a, axis, out):
        if out is not None:
            _unsupported("sparse reduction out")
        if self._matrix and axis is not None:
            return matrix(a.reshape((1, -1) if axis == 0 else (-1, 1)))
        return a

    def count_nonzero(self, axis=None):
        axis = self._axis(axis)
        if self.format in ("csr", "coo", "csc"):
            self.sum_duplicates()
        if axis is None:
            return np.int64(sum(1 for i, j, v in self._entries() if v != 0))
        if self.format == "dia":
            raise NotImplementedError("count_nonzero over an axis is not implemented for DIA format")
        major = (self.format == "csr" and axis == 1) or (self.format == "csc" and axis == 0)
        counts = np.zeros(self.shape[1 - axis], dtype=self._index if major else np.int64)
        for i, j, v in self._entries():
            if v != 0:
                counts[i if axis else j] += 1
        return counts

    def sum(self, axis=None, dtype=None, out=None):
        axis = self._axis(axis)
        if axis is None:
            if self.format == "dia":
                rows = self.sum(axis=1, dtype=dtype)
                values = rows.A if self._matrix else rows
                return self._reduce_result(values.sum(dtype=dtype), axis, out)
            if self.format in ("coo", "csr", "csc"):
                # Coalesce in the storage dtype before promoting the sum.
                self.sum_duplicates()
            data = self.data if self.format in ("coo", "csr", "csc") else np.array(
                [v for i, j, v in self._entries()], dtype=self.dtype)
            return self._reduce_result(data.sum(dtype=dtype), axis, out)
        if dtype is None:
            dtype = np.zeros(1, dtype=self.dtype).sum().dtype
        values = np.zeros(self.shape[1 - axis], dtype=dtype)
        for i, j, v in self._entries():
            values[i if axis else j] += v
        return self._reduce_result(values, axis, out)

    def mean(self, axis=None, dtype=None, out=None):
        axis = self._axis(axis)
        n = self.shape[axis] if axis is not None else self.shape[-1] * (self.shape[0] if self.ndim == 2 else 1)
        if dtype is None:
            dtype = float if self.dtype.kind in "biu" else self.dtype
        return (self.astype(dtype) * (1.0 / n)).sum(axis=axis, dtype=dtype, out=out)

    def _scale(self, factor):
        if self.format in ("coo", "csr", "csc", "dia"):
            result = self.copy()
            result.data = self.data * factor
            return result
        dtype = (np.zeros(1, dtype=self.dtype) * factor).dtype
        if self.format == "lil":
            if factor == 0:
                return type(self)(self.shape, dtype=self.dtype)
            result = self.astype(dtype)
            for i, row in enumerate(result.data):
                result.data[i] = [v * factor for v in row]
            return result
        return _new(self.format, self._matrix, self.shape, dtype,
                    ((i, j, v * factor) for i, j, v in self._entries()), self._index)

    def _unary(self, op):
        if self.format not in ("csr", "csc", "coo", "dia", "bsr"):
            return self.tocsr()._unary(op)
        result = self.copy()
        result.data = op(self.data)
        return result

    def __neg__(self):
        if self.dtype.kind == "b":
            raise NotImplementedError("negating a boolean sparse array is not supported")
        result = self._unary(operator.neg)
        return result.asformat("dok") if self.format == "dok" else result

    def __abs__(self):
        if isinstance(self, _Numeric):
            self.sum_duplicates()
        return self._unary(abs)

    def __truediv__(self, other):
        if not np.isscalar(other):
            _unsupported("sparse division by a non-scalar")
        if self.format in ("lil", "dok"):
            # These formats promote with the scalar, but retain the actual
            # quotients in their Python containers until conversion.
            dtype = (np.zeros(1, dtype=self.dtype) * other).dtype
            if self.format == "dok":
                result = type(self)(self.shape, dtype=dtype)
                result._dict = {k: v / other for k, v in self._dict.items()}
            else:
                result = self.copy()
                result._dtype = dtype
                for i, row in enumerate(self.data):
                    result.data[i] = [v / other for v in row]
            return result
        if self.dtype.kind == "c":
            return self._scale(1 / other)
        return self.astype(float, copy=False)._scale(1 / other)

    def _inplace(self, other, divide):
        if not np.isscalar(other):
            return NotImplemented
        if self.format == "lil":
            self[:, :] = self / other if divide else self * other
        elif self.format == "dok":
            for key, v in self._dict.items():
                self._dict[key] = v / other if divide else v * other
        else:
            np.multiply(self.data, 1. / other if divide else other, out=self.data)
        return self

    def __imul__(self, other):
        return self._inplace(other, False)

    def __itruediv__(self, other):
        return self._inplace(other, True)

    def __pow__(self, exponent):
        if self._matrix:
            if self.shape[0] != self.shape[1]:
                raise TypeError("sparse matrix is not square")
            if not isinstance(exponent, (int, np.integer)):
                if isinstance(exponent, (float, np.floating)) and exponent.is_integer():
                    raise ValueError("Inexact indices into sparse matrices are not allowed")
                raise ValueError("exponent must be an integer")
            if exponent < 0:
                raise ValueError("exponent must be >= 0")
            if exponent == 0:
                from ._construct import eye_array
                return eye_array(self.shape[0], dtype=self.dtype)
            if exponent == 1:
                return self.copy()
            half = self ** (int(exponent) // 2)
            return self @ half @ half if exponent % 2 else half @ half
        if not np.isscalar(exponent):
            _unsupported("sparse non-scalar power")
        if exponent == 0:
            raise NotImplementedError("zero power is not supported as it would densify the matrix.\n"
                                      "Use `np.ones(A.shape, dtype=A.dtype)` for this case.")
        if isinstance(self, _Numeric):
            self.sum_duplicates()
        if self.dtype.kind == "b" and type(exponent) is int and exponent == 2:
            # NumPy dispatches ** 2 to square, whose first loop is int8.
            return self._unary(lambda data: data.astype(np.int8) ** 2)
        return self._unary(lambda data: data ** exponent)

    def _multiply_dense(self, other):
        # Only visit the sparse support, even for infinite multipliers.
        a = self if self.format in ("csr", "csc") else self.tocsr()
        if other.size == 1 and other.ndim <= self.ndim:
            return a._scale(other.ravel()[0])
        if other.size != 1 and all(n == 1 for n in self.shape):
            return self.toarray() * other
        shape = np.broadcast_shapes(self.shape, other.shape)
        if len(shape) > 2:
            _unsupported("dense multiplication beyond two dimensions")
        m, n = (1, shape[0]) if len(shape) == 1 else shape
        rows, cols = (1, self.shape[0]) if self.ndim == 1 else self.shape
        copies = (m if rows == 1 else 1) * (n if cols == 1 else 1)
        _workspace("Sparse product entries", 128 * copies * a.nnz)
        dense = np.broadcast_to(other, (m, n))
        entries = ((x, y, v * dense[x, y]) for i, j, v in a._entries()
                   for x in (range(m) if rows == 1 else (i,))
                   for y in (range(n) if cols == 1 else (j,)))
        return _new("coo", self._matrix, shape, np.result_type(a.dtype, other.dtype), entries, a._index)

    def _dia_binary(self, other, op):
        # Addition retains the union of offsets even for a cancellation.
        # Multiplication retains just the common offsets.
        left, right = self.offsets.tolist(), other.offsets.tolist()
        multiply = op is operator.mul
        offsets = sorted(set(left).intersection(right) if multiply else set(left).union(right))
        width = (min if multiply else max)(self.data.shape[1], other.data.shape[1])
        data = np.zeros((len(offsets), width), dtype=np.result_type(self.dtype, other.dtype))
        for t, offset in enumerate(offsets):
            if offset in left:
                part = self.data[left.index(offset), :width]
                data[t, :len(part)] = part
            if offset in right:
                part = other.data[right.index(offset), :width]
                data[t, :len(part)] = op(data[t, :len(part)], part)
        return type(self)((data, offsets), shape=self.shape)

    def _dia_product(self, other):
        m, k = self.shape
        n = other.shape[1]
        pairs = []
        width = 0
        for x, a in enumerate(self.offsets.tolist()):
            for y, b in enumerate(other.offsets.tolist()):
                end = min(other.data.shape[1], self.data.shape[1] + b)
                if -m < a + b < n and end > max(0, b, a + b):
                    width = max(width, end)
                    pairs.append((a + b, b, x, y, end))
        offsets = sorted(set(pair[0] for pair in pairs))
        data = np.zeros((len(offsets), width), dtype=np.result_type(self.dtype, other.dtype))
        for offset, b, x, y, end in pairs:
            start = max(0, offset, b)
            stop = min(end, n, m + offset, k + b)
            if stop > start:
                data[offsets.index(offset), start:stop] += (self.data[x, start-b:stop-b]
                                                            * other.data[y, start:stop])
        return type(self)((data, offsets), shape=(m, n))

    def _binary(self, other, op):
        multiply = op is operator.mul
        arithmetic = multiply or op in (operator.add, operator.sub)
        scalar = np.isscalar(other)
        if scalar and arithmetic:
            if multiply:
                return self._scale(other)
            if other == 0:
                return self.copy()
            raise NotImplementedError(("adding a nonzero scalar to" if op is operator.add else
                                       "subtracting a nonzero scalar from") + " a sparse array is not supported")
        if not scalar and not issparse(other):
            if multiply:
                return self._multiply_dense(np.asarray(other))
            a = op(self.toarray(), np.asarray(other))
            return matrix(a) if self._matrix else a
        if not scalar and other.shape != self.shape:
            if op in (operator.add, operator.sub):
                raise ValueError("inconsistent shapes")
            _unsupported("sparse broadcasting")
        if op is operator.sub and self.dtype.kind == other.dtype.kind == "b":
            op = operator.ne
        if arithmetic and self.format == other.format == "dia":
            return self._dia_binary(other, op)
        left = _combine(self._entries())
        right = {} if scalar else _combine(other._entries())
        fmt = "csc" if self.format == "csc" else "csr"
        if op is operator.add and self.format == other.format == "dok":
            fmt = "dok"
        dtype = np.result_type(self.dtype, other.dtype) if arithmetic else bool
        if not arithmetic and op(0, other if scalar else 0):
            # A true comparison at implicit zeros fills the entire shape.
            dense = op(self.toarray(), other if scalar else other.toarray())
            return (csr_matrix if self._matrix else csr_array)(dense).asformat(fmt)
        entries = []
        for key in left.keys() | right.keys():
            i, j = key
            v = op(left.get(key, 0), other if scalar else right.get(key, 0))
            if v != 0 or fmt == "dok":
                entries.append((i, j, v))
        return _new(fmt, self._matrix, self.shape, dtype, entries, self._index)

    def multiply(self, other):
        return self._binary(other, operator.mul)

    def __mul__(self, other):
        if self._matrix and not np.isscalar(other):
            return self @ other
        return self.multiply(other)

    def __rmul__(self, other):
        if self._matrix and not np.isscalar(other):
            return self.__rmatmul__(other)
        return self.multiply(other)

    def __add__(self, other):
        return self._binary(other, operator.add)

    __radd__ = __add__

    def __sub__(self, other):
        return self._binary(other, operator.sub)

    def __rsub__(self, other):
        if np.isscalar(other) and other != 0:
            raise NotImplementedError("subtracting a sparse array from a nonzero scalar is not supported")
        if np.isscalar(other):
            return -self
        # (not (-self) + other: negation wraps in a narrow integer dtype before the promotion with other's)
        a = np.asarray(other) - self.toarray()
        return matrix(a) if self._matrix else a

    def __eq__(self, other):
        return self._binary(other, operator.eq)

    def __ne__(self, other):
        return self._binary(other, operator.ne)

    def __lt__(self, other):
        return self._binary(other, operator.lt)

    def __le__(self, other):
        return self._binary(other, operator.le)

    def __gt__(self, other):
        return self._binary(other, operator.gt)

    def __ge__(self, other):
        return self._binary(other, operator.ge)

    def dot(self, other):
        return self._scale(other) if np.isscalar(other) else self @ other

    def __matmul__(self, other):
        sparse = issparse(other)
        if not sparse:
            other = np.asarray(other)
        if other.ndim == 0:
            raise ValueError("Scalar operands are not allowed, use '*' instead")
        if other.ndim > 2:
            _unsupported("sparse matmul rank")
        if self.shape[-1] != other.shape[0]:
            signature = "(k=%d,1?)->(n,1?)" if other.ndim == 1 else "(k=%d,m)->(n,m)"
            raise ValueError("matmul: dimension mismatch with signature (n,k=%d)," % self.shape[-1]
                             + signature % other.shape[0])
        dtype = np.result_type(self.dtype, other.dtype)
        shape = self.shape[:-1] + other.shape[1:]
        if not sparse:
            a = np.zeros(shape, dtype=dtype)
            for i, k, v in self._entries():
                if self.ndim == 1:
                    a[...] += v * other[k]
                else:
                    a[i] += v * other[k]
            return a if shape else a[()]
        if self.format == other.format == "dia":
            return self._dia_product(other)
        if self.format == "csc" and len(shape) == 2:
            return (other.T.tocsr() @ self.T).T
        # Gustavson row accumulation. SciPy's CSR product emits a row in
        # reverse order of first visit, omitting exact cancellations.
        rows = {}
        for i, j, v in other.tocsr()._entries():
            k, col = (i, j) if other.ndim == 2 else (j, 0)
            rows.setdefault(k, []).append((col, v))
        products = {}
        for i, k, v in self.tocsr()._entries():
            row = products.setdefault(i, {})
            for j, w in rows.get(k, ()):
                row[j] = row.get(j, 0) + v * w
        if not shape:
            return np.array(products.get(0, {}).get(0, 0), dtype=dtype)
        entries = []
        for i, row in products.items():
            for j in reversed(list(row)):
                if row[j] != 0:
                    entries.append((0, i, row[j]) if other.ndim == 1 else (i, j, row[j]))
        return _new("coo" if len(shape) == 1 else "csr", self._matrix, shape, dtype, entries,
                    self._index, raw=True)

    def __rmatmul__(self, other):
        return (self.T @ np.asarray(other).T).T


class _Numeric(_Sparse):
    def eliminate_zeros(self):
        self._store([(i, j, v) for i, j, v in self._entries() if v != 0],
                    self.has_canonical_format, raw=True)

    def sum_duplicates(self):
        if not self.has_canonical_format:
            self._store(_ordered(_coalesce(self._entries()), self.format == "csc"), True)

    @property
    def has_canonical_format(self):
        if self.format == "coo":
            return self._canonical
        return self._sorted(True)

    def _extreme(self, op, axis, out, explicit, arg):
        axis = self._axis(axis)
        width = self.shape[-1]
        n = self.shape[axis] if axis is not None else width * (self.shape[0] if self.ndim == 2 else 1)
        if n == 0:
            if arg:
                raise ValueError("Cannot apply arg%s to an empty matrix." % op)
            raise ValueError("zero-size array to reduction operation")
        self.sum_duplicates()
        groups = {}
        for i, j, v in self._entries():
            key, pos = (0, i * width + j) if axis is None else ((i, j) if axis else (j, i))
            groups.setdefault(key, {})[pos] = v
        if axis is None:
            groups.setdefault(0, {})
        if arg and axis is not None:
            result = np.zeros(self.shape[1 - axis], dtype=np.int64)
        entries = []
        for key, values in sorted(groups.items()):
            missing = None
            if not explicit and len(values) < n:
                missing = 0
                while missing in values:
                    missing += 1
                values[missing] = 0
            positions = sorted(values)
            a = np.array([values[p] for p in positions], dtype=self.dtype)
            if arg:
                if explicit and axis is None:
                    if not positions:
                        raise ValueError("Cannot apply arg%s to zero matrix when explicit=True." % op)
                    return self._reduce_result(getattr(a, "arg" + op)(), axis, out)
                if missing is not None and np.isnan(a).any():
                    v = missing
                else:
                    v = positions[int(getattr(a, "arg" + op)())] if positions else 0
            else:
                v = getattr(a, op)() if positions else self.dtype.type(0)
            if axis is None:
                return self._reduce_result(v, axis, out)
            if arg:
                result[key] = v
            elif v != 0:
                entries.append((key, 0, v) if axis and self._matrix else (0, key, v))
        if arg:
            return self._reduce_result(result, axis, out)
        shape = (self.shape[1 - axis],)
        if self._matrix:
            shape = shape + (1,) if axis else (1,) + shape
        return _new("coo", self._matrix, shape, self.dtype, entries, self._index)

    def max(self, axis=None, out=None, *, explicit=False):
        return self._extreme("max", axis, out, explicit, False)

    def min(self, axis=None, out=None, *, explicit=False):
        return self._extreme("min", axis, out, explicit, False)

    def argmax(self, axis=None, out=None, *, explicit=False):
        return self._extreme("max", axis, out, explicit, True)

    def argmin(self, axis=None, out=None, *, explicit=False):
        return self._extreme("min", axis, out, explicit, True)


class _Compressed(_Numeric):
    def _sorted(self, strict):
        for first, last in zip(self.indptr, self.indptr[1:]):
            for i in range(int(first) + 1, int(last)):
                if self.indices[i] < self.indices[i - 1] + int(strict):
                    return False
        return True

    @property
    def has_sorted_indices(self):
        return self._sorted(False)

    def sort_indices(self):
        if not self.has_sorted_indices:
            for t, (i, j, v) in enumerate(_ordered(self._entries(), self.format == "csc")):
                self.indices[t] = i if self.format == "csc" else j
                self.data[t] = v

    def sorted_indices(self):
        result = self.copy()
        result.sort_indices()
        return result


class sparray:
    """Base class of sparse arrays."""


class spmatrix:
    """Base class of sparse matrices."""
    _matrix = True

    def _get_line(self, index, row):
        n = self.shape[0 if row else 1]
        i = operator.index(index)
        if i < 0:
            i += n
        if not 0 <= i < n:
            if self.format in ("csr", "csc"):
                raise IndexError("index (%d) out of range" % i)
            raise IndexError("index out of bounds")
        if self.format in ("csr", "csc"):
            return self[i, :].tocsr() if row else self[:, i]
        # The generic matrix operation multiplies by a sparse unit vector.
        # Its accumulator emits the nonzeros in reverse insertion order.
        if row:
            entries = [(0, j, v) for x, j, v in self._entries() if x == i and v != 0]
            return _new("csr", True, (1, self.shape[1]), self.dtype, reversed(entries), raw=True)
        return _new("csr", True, (self.shape[0], 1), self.dtype,
                    ((x, 0, v) for x, j, v in self._entries() if j == i and v != 0))

    def getrow(self, i):
        return self._get_line(i, True)

    def getcol(self, j):
        return self._get_line(j, False)

    def getformat(self):
        return self.format

    def getnnz(self, axis=None):
        axis = self._axis(axis)
        if axis is None:
            return self.nnz
        if self.format == "dia":
            _unsupported("DIA getnnz(axis)")
        major = (self.format == "csr" and axis == 1) or (self.format == "csc" and axis == 0)
        counts = np.zeros(self.shape[1 - axis], dtype=self._index if major else np.int64)
        for i, j, v in self._entries():
            counts[i if axis else j] += 1
        return counts


class coo_array(_Numeric, sparray):
    format = "coo"


class csr_array(_Compressed, sparray):
    format = "csr"


class csc_array(_Compressed, sparray):
    format = "csc"


class dia_array(_Sparse, sparray):
    format = "dia"


class lil_array(_Sparse, sparray):
    format = "lil"

    def getrow(self, i):
        if not -self.shape[0] <= i < self.shape[0]:
            raise IndexError("row index out of bounds")
        return self.getrowview(i).copy()

    def getrowview(self, i):
        view = type(self)((1, self.shape[1]), dtype=self.dtype)
        view.rows[0], view.data[0] = self.rows[i], self.data[i]
        return view


class _Dictionary(_Sparse):
    format = "dok"

    def items(self):
        return self._dict.items()

    def keys(self):
        return self._dict.keys()

    def values(self):
        return self._dict.values()

    def get(self, key, default=0.0):
        if not isinstance(key, tuple):
            key = (key,)
        if len(key) != self.ndim:
            raise IndexError("Index %s length needs to match self.shape" % (key,))
        if any(k < -n or k >= n for k, n in zip(key, self.shape)):
            raise IndexError("Index out of bounds.")
        key = tuple(_index(n, k) for k, n in zip(key, self.shape))
        return self._dict.get((0, key[0]) if self.ndim == 1 else key, default)


class dok_array(_Dictionary, sparray):
    pass


class coo_matrix(spmatrix, _Numeric):
    format = "coo"


class csr_matrix(spmatrix, _Compressed):
    format = "csr"


class csc_matrix(spmatrix, _Compressed):
    format = "csc"


class dia_matrix(spmatrix, _Sparse):
    format = "dia"


class lil_matrix(spmatrix, _Sparse):
    format = "lil"
    getrowview = lil_array.getrowview


class dok_matrix(spmatrix, _Dictionary):
    pass


def issparse(x):
    return isinstance(x, (sparray, spmatrix))


def isspmatrix(x):
    return isinstance(x, spmatrix)


def isspmatrix_coo(x):
    return isinstance(x, coo_matrix)


def isspmatrix_csr(x):
    return isinstance(x, csr_matrix)


def isspmatrix_csc(x):
    return isinstance(x, csc_matrix)


def isspmatrix_dia(x):
    return isinstance(x, dia_matrix)


def isspmatrix_lil(x):
    return isinstance(x, lil_matrix)


def isspmatrix_dok(x):
    return isinstance(x, dok_matrix)


def isspmatrix_bsr(x):
    return isspmatrix(x) and x.format == "bsr"
